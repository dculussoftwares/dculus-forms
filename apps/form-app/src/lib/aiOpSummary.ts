/** Turns the operations of an AI turn into the short change list shown under its reply. */

export type SummaryTranslate = (key: string, options?: { values?: Record<string, string | number> }) => string;

/** Where a change can be seen in the builder. */
export type ChangeTarget =
  | { tab: 'content'; select: { kind: 'intro' | 'thankYou' } | { kind: 'page'; pageId: string } | { kind: 'field'; fieldId: string } }
  | { tab: 'logic' };

export interface ChangeRow {
  kind: 'add' | 'edit' | 'remove';
  label: string;
  target?: ChangeTarget;
}

const NAMES_SHOWN = 4;

const field = (fieldId: unknown): ChangeTarget | undefined =>
  typeof fieldId === 'string' ? { tab: 'content', select: { kind: 'field', fieldId } } : undefined;
const page = (pageId: unknown): ChangeTarget | undefined =>
  typeof pageId === 'string' ? { tab: 'content', select: { kind: 'page', pageId } } : undefined;
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value : []);

const flatten = (ops: any[]): any[] => ops.flatMap((op) => (op?.type === 'BATCH' ? flatten(listOf(op.ops)) : [op]));

/**
 * One row per change, with fields added to the same page folded into one ("Added 5 questions: …").
 * `showLabel` turns recall tokens in a label into readable text.
 */
export function summarizeOps(ops: any[], t: SummaryTranslate, showLabel: (label: string) => string = (label) => label): ChangeRow[] {
  const rows: Array<ChangeRow | { added: any[] }> = [];
  const addedOnPage = new Map<string, any[]>();
  let moved = 0;
  let movedTarget: ChangeTarget | undefined;

  for (const op of flatten(ops)) {
    switch (op?.type) {
      case 'ADD_FIELD': {
        const group = addedOnPage.get(op.pageId);
        if (group) group.push(op);
        else {
          const fresh = [op];
          addedOnPage.set(op.pageId, fresh);
          rows.push({ added: fresh });
        }
        break;
      }
      case 'ADD_PAGE': rows.push({ kind: 'add', label: t('change.addedPage', { values: { name: op.title ?? '' } }), target: page(op.pageId) }); break;
      case 'ADD_RICH_TEXT': rows.push({ kind: 'add', label: t('change.addedText'), target: field(op.fieldId) }); break;
      case 'CREATE_GRID': rows.push({ kind: 'add', label: t('change.addedGrid', { values: { count: listOf(op.columnWidths).length || 2 } }), target: page(op.pageId) }); break;
      case 'ADD_CONDITION_RULE': rows.push({ kind: 'add', label: t('change.addedRule', { values: { rule: showLabel(String(op.summary ?? '')) } }), target: { tab: 'logic' } }); break;
      case 'CHANGE_CONDITION_RULE': rows.push({ kind: 'edit', label: t('change.changedRule', { values: { rule: showLabel(String(op.summary ?? '')) } }), target: { tab: 'logic' } }); break;
      case 'UPDATE_FIELDS':
      case 'UPDATE_FIELDS_BATCH': {
        const ids = op.type === 'UPDATE_FIELDS' ? listOf(op.fieldIds) : listOf(op.items).map((item) => item?.fieldId);
        rows.push({ kind: 'edit', label: t(ids.length === 1 ? 'change.updatedField' : 'change.updatedFields', { values: { count: ids.length } }), target: field(ids[0]) });
        break;
      }
      case 'RELOCATE_FIELD':
        if (op.mode === 'copy') rows.push({ kind: 'add', label: t('change.copiedField'), target: field(op.newFieldId) ?? page(op.targetPageId) });
        else {
          moved += 1;
          movedTarget ??= field(op.fieldId);
        }
        break;
      case 'REORDER': rows.push({ kind: 'edit', label: t(op.scope === 'pages' ? 'change.reorderedPages' : 'change.reorderedFields'), target: page(op.pageId) }); break;
      case 'RENAME_PAGE': rows.push({ kind: 'edit', label: t('change.renamedPage', { values: { name: op.newTitle ?? '' } }), target: page(op.pageId) }); break;
      case 'UPDATE_RICH_TEXT': rows.push({ kind: 'edit', label: t('change.updatedText'), target: field(op.fieldId) }); break;
      case 'PLACE_IN_GRID': rows.push({ kind: 'edit', label: t('change.placedInGrid'), target: page(op.pageId) }); break;
      case 'REMOVE_FROM_GRID': rows.push({ kind: 'edit', label: t('change.removedFromGrid'), target: field(listOf(op.items)[0]?.fieldId) }); break;
      case 'SET_THANK_YOU_MESSAGE': rows.push({ kind: 'edit', label: t('change.thankYou'), target: { tab: 'content', select: { kind: 'thankYou' } } }); break;
      case 'UPDATE_LAYOUT': {
        const intro = op.content !== undefined || op.customCTAButtonName !== undefined;
        const look = op.tokens !== undefined || op.pageMode !== undefined || op.cards !== undefined;
        if (intro) rows.push({ kind: 'edit', label: t('change.intro'), target: { tab: 'content', select: { kind: 'intro' } } });
        if (look || !intro) rows.push({ kind: 'edit', label: t('change.look'), target: { tab: 'content', select: { kind: 'intro' } } });
        break;
      }
      // Only in conversations from before deletions needed a confirmation
      case 'REMOVE_FIELDS':
      case 'REMOVE_PAGE': rows.push({ kind: 'remove', label: t('change.removed') }); break;
      default: break;
    }
  }
  if (moved > 0) rows.push({ kind: 'edit', label: t(moved === 1 ? 'change.movedField' : 'change.movedFields', { values: { count: moved } }), target: movedTarget });

  return rows.map((row) => {
    if (!('added' in row)) return row;
    const { added } = row;
    const names = added.slice(0, NAMES_SHOWN).map((op) => showLabel(String(op.label ?? ''))).join(', ');
    const more = added.length - NAMES_SHOWN;
    return {
      kind: 'add' as const,
      label:
        added.length === 1
          ? t('change.addedField', { values: { name: names } })
          : t(more > 0 ? 'change.addedFieldsMore' : 'change.addedFields', { values: { count: added.length, names, more } }),
      target: field(added[0].fieldId) ?? page(added[0].pageId),
    };
  });
}
