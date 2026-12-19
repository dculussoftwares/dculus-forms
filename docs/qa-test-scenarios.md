# QA scenario catalog: every feature, every scenario, edge cases

Companion to `docs/qa-coverage-notes.md` (coverage map) and GitHub issue #548 (bugs). Untracked working notes, not for commit.
Format: `[x]` exercised in rounds 1-8, `[~]` partly, `[ ]` not yet. IDs are stable so findings can cite them (e.g. `RESP-14`).
Environment targets: form-app (builder/dashboard), form-viewer (public), admin-app (system admin, not yet touched), backend GraphQL/REST.
Cross-cutting edge cases that apply to nearly every feature are in section 0; per-feature lists add feature-specific ones.

---

## 0. Cross-cutting edge cases (apply everywhere)

- [~] CC-1 Empty state, one item, exactly page-size items, page-size+1 items, thousands of items.
- [~] CC-2 Loading state (skeleton), slow network (throttle 3G), request aborted, request retried, offline mid-action.
- [~] CC-3 Error state: GraphQL error, 401 (session expired), 403 (no permission), 404 (deleted), 429 (rate limit), 5xx.
- [ ] CC-4 Session expiry mid-edit (7-day cookie, token revoked), sign-out in another tab, then act.
- [~] CC-5 Same action in two tabs / two users concurrently (last-write-wins, stale UI).
- [~] CC-6 Browser back/forward, refresh, deep-link into every route, URL params tampered (`?page=-1`, `?page=abc`, `?pageSize=100000`).
- [~] CC-7 Input extremes: empty, whitespace only, 1 char, max length, max+1, 10k chars, emoji (ZWJ sequences), RTL (Arabic/Hebrew), Tamil combining marks, null bytes, leading/trailing spaces, newline/tab, HTML/script/SVG/`javascript:` payloads, SQL-ish strings, `{{template}}` strings, very long unbroken string.
- [~] CC-8 i18n: en and ta, missing keys, long Tamil strings overflowing, plural forms, date/number format, dates near midnight and timezone boundaries, DST.
- [~] CC-9 Accessibility: keyboard only, focus order/return, Escape closes, screen reader names/live regions, contrast, reduced motion, zoom 200%/400%, high-contrast mode.
- [~] CC-10 Responsive: 320, 390, 768, 1024, 1440, 2560 widths; landscape phone; on-screen keyboard overlap; safe-area insets.
- [ ] CC-11 Browsers: Chrome, Safari (iOS+macOS), Firefox, Edge; private mode (storage blocked); cookies disabled.
- [ ] CC-12 Permissions matrix: user vs admin vs superAdmin; org member vs owner; form VIEWER/EDITOR/OWNER/NO_ACCESS; unauthenticated; user from another org (IDOR on every id in URL and GraphQL args).
- [ ] CC-13 Plan limits: free plan at 79%, 80%, 99%, 100%, 101% of views/submissions/emails/AI credits; Chargebee unavailable (fails closed).
- [ ] CC-14 Editions: cloud vs self-hosted (billing hidden, single org, auto-join domains); `VITE_DCULUS_EDITION` per call.
- [ ] CC-15 Single-node vs cluster (REDIS_URL set): realtime fan-out, rate limiters, once-per-cluster jobs.
- [~] CC-16 Console errors/warnings, memory growth, request bursts, duplicate requests, bundle size.
- [ ] CC-17 Security headers, CORS origins, CSP, cookie flags (HttpOnly/Secure/SameSite), clickjacking (form embed vs X-Frame-Options).
- [ ] CC-18 Analytics/telemetry: OpenPanel events fire once, no PII (emails, answers, query strings) in events/URLs, Sentry captures without PII.
- [~] CC-19 Data integrity after delete: orphans (responses, drafts, files, plugins, permissions), cascade, undo.
- [ ] CC-20 Idempotency: double-click submit, retry after timeout, refresh after submit, replayed webhook.

---

## 1. Authentication and account (form-app: SignIn, SignUp, EmailVerification, ForgotPassword, InviteAcceptance)

- AUTH-1 [ ] Sign up: valid; duplicate email; email case variants; plus-addressing; disposable domain; weak password; max-length password; unicode in name; whitespace in name.
- AUTH-2 [ ] Email verification (required in non-test envs): OTP correct/wrong/expired/reused; resend throttle; verify then deep link continues; verification link opened on another device.
- AUTH-3 [ ] Sign in: valid; wrong password; unknown email (no enumeration); locked/rate-limited after N attempts; unverified account; case-insensitive email.
- AUTH-4 [x] Signed-in user opens `/signin` or `/signup` (found: not redirected, `redirect=` ignored).
- AUTH-5 [ ] `redirect=` param: valid internal path, external URL (open-redirect), protocol-relative `//evil.com`, encoded payloads.
- AUTH-6 [ ] Forgot/reset password: unknown email message identical; token expired/reused/tampered; reset invalidates sessions; password policy parity with signup.
- AUTH-7 [ ] Session: 7-day expiry, cookie cache stale after role change, sign out all, two devices, Bearer token vs cookie (bearer-blind session helper noted in memory).
- AUTH-8 [x] Invitation accept: bogus id (done); expired; already accepted; wrong email logged in; logged-out then sign up with invited email; invite to org when user already in one (org limit 1/user, 100 in test).
- AUTH-9 [ ] Social/OAuth if any; account linking; email change.
- AUTH-10 [ ] Account deletion (better-auth deletes sign-in before user.delete hooks): owner of org, member, owner of forms; data cleanup; re-register same email.
- AUTH-11 [ ] Profile: name/avatar change; avatar upload types/size; remove avatar; very long name.
- AUTH-12 [ ] Admin/superAdmin role gating on form-app routes.

## 2. Organization and members

