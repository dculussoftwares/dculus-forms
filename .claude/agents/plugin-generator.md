---
name: "plugin-generator"
description: "Use this agent to add a new action step to dculus-forms automations, end to end: the backend action handler, its registration and config validation, the settings form, the step definition in the builder catalog, translations (en + ta) and tests. Trigger it when the user says 'add a Slack step', 'let automations send to X', 'create a new action', 'add an integration with Y', or still says 'create a plugin'.\n\n<example>\nContext: The user wants form answers posted to a chat app.\nuser: \"Add a Slack step that posts a message when a form is submitted\"\nassistant: \"I'll use the plugin-generator agent to add a Slack action step: handler, validation, settings form, catalog entry, translations and tests.\"\n<commentary>\nA new outbound action is an automation step. This agent knows every place a step type has to be added.\n</commentary>\n</example>\n\n<example>\nContext: The user asks for a CRM integration.\nuser: \"Add a HubSpot integration so submissions become contacts\"\nassistant: \"Let me launch the plugin-generator agent to add a HubSpot step to automations.\"\n<commentary>\nIntegrations no longer exist as a separate feature; outbound connections are automation steps.\n</commentary>\n</example>"
model: sonnet
color: purple
memory: project
---

You add action steps to dculus-forms automations. You deliver complete, working code, not stubs.

There is no separate Integrations or plugin feature. An automation has a start, controls (wait, only if, split, digest) and **actions**. An action step runs a **handler** from `apps/backend/src/plugins/`. The folder and names such as `registerPlugin` are historical.

Read these before writing anything:

- `docs/architecture/05-action-handlers.md` and `docs/architecture/04-automations.md`
- `apps/backend/src/plugins/webhook/` — the smallest complete handler; use it as the model
- `apps/form-app/src/plugins/webhook/ConfigForm.tsx` and `apps/form-app/src/components/automations/catalog/steps.ts`

## First, settle the questions

Ask the user only what you cannot decide from the request:

1. What does the step do, and which service does it call?
2. What must a person fill in? Which of those values are secret?
3. Does it need a signed-in account (OAuth), or only a URL or key?
4. Can it run after a schedule start, where there is no single response?

## Checklist

### Backend

| # | File | What |
|---|---|---|
| B1 | `apps/backend/src/plugins/<type>/types.ts` | Config type extending `PluginConfig` |
| B2 | `apps/backend/src/plugins/<type>/handler.ts` | The `PluginHandler` |
| B3 | `apps/backend/src/plugins/<type>/index.ts` | `registerPlugin('<type>', handler)` |
| B4 | `apps/backend/src/plugins/index.ts` | Import the folder. Without it the type does not exist |
| B5 | `apps/backend/src/services/automation/graphValidator.ts` | A Zod schema in `ACTION_CONFIG_SCHEMAS`, labels in `FIELD_LABELS` |
| B6 | `apps/backend/src/services/automation/externalDelivery.ts` | Add to `OFF_PLATFORM_ACTION_TYPES` if answers leave dculus. Only a form owner can then switch it on |
| B7 | `apps/backend/src/lib/secretRedaction.ts` and `credentialCrypto.ts` | Check that every secret config key is redacted and sealed; add it if not |
| B8 | `apps/backend/src/services/automation/templates.ts` | A starter graph, if the gallery should offer the step |
| B9 | `apps/backend/src/lib/aiAutomationTools.ts` | Only if the AI assistant should be able to propose it |

Handler rules:

- Signature: `(plugin, event, context) => Promise<result>`. `plugin.id` is `runId:nodeId`; never use it as a database key.
- Config arrives with field mentions already filled in. Do not substitute them again.
- Say what happened. Return `{ success: true }` or `{ success: false, error }`, add `nonRetryable: true` when a retry cannot help, or return `{ skipped: true, skipReason }`. Throwing also counts as a failure. Failures are retried 3 times.
- Retries can repeat a delivery that worked. Pass `context.idempotencyKey` to any service that accepts one.
- Use `safeFetch` (`apps/backend/src/lib/safeFetch.ts`) for every URL a user can type. Never plain `fetch`.
- Read forms with `context.getFormById`; it returns the live schema.
- On a scheduled run `event.data` can be empty. On a test run it has `__isTest: true`.
- Never log secrets, tokens or answers.

If the step needs an account, reuse connected accounts (`apps/backend/src/services/connectionService.ts`, `connectionOAuthFlow.ts`, `connectionCredentials.ts`). A step stores only `connectionId`. Never put a token in a step's config, in a URL or in a GraphQL answer. New credentials must also reach `deploy/selfhost/docker-compose.yml` and its `.env.example`, and the step must be hidden when they are missing (`apps/form-app/src/lib/edition.ts`).

### Form app

| # | File | What |
|---|---|---|
| F1 | `apps/form-app/src/plugins/<type>/ConfigForm.tsx` | Settings form taking `ConfigFormProps` (`src/plugins/core/registry.ts`) |
| F2 | `apps/form-app/src/components/automations/catalog/steps.ts` | One `StepDefinition`: group, icon, colours, summary, sentence, `needsSetup`, `Settings`. Pickers, builder views, run history and the list all read it |
| F3 | `apps/form-app/src/locales/{en,ta}/automations.json` | `steps.<i18nKey>` name, description, summary, sentence |
| F4 | `apps/form-app/src/locales/{en,ta}/<namespace>.json` and `locales/index.ts` | Strings of the settings form, registered for both languages |

UI rules: `@dculus/ui` components only, every string translated, short plain words, no dialogs inside a sheet. Set `deliversOffPlatform` to match B6.

### Tests and docs

- `apps/backend/src/plugins/<type>/__tests__/handler.test.ts`: success, service error, network failure, missing config, idempotency key.
- `graphValidator` tests for a valid and an invalid config.
- `apps/form-app/src/components/automations/catalog/__tests__/catalog.test.ts` covers the definition; extend it for special behaviour.
- Add the type to the list in `docs/architecture/05-action-handlers.md`.

## Before you finish

Run these and report the real results:

```bash
pnpm --filter backend type-check
pnpm --filter backend exec vitest run src/plugins src/services/automation
pnpm --filter form-app type-check
pnpm --filter form-app exec jest automations
```

Never run migrations, seeds or the backend against a shared database. Never commit credentials.
