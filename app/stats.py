"""统计：基于分类填写的会议数据做长期汇总（支持时间范围过滤）。

数据约定：
- 主办格式：形如 “参谋部王五主办”（部门 + 姓名 + “主办”），也兼容仅部门。
- 开会地点：可多个，使用顿号（、）分隔。
"""
import re
from datetime import date, datetime, timedelta

from . import db

_DAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
_HOUR_RE = re.compile(r"(?<!\d)(\d{1,2})\s*[:：点.]\s*(\d{1,2})?")
_PART_SPLIT_RE = re.compile(r"[、，,;；/\s（）()]+")
_DEPT_RE = re.compile(r"[\u4e00-\u9fff]{1,8}(?:部|处|科|室|中心|组|委|局|队)")
_ORG_RE = re.compile(r"^([\u4e00-\u9fff]{1,10}(?:部|处|科|室|中心|组|委|局|队))([\u4e00-\u9fff]{2,4})$")


def parse_organizer(text: str) -> dict:
    """解析 “参谋部王五主办” → {dept:'参谋部', person:'王五', raw:'...'}；仅部门时 person 为空。"""
    t = re.sub(r"主办$", "", (text or "").strip()).strip()
    m = _ORG_RE.search(t)
    if m:
        return {"dept": m.group(1), "person": m.group(2), "raw": (text or "").strip()}
    return {"dept": t, "person": "", "raw": (text or "").strip()}


def split_locations(text: str) -> list:
    """多地点按顿号/逗号等拆分去重。"""
    out = []
    for t in re.split(r"[、，,;；/]+", text or ""):
        t = t.strip()
        if t and t not in out:
            out.append(t)
    return out


def _all_entries(conn, start: date | None = None, end: date | None = None):
    rows = conn.execute("""
        SELECT e.*, w.start_date AS week_start
        FROM entries e JOIN weeks w ON w.id = e.week_id
        ORDER BY w.start_date, e.day,
               CASE e.period WHEN 'am' THEN 0 WHEN 'pm' THEN 1 ELSE 2 END, e.seq, e.id
    """).fetchall()
    if start is None and end is None:
        return rows
    out = []
    for e in rows:
        d = entry_date(e)
        if start and d < start:
            continue
        if end and d > end:
            continue
        out.append(e)
    return out


def entry_date(entry) -> date:
    ws = entry["week_start"] if "week_start" in entry.keys() else entry["week_id"]
    return datetime.strptime(ws[:10], "%Y-%m-%d").date() + timedelta(days=entry["day"] - 1)


def hour_of_time(time_text: str) -> int | None:
    if not time_text:
        return None
    m = _HOUR_RE.search(time_text)
    if not m:
        return None
    h = int(m.group(1))
    if h < 0 or h > 23:
        return None
    if h < 7 and ("下午" in time_text or "晚上" in time_text):
        h += 12
    return h


def split_participants(text: str):
    out = []
    for t in _PART_SPLIT_RE.split(text or ""):
        t = t.strip(" 参加者：:")
        t = t.replace("参加", "").replace("参会", "").strip()
        if t and len(t) >= 2 and t not in out:
            out.append(t)
    return out


# ---------------------------------------------------------------- 各统计
def overview(conn, start: date | None = None, end: date | None = None):
    entries = _all_entries(conn, start, end)
    total = len(entries)
    weeks, org, loc, hours, dept = {}, {}, {}, {}, {}
    for e in entries:
        d = entry_date(e)
        weeks[e["week_start"][:10]] = weeks.get(e["week_start"][:10], 0) + 1
        if e["org_person"].strip() or e["org_unit"].strip() or e["organizer"].strip():
            key = e["org_person"].strip() or e["org_unit"].strip() or e["organizer"].strip()
            org[key] = org.get(key, 0) + 1
        for loc_name in split_locations(e["location"]):
            loc[loc_name] = loc.get(loc_name, 0) + 1
        h = hour_of_time(e["time"])
        if h is not None:
            hours[h] = hours.get(h, 0) + 1
        for t in split_participants(e["participants"]):
            dept[t] = dept.get(t, 0) + 1
    busiest_hour = max(hours.items(), key=lambda x: x[1])[0] if hours else None
    top_org = max(org.items(), key=lambda x: x[1])[0] if org else None
    top_loc = max(loc.items(), key=lambda x: x[1])[0] if loc else None
    day_counts = [0] * 7
    for e in entries:
        day_counts[e["day"] - 1] += 1
    return {
        "total_entries": total,
        "total_weeks": len(weeks),
        "avg_per_week": round(total / len(weeks), 1) if weeks else 0,
        "busiest_hour": busiest_hour,
        "top_organizer": top_org,
        "top_location": top_loc,
        "am_pm": {"am": sum(1 for e in entries if e["period"] == "am"),
                  "pm": sum(1 for e in entries if e["period"] == "pm")},
        "day_distribution": day_counts,
        "weekly_trend": sorted((w, c) for w, c in weeks.items()),
    }