- ORG-1 [ ] First sign-up creates org; org name rules; duplicate org slug; one-org-per-user limit and "Add Organization" behaviour at limit.
- ORG-2 [~] Org switcher: list, switch, state reset (forms list, filters, builder tabs) after switch.
- ORG-3 [~] Members list: owner, members, pending invitations; 0, 1, 100 members.
- ORG-4 [ ] Invite member: valid, invalid email, already member, already invited, resend, revoke, role selection; email content and link; rate limit. (never send to real inboxes on dev)
- ORG-5 [ ] Remove member: owner removes member; member leaves; last owner leaving; removed member's forms/permissions/open builder sessions.
- ORG-6 [ ] Transfer/role change owner<->member; permission cache staleness.
- ORG-7 [ ] Org name/logo edit (found: no such page), org delete, domains.
- ORG-8 [ ] Self-hosted: single org rule, `SELF_HOSTED_AUTO_JOIN_DOMAINS`, second account without invite.
- ORG-9 [ ] `Organization.brandLocked`: non-owner edits revert to kit look (brandLockGuard debounce), owner toggles lock mid-edit.

## 3. Dashboard and forms list

- DASH-1 [x] Tabs My Forms / All Forms / Shared With Me; counts; empty per tab.
- DASH-2 [~] Search: match name, description, case, accents, Tamil, special chars/regex chars (`.*`, `(`), whitespace, very long, rapid typing (debounce, race: older response overwrites newer), clear search, search + tab + page combos. (found: no-match shows first-run empty state)
- DASH-3 [~] Pagination: sizes 12/24/50/100; page > last; page 0/negative/NaN; page persists on refresh (found: ignored on direct load); page after deleting last item on last page; change size while on page 3.
- DASH-4 [ ] Sorting/filters if present; view toggle; sharing badges for each scope; Draft/Live badge; Owner/Editor/Viewer badge.
- DASH-5 [ ] Card actions: open, preview, edit, duplicate, delete, share per permission level (VIEWER must not see delete/edit).
- DASH-6 [x] Create form: blank, from template, Card form; name validation (empty, whitespace, 500 chars, emoji, duplicate names).
- DASH-7 [~] Template strip on dashboard and `/dashboard/templates`: categories, search, 63+ cards performance, template with no image/category (junk entry found), template using deleted brand kit/photo.
- DASH-8 [ ] 0 forms new org; 1000 forms; form with 0/1/10k responses on card.
- DASH-9 [ ] Skeleton vs empty flash (found: "No forms yet" flashes on load).

## 4. Form dashboard (per-form overview)

- FD-1 [x] KPI cards: responses, response rate, avg completion time, this week; zero data; one data point; submissions > views (found: 200%/500%/1600%).
- FD-2 [x] Quick actions links all resolve; truncated descriptions.
- FD-3 [~] Status chip Live/Draft; Publish, Unpublish, "..." (Embed, Duplicate, Delete).
- FD-4 [ ] Unpublish with active viewers; publish twice quickly; unpublish then open viewer link; republish keeps short URL; publish readiness dialog (empty form, required-field-less, rich text placeholder, orphan logic).
- FD-5 [ ] Non-owner (EDITOR/VIEWER) sees only allowed actions; NO_ACCESS gets 403 page not leak of title.
- FD-6 [~] Nonexistent id / deleted id / another org's id (found: dead-end Form Not Found).

## 5. Form builder: fields and settings

Field types to cover for each scenario below: text input, text area, email, number, date, select, radio, checkbox, file upload, rich text, grid layout (1/2/3 columns).

- BLD-1 [x] Add field via picker (search, categories, recommended), insert position (end, after selected, inside grid cell, between pages).
- BLD-2 [x] Edit label, description, placeholder, default value; required toggle; persistence after reload.
- BLD-3 [x] Validation settings per type: text min/max length (min>max, negative, 0, huge), number min/max (min>max blocked), decimals/steps/negative, date min/max (min>max, past/future, today), checkbox min/max selections (> options count), select multiple, email domain rules if any, file upload types/size/count limits.
- BLD-4 [x] Options editor: add/remove/reorder, duplicate labels, empty option, 100+ options, import/paste multi-line, "Other" option, option with HTML, option reorder undo.
- BLD-5 [~] Delete field: top-level, inside grid, referenced by logic rule, referenced by quiz, by PDF template, by email plugin mention, by automation, with existing responses (answers retained? shown in responses?).
- BLD-6 [ ] Duplicate field: ids unique, logic not duplicated or duplicated correctly, grid child duplicate stays in cell.
- BLD-7 [~] Reorder: Move Up/Down at first/last, drag-and-drop (mouse, touch, keyboard), drag across pages, drag into/out of grid, drag while another collaborator edits.
- BLD-8 [ ] Change field type (if supported) keeps compatible settings; settings erased by reorder (known risk from team notes).
- BLD-9 [~] Undo/redo: Cmd+Z/Shift+Cmd+Z, undo after delete (toast), after reorder, after collaborator edit, undo across reload.
- BLD-10 [x] Grid layout: 1/2/3 columns, column widths, children assignment (`gridId`/`gridColumn`), delete grid with children, nested grid attempt, grid at mobile width.
- BLD-11 [~] Rich text field: formatting, links, images, default placeholder published (found), huge content, XSS in links.
- BLD-12 [~] Pages: add, remove (with fields), reorder, rename, page with 0 fields, 50 pages, last-page removal, page title shown flag.
- BLD-13 [ ] Large forms: 50/200 fields perf, outline scroll, Y.js doc size, save latency.
- BLD-14 [~] Selection/focus: after delete, after add, keyboard Tab/arrow in outline and canvas, contenteditable titles reachable (found: not tabbable).
- BLD-15 [ ] Autosave indicators, "Fix errors to save" state, leaving with invalid state, offline editing then reconnect.
- BLD-16 [ ] Builder on mobile/tablet (message "Best on a large screen"), landscape.
- BLD-17 [ ] Read-only builder for VIEWER; EDITOR limits; builder when org brandLocked.

