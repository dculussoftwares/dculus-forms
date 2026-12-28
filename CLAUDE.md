# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **IMPORTANT — Public Repository**: `dculus-forms` is publicly visible on GitHub. Never commit `.env` files, API keys, passwords, tokens, or any credentials. Before every commit, verify no secrets are staged. Refuse to commit them even if asked, and warn the user immediately if any appear in `git status` or `git diff`.

---

## Commands

See `package.json` scripts for the full list (`dev`, `backend:dev`, `db:generate`, `build`, `test:unit`, `test:integration`, `test:e2e`, etc.). Notable non-obvious usage: `pnpm test:e2e -- --tags "@tagname"` runs specific tagged Cucumber scenarios.

**Test credentials** (E2E): set via environment variables — do not hardcode in this file.  
The shared dev/E2E login (email **and** password) is the `E2E_EMAIL` / `E2E_PASSWORD` **fallback values baked into the `test:e2e` script in `package.json`** — read them from there. This is a deliberately public, disposable test account for local/E2E environments only: it must never hold real data, and its password must never be reused anywhere. Use it for manual sign-in at `http://localhost:3000` when verifying changes in the browser; do not register new accounts and do not commit any other credentials.  
**Admin credentials**: set via `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars and `pnpm admin:setup` — do not hardcode in this file.

---

## Git Worktrees — read this FIRST if your working directory is a worktree

Worktrees (created under `.claude/worktrees/` or via `git worktree add`) share git history but **not** gitignored files. A fresh worktree has no `.env` files, no `node_modules`, no built `@dculus/*` package dist output, and no generated Prisma client — so `pnpm dev`, type-check, and tests all fail confusingly.

Before doing anything else in a worktree, run once:

```bash
./scripts/setup-worktree.sh
```

It copies `.env` files and `.claude/settings.local.json` from the main checkout, runs `pnpm install` if needed, builds the workspace packages, and generates the Prisma client. Failure signatures when skipped: `Cannot find module '@dculus/types'` (packages not built), Prisma client import errors (`db:generate` not run), backend exiting on missing env vars.

---

## Architecture

### Backend Architecture

The backend uses a layered pattern: **Resolvers → Services → Repositories → Prisma**.

**Entry point**: `apps/backend/src/index.ts` — Express + Apollo + Hocuspocus setup, Sentry init, action handler/automation/subscription init.

**GraphQL** (`apps/backend/src/graphql/`):
- `schema.ts` — code-first type definitions
- `resolvers.ts` — combines all resolver modules
- `resolvers/` — resolver files by feature, including:
  `admin`, `analytics`, `automations`, `better-auth`, `connections`, `fieldAnalytics`, `fileUpload`, `formFiles`, `forms`, `formSharing`, `invitations`, `responses`, `subscriptions`, `templates`, `unifiedExport`

**Services** (`apps/backend/src/services/`):
- `analyticsService.ts` — form view/submission tracking
- `chargebeeService.ts` — Chargebee billing integration
- `brandKitService.ts` — organisation brand kits (several per org, one default; free in every edition). A form follows a kit when `layout.tokens.kitId` is set (mirrored in `Form.brandKitId`); saving a kit pushes its tokens into each linked form's Y.js document via `formBrandDocument.ts`, so viewer/OG/PDF/renderer never resolve the link. `brandLockGuard.ts` (debounced in Hocuspocus `onChange`) mirrors the link and, when `Organization.brandLocked` is on, restores the kit look for non-owners
- `brandImportService.ts` — no-AI brand import: website colours/fonts/logo via `cheerio` (through `safeFetch`, redirects re-validated) and logo palettes via `sharp` + `node-vibrant`; logos are stored as PNG under `OrganizationLogo`
- `emailService.ts` — transactional email (invite, OTP, reset password)
- `fieldAnalyticsService.ts` + `fieldAnalytics/` — per-field response analytics processors (text, number, selection, checkbox, date, email, file upload)
- `fileUploadService.ts` — S3/R2 upload/presigned URL logic
- `formMetadataService.ts` — caches page/field counts in `FormMetadata`
- `formService.ts` — form CRUD business logic
- `pdfTemplateService.ts` — pdfme template validation + per-response PDF generation (PDF Templates feature)
- `hocuspocus.ts` — Y.js WebSocket collaboration server
- `responseEditTrackingService.ts` — tracks field-level diffs on response edits
- `responseFilterService.ts` + `responseQueryBuilder.ts` — complex response filtering/querying
- `responseService.ts` — response CRUD
- `responseDraftService.ts` — save-and-resume drafts for signed-in respondents on any form (`ResponseDraft`, one per form + user, deleted on submit, 30-day expiry). Forms that do not require sign-in show an optional "Sign in to save your progress" prompt; the account is never recorded with the response there
- `myResponseService.ts` — respondent self-service: view and edit "my response" on identity-gated forms (edits recorded as `RESPONDENT` in edit history)
- `templateService.ts` — form template management (public gallery fields: slug, isPublic, seoTitle/seoDescription, keywords, tags, content, imageCredit, featured, sortOrder)
- `og/` — `@vercel/og` (satori) image generator: template gallery cards (one composition per layout L1–L9), template share images, published-form share images
- `temporaryFileService.ts` — temporary export files in private R2 bucket (5h TTL)
- `unifiedExportService.ts` — Excel/CSV export via ExcelJS (quiz scores included, also those of old quiz plugin responses)

**Repositories** (`apps/backend/src/repositories/`):
- `baseRepository.ts`, `collaborativeDocumentRepository.ts`, `formMetadataRepository.ts`, `formRepository.ts`, `formSubmissionAnalyticsRepository.ts`, `formTemplateRepository.ts`, `formViewAnalyticsRepository.ts`, `responseRepository.ts`, `subscriptionRepository.ts`

**Action handlers** (`apps/backend/src/plugins/`, the name is historical):
- `core/registry.ts` — Map from action type to handler; `core/context.ts` — what a handler is given
- `core/events.ts` — EventEmitter singleton (`emitFormSubmitted`, `emitResponseEdited`); automations and PDF auto-run listen to it
- `core/sheetStore.ts` — account, file and receipts of a spreadsheet step
- `email/`, `webhook/`, `google-sheets/`, `microsoft-sheets/` — the handlers

**Subscriptions** (`apps/backend/src/subscriptions/`):
- Event-driven usage tracking via `SubscriptionEventType` enum
- Events: `FORM_VIEWED`, `FORM_SUBMITTED`, `USAGE_LIMIT_REACHED`, `USAGE_LIMIT_EXCEEDED`
- Plan limits come ONLY from Chargebee entitlements (no hardcoded fallbacks; fails closed when Chargebee is unavailable). Plans/prices/limits are defined in Chargebee (see `docs/pricing-plan-catalog.json`, `docs/deployment/CHARGEBEE_PRODUCTION_SETUP.md`); add-ons stack capacity on top of a plan

**REST routes** (auth callbacks, file uploads, public images, and health checks only):
- `GET /og/templates/:slug.png`, `/og/templates/:slug/card.png`, `/og/forms/:shortUrl.png`, `/og/forms/:shortUrl.json` — generated share images/thumbnails + link-preview meta (no auth, public data only)
- `POST /upload` — file upload with auth/permission check (allowed types: `FormTemplate`, `FormBackground`, `UserAvatar`, `OrganizationLogo`, `FormResponse`, `PdfTemplateAsset`)
- `/api/auth/*` — better-auth handlers
- `/health` — health check
- `/debug` — debug info
- `/api/webhooks/chargebee` — billing webhook handler

**Middleware**:
- `better-auth-middleware.ts` — populates GraphQL context with user/session; exports `requireAuth`, `requireOrganizationMembership`
- `edge-geolocation.ts` — reads Cloudflare edge headers (`cf-ipcity`, `cf-ipcountry`, etc.) for analytics
- `errorHandler.ts` — global error handler

**Monitoring**: Sentry (`@sentry/node`) initialized via `instrument.ts` if `SENTRY_DSN` is set.

**Auth library**: `better-auth` with plugins: `bearer`, `organization`, `admin`, `emailOTP`. Config at `apps/backend/src/lib/better-auth.ts`.
- Sessions: 7 days, cookie cache enabled
- Org limit: 1 per user (100 in test env)
- Email verification required in non-test environments

### Form App State Management (Zustand)

The form builder uses Zustand with slice architecture at `apps/form-app/src/store/`:

```
useFormBuilderStore.ts      main store hook (devtools + subscribeWithSelector)
slices/
  fieldsSlice.ts            field CRUD + field analytics
  pagesSlice.ts             multi-page management
  layoutSlice.ts            theme/spacing/background
  selectionSlice.ts         selected field state
  collaborationSlice.ts     Y.js sync state
```

Real-time collaboration syncs store state to Y.js documents. Y.js document names use the format `form:{formId}`. The Hocuspocus server at `:4000` persists Y.js state in the `CollaborativeDocument` table.

**Contexts**: `AuthContext`, `FormPermissionContext`, `LocaleContext`

**Key hooks** (`apps/form-app/src/hooks/`):
- `useFieldAnalytics`, `useFormAnalytics` — analytics data fetching
- `useFormPermissions` — permission-aware builder access
- `useResponseEditHistory`, `useResponsesState` — response management
- `useTranslation` — i18n (wraps locale context)
- `useDragAndDrop`, `useCollisionDetection` — builder drag-and-drop

**Form app pages** (`apps/form-app/src/pages/`):
- Auth: `SignIn`, `SignUp`, `EmailVerification`, `ForgotPassword`, `InviteAcceptance`
- Builder: `CollaborativeFormBuilder`, `FormDashboard`, `FormSettings`, `FormsList`
- Analytics: `FormAnalytics`, `ResponsesAnalytics`, `ResponsesIndividual`
- Responses: `Responses`, `ResponseEdit`, `ResponseEditHistory`
- Subscription: `Pricing`, `subscription/success`, `subscription/cancel`
- Admin views: `Templates`, `Settings`

### Design Tokens (`FormLayout.tokens`)

Optional per-form branding (brand/surface colour, heading/body font, radius, input/button style) lives at `layout.tokens`, is sanitized by `sanitizeDesignTokens`, and is rendered by `LayoutRenderer` as `--df-*` variables on its wrapper (never `--primary`/`--radius`). Forms without tokens must render exactly as before. See `docs/architecture/13-design-tokens.md`.

### Field Class Hierarchy (`@dculus/types`)

All fields extend a class hierarchy — do not use plain objects:

```
FormField (base)
├── FillableFormField
│   ├── TextInputField       TextFieldValidation (minLength, maxLength)
│   ├── TextAreaField        same as TextInputField
│   ├── EmailField           same + email validation
│   ├── NumberField          + min, max
│   ├── DateField            + minDate, maxDate
│   ├── SelectField          + options[], multiple
│   ├── RadioField           + options[]
│   ├── CheckboxField        CheckboxFieldValidation (minSelections, maxSelections)
│   └── FileUploadField
├── NonFillableFormField
│   └── RichTextFormField
└── GridField                columnWidths[]; layout container (`grid_field`). Children are ordinary fields in the same flat list pointing at it via `gridId`/`gridColumn`; see `docs/grid-layout-strategy.md`
```

Fields are stored as plain JSON (database + Y.js). Always use the serialization helpers when persisting or syncing:

```typescript
import { serializeFormSchema, deserializeFormSchema, serializeFormField, deserializeFormField } from '@dculus/types';
```

### Form Viewer App

Public form submission app (`apps/form-viewer/src/`). No authentication required. Uses Apollo Client.

Routes: `/f/:shortUrl` (primary) and `/:shortUrl` (legacy).  
Link previews: `public/_worker.js` (Cloudflare Pages advanced mode, limited to `/f/*` by `_routes.json`) injects og:/twitter: tags from `/og/forms/:shortUrl.json`. Cloudflare skips `_headers` for worker responses, so the worker re-applies the `/*` security headers — keep them in sync (a test enforces it).  
Components: `FormViewer`, `Header`, `ThankYouDisplay`, `DemoPage`.

### Admin App

System administration dashboard (`apps/admin-app/src/`). Requires `admin` or `superAdmin` role.

Pages: Dashboard, Organizations, OrganizationDetail, Users, UserDetail, Templates.  
Has its own auth hook, locale support, and translation namespace.

---

## Key Conventions

### Prisma Schema Changes

Any change to `apps/backend/prisma/schema.prisma` requires **both** of these — the schema edit alone is not enough:

1. **A committed migration** in `apps/backend/prisma/migrations/<timestamp>_<name>/migration.sql`. Deployments run `db:migrate:deploy`, which only applies checked-in migrations — never `db push`. Use `ADD COLUMN IF NOT EXISTS` guards, since dev databases may already have the columns via `pnpm db:push`.
2. **After pulling a schema change** into a checkout: run `pnpm db:generate` and `pnpm db:push`. The Prisma client is generated into `apps/backend/src/generated/prisma` (inside the repo, gitignored), so pulling code does **not** refresh it.

Failure signatures when this is skipped:
- **Stale generated client** → silent missing fields: GraphQL throws `"Cannot return null for non-nullable field ..."` because the old client never selects the new column.
- **Missing DB column** (client regenerated but DB not pushed) → loud Prisma error `P2022: column does not exist`.

### Import Rules

```typescript
import { Button, Card } from '@dculus/ui';          // UI components ONLY from here
import { generateId, cn, formatDate } from '@dculus/utils';  // utils ONLY from here
import type { FormSchema } from '@dculus/types';
import { TextInputField } from '@dculus/types';
```

### Internationalization (mandatory)

`form-app` supports **English** (`en`) and **Tamil** (`ta`). All user-facing strings must be translated. Hardcoded strings will fail review.

```typescript
// 1. Create: apps/form-app/src/locales/en/yourComponent.json
//            apps/form-app/src/locales/ta/yourComponent.json
// 2. Register both in apps/form-app/src/locales/index.ts (add to enTranslations AND taTranslations)
// 3. Use in component:
const { t } = useTranslation('yourComponent');
<p>{t('loading.fieldAnalytics')}</p>
<p>{t('count', { values: { count: 10 } })}</p>
```

### Toast Notifications

```typescript
import { toastSuccess, toastError } from '@dculus/ui';
toastSuccess('Title', 'Description');
toastError('Title', 'Description');
```

### Icon in Card/Header Pattern

```tsx
<div className="bg-blue-50 p-3 rounded-xl">
  <YourIcon className="h-5 w-5 text-blue-600" />
</div>
```

### GraphQL Context Pattern

```typescript
// All resolvers receive: (_: any, args: {...}, context: { auth: BetterAuthContext })
// Always guard with:
requireAuth(context.auth);
await requireOrganizationMembership(context.auth, organizationId);
```

### GraphQL Error Codes

Use `GRAPHQL_ERROR_CODES` from `@dculus/types/graphql.js` for all error throws:

```typescript
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { createGraphQLError } from '../lib/graphqlErrors.js';
throw createGraphQLError('Form not found', GRAPHQL_ERROR_CODES.FORM_NOT_FOUND);
```

---

## Authorization Model

Permission checks layer three systems — all three must pass:

1. **System role** (`User.role`): `user` | `admin` | `superAdmin`
2. **Org membership** (`Member.role`): `member` | `owner`
3. **Form permission** (`FormPermission.permission`): `VIEWER` | `EDITOR` | `OWNER` | `NO_ACCESS`

Form sharing scopes control the default access:
- `PRIVATE` — explicit `FormPermission` rows only
- `SPECIFIC_MEMBERS` — selected org members
- `ALL_ORG_MEMBERS` — whole org gets `defaultPermission`

---

## Public Templates (SEO gallery)

Public templates for dculus.com/forms/templates are seed data — one JSON per template in `apps/backend/seed-data/public-templates/` (outside `src/`; shipped in the Docker image only for self-hosted startup seeding; the app reads templates from the DB only). `pnpm db:seed-public-templates` (dry run by default, `--confirm` to write) upserts them by slug into the DB `DATABASE_URL` points at; `pnpm templates:preview` renders their images locally. The landing repo syncs the public catalog daily. Full guide: `docs/templates/TEMPLATE_AUTHORING.md`; agent: `template-author`.

---

## Automations

Automations are the only way a form sends answers elsewhere; the old Integrations (`FormPlugin`) and the quiz plugin are gone. An automation is a graph with a start (`form.submitted`, `response.edited`, schedule), controls and actions (`webhook`, `email`, `google-sheets`, `microsoft-sheets`). `services/automation/` runs it on pg-boss; each action calls a handler from `apps/backend/src/plugins/`. Spreadsheet steps use a connected account (`Connection`); tokens never go into a graph, a URL or a GraphQL answer.

A step type is described once in the form app, in `components/automations/catalog/steps.ts`. To add one, follow `.claude/agents/plugin-generator.md`. Details: `docs/architecture/04-automations.md`, `05-action-handlers.md`.

`Response.metadata` marks preview and AI-generated responses, and still holds the grades of old quiz plugin responses (read only, `services/quiz/legacyGrades.ts`).

---

## File Storage (Cloudflare R2)

Two buckets with distinct access models:
- **Public bucket** (`PUBLIC_S3_BUCKET_NAME`) — served via CDN, no auth. Used for: `FormTemplate`, `FormBackground`, `UserAvatar`, `OrganizationLogo` uploads.
- **Private bucket** (`PRIVATE_S3_BUCKET_NAME`) — no public access, requires pre-signed URLs. Used for: `FormResponse` file fields, `PdfTemplateAsset` base PDFs (PDF Templates), and temporary export files.

Pre-signed download URLs are generated by `fileUploadService.ts` and `temporaryFileService.ts`.  
Temporary export files expire after 5 hours and use the key pattern `temp-exports/{timestamp}-{uuid}-{filename}`.

---

## Editions: cloud vs self-hosted

`DCULUS_EDITION` (backend) selects `cloud` (default when unset — dculus.com) or `selfhosted` (one organization, no billing). Web apps read the same value as `VITE_DCULUS_EDITION` from `/config.js`. Check it with `isBillingEnabled()` / `isSelfHosted()` from `apps/backend/src/lib/edition.ts` and `isBillingUiEnabled()` / `isSelfHostedEdition()` from `apps/form-app/src/lib/edition.ts`; read it per call, never at import.

- Billing resolvers are wrapped by `graphql/billingGuard.ts` (catalogs return `[]`, mutations throw `BILLING_DISABLED`). A new Chargebee-backed operation must be added to its lists.
- New organizations get their subscription row from `services/subscriptionProvisioning.ts` (Chargebee free plan in cloud, unlimited local `selfhosted` plan otherwise); never call `createFreeSubscription` directly.
- Single-org rules (first account creates the org, then invitation or `SELF_HOSTED_AUTO_JOIN_DOMAINS`) live in `lib/selfHostedOrganization.ts`.
- Cloud behaviour must stay unchanged when the variable is unset. CI runs `scripts/selfhost-smoke.mjs` against the backend in self-hosted mode. `.github/workflows/selfhost-stack.yml` starts the whole Docker stack (`deploy/selfhost`) and runs `deploy/selfhost/test/stack-e2e.mjs` on PRs touching it and weekly (third-party images can disappear, as MinIO's did). Packaging: `deploy/selfhost/` (`setup.sh` installs and upgrades); guide: `docs/self-hosting.md`.
- A feature that needs server keys must be passed through `deploy/selfhost/docker-compose.yml`, listed in its `.env.example`, and hidden when unset: the `web` entrypoint writes `VITE_FEATURE_*` to `/config.js`, read through `isAiAvailable()` and friends in `apps/form-app/src/lib/edition.ts` (absent = available, so cloud is unchanged).
- Built-in templates are added at startup from the seed JSON by `services/selfHostedTemplates.ts` (self-hosted only).

## Replicas: single-node vs cluster

Process-local state (live Field Insights fan-out, Hocuspocus Y.js docs, rate limiters, 24h cleanups) needs Redis only when more than one backend replica runs. `REDIS_URL` unset = single-node (self-host default, `DCULUS_SINGLE_NODE=true`, behaviour unchanged); set = cluster (`lib/realtimeBus.ts`, Hocuspocus Redis extension, Redis rate-limit stores, `lib/clusterLock.ts` for once-per-cluster jobs). Topology helpers: `lib/cluster.ts`; read per call. New process-local state must go through the bus or be documented as per-replica. Redis holds only ephemeral state; Postgres stays the source of truth.

---

## Subscription / Billing (Chargebee)

Plans are defined in Chargebee (not in code). Target catalog: `free`, `starter`, `standard`, `professional`, `premium` (+ hidden admin-assigned `enterprise`) — see `docs/pricing-plan-catalog.json`. Limits are the `form_views`, `form_submissions`, `emails_sent`, `ai_credits` entitlements; add-on items add per-unit capacity (entitlement × subscription quantity) during webhook sync. Never hardcode plan ids or limits in app code — read them from the catalog (`availablePlans` / admin `adminPlans`, `adminAddons`).

Usage counters are cached in the `Subscription` table and reset at billing period start. The subscription event system (`apps/backend/src/subscriptions/`) fires `USAGE_LIMIT_REACHED` (80% threshold) and `USAGE_LIMIT_EXCEEDED` events.

Checkout via Chargebee hosted pages; webhooks handled at `/api/webhooks/chargebee`.

---

## Analytics Features

**Form view analytics** (`FormViewAnalytics`): Tracks per-session views with device, browser, OS, geolocation (via Cloudflare edge headers or MaxMind GeoIP2), language, timezone.

**Form submission analytics** (`FormSubmissionAnalytics`): Same geo/device data plus `completionTimeSeconds` (time from first interaction to submission).

**Field analytics**: Per-field response statistics with type-specific processors:
- Text/Email: response count, average length, common patterns
- Number: min, max, mean, distribution
- Selection/Radio: option frequency counts
- Checkbox: selection frequency counts
- Date: earliest, latest, distribution
- File Upload: total files, responses with/without files

**Product analytics (OpenPanel)**: separate from the in-app analytics above. Browser: `initOpenPanel` / `trackEvent` / `identifyUser` from `@dculus/utils` (first-party `/_e` path, page views automatic; URLs are stripped of query, fragment and invitation id by `sanitizeAnalyticsUrl`, and outgoing-link and `data-track` auto-tracking stay off). Backend: fire-and-forget `trackServerEvent` / `trackServerEventDeferred` in `apps/backend/src/lib/productAnalytics.ts`, and `trackOrgEvent` / `trackFormEvent` (`lib/productAnalyticsContext.ts`) to add `organization_id` and `plan`. The backend is the source of truth for data changes; the frontend tracks browser intent only, and each event comes from one place (`object_action`, added to `ProductEventName`). Profile id = internal user id; a signed-in product user's email and name go **only on the OpenPanel profile** via the frontend `identifyUser` traits, never on events. Respondents are never identified; response answers are never sent. Daily `org_daily_snapshot` runs on pg-boss at 01:00 UTC. Full event list: `docs/analytics/TRACKING_PLAN.md` (update it with every new event).

Analytics visualizations in form-app: `ViewsOverTimeChart`, `GeographicChart`, `WorldMapVisualization`, `BrowserOSCharts`, `CompletionTimeChart`, `CompletionTimePercentiles`, `FieldAnalytics/*`.

---

## Response Edit Tracking

When a form response is edited, `responseEditTrackingService.ts` records:
- `ResponseEditHistory`: who edited, when, reason, IP, user agent, field change count
- `ResponseFieldChange`: per-field `previousValue` / `newValue` / `changeType` (ADD/UPDATE/DELETE)

Edit types: `MANUAL`, `SYSTEM`, `BULK`.

---

## Environment Variables

### Backend (`apps/backend/.env`)

```
DATABASE_URL=             # PostgreSQL connection URL (pooled, e.g. PgBouncer)
DIRECT_URL=               # Direct PostgreSQL connection URL (for migrations)
BETTER_AUTH_SECRET=       # Auth signing secret
BETTER_AUTH_URL=          # Backend base URL (e.g. http://localhost:4000)
CORS_ORIGINS=             # Comma-separated allowed origins (optional)

# Cloudflare R2 / S3-compatible storage
PUBLIC_S3_ACCESS_KEY=
PUBLIC_S3_SECRET_KEY=
PUBLIC_S3_ENDPOINT=
PUBLIC_S3_CDN_URL=        # CDN base URL for public bucket files
PUBLIC_S3_BUCKET_NAME=
PRIVATE_S3_BUCKET_NAME=

# Email (SMTP)
EMAIL_HOST=
EMAIL_PORT=               # Default: 587
EMAIL_USER=
EMAIL_PASSWORD=
EMAIL_FROM=               # Default: no-reply@dculus.com

# Chargebee billing
CHARGEBEE_SITE=
CHARGEBEE_API_KEY=

# Error monitoring (optional)
SENTRY_DSN=
SENTRY_ENVIRONMENT=       # Sentry environment tag (e.g. prod, dev); defaults to NODE_ENV

# Product analytics via self-hosted OpenPanel (optional; no-op when unset)
OPENPANEL_CLIENT_ID=
OPENPANEL_CLIENT_SECRET=
OPENPANEL_API_URL=        # Default: https://analytics.dculus.com/api
```

### Frontend apps (`apps/{form-app,form-viewer,admin-app}/.env`)

```
VITE_API_URL=             # Backend URL (e.g. http://localhost:4000)
VITE_GRAPHQL_URL=         # GraphQL endpoint (e.g. http://localhost:4000/graphql)
VITE_FORM_VIEWER_URL=     # Form viewer app URL (for sharing links)
VITE_OPENPANEL_CLIENT_ID= # OpenPanel client id (optional; analytics is a no-op when empty)
VITE_OPENPANEL_API_URL=   # First-party OpenPanel path (default: /_e)
```

See each app's `.env.example` for the full list.

---

## Reference

- `apps/backend/prisma/schema.prisma` — canonical source for all data models
- `docs/deployment/` — Azure and Cloudflare deployment guides
- `PGBOUNCER-MIGRATION.md` — PgBouncer connection pooling setup notes
- `.github/workflows/` — CI/CD: `build.yml` (build + test + push the backend image to GHCR), `release.yml` (manual: pick bump, approve once, retag the verified image vX.Y.Z and attach frontend build archives), `codeql.yml`. **Deployment and cloud infrastructure live in the private `dculus-infra` repo**, not here.
- `docker-compose.yml` — local Postgres (:5433) + pgAdmin (:5050)

> **IMPORTANT**: Use gh and azure cli for read and debug purposes only. All cloud resources are created with Terraform in the private `dculus-infra` repo.
---

## GBrain Configuration (configured by /setup-gbrain)
- Mode: local-stdio
- Engine: pglite
- Config file: ~/.gbrain/config.json (mode 0600)
- Setup date: 2026-08-24
- MCP registered: yes (user scope)
- Artifacts sync: off
- Current repo policy: read-write
- Transcript ingest: current-repo-90d (103 sessions ingested)

## GBrain Search Guidance (configured by /sync-gbrain)
<!-- gstack-gbrain-search-guidance:start -->

GBrain is set up and synced on this machine. The agent should prefer gbrain
over Grep when the question is semantic or when you don't know the exact
identifier yet. Two indexed corpora available via the `gbrain` CLI:
- This repo's code (registered as `gstack-code-2bf91bac-46ac99` source).
- `~/.gstack/` curated memory (registered as `gstack-brain-<user>` source via
  the existing federation pipeline).

Prefer gbrain when:
- "Where is X handled?" / semantic intent, no exact string yet:
    `gbrain search "<terms>"` or `gbrain query "<question>"`
- "Where is symbol Y defined?" / symbol-based code questions:
    `gbrain code-def <symbol>` or `gbrain code-refs <symbol>`
- "What calls Y?" / "What does Y depend on?":
    `gbrain code-callers <symbol>` / `gbrain code-callees <symbol>`
- "What did we decide last time?" / past plans, retros, learnings:
    `gbrain search "<terms>" --source gstack-brain-<user>`

Grep is still right for known exact strings, regex, multiline patterns, and
file globs. The brain auto-syncs incrementally on every gstack skill start.
Run `/sync-gbrain` to force-refresh, `/sync-gbrain --full` for full reindex.

<!-- gstack-gbrain-search-guidance:end -->
---

## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec