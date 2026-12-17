#!/usr/bin/env bash
set -euo pipefail
url='https://rmrjeigtempmjrxlimxi.supabase.co/functions/v1/forma-erp?view=projects'
origin='Origin: https://akvisomr-eng.github.io'
body=$(mktemp)
trap 'rm -f "$body"' EXIT
probe(){
  local expected=$1;shift
  local status
  status=$(curl --max-time 15 -sS -o "$body" -w '%{http_code}' -H "$origin" "$@" "$url") || return 1
  if [[ "$status" != "$expected" ]]; then echo "Expected HTTP $expected, received $status" >&2;return 1;fi
}
probe 204 -X OPTIONS
probe 401
grep -q 'Silakan masuk' "$body"
probe 401 -H 'Authorization: Bearer invalid-session'
grep -q 'Sesi berakhir' "$body"
