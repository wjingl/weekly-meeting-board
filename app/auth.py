"""认证：PBKDF2 密码哈希（主）+ MD5（命令行/脚本快速认证）+ HMAC 签名令牌。"""
import base64
import hashlib
import hmac
import json
import secrets
import time

from fastapi import Depends, HTTPException, Header

from . import config, db

PBKDF2_ITER = 260_000


def md5_hex(password: str) -> str:
    """MD5 摘要，供命令行脚本在请求中携带（不暴露明文）。"""
    return hashlib.md5(password.encode("utf-8")).hexdigest()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITER)
    return "pbkdf2${}${}${}".format(
        PBKDF2_ITER,
        base64.b64encode(salt).decode(),
        base64.b64encode(dk).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iters, salt_b64, hash_b64 = stored.split("$")
        if algo != "pbkdf2":
            return False
        salt = base64.b64decode(salt_b64)
        want = base64.b64decode(hash_b64)
        got = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(iters))
        return hmac.compare_digest(got, want)
    except Exception:
        return False


def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def create_token(user: dict) -> str:
    exp = int(time.time()) + config.LOGIN_TOKEN_TTL_DAYS * 86400
    payload = _b64e(json.dumps({"uid": user["id"], "u": user["username"], "exp": exp,
                                "v": user.get("v", 0)}).encode())
    sig = _b64e(hmac.new(config.get_secret(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def decode_token(token: str) -> dict | None:
    try:
        payload, sig = token.split(".")
        expect = _b64e(hmac.new(config.get_secret(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expect):
            return None
        data = json.loads(_b64d(payload))
        if data.get("exp", 0) < time.time():
            return None
        return data
    except Exception:
        return None


def get_user_by_username(conn, username: str):
    return conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()


def current_user(authorization: str | None = Header(default=None)):
    """FastAPI 依赖：解析 Bearer 令牌并返回用户 dict。"""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="未登录，请先登录")
    data = decode_token(authorization.split(" ", 1)[1].strip())
    if not data:
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    with db.get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, display_name, role, token_version FROM users WHERE id = ?",
            (data["uid"],)).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="用户不存在")
    if data.get("v", 0) != row["token_version"]:
        raise HTTPException(status_code=401, detail="登录已失效，请重新登录")
    return {"id": row["id"], "username": row["username"], "display_name": row["display_name"], "role": row["role"]}


def current_user_optional(authorization: str | None = Header(default=None)):
    """同 current_user，但未登录/令牌失效时返回 None（用于“可编辑标志”等只读推断）。"""
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    data = decode_token(authorization.split(" ", 1)[1].strip())
    if not data:
        return None
    with db.get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, display_name, role, token_version FROM users WHERE id = ?",
            (data["uid"],)).fetchone()
    if not row:
        return None
    if data.get("v", 0) != row["token_version"]:
        return None
    return {"id": row["id"], "username": row["username"], "display_name": row["display_name"], "role": row["role"]}
