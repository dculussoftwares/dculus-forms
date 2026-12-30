# The AI Form Editor

"Add a phone number field to page 2 and make the email required." The fields
appear in the builder a second later — and if a colleague has the same form open,
they see them too.

The mechanism behind that last part is the thing worth understanding, and it's
not what most people guess. **The backend never edits the form.** Its tools
return *descriptions* of operations; the browser applies them to the Y.js
document, which syncs to everyone else through the normal collaboration path. The
AI is just another editor sitting at the same document.

The rest of this page is about cost. Tool groups, prompt structure, compact
results and compact history all exist to make a turn cheaper without making it
worse.

## At a glance

| | |
|---|---|
| **Entry point** | `apps/backend/src/routes/aiChat.ts` — `POST /api/ai/chat` |
| **Trigger** | A message in the AI drawer in the form builder |
| **Execution** | Streaming HTTP response; the tool loop runs server-side |
| **Outcome** | Streamed tool calls, applied to Y.js by the browser, plus an `AIUsage` charge |
| **Fails loudly?** | Yes — budget and permission failures return 402 / 403 |

## The flow

```
   User message
        │
        ▼
  ┌──────────────────────────────────┐
  │ Guards                           │
  │  · requireOrganizationMembership │
  │  · checkAITokenBudget → 402      │
  │  · conversation ownership        │
  └──────────────┬───────────────────┘
                 ▼
  ┌──────────────────────────────────┐
  │ Build context                    │
  │  · history as short text         │
  │  · read Y.js schema (10 s cache) │
  │  · predictToolGroups (keywords)  │
  └──────────────┬───────────────────┘
                 ▼
  ┌──────────────────────────────────┐
  │ ToolLoopAgent                    │
  │   static prompt (byte-stable)    │
  │ + core tools + loaded groups     │
  │ + history                        │
  │ + ephemeral context (last)       │
  └──────────────┬───────────────────┘
                 │  streamed tool results
                 ▼
  ┌──────────────────────────────────┐
  │ Browser applies ops to Y.js      │  ← the actual edit happens here
  └──────────────┬───────────────────┘
                 ▼
        Hocuspocus → every other editor

  and, on finish:  recordAITokenUsage → AIUsage
```

## Walkthrough

### Guards

Organization membership, then `checkAITokenBudget`, then conversation ownership.
An over-budget org gets a **402** with used-vs-limit numbers in the message, so
the UI can show something better than "request failed".

The budget check is explicitly a soft pre-check, not an atomic reservation — two
concurrent requests from the same org can both pass it. `allowed: true` means
"very likely fine right now", not "guaranteed under budget". It also blocks
outright when the subscription is `past_due`, matching how view and submission
limits behave.

### Building the context cheaply

`toModelHistory` (`lib/aiChatHistory.ts`) replays earlier turns as plain text. A turn
that added five fields becomes one line saying so, together with what the user
decided on its cards ("applied", "dismissed", "not answered yet") and whether they
undid it. Tool payloads are never sent twice: the current form is in the context
anyway. The last four messages stay whole and older ones are shortened.

Then the form schema is read from the Y.js document (the open one when an editor is
connected to this replica, otherwise the stored one) — cached for 10 seconds, so a
rapid back-and-forth doesn't re-parse it every turn.

Note this route parses the collaborative document *itself* (`getFormSchemaFromYjs`
is local to `aiChat.ts`) rather than calling the shared
`getFormSchemaFromHocuspocus`, because it needs a flattened `{ pages, fields }`
shape rather than the raw serialized schema. Same source row, different
projection.

### Tool groups

Every tool schema is paid for on every step, so a turn starts with eight core tools
and the other five groups (logic, automations, settings, brand, structure) are added
when needed. `predictToolGroups` is a keyword match, with no API call, that preloads
the groups a message clearly needs. It can only save a step, never withhold a tool:
the model calls `loadTools` for the rest, and `prepareStep` widens `activeTools` on
the next step.

There is one agent and one model for every message. An earlier version routed
messages by regex to different models and tool sets, and a misrouted request met a
model without the tool it needed.

`askUser` has no `execute`, so calling it ends the turn. The chat shows the question
with clickable options and the answer arrives as the user's next message.

### Links

`readLink` (`lib/aiLinkReader.ts`) is offered only when the user wrote a link in the chat,
and opens only those links: text on a page cannot send the model to another address. It
goes through `safeFetch`, with private networks always refused, because the user sees what
comes back.

