import type { DocDiagram } from '../types';

/**
 * Companion diagram for `docs/architecture/05-action-handlers.md`.
 *
 * The registry and the context feed the handler from the side rather than
 * sitting in the chain: both are things the handler is *given*.
 */
export const actionHandlers: DocDiagram = {
  direction: 'TB',
  nodes: [
    {
      id: 'step',
      data: {
        label: 'Automation action step',
        kind: 'entry',
        file: 'apps/backend/src/services/automation/engine.ts',
        does: 'Fills field mentions into the config and asks for the handler of its action type.',
      },
    },
    {
      id: 'registry',
      data: {
        label: 'Handler registry',
        kind: 'store',
        file: 'apps/backend/src/plugins/core/registry.ts',
        does: 'A Map from type name to handler, filled as an import side effect at boot.',
        note: 'webhook, email, google-sheets, microsoft-sheets. A duplicate type warns and overwrites rather than throwing.',
      },
    },
    {
      id: 'context',
      data: {
        label: 'Handler context',
        kind: 'effect',
        file: 'apps/backend/src/plugins/core/context.ts',
        does: 'Gives the handler prisma, a few loaders, sendEmail, a logger and a key that stays the same across retries.',
      },
    },
    {
      id: 'sheetStore',
      data: {
        label: 'Sheet store',
        kind: 'store',
        file: 'apps/backend/src/plugins/core/sheetStore.ts',
        does: 'Holds the account token, the file and the receipts of a spreadsheet step.',
        note: 'Only spreadsheet steps have one. Their handlers refuse to run without it.',
      },
    },
    {
      id: 'handler',
      data: {
        label: 'Handler',
        kind: 'effect',
        file: 'apps/backend/src/plugins/webhook/handler.ts',
        does: 'Does the outbound work: posts the webhook, sends the email, adds the spreadsheet row.',
        note: 'One per type, all with the same three-argument signature. The path here is the webhook one as an example.',
      },
    },
    {
      id: 'stepRun',
      data: {
        label: 'AutomationStepRun',
        kind: 'store',
        file: 'apps/backend/prisma/schema.prisma',
        line: 756,
        does: 'Records the result as success, partial, skipped or failed.',
        note: 'Failures are retried by pg-boss unless the handler marks them as not worth retrying.',
        shared: 'Read by the run history',
      },
    },
  ],
  edges: [
    { source: 'step', target: 'handler' },
    { source: 'registry', target: 'handler', label: 'lookup by type' },
    { source: 'context', target: 'handler', label: 'injected' },
    { source: 'sheetStore', target: 'context' },
    { source: 'handler', target: 'stepRun' },
  ],
};
