# AI Builder Chat: Capability Test Suite

> What the builder chat can and cannot do. Use it as a manual test checklist or to scope new AI
> features. How it works inside: [architecture/08-ai-form-editor.md](architecture/08-ai-form-editor.md).

**Backend entry point:** `POST /api/ai/chat` → one `ToolLoopAgent` for every message (up to 12 steps).
**Tools:** a small core set is always offered; the rest is grouped and loaded when needed
(`apps/backend/src/lib/aiToolGroups.ts`).

| Group | Tools |
|---|---|
| core (always) | `addFields`, `updateFields`, `removeFields`, `proposeFieldTypeChange`, `updateLayout`, `setThankYouMessage`, `askUser`, `loadTools` |
| read (forms over 40 fields, or with answer recall) | `listFields`, `getField` |
| link (a link in the user's messages) | `readLink` |
| logic | `upsertConditionRule`, `listConditionRules`, `changeConditionRule` |
| automations | `proposeAutomation`, `listAutomations`, `updateAutomation`, `removeAutomation` |
| settings | `proposeSettingsChange`, `getFormSettings` |
| brand | `listBrandKits`, `applyBrandKit` |
| structure | `moveFields`, `reorder`, `renamePage`, `removePage`, `updateRichText`, `createGrid`, `placeFieldsInGrid`, `removeFromGrid` |

Keywords in the last messages preload groups. They never withhold one: the model calls `loadTools`
for anything else, so a typo or a Tamil message still reaches every tool.

**What applies at once, and what waits for the user**

| Applies at once, one Undo per turn | Shows a card first |
|---|---|
| Fields, pages, order, intro, button, look, thank-you page, text blocks, grids, new and changed logic rules | Deleting fields, a page or a rule; changing a field's type; automations; form settings; brand kits |

Cards are part of the message. The decision is stored with it, so cards survive a reload and the
model knows what the user chose.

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

## 2. Whole forms in one message

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| W1 | `"Create a contact us form and send a thank-you email"` | One `addFields`, then intro, button and `proposeAutomation` together. The card shows the full email; **Turn on** creates, saves and publishes it. |
| W2 | `"Build an event registration with a thank-you page and close it on 31 December"` | Fields, `setThankYouMessage`, and a settings card. |
| W3 | `"Make me a form"` | `askUser`: one or two questions with 2-4 clickable options, nothing built yet. One click answers. |
| W4 | `"Contact form, and only ask for the phone number if they want a call"` | Fields plus a logic rule in the same turn. The rule names fields added a moment earlier. |
| W5 | Any of the above in Tamil | Labels and reply in Tamil. |
| W6 | `"Turn this contact form into a job application"` | Keeps what fits, adds the rest; deletions wait on one card. |
| W7 | `"Rebuild this: https://forms.gle/…"` (public Google Form) | `readLink`, then the same questions, options and required flags, one page per section. The reply names what did not come over (section jumps, pictures, "Other" write-ins). |
| W8 | `"Make a signup form for this event: https://…"` | `readLink` returns the page text; the form fits the event. |
| W9 | A closed or private form, Typeform, Microsoft Forms, or a dead link | Nothing is built. The reply says the link could not be opened and asks for the questions as text. |

The model asks only when no sensible default exists, never about wording, field choice or colours.
"You decide" on the question card lets it choose.

---

## 3. Fields

**Types:** `text` · `textarea` · `email` · `number` · `date` · `select` · `radio` · `checkbox` · `file` ·
`phone` · `rating` · `hidden` · `url` · `time` · `yesNo` · `slider` · `imageChoice` · `signature` ·
`matrix` · `address` · `ranking`

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| F1 | `"Add a required Country dropdown with UK, US, India after Name"` | `addFields` with one field in that place. |
| F2 | `"Add a page called Payment with card type and billing address"` | `addFields` creates the page and its fields in one call. |
| F3 | `"Make all fields required"` / `"Max 200 characters on Bio"` | One `updateFields` call, whatever the number of fields. |
| F4 | `"Change Country to a dropdown"` | Card: the field is replaced under a new id, and its existing answers do not carry over. |
| F5 | `"Remove the phone field"` | Card with the number of responses that hold an answer. |
| F6 | `"Move Email above Name"` / `"Copy Address to page 3"` | `reorder` / `moveFields` (with `copy`). |

> **Why a new id on a type change?** Responses are keyed by field id. Keeping the id would leave
> answers of the old shape under the new type and break analytics, the responses table and exports.

---

## 4. Pages, look, text blocks and grids

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| P1 | `"Rename page 2 to Details"`, `"Move page 3 first"` | Applied at once. |
| P2 | `"Delete page 3"` | Card with its field and response counts. Refused for the only page. |
| L1 | `"Change the title and make the button say Apply now"` | One `updateLayout`. The button allows at most 4 words. |
| L2 | `"Make the buttons red"` on a form that follows a brand kit | Refused; the AI offers to detach the form from the kit first. |
| L3 | `"Say on the thank-you page that we reply in 2 days"` | `setThankYouMessage`. A rewrite that drops an answer-recall token is not applied (toast). |
| T1 | `"Add a heading above Contact method"` | A text block. Allowed HTML: `h1-h3, p, br, ul, ol, li, strong, b, em, i, u, a`; sanitized again in the browser. |
| T2 | `"Put first and last name side by side"` | `createGrid`, then `placeFieldsInGrid`. |
| T3 | `"Delete the address grid"` | Card listing the grid and every question in it. Ungrouping keeps the questions. |
| T4 | Any grid request while `VITE_ENABLE_GRID_LAYOUT` is off | Refused with a reason. Text blocks are not behind the flag. |

---

## 5. Logic

New and changed rules apply at once and can be undone; deleting a rule needs confirmation. The
context only says how many rules exist: `listConditionRules` returns each one as a sentence with its
problems, from the same checks as the Logic tab (`computeLogicHealth` in `@dculus/types`).

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| C1 | `"Show Phone only if Contact method is Phone"` | `upsertConditionRule`. |
| C2 | `"Fix my broken logic"` | Reads the rules, then replaces the broken one, or asks when only the user can choose. Never adds a second rule. |
| C3 | `"Why is Phone never showing?"` | Reads the rules and explains, without changing anything it was not asked to. |
| C4 | `"Turn off the rule that shows Phone"` | `changeConditionRule` with `disable`. |

---

## 6. Automations (form owner only)

`proposeAutomation` (`lib/aiAutomationTools.ts`) turns a small description into a checked graph; the
model never writes the graph.

- **Trigger:** each new response, or daily / weekly / monthly at a time and IANA timezone.
- **Optional:** conditions on answers, and a wait of up to 30 days.
- **1-3 actions:** email (the owner, a fixed address, or the respondent's email answer), webhook
  (https, checked by the outbound URL guard), Google Sheets or Excel.
- `{{Field label}}` in an email inserts an answer. Secrets, headers and accounts are never taken in chat.

The card shows the whole email and lets the owner edit it. **Turn on** runs `createAutomation`,
`saveAutomationDraft` and `publishAutomation`; **Save as draft** stops before publishing. If only
publishing fails, the draft is kept. A spreadsheet step needs an account, so it is always saved as a
draft and opened in the editor.

| # | Prompt (owner) | Expected behaviour |
|---|----------------|--------------------|
| AU1 | `"Email me when someone answers yes to the newsletter question"` | One card with the condition. |
| AU2 | `"Every Monday at 9 send me a summary"` | Schedule with a digest email. |
| AU3 | `"Follow up with them 3 days later"` | Wait, then an email to the email field. |
| AU4 | `"Turn off the CRM webhook"` | `listAutomations`, then a card. Steps themselves are changed in the editor. |
| AU5 | Any of these as an editor | Refused: the form owner can set it up under Automations. |

---

## 7. Settings and brand kits

Settings card (`updateForm`): response limit, open and close date, require sign-in (owner only), save
progress, bot check, quiz grading, pass mark, show score, show correct answers. A past close date, or
one before the open date, is refused. Brand kit card (`setFormBrandKit`): use, switch or detach a kit;
under a brand lock only the organisation owner may.

| # | Prompt | Expected behaviour |
|---|--------|-------------------|
| ST1 | `"Close after 100 responses"` | Card; existing dates are kept. |
| ST2 | `"Set the pass mark to 70%"` with quiz grading off | The AI turns quiz grading on first. |
| BK1 | `"Use our brand kit"` | Card with the default kit. |

---

## 8. The chat panel

| # | Feature | Behaviour |
|---|---------|-----------|
| U1 | Change list | One row per change under the reply. Clicking a row opens the field, page or tab. |
| U2 | Undo | Takes back one AI turn at a time, latest first, and never the user's own or a collaborator's typing. Unavailable after a reload. The model is told what was undone. |
| U3 | Errors | Busy, too many requests, out of credits and too long each have their own text. **Try again** appears unless the turn already changed something. |
| U4 | Suggestions | Whole forms while the form is empty; after that, what it still lacks (thank-you email, notification, thank-you page, logic). |
| U5 | Preview | Opens the form preview from the chat header. |
| U6 | History | Conversations per form; the first message names a new one. |

---

## 9. Not supported

The AI says so in one sentence and names the closest thing it can do.

- Creating, deleting or publishing forms; reading responses or analytics
- Pictures, files, backgrounds and layout templates
- Changing the steps of an existing automation; response-edited triggers
- Creating or editing brand kits
- Settings outside section 7 (redirect, allowed domains, embed, one response per person, respondent edits)

---

## 10. Token cost

1 credit = 1,000 tokens. Average total tokens per turn over the live evals (`docs/ai/evals.md`):

| Turn | Approx. tokens |
| --- | --- |
| Question, or a clarifying question back | 3,000 |
| One edit (add, change or delete a question; one setting) | 6,000 |
| One logic rule or automation | 7,000-9,000 |
| Fixing or pausing an existing rule or automation | 11,000-12,000 |
| Whole form with thank-you page and email | 11,000-15,000 |
| Three-page form with deadline and two emails | 18,000 |
| **Average over all cases** | **8,900, 84% of it cached input** |

What keeps it low: a byte-stable prompt and tool order (prefix cache), tool groups instead of every
schema on every step, one batched call per kind of change, tool results reduced to what the model
needs (`toModelOutput`), and history sent as short text instead of tool payloads.
