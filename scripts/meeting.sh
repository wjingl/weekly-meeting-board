#!/usr/bin/env bash
# ============================================================
# 命令行工具：通过平台开放接口快速读取 / 编辑会议安排（登录使用 MD5，不暴露明文密码）
# 用法:
#   ./scripts/meeting.sh login <用户名> [密码]        登录（缺省密码则交互输入）
#   ./scripts/meeting.sh week [--date 2026-08-17]     读取某周（默认本周）
#   ./scripts/meeting.sh add    --day 1 --period am --time 8:00 --time-end 9:00 \
#                              --title 周例会 --content 部署本周工作 \
#                              --loc 武汉值班室 --parts "二部、三部" \
#                              --unit 参谋部 --person 王五 [--remark 备注]
#   ./scripts/meeting.sh edit <会议id>  参数同 add
#   ./scripts/meeting.sh del <会议id>
#   ./scripts/meeting.sh note "备注文本"               更新本周备注
#   ./scripts/meeting.sh prepared 制表人               更新制表人
#   ./scripts/meeting.sh revisions [--date 2026-08-17] 修订记录
#   ./scripts/meeting.sh stats [--start 2026-01-01 --end 2026-12-31]
#   ./scripts/meeting.sh export --date 2026-08-17      导出 CSV
#   ./scripts/meeting.sh reset                         上线前清空全部会议数据（保留用户账号）
#   ./scripts/meeting.sh passwd <用户名> [新密码]       修改/重置用户密码（运维）
# 环境变量:
#   MEETING_URL        服务地址（默认 http://127.0.0.1:8000）
#   MEETING_TOKEN_FILE 令牌缓存文件（默认 ~/.meeting_token）
# ============================================================
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${MEETING_URL:-http://127.0.0.1:8000}/api"
TOKEN_FILE="${MEETING_TOKEN_FILE:-$HOME/.meeting_token}"
# 优先使用项目虚拟环境（reset 等命令需要 import app 及 fastapi 依赖）
PY="${PYTHON:-python3}"
[ -x "$DIR/.venv/bin/python" ] && PY="$DIR/.venv/bin/python"

md5() { "$PY" -c "import hashlib,sys; print(hashlib.md5(sys.argv[1].encode()).hexdigest())" "$1"; }
jstr() { "$PY" -c "import sys,json; print(json.dumps(sys.argv[1]))" "$1"; }

req() { # req METHOD PATH [DATA]
  local method="$1" path="$2" data="${3:-}"
  local args=(-sS -X "$method" "$BASE$path")
  [ -n "$data" ] && args+=(-H 'Content-Type: application/json' -d "$data")
  [ -f "$TOKEN_FILE" ] && args+=(-H "Authorization: Bearer $(cat "$TOKEN_FILE")")
  curl "${args[@]}"
}

pyjson() { # pyjson 'python-expr-on-d'  从 stdin 读 JSON 并输出表达式结果
  "$PY" -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null || true
}

current_week() { req GET /weeks/current | pyjson "d['id']"; }

cmd_login() {
  local user="$1" pass="${2:-}"
  [ -n "$pass" ] || read -rsp "密码: " pass; echo >&2
  local data="{\"username\":$(jstr "$user"),\"password_md5\":\"$(md5 "$pass")\"}"
  local resp; resp="$(req POST /auth/login "$data")"
  local token; token="$(echo "$resp" | pyjson "d.get('token','')")"
  if [ -n "$token" ]; then umask 077; echo "$token" > "$TOKEN_FILE"; echo "登录成功（令牌已保存到 $TOKEN_FILE）";
  else echo "登录失败：$resp" >&2; exit 1; fi
}

parse_date() { # 解析 --date，输出到 DATE
  DATE=""
  while [ $# -gt 0 ]; do
    case "$1" in --date) DATE="$2"; shift 2;; *) echo "未知参数: $1" >&2; exit 1;; esac
  done
}

fmt_week() { # 参数为周 JSON 文件
  "$PY" - "$1" <<'PY'
import sys, json
d = json.load(open(sys.argv[1], encoding='utf-8'))
days = d["days"]
print(f"周 {d['start_date']} ～ {days[6]['date']}" + ("（本周）" if d.get("is_current") else "（历史周）"))
print(f"制表人：{d['prepared_by'] or '—'}   最近编辑：{d['updated_at']}   分支：{d['revision']['branch']} ({d['revision']['count']} 条修订)")
if d.get('note'): print(f"备注：{d['note']}")
for e in sorted(d["entries"], key=lambda x: (x["day"], x["period"], x["seq"])):
    day = days[e["day"]-1]["name"]; per = "上午" if e["period"] == "am" else "下午"
    title = f" | 标题:{e['title']}" if e.get("title") else ""
    extra = f" | 备注:{e['remark']}" if e.get("remark") else ""
    print(f"  [{e['id']}] {day}·{per} {e['time']}{title} | {e['location']} | 参与:{e['participants'] or '—'} | 主办:{e['organizer'] or '—'}{extra}")
PY
}

