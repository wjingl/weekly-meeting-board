#!/usr/bin/env bash
# ============================================================
# 日常运维脚本（安装完成后使用）：
#   ./service.sh start          启动服务
#   ./service.sh stop           停止服务
#   ./service.sh restart        重启服务
#   ./service.sh status         查看运行状态
#   ./service.sh info           查看运维信息（版本/端口/数据量/磁盘占用/自启状态）
#   ./service.sh logs           实时查看日志（Ctrl+C 退出）
#   ./service.sh backup         立即备份数据库（保留最近 14 份，建议配 crontab）
#   ./service.sh upgrade <包>   升级到新版本（自动备份→停服→换代码→更新依赖→启动自检，数据不丢）
#                               包：全量包 meeting-board-offline-*.tar.gz 或精简升级包
#                               meeting-board-upgrade-*.tar.gz（后者依赖未变化，跳过依赖安装）
#   ./service.sh autostart-on   配置开机自启（systemd 自动；supervise 用 crontab @reboot）
#   ./service.sh autostart-off  取消开机自启
# 自动识别安装方式（systemd / Docker / 守护进程），无需记忆具体命令。
# ============================================================
set -eu
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

SUDO=""
[ "$(id -u)" = "0" ] || SUDO="sudo"

# 优先使用项目虚拟环境
PY="python3"
[ -x "$DIR/.venv/bin/python" ] && PY="$DIR/.venv/bin/python"

# 识别部署方式：systemd 服务单元 > Docker 容器 > 守护进程（install.sh 自动选择其一）
detect_backend() {
  if command -v systemctl >/dev/null 2>&1 && [ -f /etc/systemd/system/meeting.service ]; then
    echo systemd
  elif command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx meeting-board; then
    echo docker
  else
    echo supervise
  fi
}
BACKEND="$(detect_backend)"

port() {
  grep -E '^MEETING_PORT=' .env 2>/dev/null | head -1 | cut -d= -f2 | tr -d "'\"" || echo 8647
}

# 等待端口释放（uvicorn 优雅停机需要片刻）；返回 0 表示已释放，1 表示仍被占用
wait_port_free() {
  local p="$1" i
  command -v ss >/dev/null 2>&1 || return 0
  for i in 1 2 3 4 5; do
    ss -tln 2>/dev/null | grep -q ":$p " || return 0
    sleep 1
  done
  return 1
}

do_start() {
  case "$BACKEND" in
    systemd)
      $SUDO systemctl daemon-reload   # 自动重新读取单元文件（含手动修改），避免用旧配置
      $SUDO systemctl start meeting ;;
    docker)    docker start meeting-board ;;
    supervise)
      wait_port_free "$(port)"   # 旧进程仍在优雅释放端口时，先等它释放，避免新进程绑定失败
      ./run.sh supervise-daemon
      ;;
  esac
  echo "==> 服务已启动（${BACKEND} 模式）→ http://<服务器IP>:$(port)"
}

do_stop() {
  case "$BACKEND" in
    systemd)   $SUDO systemctl stop meeting ;;
    docker)    docker stop meeting-board ;;
    supervise) ./run.sh stop ;;
  esac
  # 等待端口自然释放；5 秒后仍被占用说明有残留进程，强制结束（仅限本实例端口，避免误杀同机其他服务）
  if ! wait_port_free "$(port)"; then
    echo "    端口 $(port) 在等待 5 秒后仍被占用，强制结束残留 uvicorn…"
    pkill -f "[u]vicorn app.main:app.*--port $(port)" 2>/dev/null || true
    sleep 1
  fi
  echo "==> 服务已停止"
}