## 6. Conditional and page logic

- LOG-1 [x] Show/hide field rules; operators per type (equals, not equals, contains, greater/less, between, is empty/not empty, in list).
- LOG-2 [x] Multiple conditions AND/OR, nested groups, mixed; runtime verification in viewer for AND (not done).
- LOG-3 [x] Skip-to-page rules; forward only; backward/self (found allowed); skipping required fields; skip to last page / thank-you; progress counter adaptation.
- LOG-4 [x] Circular/contradicting rules detection ("Circular reference", "Rules contradict each other"); "Try it" simulator parity with viewer (found mismatch).
- LOG-5 [x] Rule targeting deleted/moved fields or pages; field type changed; option label renamed or deleted that a rule compares against.
- LOG-6 [x] Hidden required field not enforced; hidden field answers not submitted/cleared when hidden again; hidden field in quiz scoring; hidden field in exports/analytics.
- LOG-7 [x] 100 rules; rule on date/number with locale formats; case sensitivity of text compare; whitespace trimming.
- LOG-8 [ ] Logic with grid children; logic with rich text (non-fillable) as target.
- LOG-9 [x] AI "read, explain and fix existing conditional logic" flow.

## 7. Design: layouts, themes, tokens, brand kits

- DES-1 [~] Layouts L1-L9 on welcome, question, finish screens; desktop/390/768; builder canvas vs Preview vs viewer parity; with/without logo, background image, long title, no title.
- DES-2 [~] Theme presets, spacing, corners, input/button style, heading/body font, brand/surface colour; hex validation (found), invalid, 3-digit hex, alpha, named colours; contrast guard; dark surface; font fallback for Tamil.
- DES-3 [~] Background images: Pexels/upload, huge file, wrong type, broken URL, removed image, credit line (`imageCredit`).
- DES-4 [~] Design tokens (`layout.tokens`): forms without tokens render exactly as before; sanitize invalid tokens; `--df-*` variable leakage to host page when embedded.
- DES-5 [x] Brand kits: list, create (found: no name prompt), rename, duplicate names, set default, delete (with linked forms: "The 0 forms..." text), apply to form, unlink via "Customise this form", kit edit pushes to linked forms' Y.js docs, logo upload/replace/remove, logo palette extraction, website import (cheerio via safeFetch: SSRF, redirects, huge page, no logo, non-HTML, private IPs, timeouts), several kits per org, one default.
- DES-6 [ ] `Form.brandKitId` mirror consistency; brandLockGuard restores kit look for non-owners; owner exempt.
- DES-7 [~] New form pre-selects first kit (found) and carries placeholder copy.
- DES-8 [ ] Reduced motion; animation jank; print stylesheet of viewer.
- DES-9 [ ] Layout switch after content exists: content preserved, welcome/thank-you copy defaults.

## 8. Card forms

- CARD-1 [x] Create flow with Card pre-selected; toggle Classic<->Card on existing form (data preserved?).
- CARD-2 [x] Authoring: Card N of M, Add question after, reorder, delete, preview.
- CARD-3 [x] Viewer keyboard: Enter, arrows, Tab/Shift+Tab, letter keys, number keys, Escape; hint accuracy; focus management per card.
- CARD-4 [x] Auto-advance: radio yes, dropdown no (inconsistent), checkbox no, text on Enter, number, date, file; changing answer re-advances; auto-advance with logic skips; with required empty.
- CARD-5 [x] Progress bar, back, skip on optional, last card -> submit, thank-you, "Submit another response".
- CARD-6 [ ] Page boundaries (multi-page card forms), rich text cards, grid cards.
- CARD-7 [x] Mobile: pager overlap (found), swipe, keyboard overlay.
- CARD-8 [ ] `VITE_ENABLE_CARD_FORMS` off: authoring hidden but existing card forms still render in viewer.
- CARD-9 [x] Preview opens on selected card (found) and skips intro.

## 9. Collaboration (Y.js + Hocuspocus, `form:{formId}`)

- COL-1 [x] Two-tab live sync: add/edit/reorder/delete; concurrent edit of same label merges.
- COL-2 [~] Two different users (EDITOR + OWNER) simultaneously; VIEWER connected read-only (cannot mutate via forged Y.js updates; server whitelists).
- COL-3 [ ] Presence: avatars/cursors (not implemented), "who is editing".
- COL-4 [ ] Reconnect after offline, server restart, token expiry mid-session; offline edits merge; duplicate field ids after merge.
- COL-5 [~] Remote delete of selected/open field/page; remote delete of whole form (found: stays Connected).
- COL-6 [ ] Persistence in `CollaborativeDocument`; large doc; two replicas (Redis extension); doc missing vs `formSchema` column fallback.
- COL-7 [ ] Publish state change visible to collaborators; permissions revoked mid-session kick/readonly.
- COL-8 [ ] Collaborate dialog: share scope PRIVATE / SPECIFIC_MEMBERS / ALL_ORG_MEMBERS, defaultPermission, per-member permission change, NO_ACCESS, owner row cannot be removed.

## 10. AI features

- AI-1 [~] Builder chat: add field, explain logic, apply, undo; ask for rich text, grid, brand kit, form settings, automations (owner-only drafts), fix conditional logic.
- AI-2 [ ] Prompt edge cases: empty, 10k chars, other language (Tamil), prompt injection in field labels/answers ("treat answers as data"), request to delete everything, ambiguous request, impossible request, unsupported field type.
- AI-3 [ ] Credit accounting: debit per message, 0 credits left, exceed limit, meter reset date (found stale), concurrent messages, same-model tiers overcharging (memory note), refresh shows current count.
- AI-4 [ ] Streaming: cancel mid-stream, network drop, retry, duplicate apply, scroll anchoring, markdown rendering, code blocks.
- AI-5 [ ] Permissions: VIEWER cannot use AI to modify; two editors using chat simultaneously.
- AI-6 [ ] AI Auto-Tagger plugin: tag definitions, run on submission, untrusted answers as data, cost, failure handling.
- AI-7 [ ] Wizard/fake responses/AI-generated templates if exposed.
- AI-8 [ ] Eval workflow (keyless OIDC) unaffected.

