"""API 路由：周视图 / 条目 CRUD / 备注制表人 / Git 式修订历史 / 统计 / 导出。

权限模型：
- 只读接口全部公开（供局域网所有人查询）。
- 写入接口需登录；默认仅“本周”可编辑，管理员可编辑任意周。
"""
import csv
import hmac
import io
import json
import re
import time
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from . import config, db, paper, stats, ui_copy
from .auth import (create_token, current_user, current_user_optional,
                   get_user_by_username, md5_hex, verify_password)

router = APIRouter(prefix="/api")

# 单周会议数量上限（QR 导入 / 防资源耗尽）
MAX_IMPORT_ENTRIES = 500

# ---------------------------------------------------------------- 认证
class LoginIn(BaseModel):
    username: str = Field(max_length=64)
    password: str | None = Field(default=None, max_length=128)   # 明文（网页登录）
    password_md5: str | None = Field(default=None, max_length=32)  # MD5 摘要（命令行/脚本登录）


# 登录限流（内存级，单进程足够；用于内网防止暴力尝试）
_login_attempts: dict = {}


def _throttle_check(ip: str) -> None:
    now = time.time()
    # 条目过多时清理已过期的锁定记录，防止内存无界增长
    if len(_login_attempts) > 500:
        for k in [k for k, r in _login_attempts.items()
                  if r.get("until", 0) > 0 and r.get("until", 0) <= now]:
            _login_attempts.pop(k, None)
    rec = _login_attempts.get(ip)
    if rec and rec.get("until", 0) > now:
        raise HTTPException(status_code=429,
                            detail=f"登录尝试过于频繁，请 {int(rec['until'] - now) + 1} 秒后重试")
    if rec and rec.get("until", 0) > 0 and rec.get("until", 0) <= now:
        # 锁定期满：移除记录并清零失败计数（普通失败计数保留，用于累计触发锁定）
        _login_attempts.pop(ip, None)


def _throttle_fail(ip: str) -> None:
    rec = _login_attempts.get(ip, {"fails": 0, "until": 0})
    rec["fails"] = rec.get("fails", 0) + 1
    if rec["fails"] >= config.LOGIN_MAX_FAILS:
        rec["until"] = time.time() + config.LOGIN_LOCK_SECONDS
        rec["fails"] = 0
    _login_attempts[ip] = rec


def _throttle_ok(ip: str) -> None:
    _login_attempts.pop(ip, None)


@router.post("/auth/login")
def login(body: LoginIn, request: Request):
    ip = request.client.host if request.client else "unknown"
    _throttle_check(ip)
    with db.get_conn() as conn:
        row = get_user_by_username(conn, body.username.strip())
        if not row:
            _throttle_fail(ip)
            raise HTTPException(status_code=401, detail="用户名或密码错误")
        if body.password_md5:
            ok = bool(row["password_md5"]) and hmac.compare_digest(
                row["password_md5"].lower(), body.password_md5.strip().lower())
        elif body.password:
            ok = verify_password(body.password, row["password_hash"])
            if ok and not row["password_md5"]:
                # 明文登录成功且缺 md5 时回填，保证 CLI 可用
                conn.execute("UPDATE users SET password_md5 = ? WHERE id = ?",
                             (md5_hex(body.password), row["id"]))
        else:
            ok = False
        if not ok:
            _throttle_fail(ip)
            raise HTTPException(status_code=401, detail="用户名或密码错误")
    _throttle_ok(ip)
    user = {"id": row["id"], "username": row["username"],
            "display_name": row["display_name"], "role": row["role"],
            "v": row["token_version"]}
    return {"token": create_token(user), "user": user}


@router.post("/auth/logout")
def logout(user: dict = Depends(current_user)):
    """登出：服务端令牌版本号 +1，当前用户的所有旧令牌立即失效。"""
    with db.get_conn() as conn:
        conn.execute("UPDATE users SET token_version = token_version + 1 WHERE id = ?", (user["id"],))
    return {"ok": True}


@router.get("/auth/me")
def me(user: dict = Depends(current_user)):
    return user



