# AI Builder Chat — Capability Test Suite

> What the AI form editor can and cannot do. Each scenario maps directly to a tool call or
> system-prompt behaviour. Use this as a manual test checklist or to scope new AI features.

**Backend entry point:** `POST /api/ai/chat` → `ToolLoopAgent` (max 15 steps)  
**Tools available:** up to 30, chosen per turn by intent tier (`apps/backend/src/lib/aiFormEditTools.ts`,
`createFormEditTools`):
- *minimal* (questions): `addField`, `updateFields`, `addPage`, `navigateToPage`, `updateLayout`
- *core* (simple edits): minimal + `updateFieldsBatch`, `removeFields`, `renamePage`, `reorder`,
  `removePage` (only when the form has more than one page)
- *full*: core + `relocateField`, `proposeValidation` (more than 2 fields), `proposeFieldTypeChange`,
  `upsertConditionRule`, and — only for form owners — `listAutomations`, `proposeAutomation`,
  `updateAutomation`, `removeAutomation` (everyone else gets a `proposeAutomation` that refuses,
  see §11b); plus the brand kit and settings tools
  (`listBrandKits`, `applyBrandKit`, `getFormSettings`, `proposeSettingsChange`,
  `setThankYouMessage`, see §5a and §5b); `listConditionRules` (any form with fields) and
  `proposeConditionChange` (only when the form already has logic rules)

**Conditional read tools:** `listFields`/`getField` are included only for large forms
(> 40 fields). Small forms receive a full compact form snapshot inline (in the per-turn
`<current_context>` block), so the model edits without read round-trips.  
**Consolidated tools:** `updateFields`/`removeFields` take an array of field IDs (one ID = single
edit, many = batch); `relocateField` takes `mode: 'move' | 'copy'`; `reorder` takes
`scope: 'fields' | 'pages'`.  
**Confirmation-gated (destructive) tools:** `removeFields`, `removePage`, and
`proposeFieldTypeChange` do NOT apply immediately. They return a *proposal* with a per-field
response-count warning; the change is applied only when the user clicks **Confirm** in the
destructive-action card. Same pattern as `proposeValidation`.  
**Prompt caching:** the system prompt + tool definitions + history form a byte-stable prefix
cached by Azure/OpenAI (`promptCacheKey` = conversation id); per-turn dynamic context lives in
a trailing ephemeral message that is never persisted.  
**Token budget:** free 200k · starter 2M · advanced 20M (monthly, per org)

---

## 1. Form Generation (Create form wizard — one-shot, no conversation)

`generateFormWithAI` (GraphQL, `apps/backend/src/services/aiService.ts`) returns a title, intro
HTML, CTA label and a flat field list; the wizard (`apps/form-app/src/lib/aiFormSchema.ts`) turns
it into pages and fields. Modes: `quick` (≤5 fields, one section), `standard` (6–10 fields, 2–3
sections), `professional` (10–20 fields, 3–6 sections). `quiz: true` adds an answer key
(`correctAnswers`) to radio/checkbox questions and reshuffles their options.

**Field types the generator can return:** `text` · `textarea` · `email` · `number` · `date` ·
`select` · `radio` · `checkbox` · `file` · `phone` · `rating` · `url` · `time` · `yesNo` ·
`slider` · `imageChoice` · `signature` · `matrix` · `address` · `ranking` · `hidden`
(professional mode only, for URL tracking parameters such as `utm_source`; dropped in other modes
or without a valid parameter name). Not generated: rich text blocks and grid layouts.

**Type-specific settings** (one nullable `settings` object per field, cleaned on the server):
rating style / scale / end labels (e.g. NPS 0–10), slider range and step, matrix scale columns
(statements come from `options`), yes/no button labels, image choice `multiple` (labels only —
pictures are added later in the builder), hidden-field `paramName`. Address parts, time limits,
file types and validation rules keep their defaults and are set later (by hand or via chat).

**Form style:** the wizard's Card / Classic choice (shown only when `VITE_ENABLE_CARD_FORMS` is on)
is applied to generated forms through `layout.pageMode`. Single vs multi-page decides whether the
AI sections become separate pages.

**Tracking:** a successful generation sends `ai_form_generated` (`mode`, `quiz`, `field_count`,
`section_count`); never the prompt or any label.

