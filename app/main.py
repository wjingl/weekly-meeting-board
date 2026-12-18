"""FastAPI 应用入口：静态前端 + API + 启动初始化。"""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db
from .api import router as api_router
from .auth import hash_password, md5_hex

log = logging.getLogger("meeting")

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

# 内容安全策略：仅本站资源 + 内联脚本/样式（主题脚本、内联 style），阻止外部加载与数据外传
_CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "font-src 'self'; connect-src 'self'; media-src 'self' blob:; "
        "frame-ancestors 'self'; base-uri 'self'; form-action 'self'")


def seed_admin_if_empty() -> None:
    with db.get_conn() as conn:
        n = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"]
        if n == 0:
            conn.execute(
                "INSERT INTO users (username, display_name, password_hash, password_md5, role, created_at) VALUES (?,?,?,?,?,?)",
                (config.ADMIN_USERNAME, config.ADMIN_DISPLAY,
                 hash_password(config.ADMIN_PASSWORD), md5_hex(config.ADMIN_PASSWORD),
                 "admin", db.now_str()),
            )
            log.warning("已创建初始管理员账号 %r（密码由 MEETING_ADMIN_PASSWORD 或默认 admin 设置，请尽快修改）",
                        config.ADMIN_USERNAME)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    seed_admin_if_empty()
    yield


docs_url = "/api/docs" if config.ENABLE_DOCS else None
openapi_url = "/api/openapi.json" if config.ENABLE_DOCS else None


def _app_version() -> str:
    """读取包内 VERSION 文件（与 service.sh info 一致），缺失时回退 1.0.0。"""
    vf = Path(__file__).resolve().parent.parent / "VERSION"
    try:
        return vf.read_text("utf-8").strip() or "1.0.0"
    except OSError:
        return "1.0.0"


app = FastAPI(title="软件中心一周工作会议安排", version=_app_version(), lifespan=lifespan,
              docs_url=docs_url, redoc_url=None, openapi_url=openapi_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"],
)


@app.middleware("http")
async def cache_control(request, call_next):
    """缓存控制：HTML 入口不缓存（每次取最新），静态资源强制校验，
    避免浏览器缓存旧版页面/脚本导致"改了不生效"。"""
    response = await call_next(request)
    path = request.url.path
    if path in ("/", "/stats") or path.endswith(".html") or path in ("/api/ui-copy", "/api/ui-copy/catalog"):
        response.headers["Cache-Control"] = "no-store"
    elif path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    # 安全响应头（兜底，防点击劫持 / MIME 嗅探 / 外部资源外传）
    response.headers.setdefault("Content-Security-Policy", _CSP)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


app.include_router(api_router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/stats", include_in_schema=False)
def stats_page():
    return FileResponse(STATIC_DIR / "stats.html")


@app.get("/health", include_in_schema=False)
def health():
    """健康检查：同时探测数据库可用性（编排系统据此判断真实故障）。"""
    try:
        with db.get_conn() as conn:
            conn.execute("SELECT 1").fetchone()
    except Exception:
        raise HTTPException(status_code=503, detail="数据库不可用")
    return {"ok": True, "version": app.version, "server_time": db.now_str()}