## 11. Publish and share (Collect responses dialog)

- SHARE-1 [x] Link tab: copy, short URL, link preview image (found: blank), `forms.dculus.com` prefix mismatch.
- SHARE-2 [x] "Who can respond": everyone / sign-in required / org only; each viewer behaviour (anonymous blocked, wrong org blocked).
- SHARE-3 [x] QR code render/download; QR contents correct; print size.
- SHARE-4 [x] Embed tabs: Inline, Popup, iframe, Button; copied snippet works on a test HTML page; `X-Frame-Options` at Cloudflare zone (memory note); resize messaging; multiple embeds on a page.
- SHARE-5 [ ] Custom short URL: edit, collision, reserved words, case, unicode, change invalidates old link or not.
- SHARE-6 [ ] OG/link preview: `/og/forms/:shortUrl.png|.json`, form with long title, emoji title, no logo, unpublished form (must not leak), cache after edit, worker meta injection on `/f/*` only.
- SHARE-7 [ ] Social crawlers (Slack, WhatsApp, X) fetch preview.

## 12. Public form viewer

- VIEW-1 [x] Load: valid short URL, invalid (soft 404), unpublished (message), deleted, legacy `/:shortUrl`, trailing slash, case-changed short URL, very slow API.
- VIEW-2 [~] Welcome screen, per layout, with/without logo; Get Started; keyboard.
- VIEW-3 [x] Validation per field type: required empty, whitespace-only, min/max length, number range, decimals, `e`/`-`/`+` in number, date min/max, email formats (unicode, plus, trailing dot), checkbox min/max, select/radio required, file required.
- VIEW-4 [~] Required error wording consistency (found: Number range vs required); error summary/focus on first error; errors cleared on fix.
- VIEW-5 [~] Multi-page: Next/Back keeps values; page validation gate; browser back button; refresh mid-form (draft restore banner, Start over); logic skip; progress.
- VIEW-6 [x] File upload: allowed/blocked type, size over limit, 0-byte, many files, same file twice, upload fail retry, cancel, remove, filename with unicode/path chars, progress, submit while uploading, presigned URL expiry.
- VIEW-7 [~] Submit: double-click, Enter spam, offline then online, server 5xx retry, plan limit reached (submissions cap), form closed (submission limit reached), form closed by date if exists, duplicate submission prevention, "Submit another response".
- VIEW-8 [~] Sign-in gated form: not signed in redirect, return to form after sign in, wrong org, "Sign in to save your progress" prompt, account not recorded on non-gated forms.
- VIEW-9 [~] Drafts (`ResponseDraft`): per form+user, saved debounce, deleted on submit, 30-day expiry, restored on another device (signed in), conflicting drafts, stale draft after form schema changed (removed field/new required field/changed options).
- VIEW-10 [ ] My response (`myResponseService`): view and edit own response on identity-gated forms; edit window; edits recorded as RESPONDENT.
- VIEW-11 [~] Thank-you screen: custom message, redirect URL (open redirect, javascript:), "Send a Copy" email to respondent, confetti/motion.
- VIEW-12 [ ] Analytics tracking: one FORM_VIEWED per session, bots, referrer, language/timezone captured; `completionTimeSeconds`; cookie consent.
- VIEW-13 [~] Page metadata: title, description, og tags; legacy route none (found).
- VIEW-14 [x] Security: viewer cannot access builder data; hidden/logic-hidden fields not leaked in API payload; answers to non-existent fields rejected server-side; oversize payload; HTML in answers escaped everywhere.
- VIEW-15 [ ] Different devices/browsers, iOS Safari input zoom, autofill, password managers on email field, spellcheck.

## 13. Responses (table, filters, edit, history)

- RESP-1 [x] Table render, columns toggle/hidden count, 0/1/16/100/10k rows, wide tables horizontal scroll, long cell text truncation/tooltip, files cell, checkbox arrays, dates with tz.
- RESP-2 [~] Pagination: next/prev at edges, size change, filtered totals (found wrong), page reset on search/filter (found), URL persistence (found absent).
- RESP-3 [~] Search: text, number, partial, special chars, while on page 2 (found), zero results pager (found).
- RESP-4 [~] Sorting: Submitted At asc/desc (ok); form-field columns (found broken); stable sort ties; number vs text sort; empty values; rapid header clicks (found stuck overlay).
- RESP-5 [~] Filters per type: text (contains, equals, not equals, starts), number (equals, >, <, between, between with min>max), date (equals, before, after, between, is today, last N days, N=0/negative), select/radio, checkbox (any/all), is empty/not empty; ALL vs ANY; 5+ filters; remove one; clear all; filter then edit then refresh; operator default label (found).
- RESP-6 [~] Date range selector: presets, custom (found: 3 clicks), range crossing year, future, start>end, tz boundaries.
- RESP-7 [~] Row actions: View (found: opens edit), Edit, Edit history disabled for unedited, delete response(s) single/bulk/all-page, confirm dialogs, undo.
- RESP-8 [~] Edit response (admin edit): change each field type, required fields, save, cancel with unsaved changes, concurrent edit by two admins, editing a response after schema changed, edit reason/IP/UA recorded.
- RESP-9 [~] Edit history: field diffs ADD/UPDATE/DELETE, char diff, ordering (found: not form order), snapshot toggle, 0 edits, 100 edits, MANUAL/SYSTEM/BULK/RESPONDENT types, raw type label (found).
- RESP-10 [ ] Export: Excel and CSV; with filters applied vs all; with plugin columns (quiz score, webhook status); 0 rows; 100k rows; special characters/formula injection (`=cmd|...`, `+`, `-`, `@` prefixes), unicode/Tamil in CSV (BOM), dates format, checkbox arrays, files as URLs; temp file TTL 5h presigned URL; download twice; export during new submissions.
- RESP-11 [ ] Bulk actions, tags column (add/remove tags, filter by tags).
- RESP-12 [ ] Response count consistency with dashboard, analytics, plan usage counters.
- RESP-13 [ ] Large file answers: presigned download URL expiry, access control on private bucket.
- RESP-14 [ ] Real-time updates: new response appears live (Field Insights fan-out), cluster mode via Redis.
- RESP-15 [ ] Permissions: VIEWER can see but not edit/delete; NO_ACCESS blocked at API level.