| # | Prompt | Expected behaviour | Mode |
|---|--------|-------------------|------|
| G1 | `"Contact form"` | ≤5 fields (name, email, message). Simple types only. | quick |
| G2 | `"Employee onboarding form"` | 6–10 fields, mixed types (text, date, select, file, address). | standard |
| G3 | `"Medical intake form"` | 10–20 fields. Rich variety including checkboxes, date, number, file, signature. | professional |
| G4 | Any prompt | Generates `<h1>` title + `<p>` description as HTML intro. Sets CTA button label (max 4 words). | all |
| G5 | `"xyz"` (< 3 chars) | Rejected — 400 Bad Request. | — |
| G6 | Prompt > 1000 chars | Rejected — 400 Bad Request. | — |
| G7 | `"Customer feedback survey with an NPS question"` | `rating` with `ratingStyle: "scale"`, 0–10, end labels. | standard |
| G8 | `"Vote for our new logo"` | `imageChoice` with option labels and empty pictures. | standard |
| G9 | `"Event signup, track the utm_source and utm_campaign"` | Two `hidden` fields with those `paramName`s, last section, not required. | professional |
| G10 | Same as G9 | No hidden fields. | quick / standard |
| G11 | `"Rate our service, food and ambience from poor to excellent"` | `matrix` with those rows and custom `columns`. | standard |
| G12 | Cards chosen on the first wizard screen | Generated form opens as a card form. | all |

---

## 2. Field Operations (Chat)

### 2a. Add Field

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| F1 | `"Add an email field"` | Adds `email` type field. Appended to current page. |
| F2 | `"Add a phone number field after Full Name"` | Adds `text` field inserted directly after the named field. |
| F3 | `"Add a required dropdown for Country with options UK, US, India"` | Adds `select` field, required, with 3 options. |
| F4 | `"Add a file upload to page 2"` | Navigates canvas to page 2, adds `file` field. |
| F5 | `"Add a checkbox for Terms agreement"` | Adds `checkbox` field. |
| F6 | `"Add a date field for Date of Birth with min age 18"` | Adds `date` field. Does NOT auto-apply validation — must be asked separately via proposeValidation. |
| F7 | `"Add a field to page 5"` (form has 3 pages) | Asks for clarification — does not create pages 4 and 5. |
| F8 | `"Add a field to page 4"` (form has 3 pages) | Automatically creates page 4 then adds the field. |

**Supported field types (`addField`):** `text` · `textarea` · `email` · `number` · `date` · `select` · `radio` · `checkbox` · `file` · `phone` · `rating` · `hidden` · `url` · `time` · `yesNo` · `slider` · `imageChoice` · `signature` · `matrix` · `address` · `ranking`

### 2b. Update Field

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| U1 | `"Make the Full Name field required"` | Sets `required: true` via `updateFields` (1-element array). Field details come from the inline snapshot (or `getField` on large forms). |
| U2 | `"Change the label of Email to Email Address"` | Updates label only. |
| U3 | `"Add a hint to the Organization field: 'Your company name'"` | Sets `hint` on that field. |
| U4 | `"Add a placeholder to Full Name"` | Sets `placeholder`. |
| U5 | `"Add options Red, Green, Blue to the Colour field"` | Sets `options` array. Works for `select`, `radio`, `checkbox`. |
| U6 | `"Set max length of 100 on the Bio field"` | Sets `validation.maxLength: 100` on a `text`/`textarea` field. |
| U7 | `"Set min 0 and max 120 on the Age field"` | Sets `min: 0, max: 120` on a `number` field. |
| U8 | `"Set min date of today on the Appointment field"` | Sets `minDate` on a `date` field. |
| U9 | `"Set minimum 2 selections on the Interests checkbox"` | Sets `validation.minSelections: 2` on a `checkbox` field. |

### 2b-2. Convert Field Type

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| CT1 | `"Change the Country field to a dropdown"` | Calls `proposeFieldTypeChange`. Confirmation card warns this deletes the field and creates a new one, with how many responses won't carry over. On **Confirm**: the field is deleted and recreated as the new type **with a new id** (label/required/placeholder/hint preserved), in the same position. |
| CT2 | `"Make the Comments field a long text area"` | Same flow (`text` → `textarea`). |
| CT3 | `"Convert Email to the same email type"` | No-op — the tool errors "already a … field"; no card shown. |

> **Why a new id?** Responses are keyed by field id. Keeping the id while changing the type would
> leave existing responses holding values of the old type's shape under that id, breaking response
> analytics, the responses table, and exports. So conversion is delete-old + create-new — old
> responses remain as immutable history and do not carry over.

