# Card-based forms ("one question at a time"): final plan

Status: **approved direction** · 2026-12-11 · reference studied: HeyForm `packages/form-renderer`

## 0. Current behaviour (v2)

`docs/card-forms-v2-plan.md` changed what a card form looks like and how it is authored. The data
model and the flow engine below are unchanged. Where an older section disagrees, this one wins.

**Names.** The owner sees **Card form** and **Classic form**.

**Always full screen.** `resolveCardOptions().presentation` is always `fullscreen`.
`layout.cards.presentation` is still accepted in stored data and by zod, but ignored, so card forms
saved as boxed render full screen. No data is rewritten, and no control or AI tool offers it.

**One stage for every layout.** `CardStage` (exported from `@dculus/ui`) composes the picture and
the question side for the welcome, question and thank-you screens, and for the builder canvas:

| Layout | Composition (stage 560px or wider) | Narrow (under 560px) |
|---|---|---|
| L1 | Image left, panel overlapping it | Image band above the question |
| L2 | Question left 45%, image right 55% | Band |
| L3 | Full-bleed image, centred panel | Image stays behind |
| L4 | Narrow image rail left | Band |
| L5 | Half and half | Band |
| L6 | Image banner on top | Band |
| L7, L9 | No image, centred column | Same |
| L8 | Full-bleed image under a dark tint | Image stays behind |

The question side scrolls on its own; the picture does not move. Embeds keep a 560px floor and no
inner scroll. A progress bar runs along the top of the stage and the arrows sit in its corner.
The first control takes focus after the respondent presses Start, never on first page load.
The welcome screen shows "N questions · about M min", hidden when the form has conditional rules.

**Dark stages.** A dark theme, the L8 tint or a dark owner colour puts the stage in the dark
scheme. `DARK_STAGE_CLASS` (`CardStage.tsx`) restates inherited text, muted text, rich text, links,
errors, the required mark and the dropdown trigger, so text stays at 4.5:1 or better. A brand
surface colour or owner background colour wins over the L8 tint.

**Creating.** The first create screen asks three things: Form or Quiz, Card or Classic (Card
preselected; hidden when `VITE_ENABLE_CARD_FORMS` is off), then AI, Template or Blank. A quiz can
start from any of the three; the template list then offers only quiz templates with answer keys.

**Builder (Card form).**
- The canvas is the live stage with one card on it. Question title, description and choices are
  edited in place, through the same save path as the settings panel, so renaming a choice updates
  the answer key, conditions and defaults the same way. Viewers and disconnected editors get
  read-only inputs.
- The field palette is replaced by **Add content** (a grouped, searchable dialog, also opened with
  "/"). The question list stays on the left and settings on the right.
- The canvas toolbar switches **Classic / Card**; the Design drawer keeps the form style choice and
  the card options. Switching only writes `layout.pageMode`.

A Classic form is unchanged in the viewer, the builder and embeds.

## 1. Goal and non-negotiables

Give form owners a second presentation: **one question per screen** (Typeform/HeyForm style), as
a per-form choice next to today's paged forms.

Non-negotiables:

1. **Existing forms render exactly as today.** No migration, no backfill, and no change to
   stored data, submitted data, analytics, exports, PDFs or OG images.
2. **One data model, two presentations.** The owner can switch modes at any time, in either
   direction, without losing anything, even while respondents have drafts in progress.
3. **One navigation engine.** Classic and card mode run on the same tested core. Fixes land
   once, and the two modes can't drift apart.
4. **WCAG 2.2 AA**, mobile-first, `prefers-reduced-motion` respected.
5. **Staged rollout**: dark launch, feature flag, beta, GA.

## 2. Architecture decisions

### D1. Presentation is a render-time projection over the unchanged model

This is the industry pattern (Typeform, HeyForm, SurveyJS): authors edit a model, and the
renderer chooses the presentation. Pages remain **sections**. They still own titles, page-level
logic (show/hide page, skip-to-page) and grouping. Card mode derives "steps" from them when the
form is shown.