cmd_week() {
  parse_date "$@"
  local path
  if [ -n "$DATE" ]; then path="/weeks/by-date/$DATE"; else path="/weeks/current"; fi
  local tmp; tmp="$(mktemp)"
  req GET "$path" > "$tmp"
  fmt_week "$tmp"
  rm -f "$tmp"
}

entry_payload() { # day period time time_end title content loc parts unit person org remark
  "$PY" -c "import json,sys
print(json.dumps({'day': int(sys.argv[1]), 'period': sys.argv[2], 'seq': 0,
 'time': sys.argv[3], 'time_end': sys.argv[4], 'title': sys.argv[5], 'content': sys.argv[6],
 'location': sys.argv[7], 'participants': sys.argv[8],
 'org_unit': sys.argv[9], 'org_person': sys.argv[10],
 'organizer': sys.argv[11], 'remark': sys.argv[12]}))" "$@"
}

parse_fields() { # 解析会议字段到全局变量（并记录哪些字段被显式提供，供部分更新使用）
  DAY=""; PERIOD=""; TIME=""; TIME_END=""; TITLE=""; CONTENT=""; LOC=""; PARTS=""; UNIT=""; PERSON=""; ORG=""; REMARK=""
  SET_DAY=0; SET_PERIOD=0; SET_TIME=0; SET_TIME_END=0; SET_TITLE=0; SET_CONTENT=0
  SET_LOC=0; SET_PARTS=0; SET_UNIT=0; SET_PERSON=0; SET_ORG=0; SET_REMARK=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --day) DAY="$2"; SET_DAY=1; shift 2;; --period) PERIOD="$2"; SET_PERIOD=1; shift 2;;
      --time) TIME="$2"; SET_TIME=1; shift 2;; --time-end) TIME_END="$2"; SET_TIME_END=1; shift 2;;
      --title) TITLE="$2"; SET_TITLE=1; shift 2;; --content) CONTENT="$2"; SET_CONTENT=1; shift 2;;
      --loc) LOC="$2"; SET_LOC=1; shift 2;; --parts) PARTS="$2"; SET_PARTS=1; shift 2;;
      --unit) UNIT="$2"; SET_UNIT=1; shift 2;; --person) PERSON="$2"; SET_PERSON=1; shift 2;;
      --org) ORG="$2"; SET_ORG=1; shift 2;; --remark) REMARK="$2"; SET_REMARK=1; shift 2;;
      *) echo "未知参数: $1" >&2; exit 1;;
    esac
  done
  [ -n "$ORG" ] || ORG="${UNIT}${PERSON}主办"
}