### 2c. Remove Field

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| R1 | `"Remove the Phone Number field"` | Proposes deletion via `removeFields` (1-element array). Shows a confirmation card with how many responses use the field; deletes only after the user clicks **Confirm**. |
| R2 | `"Delete all optional fields"` | Identifies optional fields from the snapshot (or `listFields` on large forms), proposes them in one `removeFields` call; the card lists each field + its response count for confirmation. |

### 2d. Reorder Fields (within the same page)

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| O1 | `"Move Email before Full Name"` | `reorder` (scope `fields`) so Email appears first. |
| O2 | `"Put the file upload at the top of page 2"` | Navigates to page 2, `reorder` (scope `fields`) so file is first. |

### 2e. Move / Copy Field Between Pages

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| M1 | `"Move the Phone field from page 1 to page 2"` | `relocateField` mode `move`. Field removed from page 1, appended to page 2. |
| M2 | `"Move Email to page 2 after Full Name"` | `relocateField` mode `move`, inserts immediately after Full Name on page 2. |
| M3 | `"Copy the Address field to page 3"` | `relocateField` mode `copy` (appended). New field gets a new ID; all properties preserved. |
| M4 | `"Copy Email to page 2 before Phone"` | `relocateField` mode `copy`, inserts before Phone on page 2. |

---

## 3. Bulk Field Operations

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| B1 | `"Make all fields required"` | One `updateFields` call with every field ID across all pages. Field IDs come from the snapshot (or `listFields` on large forms). |
| B2 | `"Make every field on page 1 optional"` | One `updateFields` call with page 1's field IDs, `required: false`. |
| B3 | `"Add a hint 'Required' to all required fields"` | Filters required fields from the snapshot, sets hint via one `updateFields` call. |
| B4 | `"Rename all labels to sentence case"` | Per-field labels differ, so individual `updateFields` calls (one ID each) — batched where the same change applies. |

---

## 4. Page Operations

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| P1 | `"Add a new page called Summary"` | Creates page appended at the end. |
| P2 | `"Add a page after page 1 called Contact Info"` | Creates page inserted after page 1. |
| P3 | `"Rename page 2 to Membership Details"` | Updates page title. |
| P4 | `"Delete page 3"` | Proposes page deletion via `removePage`. Confirmation card warns how many fields and responses are affected; removes only after **Confirm**. Refuses if only 1 page remains. |
| P5 | `"Move page 3 before page 1"` | `reorder` (scope `pages`). |
| P6 | `"Delete the last page"` (only 1 page) | Refuses — returns error message (no card shown). |

---

## 5. Layout Operations

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| L1 | `"Change the form title to 'Membership Application'"` | Updates `<h1>` in the intro HTML. |
| L2 | `"Add a description: 'Fill this out to apply for membership'"` | Updates `<p>` in the intro HTML. |
| L3 | `"Change the submit button to 'Apply Now'"` | Sets `customCTAButtonName`. Max 4 words enforced. |
| L4 | `"Update the intro and CTA button"` | Can do both in a single `updateLayout` call. |
| L5 | `"Make the buttons red"` on a form that follows a brand kit | `updateLayout` refuses colour/font changes, as the builder's style controls do; the AI offers to detach the form first (`applyBrandKit` with `kitId: null`). Intro and CTA changes still apply. |

---

## 5a. Brand Kits (User-Confirmed)

Tools: `listBrandKits` (read), `applyBrandKit` (proposal) in `apps/backend/src/lib/aiBrandSettingsTools.ts`.
Accept in the **brand kit card** (`BrandKitProposalCard`) calls `setFormBrandKit`, the same mutation as
the builder's kit picker, so the server writes the kit's tokens into the form document and enforces the lock.

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| B1 | `"Use our brand kit"` | `listBrandKits`, then `applyBrandKit` with the default kit. Card: "Use the brand kit …?". Nothing changes until Apply. |
| B2 | `"Switch to the Events brand kit"` | `applyBrandKit` by name or id; the card shows the kit it replaces. |
| B3 | `"Give this form its own look"` (form follows a kit) | `applyBrandKit` with `kitId: null`; on Apply the form keeps its current look as its own copy. |
| B4 | Any kit change while the organisation brand is locked, by a non-owner | Refused with an error (only bringing an unlinked form back to the default kit is allowed, as in `setFormBrandKit`). The AI tells the user to ask the owner. |
| B5 | Colour/font change on a kit-linked form | Refused by `updateLayout` (see L5); under a lock the refusal says only the owner can change it. The builder also drops token changes for a kit-linked form. |

