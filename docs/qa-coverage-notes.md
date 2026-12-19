# QA coverage notes: dev app exploratory pass

## Fix status (issue #548)

Last updated 2026-12-19 (end of day). Work resumes next day.

### Where we are
- All fix and feature PRs below are merged to `main`. Only #570 (quiz stats) and the CSP pass (below) were still open when this was written.
- Dev verification (browser, Playwright) ran for three areas: builder/viewer, responses/quiz/analytics, a11y/Tamil/security. Results are in the "Verification pass" comments on #548. Most items pass; failures are listed under "Verification failures".
- Not yet verified in a browser: hidden-by-logic fields in Field Insights, card-form Enter/dropdown advance, hidden-answer clearing, autocomplete on name/email fields, brand kit delete feedback, Tamil "Subs", L2-L8 welcome screens at 390 px.

### Merged
- #549: Max Responses ignores deleted responses (form reopens), limit-below-count warning, sessionless submissions recorded, rates capped at 100%, percentile/tie/insight fixes, Avg/day decimals, exact N-day presets.
- #550: security hardening: OG cache lifetime, `formByShortUrl` org/sharing guarded, GraphQL validation errors hide schema hints, Permissions-Policy and frame-ancestors, `/subscription/success` and signed-in `/signin` redirects, `/upload` auth before file check.
- #551, #568: viewer 390 px welcome screens, 44 px tap targets, focus ring, autocomplete/enterkeyhint, card-form Enter, "Next" copy, not-found pages, tab titles, preview opens on welcome; #568 fixes first-load measurement so phones get the mobile sheet (verified L1 only).
- #552: native quiz regrade on edit, key follows rename, Regrade all, `quizStats`, max score, settings polish.
- #553: responses table sort, server-side search, pager totals, operator labels, date range, read-only drawer, edit-history order, faster load.
- #554: vite 7.3.8 (CI advisory).
- #555: publish readiness, builder validation, delete/undo safety, hidden answers cleared, logic targets, at-least/at-most.
- #556: PDF designer guard, zoom, @-mention click, layering; closed state for deleted forms.
- #558: create-form defaults, name step, brand kit fixes, templates guard, dashboard/404/overflow fixes.
- #559: Tamil terminology and untranslated strings. #569: Tamil responses empty state.
- #560: automation references, AI logic edits, hidden-by-logic in insights, settings and billing polish.
- #561, #562: accessibility and performance (eager bundle 11.2 MB to about 3.4 MB).
- #565: "Submit another response" counts a new view (session rotation; server dedupe and per-IP cap unchanged).
- #566: builder undo/redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y, toolbar buttons; local edits only).
- #567: logic "between" operator and "End of form" skip. Rules use Match ALL/ANY; nested groups out of scope.

### Open at time of writing
- #570: quiz stats counted deleted responses (28 graded vs 26 responses). Fix counts only live responses. Merge when CI is green.
- CSP browser pass (agent `csp-enforce`): collects violations on dev, extends the report-only policy, enforces only if a full pass is clean. Its PR and #548 comment are the source of truth.

### Verification failures
- Quiz stats card counted deleted responses: fixed in #570.
- OG form image cache: backend sends 300 s, dev edge serves `max-age=14400`. Probably a Cloudflare Browser Cache TTL rule; check in Cloudflare (config lives in `dculus-infra`). Unpublished form previews can linger for hours.
- Dev Pricing page does not match `docs/pricing-plan-catalog.json` (Free 1,000 submissions, Starter $6, Advanced $15, "Suite" plans). Looks like dev Chargebee data, not code.
- Welcome screen showed the desktop layout on first load at 390 px (L1): fixed in #568.