Rejected alternative: auto-splitting pages into one-field pages in the stored data. It is
destructive, changes the meaning of logic, and can't be undone cleanly.

### D2. A headless, pure form-flow core shared by both modes

New module `packages/types/src/formFlow.ts`: pure TypeScript with no React, unit-testable.

```ts
interface FlowStep {
  key: string;                       // stable id (see D4)
  pageId: string;                    // owning section (real page id)
  fieldIds: string[];                // fields shown together, in order
  kind: 'page' | 'question' | 'grid' | 'statement';
}

buildSteps(pages, mode, visibility): FlowStep[]       // classic: one step per page; cards: §4.1
reconcileStep(steps, prevSteps, currentKey): number   // where the respondent lands after logic changes
resolveResume(schema, mode, savedKey): string | undefined
progress(steps, index, answers): { index, total, percent }
firstInvalidStep(steps, pages, answers, visibility, requiredOverrides): { stepKey, fieldId } | null
```

React layer (`packages/ui`):
- `useFormFlow()`: current step, `next`, `prev`, `goTo`, in-flight lock, focus and scroll
  policy, page-change callback.
- `useFormCompletion()`: today's submit gate (strip hidden answers, normalize URLs/addresses,
  EDIT path), moved out of `PageRenderer`.

`PageRenderer` (classic) is **migrated onto this core** in Phase 0, with no behaviour change,
pinned by characterization tests written *before* the refactor. Card mode becomes a second view
over the same core. One reconcile algorithm and one submit gate then serve both modes. That is
the long-term stability win, and the reason not to fork `PageRenderer`.

### D3. Answer storage stays keyed by real page id; card steps write field-scoped

The store (`pageId → fieldId → value`) and everything downstream are unchanged: logic
evaluation, drafts, prefill, recall, submit payload. Steps keep the **real page id**.

A step must not replace its page's bucket. Today, `setPageResponses` in `useFormSubmission` and
`useStoreSync` replaces the whole page. The fix:

- Add `mergePageResponses(pageId, partial)` to the store.
- Add an optional `scopeFieldIds` to `SinglePageForm` → `useStoreSync` / `useFormSubmission`.
  When set, writes merge, and comparisons project the store onto those keys so that
  external-change detection doesn't `reset()` the form on every keystroke.
- When it is not set, the code path is exactly today's.

Tracked follow-up, not in this project: move classic to field-scoped writes too, then delete the
replace path.

### D4. Stable step identity

- `key = "${pageId}::${anchorId}"`. The anchor is the question's field id, or the grid id for a
  grid card. It is never a rich-text block, so a preamble edit can't change the key.
- Classic steps use `key = pageId`.
- Keys survive reorders and logic changes. Resume, reconcile and preview deep-links all use
  keys, never indexes.

### D5. Model change is one enum value; options are reserved, not built

- `PageModeType.CARDS = 'cards'`; zod `pageMode: z.enum(['multipage', 'cards'])`.
- `pageMode` already round-trips through Hocuspocus (`hocuspocus.ts` read ~L918, init ~L1291),
  `CollaborationManager.ts` ~L778 and `defaultLayout.ts`. No new Y.js key, and no new key for
  the Hocuspocus whitelists to accept.
- Unknown or absent values resolve to `'multipage'` through a single
  `resolvePageMode(layout)` helper, which every consumer uses.
- Reserved for later: an optional `layout.cards` object (`autoAdvance`, `showQuestionNumbers`,
  `progressStyle`). It would be sanitized like `layout.tokens` and only added when an owner
  setting is actually needed. v1 ships fixed, well-chosen defaults.

### D6. Where card mode does *not* apply

`RendererMode.EDIT` (admin response edit) and respondent "edit my response" always render
classic. Reviewing and changing many answers is a page task. `resolvePageMode` takes the mode,
so this rule lives in one place.

### D7. Rollout

- The renderer support ships **unflagged**, as a dark launch. A `'cards'` form can't exist until
  someone authors one, and if one appears (template, API) it renders correctly everywhere.