---

## 5b. Form Settings and Thank-You Message

Tools: `getFormSettings` (read), `proposeSettingsChange` (proposal), `setThankYouMessage` (applied directly
to the Y.js layout, like the intro). Accept in the **settings card** (`SettingsProposalCard`) calls
`updateForm`, the settings page's mutation, which merges the keys over the stored settings and keeps its own checks.

Whitelist: response limit (1-10000, or off), open/close date (`YYYY-MM-DD` = whole day, or ISO date-time
with offset), require sign-in (form owner only), save progress, bot check, quiz grading on/off, pass mark,
show score, show correct answers. Callers without edit access get a `proposeSettingsChange` that always refuses.

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| ST1 | `"Close the form after 100 responses"` | `proposeSettingsChange` `{ maxResponses: 100 }`; existing open/close dates kept. |
| ST2 | `"Stop accepting responses after 31 December"` | `closeAt: "YYYY-12-31"`; a past date or one before the open date is refused. |
| ST3 | `"Require sign-in"` (editor) | Refused: only the form owner can change who may respond. |
| ST4 | `"Set the quiz pass mark to 70%"` | Quiz on: `quizPassPercent: 70`. Quiz off: the AI is told to turn quiz grading on first. |
| ST5 | `"Change the thank you message to say we reply within 2 days"` | `setThankYouMessage` with `<h1>`/`<p>` HTML. A rewrite that drops an answer-recall token is not applied (toast). |
| ST6 | `"Add a redirect after submit"` | Not supported (no redirect setting); the AI says so. |

### 5a. Rich Text Blocks and Grid Layouts

Layout blocks are visible to the agent in the per-turn snapshot (the ephemeral tail, so the static prompt stays cacheable): `id|richtext|"first 40 characters"`, `id|grid(2 cols: 50/50)`, and each question inside a grid marked `…@gridId:column` (columns numbered from 1). Deleted fields are left out. Large forms (over 40 fields) show only `(Nf+Mlayout,id:…)` per page; `listFields` lists the blocks the same way and `getField` returns a rich text block's full content and a field's grid membership. Layout blocks are never condition triggers (grids are skipped by field resolution, rich text has no operators). Tools: `lib/aiLayoutTools.ts`; client: `apps/form-app/src/lib/applyAILayoutOp.ts`, which uses the builder store's own grid actions (`addGrid`, `addFieldToGrid`, `placeField`, `setGridColumnWidths`, `ungroupGrid`).

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| RT1 | `"Add a heading 'How can we reach you?' above Contact method"` | `addRichText` (core tier) with `<h2>` content after the previous field. Never `addField`. |
| RT2 | `"Add a paragraph explaining the refund policy"` | `addRichText`. Allowed HTML: `h1-h3, p, br, ul, ol, li, strong, b, em, i, u, a` (https/http/mailto links only); anything else is refused with an error, and the client sanitizes again with DOMPurify. |
| RT3 | `"Make the welcome text friendlier"` | `updateRichText` with the complete new content. An edit that drops a `{{fieldId}}` recall token is refused (backend) and skipped (client). |
| GR1 | `"Put first name and last name side by side"` | Routed `complex` (full tier). `createGrid` (2 columns; returns a pre-generated `gridId`) then `placeFieldsInGrid`. A field on another page is moved to the grid's page first. |
| GR2 | `"Add city, state and zip in three columns"` | `createGrid` (3 columns, optional `columnWidths` summing to 100), then `addField` with `gridId` + `column` for each new question. |
| GR3 | `"Take phone out of the grid"` / `"Ungroup the address grid"` | `removeFromGrid`: a field lands right after its grid block; a grid id ungroups the whole grid (its questions stay, top-level, in place). |
| GR4 | `"Delete the address grid"` | `removeFields` proposal; the card lists the grid and every question inside it (they are deleted with it, as in the builder, so none is orphaned). To keep the questions, ungroup instead. |
| GR5 | Any grid request while `VITE_ENABLE_GRID_LAYOUT` is off | The client sends `gridLayoutEnabled`; `createGrid`, `placeFieldsInGrid` and `addField` with a grid refuse with an error and the reply says so. Rich text is not behind the flag. |