### Decisions for the owner
- Enforce the CSP once the browser pass is clean.
- HSTS `includeSubDomains`: all 18 web-facing `*.dculus.com` hosts serve valid HTTPS (checked 2026-12-19; mail-only records have no site; `billing` is Chargebee-hosted and already sends `includeSubDomains; preload`). Safe if no HTTP-only subdomain is planned. The setting is a Cloudflare zone HSTS setting (private `dculus-infra`), not app code. Skip `preload`.
- Confirm `config.js` browser keys have referrer restrictions.
- Hidden-field answer clearing (#555) and card forms without an image showing no gradient (#551) are behaviour changes made on purpose.
- Quiz partial credit keeps its wrong-pick penalty (documented in the label); regrade-all also grades pre-quiz responses.

### Skipped, not reproducible, or known limits
- Real 390 px device check for L1/L2/L4 and the Finish check circle (#551); L2-L8 share the same hero code as L1.
- Sticky nav overlapping lower fields is by design.
- Stuck "Updating..." overlay (Responses): no stale-request cause found; re-check on dev. First "New kit" 500 and logo on a re-linked form: reviewed, no defect found.
- Automation-step undo and settings outside the Y.js document (title, sharing, plugins) are not in the undo history; the AI editor keeps its own undo.
- Engine has no nested condition groups.
- Non-prod `X-Robots-Tag` not added; HSTS `includeSubDomains`/`preload` not set.
- PDF preview title is a UUID; edit-history field-change dates use the browser locale; Tamil wording needs a native reader.
- Not addressed in any PR (never covered by the QA): sign-in-gated respondent flows, admin app, real Sheets/Slack/webhook/email delivery, Chargebee checkout and webhooks, per-resolver permission matrix, WebSocket auth.

### Next steps (tomorrow)
1. Merge #570 and the CSP PR when green; read the CSP comment on #548.
2. Tick the passed items on #548 (verification comments list PASS/FAIL per item).
3. Check Cloudflare cache rules for the OG image; confirm dev Chargebee plans.
4. Remaining browser checks listed above, then the "Not addressed" areas (about 3 agents at a time; usage limits were hit twice).

### Scenario checklist
`docs/qa-test-scenarios.md` ticks mean "exercised", not "fixed". Re-run the scenarios against dev for anything not yet listed as verified.

---

## Status summary (updated after round 9f)

**Rounds run:** 9 (about 60 agent passes) on the dev app, "Rent Payment" form plus throwaway "QA ..." forms (all deleted). Round-by-round detail is in the comments below.

### Counts (checklist items logged in this issue: 254)
Counted from the checklists in this body and the comments; roughly 10-15 are re-sightings of the same bug from another page, so unique items are about 240. Classification is approximate.

| Type | Items |
|---|---|
| Functional, visual, accessibility, performance and data bugs | ~190 (about 52 medium or medium-high, the rest low to cosmetic) |
| Tamil translation issues (wrong terms, untranslated strings, wording) | 21 (6 medium) |
| Security / hardening (dev backend, no credentials used) | 7 (1 medium) |
| UX improvement items from explicit UX evaluations (first-run builder, respondent on mobile, owner results/export/sharing) | ~25 |
| Cosmetic items | 6 |
| Needs a product decision | 5 |

### Top items (most impactful first)
1. Deleting a response does not reopen a form that reached Maximum Responses (server keeps rejecting submissions).
2. Quiz: editing a response does not update the score; renaming an option breaks the answer key; changing keys/points/threshold never re-grades old responses; a response that skips keyed fields gets a smaller maximum score.
3. Conversion above 100% and submission counts that differ between the dashboard and analytics (cause: sessionless submissions).
4. Sorting by form-field columns does nothing; searching from page 2 shows an empty table; pagination ignores filtered totals.
5. OG image route keeps serving a form's title and labels after it is unpublished or deleted (details withheld); org id/name exposed to anonymous callers.
6. Public viewer welcome screens break at 390 px (L1, L2, L4, L5); the builder scrolls sideways at 1024/768 widths.
7. Publish readiness dialog misses broken logic, empty pages and options, placeholder rich text, default labels, checkbox min above the option count, missing quiz keys.
8. `/subscription/success` shows "Payment Successful!" with no checkout; billing period "Resets December 7, 2026" is stale.
9. Destructive actions without undo or enough warning (field, automation step, page with fields, form, response).
10. AI chat: merges separate rules into one AND rule, adds a page instead of a skip rule, claims a rename that did not happen; the shared dev AI credit meter was nearly exhausted by the test runs.
11. Accessibility: unnamed controls, no `h1` on seven pages, looping animations without reduced-motion overrides, contrast failures (billing grey 2.16:1), small touch targets, focus lost after closing dialogs.
12. Tamil: "Radio", "Rich Text", "forms" and "Subs" translated to wrong words; Integrations page almost untranslated.

### Not covered (needs another session, access, or tooling)
- **Sign-in-gated respondent flows** (need a second signed-in session): drafts after a schema change, "My response" view/edit, one response per person, allowed-domain enforcement, thank-you redirect URL validation.
- **Admin app** (`form-admin-app-dev.dculus.com`): needs an admin login. Orgs, users, templates, plan/add-on admin untested.
- **Real third-party connections:** Google Sheets, Microsoft Excel, Slack (shows "Coming soon"), outbound webhook delivery and retries, email delivery.
- **Billing:** checkout, Chargebee webhooks, limit enforcement at 80%/100% of views/submissions/emails/AI credits, plan changes.
- **Collaboration:** offline reconnect, two different users, presence (none exists), permission changes mid-session.
- **Logic:** date operators, checkbox contains any/all, OR and nested groups at runtime, grid-cell fields as source/target, undo of rule deletion, hide page, reordering pages with skip rules, duplicating a field that has a rule.
- **Analytics:** date-range and timezone bucketing (responses cannot be backdated), drop-off on multi-page forms, Responses Analytics (the page is a stub).
- **Automations:** Excel step, activation/enable semantics, execution and run history with real runs, two-tab concurrent edits, "Save with errors".
- **PDF templates:** Upload-a-PDF flow, generation from a response, attach to email.
- **Card forms:** number-key and Shift+Tab navigation, auto-advance on checkbox/file, mobile Preview.
- **Exports:** real Excel/CSV downloads (formula injection, Tamil in CSV), 100k rows.
- **Account/org:** sign-up, email verification, password reset, invitations and member removal, account deletion (nothing was submitted to real inboxes).
- **Tooling limits:** drag-and-drop reordering, native file chooser, true offline, Safari/Firefox/Edge, real phones and tablets, screen readers, slow-network throttling.
- **Backend:** per-resolver permission matrix (IDOR across orgs), WebSocket (Hocuspocus) auth, upload auth ordering, cookie flags after sign-in, rate limits, schema/migration checks.

### How to read the checklists below
Items are grouped by severity inside each round's comment. Some items are marked unconfirmed (script clicks or a clipped viewport may be the cause) and need a re-test by hand. Where a later round re-saw an earlier bug it says so.

---


Working notes for the exploratory QA of https://form-app-dev.dculus.com (form "Rent Payment", id `igr2S_oB_hLY20tRBLDZF`, public link `viewer-app-dev.dculus.com/f/8xcGi4xi`).
All bugs are tracked in GitHub issue #548 (body = round 1, one comment per later round). This file is the per-feature coverage map: what was exercised, what was found, what is still open. Untracked, not for commit.

Legend: DONE = exercised and reported; PARTIAL = some flows skipped; TODO = not yet covered; R# = round (see end).

## 1. Dashboard and forms list
- Status: DONE (R1, R2, R5). Tabs (My / All / Shared), page sizes 12-100, pagination, badges, search, skeletons work.
- Bugs: search with no match shows "No forms yet" first-run state; `?page=N` ignored on direct load; page/size not kept in URL on responses; no delete action on form cards; repeated generic "Use template"/"Preview"/"Edit" names.
- Gaps: card/list view toggle not found; sorting/sharing-badge controls not found.

## 2. Form dashboard (per-form overview)
- Status: DONE (R1). KPI cards consistent with analytics.
- Bugs: "+0 from today" caption; conversion > 100% (200%/500%/1600%) when submissions exceed views; "Quick actions" descriptions truncated in Tamil.

## 3. Form builder (fields, settings, outline)
- Status: PARTIAL (R1, R3, R4, R5). Add/edit/required/min-max/reload persistence/move up-down/duplicate/delete OK.
- Bugs: delete field has no confirmation and (inconsistently) no undo; Cmd+Z unsupported; wrong "T" icon on Number/Email/Checkbox settings and responses columns; Prefix/Suffix on Email; focus jump after delete; mobile toolbar wraps; field picker search ignores "grid"; empty checkbox option errors immediately; type names inconsistent (Radio vs Multiple Choice); title/description/page title not keyboard reachable.
- Gaps: drag-and-drop reorder (tooling cannot drive it; only Move Up/Down verified).

## 4. Design tab, layouts, themes, brand kits
- Status: DONE except Card creation (R4, R5, R7). L1-L9 checked in viewer (L1, L2, L4, L5, L6, L8 have issues).
- Bugs: blank form inherits first brand kit logo and placeholder copy; invalid hex accepted; surface swatch black for #ffffff; low contrast (teal solid button text, L8 logo); L1/L2/L4/L5/L6 welcome screens broken or cut off at 390px; viewer and Preview disagree (Preview skips welcome screen, L2 mobile); selected layout tile label unreadable; brand kit "New kit" creates immediately with duplicate name.

## 5. Conditional logic and page logic
- Status: DONE (R1, R5). Show/hide, skip-to-page, OR rules, progress counter, rule validation and delete confirm work.
- Bugs: Logic "Try it" contradicts health banner for self-reference; self/backward skip targets allowed; "skip ahead to Page 1" wording.
- Gaps: AND combinations at runtime.

## 6. Collaboration (Y.js / Hocuspocus)
- Status: PARTIAL (R5). Two-tab sync, concurrent edits, remote delete, reload persistence OK.
- Bugs: tab stays "Connected / Owner" after the form is deleted; `field=` stays in URL; Email plugin `@` picker reads a stale schema.
- Gaps: no presence UI (avatars/cursors); offline reconnect untestable with tooling; Collaborate dialog permission changes not exercised.

## 7. AI chat in builder
- Status: DONE (R2). Add field and explain-logic prompts work, Undo works.
- Bugs: chat not announced to screen readers; stale "Added" chip after undo; usage meter "Resets Dec 7" and lagging credit count; panel focus not managed; pill overlaps card edge.
- Gaps: discard-proposal flow and chat error states never triggered (changes apply immediately).

## 8. Public viewer
- Status: DONE (R2, R3, R5, R7). Classic validation, required errors, number range, checkbox max, conditional show, multi-page, submit, draft restore, not-found, meta tags OK.
- Bugs: legacy route has no meta; not-found page bare and no noindex; negative amount accepted (no min on form); required Number shows range message when empty; "OK"/"Skip" button labels; sticky OK overlaps fields; mobile layout bugs per layout.
- Gaps: file upload with a real file (skipped on purpose).

## 9. Card forms
- Status: PARTIAL (R7). Builder toggle and basic viewer flow work.
- Gaps: create flow from scratch, auto-advance on choices, keyboard nav, Preview, mobile: R8 agent running.

## 10. Responses (table, filters, columns, edit, history)
- Status: DONE (R1, R3, R4, R5). Filters (Between, Does not equal, AND/OR, date Before), columns toggle, edit save and history, export menu opens.
- Bugs: sorting form-field columns does nothing (only Submitted At); search on page 2 shows empty; pagination ignores filtered totals ("1 of 0", "1 of 1", "1 of 2"); operator select shows "includes" for non-text types; single-day custom range needs 3 clicks; "tags" lowercase; eye icon opens edit page (no read-only view); stuck "Updating..." overlay; edit page shows blank fields.
- Gaps: export downloads (skipped on purpose), Excel/Sheets sync content.

## 11. Analytics (form, responses, field insights)
- Status: DONE (R1, R3, R4).
- Bugs: percentile insight nonsense for one data point; Avg Views/Day rounds to 0 and fractional axis ticks; "Last 30 days" spans 31 days; inconsistent default ranges; File Upload counted as answered when empty; two "Short Text" columns across pages indistinguishable.

## 12. Integrations (webhook, email, quiz plugin, Sheets, Excel, Slack, AI tagger)
- Status: PARTIAL (R1, R2, R5; R8 running).
- Bugs: native browser URL validation not translated; Email `@` picker lists deleted fields.
- Gaps: Slack/Sheets/Excel connect UIs and Email field validation: R8 agent.

## 13. Automations
- Status: PARTIAL (R1, R4). Empty state, create dialog OK.
- Bugs/doubts: Scheduled trigger still lists submission-based templates; copied automations are switched off on duplicate (by design, dialog warns).
- Gaps: building and running an automation end to end.

## 14. PDF templates
- Status: PARTIAL (R1, R2).
- Bugs: unsaved changes lost silently on back; opens at 168% zoom and placed field is off-screen; mouse click on @-mention suggestion does not insert; Email field hidden under Image in Preview; wrapped text overflows box; UUID file title; empty rotate/opacity inputs.
- Gaps: Upload a PDF flow (R8 agent, cancel only).

## 15. Settings (General, Submission Limits, Send a Copy, Access Control, Quiz, Security)
- Status: DONE except Send a Copy save (R1, R3).
- Bugs: Max responses field fights typing (toast on 0); quiz pass threshold accepts >100 with a generic error; quiz-off uses native confirm(); Security save button label and missing icon; short URL prefix `forms.dculus.com/` mismatch.

## 16. Share / Collect responses dialog
- Status: DONE (R1). Scopes, QR, embed tabs work.
- Bugs: Link preview stays blank (unconfirmed; check `/og/forms/<shortUrl>.png`).

## 17. Duplicate form
- Status: DONE (R3). 10 fields, 2 pages, logic copied; Draft with 0 responses; automations copied off.

## 18. Templates gallery and create-from-template
- Status: PARTIAL (R2). Gallery (63 cards) loads; create dialog validation OK.
- Bugs: junk "Email Notification"/"omm" entry; no search/filter/pagination.
- Gaps: actual creation from a template (blank create flow exercised in R3-R4).

## 19. Account, org, members, brand kit
- Status: PARTIAL (R2). Profile, Members, Brand kit pages OK.
- Gaps: org settings beyond Members, account security pages: R8 agent.

## 20. Billing, pricing, usage
- Status: view only (R2).
- Bugs: billing period "Resets December 7, 2026" stale; pricing page does not match `docs/pricing-plan-catalog.json`.
- Never tested: checkout (deliberately).

## 21. Routing and error states
- Status: DONE (R2). Bugs: no real 404 (unknown routes render dashboard); "Form Not Found" dead end; unknown settings subpage shows Profile.
- Gaps: subscription success/cancel and invitation routes: R8 agent.

## 22. Accessibility
- Status: PARTIAL (R2).
- Bugs: icon-only controls unnamed; raw i18n key `buttons.viewLiveFormTooltip` as aria-label/title; focus lost after dialogs/AI panel close; contenteditable titles not tabbable; no skip link / h1; AI chat not a live region.
- Gaps: screen reader pass, colour contrast audit across all themes, reduced motion.

## 23. Internationalisation (Tamil)
- Status: DONE (R6). Wrong terms (Radio, Rich Text, forms, Subs), integrations page untranslated, billing mixed, dates/months/placeholders in English, "ago முன்", naming drift. Language restored to English.
- Gaps: create-form flow, org settings, export menus, edit pages, Slack/Sheets/Excel UIs in Tamil.

## 24. Security-ish and robustness (XSS, long input, races)
- Status: DONE (R8). Hostile text renders as text everywhere; long-title layout overflow found.

## 25. Performance and console hygiene
- Status: DONE (R8). 11 MB eager bundles, GetForms 2s, no leaks, no console warnings.

## Not testable with current tooling
- Drag-and-drop reordering, offline/reconnect, real file chooser/uploads, downloads, real email delivery, payment checkout, true mobile devices.

## Rounds
- R1: builder, responses+analytics, integrations/automations/PDF, settings/share/nav.
- R2: AI chat+a11y, viewer, PDF+quiz, forms list/templates/account.
- R3: full lifecycle on throwaway form, responses/settings deep dive.
- R4: Design tab/brand kits; sorting, filters, edit history.
- R5: collaboration, pagination, Email picker; layouts L1/L5, mobile, logic.
- R6: Tamil pass.
- R7: layouts L2-L9, Card form (partial).
- R8 (done): Card form flow; edge-case/XSS inputs; org/account/performance.
- R9a (done): unauthenticated API/headers audit; mobile respondent UX; owner results/export/collab UX. Posted to #548.
- R9b (resumed after rate limit): analytics fidelity, accessibility audit, quiz, limits/uploads, automations, field matrix, brand kits, logic, first-time builder UX.

## Hygiene
- Throwaway forms all named "QA ...". Dashboard search "QA" was empty after R7. Never touch "Rent Payment". Check for leftovers after R8.
