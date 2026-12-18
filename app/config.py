"""全局配置：全部可通过环境变量覆盖，便于迁移到服务器（x86 / ARM 通用）。"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("MEETING_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = Path(os.environ.get("MEETING_DB", DATA_DIR / "meeting.db"))
SECRET_FILE = Path(os.environ.get("MEETING_SECRET_FILE", DATA_DIR / "secret.key"))

HOST = os.environ.get("MEETING_HOST", "0.0.0.0")
PORT = int(os.environ.get("MEETING_PORT", "8647"))   # 部署默认端口（不常用，避免与常见服务冲突）

# 认证
LOGIN_TOKEN_TTL_DAYS = int(os.environ.get("LOGIN_TOKEN_TTL_DAYS", "7"))
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin")
ADMIN_DISPLAY = os.environ.get("ADMIN_DISPLAY", "系统管理员")

# 跨域：默认 * 便于局域网内脚本/工具调用；如需收紧可设为逗号分隔的固定来源
CORS_ORIGINS = [o.strip() for o in os.environ.get("MEETING_CORS_ORIGINS", "*").split(",") if o.strip()]

# 登录限流：同一 IP 连续失败 N 次后锁定一段时间
LOGIN_MAX_FAILS = int(os.environ.get("MEETING_LOGIN_MAX_FAILS", "5"))
LOGIN_LOCK_SECONDS = int(os.environ.get("MEETING_LOGIN_LOCK_SECONDS", "60"))

# 权限：默认只有“本周”可编辑；设为 1 时允许编辑任意周（仅管理员仍可编辑任意周）
ALLOW_EDIT_PAST = os.environ.get("ALLOW_EDIT_PAST", "0") == "1"

# 接口文档：默认关闭（减少攻击面）；调试时设 MEETING_ENABLE_DOCS=1 打开 /api/docs
ENABLE_DOCS = os.environ.get("MEETING_ENABLE_DOCS", "0") == "1"

# 星期命名（周一开始）
WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]


def get_secret() -> bytes:
    if SECRET_FILE.exists():
        return SECRET_FILE.read_bytes().strip()
    import secrets
    key = secrets.token_bytes(32)
    SECRET_FILE.write_bytes(key)
    try:
        SECRET_FILE.chmod(0o600)
    except OSError:
        pass
    return key
