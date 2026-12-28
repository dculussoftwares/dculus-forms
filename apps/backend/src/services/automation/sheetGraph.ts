import type { ConnectionProvider } from '../../lib/connectionTicket.js';

/**
 * What the graph may say about a spreadsheet step. Users own `connectionId`, the file name, the
 * folder and the worksheet; the file itself lives in `automation_step_state` and tokens in
 * `connection`. Kept free of service imports so the copier and validator can use it.
 */
interface SheetAction {
  provider: ConnectionProvider;
  accountLabel: string;
  nameKey: string;
}

export const SHEET_ACTIONS: Record<string, SheetAction> = {
  'google-sheets': { provider: 'google', accountLabel: 'Google', nameKey: 'spreadsheetName' },
  'microsoft-sheets': { provider: 'microsoft', accountLabel: 'Microsoft', nameKey: 'workbookName' },
};

export const isSheetAction = (actionType: unknown): actionType is string =>
  typeof actionType === 'string' && Object.hasOwn(SHEET_ACTIONS, actionType);

/** Credentials and file bindings older automations kept inline; never accepted, returned or run from a graph. */
const MACHINE_KEYS = [
  'googleToken',
  'microsoftToken',
  'accessToken',
  'refreshToken',
  'connectedEmail',
  'spreadsheetId',
  'spreadsheetUrl',
  'workbookId',
  'workbookUrl',
  'workbookFolderUrl',
  'sheetColumns',
] as const;

/**
 * A spreadsheet step with its settings already read. The raw config is left out on purpose: the
 * account check, the step's binding and the handler must all act on the same values.
 */
export interface SheetNode {
  id: string;
  actionType: string;
  /** '' when no account was chosen. */
  connectionId: string;
  folder: { id: string; name: string } | null;
  /** '' when the default name is wanted. */
  fileName: string;
  /** '' for actions without worksheets. */
  worksheetName: string;
}

interface RawNode {
  id?: unknown;
  type?: unknown;
  data?: { actionType?: unknown; config?: unknown };
}

const rawNodes = (graph: unknown): RawNode[] => {
  const nodes = (graph as { nodes?: unknown } | null | undefined)?.nodes;
  return Array.isArray(nodes) ? nodes : [];
};

const isRecord = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The only reader of a spreadsheet step's settings. Ids are taken exactly as stored, never tidied up. */
const readSheetNode = (id: string, actionType: string, rawConfig: unknown): SheetNode => {
  const config = isRecord(rawConfig) ? rawConfig : {};
  const folder = isRecord(config.destinationFolder) ? config.destinationFolder : {};
  const folderId = text(folder.id);
  return {
    id,
    actionType,
    connectionId: text(config.connectionId),
    folder: folderId ? { id: folderId, name: text(folder.name) } : null,
    fileName: text(config[SHEET_ACTIONS[actionType].nameKey]).trim(),
    worksheetName: actionType === 'microsoft-sheets' ? text(config.worksheetName).trim() || 'Sheet1' : '',
  };
};

/** What a sheet handler gets as its config, built from the settings that were checked. */
export const toHandlerConfig = (node: SheetNode) => ({
  type: node.actionType,
  [SHEET_ACTIONS[node.actionType].nameKey]: node.fileName || undefined,
  destinationFolder: node.folder ?? undefined,
  worksheetName: node.worksheetName || undefined,
});

export const listSheetNodes = (graph: unknown): SheetNode[] =>
  rawNodes(graph).flatMap((node) =>
    node?.type === 'action' && typeof node.id === 'string' && isSheetAction(node.data?.actionType)
      ? [readSheetNode(node.id, node.data!.actionType as string, node.data!.config)]
      : []
  );

export const findSheetNode = (graph: unknown, nodeId: string): SheetNode | undefined =>
  listSheetNodes(graph).find((node) => node.id === nodeId);

/** The graph with every sheet step reduced to what a user may set. Returns the input when nothing changed. */
export const stripSheetBindings = <T>(graph: T): T => {
  let changed = false;
  const nodes = rawNodes(graph).map((node) => {
    if (node?.type !== 'action' || !isSheetAction(node.data?.actionType) || !isRecord(node.data?.config)) return node;
    const config = { ...node.data!.config };
    for (const key of MACHINE_KEYS) {
      if (key in config) {
        delete config[key];
        changed = true;
      }
    }
    return { ...node, data: { ...node.data, config } };
  });
  return changed ? ({ ...graph, nodes } as T) : graph;
};

/** Account + place a step's file belongs to. A step whose binding changes starts over with a new file. */
export const stepBinding = (node: SheetNode): string =>
  JSON.stringify([node.actionType, node.connectionId, node.folder?.id ?? '', node.worksheetName]);

/** Everything about where the rows go, the file name included. */
export const stepDestination = (node: SheetNode): string =>
  JSON.stringify([stepBinding(node), node.fileName]);
