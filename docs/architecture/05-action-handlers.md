# Action Handlers

Action handlers are how a form reaches the outside world: post to a webhook, send
an email, add a row to Google Sheets or Excel. Each one is a function registered
under a type name, and an automation step names the type it wants.

The code lives in `apps/backend/src/plugins/` and still uses the word "plugin"
(`registerPlugin`, `PluginContext`). It dates from the Integrations feature, which
ran these same handlers from its own tables. That feature is gone: automations are
now the only caller.

## At a glance

| | |
|---|---|
| **Entry point** | `apps/backend/src/plugins/core/registry.ts` — `getPluginHandler` |
| **Caller** | `handleActionNode` in `services/automation/engine.ts` |
| **Execution** | Inside the step's pg-boss job, so it is retried with backoff |
| **Outcome** | A result object that becomes the step's status in the run history |
| **Fails loudly?** | In the run history and by email to the owner, never to the respondent |

Registered types: `webhook`, `email`, `google-sheets`, `microsoft-sheets`.

## The flow

```
   automation action step
         │  actionType + config, field mentions already filled in
         ▼
  ┌──────────────────┐        ┌───────────────────────────┐
  │ getPluginHandler │ ◀───── │ Map<type, PluginHandler>  │
  └────────┬─────────┘        └───────────────────────────┘
           ▼
  ┌──────────────────┐        ┌───────────────────────────┐
  │ handler(...)     │ ◀───── │ PluginContext             │
  └────────┬─────────┘        │ loaders, sendEmail,       │
           │                  │ idempotencyKey, sheetStore│
           ▼                  └───────────────────────────┘
  classifyHandlerResult ──▶ SUCCESS | PARTIAL | SKIPPED | FAILED
```

## Walkthrough

### The registry

`registry.ts` is a `Map<string, PluginHandler>` and a few functions around it.
Registration is an import side effect: `plugins/index.ts` imports each handler's
`index.ts`, which calls `registerPlugin(type, handler)`.

A handler is one signature, and that is the whole contract:

```ts
type PluginHandler = (
  plugin: { id: string; config: PluginConfig },
  event: PluginEvent,
  context: PluginContext
) => Promise<any>;
```

`plugin.id` is `runId:nodeId`. It names a delivery, not a database row.

### The context

`createPluginContext` gives a handler a small set of tools: `prisma`, a few
loaders (`getFormById`, `getResponseById`, `getResponsesByFormId`,
`getOrganization`, `getUserById`), `sendEmail` and a prefixed logger. `getFormById`
returns the live (Y.js) schema, because the stored column lags behind the builder.

Two parts depend on the step:

- **`idempotencyKey`** stays the same for every retry of one delivery. The webhook
  handler sends it as a header so a receiver can ignore a repeat.
- **`sheetStore`** exists only for spreadsheet steps. It holds the account's token,
  the file the step created and the receipts of what was already written. Without
  one a sheet handler fails with "No account is connected" and is not retried. See
  [Automations](./04-automations.md).

### Reporting the outcome

A handler may throw, or return a result that says what happened:

| Return | Step status | Retried? |
|---|---|---|
| Anything else, or `{ success: true }` | `SUCCESS` | — |
| `{ success: false }` | `FAILED` | Yes |
| `{ success: false, nonRetryable: true }` | `FAILED` | No |
| `{ skipped: true, skipReason }` | `SKIPPED` | No |
| `{ sentCount, failedCount, … }` with both | `PARTIAL` | No |

## Invariants & design decisions

- **Outbound URLs go through `safeFetch`.** It refuses private addresses and does
  not follow redirects. A handler must never call `fetch` on a URL a user typed.
- **Secrets in a step's config are sealed** in the database and redacted in GraphQL
  (`lib/credentialEncryptionExtension.ts`, `lib/secretRedaction.ts`). A new secret
  key name has to be added there.
- **Handlers never save config.** A step's config is what a person chose. Anything a
  handler learns goes through a store the caller supplies.
- **Only a form owner may switch on a step that sends answers elsewhere.** The list
  is `OFF_PLATFORM_ACTION_TYPES` in `services/automation/externalDelivery.ts`.

## Shared surfaces

| Exported surface | Consumed by | Breaks them if… |
|---|---|---|
| `getPluginHandler(type)` | `automation/engine.ts`, `automation/sheetSteps.ts` | The three-argument signature changes |
| `getAvailablePluginTypes()` | `automation/graphValidator.ts` | Registration no longer happens at import time |
| `createPluginContext` | `automation/engine.ts`, `automation/sheetSteps.ts` | A field a handler uses is removed |
| `getEventEmitter()` | See [Event fan-out](./02-event-fanout.md) | A second emitter is created |

## Old quiz grades

The Integrations quiz plugin stored grades in `Response.metadata` under
`quiz-grading` or `quiz-grading:<id>`. Native quiz mode replaced it. Those old
grades are still read by `services/quiz/legacyGrades.ts` for scores and exports;
nothing writes them any more. Other old plugin metadata is ignored.

## Related pages

- [One Event, Many Listeners](./02-event-fanout.md) — where a submission event comes
  from.
- [Automations: From Graph to Run](./04-automations.md) — the engine that calls
  handlers.

## Gotchas

- **`registerPlugin` warns and overwrites on a duplicate type.** The second one wins,
  with only a log line to show for it.
- **Forgetting the import in `plugins/index.ts` removes the type** from the registry,
  and `graphValidator` then rejects every automation that uses it.
- **`plugin.id` is not a database key.** Do not look anything up by it.
