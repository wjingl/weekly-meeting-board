#!/usr/bin/env bash
# ============================================================
# 制作「全离线封闭部署包」：包含独立 Python 运行时（x86_64 + aarch64）
# 与全部 pip 依赖（wheels），可在【内网、完全空白、无法联网】的服务器上
# 一键安装，全程零网络访问。
#
# 用法: ./scripts/make_offline_package.sh [--no-download] [--out dist]
#   --no-download   跳过一切下载（使用 tools/cache 中的缓存；首次构建会缓存
#                    Python 运行时与 pip wheels，之后可纯离线重打部署包）
# 产物: dist/meeting-board-offline-<版本>.tar.gz
# 服务器上: tar -xzf ... && ./scripts/install.sh --admin-pass 密码 --start
#           （install.sh 自动检测离线包，全程断网可用）
# ============================================================
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"

PY_TAG="3.12.13"
REL_TAG="20260807"
ARCH_GLIBC=("x86_64" "aarch64")
BASE_URL="https://github.com/astral-sh/python-build-standalone/releases/download/${REL_TAG}"
CACHE="$DIR/tools/cache"
OUT="${OUT:-$DIR/dist}"
SKIP_DL="${1:-}"

mkdir -p "$CACHE" "$OUT"

echo "==> 离线包版本: $(date +%Y%m%d) · CPython ${PY_TAG}（x86_64 + aarch64，glibc）"

# 1) 下载独立 Python 运行时（x86_64 + aarch64）
if [ "$SKIP_DL" != "--no-download" ]; then
  echo "==> 下载 Python 运行时（共约 60MB，仅首次需要）"
  for arch in "${ARCH_GLIBC[@]}"; do
    name="cpython-${PY_TAG}+${REL_TAG}-${arch}-unknown-linux-gnu-install_only_stripped.tar.gz"
    if [ -f "$CACHE/$name" ]; then echo "    缓存命中: $name"; continue; fi
    echo "    下载 ${arch} ..."
    curl -sL --fail --retry 3 -o "$CACHE/$name" "$BASE_URL/$name"
  done
fi

# 2) pip 依赖 wheels（双平台，仅二进制）：
#    优先使用本地缓存 tools/cache/wheels/（首次联网下载后缓存，之后可纯离线重打）。
#    缓存与 requirements.lock 绑定：lock 变更时自动重新下载，避免旧缓存缺包导致离线安装失败。
WHEEL_CACHE="$CACHE/wheels"
LOCK_HASH="$(sha256sum requirements.lock 2>/dev/null | cut -d' ' -f1)"
if [ -f "$WHEEL_CACHE/.lock.sha256" ] && [ "$(cat "$WHEEL_CACHE/.lock.sha256" 2>/dev/null)" = "$LOCK_HASH" ] \
   && [ "$(find "$WHEEL_CACHE" -name '*.whl' 2>/dev/null | wc -l)" -ge 1 ]; then
  echo "==> wheels 缓存命中（与 requirements.lock 一致，$(find "$WHEEL_CACHE" -name '*.whl' | wc -l) 个）"
elif [ "$SKIP_DL" = "--no-download" ]; then
  echo "==> 错误：--no-download 但本地 wheels 缓存缺失或与 requirements.lock 不一致（tools/cache/wheels/）" >&2
  exit 1
else
  echo "==> 下载 pip 依赖 wheels（双平台；完成后缓存到 tools/cache/wheels/）"
  rm -rf "$OUT/wheels" && mkdir -p "$OUT/wheels"
  .venv/bin/pip download -r requirements.lock \
    --only-binary=:all: \
    --platform manylinux2014_x86_64 --platform manylinux2014_aarch64 \
    --python-version 312 --implementation cp --abi cp312 \
    -d "$OUT/wheels" --quiet
  echo "    wheels 数量: $(ls "$OUT/wheels" | wc -l)"
  rm -rf "$WHEEL_CACHE" && cp -r "$OUT/wheels" "$WHEEL_CACHE"
  echo "$LOCK_HASH" > "$WHEEL_CACHE/.lock.sha256"
  rm -rf "$OUT/wheels"
fi

