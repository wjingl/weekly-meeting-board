#!/usr/bin/env bash
# API 冒烟测试：验证核心接口链路（用法：./scripts/test_api.sh [基础URL]）
set -euo pipefail
BASE="${1:-http://127.0.0.1:8000}/api"
PY=python3
[ -x .venv/bin/python ] && PY=.venv/bin/python

jqget() { "$PY" -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
ok() { echo "  ✓ $*"; }
fail() { echo "  ✗ $*"; exit 1; }

echo "== 1. 只读接口 =="
curl -sf "$BASE/health" >/dev/null 2>&1 || curl -sf "${BASE%/api}/health" >/dev/null || fail "服务未启动"
META=$(curl -sf "$BASE/meta") || fail "meta"
W=$(echo "$META" | jqget "d['current_week_start']")
[ -n "$W" ] && ok "meta 当前周=$W"
curl -sf "$BASE/weeks/current" >/dev/null && ok "weeks/current"
curl -sf "$BASE/weeks/by-date/$W" >/dev/null && ok "weeks/by-date"
curl -sf "$BASE/stats/overview" >/dev/null && ok "stats/overview"
curl -sf "$BASE/stats/heatmap?weeks=12" >/dev/null && ok "stats/heatmap"
curl -sf "$BASE/stats/words" >/dev/null && ok "stats/words"

echo "== 2. 权限控制 =="
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/weeks/$W/entries" -H 'Content-Type: application/json' -d '{"day":1,"period":"am","time":"9:00"}')
[ "$CODE" = "401" ] && ok "未登录新增 → 401 (实际 $CODE)" || fail "未登录应 401，实际 $CODE"

echo "== 3. 登录与写入 =="
TOKEN=$(curl -sf -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}' | jqget "d['token']")
[ -n "$TOKEN" ] && ok "登录获取令牌"
CREATED=$(curl -sf -X POST "$BASE/weeks/$W/entries" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"day":3,"period":"am","seq":0,"time":"9:00","location":"测试地点","participants":"测试单位参加","organizer":"测试主办"}')
EID=$(echo "$CREATED" | jqget "d['entry']['id']")
[ -n "$EID" ] && ok "新增会议 id=$EID"
curl -sf -X PUT "$BASE/weeks/$W/entries/$EID" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"day":3,"period":"am","seq":0,"time":"9:30","location":"测试地点","participants":"测试单位参加","organizer":"测试主办"}' >/dev/null && ok "修改会议"
curl -sf "$BASE/weeks/$W/revisions" | jqget "d['revisions'][0]['message']" >/dev/null && ok "修订已记录"
curl -sf -X DELETE "$BASE/weeks/$W/entries/$EID" -H "Authorization: Bearer $TOKEN" >/dev/null && ok "删除会议"
curl -sf -X POST "$BASE/weeks/$W/revisions/1/revert" -H "Authorization: Bearer $TOKEN" >/dev/null && ok "回滚接口"
curl -sf "$BASE/export/weeks/$W.csv" | head -2 >/dev/null && ok "CSV 导出"