A public Google Form carries its definition in the page (`FB_PUBLIC_LOAD_DATA_`,
undocumented), so its questions are read exactly. Any other page becomes plain text.
Closed or private forms, Typeform and Microsoft Forms, and pages with almost no text (drawn
by JavaScript) return an error, and the prompt forbids building a form from the words in a URL.

### The prompt, shaped for caching

This is the part most worth copying elsewhere. The prompt is deliberately split so
its **prefix is byte-identical on every request**, because that's the only way
provider-side prefix caching hits:

```
[ static system prompt ]   ← no per-turn data, byte-stable
[ tool definitions     ]   ← fixed order; a loaded group only adds to the end
[ conversation history ]   ← append-only
[ ephemeral context    ]   ← ALL the per-turn data, last
```

The static prompt contains no form structure and no current page. Everything
dynamic goes into a trailing user message built by `buildEphemeralContext`, placed
*after* history so it can't disturb the cacheable prefix. That message is
ephemeral in the strict sense — it must never be persisted into conversation
history, or the next turn's prefix changes and every cache hit is lost.

Tool-specific behavioural rules live in each tool's own description rather than
the system prompt, so they are paid for only while that tool is loaded.

### Snapshot or read tools, not both

`SNAPSHOT_FIELD_THRESHOLD = 40`. Under it, the whole form is inlined as a compact
snapshot (`id|type|"label"|req`) and the read tools are omitted — the model can
act without a round-trip. Over it, the snapshot is dropped to a page-level summary
and `listFields` / `getField` are included instead.

Paying for one of the two, never both.

### Running out of room mid-loop

`prepareStep` estimates tokens each step and, past ~50,000, calls `pruneMessages`
to drop reasoning traces and tool calls older than the last three messages. A long
remix converges instead of hitting the context limit.

### How the edit actually lands

The tools return operation descriptions such as `ADD_FIELD`, `UPDATE_FIELDS`, `REORDER`
or `ADD_CONDITION_RULE`, and a `BATCH` when one call makes several. The backend does
not touch the document. New fields and pages get their ids on the server, so a rule
or an email written in the same turn can already name them.

`useAIChat` watches the streamed message parts and calls `applyAIOp` for each result
it has not seen, which writes to Y.js and syncs to every other connected editor.
Applied tool-call ids are tracked so a re-streamed part cannot apply twice, and
messages loaded from the server are skipped because their edits are already in the
document.

**Undo** records only what runs while an AI result is applied, one step per turn, so
it never takes back what someone typed in the meantime.

**Cards.** Deletions, field type changes, automations, settings and brand kits return
`PROPOSE_*` operations. `applyAIOp` ignores them; the chat renders each one as a card
from the message itself, and the real mutation runs when the user confirms. The
decision is saved in the message's metadata (`outcomes`), so a card survives a reload
and the model learns what happened.

### The check before publishing

"Review with AI" in the publish dialog calls `POST /api/ai/publish-review`
(`lib/aiPublishReview.ts`): one structured call without tools that reads every question,
option, limit, text and rule. A clean form is confirmed in the dialog. Issues are saved as a
new conversation and the builder opens the chat on it, so "fix these issues" is an ordinary
chat turn with the findings in its history. It has the same guards, turn limits and billing
as a chat turn, and it never blocks publishing.

### Billing

`recordAITokenUsage` converts tokens to milli-credits (1 credit = 1,000 tokens) and
writes to `AIUsage`, keyed on the organization and the billing period. Credits
derive their period from `Subscription.currentPeriodStart` — a different clock
from views and submissions, which reset on renewal.

## Invariants & design decisions

- **The backend never mutates the form.** Tools describe; the browser applies.
  This is what makes AI edits participate in collaboration, undo, and conflict
  merging for free.
- **The prompt prefix must stay byte-stable.** Any per-turn data that leaks into
  the system prompt, tool definitions, or persisted history costs every
  subsequent turn its cache hit.
- **The ephemeral context is never persisted.** It's the enforcement of the rule
  above.
- **Keywords may only add tools.** `predictToolGroups` saves a step when it matches
  and costs one `loadTools` step when it does not. It must never decide what is possible.
- **Tool order is fixed.** Reordering tools changes the prefix and loses the cache.
- **Snapshot or read tools, never both.** They solve the same problem at
  different form sizes.
- **Applied tool-call ids are deduplicated.** Streaming can redeliver a part;
  applying `ADD_FIELD` twice adds two fields.
- **Proposals never apply themselves.** Destructive operations require an explicit
  user confirmation.

## Shared surfaces

What this exposes:

