#!/usr/bin/env bash
# 数据库备份：SQLite 在线热备（WAL 下安全），默认保留最近 14 份
set -eu
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${MEETING_DATA_DIR:-$DIR/data}"
KEEP="${BACKUP_KEEP:-14}"
BACKUP_DIR="${BACKUP_DIR:-$DATA_DIR/backups}"
mkdir -p "$BACKUP_DIR"
umask 077   # 备份文件仅本人可读写（含用户口令哈希 / 令牌签名密钥，防止同机用户读取）
STAMP="$(date '+%Y%m%d-%H%M%S')"

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$DATA_DIR/meeting.db" ".backup '$BACKUP_DIR/meeting-$STAMP.db'"
else
  "$DIR/.venv/bin/python" - "$BACKUP_DIR/meeting-$STAMP.db" <<'PY'
import sqlite3, sys
src, dst = "data/meeting.db", sys.argv[1]
con = sqlite3.connect(src)
b = sqlite3.connect(dst)
con.backup(b)
b.close(); con.close()
PY
fi
# 清理旧备份
ls -1t "$BACKUP_DIR"/meeting-*.db 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "备份完成: $BACKUP_DIR/meeting-$STAMP.db (保留最近 $KEEP 份)"