# ---------------------------------------------------------------- 基础工具
def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _week_id_or_400(week_id: str, *, monday: bool = True) -> str:
    """校验路径参数中的周标识：必须为合法日期，且（默认）是周一。
    返回规范化后的周标识，非法则 400（避免 strptime 异常导致 500）。"""
    try:
        d = datetime.strptime(week_id[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="周标识应为 YYYY-MM-DD 格式的日期")
    m = monday_of(d)
    if monday and m != d:
        raise HTTPException(status_code=400, detail="周标识应为周一日期（如 2026-08-10）")
    return m.isoformat()


def current_week_id(conn=None) -> str:
    """当前"本周"的周一日期。
    默认按服务器时钟计算；管理员可通过 settings.current_week_override 矫正
    （内网服务器时钟可能不准，管理员有权纠正当前周）。"""
    row = None
    if conn is not None:
        row = conn.execute("SELECT value FROM settings WHERE key = 'current_week_override'").fetchone()
    else:
        with db.get_conn() as c:
            row = c.execute("SELECT value FROM settings WHERE key = 'current_week_override'").fetchone()
    if row and row["value"]:
        try:
            datetime.strptime(row["value"], "%Y-%m-%d")
            return row["value"]
        except ValueError:
            pass
    return monday_of(date.today()).isoformat()


def branch_of(week_id: str) -> str:
    return f"week-{week_id}"


def ensure_week(conn, week_id: str, user: dict | None = None) -> None:
    """确保周记录存在；新建周时自动继承上一周的备注（便于新周快速小幅修改）。
    INSERT OR IGNORE：并发首次访问同一新周时不会触发 UNIQUE 冲突 500。"""
    now = db.now_str()
    cur = conn.execute(
        "INSERT OR IGNORE INTO weeks (id, start_date, note, prepared_by, created_at, updated_at) VALUES (?,?,?,?,?,?)",
        (week_id, week_id, "", "", now, now),
    )
    if cur.rowcount == 0:
        return  # 已存在（并发下另一请求已创建）
    prev = conn.execute("SELECT id, note FROM weeks WHERE id < ? ORDER BY id DESC LIMIT 1",
                        (week_id,)).fetchone()
    inherited_note = prev["note"] if prev else ""
    if inherited_note:
        conn.execute("UPDATE weeks SET note = ? WHERE id = ?", (inherited_note, week_id))
        snap = {"note": inherited_note, "prepared_by": "", "entries": []}
        author = (user["display_name"] or user["username"]) if user else "系统"
        conn.execute(
            "INSERT INTO revisions (branch, week_id, author, message, action, snapshot, created_at) VALUES (?,?,?,?,?,?,?)",
            (branch_of(week_id), week_id, author, "新的一周：自动继承上周备注", "inherit",
             json.dumps(snap, ensure_ascii=False), now),
        )


def load_entries(conn, week_id: str):
    return conn.execute(
        """SELECT * FROM entries WHERE week_id = ?
           ORDER BY day, CASE period WHEN 'am' THEN 0 WHEN 'pm' THEN 1 ELSE 2 END, seq, id""",
        (week_id,)).fetchall()


def load_flex_entries(conn, week_id: str):
    """不定期会议（无日期/时间，按 seq 排序）。"""
    return conn.execute(
        """SELECT * FROM flex_entries WHERE week_id = ?
           ORDER BY seq, id""", (week_id,)).fetchall()


def _flex_dict(e) -> dict:
    return {
        "id": e["id"], "seq": e["seq"],
        "title": e["title"], "content": e["content"],
        "location": e["location"], "participants": e["participants"],
        "organizer": e["organizer"], "org_unit": e["org_unit"], "org_person": e["org_person"],
        "remark": e["remark"], "label": e["label"],
        "created_at": e["created_at"], "updated_at": e["updated_at"],
        "created_by": e["created_by"], "updated_by": e["updated_by"],
    }


def week_payload(conn, week_id: str) -> dict:
    row = conn.execute("SELECT * FROM weeks WHERE id = ?", (week_id,)).fetchone()
    if not row:
        return None
    entries = []
    for e in load_entries(conn, week_id):
        entries.append({
            "id": e["id"], "day": e["day"], "period": e["period"], "seq": e["seq"],
            "time": e["time"], "time_end": e["time_end"],
            "title": e["title"], "content": e["content"],
            "location": e["location"], "participants": e["participants"],
            "organizer": e["organizer"], "org_unit": e["org_unit"], "org_person": e["org_person"],
            "remark": e["remark"], "label": e["label"],
            "created_at": e["created_at"], "updated_at": e["updated_at"],
            "created_by": e["created_by"], "updated_by": e["updated_by"],
        })
    head = conn.execute(
        "SELECT id, author, message, created_at FROM revisions WHERE branch = ? ORDER BY id DESC LIMIT 1",
        (branch_of(week_id),),
    ).fetchone()
    rev_count = conn.execute(
        "SELECT COUNT(*) c FROM revisions WHERE branch = ?", (branch_of(week_id),)
    ).fetchone()["c"]
    week_start = datetime.strptime(week_id, "%Y-%m-%d").date()
    days = [{"date": (week_start + timedelta(days=i)).isoformat(), "name": config.WEEKDAYS[i]}
            for i in range(7)]
    return {
        "id": week_id, "start_date": week_id,
        "days": days,
        "note": row["note"], "prepared_by": row["prepared_by"],
        "entries": entries,
        "flex_entries": [_flex_dict(e) for e in load_flex_entries(conn, week_id)],
        "created_at": row["created_at"], "updated_at": row["updated_at"],
        "revision": {"branch": branch_of(week_id), "count": rev_count,
                     "head": dict(head) if head else None},
    }


def week_snapshot(conn, week_id: str) -> dict:
    row = conn.execute("SELECT note, prepared_by FROM weeks WHERE id = ?", (week_id,)).fetchone()
    snap = {"note": row["note"], "prepared_by": row["prepared_by"], "entries": [], "flex_entries": []}
    for e in load_entries(conn, week_id):
        snap["entries"].append({
            "id": e["id"], "day": e["day"], "period": e["period"], "seq": e["seq"],
            "time": e["time"], "time_end": e["time_end"],
            "title": e["title"], "content": e["content"],
            "location": e["location"], "participants": e["participants"],
            "organizer": e["organizer"], "org_unit": e["org_unit"], "org_person": e["org_person"],
            "remark": e["remark"], "label": e["label"],
        })
    for f in load_flex_entries(conn, week_id):
        snap["flex_entries"].append({
            "id": f["id"], "seq": f["seq"],
            "title": f["title"], "content": f["content"],
            "location": f["location"], "participants": f["participants"],
            "organizer": f["organizer"], "org_unit": f["org_unit"], "org_person": f["org_person"],
            "remark": f["remark"], "label": f["label"],
        })
    return snap


def record_revision(conn, week_id: str, user: dict, action: str, message: str) -> int:
    snap = week_snapshot(conn, week_id)
    cur = conn.execute(
        "INSERT INTO revisions (branch, week_id, author, message, action, snapshot, created_at) VALUES (?,?,?,?,?,?,?)",
        (branch_of(week_id), week_id, user["display_name"] or user["username"],
         message, action, json.dumps(snap, ensure_ascii=False), db.now_str()),
    )
    conn.execute("UPDATE weeks SET updated_at = ? WHERE id = ?", (db.now_str(), week_id))
    return cur.lastrowid


def compose_organizer(unit: str, person: str, legacy: str = "") -> str:
    """主办展示串 = 单位 + 人 + 主办；单位/人分开填写时自动组合。"""
    unit, person = unit.strip(), person.strip()
    if unit or person:
        return f"{unit}{person}主办"
    return legacy.strip()


def check_editable(week_id: str, user: dict) -> None:
    if user["role"] == "admin" or config.ALLOW_EDIT_PAST:
        return
    if week_id != current_week_id():
        raise HTTPException(status_code=403, detail="仅本周会议可编辑，历史周为只读（回溯查看）")


def _field_diff(old: dict, new: dict) -> list:
    names = {"time": "时间", "time_end": "预期结束时间", "title": "标题", "content": "主要内容", "location": "地点",
             "participants": "参与人员", "organizer": "主办", "org_unit": "主办单位",
             "org_person": "主办人", "remark": "备注", "label": "标记"}
    return [names[k] for k, v in names.items() if old.get(k) != new.get(k)]


def _describe_entry(e: dict) -> str:
    day = config.WEEKDAYS[e["day"] - 1] if 1 <= e["day"] <= 7 else f"周{e['day']}"
    period = {"am": "上午", "pm": "下午", "ev": "晚上"}.get(e["period"], e["period"])
    loc = e["location"].strip()
    t = e["time"].strip() or "—"
    if e.get("time_end"):
        t += f"~{e['time_end'].strip()}"
    return f"{day}·{period}·{t}" + (f"·{loc}" if loc else "")


# ---------------------------------------------------------------- 页面固定文案
class UICopyIn(BaseModel):
    values: dict[str, str] = Field(default_factory=dict)
    reset_keys: list[str] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_values(cls, value):
        # 兼容早期客户端直接提交 values 对象，同时保持新协议的 values + reset_keys。
        if isinstance(value, dict) and "values" not in value and "reset_keys" not in value:
            return {"values": value}
        return value


@router.get("/ui-copy")
def get_ui_copy():
    """公开读取合并后的固定文案；响应明确禁止缓存。"""
    with db.get_conn() as conn:
        payload = ui_copy.public_payload(conn)
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


@router.get("/ui-copy/catalog")
def get_ui_copy_catalog(user: dict = Depends(current_user)):
    """读取受控目录及当前覆盖值，仅管理员可用。"""
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可管理界面文案")
    with db.get_conn() as conn:
        return ui_copy.catalog_payload(conn)


@router.put("/ui-copy")
def put_ui_copy(body: UICopyIn, user: dict = Depends(current_user)):
    """管理员批量保存或恢复固定文案；输入严格按纯文本白名单校验。"""
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可管理界面文案")
    try:
        with db.get_conn() as conn:
            payload = ui_copy.apply_update(conn, body.values, body.reset_keys, user)
    except ui_copy.UICopyValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- 元信息 / 周
@router.get("/meta")
def meta():
    today = date.today()
    override = None
    with db.get_conn() as conn:
        r = conn.execute(
            "SELECT value, updated_by, updated_at FROM settings WHERE key = 'current_week_override'").fetchone()
        if r and r["value"]:
            override = {"week_start": r["value"], "updated_by": r["updated_by"],
                        "updated_at": r["updated_at"]}
    return {
        "today": today.isoformat(),
        "current_week_start": current_week_id(),
        "current_week_override": override,      # 管理员矫正的当前周（未矫正为 null）
        "weekdays": config.WEEKDAYS,
        "server_time": db.now_str(),            # 服务器实时时间
        "edit_past_allowed": config.ALLOW_EDIT_PAST,
    }


# ---------------------------------------------------------------- 管理员矫正当前周
class WeekOverrideIn(BaseModel):
    week_start: str   # 任意日期，服务端自动对齐到所在周的周一


@router.put("/settings/current_week")
def set_current_week(body: WeekOverrideIn, user: dict = Depends(current_user)):
    """管理员矫正当前周（内网时钟不可靠场景）。普通编辑者无权限。"""
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可矫正当前周")
    try:
        d = datetime.strptime(body.week_start[:10], "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="日期格式应为 YYYY-MM-DD")
    week_id = monday_of(d).isoformat()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('current_week_override',?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, "
            "updated_by=excluded.updated_by",
            (week_id, db.now_str(), user["display_name"] or user["username"]))
    return {"ok": True, "current_week_start": week_id, "current_week_override": week_id}


@router.delete("/settings/current_week")
def clear_current_week(user: dict = Depends(current_user)):
    """取消矫正，恢复按服务器时间自动计算当前周。"""
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可矫正当前周")
    with db.get_conn() as conn:
        conn.execute("DELETE FROM settings WHERE key = 'current_week_override'")
    return {"ok": True, "current_week_start": current_week_id(), "current_week_override": None}


# ---------------------------------------------------------------- 二维码跨网同步（接收导入）
class WeekImportIn(BaseModel):
    """通过二维码传输的整周数据（发送端 = 某周完整 payload 的节选）。"""
    id: str = Field(max_length=12)                       # 周标识（周一日期）
    note: str = Field(default="", max_length=2000)
    prepared_by: str = Field(default="", max_length=100)
    entries: list["EntryIn"] = Field(default_factory=list, max_length=MAX_IMPORT_ENTRIES)
    flex_entries: list["FlexEntryIn"] = Field(default_factory=list, max_length=MAX_IMPORT_ENTRIES)


@router.post("/weeks/import")
def import_week(body: WeekImportIn, user: dict = Depends(current_user)):
    """管理员接收二维码同步：导入整周数据到服务器数据库（覆盖该周内容），
    并把收方"当前周"矫正为收到的周（同步时间日期）。"""
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可接收二维码同步")
    if len(body.entries) > MAX_IMPORT_ENTRIES:
        raise HTTPException(status_code=422,
                            detail=f"单周会议数量过多（最多 {MAX_IMPORT_ENTRIES} 条）")
    week_id = _week_id_or_400(body.id)
    name = user["display_name"] or user["username"]
    now = db.now_str()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute("DELETE FROM entries WHERE week_id = ?", (week_id,))
        for e in body.entries:
            conn.execute(
                """INSERT INTO entries (week_id, day, period, seq, time, time_end, title, content, location,
                                        participants, organizer, org_unit, org_person, remark, label,
                                        created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, e.day, e.period, e.seq, e.time.strip(), e.time_end.strip(),
                 e.title.strip(), e.content.strip(), e.location.strip(), e.participants.strip(),
                 compose_organizer(e.org_unit, e.org_person, e.organizer),
                 e.org_unit.strip(), e.org_person.strip(), e.remark.strip(), e.label.strip(),
                 now, now, name, name),
            )
        conn.execute("DELETE FROM flex_entries WHERE week_id = ?", (week_id,))
        for f in body.flex_entries:
            conn.execute(
                """INSERT INTO flex_entries (week_id, seq, title, content, location, participants,
                                             organizer, org_unit, org_person, remark, label,
                                             created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, f.seq, f.title.strip(), f.content.strip(), f.location.strip(),
                 f.participants.strip(), compose_organizer(f.org_unit, f.org_person, f.organizer),
                 f.org_unit.strip(), f.org_person.strip(), f.remark.strip(), f.label.strip(),
                 now, now, name, name),
            )
        conn.execute("UPDATE weeks SET note = ?, prepared_by = ? WHERE id = ?",
                     (body.note.strip(), body.prepared_by.strip(), week_id))
        extra = f"、不定期 {len(body.flex_entries)} 场" if body.flex_entries else ""
        record_revision(conn, week_id, user, "import",
                        f"通过二维码同步接收（{len(body.entries)} 场会议{extra}）")
        # 同步时间日期：收方当前周矫正为收到的周
        conn.execute(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('current_week_override',?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, "
            "updated_by=excluded.updated_by",
            (week_id, now, name))
    payload = None
    with db.get_conn() as conn:
        payload = week_payload(conn, week_id)
    payload["current_week_override"] = week_id
    payload["imported_from_qr"] = True
    return payload


@router.get("/weeks")
def list_weeks():
    with db.get_conn() as conn:
        rows = conn.execute(
            """SELECT w.*,
                      (SELECT COUNT(*) FROM entries e WHERE e.week_id = w.id) AS entry_count,
                      (SELECT COUNT(*) FROM revisions r WHERE r.week_id = w.id) AS rev_count
               FROM weeks w ORDER BY w.start_date DESC""").fetchall()
        return [{
            "id": r["id"], "start_date": r["id"], "entry_count": r["entry_count"],
            "rev_count": r["rev_count"], "prepared_by": r["prepared_by"],
            "updated_at": r["updated_at"],
        } for r in rows]


@router.get("/weeks/current")
def get_current_week():
    with db.get_conn() as conn:
        ensure_week(conn, current_week_id())
        payload = week_payload(conn, current_week_id())
        payload["is_current"] = True
        payload["editable"] = True
        return payload


@router.get("/weeks/by-date/{ds}")
def get_week_by_date(ds: str):
    try:
        d = datetime.strptime(ds[:10], "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="日期格式应为 YYYY-MM-DD")
    week_id = monday_of(d).isoformat()
    with db.get_conn() as conn:
        ensure_week(conn, week_id)
        payload = week_payload(conn, week_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="周不存在")
        payload["is_current"] = week_id == current_week_id()
        return payload


@router.get("/weeks/{week_id}/detail")
def get_week_detail(week_id: str, user: dict | None = Depends(current_user_optional)):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        payload = week_payload(conn, week_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="周不存在")
        payload["is_current"] = week_id == current_week_id()
        payload["editable"] = bool(user and (user["role"] == "admin" or config.ALLOW_EDIT_PAST
                                             or week_id == current_week_id()))
        payload["user"] = user
        return payload


# ---------------------------------------------------------------- 条目 CRUD
class EntryIn(BaseModel):
    day: int = Field(ge=1, le=7)
    period: str = Field(pattern="^(am|pm)$")   # am 上午 / pm 下午（12:00 分界，晚上并入下午）
    seq: int = Field(default=0, ge=0)
    time: str = Field(default="", max_length=60)
    time_end: str = Field(default="", max_length=60)     # 预期结束时间
    title: str = Field(default="", max_length=200)       # 会议标题
    content: str = Field(default="", max_length=2000)    # 主要内容
    location: str = Field(default="", max_length=120)
    participants: str = Field(default="", max_length=500)
    organizer: str = Field(default="", max_length=200)   # 兼容旧数据/导入（由单位+人组合）
    org_unit: str = Field(default="", max_length=100)    # 主办单位
    org_person: str = Field(default="", max_length=100)  # 主办人
    remark: str = Field(default="", max_length=500)
    label: str = Field(default="", max_length=20)        # 标记/字样（选填，显示在时间前，如：带报批）

    @model_validator(mode="after")
    def _align_period_with_time(self):
        """服务端强制 12:00 分界规则：time 可解析小时时，period 与其自动对齐
        （5 点前视为未定义，保持客户端原值），保证入库数据统计口径一致。"""
        if self.time:
            m = re.match(r"\s*(\d{1,2})\s*[:：点]", self.time)
            if m:
                h = int(m.group(1))
                if 5 <= h < 12 and self.period != "am":
                    self.period = "am"
                elif h >= 12 and self.period != "pm":
                    self.period = "pm"
        return self


class EntryUpdateIn(BaseModel):
    """更新用：所有字段可省略；省略（None）表示保持原值，避免 CLI/脚本误清空字段。"""
    day: int | None = Field(default=None, ge=1, le=7)
    period: str | None = Field(default=None, pattern="^(am|pm)$")
    seq: int | None = Field(default=None, ge=0)
    time: str | None = Field(default=None, max_length=60)
    time_end: str | None = Field(default=None, max_length=60)
    title: str | None = Field(default=None, max_length=200)
    content: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=120)
    participants: str | None = Field(default=None, max_length=500)
    organizer: str | None = Field(default=None, max_length=200)
    org_unit: str | None = Field(default=None, max_length=100)
    org_person: str | None = Field(default=None, max_length=100)
    remark: str | None = Field(default=None, max_length=500)
    label: str | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def _align_period_with_time(self):
        if self.period in ("am", "pm") and self.time:
            m = re.match(r"\s*(\d{1,2})\s*[:：点]", self.time)
            if m:
                h = int(m.group(1))
                if 5 <= h < 12 and self.period != "am":
                    self.period = "am"
                elif h >= 12 and self.period != "pm":
                    self.period = "pm"
        return self


# 不定期会议（无固定日期/时间，按周归属）：标题必填，其余字段选填
class FlexEntryIn(BaseModel):
    seq: int = Field(default=0, ge=0)
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(default="", max_length=2000)
    location: str = Field(default="", max_length=120)
    participants: str = Field(default="", max_length=500)
    organizer: str = Field(default="", max_length=200)
    org_unit: str = Field(default="", max_length=100)
    org_person: str = Field(default="", max_length=100)
    remark: str = Field(default="", max_length=500)
    label: str = Field(default="", max_length=20)

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, v):
        if not str(v).strip():
            raise ValueError("会议标题不能为空")
        return v


class FlexEntryUpdateIn(BaseModel):
    """更新用：省略（None）表示保持原值，与 EntryUpdateIn 一致。"""
    seq: int | None = Field(default=None, ge=0)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=120)
    participants: str | None = Field(default=None, max_length=500)
    organizer: str | None = Field(default=None, max_length=200)
    org_unit: str | None = Field(default=None, max_length=100)
    org_person: str | None = Field(default=None, max_length=100)
    remark: str | None = Field(default=None, max_length=500)
    label: str | None = Field(default=None, max_length=20)

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, v):
        if v is not None and not str(v).strip():
            raise ValueError("会议标题不能为空")
        return v