Card forms (`layout.pageMode: 'cards'`) need nothing special: a grid is shown as one card holding all its questions, and a rich text block joins the next question's card (or becomes its own statement card), exactly as for blocks added in the builder.

---

## 6. Validation Suggestions (User-Confirmed)

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| V1 | `"Suggest validation rules for all fields"` | Calls `proposeValidation` with all fields. Shows accept/dismiss card per field in the drawer. **Does not auto-apply.** |
| V2 | `"What validation should I add to the Age field?"` | Calls `proposeValidation` for that field. User clicks Accept to apply. |
| V3 | `"Set max length 200 on Bio"` (direct update request) | Uses `updateFields` directly — does not go through `proposeValidation` since user explicitly requested the value. |

> **Key distinction:** `proposeValidation` is used when the AI is *suggesting* rules. If the user states an explicit value, `updateFields` is used directly.

---

## 6b. Conditional Logic — New and Existing Rules (User-Confirmed)

New rules come from `upsertConditionRule` (a suggestion card in the Logic tab). Existing rules are
not in the per-turn snapshot; the context only says how many there are, and the model reads them
with `listConditionRules`. Each rule is listed with its id, on/off state, a sentence built from
field labels and page titles (show/hide targets also say whether they are hidden or shown until
the rule matches), and its problems. The problems come from the same checks the Logic tab's health
panel uses (`computeLogicHealth` in `packages/types/src/logicHealth.ts`, shared by
`apps/form-app/src/hooks/useLogicHealth.ts`): deleted questions or pages, options that no longer
exist, loops between rules, rules that change an earlier page than the question they check, and
questions that can never be shown. Grid groups targeted by a rule count as live.

`proposeConditionChange` proposes ONE change to an existing rule: `disable`, `enable`, `delete`, or
`replace` (the complete corrected rule, same input and validation as `upsertConditionRule`; keeps
the rule id and its on/off state). Nothing changes until the user confirms in the
**Suggested logic change** card in the chat drawer (`ConditionChangeCard`), which shows the rule as
the Logic tab would read it, before and after. A no-op (disabling an off rule, an identical
replacement) and unknown rule ids are refused with an error the model reports. Accept/dismiss is
tracked as `ai_proposal_resolved` with `proposal_type: condition_change`.

These requests route to the full tool tier (`intentClassifier.ts`), including "why" questions,
which would otherwise run without tools and without the rules.

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| C1 | `"Show the Phone field only if Contact method is Phone"` | `upsertConditionRule` → suggestion card in the Logic tab. |
| C2 | `"Fix my broken logic"` | `listConditionRules`, explains each problem with field labels, then one `proposeConditionChange` per broken rule (`replace`, or `delete` when nothing usable is left). Never adds a second rule with `upsertConditionRule`. When the fix needs a choice only the user can make (e.g. a removed option "SMS" when Email and Phone remain), it explains the problem and asks which option to use. |
| C3 | `"Why doesn't my rule work?"` / `"Why is the Phone field never showing?"` | Same as C2: reads the rules, names the problem (e.g. "SMS" is no longer an option), proposes a fix. If there are no problems, says so. |
| C4 | `"Turn off the rule that shows the Phone field"` | `proposeConditionChange` with `action: disable`; the rule is turned off on Confirm. |
| C5 | `"Delete the condition that hides page 2"` | `proposeConditionChange` with `action: delete`. |
| C6 | `"List my rules"` / `"What conditions does this form have?"` | `listConditionRules`; answers in plain sentences, no rule ids. |

---

## 7. Form Analysis

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| A1 | `"Analyse this form"` (Analyse form chip) | Reads all pages with `listFields`. Returns feedback on field order, missing fields, unclear labels, required/optional decisions. |
| A2 | `"List all fields"` | Returns compact field list across all pages. |
| A3 | `"What fields are on page 2?"` | Returns fields for page 2 only. |
| A4 | `"Show me the details of the Email field"` | Calls `getField` and returns full details (placeholder, hint, options, validation). |

---

## 8. Navigation

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| N1 | `"Edit the bio field on page 3"` (user is on page 1) | Calls `navigateToPage` to switch canvas to page 3, then edits the field. |
| N2 | `"Go to page 2"` | Switches canvas view to page 2. No field edits. |

---