# ============================================================
# 标准升级流程（业界常规做法：备份 → 停服 → 替换代码 → 更新依赖 → 启动 → 自检）
# 关键：data/（数据库/日志/配置）与 .env 原样保留，绝不删除 —— 数据不会丢。
# 用法: ./service.sh upgrade <新版本离线包.tar.gz>
# ============================================================
do_upgrade() {
  local pkg="${1:?用法: ./service.sh upgrade <新版本离线包.tar.gz>}"
  [ -f "$pkg" ] || { echo "找不到安装包: $pkg" >&2; exit 1; }
  echo "==> 升级开始：先自动备份数据 → 停服 → 替换代码 → 更新依赖 → 启动并自检"
  # 1) 备份（升级失败的兜底）
  ./backup.sh || { echo "备份失败，已中止升级" >&2; exit 1; }
  # 2) 停服
  do_stop
  # 3) 解压新包到临时目录并校验结构
  local tmp; tmp="$(mktemp -d)"
  tar -xzf "$pkg" -C "$tmp" 2>/dev/null || { echo "安装包解压失败" >&2; rm -rf "$tmp"; exit 1; }
  local stage="$tmp/offline-stage"
  [ -f "$stage/app/main.py" ] || { echo "包结构异常（缺少 app/main.py），已中止" >&2; rm -rf "$tmp"; exit 1; }
  # 依赖锁定文件是否有变化（在替换代码前记录：用于判断精简升级包是否允许跳过依赖安装）
  local LOCK_CHANGED=0
  [ -f "$DIR/requirements.lock" ] && [ -f "$stage/requirements.lock" ] \
    && ! cmp -s "$DIR/requirements.lock" "$stage/requirements.lock" && LOCK_CHANGED=1
  # 4) 替换业务代码（data/、.env 不在包内，原样保留 —— 数据与配置不丢）
  echo "==> 替换业务代码（data/ 与 .env 保留不动）"
  for item in app static scripts deploy run.sh service.sh backup.sh VERSION \
              requirements.txt requirements.lock README.md OPS.md Dockerfile .dockerignore; do
    [ -e "$stage/$item" ] && cp -r "$stage/$item" "$DIR/"
  done
  find "$DIR" -name "__pycache__" -type d -prune -exec rm -rf {} \; 2>/dev/null || true
  # 5) 更新 Python 依赖：
  #    全量包自带 wheels → 离线安装；精简升级包（无 wheels）→ 依赖未变化时跳过（离线服务器不碰网络）
  if [ -d "$stage/wheels" ]; then
    if [ -x "$DIR/.venv/bin/python" ]; then
      echo "==> 更新依赖（离线 wheels）"
      "$DIR/.venv/bin/python" -m pip install --quiet --no-index \
        --find-links "$stage/wheels" -r "$stage/requirements.lock" \
        || { echo "依赖安装失败，已中止；可用 data/backups/ 恢复数据" >&2; rm -rf "$tmp"; exit 1; }
    else
      echo "==> 包内含 wheels 但未找到 .venv，跳过依赖安装（升级仅替换代码）"
    fi
  elif [ "$LOCK_CHANGED" = "1" ]; then
    echo "==> 依赖锁定文件有变化但安装包未包含 wheels；请改用全量离线包升级" >&2
    rm -rf "$tmp"; exit 1
  else
    echo "==> 精简升级包：依赖未变化，跳过依赖安装（离线服务器不碰网络）"
  fi
  rm -rf "$tmp"
  # 6) 启动并自检
  echo "==> 启动服务并自检"
  do_start
  sleep 3
  if curl -s --max-time 3 "http://127.0.0.1:$(port)/health" >/dev/null 2>&1; then
    echo "==> 升级成功 ✅（数据完好，备份在 data/backups/）"
  else
    echo "==> 升级后健康检查未通过，请 ./service.sh logs 查看日志；"
    echo "    如需回滚：从 data/backups/ 恢复数据库并重新 ./service.sh start"
  fi
}

autostart_on() {
  case "$BACKEND" in
    systemd)
      $SUDO systemctl enable meeting >/dev/null 2>&1
      echo "==> 已设置开机自启（systemd：systemctl enable meeting）" ;;
    docker)
      echo "==> Docker 模式已由 restart=unless-stopped 保证（容器随 Docker 启动自动拉起）" ;;
    supervise)
      if crontab -l 2>/dev/null | grep -qF "cd '$DIR' && ./run.sh supervise-daemon"; then
        echo "==> 开机自启已存在（crontab @reboot）"
      else
        # 注意：子 shell 会继承 set -e，空 crontab 时 crontab -l 返回 1 会中断 echo，
        # 导致写入空 crontab —— 必须加 || true
        ( crontab -l 2>/dev/null || true; echo "@reboot cd '$DIR' && ./run.sh supervise-daemon" ) | crontab -
        echo "==> 已配置开机自启（crontab @reboot；以当前用户身份运行：$(id -un)）"
      fi ;;
  esac
}

