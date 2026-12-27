#!/bin/sh
# Sets up, starts and upgrades a self-hosted Dculus Forms. Guide: docs/self-hosting.md
set -eu
cd "$(dirname "$0")"

REPO=dculussoftwares/dculus-forms
# The bundled trial mailbox needs a release newer than this one.
LAST_WITHOUT_TRIAL_MAIL=v1.13.1

usage() {
  cat <<'EOF'
Usage:
  ./setup.sh                         ask a few questions, write .env and start
  ./setup.sh --trial                 try it on this machine: no domain, no email account
  ./setup.sh --domain example.com    production on forms., f., api.forms. and files.example.com
  ./setup.sh --domain example.com    also moves a trial to your domain, keeping its data
  ./setup.sh upgrade [vX.Y.Z]        back up the database, then move to a release (default: latest)

Options:
  --version vX.Y.Z   release to install (default: latest)
  --no-start         only write .env

Without a terminal, SMTP settings are read from EMAIL_HOST, EMAIL_PORT, EMAIL_USER,
EMAIL_PASSWORD and EMAIL_FROM in the environment.
EOF
}

die() { echo "Error: $*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }

need_docker() {
  command -v docker >/dev/null 2>&1 || die "Docker is not installed. See https://docs.docker.com/engine/install/"
  docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing. See https://docs.docker.com/compose/install/"
  docker info >/dev/null 2>&1 || die "cannot reach Docker. Is it running, and may this user use it?"
}

latest_version() {
  # The releases/latest page redirects to the newest tag; no API rate limit applies.
  url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") ||
    die "could not look up the latest release; pass one with --version"
  printf '%s' "${url##*/}"
}

check_version() {
  printf '%s' "$1" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$' || die "'$1' is not a release tag like v1.13.1"
}

# newer_than A B: true when A is a later version than B.
newer_than() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "${1#v}" "${2#v}" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "${1#v}" ]
}

secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

# set_value KEY VALUE: replaces KEY's line in .env. Single quotes keep $ and # literal.
set_value() {
  case "$2" in *"'"* | *\\) die "$1 must not contain a single quote or end with a backslash" ;; esac
  SET_KEY=$1 SET_VALUE=$2 awk '
    BEGIN { key = ENVIRON["SET_KEY"]; value = ENVIRON["SET_VALUE"] }
    index($0, key "=") == 1 && !done {
      print key "=" (value ~ /^[A-Za-z0-9_.:\/@,-]*$/ ? value : "\047" value "\047"); done = 1; next
    }
    { print }
    END { if (!done) exit 3 }
  ' .env.new >.env.tmp || die "$1 is missing from .env.example"
  mv .env.tmp .env.new
}

ask() { # ask VARIABLE "Question" [default]
  if [ -n "${3:-}" ]; then printf '%s [%s]: ' "$2" "$3"; else printf '%s: ' "$2"; fi
  read -r answer || die "no answer"
  eval "$1=\${answer:-\${3:-}}"
}

ask_secret() {
  printf '%s: ' "$2"
  trap 'stty echo' EXIT INT TERM
  stty -echo
  read -r answer || die "no answer"
  stty echo
  trap - EXIT INT TERM
  echo
  eval "$1=\$answer"
}

wait_until_ready() {
  printf 'Waiting for the backend'
  tries=0
  until docker compose exec -T backend node -e \
    "fetch('http://localhost:4000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" >/dev/null 2>&1; do
    tries=$((tries + 1))
    if [ "$tries" -ge 90 ]; then
      echo
      docker compose logs --no-color --tail 30 backend >&2
      die "the backend did not become ready; its last log lines are above"
    fi
    printf '.'
    sleep 2
  done
  echo ' ready'
}

fetch_images() {
  docker compose pull --ignore-buildable && docker compose build web
}

start_stack() {
  docker compose up -d
  wait_until_ready
}

upgrade() {
  [ -f .env ] || die "no .env here; run ./setup.sh first"
  target=${1:-$(latest_version)}
  check_version "$target"
  current=$(sed -n 's/^DCULUS_VERSION=//p' .env)
  if is_trial; then check_trial_version "$target"; fi
  say "Upgrading ${current} -> ${target}"

  # Fetch the new release first: if it does not exist, .env still names the running one.
  (export DCULUS_VERSION="$target" && fetch_images) || die "could not fetch ${target}; nothing was changed"

  mkdir -p backups
  backup="backups/dculus-${current}-$(date +%Y%m%d-%H%M%S).sql"
  (umask 077 && docker compose exec -T postgres pg_dump -U dculus dculus_forms >"$backup") ||
    die "the database backup failed; nothing was changed"
  gzip "$backup"
  say "Database backup: $backup.gz"

  (umask 077 && sed "s/^DCULUS_VERSION=.*/DCULUS_VERSION=${target}/" .env >.env.tmp) && mv .env.tmp .env
  start_stack
  say "Now running ${target}."
}

is_trial() { grep -q '^COMPOSE_PROFILES=trial-mail$' .env 2>/dev/null; }

check_trial_version() {
  newer_than "$1" "$LAST_WITHOUT_TRIAL_MAIL" ||
    die "a trial needs a release newer than $LAST_WITHOUT_TRIAL_MAIL (got $1). Set up .env by hand with an SMTP account instead; see docs/self-hosting.md"
}

mode='' domain='' version='' start=yes
if [ "${1:-}" = upgrade ]; then
  shift
  need_docker
  upgrade "${1:-}"
  exit 0