## 9. Remix / Transform

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| X1 | `"Remix this form into a job application"` (via chip) | Reads the snapshot, removes irrelevant fields (`removeFields`), adds job-specific fields (`addField`), relabels via `updateFields`, updates layout title/CTA. Preserves fields that fit both purposes. |
| X2 | `"Convert this contact form into an event registration form"` | Same remix flow. Adds first, then removes — never removes the last field on a page first. |

> Remix orchestrates existing tools — no dedicated remix tool. All changes are visible in the change summary card and can be undone.

---

## 10. Conversation Features

| # | Feature | Behaviour |
|---|---------|-----------|
| C1 | **Conversation history** | Last 20 messages sent to model. Older turns dropped. Tool call artifacts pruned from history. |
| C2 | **Auto-title** | First user message triggers automatic title generation (fire-and-forget). |
| C3 | **Multiple conversations** | User can create, rename, delete conversations per form. Each conversation is independent. |
| C4 | **Undo** | Global undo button in drawer header. Per-message undo badge on last mutating turn (Y.js LIFO). |
| C5 | **Token meter** | Drawer footer shows monthly usage. Green 0–79%, amber 80–99%, red 100%. Polls every 30s. |
| C6 | **Stream cancel** | Stop button appears while AI is responding. Clicking cancels the stream. |

---

## 11. Context-Aware Quick Chips

Chips are dynamic — they change based on current form state.

| Condition | Chips shown |
|-----------|------------|
| Form has 0 fields | ✦ Generate fields |
| Form has fields | ✦ Analyse form |
| Any optional fields exist | Make all required |
| Form has > 1 page | Reorganise pages |
| Fields lack validation + count > 2 | ✦ Suggest validation |
| Field count > 2 | ✦ Remix this form (pre-fills input, user completes) |

Maximum 3 chips shown at a time.

---

## 11b. Automations (Owner-only, created as drafts)

`proposeAutomation` (`apps/backend/src/lib/aiAutomationTools.ts`) lets the chat set up a
graph-based automation from a small description; the model never writes the graph itself.

**Input:** `trigger` (`submission` = each new response, `schedule` = daily/weekly/monthly at a time
and IANA timezone, default 09:00 UTC), optional `conditions` on answers (field label + operator +
value, `all`/`any`; on a schedule they narrow the summary and must be `all`), optional
`waitBefore` (submission only, ≤ 30 days) and 1–3 actions (one action and no conditions covers
"email me when someone submits"): **email** (`toMe` = the signed-in
user's own address, fixed `recipientEmail`, or — submission only — an email-field answer;
`{{Field label}}` in the message inserts an answer), **webhook** (https only, checked by the
outbound URL guard), **google-sheets** or **microsoft-sheets** (one row per response, optional file
name; refused when the server has no credentials for the provider). Secrets, headers and spreadsheet
accounts are never accepted through chat — the owner adds them in the editor.

**Conversion:** submission → `trigger → [condition (false → end)] → [delay] → actions → end`;
schedule → `trigger → digest (filters = conditions) → "new responses > 0" (false → end) → actions →
end`, with the digest table included in emails. Condition values are resolved per field type
(option text, `yes`/`no`, numbers, `YYYY-MM-DD`) into the Responses-filter operators the engine
evaluates. Matrix, ranking, image choice and time fields cannot be used in chat conditions. The
graph is checked with `validateAutomationGraph` + `validateWebhookDestinations` (the publish
checks) and the per-form/org automation limits; any problem comes back as a plain `{ error }`.
Issues on a spreadsheet step are ignored here, because it has no account until the owner picks one.

**Apply:** the proposal appears in `AutomationProposalCard`. **Create draft** calls
`createAutomation` then `saveAutomationDraft` with the graph (and schedule) — the automation is
a DRAFT and runs only after the owner opens it in the automation editor and publishes it. The card
then links to the editor. Outcome is tracked as `ai_proposal_resolved` with
`proposal_type: automation_create`.

**Existing automations:** `listAutomations` returns id, name, status, trigger and step types (never
recipients, URLs or secrets). `updateAutomation` proposes a rename, pause or turn-on (a draft must be
turned on in the editor) and `removeAutomation` proposes a deletion; the card applies them with
`updateAutomation`, `setAutomationStatus` and `deleteAutomation`. Steps are changed in the editor.