autostart_off() {
  case "$BACKEND" in
    systemd)
      $SUDO systemctl disable meeting >/dev/null 2>&1 || true
      echo "==> 已取消开机自启（systemd）" ;;
    docker)
      echo "==> Docker 模式如需取消自启，请执行: docker update --restart=no meeting-board" ;;
    supervise)
      crontab -l 2>/dev/null | grep -vF "cd '$DIR' && ./run.sh supervise-daemon" | crontab - 2>/dev/null || true
      echo "==> 已取消开机自启（crontab @reboot）" ;;
  esac
}

autostart_status() {
  case "$BACKEND" in
    systemd)   $SUDO systemctl is-enabled meeting 2>/dev/null || echo disabled ;;
    docker)    docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' meeting-board 2>/dev/null || echo unknown ;;
    supervise)
      if crontab -l 2>/dev/null | grep -qF "cd '$DIR' && ./run.sh supervise-daemon"; then
        echo "已开启（crontab @reboot）"
      else
        echo "未开启（服务器重启后需手动 ./service.sh start）"
      fi ;;
  esac
}

cmd_info() {
  local p="$(port)"
  echo "===== 服务运维信息 ====="
  echo "软件版本 : $(cat "$DIR/VERSION" 2>/dev/null || echo '1.0.0')"
  echo "部署方式 : $BACKEND"
  echo "监听端口 : $p"
  echo "安装目录 : $DIR"
  echo "数据目录 : $DIR/data（$(du -sh "$DIR/data" 2>/dev/null | cut -f1)）"
  echo "数据库   : meeting.db（$(du -h "$DIR/data/meeting.db" 2>/dev/null | cut -f1)）"
  echo "日志     : meeting.log（$(du -h "$DIR/data/meeting.log" 2>/dev/null | cut -f1)）"
  echo "开机自启 : $(autostart_status)"
  # 服务状态与版本（通过 API，服务在线时）
  if curl -s --max-time 2 "http://127.0.0.1:$p/health" >/dev/null 2>&1; then
    curl -s --max-time 2 "http://127.0.0.1:$p/health" | "$PY" -c \
      "import sys,json;d=json.load(sys.stdin);print('服务版本 :', d.get('version','?'), '| 服务器时间:', d.get('server_time',''))" 2>/dev/null || true
    curl -s --max-time 2 "http://127.0.0.1:$p/api/meta" | "$PY" -c \
      "import sys,json;d=json.load(sys.stdin);print('当前周   :', d['current_week_start'], '| 矫正:', d.get('current_week_override') and d['current_week_override']['week_start'] or '无')" 2>/dev/null || true
  else
    echo "服务状态 : 未运行"
  fi
  # 数据量
  "$PY" - "$DIR/data/meeting.db" <<'PY' 2>/dev/null || true
import sqlite3, sys
c = sqlite3.connect(sys.argv[1])
try:
    print(f"数据量   : 周 {c.execute('SELECT COUNT(*) FROM weeks').fetchone()[0]} | "
          f"会议 {c.execute('SELECT COUNT(*) FROM entries').fetchone()[0]} | "
          f"修订 {c.execute('SELECT COUNT(*) FROM revisions').fetchone()[0]} | "
          f"常用项 {c.execute('SELECT COUNT(*) FROM quick_options').fetchone()[0]}")
except Exception:
    pass
PY
  echo "备份     : 最近 $(ls "$DIR/data/backups"/meeting-*.db 2>/dev/null | wc -l) 份（data/backups/，可用 ./service.sh backup 手动备份）"
  echo "=========================="
}

case "${1:-status}" in
  start)   do_start ;;
  stop)    do_stop ;;
  restart) do_stop; do_start ;;
  status)
    case "$BACKEND" in
      systemd)   $SUDO systemctl status meeting --no-pager || true ;;
      docker)    docker ps -a --filter name=meeting-board --format '{{.Names}}\t{{.Status}}\t{{.Ports}}' ;;
      supervise) ./run.sh status ;;
    esac
    ;;
  info) cmd_info ;;
  backup) ./backup.sh ;;
  upgrade) do_upgrade "${2:-}" ;;
  logs)
    case "$BACKEND" in
      systemd)   $SUDO journalctl -u meeting -f ;;
      docker)    docker logs -f meeting-board ;;
      supervise) tail -f data/meeting.log ;;
    esac
    ;;
  autostart-on)  autostart_on ;;
  autostart-off) autostart_off ;;
  *)
    sed -n '3,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
