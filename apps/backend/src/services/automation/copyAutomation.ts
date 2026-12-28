import { generateId } from '@dculus/utils';
import type { Prisma } from '#prisma-client';
import { automationRepository } from '../../repositories/index.js';
import { logger } from '../../lib/logger.js';
import { isSheetAction } from './sheetGraph.js';
import type { AutomationGraph } from './types.js';

/**
 * Copying automations — between forms when a form is duplicated, or within one form when a user
 * duplicates a single automation (gap I).
 *
 * Kept free of any engine import on purpose: `formService` calls this, and the engine reaches
 * `formService` back through `plugins/core/context`, so importing the engine here would close a
 * cycle. Everything this needs is the repository.
 */

/**
 * Action-config keys that point at something outside this form and must never survive a copy.
 *
 * A Google Sheets action stores the id of the spreadsheet it auto-created on first run, so a copy
 * that kept it would silently append the new form's responses into the original form's sheet —
 * two forms writing into one document with nothing in the UI to suggest it. Tokens are dropped for
 * the same reason in reverse: a copy should re-authorise rather than inherit a connection.
 *
 * Dropping a key leaves the node incomplete, which the builder already renders as "setup required"
 * — the honest state for a copy that genuinely needs a decision before it can run.
 */
const EXTERNALLY_BOUND_CONFIG_KEYS = [
  // Documents the action created and now owns — see the doc comment above.
  'spreadsheetId',
  'spreadsheetUrl',
  // The account a step delivers with; see `keepConnectionIds` for the one exception.
  'connectionId',
  'workbookId',
  'workbookUrl',
  'workbookFolderUrl',
  'worksheetId',
  // Column layout of the document above — meaningless for a fresh one.
  'sheetColumns',
  // The OAuth connection itself. Both sheets plugins nest their tokens in an object
  // (GoogleSheetsPluginConfig.googleToken, MicrosoftSheetsPluginConfig.microsoftToken) rather than
  // at the top level, so dropping bare accessToken/refreshToken would miss every real credential.
  // The bare keys stay listed for any handler that stores them flat.
  'googleToken',
  'microsoftToken',
  'accessToken',
  'refreshToken',
  // Webhook credentials (HMAC secret, auth headers) and the Drive folder the owner picked.
  // A copy needs only VIEWER on the source, so none of these may reach the copier.
  'secret',
  'headers',
  'destinationFolder',
] as const;

// Catch-all for credential-like keys a future action type might add, at any nesting depth.
const CREDENTIAL_KEY_PATTERN = /secret|token|password|passwd|authorization|api[-_]?key|credential|private[-_]?key/i;

function stripValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripValue);
  if (value && typeof value === 'object') return stripExternalBindings(value as Record<string, any>);
  return value;
}

function stripExternalBindings(config: Record<string, any>, keep: readonly string[] = []): Record<string, any> {
  const copy: Record<string, any> = {};
  for (const [key, value] of Object.entries(config)) {
    if (keep.includes(key)) {
      copy[key] = value;
      continue;
    }
    if ((EXTERNALLY_BOUND_CONFIG_KEYS as readonly string[]).includes(key)) continue;
    if (CREDENTIAL_KEY_PATTERN.test(key)) continue;
    copy[key] = stripValue(value);
  }
  return copy;
}

const keptKeys = (data: Record<string, any>, keepConnectionIds: ReadonlySet<string>): string[] =>
  isSheetAction(data.actionType) && keepConnectionIds.has(data.config.connectionId)
    ? ['connectionId', 'destinationFolder']
    : [];

/**
 * Deep-copies a graph, giving every node and edge a fresh id.
 *
 * Ids only need to be unique within one graph, so reusing them would work — but a run's step rows
 * are keyed by node id, and sharing ids across two automations makes any future cross-automation
 * lookup (or a human reading two run histories side by side) quietly ambiguous. Fresh ids cost
 * nothing here. They also mean a copied spreadsheet step starts without the original's file and
 * receipts, which are keyed by node id.
 *
 * `keepConnectionIds` lists accounts the person making the copy may use; steps using one keep the
 * account and its folder.
 */