cmd_add() {
  parse_fields "$@"
  [ -n "$DAY" ] && [ -n "$PERIOD" ] && [ -n "$TIME" ] && [ -n "$LOC" ] && { [ -n "$UNIT" ] || [ -n "$PERSON" ] || [ -n "$ORG" ]; } \
    || { echo "缺少必填字段：--day --period --time --loc --unit/--person(--org)" >&2; exit 1; }
  local week; week="$(current_week)"
  req POST "/weeks/$week/entries" "$(entry_payload "$DAY" "$PERIOD" "$TIME" "$TIME_END" "$TITLE" "$CONTENT" "$LOC" "$PARTS" "$UNIT" "$PERSON" "$ORG" "$REMARK")"; echo
}
cmd_edit() {
  local eid="$1"; shift; parse_fields "$@"
  # 部分更新：只提交用户显式提供的字段，未提供的保持原值（不会误清空标题/内容等）
  if [ "$((SET_DAY+SET_PERIOD+SET_TIME+SET_TIME_END+SET_TITLE+SET_CONTENT+SET_LOC+SET_PARTS+SET_UNIT+SET_PERSON+SET_ORG+SET_REMARK))" = "0" ]; then
    echo "用法: meeting.sh edit <会议id> [--time 14:00] [--title ...] ...（至少提供一个要修改的字段）" >&2; exit 1
  fi
  local week; week="$(current_week)"
  local data
  data="$("$PY" - "$DAY" "$SET_DAY" "$PERIOD" "$SET_PERIOD" "$TIME" "$SET_TIME" "$TIME_END" "$SET_TIME_END" \
                 "$TITLE" "$SET_TITLE" "$CONTENT" "$SET_CONTENT" "$LOC" "$SET_LOC" \
                 "$PARTS" "$SET_PARTS" "$UNIT" "$SET_UNIT" "$PERSON" "$SET_PERSON" \
                 "$ORG" "$SET_ORG" "$REMARK" "$SET_REMARK" <<'PY'
import json, sys
names = ["day", "period", "time", "time_end", "title", "content",
         "location", "participants", "org_unit", "org_person", "organizer", "remark"]
vals = {}
for i, name in enumerate(names):
    raw, flag = sys.argv[i * 2 + 1], sys.argv[i * 2 + 2]
    if flag == "1":
        vals[name] = int(raw) if name == "day" else raw
print(json.dumps(vals, ensure_ascii=False))
PY
)"
  req PUT "/weeks/$week/entries/$eid" "$data"; echo
}
cmd_del() {
  local week; week="$(current_week)"
  req DELETE "/weeks/$week/entries/${1:?用法: del <会议id>}"; echo
}
cmd_note() { req PUT "/weeks/$(current_week)/note" "{\"note\":$(jstr "$1")}"; echo; }
cmd_prepared() { req PUT "/weeks/$(current_week)/prepared_by" "{\"prepared_by\":$(jstr "$1")}"; echo; }
cmd_revisions() {
  parse_date "$@"
  local week; week="$(current_week)"; [ -n "$DATE" ] && week="$DATE"
  local tmp; tmp="$(mktemp)"
  req GET "/weeks/$week/revisions" > "$tmp"
  "$PY" - "$tmp" <<'PY'
import sys, json
d = json.load(open(sys.argv[1], encoding='utf-8'))
print(f"分支 {d['branch']} 修订记录：")
for r in d["revisions"]:
    print(f"  #{r['id']} {r['created_at']} {r['author']} [{r['action']}] {r['message']}")
PY
  rm -f "$tmp"
}
cmd_stats() {
  local start="" end=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --start) start="$2"; shift 2;; --end) end="$2"; shift 2;;
      *) echo "未知参数: $1" >&2; exit 1;;
    esac
  done
  local q=""
  [ -n "$start" ] && q="${q}start=${start}&"
  [ -n "$end" ] && q="${q}end=${end}&"
  local tmp; tmp="$(mktemp)"
  req GET "/stats/overview?${q}" > "$tmp"
  "$PY" - "$tmp" <<'PY'
import sys, json
d = json.load(open(sys.argv[1], encoding='utf-8'))
print(f"会议总场次：{d['total_entries']}（{d['total_weeks']} 周，周均 {d['avg_per_week']}）")
print(f"最忙时段：{d['busiest_hour']}:00 左右 | 主办最多：{d['top_organizer']} | 地点最多：{d['top_location']}")
print(f"上午 {d['am_pm']['am']} 场 / 下午 {d['am_pm']['pm']} 场")
print("周趋势: " + ", ".join(f"{w}={c}场" for w, c in d["weekly_trend"][-6:]) if d["weekly_trend"] else "")
PY
  rm -f "$tmp"
}
cmd_export() {
  parse_date "$@"
  [ -n "$DATE" ] || { echo "用法: meeting.sh export --date 2026-08-17" >&2; exit 1; }
  req GET "/export/weeks/$DATE.csv"
}
cmd_reset() {
  # 上线前清空全部会议数据（周/条目/修订/常用快捷选项），保留用户账号与矫正设置
  echo "将清空【全部会议数据与常用快捷选项】（周/条目/修订/快捷选项），用户账号与矫正设置保留，且不可恢复！"
  read -r -p "确定要清空吗？输入 yes 继续: " ans
  [ "$ans" = "yes" ] || { echo "已取消"; exit 1; }
  "$PY" -m app.seed --clear-data
}
cmd_passwd() {
  # 修改用户密码（运维：忘记密码时重置）
  local user="${1:?用法: passwd <用户名> [新密码]}"
  local pass="${2:-}"
  [ -n "$pass" ] || read -rsp "新密码: " pass; echo >&2
  [ -n "$pass" ] || { echo "密码不能为空" >&2; exit 1; }
  "$PY" -m app.seed --username "$user" --password "$pass" --update-password
}

usage() { sed -n '3,23p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

case "${1:-help}" in
  login)     cmd_login "${2:?用法: login <用户名> [密码]}" "${3:-}" ;;
  week)      shift; cmd_week "$@" ;;
  add)       shift; cmd_add "$@" ;;
  edit)      [ $# -ge 2 ] || usage; cmd_edit "$2" "${@:3}" ;;
  del)       cmd_del "${2:?用法: del <会议id>}" ;;
  note)      cmd_note "${2:?用法: note 文本}" ;;
  prepared)  cmd_prepared "${2:?用法: prepared 姓名}" ;;
  revisions) shift; cmd_revisions "$@" ;;
  stats)     shift; cmd_stats "$@" ;;
  export)    shift; cmd_export "$@" ;;
  reset)     cmd_reset ;;
  passwd)    cmd_passwd "${2:-}" "${3:-}" ;;
  help|-h|--help) usage ;;
  *) echo "未知命令: $1"; usage ;;
esac