| Exported surface | Consumed by | Contract they rely on | Breaks them if… |
|---|---|---|---|
| `POST /api/ai/chat` | `useAIChat` in form-app | AI SDK UI message stream | The stream protocol version changes |
| Operation shapes (`ADD_FIELD`, …) | `applyAIOp` in form-app | Discriminated union on `type` | An op is renamed without updating the client |
| `PROPOSE_*` operations | The cards in `components/form-builder/tool-parts` | The type prefix decides whether an operation applies or waits | A new proposal has no card in `AIEditDrawer` |
| `checkAITokenBudget` | This route, the subscription UI | `{ allowed, used, limit }` in credits | Units change from credits to tokens |
| `STATIC_SYSTEM_PROMPT` | The agent, prefix caching | Byte-identical across requests | Anything dynamic is interpolated into it |

What this depends on:

| Depends on | Owned by | Why |
|---|---|---|
| `CollaborativeDocument` state | `repositories/collaborativeDocumentRepository.ts` | The authoritative form structure — this route parses the Y.js doc itself rather than going through `getFormSchemaFromHocuspocus`, because it needs a different shape |
| `formSchemaCache` | `lib/formSchemaCache.ts` | The 10-second schema cache |
| `requireOrganizationMembership` | Auth middleware | Access control |
| `aiUsageService` | Services | Budget and metering |
| `ai` SDK (`ToolLoopAgent`) | npm | The agent loop |
| Y.js store slices | form-app | Where operations are applied |

## Data touched

| Model | Access |
|---|---|
| `AIChatConversation` / `AIChatMessage` | RW |
| `AIUsage` | RW |
| `Subscription` | R — plan credit limit and period |
| `CollaborativeDocument` | R on the server, RW via the browser |

## Failure & retry behavior

| Situation | What happens |
|---|---|
| Over AI credit budget | 402 with used and limit in the message |
| Not an org member | 403 |
| Conversation not found or not owned | 404 |
| `validateUIMessages` throws | Falls back to unvalidated messages with a warning — validation never executes tools |
| Primary model is rate limited or overloaded | The same call goes to the fast deployment, before anything is streamed |
| Both are busy | The chat shows "busy" with **Try again** |
| A tool gets bad input | It returns `{ error }` and the model corrects itself; a batch applies completely or not at all |
| Context grows past ~50k tokens | `pruneMessages` drops old reasoning and tool calls |

**Try again** is offered only when the failed turn changed nothing, so its work is never done twice.

## Configuration

| Setting | Where | Effect |
|---|---|---|
| `AI_PRIMARY_MODEL` (default `gpt-6-luna`) | Environment | The chat model |
| `AI_FAST_MODEL` (default `gpt-6-luna-fast`) | Environment | Conversation titles, and the chat when the primary is busy |
| `AI_PRIMARY_BASE_URL` / `AI_PRIMARY_API_KEY` | Environment | Provider endpoint |
| `AI_REASONING_EFFORT` | Environment | How much the chat model thinks. Unset: `low` on OpenAI and Azure, none elsewhere |
| `SNAPSHOT_FIELD_THRESHOLD = 40` | `aiChat.ts` | Snapshot vs read tools |
| `MAX_STEPS = 12` | `formEditAgent.ts` | Steps in one turn |
| `COMPACTION_THRESHOLD_TOKENS = 50000` | `formEditAgent.ts` | Mid-loop pruning |
| Plan AI credit limit | Per plan | Budget ceiling |

## Related pages

- [Real-Time Collaboration](./07-realtime-collaboration.md) — where the applied
  operations go, and why the schema is read from Y.js rather than the `Form` table.
- [Request Anatomy](./03-request-anatomy.md) — why this is a REST route rather
  than a GraphQL mutation (it streams).

## Gotchas

- **Persisting the ephemeral context silently doubles your token bill.** Nothing
  breaks. The prefix cache just stops hitting, on every turn, forever.
- **A new tool must be added to `CORE_TOOLS` or a group in `aiToolGroups.ts`.**
  Otherwise the model never sees it. A new operation also needs a case in
  `applyAIOp` and a row in `aiOpSummary.ts`, or it does nothing, or nothing visible.
- **Edits returned after the browser disconnects are lost.** They are saved in the
  conversation, but only an open browser applies them.
- **The 10-second schema cache can serve a stale form.** If a collaborator changes
  the structure mid-conversation, the model may act on the previous shape.
- **Budget checks race.** Concurrent requests from one org can both pass and
  together exceed the limit. Deliberate — an atomic reservation would serialise
  every AI request in the organization.