## 14. Analytics

- AN-1 [x] Form overview: views, submissions, conversion (cap at 100%?), avg completion time, percentile card (small N), views over time (day/week/month granularity), 0 data, 1 point, 10k points.
- AN-2 [~] Geography: country/city from Cloudflare headers or MaxMind; unknown location; VPN; world map highlight; privacy.
- AN-3 [ ] Device/browser/OS charts; unknown UA; bots.
- AN-4 [x] Completion time chart/percentiles: single value, huge outliers, 0s, negative, abandoned sessions.
- AN-5 [~] Date range semantics (30 days = 31 days found), default ranges inconsistent, timezone of buckets (UTC vs local), range across DST.
- AN-6 [x] Field Insights per type processors: text/email (avg length, patterns), number (min/max/mean/distribution), select/radio/checkbox (frequency), date (earliest/latest/most common/histogram), file upload (total/with/without; found empty counted answered), grid/rich text excluded, hidden-by-logic fields, deleted fields, renamed options.
- AN-7 [ ] Drop-off by card/page; first field has no row.
- AN-8 [ ] Responses Analytics page (distinct from Field Insights): untested in depth.
- AN-9 [ ] Live updates and cache staleness; refresh; chart tooltips/legends; export chart; accessibility of charts.
- AN-10 [ ] Large forms (100 fields) page performance.

## 15. Integrations and plugins (events: `form.submitted`, `plugin.test`)

- PLG-1 [~] Webhook: create, URL validation (browser-native message found; `http://localhost`, private IP SSRF, `file://`, very long URL), headers/secret, test event (`plugin.test`), success/fail status stored in `Response.metadata`, retries/backoff, timeout, 3xx redirects, huge payload, payload shape and PII, disable/enable, delete.
- PLG-2 [~] Email notification: recipients (single, multiple, invalid, duplicates, 100), subject/body with `@` mentions (stale schema found), mention of deleted/renamed field, attach PDF template, reply-to, sender, rate limit, emails_sent quota, bounce, HTML escaping of answers, Tamil content encoding.
- PLG-3 [ ] Quiz grading plugin (deprecated): migration to native quiz; existing quiz plugin still grades; export column registration.
- PLG-4 [ ] Google Sheets: OAuth connect/disconnect, token expiry, sheet deleted, column mapping on schema change, 1k rows backfill, concurrent submissions, permissions.
- PLG-5 [ ] Microsoft Excel: same as Sheets.
- PLG-6 [ ] Slack (Coming soon: no connect UI).
- PLG-7 [ ] Plugin ordering, multiple plugins per form, plugin failing must not block submission, executor concurrency, exportRegistry custom columns.
- PLG-8 [ ] Duplicate form copies plugins (disabled?) and secrets (should not leak webhook secrets across forms?).
- PLG-9 [ ] Plugin config permission: only OWNER/EDITOR; viewer sees nothing.

## 16. Automations (workflow builder)

- AUTO-1 [x] Create dialog: name validation, trigger selection (submission, scheduled), "Start from" templates filtered by trigger (found mismatch).
- AUTO-2 [x] Canvas: add/remove/connect steps, branching, loops prevented, unconnected nodes, zoom/pan, delete step with children, undo, 100 nodes, keyboard access.
- AUTO-3 [x] Steps: send email, Sheets, Excel, webhook, delay (e.g. follow up after 3 days), conditions; step config validation; mentions of fields.
- AUTO-4 [ ] Execution: on submission, delayed jobs (pg-boss), failure/retry, idempotency on retried submission, run history/logs, enable/disable mid-run, owner-only drafts proposed by AI.
- AUTO-5 [x] Duplicate form copies automations switched off (dialog warns): verify they are off and independent.
- AUTO-6 [ ] Scheduled trigger: timezone, DST, missed run, cluster-lock once-per-cluster.
- AUTO-7 [ ] Quota: emails_sent limit reached mid-automation.

## 17. PDF templates (pdfme)

- PDF-1 [~] List/create (name validation), rename, delete (confirm), auto-generate toggle, 0/50 templates.
- PDF-2 [~] Designer: zoom/fit, canvas scroll origin (found 168%), add elements (text, image, brand logo, line, rectangle, ellipse, table, QR), move/resize/snap/guides, multi-select toolbar/alignment, undo, rotate/opacity/spacing defaults, fonts (Roboto, NotoSansTamil default for bound fields), Tamil rendering, overlapping order (Email under Image found), page size A4/Letter/custom, multi-page.
- PDF-3 [~] Bindings: `dculusFieldId`, `dculusTextTemplate`, legacy `{{id}}`; @-mention via mouse (found broken) vs Enter vs "Insert form field"; mention of deleted field; checkbox arrays; dates formatting/locale; file fields as images; empty answers; very long text overflow/auto-grow (found no).
- PDF-4 [~] Preview: response data / sample data / AI data; blank; slow; error; file title UUID (found).
- PDF-5 [~] Save: unsaved change guard (found missing), save errors, reopen persists, concurrent edits, large base PDF.
- PDF-6 [ ] Upload base PDF (`PdfTemplateAsset`, private bucket): valid, encrypted, corrupt, 50MB, non-PDF with .pdf name, cancel.
- PDF-7 [ ] Generation: per-response download from responses page; attach to email plugin; bulk generation; permissions; template deleted while attached; schema validation errors (`pdfTemplateService`).
- PDF-8 [ ] pdfme upgrade fragility points (paper DOM heuristics, ruler injection, selection timing).