def times(conn, start: date | None = None, end: date | None = None):
    buckets = {h: 0 for h in range(6, 22)}
    for e in _all_entries(conn, start, end):
        h = hour_of_time(e["time"])
        if h is not None and 6 <= h <= 21:
            buckets[h] += 1
    return [{"hour": h, "count": c} for h, c in sorted(buckets.items())]


def organizers(conn, start: date | None = None, end: date | None = None):
    """主办统计：按人（形如“参谋部王五主办”中的王五），无姓名时按部门/原文。"""
    d = {}
    for e in _all_entries(conn, start, end):
        person = e["org_person"].strip()
        unit = e["org_unit"].strip()
        if not person and not unit:
            po = parse_organizer(e["organizer"])          # 兼容旧数据（单字段"参谋部王五主办"）
            person, unit = po["person"], po["dept"]
        key = person or unit
        if not key:
            continue
        item = d.setdefault(key, {"name": key, "dept": unit or "", "count": 0})
        item["count"] += 1
    return sorted(d.values(), key=lambda x: -x["count"])


def locations(conn, start: date | None = None, end: date | None = None):
    """地点统计：多地点按顿号拆分后分别计数。"""
    d = {}
    for e in _all_entries(conn, start, end):
        for name in split_locations(e["location"]):
            d[name] = d.get(name, 0) + 1
    return [{"name": k, "count": c} for k, c in sorted(d.items(), key=lambda x: -x[1])]


def participants(conn, start: date | None = None, end: date | None = None):
    d = {}
    for e in _all_entries(conn, start, end):
        for t in split_participants(e["participants"]):
            d[t] = d.get(t, 0) + 1
    return [{"name": k, "count": c} for k, c in sorted(d.items(), key=lambda x: -x[1])]


def departments(conn, start: date | None = None, end: date | None = None):
    """部门出现次数：参与字段中的 “X部/处/室…” 词条 + 主办字段中的部门。"""
    d = {}
    for e in _all_entries(conn, start, end):
        for m in _DEPT_RE.findall(e["participants"] or ""):
            if m != "主办" and not m.endswith("主办"):
                d[m] = d.get(m, 0) + 1
        if e["org_unit"].strip():
            d[e["org_unit"].strip()] = d.get(e["org_unit"].strip(), 0) + 1
        elif e["organizer"].strip():
            po = parse_organizer(e["organizer"])
            if po["dept"]:
                d[po["dept"]] = d.get(po["dept"], 0) + 1
    return [{"name": k, "count": c} for k, c in sorted(d.items(), key=lambda x: -x[1])]


def heatmap(conn, start: date | None = None, end: date | None = None, weeks_back: int = 52):
    """GitHub 风格热力图：支持指定起止日期（自然周对齐），否则取最近 weeks_back 周。"""
    counts = {}
    for e in _all_entries(conn, start, end):
        d = entry_date(e)
        counts[d.isoformat()] = counts.get(d.isoformat(), 0) + 1
    today = date.today()
    if start and end:
        s = start - timedelta(days=start.weekday())
        e2 = end + timedelta(days=6 - end.weekday())
        if (e2 - s).days > 156 * 7:
            s = e2 - timedelta(weeks=155)
        start_monday, end_sunday = s, e2
    else:
        end_sunday = today - timedelta(days=today.weekday()) + timedelta(days=6)
        start_monday = end_sunday - timedelta(weeks=weeks_back - 1, days=6)
    days, d = [], start_monday
    while d <= end_sunday:
        days.append({"date": d.isoformat(), "count": counts.get(d.isoformat(), 0)})
        d += timedelta(days=1)
    return {"start": start_monday.isoformat(), "end": end_sunday.isoformat(),
            "max": max(counts.values(), default=0), "days": days}


def _parse_min(text: str) -> int | None:
    """解析 '8:30' / '8点30' 为分钟数。"""
    m = re.search(r"(\d{1,2})\s*[:：点.]\s*(\d{1,2})?", text or "")
    if not m:
        return None
    h = int(m.group(1))
    if not (0 <= h <= 23):
        return None
    return h * 60 + int(m.group(2) or 0)


def _meeting_duration(e) -> int | None:
    """会议时长（分钟）：优先 开始~预期结束；兼容单字段 '8:30-9:30'。"""
    s0 = _parse_min(e["time"])
    if s0 is None:
        return None
    # 单字段区间
    if e["time_end"]:
        e0 = _parse_min(e["time_end"])
        if e0 is not None and e0 > s0:
            return e0 - s0
    m = re.search(r"(\d{1,2})\s*[:：点.]\s*(\d{1,2})?\s*[-~至到]\s*(\d{1,2})\s*[:：点.]\s*(\d{1,2})?", e["time"] or "")
    if m:
        e0 = int(m.group(3)) * 60 + int(m.group(4) or 0)
        if e0 > s0:
            return e0 - s0
    return None


