"""开发用演示数据生成器：填充近 N 周的示例会议，便于查看界面与统计效果。
用法：
    python -m app.demo_data            # 追加生成最近 12 周演示数据
    python -m app.demo_data --clear    # 清空所有业务数据（保留用户）
"""
import argparse
import json
import random
from datetime import date, timedelta

from . import db

LOCATIONS = ["武汉值班室", "三楼会议室", "一楼大会议室", "实验楼501", "调度中心大厅",
             "武汉值班室、一楼大会议室", "三楼会议室、实验楼501", "培训教室302", "武汉值班室、调度中心大厅"]
ORGANIZER_SPLIT = [("参谋部", "王五"), ("作战部", "李四"), ("综合处", "张三"), ("信息保障室", "赵六"),
                    ("训练部", "钱七"), ("装备部", "孙八"), ("机关部", "周九"), ("综合处", "李四")]
TITLES = ["周例会", "安全形势分析会", "值班情况讲评", "信息化建设推进会", "装备质量分析会",
          "训练计划协调会", "重点任务部署会", "保密工作专题会"]
CONTENTS = ["通报上周情况，部署本周重点工作。", "分析近期安全形势，明确防范重点。",
            "讲评值班执勤情况，提出改进要求。", "推进信息化系统建设，协调解决存在问题。",
            "研究装备质量问题，落实整改措施。", "统筹训练安排，协调场地与保障。",
            "传达上级要求，部署重点任务分工。", "开展保密教育，组织专项检查。"]
PARTICIPANTS = [
    "中心首长、各部门领导参加（机关科以上干部列席）",
    "二部、三部参加",
    "运行保障中心全体、值班组参加",
    "机关部、测试中心参加",
    "质量监督室、调度中心参加",
    "各部门值班员参加",
    "一部、二部、综合办公室参加",
    "全体人员参加（值班人员除外）",
]
TIMES_AM = ["8:00", "8:30", "9:00", "9:30", "10:00", "10:30"]
TIMES_PM = ["14:00", "14:30", "15:00", "15:30", "16:00", "19:00", "19:30", "20:00"]
NOTES = ["本周例会较多，请各部门提前准备材料。", "周四上午为专项检查，时间如有冲突请提前报备。",
         "外地参会人员请通过视频会议系统接入。", ""]
PREPARED = ["张三", "李四", "王五", "赵六", "张三"]


def add_minutes(t: str, mins: int) -> str:
    """'8:30' + 60 → '9:30'"""
    import re as _re
    m = _re.match(r"(\d{1,2}):(\d{2})", t)
    if not m:
        return ""
    total = int(m.group(1)) * 60 + int(m.group(2)) + mins
    return f"{total // 60}:{total % 60:02d}"


def gen_weeks(conn, n_weeks: int, seed: int = 42):
    rng = random.Random(seed)
    today = date.today()
    cur_week = today - timedelta(days=today.weekday())
    for wk in range(n_weeks - 1, -1, -1):
        start = cur_week - timedelta(weeks=wk)
        week_id = start.isoformat()
        if conn.execute("SELECT 1 FROM weeks WHERE id=?", (week_id,)).fetchone():
            continue  # 已存在则跳过（幂等）
        now = db.now_str()
        conn.execute("INSERT INTO weeks (id, start_date, note, prepared_by, created_at, updated_at) VALUES (?,?,?,?,?,?)",
                     (week_id, week_id, rng.choice(NOTES), rng.choice(PREPARED), now, now))
        n_meet = rng.randint(4, 9)
        used = set()
        for _ in range(n_meet):
            day = rng.randint(1, 5)
            period = "am" if rng.random() < 0.55 else "pm"
            t = rng.choice(TIMES_AM) if period == "am" else rng.choice(TIMES_PM)
            key = (day, period, t)
            if key in used:
                continue
            used.add(key)
            unit, person = rng.choice(ORGANIZER_SPLIT)
            t_end = add_minutes(t, rng.choice([30, 45, 60, 60, 90, 120]))
            conn.execute(
                """INSERT INTO entries (week_id, day, period, seq, time, time_end, title, content, location,
                                        participants, organizer, org_unit, org_person, remark,
                                        created_at, updated_at, created_by, updated_by)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (week_id, day, period, 0, t, t_end, rng.choice(TITLES), rng.choice(CONTENTS),
                 rng.choice(LOCATIONS), rng.choice(PARTICIPANTS),
                 f"{unit}{person}主办", unit, person,
                 rng.choice(["", "", "", "请提前10分钟到场"]),
                 now, now, "演示数据", "演示数据"),
            )
        # 每条记录写入一条修订（模拟历史提交）
        snap = week_snapshot_of(conn, week_id)
        conn.execute(
            "INSERT INTO revisions (branch, week_id, author, message, action, snapshot, created_at) VALUES (?,?,?,?,?,?,?)",
            (f"week-{week_id}", week_id, "演示数据", f"初始化本周安排（{n_meet} 场会议）", "init",
             json.dumps(snap, ensure_ascii=False), now),
        )


def week_snapshot_of(conn, week_id: str) -> dict:
    row = conn.execute("SELECT note, prepared_by FROM weeks WHERE id=?", (week_id,)).fetchone()
    snap = {"note": row["note"], "prepared_by": row["prepared_by"], "entries": []}
    for e in conn.execute("SELECT * FROM entries WHERE week_id=? ORDER BY day, period, seq", (week_id,)).fetchall():
        snap["entries"].append({k: e[k] for k in
                                ("id", "day", "period", "seq", "time", "time_end", "title", "content",
                                 "location", "participants", "organizer", "org_unit", "org_person", "remark")})
    return snap


def main():
    ap = argparse.ArgumentParser(description="生成演示数据")
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--clear", action="store_true", help="清空业务数据")
    args = ap.parse_args()
    db.init_db()
    with db.get_conn() as conn:
        if args.clear:
            conn.execute("DELETE FROM entries")
            conn.execute("DELETE FROM revisions")
            conn.execute("DELETE FROM weeks")
            print("已清空业务数据（保留用户）")
            return
        gen_weeks(conn, args.weeks)
    print(f"演示数据生成完成：近 {args.weeks} 周")


if __name__ == "__main__":
    main()
