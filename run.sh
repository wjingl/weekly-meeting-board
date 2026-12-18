#!/usr/bin/env bash
# ============================================================
# 软件中心一周工作会议安排 —— 服务管理脚本（开发 / 部署通用）
# 用法:
#   ./run.sh start       启动服务（后台，写 PID 与日志）
#   ./run.sh stop        停止服务
#   ./run.sh restart     重启服务
#   ./run.sh status      查看运行状态
#   ./run.sh supervise   守护运行：崩溃后自动重启（推荐用于生产，配 systemd 亦可）
#   ./run.sh seed        创建用户（见 README；等价 python -m app.seed）
# 环境变量: MEETING_PORT / MEETING_HOST / MEETING_DATA_DIR / ADMIN_USERNAME / ADMIN_PASSWORD
# ============================================================
set -u
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

# 可选 .env 配置（scripts/install.sh 会生成；优先级高于默认值）
[ -f "$DIR/.env" ] && set -a && . "$DIR/.env" && set +a

HOST="${MEETING_HOST:-0.0.0.0}"
PORT="${MEETING_PORT:-8647}"
DATA_DIR="${MEETING_DATA_DIR:-$DIR/data}"
mkdir -p "$DATA_DIR"
PID_FILE="$DATA_DIR/meeting.pid"
LOG_FILE="$DATA_DIR/meeting.log"

# 优先使用项目内 venv，其次系统 python3
PY=""
if [ -x "$DIR/.venv/bin/python" ]; then PY="$DIR/.venv/bin/python";
elif [ -x "$DIR/venv/bin/python" ]; then PY="$DIR/venv/bin/python";
else PY="$(command -v python3)"; fi
if [ -z "$PY" ]; then echo "错误：未找到 python3"; exit 1; fi

is_running() { [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; }

# 简单日志轮转：超过 20MB 时滚动保留 3 份，防止日志无限膨胀占满磁盘（运维兜底）
rotate_log() {
  [ -f "$LOG_FILE" ] || return 0
  local size
  size="$(stat -c%s "$LOG_FILE" 2>/dev/null || echo 0)"
  [ "${size:-0}" -lt 20971520 ] && return 0   # 20MB
  local i
  for i in 3 2 1; do
    [ -f "$LOG_FILE.$i" ] && mv -f "$LOG_FILE.$i" "$LOG_FILE.$((i + 1))"
  done
  mv -f "$LOG_FILE" "$LOG_FILE.1"
  echo "[$(date '+%F %T')] 日志已轮转（超过 20MB，滚动保留 3 份）" > "$LOG_FILE"
}

start() {
  if is_running; then echo "服务已在运行 (pid $(cat "$PID_FILE"))"; return 0; fi
  rotate_log
  echo "启动服务 → http://$HOST:$PORT  (日志: $LOG_FILE)"
  nohup "$PY" -m uvicorn app.main:app --host "$HOST" --port "$PORT" \
    >> "$LOG_FILE" 2>&1 < /dev/null &
  echo $! > "$PID_FILE"
  sleep 2
  if is_running; then
    echo "启动成功 (pid $(cat "$PID_FILE"))"
  else
    echo "启动失败，请查看日志：tail -50 $LOG_FILE"; exit 1
  fi
}

stop() {
  if is_running; then
    kill "$(cat "$PID_FILE")"; sleep 1
    [ -f "$PID_FILE" ] && rm -f "$PID_FILE"
    echo "已停止"
  else
    echo "服务未在运行"; rm -f "$PID_FILE"
  fi
}

status() {
  if is_running; then
    echo "运行中 (pid $(cat "$PID_FILE")) → http://$HOST:$PORT"
    curl -s --max-time 2 "http://127.0.0.1:$PORT/health" || echo "(health 探测失败)"
  else
    echo "未运行"; exit 1
  fi
}

supervise() {
  # 守护模式：崩溃自动重启。前台运行（Ctrl+C 退出），或由 install.sh --mode supervise 后台化
  echo "守护模式启动：崩溃自动重启（日志: $LOG_FILE）"
  rotate_log
  echo $$ > "$PID_FILE"
  # 先重置自身信号处理器再 kill 0（向进程组发 TERM）：否则 TERM 会再次触发本 trap 形成自循环。
  # uvicorn 必须以“后台 + wait”方式运行：前台命令会阻塞 trap 的执行（bash 等前台命令退出才处理信号），
  # 导致 stop 杀不掉 uvicorn（死锁）；wait 可被信号中断、立即执行 trap。
  trap 'trap - INT TERM; kill 0 2>/dev/null; rm -f "$PID_FILE"; echo "守护已退出"; exit 0' INT TERM
  while true; do
    "$PY" -m uvicorn app.main:app --host "$HOST" --port "$PORT" >> "$LOG_FILE" 2>&1 &
    wait $!
    code=$?
    echo "[$(date '+%F %T')] 服务进程退出(code=$code)，3 秒后重启" >> "$LOG_FILE"
    sleep 3
  done
}

supervise_daemon() {
  if is_running; then echo "守护已在运行 (pid $(cat "$PID_FILE"))"; return 0; fi
  echo "后台启动守护进程（崩溃自动重启）..."
  setsid nohup "$0" supervise >> /dev/null 2>&1 < /dev/null &
  # 轮询健康端口等待就绪（最多约 12 秒）：比“等 1 秒看 pid”更可靠，
  # 兼容“旧进程刚停、端口仍在优雅释放”的启动竞态
  local i
  for i in $(seq 1 24); do
    if curl -s --max-time 1 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
      echo "守护已启动 (pid $(cat "$PID_FILE")) → http://$HOST:$PORT"
      return 0
    fi
    sleep 0.5
  done
  echo "守护启动失败，请查看日志：$LOG_FILE"; exit 1
}

case "${1:-start}" in
  start)        start ;;
  stop)         stop ;;
  restart)      stop; start ;;
  status)       status ;;
  supervise)    supervise ;;
  supervise-daemon) supervise_daemon ;;
  seed)         shift; "$PY" -m app.seed "$@" ;;
  *) echo "用法: $0 {start|stop|restart|status|supervise|supervise-daemon|seed}"; exit 1 ;;
esac
