# Security Review — Section Plan

Each section below is a self-contained unit of work for one agent. Sections are scoped by directory so agents do not overlap. Run them in parallel.

> **Public repo.** Never put secrets, tokens, or live exploit payloads in findings. Reference file:line and describe the class of issue.

## How to use

1. Give one agent one section (copy its block as the prompt, plus the "Common brief" below).
2. Each agent writes its report to `docs/security-review/findings/<section-id>.md`.
3. Review-only: agents must not modify source code.

## Common brief (prepend to every agent)

- Review-only. Report findings, do not fix.
- Each finding: **ID**, **Severity** (Critical/High/Medium/Low/Info), **File:line**, **Description**, **Exploit scenario** (who, with what privilege, does what), **Recommended fix**.
- Verify before reporting: trace the code path end to end, and drop findings you cannot reproduce by reading the code. Mark uncertain ones as `PLAUSIBLE`.
- Authorization model to check against (all three must pass): system role (`user|admin|superAdmin`), org membership (`member|owner`), form permission (`VIEWER|EDITOR|OWNER|NO_ACCESS`) plus sharing scope (`PRIVATE|SPECIFIC_MEMBERS|ALL_ORG_MEMBERS`).
- Tenancy rule: every read/write keyed by an ID must be scoped to the caller's organization. Look for IDOR, cross-tenant access, and ID-only lookups.
- Finish with a short "Not reviewed / out of scope" list.

---

## Backend

### S01 — Authentication & sessions
**Scope:** `apps/backend/src/lib/better-auth.ts`, `middleware/better-auth-middleware.ts`, `graphql/resolvers/better-auth.ts`, `lib/env.ts`
**Check:**
- better-auth config: cookie flags (Secure/HttpOnly/SameSite), session expiry, cookie cache staleness after role/membership change, trusted origins
- bearer plugin token handling, emailOTP (rate limiting, OTP entropy/expiry/attempt limits, enumeration via responses/timing)
- password reset and email verification flows, account enumeration, `BETTER_AUTH_SECRET` handling and defaults
- test-env relaxations (org limit 100, email verification skipped): can they leak into production via env?
- `requireAuth` / `requireOrganizationMembership` correctness and bypasses

### S02 — GraphQL authorization (resolvers, part A: core)
**Scope:** `resolvers/forms.ts`, `formSharing.ts`, `invitations.ts`, `templates.ts`, `tags.ts`, `admin.ts`, `lib/accessControlEnforcement.ts`, `services/formService.ts`, `formSharingService.ts`, `invitationService.ts`, `organizationService.ts`, `userService.ts`, `templateService.ts`, `tagService.ts`
**Check:** missing `requireAuth`, missing org/form permission checks, IDOR on every ID argument, privilege escalation (member → owner, EDITOR → OWNER, user → admin), invitation token reuse/expiry/email binding, admin resolvers gated by role, template visibility across orgs, form duplication copying data across tenants. Agent `auth-permission-auditor` fits here.

