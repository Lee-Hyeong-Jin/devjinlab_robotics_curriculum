#!/usr/bin/env bash
# Server-mode smoke test (P2-5, AC-OPS.2): bring up db -> migrate -> api -> web with compose and
# check that the API and the frontend answer. Run from the repository root:
#
#   bash scripts/smoke.sh            # build, up, check, then tear down
#   KEEP_UP=1 bash scripts/smoke.sh  # leave the stack running for manual poking
#
# Requires docker with the compose plugin. Exits non-zero on the first failed check.
set -euo pipefail

root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$root"

compose() { docker compose "$@"; }
base="http://127.0.0.1:8000"
keep="${KEEP_UP:-}"

# compose has no default secrets (server review SRV-06); use throwaway ones for the smoke run.
rand() { od -An -N16 -tx1 /dev/urandom | tr -d ' \n'; }
export RC_DB_PASSWORD="${RC_DB_PASSWORD:-smoke-$(rand)}"
export RC_AUTH_SECRET="${RC_AUTH_SECRET:-smoke-$(rand)}"

cleanup() {
  rc=$?
  if [ -z "$keep" ]; then
    echo "--- tearing down"
    compose logs --no-color --tail 30 api migrate web >"${SMOKE_LOG:-/tmp/rc-smoke-compose.log}" 2>&1 || true
    compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  else
    echo "--- stack left running (KEEP_UP=1); stop it with: docker compose down -v"
  fi
  if [ "$rc" -ne 0 ]; then
    echo "SMOKE FAILED (exit $rc). Recent service logs:"
    compose logs --no-color --tail 40 api migrate web 2>&1 | sed 's/^/  /' || true
  fi
  exit "$rc"
}
trap cleanup EXIT

fail() {
  echo "  FAIL $*" >&2
  exit 1
}

# `--wait` blocks until every started service is healthy (api) or has completed (migrate).
# --build: the image tag is shared, so never test whatever image happens to be cached.
echo "--- docker compose up -d --build --wait api"
compose up -d --build --wait --wait-timeout 300 api

echo "--- migrate ran to completion"
state="$(compose ps --all --format '{{.Service}} {{.State}} {{.ExitCode}}' | awk '$1=="migrate"{print $2" "$3}')"
case "$state" in
  "exited 0") echo "  OK   migrate exited 0" ;;
  *) fail "migrate did not finish cleanly (state: ${state:-missing})" ;;
esac

check() {
  local path="$1" expect="$2" grep_for="${3:-}"
  local body code
  body="$(curl -fsS -w '\n%{http_code}' --max-time 10 "$base$path" 2>/dev/null)" || fail "$path did not respond"
  code="$(printf '%s' "$body" | tail -n1)"
  body="$(printf '%s' "$body" | sed '$d')"
  [ "$code" = "$expect" ] || fail "$path returned $code, expected $expect"
  if [ -n "$grep_for" ]; then
    printf '%s' "$body" | grep -q "$grep_for" || fail "$path body lacks '$grep_for': ${body:0:200}"
  fi
  echo "  OK   $path -> $code"
}

echo "--- system endpoints"
check /healthz 200 '"status"'
check /readyz 200 '"status"'
check /version 200 '"version"'

echo "--- api endpoints (server mode: authentication required)"
check /openapi.json 200 '"openapi"'
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base/api/v1/courses")"
[ "$code" = "401" ] || fail "/api/v1/courses without credentials returned $code, expected 401 (server mode)"
echo "  OK   /api/v1/courses -> 401 without credentials"

echo "--- sign up, log in, read with the session"
jar="$(mktemp)"
email="smoke-$(rand | head -c 8)@example.org"
password="smoke-pass-$(rand)"
body="{\"email\":\"$email\",\"password\":\"$password\"}"
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Content-Type: application/json' \
  -d "$body" "$base/api/v1/auth/signup")"
[ "$code" = "201" ] || fail "signup returned $code"
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -c "$jar" -H 'Content-Type: application/json' \
  -d "$body" "$base/api/v1/auth/login")"
[ "$code" = "200" ] || fail "login returned $code"
# The session cookie is Secure; curl keeps it for http://127.0.0.1 only via the jar file, so
# send it explicitly.
sid="$(awk '$6=="sid"{print $7}' "$jar")"
rm -f "$jar"
[ -n "$sid" ] || fail "login set no sid cookie"
courses="$(curl -fsS --max-time 10 -H "Cookie: sid=$sid" "$base/api/v1/courses")" ||
  fail "/api/v1/courses with a session failed"
printf '%s' "$courses" | grep -q 'robotics-expert' || fail "/api/v1/courses body: ${courses:0:200}"
echo "  OK   signup 201, login 200, /api/v1/courses with session 200"

echo "--- metrics"
# Resolve the same input Compose uses, including project .env values.
metrics_env="$(compose config --environment | sed -n '/^RC_API_METRICS\(_TOKEN\)\?=/p')"
metrics_enabled="$(printf '%s\n' "$metrics_env" | sed -n 's/^RC_API_METRICS=//p')"
metrics_token="$(printf '%s\n' "$metrics_env" |
  sed -n 's/^RC_API_METRICS_TOKEN=//p' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
unset metrics_env
if [ "$metrics_enabled" = 0 ]; then
  expected=404
elif [ -n "$metrics_token" ]; then
  expected=401
else
  expected=200
fi
mcode="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$base/metrics")" ||
  fail "/metrics did not respond"
[ "$mcode" = "$expected" ] || fail "/metrics without a token returned $mcode, expected $expected"
echo "  OK   /metrics without a token -> $mcode"
if [ "$expected" = 401 ]; then
  metrics="$(printf 'Authorization: Bearer %s\n' "$metrics_token" |
    curl -fsS --max-time 10 --header @- "$base/metrics")" ||
    fail "/metrics refused the configured token"
elif [ "$expected" = 200 ]; then
  metrics="$(curl -fsS --max-time 10 "$base/metrics")" || fail "/metrics did not return data"
fi
if [ "$expected" != 404 ]; then
  [[ "$metrics" == *http_requests_total* ]] || fail "/metrics lacks http_requests_total"
  echo "  OK   /metrics returned http_requests_total"
fi
unset metrics_token

echo "--- request id correlation"
rid="smoke-$$"
got="$(curl -fsS -o /dev/null -D - --max-time 10 -H "X-Request-ID: $rid" "$base/healthz" |
  tr -d '\r' | awk 'tolower($1)=="x-request-id:"{print $2}')"
[ "$got" = "$rid" ] || fail "X-Request-ID not echoed (got '${got:-none}')"
echo "  OK   X-Request-ID echoed"

echo "--- docker compose up -d --build --wait web"
compose up -d --build --wait --wait-timeout 300 web

echo "--- web screens are served"
web_base="http://127.0.0.1:3000"
for path in / /roadmap /resources /login; do
  body="$(curl -fsS --max-time 15 "$web_base$path")" || fail "web $path did not respond"
  # #main is the skip-link target in the app shell: proof a page rendered, not just a 200.
  printf '%s' "$body" | grep -q 'id="main"' || fail "web $path rendered no app shell: ${body:0:200}"
  echo "  OK   web $path"
done

echo "--- logs are single-line JSON"
compose logs --no-color --tail 50 api | sed 's/^api[^|]*| *//' | grep -c '^{.*}$' >/dev/null ||
  fail "no JSON log lines found in api output"
echo "  OK   JSON logs"

echo "SMOKE PASSED"