## 18. Quiz (native quiz mode)

- QZ-1 [x] Settings: enable/disable (native confirm found), pass threshold (0, 100, 101 found, negative, decimal, empty), scoring per field, answer keys for each type, points 0/negative/decimal, partial credit for checkbox.
- QZ-2 [ ] Disabling keeps answer keys (message says so) and re-enabling restores them.
- QZ-3 [ ] Grade release: immediately, after manual review, scheduled (disabled without sign-in/email), timezone; respondent sees score; "My response".
- QZ-4 [ ] Grading correctness: case/whitespace in text answers, multiple accepted answers, number tolerance, date match, hidden fields by logic, deleted/renamed options after answers exist, re-grading after key change.
- QZ-5 [ ] Export score columns; analytics for scores (distribution); pass/fail filter in responses.
- QZ-6 [ ] Conversion from legacy quiz-grading plugin.

## 19. Form settings

- SET-1 [~] General: form name/description, short URL (see SHARE-5), language, close date if present.
- SET-2 [x] Submission Limits: max responses (typing found buggy), 0, negative, decimal, huge, lowering below current count, closing message, re-opening after delete of responses; race at limit (two simultaneous submits).
- SET-3 [~] Send a Copy: enable without email field (empty recipient dropdown found), email field selection, template content, delivery, opt-in per respondent, quota.
- SET-4 [x] Access Control: require sign-in toggle reveals allowed domains; domain format (`@x.com`, wildcards, uppercase, multiple, invalid), collect emails locked, response edit permission, one response per user.
- SET-5 [~] Security: what options exist; save label (found); captcha/honeypot/rate limit if any; IP logging.
- SET-6 [~] Quiz section (see 18).
- SET-7 [ ] Unsaved-changes guard on settings pages; section-level save independence; save error handling; settings persisted after duplicate.

## 20. Duplicate and delete form

- DUP-1 [x] Duplicate copies fields, pages, logic, layout, tokens; resets responses to 0; Draft status; name "(Copy)" uniqueness; automations off.
- DUP-2 [ ] Copies per-entity items (best-effort copiers): brand kit link, PDF templates, plugins, quiz config, permissions (should not copy sharing?), short URL new, form metadata cache, files/backgrounds; any new Form relation without a copier is dropped.
- DUP-3 [ ] Duplicate a form with 200 fields; with missing Y.js doc (falls back to `formSchema` column); while someone is editing; by VIEWER (blocked).
- DEL-1 [x] Delete confirm names the form; redirect; open tabs notice (found: none); responses/files/drafts/plugins removed; short URL 404s; undo/restore none; delete by non-owner blocked; delete while export running.

## 21. Templates (public gallery + in-app)

- TPL-1 [~] In-app gallery: search/filter/pagination (absent), preview, create from template (name required, success path not completed), template with images/logos, template referencing deleted assets.
- TPL-2 [ ] Admin template management (admin-app Templates and form-app admin views): create, edit, publish/hide, delete, featured, sortOrder, slug uniqueness, seoTitle/seoDescription limits, keywords/tags, imageCredit, content/FAQ markdown/XSS.
- TPL-3 [ ] Public template seed (`db:seed-public-templates`): dry run vs `--confirm`, upsert by slug idempotent, invalid JSON rejected, layout L1-L9 validity, photo URLs.
- TPL-4 [ ] OG images: gallery card per layout, template share image, published-form share image; long text, Tamil, missing photo, font load.
- TPL-5 [ ] Junk entry cleanup ("omm").

## 22. Subscriptions and billing (Chargebee)

- BILL-1 [~] Billing page: meters (views, submissions, emails, AI credits), reset date (found stale), daily trends chart, invoices list, edit billing details (portal).
- BILL-2 [~] Pricing page matches catalog (found mismatch); plan cards; monthly/annual toggle; currency (USD cannot be charged in prod per memory); "Contact sales" vs "Upgrade" buttons.
- BILL-3 [ ] Checkout (hosted page) happy path with test cards on dev Chargebee only; cancel; failure; 3DS; coupon.
- BILL-4 [x] `/subscription/success` without checkout shows fake success (found); with valid session id; replay; `/subscription/cancel`.
- BILL-5 [ ] Webhooks `/api/webhooks/chargebee`: signature/basic auth, replay, out-of-order events, unknown event, subscription renewed/cancelled/payment failed (dunning, past_due), upgrade/downgrade mid-period, add-on quantity changes (capacity stacking), enterprise admin-assigned.
- BILL-6 [ ] Usage events: FORM_VIEWED/FORM_SUBMITTED counters; 80% USAGE_LIMIT_REACHED email/banner; USAGE_LIMIT_EXCEEDED blocks submissions/views; counter reset at period start; AI credits derive period from `currentPeriodStart`.
- BILL-7 [ ] Fails closed when Chargebee unavailable; no hardcoded limits.
- BILL-8 [ ] Self-hosted: billing UI hidden, resolvers return [] / `BILLING_DISABLED`.
- BILL-9 [ ] Plan change effect on existing forms over limit (read-only? hidden fields?).

## 23. Admin app (system administration)