# 3) 组装离线包目录
echo "==> 组装离线包"
STAGE="$OUT/offline-stage"
rm -rf "$STAGE"
mkdir -p "$STAGE/runtime"
for arch in "${ARCH_GLIBC[@]}"; do
  name="cpython-${PY_TAG}+${REL_TAG}-${arch}-unknown-linux-gnu-install_only_stripped.tar.gz"
  cp "$CACHE/$name" "$STAGE/runtime/$name"
done
cp -r "$WHEEL_CACHE" "$STAGE/wheels"
# 业务代码与部署脚本（不含 venv / data / __pycache__ / tools）
for item in app static scripts run.sh service.sh backup.sh requirements.txt requirements.lock README.md OPS.md VERSION Dockerfile .dockerignore deploy; do
  [ -e "$item" ] && cp -r "$item" "$STAGE/"
done
# 安全护栏：明确剔除开发数据/密钥/环境文件（data 目录、.env、*.db、secret.key），
# 保证离线包始终是【全新空库】，绝不携带调试数据或敏感文件
rm -rf "$STAGE/data" "$STAGE/.env" "$STAGE/runtime/python" 2>/dev/null || true
find "$STAGE" -type f \( -name "*.db" -o -name "*.sqlite*" -o -name "*.log" -o -name "*.pid" \
  -o -name "secret.key" -o -name ".env" \) -delete 2>/dev/null || true
if [ -d "$DIR/data" ] || [ -f "$DIR/.env" ]; then
  echo "    注意：项目根存在 data/ 或 .env（开发数据），已确认不会打入离线包"
fi
find "$STAGE" -name "__pycache__" -type d -prune -exec rm -rf {} \; 2>/dev/null || true
find "$STAGE" -name "*.pyc" -delete 2>/dev/null || true

# 4) 打包（全量离线包：运行时 + wheels + 代码，全新安装/升级均可用）
TARBALL="$OUT/meeting-board-offline-$(date +%Y%m%d).tar.gz"
tar -czf "$TARBALL" -C "$OUT" offline-stage

# 4b) 精简升级包（只含业务代码，几 MB；供 service.sh upgrade 增量升级。
#      仅在依赖未变化时生成——requirements.lock 有变更时必须用上面的全量包升级）
UP_ROOT="$OUT/upgroot"
rm -rf "$UP_ROOT" && mkdir -p "$UP_ROOT/offline-stage"
for item in app static scripts deploy run.sh service.sh backup.sh VERSION \
            requirements.txt requirements.lock README.md OPS.md Dockerfile .dockerignore; do
  [ -e "$item" ] && cp -r "$item" "$UP_ROOT/offline-stage/"
done
rm -rf "$UP_ROOT/offline-stage/data" 2>/dev/null || true
find "$UP_ROOT/offline-stage" -name "__pycache__" -type d -prune -exec rm -rf {} \; 2>/dev/null || true
find "$UP_ROOT/offline-stage" -name "*.pyc" -delete 2>/dev/null || true
UP_TARBALL="$OUT/meeting-board-upgrade-$(date +%Y%m%d).tar.gz"
tar -czf "$UP_TARBALL" -C "$UP_ROOT" offline-stage
rm -rf "$UP_ROOT"

rm -rf "$STAGE" "$OUT/wheels"

# 5) 自检：两个包都必须不含任何数据库/密钥/环境文件，否则视为构建失败
for tb in "$TARBALL" "$UP_TARBALL"; do
  if tar -tzf "$tb" | grep -qE '(^|/)data/|\.db$|\.sqlite|secret\.key|(^|/)\.env$'; then
    echo "==> 错误：$tb 包含数据/密钥文件，构建中止（请检查 scripts/make_offline_package.sh 的剔除清单）" >&2
    rm -f "$TARBALL" "$UP_TARBALL"
    exit 1
  fi
done
echo "==> 全量离线包已生成: $TARBALL ($(du -h "$TARBALL" | cut -f1)) · 已通过【不含任何数据文件】自检"
echo "    全新安装: tar -xzf $TARBALL && cd offline-stage && ./scripts/install.sh --admin-pass 密码 --start"
echo "==> 精简升级包已生成: $UP_TARBALL ($(du -h "$UP_TARBALL" | cut -f1)) · 已通过【不含任何数据文件】自检"
echo "    增量升级: ./service.sh upgrade $UP_TARBALL（依赖有变化时请改用全量包）"