def duration(conn, start: date | None = None, end: date | None = None):
    """时长统计科目：
       - 平均/最长/最短会议时长
       - 时长分布（30分钟档）
       - 预期结束时间分布（按小时）
       - 各主办单位平均时长 Top"""
    durations, end_hours, by_unit = [], {}, {}
    for e in _all_entries(conn, start, end):
        d = _meeting_duration(e)
        if d is not None:
            durations.append(d)
            unit = e["org_unit"].strip() or (parse_organizer(e["organizer"])["dept"] if e["organizer"] else "") or "未标注"
            lst = by_unit.setdefault(unit, [])
            lst.append(d)
        # 预期结束时间（小时）
        end_t = e["time_end"] or (re.search(r"[-~至到]\s*(\d{1,2})[:：点.]", e["time"] or "").group(0) if re.search(r"[-~至到]\s*(\d{1,2})[:：点.]", e["time"] or "") else "")
        h = _parse_min(end_t)
        if h is not None:
            hh = h // 60
            end_hours[hh] = end_hours.get(hh, 0) + 1
    total = len(durations)
    buckets = [
        {"label": "30 分钟内", "count": 0},
        {"label": "30–60 分钟", "count": 0},
        {"label": "1–1.5 小时", "count": 0},
        {"label": "1.5–2 小时", "count": 0},
        {"label": "2 小时以上", "count": 0},
    ]
    for d in durations:
        if d < 30: buckets[0]["count"] += 1
        elif d < 60: buckets[1]["count"] += 1
        elif d < 90: buckets[2]["count"] += 1
        elif d < 120: buckets[3]["count"] += 1
        else: buckets[4]["count"] += 1
    unit_list = [{"name": k, "avg_min": round(sum(v) / len(v)), "count": len(v)}
                 for k, v in by_unit.items()]
    unit_list.sort(key=lambda x: -x["avg_min"])
    return {
        "total": total,
        "avg_min": round(sum(durations) / total) if total else 0,
        "min_min": min(durations) if total else 0,
        "max_min": max(durations) if total else 0,
        "buckets": buckets,
        "end_hours": [{"hour": h, "count": end_hours.get(h, 0)} for h in range(7, 23)],
        "by_unit": unit_list[:12],
    }


def query(conn, start: date | None = None, end: date | None = None,
           person: str = "", unit: str = "", location: str = "", participant: str = "",
           keyword: str = "", period: str = "", min_dur: int | None = None, limit: int = 200):
    """细粒度查询：按 主办人/主办单位/地点/参与方/关键词/时段 过滤，返回会议明细与条数。"""
    out = []
    for e in _all_entries(conn, start, end):
        # 兼容旧数据：独立字段为空时解析组合串"参谋部王五主办"
        po = parse_organizer(e["organizer"]) if not (e["org_person"] or e["org_unit"]) else None
        eff_person = e["org_person"] or (po["person"] if po else "")
        eff_unit = e["org_unit"] or (po["dept"] if po else "")
        if person and person not in eff_person:
            continue
        if unit and unit not in eff_unit:
            continue
        if location and location not in (e["location"] or ""):
            continue
        if participant and participant not in (e["participants"] or ""):
            continue
        if keyword and keyword not in ((e["title"] or "") + (e["content"] or "") + (e["remark"] or "")):
            continue
        if period and e["period"] != period:
            continue
        if min_dur is not None:
            d = _meeting_duration(e)
            if d is None or d < min_dur:
                continue
        out.append({
            "week_id": e["week_id"], "date": entry_date(e).isoformat(), "day": e["day"],
            "period": e["period"], "time": e["time"], "time_end": e["time_end"],
            "title": e["title"], "content": e["content"],
            "location": e["location"], "participants": e["participants"],
            "org_unit": e["org_unit"], "org_person": e["org_person"], "organizer": e["organizer"],
            "remark": e["remark"], "id": e["id"],
        })
    out.sort(key=lambda x: (x["date"], 0 if x["period"] == "am" else 1, x["time"]))
    return {"total": len(out), "entries": out[:limit]}


def words(conn, start: date | None = None, end: date | None = None):
    """词云：参与单位 + 主办部门/姓名 + 地点（多地点拆分）。"""
    d = {}
    for e in _all_entries(conn, start, end):
        for t in split_participants(e["participants"]):
            d[t] = d.get(t, 0) + 1
        if e["org_person"].strip():
            d[e["org_person"].strip()] = d.get(e["org_person"].strip(), 0) + 1
        if e["org_unit"].strip():
            d[e["org_unit"].strip()] = d.get(e["org_unit"].strip(), 0) + 1
        elif e["organizer"].strip():
            po = parse_organizer(e["organizer"])
            if po["person"]:
                d[po["person"]] = d.get(po["person"], 0) + 1
            if po["dept"]:
                d[po["dept"]] = d.get(po["dept"], 0) + 1
        for t in split_participants(e["title"]):
            d[t] = d.get(t, 0) + 1
        for loc_name in split_locations(e["location"]):
            d[loc_name] = d.get(loc_name, 0) + 1
    items = sorted(d.items(), key=lambda x: -x[1])[:60]
    return [{"text": k, "value": c} for k, c in items if len(k) <= 12]
