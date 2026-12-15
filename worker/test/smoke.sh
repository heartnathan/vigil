#!/usr/bin/env bash
# End-to-end smoke test against `wrangler dev` (local D1). Usage: BASE=http://localhost:8787 PASS=test-pass ./test/smoke.sh
set -euo pipefail
BASE=${BASE:-http://localhost:8787}; PASS=${PASS:-test-pass}; J=/tmp/vigil-cj
A() { curl -sf -b $J -c $J -H 'x-vigil: 1' -H 'content-type: application/json' "$@"; }
ok() { echo "✓ $*"; }
curl -sf -c $J -H 'content-type: application/json' -d "{\"password\":\"$PASS\"}" $BASE/api/admin/login >/dev/null && ok login
[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"password":"nope"}' $BASE/api/admin/login)" = 401 ] && ok "wrong password rejected"
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/admin/monitors)" = 401 ] && ok "admin API needs session"
A -d '{"name":"Example","type":"http","target":"https://example.com","interval_s":60,"retries":1,"config":{"keyword":"Example Domain","ssl_check":true,"domain_check":true}}' $BASE/api/admin/monitors >/dev/null && ok "http monitor"
A -d '{"name":"Cloudflare DNS TCP","type":"tcp","target":"1.1.1.1:443","interval_s":60}' $BASE/api/admin/monitors >/dev/null && ok "tcp monitor"
A -d '{"name":"DNS example.com","type":"dns","target":"example.com","interval_s":60,"config":{"record":"A"}}' $BASE/api/admin/monitors >/dev/null && ok "dns monitor"
A -d '{"name":"Broken","type":"http","target":"https://example.invalid","interval_s":60,"retries":1}' $BASE/api/admin/monitors >/dev/null && ok "failing monitor"
A -d '{"name":"Backup cron","type":"push","interval_s":300}' $BASE/api/admin/monitors >/dev/null && ok "push monitor"
A -d '{"name":"UDP game","type":"udp","target":"10.0.0.5:27015","runner":"prober","interval_s":60}' $BASE/api/admin/monitors >/dev/null && ok "prober monitor"
A -d '{"name":"Local hook","type":"webhook","config":{"url":"'$BASE'/healthz","secret":"s3cr3t"},"lang":"zh-TW"}' $BASE/api/admin/channels >/dev/null && ok channel
A -d '{"name":"all","events":"*","channels":"1"}' $BASE/api/admin/rules >/dev/null && ok rule
A -X POST $BASE/api/admin/channels/1/test >/dev/null && ok "channel test"
CH=$(A $BASE/api/admin/channels); echo "$CH" | grep -q '••••••' && ok "channel secret masked"
AG=$(A -d '{"name":"web-1","report_s":60}' $BASE/api/admin/agents); AT=$(echo "$AG" | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])'); ok "agent token"
PR=$(A -d '{"name":"probe-1"}' $BASE/api/admin/probers); PT=$(echo "$PR" | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])'); ok "prober token"
NOW=$(date +%s)
curl -sf -H "authorization: Bearer $AT" -H 'content-type: application/json' -d '{"info":{"os":"linux","arch":"x86_64","cores":4,"hostname":"secret-host"},"samples":[{"t":'$NOW',"cpu":95,"mem":40,"disk":50,"load1":0.5,"rx":1000,"tx":2000},{"t":'$NOW',"cpu":96,"mem":41,"disk":50},{"t":'$NOW',"cpu":97,"mem":42,"disk":50}]}' $BASE/api/agent/report | grep -q '"ok":true' && ok "agent report (cpu threshold)"
curl -sf -H "authorization: Bearer $PT" $BASE/api/prober/assignments | grep -q '"UDP game"' && ok "prober assignments"
curl -sf -H "authorization: Bearer $PT" -H 'content-type: application/json' -d '{"results":[{"id":6,"status":1,"latency":12}]}' $BASE/api/prober/report | grep -q ok && ok "prober report"
TOK=$(A $BASE/api/admin/monitors | python3 -c 'import sys,json;print([m for m in json.load(sys.stdin) if m["type"]=="push"][0]["target"])')
curl -sf "$BASE/api/push/$TOK?ping=5" | grep -q ok && ok "push heartbeat"
curl -sf "$BASE/__scheduled?cron=*+*+*+*+*" >/dev/null && ok "cron tick"; sleep 8
A $BASE/api/admin/monitors | python3 -c '
import sys,json
for m in json.load(sys.stdin):
    s=m["state"] or {}
    print("   ", m["id"], m["name"].ljust(20), "status", s.get("status"), s.get("latency"), (s.get("message") or "")[:60], s.get("extra"))'
curl -sf $BASE/api/public/monitors.json | python3 -c 'import sys,json;d=json.load(sys.stdin);print("   overall:",d["overall"],len(d["items"]),"items")'
curl -sf $BASE/api/public/servers.json | grep -q secret-host && echo "✗ hostname leaked" || ok "server info hides hostname"
for p in / /servers /ai /admin; do code=$(curl -s -o /tmp/pg.html -w '%{http_code}' -H 'accept-language: zh-CN,zh;q=0.9' $BASE$p); echo "   $p $code $(grep -o '<html lang="[^"]*"' /tmp/pg.html | head -1)"; done
curl -s -H 'accept-language: zh-TW' $BASE/ | grep -q '所有系統運作正常\|部分服務中斷\|重大服務中斷' && ok "zh-TW page"
curl -s "$BASE/?lang=fa" | grep -q 'dir="rtl"' && ok "fa is RTL"
curl -s "$BASE/?lang=zh-CN" | grep -q 'lang="en"' && ok "zh-CN falls back to English"
curl -sf $BASE/api/badge/1 | grep -q '<svg' && ok badge
A $BASE/api/admin/overview | python3 -c 'import sys,json;print("   budget:",json.load(sys.stdin)["budget"])'
echo done
