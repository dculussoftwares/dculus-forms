#!/bin/sh
# Writes deploy/selfhost/.env for the stack test: .env.example with throwaway
# secrets, Mailpit as SMTP, and the test override added to COMPOSE_FILE.
# Usage (from deploy/selfhost): test/make-env.sh <backend image tag>
set -eu
tag="${1:?usage: test/make-env.sh <backend image tag>}"
secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

sed \
  -e "s|^DCULUS_VERSION=.*|DCULUS_VERSION=${tag}|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(secret)|" \
  -e "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$(secret)|" \
  -e "s|^S3_SECRET_KEY=.*|S3_SECRET_KEY=$(secret)|" \
  -e "s|^COMPOSE_FILE=.*|COMPOSE_FILE=docker-compose.yml:docker-compose.localhost.yml:test/docker-compose.test.yml|" \
  -e "s|^EMAIL_HOST=.*|EMAIL_HOST=mailpit|" \
  -e "s|^EMAIL_PORT=.*|EMAIL_PORT=1025|" \
  -e "s|^EMAIL_USER=.*|EMAIL_USER=test|" \
  -e "s|^EMAIL_PASSWORD=.*|EMAIL_PASSWORD=test|" \
  -e "s|^EMAIL_FROM=.*|EMAIL_FROM=forms@example.com|" \
  .env.example > .env

# Starts the mailpit service (a profile in docker-compose.yml).
echo 'COMPOSE_PROFILES=trial-mail' >> .env

# Every line above must have matched.
for key in DCULUS_VERSION POSTGRES_PASSWORD BETTER_AUTH_SECRET S3_SECRET_KEY COMPOSE_FILE EMAIL_HOST; do
  grep -q "^${key}=." .env || { echo "make-env: ${key} not set (did .env.example change?)" >&2; exit 1; }
done
echo "wrote .env (backend image tag ${tag})"
