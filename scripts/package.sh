#!/usr/bin/env bash
# ============================================================
# 打包部署包：源码 + 部署脚本（不含 .venv / data / __pycache__）
# 用法: ./scripts/package.sh [输出目录]
# 产物: dist/meeting-board-<版本>.tar.gz
# 目标机上: tar -xzf ... && ./scripts/install.sh --admin-pass 密码 --install-systemd --start
# ============================================================
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$DIR/dist}"
VERSION="$(git -C "$DIR" describe --tags 2>/dev/null || date +%Y%m%d%H%M%S)"
mkdir -p "$OUT"
TARBALL="$OUT/meeting-board-${VERSION}.tar.gz"

tar -czf "$TARBALL" -C "$DIR" \
  app static requirements.txt run.sh service.sh backup.sh README.md OPS.md VERSION Dockerfile .dockerignore \
  scripts deploy/meeting.service

# 自检：部署包不得包含任何数据/密钥/环境文件（保证服务器全新空库）
if tar -tzf "$TARBALL" | grep -qE '(^|/)data/|\.db$|\.sqlite|secret\.key|(^|/)\.env$'; then
  echo "错误：部署包包含数据/密钥文件，构建中止" >&2
  rm -f "$TARBALL"
  exit 1
fi
echo "打包完成: $TARBALL ($(du -h "$TARBALL" | cut -f1)) · 已通过【不含任何数据文件】自检"
echo "部署步骤:"
echo "  1) tar -xzf $TARBALL -C /opt/meeting-board"
echo "  2) cd /opt/meeting-board && ./scripts/install.sh --admin-pass 你的密码 --install-systemd --start"
