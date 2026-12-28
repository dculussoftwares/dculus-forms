---
description: "Add a new action step to automations"
mode: "agent"
---

# Add an Automation Step

Read `.claude/agents/plugin-generator.md` first. It has the full checklist.

1. Handler: `apps/backend/src/plugins/{type}/{handler,index,types}.ts`, registered with `registerPlugin()` and imported in `apps/backend/src/plugins/index.ts`.
2. Config schema: `ACTION_CONFIG_SCHEMAS` in `apps/backend/src/services/automation/graphValidator.ts`.
3. If it sends answers outside dculus: `OFF_PLATFORM_ACTION_TYPES` in `apps/backend/src/services/automation/externalDelivery.ts`.
4. Settings form: `apps/form-app/src/plugins/{type}/ConfigForm.tsx`.
5. Step definition: `apps/form-app/src/components/automations/catalog/steps.ts`.
6. English and Tamil strings, and tests for the handler and the step.
