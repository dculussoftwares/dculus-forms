/**
 * Applies the AI chat's layout ops (rich text blocks and grid layouts) through the builder
 * store's own actions, so every Y.js write follows the builder's grid invariants
 * (docs/grid-layout-strategy.md §7.4): the grid actions resolve anchors inside the transaction
 * and keep each grid page canonical. Called from applyAIOp's default branch.
 *
 * The backend validates every op (apps/backend/src/lib/aiLayoutTools.ts); this side still treats
 * the streamed op as untrusted: rich text is sanitized with DOMPurify (the rich text field's
 * sanitizer) against the same small allowlist, and grid ops respect the builder's grid flag.
 */
import DOMPurify from 'dompurify';
import { FieldType, buildPageTree, parseRecallText, sanitizeGridColumnWidths, type PageNode } from '@dculus/types';
import { mentionSpansToRecallTokens } from '@dculus/utils';
import type { FormBuilderState, GridTarget } from '../store/types/store.types';
import { isGridLayoutEnabled } from './config';

export const AI_LAYOUT_OP_TYPES = new Set([
  'ADD_RICH_TEXT',
  'UPDATE_RICH_TEXT',
  'CREATE_GRID',
  'PLACE_IN_GRID',
  'REMOVE_FROM_GRID',
]);

/** Same subset the backend accepts (AI_RICH_TEXT_TAGS in aiLayoutTools.ts). */
const RICH_TEXT_SANITIZE_CONFIG = {
  ALLOWED_TAGS: ['h1', 'h2', 'h3', 'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'a'],
  ALLOWED_ATTR: ['href'],
  ALLOWED_URI_REGEXP: /^(https?:|mailto:)/i,
};

export const sanitizeAIRichText = (content: unknown): string =>
  typeof content === 'string' ? String(DOMPurify.sanitize(content, RICH_TEXT_SANITIZE_CONFIG)).trim() : '';

type LayoutStore = Pick<
  FormBuilderState,
  | 'pages' | 'addField' | 'addFieldAtIndex' | 'updateField' | 'moveFieldBetweenPages'
  | 'addGrid' | 'addFieldToGrid' | 'placeField' | 'setGridColumnWidths' | 'ungroupGrid'
  | 'setAIHighlightedFieldId'
>;

const pageOf = (store: Pick<LayoutStore, 'pages'>, pageId: string): any =>
  (store.pages as any[]).find((p: any) => p.id === pageId);

const pageIdOfField = (store: Pick<LayoutStore, 'pages'>, fieldId: string): string | null =>
  (store.pages as any[]).find((p: any) => (p.fields ?? []).some((f: any) => f.id === fieldId))?.id ?? null;

const nodeIdOf = (node: PageNode): string => (node.kind === 'field' ? node.field.id : node.grid.id);

const nodeContains = (node: PageNode, fieldId: string): boolean =>
  node.kind === 'field'
    ? node.field.id === fieldId
    : node.grid.id === fieldId || node.columns.some((c) => c.fields.some((f) => f.id === fieldId));

/** Top-level node right after the node holding `fieldId` (its grid block, for a child); null = end of page. */
const beforeNodeAfter = (fields: any[], fieldId: string | null | undefined): string | null => {
  if (!fieldId) return null;
  const nodes = buildPageTree(fields ?? []);
  const index = nodes.findIndex((node) => nodeContains(node, fieldId));
  const next = index === -1 ? undefined : nodes[index + 1];
  return next ? nodeIdOf(next) : null;
};

/** A live grid on the page and a clamped 0-based column, or null when the grid is not there. */
export const gridFieldTarget = (
  store: Pick<LayoutStore, 'pages'>,
  pageId: string,
  gridId: unknown,
  gridColumn: unknown
): GridTarget | null => {
  if (typeof gridId !== 'string') return null;
  const grid = (pageOf(store, pageId)?.fields ?? []).find(
    (f: any) => f.id === gridId && f.type === FieldType.GRID_FIELD && !f.deleted
  );
  if (!grid) return null;
  const count = sanitizeGridColumnWidths(grid.columnWidths).length;
  const column = typeof gridColumn === 'number' && Number.isInteger(gridColumn) ? gridColumn : 0;
  return { gridId, column: Math.min(Math.max(column, 0), count - 1) };
};

const recallCounts = (content: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const segment of parseRecallText(mentionSpansToRecallTokens(content))) {
    if (segment.kind === 'ref') counts.set(segment.fieldId, (counts.get(segment.fieldId) ?? 0) + 1);
  }
  return counts;
};

const dropsRecallTokens = (existing: string, next: string): boolean => {
  const nextCounts = recallCounts(next);
  return [...recallCounts(existing)].some(([fieldId, count]) => (nextCounts.get(fieldId) ?? 0) < count);
};

const highlight = (store: Pick<LayoutStore, 'setAIHighlightedFieldId'>, fieldId: string | null | undefined): void => {
  if (!fieldId) return;
  store.setAIHighlightedFieldId(fieldId);
  setTimeout(() => store.setAIHighlightedFieldId(null), 2000);
};