- ADM-1 [ ] Access: unauthenticated, normal user, admin, superAdmin; direct URLs.
- ADM-2 [ ] Dashboard stats accuracy vs DB.
- ADM-3 [ ] Organizations list/search/pagination; OrganizationDetail (members, forms, subscription, assign enterprise plan, adjust usage/limits, add-ons).
- ADM-4 [ ] Users list/search; UserDetail: ban/unban, role change, impersonation if any, delete user, audit trail.
- ADM-5 [ ] Templates management (see TPL-2).
- ADM-6 [ ] Admin plan/add-on catalog views (`adminPlans`, `adminAddons`), hidden enterprise plan.
- ADM-7 [ ] Own locale/translation namespace, auth hook behaviour on session loss.
- ADM-8 [ ] `pnpm admin:setup` flow; no default credentials in repo.

## 24. File storage and uploads (R2/S3)

- FILE-1 [x] `POST /upload` allowed types (`FormTemplate`, `FormBackground`, `UserAvatar`, `OrganizationLogo`, `FormResponse`, `PdfTemplateAsset`); unauthenticated; wrong org; disallowed type; size limits; mime spoofing; SVG with script; double extensions; path traversal in filename.
- FILE-2 [ ] Public bucket CDN URLs; cache invalidation on logo replace; hotlinking.
- FILE-3 [ ] Private bucket presigned URLs: expiry, access by non-owner, URL leakage in logs.
- FILE-4 [ ] Temp exports `temp-exports/{ts}-{uuid}-{filename}` 5h TTL cleanup job; cluster lock for cleanup.
- FILE-5 [ ] Orphan cleanup after delete form/response.

## 25. Backend API (GraphQL and REST)

- API-1 [ ] Every resolver: `requireAuth`, `requireOrganizationMembership`, form permission checks (use `auth-permission-auditor`); IDOR with ids from other orgs; batch/aliased query abuse; depth/complexity limits; introspection in prod.
- API-2 [ ] Error codes use `GRAPHQL_ERROR_CODES`; messages do not leak internals/stack; consistent shape.
- API-3 [x] REST: `/health`, `/debug` (should not leak env in prod), `/og/*`, `/upload`, `/api/auth/*`, webhooks.
- API-4 [ ] Rate limiting (per IP/user/route), Redis stores in cluster mode.
- API-5 [ ] Input validation: oversize payload, wrong types, unicode normalisation, null in non-null fields (stale Prisma client symptom), Prisma P2022 after schema change.
- API-6 [ ] Subscriptions/WebSocket (Hocuspocus :4000) auth, origin check, message flood.
- API-7 [ ] SSRF surfaces: webhook URLs, brand import fetch (`safeFetch`), OG image fetches.
- API-8 [ ] Migrations: committed migration for each schema change, `IF NOT EXISTS` guards, deploy order.

## 26. Product analytics (OpenPanel) and monitoring

- TEL-1 [ ] Events fire once per action, named `object_action`, listed in `docs/analytics/TRACKING_PLAN.md`.
- TEL-2 [ ] URLs sanitised (no query/fragment/invitation id); no emails/answers in events; profile traits only on identify; respondents never identified.
- TEL-3 [ ] `org_daily_snapshot` runs 01:00 UTC once in cluster.
- TEL-4 [ ] Sentry: DSN unset = no-op; errors captured without PII; per-app projects; environment tag.

## 27. Self-hosting and deployment (docs/self-hosting.md, deploy/selfhost)

- SH-1 [ ] Fresh stack up; first account creates org; second account blocked without invite/auto-join domain; billing hidden.
- SH-2 [ ] Config read per call from `/config.js`; wrong env values; missing S3 creds (MinIO), SMTP absent.
- SH-3 [ ] Upgrade path with migrations; backup/restore.
- SH-4 [ ] Single-node default (`DCULUS_SINGLE_NODE=true`) vs multi-replica with Redis.

## 28. Marketing/SEO surfaces tied to the app

- SEO-1 [ ] Template gallery snapshot sync to landing repo; canonical, sitemap, structured data, hreflang; OG tags; robots.
- SEO-2 [ ] Form-viewer link previews via `_worker.js` and headers parity test.
- SEO-3 [ ] Noindex for viewer not-found and unpublished forms.

---

## 29. UX experience tests (cross-feature, judged by a human-like walkthrough)

Method: for each journey record time-to-complete, clicks, hesitations, errors, confusing copy, and a 1-5 rating for clarity, feedback, recovery, delight. Nielsen heuristics are the checklist: H1 visibility of status, H2 match with real world, H3 user control and undo, H4 consistency, H5 error prevention, H6 recognition over recall, H7 flexibility, H8 minimalism, H9 error recovery, H10 help.

### Journeys (builder side)
- UX-1 [x] First-run: sign up, verify, land on empty dashboard, understand what to do next, create first form in under 2 minutes without help.
- UX-2 [x] Create from blank vs template vs Card form: is the choice clear, is naming asked (found: no name step), is the pre-selected brand kit surprising (found).
- UX-3 [x] Build a 10-question survey: add, reorder, required, options, logic; count clicks; discoverability of logic, pages, grid, rich text; are field names understandable (Radio vs Multiple Choice).
- UX-4 [x] Style it: pick theme/layout/brand; does Preview match the viewer (found mismatches); is "what will respondents see" obvious; mobile preview.
- UX-5 [x] Publish and share: is the Publish readiness dialog helpful, is the link easy to find/copy, embed options understandable, QR.
- UX-6 [x] Read results: from dashboard to first insight; table vs insights vs analytics naming; empty states guide next step; export discoverability.
- UX-7 [ ] Edit a live form safely: warnings about changing fields with existing responses, versioning, undo, who else is editing.
- UX-8 [ ] Invite a teammate and collaborate: share dialog clarity of permission names (VIEWER/EDITOR/OWNER), presence feedback (none found).
- UX-9 [x] Automate: connect Sheets/email/webhook, understand what triggers when, test button feedback, failure visibility.
- UX-10 [ ] Generate a PDF per response end to end; designer learnability for a non-technical user.
- UX-11 [x] Billing: understand current plan, limits, what happens at 100%, upgrade path clarity, price/currency clarity.
- UX-12 [ ] Recover from mistakes: delete field/page/form/response, wrong publish, wrong share scope, unsaved designer changes.
- UX-13 [ ] AI assistant: discoverability, trust (what changed, can I undo), credit visibility, error tone.

