#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ -n ${PG_BIN:-} ]]; then
  export PATH="$PG_BIN:$PATH"
fi
for tool in initdb pg_ctl createdb curl; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Set PG_BIN to the PostgreSQL bin directory." >&2; exit 1; }
done

work=$(mktemp -d /tmp/powerlight-functional.XXXXXX)
api_pid=''
stub_pid=''
cleanup() {
  if [[ -n $stub_pid ]]; then kill "$stub_pid" 2>/dev/null || true; wait "$stub_pid" 2>/dev/null || true; fi
  if [[ -n $api_pid ]]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
  fi
  if [[ -f $work/data/postmaster.pid ]]; then
    pg_ctl -D "$work/data" -m fast -w stop >/dev/null
  fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

free_port() {
  node -e 'const server = require("node:net").createServer(); server.listen(0,"127.0.0.1",()=>{ console.log(server.address().port); server.close(); });'
}
random_hex() {
  node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex"));'
}

npm run build
umask 077
db_port=$(free_port)
db_password=$(random_hex)
printf '%s\n' "$db_password" > "$work/pg-password"
initdb -D "$work/data" --username=powerlight_test --auth=scram-sha-256 --pwfile="$work/pg-password" --no-locale -E UTF8 > "$work/init.log"
pg_ctl -D "$work/data" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $db_port -k $work" -w start
export DATABASE_URL="postgresql://powerlight_test:$db_password@127.0.0.1:$db_port/powerlight_verify"
PGPASSWORD=$db_password createdb -h 127.0.0.1 -p "$db_port" -U powerlight_test powerlight_verify

export PORT HOST=127.0.0.1 FILE_ROOT="$work/evidence" WEB_DIST=web/dist NODE_ENV=test
PORT=$(free_port)
export JWT_SECRET WEB_ORIGIN="http://127.0.0.1:$PORT"
JWT_SECRET=$(random_hex)
export POWERLIGHT_ADMIN_EMAIL=verify@powerlight.example POWERLIGHT_ADMIN_PASSWORD
POWERLIGHT_ADMIN_PASSWORD=$(random_hex)
npm run db:migrate
node --import tsx tools/admin.ts
node --import tsx tools/import-legacy.ts test/fixtures/phpmyadmin-sample.sql --source fixture --apply
export INVOICE_STUB_PORT INVOICE_EXTRACTION_URL INVOICE_EXTRACTION_TOKEN=test-token
INVOICE_STUB_PORT=$(free_port)
INVOICE_EXTRACTION_URL="http://127.0.0.1:$INVOICE_STUB_PORT/extract"
node test/extraction-stub.mjs > "$work/stub.log" 2>&1 &
stub_pid=$!
node api/dist/main.js > "$work/api.log" 2>&1 &
api_pid=$!
for ((attempt=0;attempt<40;attempt++)); do
  if curl -fsS "$WEB_ORIGIN/api/v1/health" >/dev/null 2>&1; then
    unset POWERLIGHT_SMOKE_FILES
    npm run test:smoke
    exit 0
  fi
  if ! kill -0 "$api_pid" 2>/dev/null; then break; fi
  sleep 0.25
done
cat "$work/api.log" >&2
exit 1