echo "== 4. 不定期会议（无日期/时间）=="
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/weeks/$W/flex-entries" -H 'Content-Type: application/json' -d '{"title":"x"}')
[ "$CODE" = "401" ] && ok "未登录新增不定期 → 401 (实际 $CODE)" || fail "未登录应 401，实际 $CODE"
FLEX=$(curl -sf -X POST "$BASE/weeks/$W/flex-entries" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"待定工作汇报会","location":"会议室","participants":"各部门参加","org_unit":"办公室"}')
FID=$(echo "$FLEX" | jqget "d['flex_entry']['id']")
[ -n "$FID" ] && ok "新增不定期会议 id=$FID"
echo "$FLEX" | jqget "d['flex_entry']['organizer']" | grep -q "办公室主办" && ok "不定期主办自动组合"
curl -sf "$BASE/weeks/by-date/$W" | jqget "len(d.get('flex_entries', []))" | grep -q "1" && ok "周数据含 flex_entries"
curl -sf -X PUT "$BASE/weeks/$W/flex-entries/$FID" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"待定工作汇报会（改期）","org_person":"王五"}' | jqget "d['flex_entry']['organizer']" | grep -q "办公室王五主办" && ok "不定期主办重组（单位+人）"
curl -sf "$BASE/weeks/$W/revisions?limit=1000" | jqget "[r['action'] for r in d['revisions']]" | grep -q "flex_create" && ok "不定期修订已记录"
curl -sf "$BASE/export/weeks/$W.json" | jqget "len(d.get('flex_entries', []))" | grep -q "1" && ok "JSON 导出含不定期会议"
curl -sf -o /dev/null "$BASE/export/weeks/$W.pdf" && ok "PDF 导出 200"
RID=$(curl -sf "$BASE/weeks/$W/revisions?limit=1000" | jqget "[r['id'] for r in d['revisions'] if r['action']=='flex_create'][0]")
curl -sf -X DELETE "$BASE/weeks/$W/flex-entries/$FID" -H "Authorization: Bearer $TOKEN" >/dev/null && ok "删除不定期会议"
curl -sf -X POST "$BASE/weeks/$W/revisions/$RID/revert" -H "Authorization: Bearer $TOKEN" >/dev/null && ok "回滚恢复不定期会议"
curl -sf "$BASE/weeks/$W/flex-entries" | jqget "len(d['flex_entries'])" | grep -q "1" && ok "回滚后不定期会议已恢复"

echo "== 5. 页面文案设置（管理员专属）=="
curl -sf "$BASE/ui-copy" | jqget "d['schema_version']" >/dev/null && ok "ui-copy 公开读取"
curl -s -o /dev/null -D - "$BASE/ui-copy" | grep -qi "no-store" && ok "ui-copy 响应禁止缓存"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE/ui-copy" -H 'Content-Type: application/json' \
  -d '{"values":{"home.flex_title":"x"}}')
[ "$CODE" = "401" ] && ok "未登录修改文案 → 401 (实际 $CODE)" || fail "未登录应 401，实际 $CODE"
curl -sf -X PUT "$BASE/ui-copy" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"values":{"home.flex_title":"自动化测试文案","stats.page_title":"会议统计中心"}}' | jqget "d['ok']" | grep -q True && ok "管理员批量保存文案"
curl -sf "$BASE/ui-copy" | jqget "d['values']['home.flex_title']" | grep -q "自动化测试文案" && ok "修改后回读生效"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE/ui-copy" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"values":{"not_a_key.x":"y"}}')
[ "$CODE" = "422" ] && ok "未知文案 key → 422 (实际 $CODE)" || fail "未知 key 应 422，实际 $CODE"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE/ui-copy" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"values":{"home.page_title":"<script>alert(1)</script>"}}')
[ "$CODE" = "422" ] && ok "HTML 输入被拒绝 → 422 (实际 $CODE)" || fail "HTML 应 422，实际 $CODE"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$BASE/ui-copy" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"values":{"home.page_title":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}')
[ "$CODE" = "422" ] && ok "超长文案被拒绝 → 422 (实际 $CODE)" || fail "超长应 422，实际 $CODE"
curl -sf "$BASE/ui-copy/catalog" -H "Authorization: Bearer $TOKEN" | jqget "d['schema_version']" >/dev/null && ok "管理员读取文案目录"
curl -sf -X PUT "$BASE/ui-copy" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"reset_keys":["home.flex_title","stats.page_title"]}' | jqget "d['ok']" | grep -q True && ok "恢复默认文案"
curl -sf "$BASE/ui-copy" | jqget "d['values']['home.flex_title']" | grep -q "不定期会议" && ok "恢复后回读默认值"

echo
echo "全部接口冒烟测试通过 ✅"
