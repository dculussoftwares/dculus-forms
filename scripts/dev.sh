#!/usr/bin/env bash
# Runs a package.json script, optionally inside a local wrapper.
#
# To use a wrapper (for example one that opens database access and closes it again on exit),
# set DEV_DB_WRAPPER in apps/backend/.env to the path of an executable. It is called as:
#   <wrapper> run <command...>
# Without that setting this is the same as running the pnpm script directly.
#
# To catch all email locally instead of sending it (OTP codes included), set DEV_MAILPIT=true
# in apps/backend/.env (needs `brew install mailpit`). Mailpit starts with the app, stops when
# it exits, and shows the mail at http://localhost:8025. Remove the line to use EMAIL_* again.
# A value set in the shell wins: DEV_MAILPIT=false pnpm dev
set -euo pipefail
cd "$(dirname "$0")/.."

target="${1:?Usage: scripts/dev.sh <pnpm-script>}"
read_env() {
  [ -f apps/backend/.env ] || return 0
  sed -n "s/^$1=//p" apps/backend/.env | tail -n 1 | tr -d "\"'\r"
}
wrapper="$(read_env DEV_DB_WRAPPER)"

smtp_port=1026  # not 1025: the integration tests start their own mail server there
ui_port=8025
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

start_mailpit() {
  # The backend's dotenv does not override variables that are already set.
  export EMAIL_HOST=127.0.0.1 EMAIL_PORT="$smtp_port"

  if port_in_use "$smtp_port"; then
    # Most likely another dev session's Mailpit; leave its lifetime to that session.
    echo "Port $smtp_port is already in use; using the mail server running there." >&2
    return
  fi
  if ! command -v mailpit >/dev/null 2>&1; then
    # Fail rather than fall back to the real mail server.
    echo "DEV_MAILPIT=true but mailpit is not installed. Run: brew install mailpit" >&2
    exit 1
  fi

  # $$ stays the same through the exec below, so this watches the dev process itself and
  # stops Mailpit however it ends (Ctrl+C, closed terminal, crash or kill).
  local parent=$$
  (
    trap '' INT HUP
    mailpit --quiet --smtp "127.0.0.1:$smtp_port" --listen "127.0.0.1:$ui_port" &
    mailpit_pid=$!
    trap 'kill "$mailpit_pid" 2>/dev/null; exit 0' TERM
    while kill -0 "$parent" 2>/dev/null && kill -0 "$mailpit_pid" 2>/dev/null; do
      sleep 1
    done
    kill "$mailpit_pid" 2>/dev/null || true
  ) </dev/null &
  echo "Mailpit: email is captured locally, inbox at http://localhost:$ui_port"
}

if [ "${DEV_MAILPIT:-$(read_env DEV_MAILPIT)}" = "true" ]; then
  start_mailpit
fi

if [ -z "$wrapper" ]; then
  exec pnpm run "$target"
fi
if [ ! -x "$wrapper" ]; then
  echo "DEV_DB_WRAPPER is not an executable file: $wrapper" >&2
  exit 1
fi
exec "$wrapper" run pnpm run "$target"