- The **authoring** toggle is gated by the runtime flag `VITE_ENABLE_CARD_FORMS`, the same
  pattern as `VITE_ENABLE_GRID_LAYOUT` in `apps/form-app/src/lib/config.ts`.
- Rollout order: dogfood, then beta orgs, then GA; remove the flag one release after GA.

## 3. Card-mode behaviour spec

### 3.1 Step derivation (cards)

- Each top-level fillable field is one card.
- A grid and its children are **one** card: the author laid them out together on purpose.
- Rich text directly before a question becomes that question's preamble. Rich text with no
  question after it in the section becomes a **statement** card with a Continue button.
- `HIDDEN_FIELD` never makes a card; its values are kept and submitted.
- Deleted fields are skipped. Sections hidden by logic drop out. A card whose answerable fields
  are all hidden drops out. An empty section produces nothing.
- skipToPage needs no special work. It hides the sections in between, so their cards vanish
  from the sequence. `skipToField` works the same way at question granularity: the skipped
  questions land in `hiddenFieldIds`, so their cards vanish and the flow jumps to the target card.

### 3.2 Card anatomy

Top to bottom:

1. Section eyebrow: the page title, if `showPageName`.
2. Question number, e.g. `3 →`.
3. Large label in the brand heading font (`--df-*` tokens).
4. Hint.
5. The control, rendered by the existing `FormFieldRenderer` through `SinglePageForm` with a
   virtual page.
6. Inline action:
   - **OK ↵** once an answer is given;
   - **Skip** while an optional answer is empty;
   - **Submit** on the last card;
   - **Continue** on a statement card.
7. Slim footer: progress bar and ↑/↓ arrows. The respondent badge, offline notice, draft
   notice and powered-by banner stay where the viewer puts them today.

Placement: superseded by §0. Card forms render every layout through `CardStage`, full screen.

### 3.3 Navigation and input

| Behaviour | Rule |
|---|---|
| Enter | Advances from single-line inputs (reuses `enterAdvancesFrom`). In textareas Enter is a newline and **Ctrl/⌘+Enter** advances. Never while a combobox or listbox is open. |
| Auto-advance | Radio, yes/no, rating, single image choice. 450 ms after a **pointer click or hotkey**, never after an arrow-key selection (keyboard and screen-reader users move through options with arrows; advancing then breaks WCAG 3.2.2). A new change cancels the pending timer. Never fires for restored draft or prefill values, never on the last card, and only for the active card. |
| Hotkeys | A–Z on choice options (badges visible), Y/N on yes/no, 1–9/0 on rating. Ignored while focus is in a text control; active card only. |
| Back | ↑ arrow button or the footer Prev. It always works and never validates, matching today's classic Prev. |
| Wheel/swipe | **Not hijacked.** Tall cards scroll natively inside the stage. |
| Transitions | 250 ms translate + fade, direction-aware. Navigation is locked while one runs. The leaving card is `inert` + `aria-hidden`. Reduced motion means an instant swap. |
| Focus | Never on first render (protects embeds). On a pointer-fine device, focus the first control after the transition. On touch, focus the card container, so no keyboard pops up and the layout doesn't jump. An `aria-live` region announces "Question 3 of 12". |
| Mobile keyboard | A `visualViewport` resize keeps the focused control visible. |

### 3.4 Validation

- **Next** validates the current card only, with inline errors. A single-field card shows no
  summary box; a grid card keeps the summary.
- **Submit, and every Next after a failed submit:** `firstInvalidStep` sweeps all visible
  questions against the store, using the current hidden set and required overrides. On a
  failure it jumps to that card and shows the error.

  Why: a later answer can fire a `requireField` rule on an earlier, skipped question, and a
  prefill or draft can restore a stale or invalid value. HeyForm does the same check
  (`isSubmitTouched` + `scrollToField`).
- The server keeps validating answers exactly as today; presentation never weakens it.

### 3.5 Progress

`index / total` over **visible** steps. It recomputes as logic reveals or hides questions, and
it never runs backwards because of a reveal: the denominator grows but the bar is clamped to
its previous value. Statement cards don't count as questions.

