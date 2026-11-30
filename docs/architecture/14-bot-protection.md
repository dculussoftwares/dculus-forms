# Bot Protection (Cloudflare Turnstile)

A form owner can switch on bot protection for a public form. The viewer then
completes a Cloudflare challenge **once**, receives a short-lived signed pass, and
attaches it to the submission and to file uploads. Forms with the setting off
behave exactly as before. The pass records that the check succeeded **or was skipped**
(see the fail-open rules below); it is not proof that the visitor is human.

## At a glance

| | |
|---|---|
| **Setting** | `Form.settings.botProtection.enabled` (JSON, absent = off) |
| **Types** | `packages/types/src/index.ts` (`BotProtectionSettings`, `isBotProtectionEnabled`), error codes `BOT_CHECK_REQUIRED` / `BOT_CHECK_FAILED` / `RATE_LIMITED` |
| **Verify mutation** | `apps/backend/src/graphql/resolvers/botProtection.ts` (`verifyBotChallenge`) |
| **Siteverify client** | `apps/backend/src/lib/turnstileService.ts` |
| **Pass (HMAC)** | `apps/backend/src/lib/botPass.ts` — form-scoped, 30-minute TTL, stateless |
| **Rate limits** | `apps/backend/src/lib/botRateLimit.ts` — in memory, per instance |
| **Enforcement** | `resolvers/responses.ts` (`submitResponse`), `routes/upload.ts` (`checkRespondentGate`) |
| **Viewer** | `apps/form-viewer/src/hooks/useBotChallenge.ts`, `src/lib/turnstile.ts`, `src/pages/FormViewer.tsx` |
| **Builder** | Form settings → Security (`BotProtectionSettings.tsx`), publish checklist reminder |
| **Infra** | `dculus-infra/stacks/global-cloudflare/forms-turnstile.tf` |

## The flow

1. The viewer loads the form; `settings.botProtection.enabled` turns on `useBotChallenge`.
2. The hook lazily loads the Turnstile script and renders a **managed**,
   `interaction-only` widget. Most visitors never see anything.
3. The token goes to `verifyBotChallenge`. The backend calls Cloudflare siteverify
   and, on success, returns `{ botPass, expiresAt }`. The pass is warmed up on page
   load and refreshed 60 s before expiry.
4. `submitResponse` and `POST /upload?botPass=` require a valid pass for that form.
   A missing or expired pass returns `BOT_CHECK_REQUIRED`; the viewer drops the cached
   pass, gets a fresh one and retries once.
5. A hidden honeypot input (`contact_pref`, sent as `trap`) gets a fake success
   without storing anything.

Editors and owners uploading from the builder bypass the pass.

## Edge cases and decisions

- **Cloudflare outage / missing or wrong secret:** fail **open** (submission is accepted,
  a warning is logged). A misconfigured secret therefore disables protection silently, so
  watch logs/Sentry for `turnstile` warnings.
- **No site key in the viewer:** the hook sends the token `unconfigured`; with a configured
  secret the backend rejects it, without one it is skipped.
- **Pass not IP-bound:** Private Relay and mobile network switches would otherwise break
  valid visitors. It is bound to the form id and expires after 30 minutes.
- **Form toggled on while a viewer tab is open:** the first submit returns
  `BOT_CHECK_REQUIRED`, the viewer refetches and asks the visitor to submit again.
- **Rate limits** (per instance, in memory): 10 submits per pass (counted for the pass's
  whole 30-minute life), 60 submits per IP and 30 verifications per IP per 10 minutes. The
  per-IP limits need `TRUST_PROXY_HOPS` set behind a proxy or load balancer; otherwise every
  visitor shares the proxy's address and one bucket. Behind several replicas the effective limit is
  multiplied; move to a shared store if abuse demands it.
- **Script blocked** (ad blockers, strict networks): the viewer shows a clear message
  instead of a blank failure; the 15 s load timeout and 45 s/180 s challenge timeouts also
  surface messages.
- **Unsupported surfaces:** the published `@dculus/form-renderer` package does not call
  `submitResponse` with a pass, so protected forms cannot be submitted through it.
- No hostname check is made on siteverify responses; the widget's domain list in
  Cloudflare is the control.

## Configuration

| Where | Variable |
|---|---|
| Backend | `TURNSTILE_SECRET_KEY` (optional `BOT_PASS_SECRET`) |
| Backend | `TRUST_PROXY_HOPS` (required behind a proxy so per-IP limits use the client address) |
| Viewer | `VITE_TURNSTILE_SITE_KEY` |
| Local dev | site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA` (always pass; `2x…` keys always fail) |

Terraform creates one widget per environment; copy the site key into
`deploy/forms-frontend/{dev,prod}-form-viewer.config.json` and store the secret in the
backend's `app_secrets` out of band.
