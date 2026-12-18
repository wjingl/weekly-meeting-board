#!/usr/bin/env bash
# ============================================================
# 一键部署脚本：自动适配不同平台与环境
#   - 平台：x86_64 / ARM64
#   - 环境：裸机 systemd → Docker → 守护进程（supervise）自动降级，
#     适用于服务器子虚拟机 / LXC 容器等无 systemd 的环境
#   - 离线模式：若目录中存在 runtime/ 与 wheels/（离线部署包），
#     则使用内置 Python 运行时离线安装，全程零网络访问，
#     适合【内网、完全空白、无法联网下载组件】的服务器
# 用法（在项目根目录执行）:
#   ./scripts/install.sh --admin-pass 你的密码 --start
# 选项:
#   --admin-pass 密码   管理员密码（写入 .env；未指定则默认 admin）
#   --mode auto|systemd|docker|supervise   部署模式（默认 auto 自动检测）
#   --port 端口         服务端口（默认 8647）
#   --start             安装完成后启动服务
#   -h, --help          帮助
# ============================================================
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"

ADMIN_PASS=""
MODE="auto"
PORT="8647"   # 部署默认端口（不常用）
START_NOW=0

usage() { sed -n '3,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [ $# -gt 0 ]; do
  case "$1" in
    --admin-pass)      ADMIN_PASS="${2:-}"; shift 2 ;;
    --mode)            MODE="${2:-auto}"; shift 2 ;;
    --port)            PORT="${2:-8647}"; shift 2 ;;
    --start)           START_NOW=1; shift ;;
    --install-systemd) MODE="systemd"; shift ;;
    -h|--help)         usage ;;
    *) echo "未知参数: $1"; usage ;;
  esac
done

HAS_SYSTEMD=0; HAS_DOCKER=0
OFFLINE=0
[ -d runtime ] && [ -d wheels ] && OFFLINE=1   # 离线部署包检测

# 用于改写 .env（离线模式时 setup_venv 之后已有 .venv/bin/python）
PY="python3"
[ -x "$DIR/.venv/bin/python" ] && PY="$DIR/.venv/bin/python"

detect() {
  local arch="$(uname -m)"
  case "$arch" in x86_64|amd64) arch="x86_64";; aarch64|arm64) arch="aarch64";; esac
  local os="$(. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" || uname -s)"
  echo "==> 平台: $arch · 系统: $os${OFFLINE:+ · 离线模式（内置 Python 运行时）}"
  if [ -d /run/systemd/system ] && [ "$(ps -p 1 -o comm= 2>/dev/null)" = "systemd" ]; then HAS_SYSTEMD=1; fi
  if command -v docker >/dev/null 2>&1 && timeout 3 docker info >/dev/null 2>&1; then HAS_DOCKER=1; fi
  echo "==> 环境检测: systemd=$HAS_SYSTEMD · docker=$HAS_DOCKER"
}

setup_venv() {
  if [ "$OFFLINE" = "1" ]; then
    echo "==> 离线安装：使用内置 Python 运行时（全程无网络）"
    local arch="$(uname -m)"
    case "$arch" in x86_64|amd64) arch="x86_64";; aarch64|arm64) arch="aarch64";; *) echo "    不支持的架构: $arch"; exit 1;; esac
    local rtfile; rtfile="$(ls runtime/cpython-*-${arch}-unknown-linux-gnu-install_only_stripped.tar.gz 2>/dev/null | head -1)"
    [ -n "$rtfile" ] || { echo "    缺少 ${arch} 架构的 Python 运行时（离线包不匹配此服务器）"; exit 1; }
    echo "    解压运行时: ${rtfile##*/}"
    tar -xzf "$rtfile" -C runtime/
    local PY_BIN="runtime/python/bin/python3"
    [ -x "$PY_BIN" ] || PY_BIN="runtime/python/bin/python3.12"
    [ -x "$PY_BIN" ] || { echo "    运行时解压异常（找不到 python 可执行文件）"; exit 1; }
    echo "    内置 Python: $("$PY_BIN" --version 2>&1)"
    echo "    创建虚拟环境（内置 pip，离线）"
    rm -rf .venv
    "$PY_BIN" -m venv .venv
    .venv/bin/pip install --quiet --no-index --find-links wheels -r requirements.lock
    .venv/bin/python -c "from app.main import app" && echo "    依赖校验通过（离线）"
  else
    echo "==> 创建虚拟环境并安装依赖（首次约 1~2 分钟）"
    [ -x ".venv/bin/python" ] || python3 -m venv .venv
    .venv/bin/pip install -q --upgrade pip
    .venv/bin/pip install -q -r requirements.txt
    .venv/bin/python -c "from app.main import app" && echo "    依赖校验通过"
  fi
}

write_env() {
  # 管理员密码 / 端口写入 .env：
  #   - 密码用 shell 单引号安全转义（含空格 / ' / & / | 等特殊字符也不会被执行）
  #   - 文件权限 600，防止同机其他用户读取明文密码
  "$PY" - "$ADMIN_PASS" "$PORT" .env <<'PY' || { echo "    写入 .env 失败" >&2; exit 1; }
import os, sys
admin_pass, port, path = sys.argv[1], sys.argv[2], sys.argv[3]

def shq(s):
    return "'" + s.replace("'", "'\\''") + "'"

out = {}
if os.path.exists(path):
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        k, v = line.split('=', 1)
        out[k.strip()] = v.strip()
if admin_pass:
    out['ADMIN_PASSWORD'] = shq(admin_pass)
out['MEETING_PORT'] = port
with open(path, 'w', encoding='utf-8') as f:
    for k, v in out.items():
        f.write(f"{k}={v}\n")
os.chmod(path, 0o600)
PY
  echo "==> 已写入 .env（端口 $PORT${ADMIN_PASS:+ · 管理员密码已设置}）"
}