export function applyAILayoutOp(op: any, store: LayoutStore): void {
  switch (op?.type) {
    case 'ADD_RICH_TEXT': {
      const page = pageOf(store, op.pageId);
      const content = sanitizeAIRichText(op.content);
      if (!page || !content) {
        console.warn('[applyAIOp] ADD_RICH_TEXT: page not found or empty content, skipping', op.pageId);
        return;
      }
      const data = { content } as any;
      if (op.gridId) {
        const target = isGridLayoutEnabled() ? gridFieldTarget(store, page.id, op.gridId, op.gridColumn) : null;
        if (!target) {
          console.warn('[applyAIOp] ADD_RICH_TEXT: grid not found or grid layout disabled, skipping', op.gridId);
          return;
        }
        highlight(store, store.addFieldToGrid(page.id, FieldType.RICH_TEXT_FIELD, data, target));
        return;
      }
      // Same placement as ADD_FIELD: after the anchor (after its grid block when it is in one), else at the end
      const index = op.insertAfterFieldId ? (page.fields ?? []).findIndex((f: any) => f.id === op.insertAfterFieldId) : -1;
      if (index !== -1) {
        store.addFieldAtIndex(page.id, FieldType.RICH_TEXT_FIELD, data, index + 1);
      } else {
        store.addField(page.id, FieldType.RICH_TEXT_FIELD, data);
      }
      const after = pageOf(store, page.id)?.fields ?? [];
      const added = after.find(
        (f: any) => f.type === FieldType.RICH_TEXT_FIELD && !(page.fields ?? []).some((old: any) => old.id === f.id)
      );
      highlight(store, added?.id);
      return;
    }

    case 'UPDATE_RICH_TEXT': {
      const pageId = pageIdOfField(store, op.fieldId);
      const field = pageId ? (pageOf(store, pageId).fields ?? []).find((f: any) => f.id === op.fieldId) : null;
      const content = sanitizeAIRichText(op.content);
      if (!pageId || field?.type !== FieldType.RICH_TEXT_FIELD || !content) {
        console.warn('[applyAIOp] UPDATE_RICH_TEXT: not a rich text block or empty content, skipping', op.fieldId);
        return;
      }
      // Answer-recall tokens are kept unless the user removed them (the backend refuses such edits too)
      if (typeof field.content === 'string' && dropsRecallTokens(field.content, content)) {
        console.warn('[applyAIOp] UPDATE_RICH_TEXT: would drop recall tokens, skipping', op.fieldId);
        return;
      }
      store.updateField(pageId, op.fieldId, { content } as any);
      highlight(store, op.fieldId);
      return;
    }

    case 'CREATE_GRID': {
      if (!isGridLayoutEnabled()) return;
      const page = pageOf(store, op.pageId);
      if (!page) {
        console.warn('[applyAIOp] CREATE_GRID: pageId not found, skipping', op.pageId);
        return;
      }
      const widths = sanitizeGridColumnWidths(op.columnWidths);
      const columns = widths.length as 1 | 2 | 3 | 4;
      const gridId = store.addGrid(page.id, columns, {
        beforeNodeId: beforeNodeAfter(page.fields ?? [], op.insertAfterFieldId),
        id: typeof op.gridId === 'string' ? op.gridId : undefined,
      });
      if (!gridId) return;
      // addGrid splits equally; custom widths are set the way the grid settings panel sets them
      const equal = sanitizeGridColumnWidths([], columns);
      if (widths.some((w, i) => w !== equal[i])) store.setGridColumnWidths(page.id, gridId, widths);
      highlight(store, gridId);
      return;
    }

    case 'PLACE_IN_GRID': {
      if (!isGridLayoutEnabled()) return;
      const gridPageId = pageIdOfField(store, op.gridId);
      if (!gridPageId) {
        console.warn('[applyAIOp] PLACE_IN_GRID: grid not found, skipping', op.gridId);
        return;
      }
      let last: string | null = null;
      for (const item of Array.isArray(op.assignments) ? op.assignments : []) {
        const fieldId = item?.fieldId;
        if (typeof fieldId !== 'string' || fieldId === op.gridId) continue;
        const sourcePageId = pageIdOfField(store, fieldId);
        if (!sourcePageId) continue;
        // A field on another page moves to the grid's page first (the move clears any old grid membership)
        if (sourcePageId !== gridPageId) store.moveFieldBetweenPages(sourcePageId, gridPageId, fieldId);
        const target = gridFieldTarget(store, gridPageId, op.gridId, item.gridColumn);
        if (target && store.placeField({ pageId: gridPageId, fieldId, target })) last = fieldId;
      }
      highlight(store, last);
      return;
    }

    case 'REMOVE_FROM_GRID': {
      for (const item of Array.isArray(op.items) ? op.items : []) {
        const fieldId = item?.fieldId;
        if (typeof fieldId !== 'string') continue;
        const pageId = pageIdOfField(store, fieldId);
        if (!pageId) continue;
        const fields = pageOf(store, pageId).fields ?? [];
        const field = fields.find((f: any) => f.id === fieldId);
        if (field?.type === FieldType.GRID_FIELD) {
          // The builder's "Ungroup": children become top-level in place, the empty grid goes
          store.ungroupGrid(pageId, fieldId);
        } else if (field?.gridId) {
          // Lands right after its grid block, at the top level
          store.placeField({ pageId, fieldId, target: { beforeNodeId: beforeNodeAfter(fields, field.gridId) } });
          highlight(store, fieldId);
        }
      }
      return;
    }

    default:
      return;
  }
}