export function copyAutomationGraph(source: unknown, keepConnectionIds: ReadonlySet<string> = new Set()): AutomationGraph {
  // `graph` is a JSON column, so its shape is only as good as whatever last wrote it. A malformed
  // one must not take out an unrelated form duplication, so anything that is not an array is
  // treated as absent rather than mapped over.
  const graph = (source ?? {}) as Partial<AutomationGraph>;
  const sourceNodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const sourceEdges = Array.isArray(graph.edges) ? graph.edges : [];
  const nodeIdMap = new Map<string, string>();

  const nodes = sourceNodes.map((node) => {
    const newId = generateId();
    nodeIdMap.set(node.id, newId);
    const data = (node as { data?: Record<string, any> }).data;
    return {
      ...node,
      id: newId,
      ...(node.type === 'action' && data?.config
        ? { data: { ...data, config: stripExternalBindings(data.config, keptKeys(data, keepConnectionIds)) } }
        : {}),
    };
  }) as AutomationGraph['nodes'];

  const edges = sourceEdges.map((edge) => ({
    ...edge,
    id: generateId(),
    source: nodeIdMap.get(edge.source) ?? edge.source,
    target: nodeIdMap.get(edge.target) ?? edge.target,
  }));

  return { nodes, edges };
}

/**
 * Creates a copy of one automation on `targetFormId`.
 *
 * Always DRAFT, never active. A copy points at a different form (or is a second automation on the
 * same one), so activating it silently would double every delivery the original makes — and a
 * copy's integration bindings have just been stripped, so it is usually not runnable yet anyway.
 * Run health and the digest watermark start clean: they describe the original's history, and a
 * copy inheriting a watermark would skip responses it never processed.
 */
export async function copyAutomation(
  source: {
    id: string;
    name: string;
    organizationId: string;
    triggerType: string;
    triggerConfig: unknown;
    graph: unknown;
  },
  targetFormId: string,
  createdBy: string,
  name?: string,
  keepConnectionIds?: ReadonlySet<string>,
  repository: Pick<typeof automationRepository, 'createAutomation'> = automationRepository
) {
  return repository.createAutomation({
    id: generateId(),
    formId: targetFormId,
    organizationId: source.organizationId,
    name: name ?? source.name,
    status: 'DRAFT',
    triggerType: source.triggerType,
    triggerConfig: (source.triggerConfig ?? undefined) as Prisma.InputJsonValue | undefined,
    graph: copyAutomationGraph(source.graph, keepConnectionIds) as unknown as Prisma.InputJsonValue,
    version: 1,
    createdBy,
  });
}

/**
 * Copies every automation from one form onto another — used when a form is duplicated (gap I).
 * Before this, duplicating a form silently dropped its automations: a customer who built a
 * six-step onboarding flow and cloned the form for next quarter lost all of it with no warning.
 *
 * Failures are logged, not thrown: losing the automations is bad, but failing the whole form
 * duplication over it is worse.
 */
export async function copyAutomationsToForm(
  sourceFormId: string,
  targetFormId: string,
  createdBy: string
): Promise<number> {
  try {
    const automations = await automationRepository.listByFormId(sourceFormId);
    if (automations.length === 0) return 0;

    for (const automation of automations) {
      await copyAutomation(automation, targetFormId, createdBy);
    }

    logger.info(
      `✅ Copied ${automations.length} automation(s) from form ${sourceFormId} to ${targetFormId} (as drafts)`
    );
    return automations.length;
  } catch (error) {
    logger.error(`❌ Failed to copy automations from form ${sourceFormId} to ${targetFormId}:`, error);
    return 0;
  }
}
