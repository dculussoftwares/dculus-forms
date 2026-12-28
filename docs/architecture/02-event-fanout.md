# One Event, Many Listeners

Automations, automatic PDF generation and live Field Insights all start from the
same single line of code. None of them know about each other, and none of them are
wired into the submission resolver.

This is the most useful thing to understand about the backend, and the hardest to
discover by reading it, because the connection is made at runtime by an
`EventEmitter` rather than by any import you can follow.

## At a glance

| | |
|---|---|
| **Entry point** | `apps/backend/src/plugins/core/events.ts` — `emitFormSubmitted` |
| **Trigger** | Called by `submitResponse` after the response row is written |
| **Execution** | Asynchronous, in-process, fire-and-forget |
| **Outcome** | Automation runs and generated PDFs — independently |
| **Fails loudly?** | No. Each listener catches its own errors |

## The flow

```
   submitResponse
         │
         │  emitFormSubmitted(formId, orgId, data)
         ▼
   ┌───────────────────────────────────┐
   │   pluginEventEmitter              │ ──▶ notifyFormInsightsChanged
   │   (a plain Node EventEmitter,     │     (live Field Insights,
   │    one shared instance)           │      called directly)
   └───────┬───────────────────┬───────┘
           │                   │
           ▼                   ▼
     ┌──────────┐       ┌──────────────┐
     │Automation│       │ PDF generator│
     │ triggers │       │  auto-run    │
     └────┬─────┘       └──────┬───────┘
          │                    │
          ▼                    ▼
     AutomationRun       PdfGenerationResult
      + pg-boss jobs      + file in private R2
```

Both listeners register during boot. Neither appears anywhere near
`submitResponse`.

## Walkthrough

**The emitter** — `plugins/core/events.ts`

One module-level `EventEmitter`, max listeners raised to 100. Everything travels
on a single channel named `plugin:event`; the event's own `type` field tells
`form.submitted` from `response.edited`. Keys that start with `__` are removed
from the data first, because the automation engine reserves them.

The same functions also call `notifyFormInsightsChanged`, which refreshes open
Field Insights pages. Preview submissions are left out.

**Automation triggers** — registered by `initializeAutomationTriggers()` in
`services/automation/triggerService.ts`

Handles `form.submitted` and `response.edited`, ignores everything else, and for
each matching active automation creates an `AutomationRun` — snapshotting the
graph — then enqueues the first step onto pg-boss.

**PDF generator auto-run** — registered by `initializePdfGeneratorAutoRun()` in
`plugins/core/pdfGeneratorAutoRun.ts`

Finds PDF generators on the form with `autoRunOnSubmit` enabled and generates a
document for the new response.

**Registration**

`initializePluginSystem()` in `plugins/index.ts` registers the action handlers (by
importing them) and the PDF listener. `initializeAutomationTriggers()` is called
separately during backend startup. Miss either during a refactor of `index.ts` and
the feature silently stops working — no error, no log, it just never runs.

## Invariants & design decisions

- **Listeners are peers, never chained.** A new consumer is a new listener, not a
  call from inside an existing one. Chaining would let one feature's failure or
  slowness affect another's.
- **The emitter is in-process and non-durable.** If the backend restarts between
  the emit and a listener finishing, that work is lost. Listeners that need
  durability get it themselves — automations by enqueuing to pg-boss immediately.
- **`isPreview` is checked by each listener that cares.** The automation trigger
  service skips preview submissions so testing a form doesn't fire real
  automations. The emitter itself doesn't filter.
- **Loop guard on `response.edited`.** If an automation action ever edits a
  response, that edit carries `sourceRunId`, and the trigger service refuses to
  create a new run from it. No action does this today; the guard exists so the
  first one that does is safe.

## Shared surfaces

What this exposes:

| Exported surface | Consumed by | Contract they rely on | Breaks them if… |
|---|---|---|---|
| `getEventEmitter()` | `automation/triggerService.ts`, `pdfGeneratorAutoRun.ts` | A stable, shared singleton emitter | You create a second emitter, or scope one per request |
| `emitFormSubmitted` | `resolvers/responses.ts` | Fire-and-forget, never throws | It starts awaiting listeners |
| `emitResponseEdited` | `services/responseService.ts` | Same shape as submitted, plus `editType` | The payload diverges from the submitted shape |
| The `plugin:event` channel name | Both listeners | String literal `'plugin:event'` | You rename it in one place only |

What this depends on:

| Depends on | Owned by | Why |
|---|---|---|
| `automationRepository` | `repositories/automationRepository.ts` | Creates runs |
| pg-boss | `services/automation/boss.ts` | Durability of automation steps |
| `notifyFormInsightsChanged` | `services/liveInsightsPubSub.ts` | Live Field Insights |

## Data touched

| Model | Access | By |
|---|---|---|
| `Automation` | R | Automation triggers |
| `AutomationRun` | W | Automation triggers |
| `PdfGenerator` / `PdfGenerationResult` | RW | PDF auto-run |

## Failure & retry behavior

Each listener wraps its own body in try/catch and reports to Sentry. A thrown
error in one listener does not stop the others — Node's `EventEmitter` calls
listeners in sequence, and an uncaught throw would break that, which is exactly
why they all catch.

Retry is per-listener and happens downstream:

- **Automations** — pg-boss retries action steps 3 times with backoff.
- **PDF auto-run** — no retry; the generator can be re-run manually.

## Related pages

- [The Life of a Submission](./01-submission-lifecycle.md) — where the event
  comes from, and why it's emitted after the write rather than before.
- [Automations: From Graph to Run](./04-automations.md) — what happens to a run
  after it is created.
- [Action Handlers](./05-action-handlers.md) — what an automation step calls.

## Gotchas

- **The name collision, again.** `plugins/core/events.ts` and
  `subscriptions/events.ts` both export `emitFormSubmitted`. This page is about
  the first. The second only counts usage for billing and has no listeners
  besides the usage service.
- **Adding a listener is invisible in the submission code.** If you're wondering
  why something happens on submit and can't find the call, grep for
  `getEventEmitter` and `plugin:event` rather than reading `responses.ts`.
