#!/usr/bin/env bash
# ============================================================
# 生成「单文件安装器」：把离线全量包（内置 Python 运行时 + wheels + 代码）
# 打成一个可直接执行的 .run 文件，用户无需解压/命令行配置环境：
#     sudo bash meeting-board-installer-<日期>-x86_64.run
# 安装器行为：释放到 /opt/meeting-board → 提示输入管理员初始密码 → 离线安装
#             → 启动 systemd 服务 → 放行防火墙端口 → 打印访问地址与管理员账号
#
# 用法:
#   ./scripts/make_single_installer.sh [离线包] [输出文件]
#   不传离线包时取 dist/ 下最新的 meeting-board-offline-*.tar.gz
#   MB_ADMIN_USER（可选，默认 admin；密码不打包，安装时由用户在终端输入）
# 产物: dist/meeting-board-installer-<日期>-x86_64.run
# ============================================================
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"

PKG="${1:-$(ls -t dist/meeting-board-offline-*.tar.gz 2>/dev/null | head -1 || true)}"
[ -n "$PKG" ] && [ -f "$PKG" ] || { echo "错误：找不到离线包（先执行 ./scripts/make_offline_package.sh --no-download）" >&2; exit 1; }

OUT="${2:-dist/meeting-board-installer-$(date +%Y%m%d)-x86_64.run}"
ADMIN_USER="${MB_ADMIN_USER:-admin}"

# 构建机上的 python（优先系统 Python，避免 PATH 里 EDA 工具的同名包装脚本）
PY="/usr/bin/python3"
[ -x "$PY" ] || { [ -x .venv/bin/python ] && PY=.venv/bin/python; }
[ -x "$PY" ] || PY="python3"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> 解包离线包: $PKG"
tar -xzf "$PKG" -C "$WORK" --strip-components=1
[ -d "$WORK/runtime" ] && [ -d "$WORK/wheels" ] || { echo "错误：离线包结构异常（缺 runtime/wheels）" >&2; exit 1; }

