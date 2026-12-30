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
- For production, an SMTP account. **Email is required**: sign-up and sign-in send a
  one-time code, and invitations and password resets are emailed. The local trial
  needs none: it comes with its own mailbox.
- For production: four DNS names pointing at the server, on one parent domain,
  for example `forms.example.com`, `f.example.com`, `api.forms.example.com` and
  `files.example.com`. Ports 80 and 443 must be reachable so Caddy can get
  HTTPS certificates.

## Install

```bash
git clone https://github.com/dculussoftwares/dculus-forms.git
cd dculus-forms/deploy/selfhost
./setup.sh
```

`setup.sh` asks a few questions, generates the secrets, writes `.env`, starts the
stack and waits until it is ready. You can skip the questions:

| Command | Result |
|---|---|
| `./setup.sh --trial` | Try it on this machine: `http://localhost:3000`, no domain or email account. Emails, sign-in codes included, are caught at `http://localhost:8025`. Needs a release newer than v1.13.1. |
| `./setup.sh --domain example.com` | Production with HTTPS on `forms.`, `f.`, `api.forms.` and `files.example.com`. SMTP settings are asked for, or read from `EMAIL_*` in the environment. |

Then open the address it prints, sign up and name your organization. **That first
account owns the instance**, so sign up right after installing. (For the plain-HTTP
localhost trial use Chrome or Firefox; sign-in cookies are marked secure, which Safari
does not accept over HTTP. Real domains use HTTPS and work everywhere.)

Keep a copy of `.env`: it holds the instance's secrets, and the database cannot be opened
without them.

To keep what you made in a trial, run `./setup.sh --domain example.com` in the same folder:
it moves the trial to your domain with the same data and secrets.

### By hand

Copy `.env.example` to `.env`, set `DCULUS_VERSION` to a release tag, generate
`POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `S3_SECRET_KEY` and
`CREDENTIAL_ENCRYPTION_KEY` with `openssl rand -hex 32` each, fill in the SMTP settings
and addresses, and run `docker compose up -d`.

An instance installed before `CREDENTIAL_ENCRYPTION_KEY` existed can add it at any time:
stored credentials are encrypted the next time they are saved.

## Optional features

These are off, and hidden in the apps, until you set their keys in `.env` and run
`docker compose up -d`. How to get each key, and the permissions it needs:
[dculus.com/docs/self-hosting-keys](https://dculus.com/docs/self-hosting-keys/).

| Feature | Variables | Notes |
|---|---|---|
| AI form builder, AI chat | `AI_PRIMARY_API_KEY`, `AI_PRIMARY_BASE_URL`, `AI_PRIMARY_MODEL` | Any OpenAI-compatible API: OpenAI, Azure OpenAI (`https://<resource>.openai.azure.com/openai/v1`), or a local server. The model must support tool calls and structured output. Prompts go to the provider you choose. Set `AI_REASONING_EFFORT=omit` if it rejects `reasoning_effort`. `AI_FAST_MODEL` optionally sends small tasks to a cheaper model on the same API; add `AI_FAST_BASE_URL` and `AI_FAST_API_KEY` if it is on another one. |
| Google sign-in and Google Sheets | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Redirect URIs: `<API_URL>/api/auth/callback/google` and `<API_URL>/api/integrations/google/callback`. `GOOGLE_PICKER_API_KEY` and `GOOGLE_APP_ID` add the file picker. |
| Microsoft Excel | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Web redirect URI: `<API_URL>/api/integrations/microsoft/callback`. The OneDrive folder picker also needs `<APP_URL>/redirect` as a single-page application redirect URI. |
| Stock photos | `PEXELS_API_KEY`, `PIXABAY_API_KEY` | Free keys. Uploading your own images always works. |
| Bot protection | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile |
| Visitor locations in analytics | none | Put `GeoLite2-City.mmdb` (free from MaxMind) in `deploy/selfhost/geoip/` and restart the backend |
| Webhooks to your private network | `OUTBOUND_ALLOW_PRIVATE_NETWORK=true` | Blocked by default |

For an SMTP relay on your private network without TLS or a login, set
`EMAIL_ALLOW_INSECURE=true` and leave `EMAIL_USER` empty.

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

```bash
git pull
./setup.sh upgrade          # or: ./setup.sh upgrade vX.Y.Z
```

This fetches the release, saves a database backup in `backups/`, sets `DCULUS_VERSION` and
restarts the stack. Migrations run when the backend starts. By hand: back up first (see
[Backups](#backups)), change `DCULUS_VERSION` in `.env`, then
`docker compose pull backend && docker compose build web && docker compose up -d`.
New settings appear in `.env.example`; everything optional may be missing from your `.env`.

## Backups

Back up the two data volumes regularly:

```bash
docker compose exec postgres pg_dump -U dculus dculus_forms | gzip > dculus-$(date +%F).sql.gz
docker run --rm -v dculus-forms_storage_data:/data -v "$PWD":/backup alpine \
  tar czf /backup/dculus-files-$(date +%F).tar.gz -C /data .
```

## Using another S3 service

Add these to `.env`: `PUBLIC_S3_ENDPOINT`, `PUBLIC_S3_ACCESS_KEY`, `PUBLIC_S3_SECRET_KEY`,
`PUBLIC_S3_BUCKET_NAME`, `PRIVATE_S3_BUCKET_NAME`, `PUBLIC_S3_CDN_URL` (where the public
bucket is readable), and `S3_PRESIGNED_URL_ORIGIN=` (empty) when browsers reach the
endpoint directly. AWS S3 also needs `S3_REGION` (the bucket's region); Cloudflare R2 and
most others do not. New AWS buckets refuse ACLs: set `S3_DISABLE_ACL=true` and make the public
bucket readable with a bucket policy. Set `S3_FORCE_PATH_STYLE=false` if the service needs virtual-hosted
bucket addresses. Allow your app and viewer addresses in the buckets' CORS rules. The
bundled storage container keeps running but is not used.

## Not included in the self-hosted edition

- Billing, plans and the pricing page.
- The admin app (`admin-app`): it manages many organizations, which a
  single-organization instance does not need.
- The public template gallery. Its templates are built in for creating forms, without the photos.
- Rich link previews for shared form links (a Cloudflare-only worker on dculus.com).
- Product analytics (OpenPanel). Nothing is reported to dculus.com.

The apps load web fonts from Google Fonts, and new passwords are checked against Have I Been
Pwned (only a partial hash is sent), so the server and browsers need internet access.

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
| `S3_REGION` | backend | `auto` when unset. AWS S3 needs the bucket's region. |
| `S3_FORCE_PATH_STYLE` | backend | `true` for RustFS, MinIO and most self-hosted S3 servers. |
| `S3_DISABLE_ACL` | backend | `true` stops marking public files `public-read` (AWS S3 default buckets). |
| `EMAIL_ALLOW_INSECURE` | backend | `true` stops requiring TLS and a valid certificate for SMTP. |
| `AI_REASONING_EFFORT` | backend | `none` or `omit` keeps every call on Chat Completions without reasoning (`omit` also stops sending `reasoning_effort`); `low`, `medium` or `high` makes the builder chat reason through the Responses API, which the provider must support. Unset: `low` on OpenAI and Azure, `none` elsewhere. |
| `VITE_FEATURE_*` | web `/config.js` | `false` hides a feature without keys. Written by the `web` container. |
| `S3_PRESIGNED_URL_ORIGIN` | backend | Origin browsers use for signed download links when it differs from `PUBLIC_S3_ENDPOINT`. |
