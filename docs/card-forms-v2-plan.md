# Card forms v2: build plan

Branch `feat/card-forms-fullscreen`. Builds on `docs/card-forms-strategy.md` (same data model,
same flow engine). Mockup approved by the owner on 2026-12-11.

## 1. Outcome

- A **Card form** fills the screen like Typeform and keeps all nine layouts.
- A **Classic form** is unchanged.
- The owner can switch between them at any time. Fields, logic, quiz, theme and responses are shared.
- The builder for card forms edits directly on a canvas that looks like the live form.
- Create screen asks, on one page: Form or Quiz, Card or Classic, then AI / Template / Blank.
- UI naming: "Card form" and "Classic form".

## 2. Hard rules

1. Classic (`pageMode` absent/`multipage`) renders byte-for-byte as before: viewer, builder, embeds.
2. No Prisma migration, no new Y.js key, no new field settings.
3. `RendererMode.EDIT` (admin edit, "edit my response") stays classic.
4. Every form-app string is in en and ta.
5. `layout.cards.presentation` stays accepted in stored data and by zod, but is ignored:
   card forms are always full screen. No data rewrite.

## 3. Business cases and decisions

| # | Case | Decision |
|---|---|---|
| B1 | Existing card forms saved as boxed (or with no option) | They become full screen. **Release gate:** count published card forms in production first; if real customers have them, tell them before release. |
| B2 | Switch Card ↔ Classic with live responses or drafts | Only `layout.pageMode` changes. Existing resume logic maps page ids and step keys both ways. |
| B3 | Layout with no background image/video | The image area shows the layout's existing fallback (`HeroMedia`). Never an empty or broken panel. |
| B4 | Phone / narrow container (< 560px, measured on the layout root) | Side images become a short band above the question; L3 and L8 keep the image behind. No horizontal scroll. |
| B5 | Tall card (matrix, address, long choices, grid) | Question side scrolls; image side stays still. First and last rows reachable. |
| B6 | Embeds (auto-height, popup, full screen) | Auto-height keeps the stable stage height (≥560px floor). No focus stealing on first load. |
| B7 | Autofocus | After the respondent presses Start (a user gesture) on a fine-pointer device, focus the first control. Never on first page load (L9, resume, embed first render). Never pops the keyboard on touch. |
| B8 | Hero (L8) text contrast | Dark tint over the image with the dark colour scheme applied to the stage, so fields are readable. A brand surface colour from design tokens or an owner custom background colour wins. |
| B9 | Dark theme, custom text colour, brand kit tokens, logo | Keep working on all card screens. |
| B10 | Welcome screen info line | Card forms show "N questions · about M min" under Start. Hidden when the form has conditional rules (count would lie) or has no questions. M = ceil(N × 20s / 60). |
| B11 | Thank-you, quiz result, response-copy notice, result link, "submit another" | Same layout composition, edge to edge; long quiz reviews scroll from the top. |
| B12 | Sign-in prompt bar, draft notice, offline notice, powered-by | Stay where the viewer puts them; the card stage takes the remaining height. |
| B13 | Closed / limit reached / password or sign-in gate screens | Viewer shell, unchanged. |
| B14 | Published `@dculus/form-renderer` package | Gets the same renderer; its tests stay green. No new required props. |
| B15 | Renaming a choice inline in the builder | Must behave exactly like renaming in the settings panel (quiz answer key, conditions, defaults). Reuse that code path; never write options around it. |
| B16 | Inline edit while the settings panel is open | Neither may overwrite the other with stale values. Both reflect the latest value. |
| B17 | Viewer (read-only) role, disconnected state | Inline inputs are read-only, same permission checks as today. |
| B18 | Real-time collaboration | A remote edit updates an inline input without moving the local caret or losing keystrokes. |
| B19 | Empty form / empty page / hidden field / statement card | Builder shows a clear card with "Add content"; hidden fields keep their tag. |
| B20 | `VITE_ENABLE_CARD_FORMS` off | No Card/Classic choice anywhere; existing card forms still render and edit. |
| B21 | Quiz + Template | Template list limited to quiz templates; the created form is a working quiz (`settings.quiz`). If a template cannot be made a quiz, don't offer it. |
| B22 | Quiz + Card + "after review" release | Same rules as today. |
| B23 | AI "switch style" editor tool | Stops offering `presentation`. |

## 4. Work packages

Shared working tree. Each package owns its files; nobody edits another package's files.
Nobody runs git commands that change state.

### WP-A Live card form (wave 1)
Owns: `packages/ui/**`, `packages/types/**`, `apps/form-viewer/**`, `packages/form-renderer/**`,
`apps/backend/src/lib/aiFormEditTools.ts` and its test.
- `resolveCardOptions().presentation` always `fullscreen`.
- One shared `CardStage` (layout code → media/content composition, desktop and narrow) used by
  welcome, question and thank-you screens of all nine layouts in card mode.
  L1 image left + overlapping panel · L2 image right 55% · L3 full-bleed + centred panel ·
  L4 narrow rail left · L5 half/half · L6 banner top · L7, L9 no image · L8 full-bleed dark tint.
  Exported from `@dculus/ui` so the builder can use it.
- Control styling for card mode: large underlined text inputs, large choice rows with letter
  badges (radio and checkbox), larger rating/yes-no targets; corner arrows; top progress bar
  (respect `progressStyle`); autofocus after Start (B7); welcome info line (B10).
- Tests: update/extend unit tests for B1, B3, B4, B6, B7, B8, B10 and classic-unchanged.

### WP-C Create screen and naming (wave 1)
Owns: `apps/form-app/src/pages/CreateFormWizard.tsx`, `components/wizard/**`,
`locales/{en,ta}/createFormWizard.json`, related tests.
- Choice step: three sections on one page; Form + Card preselected; flag off hides section 2.
- Quiz can start from AI, template (B21) or blank. Existing quiz details step kept.
- Appearance step for card forms keeps layout + background. No duplicate style picker.
- Card/Classic wording. Keep existing `data-testid`s used by E2E where the element survives.

### WP-B Card builder (wave 2, after WP-A)
Owns: `apps/form-app/src/components/form-builder/**`, `utils/builderCards.ts`,
`locales/{en,ta}/*` for builder namespaces, `store/**` only if needed.
- Card canvas renders inside `CardStage`, so it matches the live form.
- Inline editing of question title, description and choices (B15–B18).
- Card mode: field palette replaced by an "Add content" dialog (grouped, searchable). Classic keeps
  the palette. Question list stays on the left, settings on the right.
- Toolbar switch labelled Card / Classic. Design drawer: remove the Card/Full-screen control,
  rename the style choice. Layout stays selectable in the Style drawer.

### WP-D Tests, docs, verification (wave 3)
Owns: `test/e2e/**`, `docs/**`. E2E for card forms updated; `docs/card-forms-strategy.md` and
`TRACKING_PLAN.md` updated. Full unit tests, type-check, build.

## 5. Done means

- `pnpm type-check`, `pnpm build`, unit tests pass; card and classic E2E features pass.
- Checked in a real browser: L2, L8, L7 and one classic form; builder; create screen; phone width.
- Classic screenshots look as before.

## 6. Not in this round

Shuffle / "Other" option, media per question, lead scoring, outcome quizzes.