**Gating:** full tool tier and form OWNER only: every action the chat can
describe sends data off-platform, which only an OWNER may publish. Non-owners get a
`proposeAutomation` that refuses, so the reply says the form owner can set it up under
Automations instead of faking it with a show/hide rule. Intent routing sends "email me when…", "every Monday…",
"weekly digest", "follow-up … later" and "automation" to the full tier.

| # | Prompt (owner) | Expected behaviour |
|---|----------------|--------------------|
| AU1 | "Email me when someone answers yes to the newsletter question" | `proposeAutomation`: submission trigger, condition newsletter = yes, email `toMe` |
| AU2 | "Every Monday at 9am email me a summary of new responses" | `proposeAutomation`: schedule `0 9 * * 1`, digest + email |
| AU3 | "Send a follow-up email to the respondent 3 days after they submit" | submission trigger, wait 3 days, email to the email field |
| AU4 | "Post to http://… when budget is over 5000" | `{ error }` (https only) → model explains |
| AU5 | Same as AU1 as an editor | refusal → "the form owner can set it up under Automations" |
| AU6 | "Send responses to Google Sheets" | one-step `proposeAutomation`; the card says to choose an account in the editor |
| AU7 | "Turn off the CRM webhook" | `listAutomations` → `updateAutomation` with `enabled: false` |

---

## 12. Scope Limits — What the AI Cannot Do

| # | Out of scope | Reason |
|---|-------------|--------|
| S1 | Create or delete forms | No form-level CRUD tools. Builder only edits the current form. |
| S2 | Publish or unpublish a form | Publishing is a separate UI action. |
| S3 | Edit response data | Responses are read-only. |
| S4 | Upload or change form background/logo | File uploads are not exposed via chat tools. |
| S5 | ~~Change field type after creation~~ | **Now supported** via `proposeFieldTypeChange` (confirm-gated; deletes + recreates with a new id). See §2b-2. |
| S6 | ~~Rich text field content editing~~ | **Now supported** via `addRichText` / `updateRichText`, and grid layouts via `createGrid` / `placeFieldsInGrid` / `removeFromGrid`. See §5a. |
| S7 | Apply validation without user confirmation | `proposeValidation` always shows accept/dismiss — never auto-applies. |
| S8 | Reference fields by index (e.g. "the 3rd field") | AI uses field labels and IDs, not positional indices. |
| S9 | Skip multiple pages to create (e.g. jump from p2 to p5) | AI creates only the next sequential page automatically. Gap pages require explicit confirmation. |
| S10 | Access forms from other organizations | All queries are scoped to the current org + user. |
| S11 | Create, edit or lock brand kits | Kits are managed by the organisation owner under Settings, Brand; the AI only links a form to an existing kit. |
| S12 | Settings outside the whitelist (response copy emails, allowed domains, respondent email collection, embed, one response per person, respondent edits) | Not exposed; the AI says so and points to Form Settings. |

---

## 13. Token Cost Reference (per message)

The system prompt, the tool definitions for the turn's tier, and pruned history form a **byte-stable cacheable
prefix** (keyed by `promptCacheKey` = conversation id). After the first step/turn, that prefix is
served from the Azure/OpenAI prefix cache at a discount — only the per-turn ephemeral context and
the new completion are billed at full rate.

| Component | Tokens | Cached after step 1? |
|-----------|--------|----------------------|
| System prompt (static) | ~330 | ✅ |
| Tool definitions (5–20 tools by tier; figure measured when there were 13) | ~700 | ✅ |
| History (20 msgs, pruned) | ~1,000–2,500 | ✅ (grow-only prefix) |
| Ephemeral context: page + compact snapshot (small form) | ~150–600 | ❌ (per-turn) |
| User message | ~20–50 | ❌ |
| **Uncached input after warm-up** | **~200–700** | — |

Because the inline snapshot removes most `listFields`/`getField` round-trips, a typical edit
completes in 1–2 steps instead of 4–10. Per-turn telemetry logs `cachedInputTokens`,
`cacheHitRatio`, `inputTokens`, `outputTokens`, and `steps`.

Plans: `free` 200k · `starter` 2M · `advanced` 20M tokens/month.

---

## 14. Step Budget

The AI runs up to **15 tool call steps per response**. With the inline form snapshot, most edits
finish in 1–2 steps. Large forms (> 40 fields) omit the snapshot and use `listFields`/`getField`,
which adds read steps.

Batch tools keep step count low: `updateFields`/`removeFields` apply to many fields in a single
call, and `reorder`/`relocateField` each do their work in one step.