### 3.6 Drafts, resume, preview, mode switching

- Drafts store the step key in `currentPageId`. It is a free string and the backend only checks
  it is ≤200 characters (`responseDraftService.ts`), so there is no backend change.
- `resolveResume` accepts either form:
  - a page id → the first card of that section (old drafts, or a form switched to cards);
  - a step key in classic mode → its page (a form switched back).
- Builder preview opens at the **selected field's card** when one is selected, otherwise the
  selected page's first card.

### 3.7 Embeds

Auto-height embeds (`embedBridge`, `dculus:resize`) report a **stable stage height** in card
mode: the larger of a 560 px floor and the tallest card seen so far. This avoids resizing the
host page on every card. Popup and full-screen embeds are unchanged.

## 4. Builder (form-app; every string in en + ta)

The list below is the first version. The canvas, the palette, the naming and the create wizard
were replaced in v2 (§0).

- **Design drawer → "Form style"**: a segmented control with mini illustrations, *Classic* vs
  *One question at a time*. It writes `layout.pageMode` through the layout slice (already synced
  over Y.js) and is shown only when `VITE_ENABLE_CARD_FORMS` is on.
- **Canvas in card mode**:
  - number each question;
  - label pages "Section";
  - tag rich text "Shown with the next question" or "Shown as its own screen";
  - show grids as one card.

  The editing model is not restructured.
- **Create wizard**: add a "One at a time" option next to the single/multi page chips.
- **Templates**: seed JSON and the admin template modal accept `pageMode: 'cards'`.
- **AI editor** tool to switch mode: Phase 3.
- Product analytics: a frontend intent event `form_presentation_changed`, added to
  `ProductEventName` and `docs/analytics/TRACKING_PLAN.md`.

## 5. Delivery plan

Every phase ends green on `test:unit`, `test:integration` and the full E2E suite, and passes a
browser check in the real viewer on desktop plus one real phone.

### Phase 0: foundation, no visible change (≈4 days)

1. **Characterization tests first.** Pin today's `PageRenderer` behaviour:
   - next/prev and Enter;
   - reconcile when logic hides the current page, and skipToPage;
   - error summary, focus target and progress;
   - `initialPageId`, `onPageChange`, the submit gate and the EDIT path.

   This extends `PageNavigation.test.tsx` and the conditional-logic tests.
2. `formFlow.ts` (pure core) with exhaustive unit tests: grids, rich-text attachment, hidden
   fields, logic, skip, cycles, empty sections, resume in both directions.
3. `useFormFlow` + `useFormCompletion`; migrate classic `PageRenderer` onto them.
4. `mergePageResponses` + opt-in `scopeFieldIds`.
5. `PageModeType.CARDS`, zod enum, `resolvePageMode`; fix `PreviewTab`'s stale
   `'single_page'` fallback.

**Gate:** characterization tests and `SinglePageForm.golden` snapshot unchanged; classic E2E
features (`form-viewer-multipage*`, `conditional-logic*`, `form-viewer-device-draft`, `embed`)
green.

### Phase 1: card mode core (≈6 days)

1. `CardRenderer` (`packages/ui/src/renderers/cards/`): stage, anatomy (§3.2), footer, progress,
   transitions, focus and announcements, Enter and ⌘+Enter, OK/Skip/Submit/Continue, the
   validation sweep, response-copy checkbox and submit error on the last card.
2. The `PageRenderer` switch through `resolvePageMode`; EDIT stays classic.
3. Viewer: resume by step key; drafts and device drafts verified.
4. Builder: Design-drawer toggle behind the flag; preview deep-link to the selected field.
5. Tests:
   - component tests for derivation, merge, sweep and resume;
   - an axe a11y test (like `FormViewer.a11y.test.tsx`);
   - E2E via the `e2e-test-writer` agent:
     - `card-mode-basic`;
     - `card-mode-logic` (reveal, hide current, skip, require-later jump);
     - `card-mode-resume`;
     - `card-mode-switch-roundtrip`.