# 备注 / 制表人：独立模型并限长（原来裸 dict 无校验，可写入超大文本）
class NoteIn(BaseModel):
    note: str = Field(default="", max_length=2000)


class PreparedByIn(BaseModel):
    prepared_by: str = Field(default="", max_length=100)


@router.post("/weeks/{week_id}/entries")
def create_entry(week_id: str, body: EntryIn, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    if not body.time.strip():
        raise HTTPException(status_code=422, detail="开会时间不能为空（格式示例：8:00 或 8:00-9:00）")
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        cur = conn.execute(
            """INSERT INTO entries (week_id, day, period, seq, time, time_end, title, content, location,
                                    participants, organizer, org_unit, org_person, remark, label,
                                    created_at, updated_at, created_by, updated_by)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (week_id, body.day, body.period, body.seq, body.time.strip(), body.time_end.strip(),
             body.title.strip(), body.content.strip(), body.location.strip(),
             body.participants.strip(),
             compose_organizer(body.org_unit, body.org_person, body.organizer),
             body.org_unit.strip(), body.org_person.strip(), body.remark.strip(), body.label.strip(),
             db.now_str(), db.now_str(),
             user["display_name"] or user["username"], user["display_name"] or user["username"]),
        )
        eid = cur.lastrowid
        e = conn.execute("SELECT * FROM entries WHERE id = ?", (eid,)).fetchone()
        rev_id = record_revision(conn, week_id, user, "create",
                                 f"新增会议：{_describe_entry(dict(e))}")
        return {"ok": True, "entry": dict(e), "revision_id": rev_id}


@router.put("/weeks/{week_id}/entries/{eid}")
def update_entry(week_id: str, eid: int, body: EntryUpdateIn, user: dict = Depends(current_user)):
    """部分更新：只修改显式提供的字段（网页端提交完整表单，CLI/脚本可只改个别字段，
    不会把未提供的标题/参与人/备注清空）。"""
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    if body.time is not None and not body.time.strip():
        raise HTTPException(status_code=422, detail="开会时间不能为空（格式示例：8:00 或 8:00-9:00）")
    with db.get_conn() as conn:
        old = conn.execute("SELECT * FROM entries WHERE id = ? AND week_id = ?", (eid, week_id)).fetchone()
        if not old:
            raise HTTPException(status_code=404, detail="会议不存在")
        fields, values, provided = [], [], set()
        for f in ("day", "period", "seq", "time", "time_end", "title", "content", "location",
                  "participants", "organizer", "org_unit", "org_person", "remark", "label"):
            v = getattr(body, f)
            if v is None:
                continue
            if isinstance(v, str):
                v = v.strip()
            fields.append(f"{f}=?")
            values.append(v)
            provided.add(f)
        # 主办展示串：单位/人任一被提供时按新值组合（未被提供的保持原值）
        if "org_unit" in provided or "org_person" in provided:
            unit = getattr(body, "org_unit")
            unit = unit.strip() if unit is not None else old["org_unit"]
            person = getattr(body, "org_person")
            person = person.strip() if person is not None else old["org_person"]
            if "organizer" not in provided:
                fields.append("organizer=?")
                values.append(compose_organizer(unit, person, old["organizer"]))
        if not fields:
            return {"ok": True, "entry": dict(old), "revision_id": None, "unchanged": True}
        fields.append("updated_at=?")
        values.append(db.now_str())
        fields.append("updated_by=?")
        values.append(user["display_name"] or user["username"])
        values.append(eid)
        conn.execute(f"UPDATE entries SET {', '.join(fields)} WHERE id=? AND week_id=?",
                     values + [week_id])
        new = conn.execute("SELECT * FROM entries WHERE id = ?", (eid,)).fetchone()
        changed = _field_diff(dict(old), dict(new))
        if not changed:
            # 无实际字段变化（仅元数据刷新）时不生成修订，避免快照膨胀
            return {"ok": True, "entry": dict(new), "revision_id": None, "unchanged": True}
        msg = "修改会议（" + "、".join(changed) + "）：" + _describe_entry(dict(new))
        rev_id = record_revision(conn, week_id, user, "update", msg)
        return {"ok": True, "entry": dict(new), "revision_id": rev_id}


@router.delete("/weeks/{week_id}/entries/{eid}")
def delete_entry(week_id: str, eid: int, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    with db.get_conn() as conn:
        old = conn.execute("SELECT * FROM entries WHERE id = ? AND week_id = ?", (eid, week_id)).fetchone()
        if not old:
            raise HTTPException(status_code=404, detail="会议不存在")
        conn.execute("DELETE FROM entries WHERE id = ?", (eid,))
        record_revision(conn, week_id, user, "delete",
                        f"删除会议：{_describe_entry(dict(old))}")
        return {"ok": True}


# ---------------------------------------------------------------- 不定期会议（无固定日期/时间）
@router.get("/weeks/{week_id}/flex-entries")
def list_flex_entries(week_id: str):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        if conn.execute("SELECT 1 FROM weeks WHERE id = ?", (week_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail="周不存在")
        return {"ok": True, "week_id": week_id,
                "flex_entries": [_flex_dict(e) for e in load_flex_entries(conn, week_id)]}


@router.post("/weeks/{week_id}/flex-entries")
def create_flex_entry(week_id: str, body: FlexEntryIn, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        cur = conn.execute(
            """INSERT INTO flex_entries (week_id, seq, title, content, location, participants,
                                         organizer, org_unit, org_person, remark, label,
                                         created_at, updated_at, created_by, updated_by)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (week_id, body.seq, body.title.strip(), body.content.strip(), body.location.strip(),
             body.participants.strip(),
             compose_organizer(body.org_unit, body.org_person, body.organizer),
             body.org_unit.strip(), body.org_person.strip(), body.remark.strip(), body.label.strip(),
             db.now_str(), db.now_str(),
             user["display_name"] or user["username"], user["display_name"] or user["username"]),
        )
        fid = cur.lastrowid
        e = conn.execute("SELECT * FROM flex_entries WHERE id = ?", (fid,)).fetchone()
        record_revision(conn, week_id, user, "flex_create",
                        f"新增不定期会议：{e['title']}")
        return {"ok": True, "flex_entry": _flex_dict(e)}


@router.put("/weeks/{week_id}/flex-entries/{fid}")
def update_flex_entry(week_id: str, fid: int, body: FlexEntryUpdateIn,
                      user: dict = Depends(current_user)):
    """部分更新：只修改显式提供的字段，不会把未提供的字段清空。"""
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    with db.get_conn() as conn:
        old = conn.execute("SELECT * FROM flex_entries WHERE id = ? AND week_id = ?",
                           (fid, week_id)).fetchone()
        if not old:
            raise HTTPException(status_code=404, detail="不定期会议不存在")
        fields, values, provided = [], [], set()
        for f in _FLEX_KEYS:
            v = getattr(body, f)
            if v is None:
                continue
            fields.append(f"{f}=?")
            values.append(v.strip() if isinstance(v, str) else v)
            provided.add(f)
        # 主办展示串：单位/人任一被提供时按新值组合（未被提供的保持原值）
        if "org_unit" in provided or "org_person" in provided:
            unit = getattr(body, "org_unit")
            unit = unit.strip() if unit is not None else old["org_unit"]
            person = getattr(body, "org_person")
            person = person.strip() if person is not None else old["org_person"]
            if "organizer" not in provided:
                fields.append("organizer=?")
                values.append(compose_organizer(unit, person, old["organizer"]))
        if not fields:
            return {"ok": True, "flex_entry": _flex_dict(old), "unchanged": True}
        fields.append("updated_at=?")
        values.append(db.now_str())
        fields.append("updated_by=?")
        values.append(user["display_name"] or user["username"])
        conn.execute(f"UPDATE flex_entries SET {', '.join(fields)} WHERE id=? AND week_id=?",
                     values + [fid, week_id])
        new = conn.execute("SELECT * FROM flex_entries WHERE id = ?", (fid,)).fetchone()
        record_revision(conn, week_id, user, "flex_update",
                        f"修改不定期会议：{new['title']}")
        return {"ok": True, "flex_entry": _flex_dict(new)}


@router.delete("/weeks/{week_id}/flex-entries/{fid}")
def delete_flex_entry(week_id: str, fid: int, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    with db.get_conn() as conn:
        old = conn.execute("SELECT * FROM flex_entries WHERE id = ? AND week_id = ?",
                           (fid, week_id)).fetchone()
        if not old:
            raise HTTPException(status_code=404, detail="不定期会议不存在")
        conn.execute("DELETE FROM flex_entries WHERE id = ?", (fid,))
        record_revision(conn, week_id, user, "flex_delete",
                        f"删除不定期会议：{old['title']}")
        return {"ok": True}


@router.put("/weeks/{week_id}/note")
def update_note(week_id: str, body: NoteIn, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    note = body.note.strip()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute("UPDATE weeks SET note = ? WHERE id = ?", (note, week_id))
        record_revision(conn, week_id, user, "note", "更新本周备注" if note else "清空本周备注")
        return {"ok": True}


@router.put("/weeks/{week_id}/prepared_by")
def update_prepared_by(week_id: str, body: PreparedByIn, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    name = body.prepared_by.strip()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute("UPDATE weeks SET prepared_by = ? WHERE id = ?", (name, week_id))
        record_revision(conn, week_id, user, "prepared_by", f"更新制表人为：{name or '（空）'}")
        return {"ok": True}


# ---------------------------------------------------------------- 常用快捷选项（录入辅助）
# 高频重复字段：录入时可从下拉快捷选择，也可自行输入并“收藏”/管理
QUICK_FIELDS = {"location": "开会地点", "org_unit": "主办单位",
                "org_person": "主办人", "participants": "参与人员/单位",
                "left_top": "左上角文字", "title": "正标题",
                "remark": "备注", "footer_right": "右下角文字",
                "label": "标记/字样"}


class QuickOptionIn(BaseModel):
    field: str = Field(max_length=20)
    value: str = Field(max_length=120)


@router.get("/quick-options")
def list_quick_options(field: str = Query(default="location")):
    if field not in QUICK_FIELDS:
        raise HTTPException(status_code=400, detail=f"不支持的快捷字段：{field}（可选 {', '.join(QUICK_FIELDS)}）")
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, value FROM quick_options WHERE field = ? ORDER BY value COLLATE NOCASE",
            (field,)).fetchall()
        return {"field": field, "options": [{"id": r["id"], "value": r["value"]} for r in rows]}


@router.post("/quick-options")
def add_quick_option(body: QuickOptionIn, user: dict = Depends(current_user)):
    """编辑者/管理员把当前输入值收藏为常用选项（重复值自动忽略）。"""
    if body.field not in QUICK_FIELDS:
        raise HTTPException(status_code=400, detail=f"不支持的快捷字段：{body.field}")
    value = body.value.strip()
    if not value:
        raise HTTPException(status_code=422, detail="快捷选项内容不能为空")
    name = user["display_name"] or user["username"]
    with db.get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO quick_options (field, value, created_at, created_by) VALUES (?,?,?,?)",
            (body.field, value, db.now_str(), name))
        row = conn.execute("SELECT id FROM quick_options WHERE field=? AND value=?",
                           (body.field, value)).fetchone()
        return {"ok": True, "id": row["id"]}


@router.delete("/quick-options/{oid}")
def delete_quick_option(oid: int, user: dict = Depends(current_user)):
    with db.get_conn() as conn:
        cur = conn.execute("DELETE FROM quick_options WHERE id = ?", (oid,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="快捷选项不存在")
        return {"ok": True}


# ---------------------------------------------------------------- 修订历史（Git 式）
@router.get("/weeks/{week_id}/revisions")
def list_revisions(week_id: str, limit: int = Query(default=200, le=1000)):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT id, branch, author, message, action, created_at FROM revisions "
            "WHERE week_id = ? ORDER BY id DESC LIMIT ?", (week_id, limit)).fetchall()
        return {"branch": branch_of(week_id), "revisions": [dict(r) for r in rows]}


@router.get("/weeks/{week_id}/revisions/{rid}")
def revision_detail(week_id: str, rid: int):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        cur = conn.execute("SELECT * FROM revisions WHERE id = ? AND week_id = ?", (rid, week_id)).fetchone()
        if not cur:
            raise HTTPException(status_code=404, detail="修订不存在")
        prev = conn.execute(
            "SELECT snapshot FROM revisions WHERE week_id = ? AND id < ? ORDER BY id DESC LIMIT 1",
            (week_id, rid)).fetchone()
        cur_snap = json.loads(cur["snapshot"])
        prev_snap = json.loads(prev["snapshot"]) if prev else {"note": "", "prepared_by": "", "entries": []}
        return {
            "id": cur["id"], "author": cur["author"], "message": cur["message"],
            "action": cur["action"], "created_at": cur["created_at"],
            "diff": build_diff(prev_snap, cur_snap),
        }


# 条目在快照中的完整字段集（旧快照可能缺失部分字段）
_ENTRY_KEYS = ("day", "period", "seq", "time", "time_end", "title", "content", "location",
               "participants", "organizer", "org_unit", "org_person", "remark", "label")
# 不定期会议字段集
_FLEX_KEYS = ("seq", "title", "content", "location", "participants",
              "organizer", "org_unit", "org_person", "remark", "label")


def _norm_entry(e: dict) -> dict:
    """把快照条目归一化为完整字段集（缺失字段视为空），避免旧格式快照整体误报“已更新”。"""
    return {k: e.get(k, "") for k in _ENTRY_KEYS}


def build_diff(old: dict, new: dict):
    changes = []
    if old.get("note") != new.get("note"):
        changes.append({"field": "备注", "old": old.get("note") or "（空）",
                        "new": new.get("note") or "（空）"})
    if old.get("prepared_by") != new.get("prepared_by"):
        changes.append({"field": "制表人", "old": old.get("prepared_by") or "（空）",
                        "new": new.get("prepared_by") or "（空）"})
    om = {e["id"]: _norm_entry(e) for e in old.get("entries", [])}
    nm = {e["id"]: _norm_entry(e) for e in new.get("entries", [])}
    for eid, n in nm.items():
        if eid not in om:
            changes.append({"field": "会议", "kind": "added", "entry": n})
        elif om[eid] != n:
            diffs = _field_diff(om[eid], n)
            changes.append({"field": "会议（" + "、".join(diffs) + "）",
                            "kind": "updated", "entry": n})
    for eid, o in om.items():
        if eid not in nm:
            changes.append({"field": "会议", "kind": "removed", "entry": o})
    return changes


@router.post("/weeks/{week_id}/revisions/{rid}/revert")
def revert_revision(week_id: str, rid: int, user: dict = Depends(current_user)):
    week_id = _week_id_or_400(week_id)
    check_editable(week_id, user)
    with db.get_conn() as conn:
        cur = conn.execute("SELECT * FROM revisions WHERE id = ? AND week_id = ?", (rid, week_id)).fetchone()
        if not cur:
            raise HTTPException(status_code=404, detail="修订不存在")
        snap = json.loads(cur["snapshot"])
        # 旧版快照可能缺少 time_end/title/content/org_unit/org_person 等字段：
        # 回滚时缺失字段用当前数据填充（而非清空），避免回滚丢数据
        cur_rows = {r["id"]: dict(r) for r in conn.execute(
            "SELECT * FROM entries WHERE week_id = ?", (week_id,)).fetchall()}
        conn.execute("DELETE FROM entries WHERE week_id = ?", (week_id,))
        for e in snap["entries"]:
            merged = {k: e.get(k, cur_rows.get(e["id"], {}).get(k, "")) for k in _ENTRY_KEYS}
            conn.execute(
                """INSERT OR REPLACE INTO entries
                   (id, week_id, day, period, seq, time, time_end, title, content, location, participants,
                    organizer, org_unit, org_person, remark, label,
                    created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (e["id"], week_id, merged["day"], merged["period"], merged["seq"], merged["time"],
                 merged["time_end"], merged["title"], merged["content"], merged["location"],
                 merged["participants"], merged["organizer"], merged["org_unit"], merged["org_person"],
                 merged["remark"], merged["label"], db.now_str(), db.now_str(),
                 user["display_name"] or user["username"], user["display_name"] or user["username"]),
            )
        conn.execute("UPDATE weeks SET note = ?, prepared_by = ? WHERE id = ?",
                     (snap["note"], snap["prepared_by"], week_id))
        # 不定期会议：旧快照无 flex_entries（功能上线前）时保留现有，避免回滚误删数据
        if "flex_entries" in snap:
            cur_flex = {r["id"]: dict(r) for r in conn.execute(
                "SELECT * FROM flex_entries WHERE week_id = ?", (week_id,)).fetchall()}
            conn.execute("DELETE FROM flex_entries WHERE week_id = ?", (week_id,))
            for f in snap["flex_entries"]:
                merged = {k: f.get(k, cur_flex.get(f["id"], {}).get(k, "")) for k in _FLEX_KEYS}
                conn.execute(
                    """INSERT OR REPLACE INTO flex_entries
                       (id, week_id, seq, title, content, location, participants,
                        organizer, org_unit, org_person, remark, label,
                        created_at, updated_at, created_by, updated_by)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (f["id"], week_id, merged["seq"], merged["title"], merged["content"],
                     merged["location"], merged["participants"], merged["organizer"],
                     merged["org_unit"], merged["org_person"], merged["remark"], merged["label"],
                     db.now_str(), db.now_str(),
                     user["display_name"] or user["username"],
                     user["display_name"] or user["username"]),
                )
        record_revision(conn, week_id, user, "revert", f"回滚至修订 #{rid}（{cur['message']}）")
        return {"ok": True}


# ---------------------------------------------------------------- 导出
def _csv_safe(v) -> str:
    """CSV 公式注入防护：单元格以 = + - @ 或制表/换行开头时加 ' 前缀，
    避免用 Excel 打开时被当作公式/DDE 执行。"""
    s = str(v if v is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@router.get("/export/weeks/{week_id}.json")
def export_json(week_id: str):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        payload = week_payload(conn, week_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="周不存在")
    from fastapi.responses import Response
    return Response(json.dumps(payload, ensure_ascii=False, indent=2),
                    media_type="application/json; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="week-{week_id}.json"'})


@router.get("/export/weeks/{week_id}.csv")
def export_csv(week_id: str):
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        entries = load_entries(conn, week_id)
        row = conn.execute("SELECT note, prepared_by FROM weeks WHERE id = ?", (week_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="周不存在")
        note, prepared_by = row["note"], row["prepared_by"]
    from fastapi.responses import Response
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["日期", "星期", "时段", "序号", "开会时间", "预期结束时间", "会议标题", "主要内容",
                "开会地点", "参与人员", "主办单位", "主办人", "主办", "备注"])
    for e in entries:
        d = (datetime.strptime(week_id, "%Y-%m-%d").date() + timedelta(days=e["day"] - 1)).isoformat()
        w.writerow([d, config.WEEKDAYS[e["day"] - 1],
                    {"am": "上午", "pm": "下午"}.get(e["period"], e["period"]),
                    e["seq"], _csv_safe(e["time"]), _csv_safe(e["time_end"]), _csv_safe(e["title"]),
                    _csv_safe(e["content"]), _csv_safe(e["location"]),
                    _csv_safe(e["participants"]), _csv_safe(e["org_unit"]), _csv_safe(e["org_person"]),
                    _csv_safe(e["organizer"]), _csv_safe(e["remark"])])
    w.writerow([])
    w.writerow(["制表人", _csv_safe(prepared_by)])
    w.writerow(["备注", _csv_safe(note)])
    data = "\ufeff" + buf.getvalue()  # BOM 便于 Excel 打开中文
    return Response(data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="week-{week_id}.csv"'})


# ---------------------------------------------------------------- 纸质汇表（PDF）与页面配置
class PaperConfigIn(BaseModel):
    left_top: str = Field(default="", max_length=200)
    title: str = Field(default="", max_length=200)
    week_text: str = Field(default="", max_length=100)
    prepared_date: str = Field(default="", max_length=60)
    remark: str = Field(default="", max_length=1000)
    footer_right: str = Field(default="", max_length=200)


@router.get("/paper-config")
def get_paper_config():
    """纸质汇表各输入框的默认文字（配置文件 data/paper_config.json，非 .env）。"""
    return paper.load_config()


@router.put("/paper-config")
def put_paper_config(body: PaperConfigIn, user: dict = Depends(current_user)):
    cfg = paper.save_config(body.model_dump())
    return {"ok": True, "config": cfg}


@router.get("/export/weeks/{week_id}.pdf")
def export_pdf(week_id: str,
               left_top: str = "", title: str = "", week_text: str = "",
               prepared_date: str = "", remark: str = "", footer_right: str = "",
               inline: int = Query(default=0)):
    """一键生成 A4 横向纸质汇表 PDF。参数缺省时使用配置文件中的默认文字。
    inline=1 时以 inline 方式返回（供全屏查看器 iframe 内嵌显示；默认 attachment 下载）。"""
    week_id = _week_id_or_400(week_id)
    with db.get_conn() as conn:
        row = conn.execute("SELECT note FROM weeks WHERE id=?", (week_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="周不存在")
        entries = [dict(r) for r in load_entries(conn, week_id)]
        flex_entries = [dict(r) for r in load_flex_entries(conn, week_id)]
        week_note = row["note"] or ""
        # 页面文案设置同步影响 PDF：时段/星期/不定期栏标题/备注前缀等与网页共用同一份配置
        copy_values, _, _ = ui_copy.merged_values(conn)
    cfg = paper.load_config()
    for k, v in (("left_top", left_top), ("title", title), ("week_text", week_text),
                 ("prepared_date", prepared_date), ("remark", remark), ("footer_right", footer_right)):
        if v:
            cfg[k] = v
    data = paper.build_pdf(week_id, entries, cfg, week_note, flex_entries, copy_values)
    from fastapi.responses import Response
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition":
                             f"{'inline' if inline else 'attachment'}; "
                             f'filename="weekly-schedule-{week_id}.pdf"'})


# ---------------------------------------------------------------- JSON 导入（导出文件导回 / 独立入口）
class JsonImportIn(BaseModel):
    data: str = Field(max_length=5_000_000)


@router.post("/weeks/import-json")
def import_json(body: JsonImportIn, user: dict = Depends(current_user)):
    """按「导出 JSON」格式（或二维码整周 payload）导入某周：覆盖该周内容、生成一条修订记录，
    不改变当前周（与传输接收不同，纯数据导入）。"""
    try:
        payload = json.loads(body.data)
    except Exception:
        raise HTTPException(status_code=422, detail="JSON 格式无效")
    if not isinstance(payload, dict) or not payload.get("id") or not isinstance(payload.get("entries"), list):
        raise HTTPException(status_code=422,
                            detail="JSON 缺少必需字段：id、entries（可先导出 JSON 参考格式）")
    week_id = _week_id_or_400(payload["id"])
    if len(payload["entries"]) > MAX_IMPORT_ENTRIES:
        raise HTTPException(status_code=422, detail=f"单周会议数量过多（最多 {MAX_IMPORT_ENTRIES} 条）")
    entries, errors = [], []
    for ln, raw in enumerate(payload["entries"], start=1):
        if not isinstance(raw, dict):
            errors.append(f"第 {ln} 条：不是对象")
            continue
        try:
            entry = EntryIn(
                day=int(raw.get("day", 1)), period=raw.get("period", ""),
                seq=int(raw.get("seq", 0) or 0), time=raw.get("time", ""),
                time_end=raw.get("time_end", "") or "", title=raw.get("title", "") or "",
                content=raw.get("content", "") or "", location=raw.get("location", "") or "",
                participants=raw.get("participants", "") or "", org_unit=raw.get("org_unit", "") or "",
                org_person=raw.get("org_person", "") or "", organizer=raw.get("organizer", "") or "",
                remark=raw.get("remark", "") or "", label=raw.get("label", "") or "")
        except Exception as ex:
            errors.append(f"第 {ln} 条：{ex}")
            continue
        entries.append(entry)
    # 不定期会议（无日期/时间）：JSON 可含 flex_entries，缺失视为空（覆盖该周）
    flex_entries, flex_errs = [], []
    for fln, raw in enumerate(payload.get("flex_entries") or [], start=1):
        if not isinstance(raw, dict):
            flex_errs.append(f"不定期 第 {fln} 条：不是对象")
            continue
        try:
            fe = FlexEntryIn(
                seq=int(raw.get("seq", 0) or 0), title=raw.get("title", "") or "",
                content=raw.get("content", "") or "", location=raw.get("location", "") or "",
                participants=raw.get("participants", "") or "", org_unit=raw.get("org_unit", "") or "",
                org_person=raw.get("org_person", "") or "", organizer=raw.get("organizer", "") or "",
                remark=raw.get("remark", "") or "", label=raw.get("label", "") or "")
        except Exception as ex:
            flex_errs.append(f"不定期 第 {fln} 条：{ex}")
            continue
        flex_entries.append(fe)
    errors = errors + flex_errs
    if errors:
        raise HTTPException(status_code=422,
                            detail="导入失败（已整体取消，未写入任何数据）：\n" + "\n".join(errors[:20]))
    if not entries and not flex_entries:
        raise HTTPException(status_code=422, detail="JSON 中没有有效会议数据")
    check_editable(week_id, user)
    name = user["display_name"] or user["username"]
    now = db.now_str()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute("DELETE FROM entries WHERE week_id = ?", (week_id,))
        conn.execute("DELETE FROM flex_entries WHERE week_id = ?", (week_id,))
        conn.execute("UPDATE weeks SET note = ?, prepared_by = ? WHERE id = ?",
                     (str(payload.get("note") or "").strip(),
                      str(payload.get("prepared_by") or "").strip(), week_id))
        for e in entries:
            conn.execute(
                """INSERT INTO entries (week_id, day, period, seq, time, time_end, title, content, location,
                                        participants, organizer, org_unit, org_person, remark, label,
                                        created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, e.day, e.period, e.seq, e.time.strip(), e.time_end.strip(),
                 e.title.strip(), e.content.strip(), e.location.strip(), e.participants.strip(),
                 compose_organizer(e.org_unit, e.org_person, e.organizer),
                 e.org_unit.strip(), e.org_person.strip(), e.remark.strip(), e.label.strip(),
                 now, now, name, name),
            )
        for fe in flex_entries:
            conn.execute(
                """INSERT INTO flex_entries (week_id, seq, title, content, location, participants,
                                             organizer, org_unit, org_person, remark, label,
                                             created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, fe.seq, fe.title.strip(), fe.content.strip(), fe.location.strip(),
                 fe.participants.strip(), compose_organizer(fe.org_unit, fe.org_person, fe.organizer),
                 fe.org_unit.strip(), fe.org_person.strip(), fe.remark.strip(), fe.label.strip(),
                 now, now, name, name),
            )
        extra = f"、不定期 {len(flex_entries)} 场" if flex_entries else ""
        record_revision(conn, week_id, user, "import", f"JSON 导入（{len(entries)} 场会议{extra}）")
    return {"ok": True, "week_id": week_id, "imported": len(entries),
            "flex_imported": len(flex_entries)}


# ---------------------------------------------------------------- CSV 导入（Excel 填表导回）
class CsvImportIn(BaseModel):
    csv: str = Field(max_length=2_000_000)


@router.post("/weeks/import-csv")
def import_csv(body: CsvImportIn, user: dict = Depends(current_user)):
    """按「导出 CSV」格式解析并导入某周（覆盖该周会议内容，生成一条修订记录，不改当前周）。
    要求 CSV 同一周内的日期；缺少必需列或行格式错误时整体拒绝导入并逐行提示。"""
    import csv as _csv_mod
    text = body.csv.lstrip("\ufeff")
    rows = list(_csv_mod.reader(io.StringIO(text)))
    if not rows:
        raise HTTPException(status_code=422, detail="CSV 内容为空")
    header = [str(h).strip() for h in rows[0]]
    csv_cols = ["日期", "星期", "时段", "序号", "开会时间", "预期结束时间", "会议标题", "主要内容",
                "开会地点", "参与人员", "主办单位", "主办人", "主办", "备注"]
    idx = {name: header.index(name) for name in csv_cols if name in header}
    if "日期" not in idx or "开会时间" not in idx:
        raise HTTPException(status_code=422,
                            detail="CSV 缺少必需列：日期、开会时间（可先导出 CSV 参考格式）")

    def g(row, name):
        i = idx.get(name)
        return str(row[i]).strip() if i is not None and i < len(row) else ""

    entries, week_id, errors = [], None, []
    for ln, row in enumerate(rows[1:], start=2):
        if not row or not any(str(v).strip() for v in row):
            continue
        ds, t = g(row, "日期"), g(row, "开会时间")
        if not ds and not t:
            continue
        # 表尾附加行（如「制表人,李四」「备注,…」）：日期列不是合法日期 → 跳过
        if ds and not re.match(r"^\s*\d{4}[-/]\d{1,2}[-/]\d{1,2}", ds):
            continue
        if not ds or not t:
            errors.append(f"第 {ln} 行：缺少 日期 或 开会时间")
            continue
        try:
            d = datetime.strptime(ds[:10], "%Y-%m-%d").date()
        except ValueError:
            try:
                d = datetime.strptime(ds[:10], "%Y/%m/%d").date()
            except ValueError:
                errors.append(f"第 {ln} 行：日期格式应为 YYYY-MM-DD（当前：{ds}）")
                continue
        monday = monday_of(d).isoformat()
        if week_id is None:
            week_id = monday
        elif monday != week_id:
            errors.append(f"第 {ln} 行：日期 {ds} 不在周 {week_id} 内（CSV 需为同一周）")
            continue
        per = {"上午": "am", "下午": "pm", "晚上": "pm"}.get(g(row, "时段"), "")
        if not per:
            m = re.match(r"\s*(\d{1,2})", t)
            per = "pm" if (m and int(m.group(1)) >= 12) else "am"
        try:
            entry = EntryIn(
                day=d.weekday() + 1, period=per, seq=int(g(row, "序号") or 0),
                time=t, time_end=g(row, "预期结束时间"), title=g(row, "会议标题"),
                content=g(row, "主要内容"), location=g(row, "开会地点"),
                participants=g(row, "参与人员"), org_unit=g(row, "主办单位"),
                org_person=g(row, "主办人"), organizer=g(row, "主办"), remark=g(row, "备注"))
        except Exception as ex:
            errors.append(f"第 {ln} 行：{ex}")
            continue
        entries.append(entry)
    if errors:
        raise HTTPException(status_code=422,
                            detail="导入失败（已整体取消，未写入任何数据）：\n" + "\n".join(errors[:20]))
    if not entries:
        raise HTTPException(status_code=422, detail="CSV 中没有有效会议数据")
    check_editable(week_id, user)
    name = user["display_name"] or user["username"]
    now = db.now_str()
    with db.get_conn() as conn:
        ensure_week(conn, week_id, user)
        conn.execute("DELETE FROM entries WHERE week_id = ?", (week_id,))
        for e in entries:
            conn.execute(
                """INSERT INTO entries (week_id, day, period, seq, time, time_end, title, content, location,
                                        participants, organizer, org_unit, org_person, remark, label,
                                        created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, e.day, e.period, e.seq, e.time.strip(), e.time_end.strip(),
                 e.title.strip(), e.content.strip(), e.location.strip(), e.participants.strip(),
                 compose_organizer(e.org_unit, e.org_person, e.organizer),
                 e.org_unit.strip(), e.org_person.strip(), e.remark.strip(), e.label.strip(),
                 now, now, name, name),
            )
        record_revision(conn, week_id, user, "import", f"CSV 导入（{len(entries)} 场会议）")
    return {"ok": True, "week_id": week_id, "imported": len(entries)}


# ---------------------------------------------------------------- 统计（支持时间范围）
def _date_param(v: str | None) -> date | None:
    """解析可选日期查询参数，非法则 400。"""
    if not v:
        return None
    try:
        return datetime.strptime(v[:10], "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="日期格式应为 YYYY-MM-DD")


@router.get("/stats/overview")
def stats_overview(start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.overview(conn, _date_param(start), _date_param(end))


@router.get("/stats/times")
def stats_times(start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.times(conn, _date_param(start), _date_param(end))


@router.get("/stats/organizers")
def stats_organizers(limit: int = Query(default=20, le=100),
                     start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.organizers(conn, _date_param(start), _date_param(end))[:limit]


@router.get("/stats/locations")
def stats_locations(limit: int = Query(default=20, le=100),
                    start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.locations(conn, _date_param(start), _date_param(end))[:limit]


@router.get("/stats/participants")
def stats_participants(limit: int = Query(default=30, le=200),
                       start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.participants(conn, _date_param(start), _date_param(end))[:limit]


@router.get("/stats/departments")
def stats_departments(limit: int = Query(default=30, le=200),
                      start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.departments(conn, _date_param(start), _date_param(end))[:limit]


@router.get("/stats/heatmap")
def stats_heatmap(weeks: int = Query(default=52, ge=4, le=156),
                  start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.heatmap(conn, _date_param(start), _date_param(end), weeks)


@router.get("/stats/words")
def stats_words(start: str | None = Query(default=None), end: str | None = Query(default=None)):
    with db.get_conn() as conn:
        return stats.words(conn, _date_param(start), _date_param(end))


@router.get("/stats/duration")
def stats_duration(start: str | None = Query(default=None), end: str | None = Query(default=None)):
    """时长与预期结束时间统计：均值/极值/时长分布/结束时间分布/按单位平均时长。"""
    with db.get_conn() as conn:
        return stats.duration(conn, _date_param(start), _date_param(end))


@router.get("/stats/query")
def stats_query(start: str | None = Query(default=None), end: str | None = Query(default=None),
                person: str = Query(default=""), unit: str = Query(default=""),
                location: str = Query(default=""), participant: str = Query(default=""),
                keyword: str = Query(default=""), period: str = Query(default=""),
                min_dur: int | None = Query(default=None), limit: int = Query(default=200, le=2000)):
    """细粒度查询：主办人/主办单位/地点/参与方/关键词/时段/最短时长 + 时间范围 → 会议明细。"""
    with db.get_conn() as conn:
        return stats.query(conn, _date_param(start), _date_param(end),
                           person.strip(), unit.strip(), location.strip(),
                           participant.strip(), keyword.strip(), period.strip(), min_dur, limit)
