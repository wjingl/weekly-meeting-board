"""SQLite 数据库：schema 初始化 + 连接管理（WAL 模式，外键开启）。"""
import os
import sqlite3
from contextlib import contextmanager

from . import config

_SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT UNIQUE NOT NULL,
    display_name  TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,            -- PBKDF2-SHA256（主校验）
    password_md5  TEXT NOT NULL DEFAULT '', -- 用于命令行/脚本快速认证（MD5）
    role          TEXT NOT NULL DEFAULT 'editor',   -- admin | editor
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weeks (
    id           TEXT PRIMARY KEY,     -- 周一日期，如 2026-08-10（即“分支”名）
    start_date   TEXT NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    prepared_by  TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    week_id      TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
    day          INTEGER NOT NULL,     -- 1=周一 .. 7=周日
    period       TEXT NOT NULL,        -- 'am' 上午 | 'pm' 下午（以 12:00 分界，晚上并入下午）
    seq          INTEGER NOT NULL DEFAULT 0,
    time         TEXT NOT NULL DEFAULT '',
    time_end     TEXT NOT NULL DEFAULT '',      -- 预期结束时间
    title        TEXT NOT NULL DEFAULT '',      -- 会议标题
    content      TEXT NOT NULL DEFAULT '',      -- 主要内容
    location     TEXT NOT NULL DEFAULT '',
    participants TEXT NOT NULL DEFAULT '',
    organizer    TEXT NOT NULL DEFAULT '',      -- 展示用组合串（主办单位+主办人+主办）
    org_unit     TEXT NOT NULL DEFAULT '',      -- 主办单位
    org_person   TEXT NOT NULL DEFAULT '',      -- 主办人
    remark       TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    created_by   TEXT NOT NULL DEFAULT '',
    updated_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_entries_week ON entries(week_id, day, period, seq);
CREATE INDEX IF NOT EXISTS idx_entries_period ON entries(period);
CREATE INDEX IF NOT EXISTS idx_entries_organizer ON entries(organizer);
CREATE INDEX IF NOT EXISTS idx_entries_location ON entries(location);

-- 不定期会议：无固定日期/时间（按周归属），随周表下方展示、PDF 底部全宽栏输出
CREATE TABLE IF NOT EXISTS flex_entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    week_id      TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
    seq          INTEGER NOT NULL DEFAULT 0,
    title        TEXT NOT NULL DEFAULT '',      -- 会议标题（必填）
    content      TEXT NOT NULL DEFAULT '',
    location     TEXT NOT NULL DEFAULT '',
    participants TEXT NOT NULL DEFAULT '',
    organizer    TEXT NOT NULL DEFAULT '',
    org_unit     TEXT NOT NULL DEFAULT '',
    org_person   TEXT NOT NULL DEFAULT '',
    remark       TEXT NOT NULL DEFAULT '',
    label        TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    created_by   TEXT NOT NULL DEFAULT '',
    updated_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_flex_week ON flex_entries(week_id, seq, id);

CREATE TABLE IF NOT EXISTS revisions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    branch     TEXT NOT NULL,          -- 'week-2026-08-10'
    week_id    TEXT NOT NULL,
    author     TEXT NOT NULL,
    message    TEXT NOT NULL,
    action     TEXT NOT NULL,
    snapshot   TEXT NOT NULL,          -- 该修订后的完整周快照(JSON)
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_branch ON revisions(branch, id);

CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,       -- 如 current_week_override
    value      TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS quick_options (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    field      TEXT NOT NULL,          -- location | org_unit | org_person | participants
    value      TEXT NOT NULL,          -- 常用快捷选项内容（录入辅助下拉）
    created_at TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_quick_uniq ON quick_options(field, value);
"""


def init_db():
    conn = sqlite3.connect(config.DB_PATH)
    conn.executescript(_SCHEMA)
    # 迁移：为旧库补充 password_md5 列（存量用户经明文登录或 seed --update-password 后自动回填）
    cols = [r[1] for r in conn.execute("PRAGMA table_info(users)")]
    if "password_md5" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN password_md5 TEXT NOT NULL DEFAULT ''")
    # 迁移：token_version —— 令牌吊销版本号（logout 时 +1，旧令牌全部失效）
    if "token_version" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0")
    # 迁移：entries 补充 标题/内容/主办单位/主办人 列
    ecols = [r[1] for r in conn.execute("PRAGMA table_info(entries)")]
    for col, ddl in (("time_end", "ALTER TABLE entries ADD COLUMN time_end TEXT NOT NULL DEFAULT ''"),
                     ("title", "ALTER TABLE entries ADD COLUMN title TEXT NOT NULL DEFAULT ''"),
                     ("content", "ALTER TABLE entries ADD COLUMN content TEXT NOT NULL DEFAULT ''"),
                     ("org_unit", "ALTER TABLE entries ADD COLUMN org_unit TEXT NOT NULL DEFAULT ''"),
                     ("org_person", "ALTER TABLE entries ADD COLUMN org_person TEXT NOT NULL DEFAULT ''"),
                     ("label", "ALTER TABLE entries ADD COLUMN label TEXT NOT NULL DEFAULT ''")):
        if col not in ecols:
            conn.execute(ddl)
    # 迁移：晚上时段合并到下午（12:00 分界制，晚上归下午）
    conn.execute("UPDATE entries SET period='pm' WHERE period='ev'")
    conn.commit()
    conn.close()
    # 数据库文件仅服务进程用户可读写（避免同机其他用户读取会议内容）
    try:
        os.chmod(config.DB_PATH, 0o600)
    except OSError:
        pass


@contextmanager
def get_conn():
    conn = sqlite3.connect(config.DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def now_str() -> str:
    from datetime import datetime
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