**Gate:** dogfood on internal forms.

### Phase 2: polish (≈5 days)

1. Auto-advance with the rules in §3.3, plus hotkeys and badges.
2. Embed stable height and the `visualViewport` keyboard handling.
3. Canvas numbering and tags, the create-wizard option, template support.
4. Bump the published `@dculus/form-renderer` minor version and add a card-mode test there.
5. Tests: `card-mode-keyboard`, `card-mode-embed`, mobile viewport runs.

**Gate:** beta orgs, then GA; remove the flag one release later.

### Phase 3: optional, demand-driven

- `layout.cards` owner options (auto-advance off, question numbers, progress style).
- Question-list panel.
- A "skip to question" logic action.
- Per-card drop-off analytics.
- An AI editor mode switch.
- A dedicated full-bleed conversational layout.

## 5a. Implementation tracker

One PR per phase. Within a phase, independent tasks run in parallel (separate worktrees) and are
integrated on the phase branch, reviewed, then merged to `main`.

| Task | Phase | Depends on | Scope |
|---|---|---|---|
| P0-T1 Characterization tests | 0 | — | Pin classic `PageRenderer` behaviour (`packages/ui`, `apps/form-viewer` tests only) |
| P0-T2 `formFlow.ts` core | 0 | — | Pure step builder, reconcile, resume, progress, sweep, with unit tests (`packages/types`) |
| P0-T3 Field-scoped store writes | 0 | — | `mergePageResponses`, opt-in `scopeFieldIds` (`packages/ui` store, hooks, `SinglePageForm`) |
| P0-T4 Mode model | 0 | — | `PageModeType.CARDS`, zod enum, `resolvePageMode`, `PreviewTab` fallback fix |
| P0-T5 Shared hooks + classic migration | 0 | T1–T4 | `useFormFlow`, `useFormCompletion`; `PageRenderer` onto them, characterization tests unchanged |
| P1-T1 `CardRenderer` | 1 | P0 | §3.2–3.5 |
| P1-T2 Viewer resume + EDIT classic | 1 | P0 | §3.6, D6 |
| P1-T3 Builder toggle behind flag (en/ta) + preview deep-link | 1 | P0 | §4 |
| P1-T4 Tests: a11y, payload parity, E2E | 1 | P1-T1..T3 | §5 Phase 1 |
| P2-T1 Auto-advance, hotkeys, option badges | 2 | P1 | §3.3 |
| P2-T2 Embed stable stage height + `visualViewport` keyboard handling | 2 | P1 | §3.3, §3.7 |
| P2-T3 Builder polish: canvas question numbers, create-wizard option, template support (en/ta) | 2 | P1 | §4 |
| P2-T4 `@dculus/form-renderer` minor bump + card-mode test | 2 | P2-T1, P2-T2 | §5 Phase 2 |

| P3-T1 Owner options `layout.cards` (auto-advance, question numbers, progress style) + AI editor mode switch | 3 | P2 | D5, §3.3, §3.5 |
| P3-T2 Per-card drop-off analytics (furthest card reached per view session, funnel in Analytics) | 3 | P2 | §6a |
| P3-T3 "Skip to question" logic action (cards: jump to the card; classic: jump to its page) | 3 | P2 | §3.1 |
| P3-T4 Question-list panel (respondent jumps between answered questions) — done: owner option `layout.cards.showQuestionList` (default off); inline panel in the card footer, may jump to any card up to the first invalid one | 3 | P3-T1 | — |
| P3-T5 Full-bleed conversational layout (done: `layout.cards.presentation` `card`/`fullscreen`; fullscreen drops the panel in L1–L5/L7–L9, L6 shows just the stage; background full-bleed behind a veil, 720px column, larger type, `min-h-dvh` standalone, embeds keep the stable stage height) | 3 | P3-T1 | — |

P3-T5's `card`/`fullscreen` option has since been removed in v2: card forms are always full screen
(§0).