### S03 — GraphQL authorization (resolvers, part B: responses & data)
**Scope:** `resolvers/responses.ts`, `myResponse.ts`, `responseDrafts.ts`, `responseFiles.ts`, `formFiles.ts`, `analytics.ts`, `fieldAnalytics.ts`, `unifiedExport.ts`, `subscriptions.ts`, `services/responseService.ts`, `myResponseService.ts`, `responseDraftService.ts`, `responseCopyService.ts`, `responseEditTrackingService.ts`, `analyticsService.ts`, `fieldAnalyticsService.ts`, `repositories/*`
**Check:** respondent vs owner access, "my response" on identity-gated forms (can respondent A read/edit B's response), draft access, edit-history exposure, analytics leaking PII (IP, geo, user agent) to low-permission roles, bulk operations, pagination limits, export authorization.

### S04 — Public form submission surface (unauthenticated)
**Scope:** public GraphQL operations used by `apps/form-viewer`, `lib/respondentAccess.ts`, `lib/timeWindowEnforcement.ts`, `lib/responsePayloadLimits.ts`, `lib/conditionalStrip.ts`, `lib/formSchemaCache.ts`, `lib/embedAttribution.ts`, `middleware/edge-geolocation.ts`
**Check:** anonymous submission abuse (no rate limit, spam, payload size, nesting depth), validation bypass (server trusts client-side validation, conditional-logic fields stripped or forced), access controls (password, sign-in, time window, response caps) enforced server side, schema cache poisoning/stale access settings, spoofable `cf-*` headers and client IP trust, view/submission counters used for billing being inflatable, embed attribution trust.

### S05 — GraphQL layer hardening
**Scope:** `graphql/schema.ts`, `graphql/resolvers.ts`, `index.ts` (Apollo/Express setup), `middleware/errorHandler.ts`, `lib/graphqlErrors.ts`, `lib/logger.ts`, `instrument.ts`
**Check:** introspection and playground in production, query depth/complexity/alias/batching limits, CSRF on GraphQL, CORS config (`CORS_ORIGINS` wildcard/credentials), helmet/security headers, body size limits, error messages leaking stack traces/SQL/internal paths, logging of PII/tokens/auth headers, Sentry scrubbing, `/debug` and `/health` information disclosure.

### S06 — File upload & storage (R2/S3)
**Scope:** `routes/upload.ts`, `resolvers/fileUpload.ts`, `formFiles.ts`, `responseFiles.ts`, `services/fileUploadService.ts`, `formFileService.ts`, `temporaryFileService.ts`, `responseFiles/`, `lib/contentDisposition.ts`
**Check:** upload type allow-list enforcement (`FormTemplate`, `FormBackground`, `UserAvatar`, `OrganizationLogo`, `FormResponse`, `PdfTemplateAsset`) and per-type authorization, MIME/extension/magic-byte validation, size limits, filename/path traversal and key injection, SVG/HTML upload leading to stored XSS from the public CDN, public vs private bucket mix-ups, presigned URL scope/expiry and whether any authenticated user can mint URLs for others' objects, content-disposition header injection, temp export key guessability and 5h TTL enforcement, orphaned file cleanup.

### S07 — Plugins & outbound integrations (SSRF / secrets)
**Scope:** `plugins/**` (webhook, email, google-sheets, microsoft-sheets, quiz, ai-tagger, core), `routes/google-oauth.ts`, `routes/microsoft-oauth.ts`, `resolvers/plugins.ts`, `services/pluginService.ts`, `copyFormPlugins.ts`
**Check:** webhook SSRF (internal IPs, cloud metadata `169.254.169.254`, redirects, DNS rebinding, non-HTTP schemes), webhook signing and secret storage, stored plugin credentials/OAuth tokens (encrypted at rest? returned to the client in GraphQL?), OAuth `state` / CSRF / redirect URI validation, token refresh handling, email plugin as spam relay or header injection (To/Subject/Reply-To from user input), template substitution injection (HTML in emails, formula injection in sheets), plugin config authorization (who can read/modify), plugin access across tenants, quiz answer-key leakage to respondents.

### S08 — Automations
**Scope:** `resolvers/automations.ts`, `services/automationService.ts`, `services/automation/**`
**Check:** authorization on create/publish/edit/delete, draft vs published state tampering, ability to trigger actions on other tenants' forms, action execution privileges (runs as whom), loops/amplification and resource exhaustion, injection through field values into actions, secret handling in action configs.

### S09 — AI features
**Scope:** `resolvers/ai.ts`, `aiChat.ts`, `routes/aiChat.ts`, `services/aiService.ts`, `aiChatService.ts`, `aiUsageService.ts`, `aiTelemetry.ts`, `lib/ai.ts`, `aiFormEditTools.ts`, `formEditAgent.ts`, `aiToolGroups.ts`, `aiChatHistory.ts`, `evals/`, `.github/workflows/ai-evals.yml`
**Check:** prompt injection via form content/responses leading to unauthorized tool calls, agent tools acting on forms the caller cannot edit, cross-tenant data in prompts, PII sent to the model provider, AI credit/usage enforcement bypass (cost abuse), streaming endpoint auth, rate limiting, API key handling, telemetry logging sensitive prompts, `ai-tagger` plugin trust boundary, CI eval workflow secrets exposure to PRs from forks.

### S10 — PDF templates & generators
**Scope:** `resolvers/pdfTemplates.ts`, `pdfGenerators.ts`, `services/pdfTemplateService.ts`, `pdfGeneratorService.ts`, `pdfGeneratorStorage.ts`, `pdfGeneratorZipService.ts`, `pdfGenerationJobService.ts`, `copyPdfTemplates.ts`, `plugins/core/pdfGeneratorAutoRun.ts`
**Check:** authorization on template and job access, base PDF asset handling (`PdfTemplateAsset`, private bucket), template JSON validation (resource exhaustion, huge pages, font/image fetch from user-supplied URLs → SSRF), generated PDF access (signed URL scope), zip generation (zip-slip, filename sanitisation, memory/DoS on large batches), job queue abuse.

### S11 — Response querying, filtering & export
**Scope:** `services/responseFilterService.ts`, `responseQueryBuilder.ts`, `responseFilterContext.ts`, `responseFieldSuggestions.ts`, `unifiedExportService.ts`, `plugins/core/exportRegistry.ts`, `fakeResponseService.ts`
**Check:** injection in dynamic query/filter building (raw SQL, `$queryRaw`, JSON path operators, ORDER BY/column names from input), filters that leak data across forms/orgs, CSV/Excel formula injection (`=`, `+`, `-`, `@` prefixes) in exports, export size/DoS limits, plugin export columns exposing metadata (quiz answers, webhook status) to unauthorized roles, fake-response generator reachable in production. Agent `response-filter-auditor` fits here.

### S12 — Billing & subscriptions
**Scope:** `routes/chargebee-webhooks.ts`, `services/chargebeeService.ts`, `subscriptionService.ts`, `subscriptions/`, `lib/planLimits.ts`, `resolvers/subscriptions.ts`
**Check:** webhook authenticity (basic-auth/secret verification, constant-time compare, replay/idempotency), plan/limit tampering via user-controlled input, checkout/portal session creation authorized against the right org, usage counter races (TOCTOU) letting limits be exceeded, enterprise admin-set limits overwritten by webhooks, free-plan feature gates enforced server side. Agent `subscription-billing-expert` fits here.

### S13 — Real-time collaboration (Hocuspocus / Y.js)
**Scope:** `services/hocuspocus.ts`, `repositories/collaborativeDocumentRepository.ts`, `apps/form-app/src/store/slices/collaborationSlice.ts`
**Check:** WebSocket auth on connect (token validation, document name `form:{formId}` authorization per user), read-only (VIEWER) clients able to write updates, origin checking on the WS server, ability to join arbitrary document names, malicious Y.js updates (size, malformed, prototype pollution via nested field keys), persistence of poisoned state, connection/message rate limits, session revocation while connected.

### S14 — Database & data layer
**Scope:** `apps/backend/prisma/schema.prisma`, `prisma/migrations/**`, `lib/prisma.ts`, `repositories/**`, `services/auditLogService.ts`, `lib/audit.ts`
**Check:** raw query usage (`$queryRaw`/`$executeRaw` with interpolation), missing org scoping in repositories, sensitive columns stored in plaintext (OAuth tokens, webhook secrets, API keys) and cascade-delete behaviour, indexes/unique constraints that enforce tenant isolation, migration scripts with unsafe operations, audit log coverage for privileged actions and tamper resistance, PgBouncer/connection string handling.

### S15 — Admin surface
**Scope:** `resolvers/admin.ts`, `apps/admin-app/src/**`, `scripts/` (`admin:setup`), `apps/backend/src/scripts/`
**Check:** admin/superAdmin role gating server side (not just UI), admin impersonation/ban/role-change flows, admin bootstrap script defaults (`ADMIN_EMAIL`/`ADMIN_PASSWORD`), ability for a normal user to set own `role`, org-wide data access by admins and its audit trail.

---

## Frontend

### S16 — form-app (builder dashboard)
**Scope:** `apps/form-app/src/**`
**Check:** XSS sinks (`dangerouslySetInnerHTML`, rich text rendering, markdown, `innerHTML`, `href`/`src` from user data with `javascript:` URLs), token/session storage (localStorage vs cookies), open redirects after sign-in/invite acceptance, authorization enforced only in UI (cross-check with S02/S03), PDF designer (pdfme) rendering untrusted template/binding content, `@-mention` editor injection, logging PII to console, secrets in `VITE_*` vars, source maps in production.

### S17 — form-viewer (public)
**Scope:** `apps/form-viewer/src/**`
**Check:** stored XSS from form content shown to respondents (titles, descriptions, rich text, thank-you messages, custom redirect URLs), open redirect / `javascript:` URL in thank-you redirect, embed/iframe security (clickjacking, `postMessage` origin validation, `X-Frame-Options`/CSP frame-ancestors), file upload client flow, password-gated/sign-in-gated forms rely on server enforcement, third-party scripts, analytics PII collection and consent.

### S18 — admin-app
**Scope:** `apps/admin-app/src/**`
**Check:** same sinks as S16, plus UI-only role gating, exposure of admin tokens, CSRF on state-changing admin actions.

### S19 — Shared packages
**Scope:** `packages/types`, `packages/utils`, `packages/ui`, `packages/plugins`
**Check:** `deserializeFormSchema` / `deserializeFormField` handling untrusted JSON (prototype pollution, type confusion, unbounded recursion), validation logic shared by client and server (server must re-run it), ID generation using non-crypto randomness for security-relevant tokens (`generateId`), UI components rendering unsanitized HTML, utility functions for URLs/redirects/regex (ReDoS).

---

## Infrastructure & supply chain

### S20 — CI/CD & GitHub Actions
**Scope:** `.github/workflows/*` (`build.yml`, `release.yml`, `multi-cloud-deployment.yml`, `multi-cloud-destroy.yml`, `codeql.yml`, `ai-evals.yml`), `lefthook.yml`
**Check:** `pull_request_target` or untrusted input in `run:` (script injection via branch names/PR titles), secrets exposed to fork PRs, third-party actions not pinned to SHAs, overly broad `permissions:`, OIDC/cloud credential scope, environment protection on production, destroy workflow guards, artifact/image provenance, pre-commit secret scanning.

### S21 — Infrastructure as code & deployment
**Scope:** `infrastructure/multi-cloud/**` (Terraform), `docker-compose.yml`, `Dockerfile*`, `docs/deployment/**`
**Check:** public storage buckets, overly permissive IAM/network rules, DB exposed publicly, secrets in tfvars/state or container env, container running as root, base image pinning, TLS config, Cloudflare/WAF/rate-limit rules, security headers at the edge, backup and state-file protection.

### S22 — Secrets & repository hygiene (public repo)
**Scope:** whole repo including git history, `*.sh` at the root (`test-*.sh`), `.env.example` files, `static-files/`, `test/`, `screenshot/`, `scripts/`, `PRODUCTION_READINESS.md`
**Check:** committed credentials/tokens/keys (current tree and history), hardcoded test credentials that also work in non-local environments (the E2E account must be local/disposable only), scripts that target production URLs with credentials, sensitive info in docs and screenshots, `.gitignore` coverage, `pnpm`-lockfile integrity.

### S23 — Dependencies & supply chain
**Scope:** `package.json` + `pnpm-lock.yaml` in root and every app/package
**Check:** `pnpm audit` results (triage reachable vs not), unmaintained or typosquat-risk packages, postinstall scripts, known-vulnerable versions of `better-auth`, `@apollo/server`, `express`, `hocuspocus`, `@pdfme/*`, `exceljs`, `@aws-sdk/*`, `prisma`, version ranges allowing malicious updates, license/provenance concerns.

### S24 — Privacy, abuse & compliance
**Scope:** cross-cutting; analytics/geo (`services/analyticsService.ts`, `fieldAnalytics`), response edit history, audit logs, data retention (drafts 30-day expiry, temp exports), account/org deletion
**Check:** PII inventory (IP, geo, user agent, form answers, files), deletion completeness (user, org, form, response, R2 objects, Y.js docs, plugin-synced external copies), data retention enforcement, consent for tracking, rate limiting and abuse controls across all unauthenticated endpoints, email-sending abuse (invite/OTP spam).

---

## Suggested run order

| Wave | Sections | Why |
|------|----------|-----|
| 1 | S01, S02, S03, S04, S13 | Highest blast radius: authn/authz and the public surface |
| 2 | S05, S06, S07, S09, S10, S11 | Injection, SSRF, uploads, AI, exports |
| 3 | S08, S12, S14, S15, S16, S17, S18, S19 | Business logic and frontend |
| 4 | S20, S21, S22, S23, S24 | Pipeline, infra, supply chain, privacy |

## Findings tracker

| Section | Agent | Status | Critical | High | High fixed | High open | Medium | Medium open | Low | High remediation |
|---------|-------|--------|----------|------|------------|-----------|--------|-------------|-----|------------------|
| S01 | general-purpose | done | 0 | 1 | 1 | 0 | 5 | 1 | 7 | Fixed in code (#442) |
| S02 | auth-permission-auditor | done | 0 | 3 | 3 | 0 | 3 | 0 | 4 | Fixed in code (#442) |
| S03 | auth-permission-auditor | done | 0 | 1 | 1 | 0 | 4 | 0 | 5 | Fixed in code (#442) |
| S04 | general-purpose | done | 0 | 2 | 2 | 0 | 5 | 1 | 3 | Fixed in code (#442) |
| S05 | general-purpose | done | 0 | 1 | 1 | 0 | 3 | 0 | 5 | Fixed in code (#442) |
| S06 | general-purpose | done | 0 | 1 | 1 | 0 | 5 | 1 | 7 | Fixed in code (#442) |
| S07 | general-purpose | done | 0 | 2 | 2 | 0 | 6 | 2 | 5 | Fixed in code (#442) |
| S08 | general-purpose | done | 0 | 3 | 3 | 0 | 6 | 1 | 5 | Fixed in code (#442) |
| S09 | general-purpose | done | 0 | 0 | 0 | 0 | 4 | 2 | 8 | — |
| S10 | pdf-template-expert | done | 0 | 0 | 0 | 0 | 6 | 3 | 6 | — |
| S11 | response-filter-auditor | done | 0 | 0 | 0 | 0 | 3 | 0 | 6 | — |
| S12 | subscription-billing-expert | done | 0 | 2 | 2 | 0 | 5 | 0 | 4 | Fixed in code (#442) |
| S13 | general-purpose | done | 0 | 0 | 0 | 0 | 2 | 0 | 5 | — |
| S14 | general-purpose | done | 0 | 1 | 1 | 0 | 8 | 4 | 7 | Fixed in code (#442) |
| S15 | auth-permission-auditor | done | 0 | 0 | 0 | 0 | 2 | 0 | 5 | — |
| S16 | general-purpose | done | 0 | 0 | 0 | 0 | 1 | 0 | 6 | — |
| S17 | general-purpose | done | 0 | 0 | 0 | 0 | 1 | 0 | 5 | — |
| S18 | general-purpose | done | 0 | 0 | 0 | 0 | 1 | 0 | 4 | — |
| S19 | general-purpose | done | 0 | 0 | 0 | 0 | 1 | 0 | 4 | — |
| S20 | general-purpose | done | 0 | 2 | 1 | 1 | 8 | 1 | 6 | Code fixed (#442): S20-02 destroy guard. **Manual:** S20-01 GitHub environment/ruleset protections |
| S21 | general-purpose | done | 0 | 2 | 0 | 2 | 7 | 3 | 7 | Code fixed (#442): S21-01 output now sensitive, S21-02 docs. **Manual:** rotate R2 token, enable PgBouncer TLS |
| S22 | general-purpose | done | 0 | 0 | 0 | 0 | 4 | 0 | 5 | — |
| S23 | general-purpose | done | 0 | 2 | 2 | 0 | 5 | 1 | 6 | Fixed in code (#442) |
| S24 | general-purpose | done | 0 | 0 | 0 | 0 | 4 | 3 | 4 | — |
| **Total** | | | **0** | **23** | **20** | **3** | **99** | **23** | **129** | |

**Status (as of 2026-10-29):**

- **Critical:** none were reported.
- **High (23):** 20 fully resolved, 3 open (S20-01, S21-01, S21-02 — manual steps below). Code fixes landed across #442, #445 and #447; the three open items need the manual follow-ups below. The follow-up code items (webhook failure recording,
  email recipient hardening, EDITOR masking of automation credentials, AI plugin proposal, credential encryption at
  rest) are described under "Hardening follow-ups" in [REMEDIATION.md](./REMEDIATION.md).
- **Still needs a person (cannot be done in code):** S20-01 (GitHub environment protections and workflow ruleset),
  S21-01 (rotate the R2 token), S21-02 (PgBouncer TLS and network restriction). Steps are in REMEDIATION.md. Setting
  the `CREDENTIAL_ENCRYPTION_KEY` environment secrets for `dev` and `production` is done; encryption starts on the
  next deploy.
- **Medium (99):** triaged and remediated in code where possible; merged in #449 (S12-07 atomic submission limit
  and the owner-only Pricing checkout included). Each finding was re-verified against current code. Fixed or already
  fixed: the large majority. Partially fixed or skipped (need an infra, product or billing-design decision, or an
  admin-only setting): S01-04, S04-06, S06-06, S07-03/07, S08-08, S09-01/02, S10-03/04/06, S14-03/04/06/09, S20-04,
  S21-03/06/09, S23-09, S24-01/02/04. Manual steps are under "Medium findings — manual steps" in
  [REMEDIATION.md](./REMEDIATION.md).
- **Medium still open (23 of 99; 76 fixed or already fixed):** counted in the "Medium open" column above and listed
  below. Status is taken from the #449 triage and `REMEDIATION.md`, not re-verified in code for this update.

| Area | Open Medium findings | Why still open |
|------|----------------------|----------------|
| Auth / rate limiting | S01-04, S04-06 | Needs a trusted client IP (`trust proxy`) and a shared rate-limit store, not just an in-process limiter |
| Uploads / retention | S06-06, S08-08, S10-06 | R2 objects and run history are not purged when responses, forms or orgs are deleted |
| Plugins / automations | S07-03, S07-07 | Webhook timeout/size caps and email recipient and quota limits are only partly done |
| AI | S09-01, S09-02 | Prompt-injection hardening and an atomic per-org credit limit need a product decision |
| PDF generation | S10-03, S10-04 | Auto-run and bulk runs still execute in the API process with no queue or per-org quota |
| Database | S14-03, S14-04, S14-06, S14-09 | Audit-log coverage, purge jobs, statement timeout and separate migration/runtime roles need infra or design decisions |
| CI / infrastructure | S20-04, S21-03, S21-06, S21-09 | Terraform state auth, Cloudflare-only ingress, WAF/rate-limit rules and database roles are manual admin work |
| Packaging | S23-09 | Multi-stage backend Dockerfile with `--prod` and `--ignore-scripts` needs a Docker build and smoke test |
| Privacy | S24-01, S24-02, S24-04 | Respondent-initiated deletion, external-copy deletion events and a global invite quota are not built |
- **Post-merge fixes for the Medium work (all merged, main pipeline and dev E2E green):**
  #452 narrowed the hosted-E2E credential guard to reject only the public default password (the dev E2E account
  password was rotated and lives only in the `E2E_INTEGRATION_TEST_PASSWORD` secret); #453 relaxed the sign-in rate
  limit for `APP_ENV=dev` only (the dev E2E signs in from one IP across parallel workers); #454 restored the default
  DB pool size to 2 (`DB_POOL_MAX` overrides) after 10 exhausted the shared Postgres connection slots.
- **Release note:** the first production release needs a build run that produced the image-digest artifact, or
  `release.yml` fails at the retag step.
- **Low / Info:** the Low column is the original count and has not been triaged.