### Journeys (respondent side)
- UX-20 [x] Open link on phone, complete 4-field form: load time, first screen clarity, keyboard type per field (numeric keypad, email keyboard, date picker), tap targets >= 44px, no zoom on focus.
- UX-21 [x] Make an error: message tone, placement, focus moves to the first error, fix clears the message.
- UX-22 [ ] Interrupted: refresh/lose signal/close tab then return: draft restore clarity, "Start over" safety.
- UX-23 [ ] Long form (30 fields, 5 pages): progress sense, ability to review before submit, back navigation without loss.
- UX-24 [ ] Upload a file on mobile: progress, failure, retry, size hint before choosing.
- UX-25 [~] After submit: confirmation clarity, receipt copy (Send a Copy), what next, "Submit another response" appropriate or confusing.
- UX-26 [x] Respondent with assistive tech: screen reader order, labels, errors announced, keyboard-only completion, 200% zoom, high contrast, reduced motion.
- UX-27 [x] Slow network (3G): skeletons, disabled states, double-submit protection, timeout messaging.
- UX-28 [ ] Non-English respondent (Tamil answers, RTL), long answers, paste from Word (smart quotes, NBSP).
- UX-29 [ ] Trust signals: branding, privacy text, who owns the form, sign-in prompt wording.

### UX quality checks (apply per screen)
- UXQ-1 [~] Copy: consistent terms (form/survey, response/submission, card/page), casing, punctuation, no placeholder text shipped ("omm", "Wizard Layout").
- UXQ-2 [~] States: empty, loading, error, success, partial, disabled-with-reason for every list/panel.
- UXQ-3 [~] Feedback: toasts timing/duration, save indicators, optimistic updates, confirmation for destructive actions with names, undo availability (inconsistent).
- UXQ-4 [~] Forms in the app itself: inline validation timing (found: fights typing), preserved input on error, Enter key behaviour, native vs custom dialogs (native confirm found).
- UXQ-5 [~] Layout: alignment, density, scroll traps, sticky elements overlapping, empty gradient bands, wasted space, truncation, overflow in Tamil.
- UXQ-6 [~] Navigation: breadcrumbs, back button destinations, deep links, active-state highlighting (found: none on unknown settings), 404 handling.
- UXQ-7 [~] Performance perception: first paint, query latency (GetForms 2s), layout shift, flash of wrong state, skeleton fidelity, heavy eager bundles.
- UXQ-8 [~] Visual consistency: icon set per field type (T icon wrong), icon tiles in headers, button labels (Save vs Save X), colour contrast, theme previews.
- UXQ-9 [x] Discoverability: features hidden behind "..." menus (delete, duplicate, embed), keyboard shortcuts list, help links, onboarding tips/tours.
- UXQ-10 [ ] Cognitive load: number of choices on screen, jargon (plugins, tokens, Y.js terms), settings grouping, defaults sensible.
- UXQ-11 [ ] Delight/polish: motion purpose, hover/press feedback, focus rings, empty-state illustrations.

---

## Progress log
- R8 done: Card form flow, hostile/edge input (XSS payloads render as text), org/account pages, performance numbers.
- R9a done: unauthenticated API/headers audit (see #548 round 9a; OG-image-after-unpublish is the one medium), mobile respondent UX, owner results/export/collab UX.
- R9b done (partial): logic, brand kits, field matrix, quiz, limits, automations, accessibility, first-time UX, analytics fidelity posted as 9b, 9c, 9d on #548.
- R9b resumed (agents continue after the rate limit reset): analytics fidelity, accessibility/contrast audit, quiz grading, limits/uploads/access control, automations canvas, field settings matrix, brand kit import, conditional logic deep dive, first-time builder UX.
- Still open after R9: ADM-* (admin app, host `form-admin-app-dev.dculus.com`, needs admin login), PLG-4/5 connect flows with real accounts, BILL-5/6 webhooks, COL-4 offline, DnD, real devices/browsers.

## Status after round 9f
- Quiz part 2, structure/delete cases and logic part 3 completed and posted (#548 comments 9e, 9f).
- Remaining (not yet doable or low value with the shared browser): sign-in-gated respondent flows (need a second session), admin app (admin login), real Sheets/Excel/Slack connections, Chargebee webhooks, offline/drag-and-drop/real devices, remaining logic operators (date, checkbox any/all, OR/nested, grid cells).

## Priority order for remaining rounds

1. Security/IDOR/permissions (CC-12, API-1, FILE-1, VIEW-14, SHARE-6): highest risk, mostly untested.
2. Data integrity under limits and races (SET-2, VIEW-7, BILL-6, COL-4, RESP-8).
3. Export/formula injection and CSV encoding (RESP-10).
4. Plugins/automations execution paths with sandbox targets (PLG-1/2, AUTO-3/4).
5. Billing webhooks and limits (BILL-5/6) on dev Chargebee test site only.
6. Admin app (ADM-*), never opened.
7. Quiz grading correctness (QZ-*).
8. Remaining viewer edge cases (VIEW-6/9/10/11).
9. Browsers/devices matrix (CC-10/11) on real hardware.

## Tooling limits (cannot be covered by the browser agents)
Drag-and-drop, real downloads/uploads via native chooser, true offline, real devices/Safari/Firefox, real email inboxes, payment cards, DB-level checks, multi-replica Redis. These need Playwright E2E (`e2e-test-writer`), backend integration tests, or manual passes.