Status: all phases done. Phase 0 merged (#539). Phase 1 merged (#540). Phase 2 merged (#541).
Phase 3: owner options, drop-off analytics and skip-to-question (#542), card builder with the
Pages/Cards switch (#543), question list, full-screen presentation, outline card numbers and the
form style choice when starting from a template (this phase's last PR). Builder flag
`VITE_ENABLE_CARD_FORMS` is on in dev; set in the prod config, taking effect with the next release.

Follow-ups outside card mode:
- Design drawer layout edits made while the collaboration connection is down are applied locally
  but not written to Y.js, so they revert on reconnect. This affects every drawer control, not
  only Form style. Fix once for the whole drawer: disable with feedback, or queue the write.

## 6. Backwards-compatibility guarantees (checklist for review)

- [ ] No Prisma migration; no new Y.js key; Hocuspocus untouched.
- [ ] `pageMode` absent or unknown → classic, via `resolvePageMode` only.
- [ ] The classic path is migrated onto the core with characterization tests unchanged.
- [ ] Store replace semantics unchanged unless `scopeFieldIds` is passed.
- [ ] The submit payload is identical between modes for the same answers (asserted in tests).
- [ ] Old drafts (page id) resume correctly in card mode, and card drafts (step key) resume in
      classic.
- [ ] An older cached viewer bundle that meets a `'cards'` form renders classic, without
      crashing.
- [ ] EDIT modes always classic.

## 6a. Feature compatibility (verified against code, 2026-12-11)

Why it holds: card mode changes only the browser view. Answers stay in the same store, keyed
by the **real** page id (D3). Every viewer path reads the whole store
(`pendingAnswers.ts`, `prefill.ts`, drafts, `useFormCompletion`). The backend never reads
presentation: `pageMode` appears there only as a default in `formService.ts` and
`responseEditTrackingService.ts`. So the submitted payload is byte-identical to classic.

| Area | Status in card mode |
|---|---|
| Responses list, filters, export (CSV/Excel + plugin columns), edit history, field analytics, live results | Unchanged: same payload |
| Automations, webhooks, email notifications, Google Sheets, quiz grading, PDF templates, response-copy email, thank-you mentions | Unchanged: server-side, triggered on submit |
| Submission limits, one-response-per-respondent, sign-in gate, bot protection, offline retry, double-submit guard | Unchanged: the viewer shell around the renderer |
| Conditional logic (show/hide field and page, skipToPage, require/unrequire) | Works. `useConditionalVisibility` reads the live store; the card sequence is rebuilt from it (§3.1); require-later is covered by the sweep (§3.4) |
| Answer recall / piping | Works. `RecallText` subscribes to the live store, so later cards show earlier answers |
| URL prefill, hidden fields | Works. Seeded into the store by real page id; hidden fields never become cards |
| File upload (upload-on-pick), signature | Works. Same field components; submit still waits for pending uploads |
| Save-and-resume drafts, device drafts | Works, with the step-key resume (§3.6) |
| View / submission analytics, completion time | Works. Recorded on load and on submit as today |
| Response edit (admin) and "edit my response" | Classic by design (D6) |
| Per-question drop-off analytics | New capability, Phase 3 |

Enforced by a Phase 1 test: the same answers submitted in classic and in card mode must
produce an identical payload.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Refactoring classic regresses live forms | Characterization tests before the refactor; the golden snapshot; the full classic E2E suite as the Phase 0 gate |
| Field-scoped merge drops or duplicates answers | Opt-in prop; unit tests; an E2E answering two fields of one section on separate cards, going back, editing, submitting, and comparing payloads |
| Logic reveals or hides questions around the current card | Key-based `reconcileStep` (same algorithm as pages today), unit-tested |
| A skipped question becomes required later | `firstInvalidStep` sweep + jump |
| Auto-advance hurts keyboard or screen-reader users | Pointer and hotkey only; never on arrow keys; never on the last card; visible OK always available |
| Mobile focus and keyboard jank | No input autofocus on touch; `visualViewport`; no wheel or swipe hijack; real-device check every phase |
| Embed jitter | Stable stage height |