install_systemd() {
  echo "==> 安装 systemd 服务"
  sed "s|/opt/meeting-board|$DIR|g" deploy/meeting.service > "/tmp/meeting-$$.service"
  # 注入 EnvironmentFile 指向本目录 .env：使 --admin-pass/--port 真正生效，
  # 而不是让服务单元硬编码默认 admin/admin
  if ! grep -q '^EnvironmentFile=' "/tmp/meeting-$$.service"; then
    sed -i "/^\[Service\]/a EnvironmentFile=$DIR/.env" "/tmp/meeting-$$.service"
  fi
  sudo cp "/tmp/meeting-$$.service" /etc/systemd/system/meeting.service
  rm -f "/tmp/meeting-$$.service"
  # 数据目录归属服务用户（meeting.service 默认 User=www-data），否则服务启动即无法写数据库
  local svc_user; svc_user="$(grep '^User=' /etc/systemd/system/meeting.service 2>/dev/null | cut -d= -f2)"
  svc_user="${svc_user:-www-data}"
  if id "$svc_user" >/dev/null 2>&1; then
    mkdir -p "$DIR/data"
    sudo chown -R "$svc_user:$svc_user" "$DIR/data" 2>/dev/null || true
    sudo chmod -R a+rX "$DIR" 2>/dev/null || true
    echo "    数据目录已归属服务用户 $svc_user"
  else
    echo "    服务用户 $svc_user 不存在，尝试创建…"
    if sudo useradd --system --no-create-home --shell /usr/sbin/nologin "$svc_user" 2>/dev/null \
       || sudo adduser --system --no-create-home --shell /usr/sbin/nologin "$svc_user" 2>/dev/null; then
      mkdir -p "$DIR/data"
      sudo chown -R "$svc_user:$svc_user" "$DIR/data" 2>/dev/null || true
      sudo chmod -R a+rX "$DIR" 2>/dev/null || true
      echo "    已创建服务用户 $svc_user 并归属数据目录"
    else
      echo "    创建 $svc_user 失败（无权限/最小化系统），改为以 root 运行（内网封闭环境可接受）"
      sudo sed -i '/^User=/d;/^Group=/d' /etc/systemd/system/meeting.service
    fi
  fi
  sudo systemctl daemon-reload
  sudo systemctl enable meeting
  [ "$START_NOW" = "1" ] && sudo systemctl start meeting
  echo "    systemd 服务已安装：systemctl status meeting | journalctl -u meeting -f"
}

install_docker() {
  echo "==> 构建 Docker 镜像（首次需数分钟）"
  docker build -q -t meeting-board:latest .
  local data_dir="${MEETING_DATA_DIR:-$DIR/data}"
  mkdir -p "$data_dir"
  docker rm -f meeting-board >/dev/null 2>&1 || true
  echo "==> 启动容器：端口 $PORT · 数据卷 $data_dir"
  local env_args=()
  [ -n "$ADMIN_PASS" ] && env_args+=("-e" "ADMIN_PASSWORD=$ADMIN_PASS")
  docker run -d --name meeting-board --restart unless-stopped \
    -p "$PORT:8647" "${env_args[@]}" \
    -e MEETING_DATA_DIR=/data \
    -v "$data_dir:/data" \
    meeting-board:latest
  echo "    容器已启动：docker logs -f meeting-board | docker exec -it meeting-board sh"
}

install_supervise() {
  echo "==> 守护进程模式（无 systemd 环境，崩溃自动重启）"
  [ "$START_NOW" = "1" ] && { ./run.sh supervise-daemon; ./run.sh status; }
}

detect
case "$MODE" in
  auto)
    if [ "$HAS_SYSTEMD" = "1" ]; then MODE="systemd"
    elif [ "$HAS_DOCKER" = "1" ]; then MODE="docker"
    else MODE="supervise"; fi
    echo "==> 自动选择部署模式：$MODE" ;;
  systemd|docker|supervise) ;;
  *) echo "未知模式: $MODE（可选 auto/systemd/docker/supervise）"; exit 1 ;;
esac

# 离线包无法在线构建 Docker 镜像（需联网拉取基础镜像）→ 自动降级为守护进程模式
if [ "$MODE" = "docker" ] && [ "$OFFLINE" = "1" ]; then
  echo "==> 注意：离线包无法在线构建 Docker 镜像（需联网拉取基础镜像）。"
  echo "    已自动改用守护进程模式。如需容器化，请先在联网环境构建并导出镜像。"
  MODE="supervise"
fi

case "$MODE" in
  systemd)   setup_venv; write_env; install_systemd ;;
  docker)    write_env; install_docker ;;
  supervise) setup_venv; write_env; install_supervise ;;
esac

echo "==> 部署完成（模式: $MODE）"
[ "$START_NOW" != "1" ] && echo "    启动: ./service.sh start | 停止: ./service.sh stop | 状态: ./service.sh status"
echo "    日常运维（安装后）：./service.sh start|stop|restart|status|logs"
[ -n "$ADMIN_PASS" ] || echo "    注意：未设置管理员密码，首次启动默认 admin / admin，请尽快修改！"