fi
while [ $# -gt 0 ]; do
  case "$1" in
    --trial) mode=trial ;;
    --domain) mode=domain; domain=${2:-}; [ -n "$domain" ] || die "--domain needs a value"; shift ;;
    --version) version=${2:-}; [ -n "$version" ] || die "--version needs a value"; shift ;;
    --no-start) start=no ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option $1" ;;
  esac
  shift
done

from_trial=no
if [ "$mode" = domain ] && is_trial; then from_trial=yes; fi
[ "$from_trial" = yes ] || [ ! -e .env ] || die ".env already exists. Edit it and run 'docker compose up -d', or run './setup.sh upgrade'."
[ "$start" = no ] || need_docker
# The database keeps the password it was created with, so new secrets would lock the backend out.
volume="${COMPOSE_PROJECT_NAME:-dculus-forms}_postgres_data"
if [ ! -e .env ] && docker volume inspect "$volume" >/dev/null 2>&1; then
  die "found the database of an earlier install (Docker volume $volume) but no .env. Put back that install's .env. Only if you do not need its data, delete it first with 'docker volume rm $volume'."
fi

interactive=no
if [ -t 0 ]; then interactive=yes; fi
if [ -z "$mode" ]; then
  [ "$interactive" = yes ] || die "pass --trial or --domain example.com"
  say "1) Try it on this machine (no domain or email account needed)"
  say "2) Install it on a server with your own domain"
  ask choice "Choose" 1
  case "$choice" in 1) mode=trial ;; 2) mode=domain ;; *) die "choose 1 or 2" ;; esac
fi

if [ -z "$version" ] && [ "$from_trial" = yes ]; then version=$(sed -n 's/^DCULUS_VERSION=//p' .env); fi
[ -n "$version" ] || version=$(latest_version)
check_version "$version"
if [ "$mode" = trial ]; then check_trial_version "$version"; fi

if [ "$mode" = domain ]; then
  [ -n "$domain" ] || ask domain "Your domain, for example example.com"
  printf '%s' "$domain" | grep -Eq '^([A-Za-z0-9-]+\.)+[A-Za-z]{2,}$' || die "'$domain' is not a domain name"
  if [ "$interactive" = yes ] && [ -z "${EMAIL_HOST:-}" ]; then
    say "Email (SMTP) is needed for sign-in codes and invitations."
    ask EMAIL_HOST "SMTP server"
    ask EMAIL_PORT "SMTP port" 587
    ask EMAIL_USER "SMTP user (empty if none)"
    ask_secret EMAIL_PASSWORD "SMTP password"
    ask EMAIL_FROM "Send email from" "forms@$domain"
  fi
  [ -n "${EMAIL_HOST:-}" ] || die "set EMAIL_HOST (and EMAIL_PORT, EMAIL_USER, EMAIL_PASSWORD, EMAIL_FROM)"
fi

umask 077
trap 'rm -f .env.new .env.tmp' EXIT
if [ "$from_trial" = yes ]; then
  # Keep the secrets and everything the operator set; drop only what makes it a trial.
  grep -vE '^(COMPOSE_FILE|COMPOSE_PROFILES)=|^# Trial mailbox' .env >.env.new
  set_value EMAIL_ALLOW_INSECURE "${EMAIL_ALLOW_INSECURE:-}"
else
  cp .env.example .env.new
fi
set_value DCULUS_VERSION "$version"
if [ "$from_trial" = no ]; then
  for key in POSTGRES_PASSWORD BETTER_AUTH_SECRET S3_SECRET_KEY CREDENTIAL_ENCRYPTION_KEY; do
    set_value "$key" "$(secret)"
  done
fi
if [ "$mode" = trial ]; then
  set_value EMAIL_HOST mailpit
  set_value EMAIL_PORT 1025
  set_value EMAIL_FROM forms@example.com
  set_value EMAIL_ALLOW_INSECURE true
  printf '\n# Trial mailbox: every email is caught and shown at http://localhost:8025\nCOMPOSE_PROFILES=trial-mail\n' >>.env.new
  app_url=http://localhost:3000
else
  if [ "$from_trial" = no ]; then grep -v '^COMPOSE_FILE=' .env.new >.env.tmp && mv .env.tmp .env.new; fi
  set_site() { set_value "$1_ADDRESS" "$2"; set_value "$1_URL" "https://$2"; }
  set_site APP "forms.$domain"
  set_site VIEWER "f.$domain"
  set_site API "api.forms.$domain"
  set_site STORAGE "files.$domain"
  set_value EMAIL_HOST "$EMAIL_HOST"
  set_value EMAIL_PORT "${EMAIL_PORT:-587}"
  set_value EMAIL_USER "${EMAIL_USER:-}"
  set_value EMAIL_PASSWORD "${EMAIL_PASSWORD:-}"
  set_value EMAIL_FROM "${EMAIL_FROM:-forms@$domain}"
  app_url=https://forms.$domain
fi
if [ "$from_trial" = yes ]; then cp .env .env.bak-trial; fi
mv .env.new .env
say "Wrote .env ($version). It holds the instance's secrets: keep a copy somewhere safe."
if [ "$mode" = domain ]; then
  say "Point these names at this server (ports 80 and 443 open): forms.$domain f.$domain api.forms.$domain files.$domain"
fi
if [ "$start" = no ]; then
  say "Start it with: docker compose up -d"
  exit 0
fi

fetch_images || die "could not fetch the images. .env is written: once fixed, run 'docker compose up -d'"
if [ "$from_trial" = yes ]; then docker compose --profile trial-mail rm -sf mailpit; fi
start_stack
say ""
say "Dculus Forms is running: $app_url/signup"
say "The first account you create owns the instance, so sign up now."
if [ "$mode" = trial ]; then
  say "Emails, sign-in codes included, are at http://localhost:8025 (use Chrome or Firefox for the trial)."
fi