# 单文件安装器只面向 x86_64：去掉 aarch64 运行时（约省 29MB）
rm -f "$WORK"/runtime/*aarch64* 2>/dev/null || true
ls "$WORK"/runtime/*x86_64* >/dev/null 2>&1 || { echo "错误：离线包缺少 x86_64 运行时" >&2; exit 1; }

echo "==> 写入安装器头部"
mkdir -p "$(dirname "$OUT")"
cat > "$OUT" <<'HEADER'
#!/usr/bin/env bash
# ============================================================
# 软件中心一周工作会议安排系统 · 单文件安装器（x86_64 · 离线）
#
# 用法（root 或带 sudo 的账号，一条命令，无需解压）：
#     sudo bash 本文件
#
# 安装器会自动完成：
#   1) 校验收到的文件/架构/系统
#   2) 释放内置 Python 运行时、依赖与业务代码到 /opt/meeting-board
#   3) 离线创建虚拟环境并安装依赖（全程不联网）
#   4) 安装并启动 systemd 服务（开机自启）
#   5) 放行防火墙端口（若启用 firewalld）
#   6) 打印访问地址与管理员账号
#
# 可选环境变量（一般无需设置）：
#   MB_DIR=/opt/meeting-board   安装目录
#   MB_PORT=8647                服务端口
#   MB_ADMIN_PASS=...           直接指定初始管理员密码（不设置则在终端提示输入）
#   MB_INSTALL_DRY_RUN=1        仅释放文件、不安装（调试用）
# ============================================================
set -euo pipefail

ADMIN_USER='__ADMIN_USER__'
ADMIN_USER="${MB_ADMIN_USER:-$ADMIN_USER}"
ADMIN_PASS=""
PORT="${MB_PORT:-8647}"
DEST="${MB_DIR:-/opt/meeting-board}"
DRY="${MB_INSTALL_DRY_RUN:-0}"

say() { printf '%s\n' "$*"; }
die() { printf '\n错误：%s\n' "$*" >&2; exit 1; }

if [ "$DRY" != "1" ] && [ "$(id -u)" != "0" ]; then
  say "==> 需要 root 权限，正在尝试 sudo 重新执行…"
  exec sudo -E bash "$0" "$@"
fi

arch="$(uname -m)"
case "$arch" in x86_64|amd64) ;; *) die "此安装包仅支持 x86_64（当前架构：$arch）" ;; esac
if [ -r /etc/os-release ]; then . /etc/os-release; fi
say "==> 目标系统：${PRETTY_NAME:-未知发行版} · $arch"
say "==> 安装目录：$DEST · 端口：$PORT"

# 已有数据保护：绝不覆盖已有会议数据库
if [ -f "$DEST/data/meeting.db" ]; then
  die "检测到 $DEST 已存在会议数据（data/meeting.db），为避免覆盖已中止安装。
     如为升级：cd $DEST && ./service.sh upgrade <新包>
     如确认重装：先备份 $DEST/data/ 并移走该目录后重跑本安装器。"
fi

# 管理员初始密码：安装时在终端明文提示输入（也可用 MB_ADMIN_PASS 预先指定）
if [ "$DRY" != "1" ]; then
  if [ -z "${MB_ADMIN_PASS:-}" ]; then
    printf '请输入管理员账号 %s 的初始密码（明文显示，输入后按回车）: ' "$ADMIN_USER"
    IFS= read -r ADMIN_PASS || ADMIN_PASS=""
    printf '\n'
    [ -n "$ADMIN_PASS" ] || die "未输入初始密码，安装已取消"
  else
    ADMIN_PASS="$MB_ADMIN_PASS"
  fi
  [ "${#ADMIN_PASS}" -le 128 ] || die "密码超过 128 字符，网页登录无法通过，安装已取消"
fi

say "==> 释放安装文件（无需手动解压）"
mkdir -p "$DEST"
PAYLOAD_LINE="$(grep -an '^__PAYLOAD_BELOW__$' "$0" | head -1 | cut -d: -f1 || true)"
[ -n "${PAYLOAD_LINE:-}" ] || die "安装包损坏：找不到内嵌数据段"
tail -n +$((PAYLOAD_LINE + 1)) "$0" | tar -xz -C "$DEST" || die "解压内嵌数据失败（安装包可能传输不完整）"

cd "$DEST"
[ -d runtime ] && [ -d wheels ] || die "安装包不完整：缺少 runtime/ 或 wheels/（请重新拷贝安装器）"
chmod +x run.sh service.sh backup.sh scripts/*.sh 2>/dev/null || true

if [ "$DRY" = "1" ]; then
  say "==> DRY RUN：文件已释放到 $DEST，跳过安装（调试模式）"
  exit 0
fi

# 预置内置 Python：install.sh 会优先用 $DEST/.venv/bin/python 写 .env，
# 这样即使服务器上没有可用的系统 python3，安装也不受影响。
say "==> 准备内置 Python 运行时"
RUNTIME_TGZ="$(ls runtime/cpython-*-x86_64-*.tar.gz 2>/dev/null | head -1 || true)"
[ -n "$RUNTIME_TGZ" ] || die "安装包不完整：缺少 x86_64 Python 运行时"
tar -xzf "$RUNTIME_TGZ" -C runtime/
RT_PY="runtime/python/bin/python3"
[ -x "$RT_PY" ] || RT_PY="runtime/python/bin/python3.12"
[ -x "$RT_PY" ] || die "内置 Python 解压异常（找不到 python 可执行文件）"
mkdir -p .venv/bin
ln -sfn "$DEST/$RT_PY" .venv/bin/python

say "==> 开始离线安装（内置 Python + 本地依赖 + systemd 服务）"
./scripts/install.sh --admin-pass "$ADMIN_PASS" --port "$PORT" --start

say "==> 等待服务就绪…"
ok=0
for i in $(seq 1 40); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then ok=1; break; fi
  elif [ -x "$DEST/.venv/bin/python" ]; then
    if "$DEST/.venv/bin/python" - "$PORT" <<'PY' >/dev/null 2>&1
import sys, urllib.request
urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/health", timeout=2).read()
PY
    then ok=1; break; fi
  fi
  sleep 1
done
[ "$ok" = "1" ] || die "服务未在预期时间内就绪。请执行：cd $DEST && ./service.sh status && ./service.sh logs"

# 防火墙放行（firewalld 存在且运行时才操作，失败不影响主流程）
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-port="$PORT/tcp" >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
  say "==> 已放行防火墙端口 $PORT/tcp"
fi

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -n "${IP:-}" ] || IP="<服务器IP>"

cat <<EOF

============================================================
 安装完成 ✅
------------------------------------------------------------
 访问地址 : http://$IP:$PORT/
 统计页   : http://$IP:$PORT/stats
 管理员   : $ADMIN_USER（初始密码为安装时你在终端输入的密码）
------------------------------------------------------------
 安装目录 : $DEST
 常用命令 : cd $DEST && ./service.sh status | restart | logs
============================================================
EOF
exit 0

__PAYLOAD_BELOW__
HEADER

# 注入管理员账号名（安装时不再内置密码，改为在终端明文提示输入）
"$PY" - "$OUT" "$ADMIN_USER" <<'PY'
import sys
path, user = sys.argv[1], sys.argv[2]

def shq(s: str) -> str:          # 生成可作为单引号字面量安全嵌入的内容
    return s.replace("'", "'\\''")

text = open(path, encoding='utf-8').read()
text = text.replace('__ADMIN_USER__', shq(user))
open(path, 'w', encoding='utf-8').write(text)
PY

echo "==> 追加内嵌数据（约 $(du -sh "$WORK" | cut -f1)，打包需几十秒）"
tar -czf - -C "$WORK" . >> "$OUT"
chmod +x "$OUT"

echo "==> 单文件安装器已生成: $OUT ($(du -h "$OUT" | cut -f1))"
echo "    用户操作（一条命令，无需解压）:"
echo "      sudo bash $(basename "$OUT")"
