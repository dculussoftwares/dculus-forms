# QA coverage notes: dev app exploratory pass

## Fix status (issue #548)

Recorded 2026-12-19 from the PR descriptions. Everything below is code-level: none of it has been browser-tested on dev or on a real device, so each item still needs a manual re-check. Only merged PRs count as fixed.

### Merged
- #549: deleted responses no longer count toward Maximum Responses (form reopens); warning when the limit is below the current count; sessionless submissions recorded in analytics; response and conversion rates capped at 100%; percentile interpolation, tie wording, completion-time insights hidden for small samples; Avg/day decimals and exact N-day presets.
- #550: security hardening: OG form image cache lifetime, `formByShortUrl` org/sharing fields guarded, GraphQL validation errors hide schema details, Permissions-Policy and frame-ancestors headers, `/subscription/success` and signed-in `/signin` redirects, `/upload` auth before file check.
- #551: viewer and shared renderer: 390 px welcome screens (wrapping, logo alignment, L5/L6/L8), 44 px tap targets, focus ring, autocomplete and enterkeyhint, card-form Enter handling, "Next" copy, not-found/unavailable pages, tab titles, preview opens on the welcome screen.
- #552: native quiz: regrade after response edit, answer key follows option rename, "Regrade all responses" and `quizStats`, max score counts skipped keyed questions, settings polish.
- #553: responses table: field-column sort, server-side search, pager and filtered totals, filter operator labels, date range, page/pageSize in URL, read-only response drawer from the eye icon, edit-history order, faster load.
- #554: vite bump to 7.3.8 (CI advisory, not a QA item).
- #555: builder: publish readiness warnings, field/option validation, delete-with-undo and page-delete warnings, hidden-field answers cleared in viewer, logic skip targets and new >= / <= operators, small settings polish.
- #556: PDF designer: unsaved-changes guard, initial zoom, @-mention click, image layering; builder shows a closed state when the form is deleted.
- #558: create-form defaults (Classic, no preselected mode or kit), form name step, brand kit naming/validation/delete feedback, templates junk guard, dashboard "No results" and `?page=`, 404 page, long-title wrapping, word-cloud tokenization.
- #560: automation field-reference validation, live schema for the email picker, logic health vs "Try it", AI skip-rule and update tools, hidden-by-logic in Field Insights, Max Responses typing, quiz-off dialog, stale billing reset dates, Pricing page vs catalog.
- #561: eager bundle cut from about 11.2 MB to about 3.4 MB; accessible names, one h1, landmarks and skip link, dialog focus return, reduced motion, contrast, AI chat live region.

### In review (logic engine upgrade, branch `feat/logic-engine-upgrade`)
- "Between" operator (number, rating, slider, date; inclusive, reversed bounds read as one range, optional `valueTo` on the term) and "End of form" skip action (`skipToEnd`: hides every later question and page; URL-parameter fields are kept). Wired through the shared evaluator, cycle detection, Logic health, builder Logic UI and "Try it", AI rule tools and summary, en + ta strings. Not yet browser-tested.
- OR groups: already present, a rule's Match ALL / ANY toggle (`combinator`). Nested groups stay out of scope.
- Old saved rules evaluate identically; older clients drop (not crash on) rules that use the new operator or action. At least / at most from #555 are unchanged and now also offered to the AI rule tool.

### Merged late
- #559: Tamil terminology, untranslated strings, localized dates, leaked i18n keys. Merged.
- #562: automation node names, contrast leftovers, shared "Form Not Found" with back link. Merged.

### Open PRs
- feat/builder-undo-redo: builder undo/redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y and toolbar buttons) via a local-origin Y.UndoManager covering field add/delete/move/duplicate/settings and page add/delete/reorder; delete-undo toast no longer double-undoes. Replaces the "Cmd+Z undo" skip below once merged; not browser-tested.

### Skipped, or needs a product decision
- "Submit another response" view not recorded: fixed in `fix/view-tracking-and-leftovers`. The viewer now rotates its session id when a new fill starts after a submit and tracks one new view. The server dedupe is unchanged (30 min per session, and 60 counted views per client IP per form per 10 min), so a client cannot bypass it by rotating ids. Tests added in backend and viewer. Historic sessionless responses are not backfilled.
- Needs a real 390 px device: L1/L2/L4 desktop composition on mobile, card narrow/off-centre (#551, root cause not reproducible from code). Also Finish check circle, teal theme text contrast (#551).
- Sticky nav overlapping lower fields is by design (#551).
- Stuck "Updating..." overlay on Responses: code review found no stale-request cause. The overlay in `packages/ui/src/server-data-table.tsx` follows Apollo `loading`, which clears on result or error, and the page keeps `previousData` across variable changes. Only a request that never settles would keep it up. No change; re-check on dev. (The overlay text is hardcoded English; not changed here.)
- First "New kit" 500: already addressed in #558 (the kit create transaction locks the organisation row and now has `maxWait` 10 s / `timeout` 15 s). Review found no unique-constraint or default-kit race left: count, default flip and insert run under that lock. No change.
- Brand logo not updating on a re-linked form: review found no cause. Linking rewrites the whole token set (`linkTokensToKit(kitTokensOf(kit))`, logo keys included) through the Y.js document under a per-form advisory lock, and logo keys are unique per upload. A kit without a logo replaces the form's logo by design. No change; needs a manual repro if seen again.
- Workspace type-check (all 9 packages) passes and lint reports 0 errors on main; the remaining warnings are existing `no-explicit-any` ones. Nothing to fix.
- First "New kit" 500: not reproducible; transaction timeouts raised, check on dev. Logo not updating on a re-linked form: no defect found, re-check manually (#558).
- Create-flow defaults changed on purpose; if Card form should stay recommended, that is a small change (#558).
- Cmd+Z undo (no Y.UndoManager); automation step removal undo (#555).
- Simulator vs viewer for self-referencing rules: same evaluator, divergence not reproducible (#555).
- Clearing hidden-field answers is a product decision, implemented as requested (#555).
- Quiz: regrade-all also grades responses submitted before quiz mode was on; rename migration is positional (#552).
- Dev Chargebee leftover plans and stale billing period are catalog/data issues (#560). AI "merging" fix is prompt-only (#560).
- PDF preview title is a UUID (PDF /Title metadata; needs a direct pdf-lib dependency); disabled-control contrast left as is (exempt under WCAG 1.4.3) (#556, #562).
- Response edit-history field-change dates still use the browser locale; Tamil wording needs native-speaker review (#559).
- Non-prod `X-Robots-Tag` not added; full CSP is report-only (#550).
- Not addressed in any PR: items from "Not covered" below (sign-in-gated flows, admin app, third-party connections, billing checkout, collaboration, exports, permission matrix).

### Scenario checklist
`docs/qa-test-scenarios.md` ticks mean "exercised", not "fixed". No scenario was ticked because no fix has been verified in a browser; re-run the scenarios against dev (all fix PRs are now merged).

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
