# Self-hosting Dculus Forms

Run Dculus Forms on your own server for one organization. The self-hosted
edition is the same code as dculus.com, started with `DCULUS_EDITION=selfhosted`:

- **One organization per instance.** The first account to sign up creates it
  and becomes its owner. Everyone else joins by invitation (or automatically,
  by email domain — see below).
- **No billing and no plan limits.** No Chargebee, no pricing pages, no caps on
  views, submissions, emails or AI credits.
- **Your storage.** Files go to the bundled [RustFS](https://github.com/rustfs/rustfs)
  (S3-compatible), or any S3-compatible service.

## Requirements

- A Linux server with Docker and Docker Compose (2 CPU, 4 GB RAM is plenty to start).
- An SMTP account for email. **Email is required**: sign-up and sign-in send a
  one-time code, and invitations and password resets are emailed.
- For production: four DNS names pointing at the server, on one parent domain,
  for example `forms.example.com`, `f.example.com`, `api.forms.example.com` and
  `files.example.com`. Ports 80 and 443 must be reachable so Caddy can get
  HTTPS certificates.

## Install

```bash
git clone https://github.com/dculussoftwares/dculus-forms.git
cd dculus-forms/deploy/selfhost
cp .env.example .env
```

Edit `.env`:

1. Set `DCULUS_VERSION` to a release tag (self-hosting needs v1.6.0 or later).
2. Generate the secrets: `openssl rand -hex 32` for each of `POSTGRES_PASSWORD`,
   `BETTER_AUTH_SECRET` and `S3_SECRET_KEY`.
3. Fill in the SMTP settings.
4. Keep the `localhost` addresses for a first try, or set your domains (the
   file shows how).

Then start it:

```bash
docker compose up -d
docker compose logs -f backend   # wait for "Edition: selfhosted (billing disabled)"
```

Open the app address (`http://localhost:3000` by default), sign up, and name
your organization. That first account owns it. (For the plain-HTTP localhost
trial use Chrome or Firefox; sign-in cookies are marked secure, which Safari
does not accept over HTTP. Real domains use HTTPS and work everywhere.)

## Adding people

- **Invite** them from **Settings → Members**. They get an email with a link;
  opening it adds them with the role you chose.
- **Auto-join by domain**: set `SELF_HOSTED_AUTO_JOIN_DOMAINS=example.com`
  (comma separated for several). Anyone who signs in with a verified address on
  those domains joins as a member. Addresses on other domains still need an
  invitation.

Someone who signs up without an invitation sees "Waiting for an invitation"
until an administrator invites them. Accounts created only to answer forms that
require sign-in never join the organization.

## What runs

| Service | Purpose |
|---|---|
| `postgres` | Database (volume `postgres_data`) |
| `storage` + `storage-init` | File storage (RustFS): a public bucket for logos and backgrounds, a private one for response files and exports |
| `backend` | API, authentication, real-time collaboration. Applies database migrations on start |
| `web` | Caddy: serves the form builder and the public form viewer, proxies the API and files, handles HTTPS |

The localhost trial publishes extra ports (3000, 3001, 4000, 9000) through
`docker-compose.localhost.yml`, which `.env.example` enables with `COMPOSE_FILE`.
Delete that line from `.env` when you switch to real domains.

## Running more than one backend

The default stack is one machine running one backend process and **no Redis**. That is the supported setup for almost every installation, and the compose file sets `DCULUS_SINGLE_NODE=true` for you.

You need Redis only if you run **more than one backend replica** (for example several containers behind a load balancer or `docker compose up --scale backend=2`). Live Field Insights updates, real-time form collaboration and rate limits keep part of their state inside each backend process; Redis lets replicas share it. It holds only temporary data (messages, locks, counters), so it needs no volume and no backups.

To enable it, add these lines to `.env` and run `docker compose up -d`:

```
COMPOSE_PROFILES=redis
REDIS_PASSWORD=<a long random string>
REDIS_URL=redis://:<the same password>@redis:6379   # use a URL-safe password: `openssl rand -hex 32`
DCULUS_SINGLE_NODE=false
```

`REDIS_URL` set means cluster mode; unset means single-node. Use an external Redis instead by setting only `REDIS_URL` (no profile). Redis is capped at 256 MB with least-recently-used eviction of expiring keys only and is never exposed outside the compose network.

If Redis is unreachable, the backend keeps serving requests; features that need cross-replica sharing (live updates reaching other replicas, shared rate limits and locks) are degraded until it reconnects, and the backend logs the connection errors. Do not run several replicas without Redis: each would only see its own state. A backend started without `REDIS_URL` and without `DCULUS_SINGLE_NODE=true` logs a warning to remind you.

## Upgrading

Change `DCULUS_VERSION` in `.env`, then:

```bash
docker compose pull backend
docker compose build web
docker compose up -d
```

Migrations run automatically when the backend starts. Back up first.

## Backups

Back up the two data volumes regularly:

```bash
docker compose exec postgres pg_dump -U dculus dculus_forms | gzip > dculus-$(date +%F).sql.gz
docker run --rm -v dculus-forms_storage_data:/data -v "$PWD":/backup alpine \
  tar czf /backup/dculus-files-$(date +%F).tar.gz -C /data .
```

## Using another S3 service

Point the backend at it instead of the bundled storage: set `PUBLIC_S3_ENDPOINT`,
`PUBLIC_S3_ACCESS_KEY`, `PUBLIC_S3_SECRET_KEY`, the two bucket names and
`PUBLIC_S3_CDN_URL` (where the public bucket is readable). Keep
`S3_FORCE_PATH_STYLE=true` unless the service supports virtual-hosted buckets,
and remove `S3_PRESIGNED_URL_ORIGIN` when browsers reach the endpoint directly.

## Not included in the self-hosted edition

- Billing, plans and the pricing page.
- The admin app (`admin-app`): it manages many organizations, which a
  single-organization instance does not need.
- The public template gallery and its generated share images.
- Rich link previews for shared form links (a Cloudflare-only worker on dculus.com).
- Product analytics (OpenPanel), error reporting (Sentry) and bot protection
  (Turnstile) are off unless you configure them.

## Configuration reference

Edition-specific variables (all other backend variables are described in
`apps/backend/.env.example`):

| Variable | Where | Meaning |
|---|---|---|
| `DCULUS_EDITION` | backend | `selfhosted` turns on single-organization mode and turns off billing. Unset means `cloud`. |
| `VITE_DCULUS_EDITION` | web `/config.js` | Same value for the web apps: hides billing screens. Written by the `web` container. |
| `SELF_HOSTED_AUTO_JOIN_DOMAINS` | backend | Comma-separated email domains whose verified users join automatically. |
| `REDIS_URL` | backend | Unset: single-node mode (default). Set: cluster mode, replicas coordinate through Redis. |
| `DCULUS_SINGLE_NODE` | backend | `true` declares one machine and one backend process (the compose default). Set `false` with Redis. |
| `REDIS_PASSWORD` | `redis` profile | Password for the optional bundled Redis. |
| `S3_FORCE_PATH_STYLE` | backend | `true` for RustFS, MinIO and most self-hosted S3 servers. |
| `S3_PRESIGNED_URL_ORIGIN` | backend | Origin browsers use for signed download links when it differs from `PUBLIC_S3_ENDPOINT`. |
