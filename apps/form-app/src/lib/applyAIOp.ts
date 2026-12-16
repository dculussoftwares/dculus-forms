import {
  ADDRESS_PARTS,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  FieldType,
  MATRIX_MIN_COLUMNS,
  MATRIX_MIN_ROWS,
  SLIDER_BOUND_LIMIT,
  createMatrixItemId,
  parseRecallText,
  sanitizeConditions,
  sanitizeDesignTokens,
  sanitizeCardOptions,
  PageModeType,
} from '@dculus/types';
import { buildAnswerKeyGrading, clampSinglePickGrading } from '@dculus/types/quiz.js';
import { mentionSpansToRecallTokens } from '@dculus/utils';
import type { FormBuilderState } from '../store/types/store.types';
import { getApiBaseUrl, isCardFormsEnabled, isGridLayoutEnabled } from './config';
import { applyAILayoutOp, AI_LAYOUT_OP_TYPES, gridFieldTarget } from './applyAILayoutOp';

function invalidateSchema(formId: string): void {
  fetch(`${getApiBaseUrl()}/api/ai/invalidate-schema`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ formId }),
  }).catch(() => { /* fire-and-forget, ignore failures */ });
}

const AI_TYPE_MAP: Record<string, FieldType> = {
  // Short forms used by addField tool
  text: FieldType.TEXT_INPUT_FIELD,
  textarea: FieldType.TEXT_AREA_FIELD,
  email: FieldType.EMAIL_FIELD,
  number: FieldType.NUMBER_FIELD,
  date: FieldType.DATE_FIELD,
  select: FieldType.SELECT_FIELD,
  radio: FieldType.RADIO_FIELD,
  checkbox: FieldType.CHECKBOX_FIELD,
  file: FieldType.FILE_UPLOAD_FIELD,
  phone: FieldType.PHONE_NUMBER_FIELD,
  rating: FieldType.RATING_FIELD,
  hidden: FieldType.HIDDEN_FIELD,
  url: FieldType.URL_FIELD,
  time: FieldType.TIME_FIELD,
  yesNo: FieldType.YES_NO_FIELD,
  yesno: FieldType.YES_NO_FIELD,
  slider: FieldType.SLIDER_FIELD,
  imageChoice: FieldType.IMAGE_CHOICE_FIELD,
  imagechoice: FieldType.IMAGE_CHOICE_FIELD,
  signature: FieldType.SIGNATURE_FIELD,
  matrix: FieldType.MATRIX_FIELD,
  address: FieldType.ADDRESS_FIELD,
  ranking: FieldType.RANKING_FIELD,
  // Full store type names used by copyField (sourceField.type from Y.js)
  text_input_field: FieldType.TEXT_INPUT_FIELD,
  TEXT_INPUT_FIELD: FieldType.TEXT_INPUT_FIELD,
  text_area_field: FieldType.TEXT_AREA_FIELD,
  TEXT_AREA_FIELD: FieldType.TEXT_AREA_FIELD,
  email_field: FieldType.EMAIL_FIELD,
  EMAIL_FIELD: FieldType.EMAIL_FIELD,
  number_field: FieldType.NUMBER_FIELD,
  NUMBER_FIELD: FieldType.NUMBER_FIELD,
  date_field: FieldType.DATE_FIELD,
  DATE_FIELD: FieldType.DATE_FIELD,
  select_field: FieldType.SELECT_FIELD,
  SELECT_FIELD: FieldType.SELECT_FIELD,
  radio_field: FieldType.RADIO_FIELD,
  RADIO_FIELD: FieldType.RADIO_FIELD,
  checkbox_field: FieldType.CHECKBOX_FIELD,
  CHECKBOX_FIELD: FieldType.CHECKBOX_FIELD,
  file_upload_field: FieldType.FILE_UPLOAD_FIELD,
  FILE_UPLOAD_FIELD: FieldType.FILE_UPLOAD_FIELD,
  phone_number_field: FieldType.PHONE_NUMBER_FIELD,
  PHONE_NUMBER_FIELD: FieldType.PHONE_NUMBER_FIELD,
  rating_field: FieldType.RATING_FIELD,
  RATING_FIELD: FieldType.RATING_FIELD,
  hidden_field: FieldType.HIDDEN_FIELD,
  HIDDEN_FIELD: FieldType.HIDDEN_FIELD,
  url_field: FieldType.URL_FIELD,
  URL_FIELD: FieldType.URL_FIELD,
  time_field: FieldType.TIME_FIELD,
  TIME_FIELD: FieldType.TIME_FIELD,
  yes_no_field: FieldType.YES_NO_FIELD,
  YES_NO_FIELD: FieldType.YES_NO_FIELD,
  slider_field: FieldType.SLIDER_FIELD,
  SLIDER_FIELD: FieldType.SLIDER_FIELD,
  image_choice_field: FieldType.IMAGE_CHOICE_FIELD,
  IMAGE_CHOICE_FIELD: FieldType.IMAGE_CHOICE_FIELD,
  signature_field: FieldType.SIGNATURE_FIELD,
  SIGNATURE_FIELD: FieldType.SIGNATURE_FIELD,
  matrix_field: FieldType.MATRIX_FIELD,
  MATRIX_FIELD: FieldType.MATRIX_FIELD,
  address_field: FieldType.ADDRESS_FIELD,
  ADDRESS_FIELD: FieldType.ADDRESS_FIELD,
  ranking_field: FieldType.RANKING_FIELD,
  RANKING_FIELD: FieldType.RANKING_FIELD,
};

/**
 * AI rows/columns arrive as plain labels. Reuse the id of the item with the same label, then of
 * the item at the same position, so an edit that renames or re-adds a row keeps its answers.
 */
export const relabelMatrixItems = (existing: unknown, labels: unknown, prefix: 'r' | 'c'): Array<{ id: string; label: string }> => {
  const current = Array.isArray(existing)
    ? existing.filter((item): item is { id: string; label: string } => !!item && typeof (item as any).id === 'string')
    : [];
  const clean = (Array.isArray(labels) ? labels : [])
    .map((item) => (typeof item === 'string' ? item : (item as { label?: unknown } | null)?.label))
    .filter((label): label is string => typeof label === 'string' && label.trim() !== '')
    .map((label) => label.trim());
  const used = new Set<string>();
  const assigned: Array<string | undefined> = clean.map(() => undefined);
  // Pass 1: a label that already exists keeps its own id, so a later label cannot take it positionally.
  clean.forEach((label, index) => {
    const wanted = label.toLowerCase();
    const match = current.find((item) => !used.has(item.id) && item.label.trim().toLowerCase() === wanted);
    if (match) {
      assigned[index] = match.id;
      used.add(match.id);
    }
  });
  // Pass 2: a renamed row takes the id at its position, but only if that id is still unclaimed.
  clean.forEach((_, index) => {
    if (assigned[index]) return;
    const byIndex = current[index];
    if (byIndex && !used.has(byIndex.id)) {
      assigned[index] = byIndex.id;
      used.add(byIndex.id);
    }
  });
  // Pass 3: genuinely new items get fresh ids.
  return clean.map((label, index) => {
    let id = assigned[index];
    if (!id) {
      do id = createMatrixItemId(prefix);
      while (used.has(id));
      used.add(id);
    }
    return { id, label };
  });
};

// Ranking joins: its options are the labels to put in order (it carries no answer key: not gradable)
const CHOICE_TYPES = new Set([
  FieldType.SELECT_FIELD,
  FieldType.RADIO_FIELD,
  FieldType.CHECKBOX_FIELD,
  FieldType.IMAGE_CHOICE_FIELD,
  FieldType.RANKING_FIELD,
]);

/** The picture of each option name on an image choice field, so a rename or reorder by the AI keeps its pictures. */
const imagesForOptions = (existing: any, nextOptions: unknown): string[] | undefined => {
  if (!Array.isArray(nextOptions)) return undefined;
  const labels: unknown[] = Array.isArray(existing?.options) ? existing.options : [];
  const images: unknown[] = Array.isArray(existing?.optionImages) ? existing.optionImages : [];
  return nextOptions.map((label) => {
    const at = labels.indexOf(label);
    const url = at >= 0 ? images[at] : '';
    return typeof url === 'string' ? url : '';
  });
};

const getRecallTokenCounts = (content: string): Map<string, number> => {
  const counts = new Map<string, number>();
  const tokenizedContent = mentionSpansToRecallTokens(content);
  for (const segment of parseRecallText(tokenizedContent)) {
    if (segment.kind === 'ref') {
      counts.set(segment.fieldId, (counts.get(segment.fieldId) ?? 0) + 1);
    }
  }
  return counts;
};

const omitsExistingRecallTokens = (existingContent: string, nextContent: string): boolean => {
  const nextCounts = getRecallTokenCounts(nextContent);
  return [...getRecallTokenCounts(existingContent)].some(
    ([fieldId, count]) => (nextCounts.get(fieldId) ?? 0) < count
  );
};

/** Returns the pageId that contains the given fieldId, or null if not found. */
function findPageForField(pages: any[], fieldId: string): string | null {
  for (const page of pages) {
    if ((page.fields ?? []).some((f: any) => f.id === fieldId)) return page.id;
  }
  return null;
}

type AIOpStore = Pick<
  FormBuilderState,
  | 'pages' | 'layout' | 'addField' | 'addFieldAtIndex' | 'updateField' | 'removeField'
  | 'reorderFields' | 'updateLayout' | 'updatePageTitle' | 'reorderPages'
  | 'addPageAtPosition' | 'removePage' | 'setSelectedPage'
  | 'setAIHighlightedFieldId' | 'setPendingValidationSuggestions' | 'addPendingConditionSuggestion'
  | 'moveFieldBetweenPages' | 'addPendingDestructiveAction' | 'addPendingPluginProposal'
  | 'addPendingAutomationProposal'
  | 'addFieldToGrid'
  | 'addPendingRecordProposal'
  | 'addPendingConditionChange'
>;

// Same null rules as the backend's normalizeFieldUpdates (aiFormEditTools.ts): null placeholder/hint
// clears the text, null on these keys means "leave unchanged", and other nulls pass through
// (they already mean "clear", e.g. a rating's lowLabel or a number's min).
const NULL_CLEARS_TEXT = new Set(['placeholder', 'hint']);
const NULL_KEEPS_VALUE = new Set([
  'label', 'required', 'options', 'validation', 'ratingStyle', 'minValue', 'maxValue', 'showValue',
  'multiple', 'rows', 'columns', 'requireAllRows', 'allowTyped', 'sliderMin', 'sliderMax',
]);

/** Normalise AI field updates so a null or blank label can never blank a question. */
export function normalizeAIFieldUpdates(raw: unknown): Record<string, any> {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (value === null) {
      if (NULL_CLEARS_TEXT.has(key)) out[key] = '';
      else if (!NULL_KEEPS_VALUE.has(key)) out[key] = null;
      continue;
    }
    if (key === 'label' && (typeof value !== 'string' || value.trim() === '')) continue;
    out[key] = value;
  }
  return out;
}

function highlightField(store: AIOpStore, fieldId: string | null): void {
  if (!fieldId) return;
  store.setAIHighlightedFieldId(fieldId);
  setTimeout(() => store.setAIHighlightedFieldId(null), 2000);
}

/** Applies one field's AI updates (UPDATE_FIELDS / UPDATE_FIELDS_BATCH). Returns true when applied. */
function applyFieldUpdates(store: AIOpStore, fieldId: string, rawUpdates: unknown): boolean {
  const pageId = findPageForField(store.pages, fieldId);
  if (!pageId) return false;
  const updates = normalizeAIFieldUpdates(rawUpdates);
  // Stars always start at 1, so switching to stars pins the start value
  if (updates.ratingStyle === 'stars') updates.minValue = 1;
  // The slider's range arrives under its own names (Rating's min/max would be ambiguous)
  if (updates.sliderMin !== undefined) updates.minValue = updates.sliderMin;
  if (updates.sliderMax !== undefined) updates.maxValue = updates.sliderMax;
  delete updates.sliderMin;
  delete updates.sliderMax;
  const existingField = ((store.pages as any[]).find((p: any) => p.id === pageId)?.fields ?? []).find(
    (f: any) => f.id === fieldId
  );
  if (existingField?.type === FieldType.SLIDER_FIELD && (updates.minValue !== undefined || updates.maxValue !== undefined)) {
    const min = updates.minValue ?? existingField.minValue ?? 0;
    const max = updates.maxValue ?? existingField.maxValue ?? 100;
    if (!(max > min) || Math.abs(min) > SLIDER_BOUND_LIMIT || Math.abs(max) > SLIDER_BOUND_LIMIT) {
      console.warn('[applyAIOp] UPDATE_FIELDS: slider max must be above min, skipping', fieldId, min, max);
      return false;
    }
  }
  // New option names on an image choice field keep the pictures of the names that stay
  if (existingField?.type === FieldType.IMAGE_CHOICE_FIELD && Array.isArray(updates.options)) {
    updates.optionImages = imagesForOptions(existingField, updates.options);
  }
  // Going single-pick leaves one correct option
  if (
    existingField?.type === FieldType.IMAGE_CHOICE_FIELD &&
    (updates.multiple ?? existingField.multiple) !== true &&
    existingField.grading?.acceptedAnswers?.length > 1
  ) {
    updates.grading = clampSinglePickGrading(existingField.grading);
  }
  // Matrix rows/columns come as labels; keep the ids of the ones that stay
  if (updates.rows || updates.columns) {
    if (existingField?.type === FieldType.MATRIX_FIELD) {
      // A matrix needs rows and at least two scale points: an undersized list keeps the previous items
      if (updates.rows) {
        const rows = relabelMatrixItems(existingField.rows, updates.rows, 'r');
        if (rows.length >= MATRIX_MIN_ROWS) updates.rows = rows;
        else delete updates.rows;
      }
      if (updates.columns) {
        const columns = relabelMatrixItems(existingField.columns, updates.columns, 'c');
        if (columns.length >= MATRIX_MIN_COLUMNS) updates.columns = columns;
        else delete updates.columns;
      }
    } else {
      delete updates.rows;
      delete updates.columns;
    }
  }
  if (Object.keys(updates).length === 0) return false;
  store.updateField(pageId, fieldId, updates);
  return true;
}

/**
 * Applies a single AI operation to the form builder store.
 *
 * Mutation ops (ADD_FIELD, UPDATE_FIELDS, UPDATE_FIELDS_BATCH, etc.) are applied immediately.
 * Proposal ops (PROPOSE_*) are enqueued as pending actions/suggestions and
 * require explicit user acceptance — they never mutate the form directly.
 * After any mutation the backend schema cache is invalidated via `invalidateSchema`.
 */
export function applyAIOp(
  op: any,
  store: AIOpStore,
  formId?: string,
  toolCallId?: string
): 'INTRO_RECALL_TOKENS_PRESERVED' | 'THANK_YOU_RECALL_TOKENS_PRESERVED' | void {
  if (!op?.type) return;

  switch (op.type) {
    case 'ADD_FIELD': {
      const targetPageId: string | undefined = (store.pages as any[]).find((p: any) => p.id === op.pageId)?.id;
      if (!targetPageId) {
        console.warn('[applyAIOp] ADD_FIELD: pageId not found in store, skipping', op.pageId);
        break;
      }

      const fieldType = AI_TYPE_MAP[op.fieldType] ?? FieldType.TEXT_INPUT_FIELD;
      const isChoice = CHOICE_TYPES.has(fieldType);
      const grading = isChoice && op.correctAnswers?.length
        ? buildAnswerKeyGrading(fieldType, op.correctAnswers, 1, op.multiple === true)
        : undefined;
      // A slider needs max above min; an invalid pair would otherwise reset to 0-100 without a word
      if (fieldType === FieldType.SLIDER_FIELD) {
        const min = op.sliderMin ?? 0;
        const max = op.sliderMax ?? 100;
        if (!(max > min) || Math.abs(min) > SLIDER_BOUND_LIMIT || Math.abs(max) > SLIDER_BOUND_LIMIT) {
          console.warn('[applyAIOp] ADD_FIELD: slider max must be above min, skipping', min, max);
          break;
        }
      }
      const fieldData = {
        label: op.label,
        required: op.required ?? false,
        placeholder: op.placeholder ?? '',
        defaultValue: '',
        prefix: '',
        hint: '',
        ...(isChoice && { options: op.options ?? ['Option 1', 'Option 2'] }),
        ...(grading ? { grading } : {}),
        ...(fieldType === FieldType.RATING_FIELD && {
          ratingStyle: op.ratingStyle ?? 'stars',
          minValue: op.ratingMin ?? 1,
          maxValue: op.ratingMax ?? 5,
          lowLabel: op.lowLabel || undefined,
          highLabel: op.highLabel || undefined,
        }),
        // A signature pad and a matrix grid are widgets, not text boxes: no placeholder
        ...(fieldType === FieldType.SIGNATURE_FIELD && {
          placeholder: '',
          allowTyped: op.allowTyped ?? true,
        }),
        ...(fieldType === FieldType.MATRIX_FIELD && {
          placeholder: '',
          rows: relabelMatrixItems([], op.rows?.length ? op.rows : DEFAULT_MATRIX_ROW_LABELS, 'r'),
          columns: relabelMatrixItems([], op.columns?.length ? op.columns : DEFAULT_MATRIX_COLUMN_LABELS, 'c'),
          requireAllRows: op.requireAllRows ?? true,
        }),
        ...(fieldType === FieldType.HIDDEN_FIELD && {
          required: false,
          placeholder: '',
          paramName: op.paramName || undefined,
        }),
        // Slider and Image choice are widgets, not text boxes: no placeholder
        ...(fieldType === FieldType.SLIDER_FIELD && {
          placeholder: '',
          minValue: op.sliderMin ?? 0,
          maxValue: op.sliderMax ?? 100,
          step: op.sliderStep ?? 1,
          showValue: true,
          lowLabel: op.lowLabel || undefined,
          highLabel: op.highLabel || undefined,
        }),
        ...(fieldType === FieldType.IMAGE_CHOICE_FIELD && {
          placeholder: '',
          optionImages: (op.options ?? ['Option 1', 'Option 2']).map(() => ''),
          multiple: op.multiple === true,
        }),
        // Time and Yes/No are widgets, not text boxes: no placeholder
        ...(fieldType === FieldType.TIME_FIELD && {
          placeholder: '',
          timeFormat: '12h' as const,
          minTime: op.minTime || undefined,
          maxTime: op.maxTime || undefined,
        }),
        ...(fieldType === FieldType.YES_NO_FIELD && {
          placeholder: '',
          yesLabel: op.yesLabel || undefined,
          noLabel: op.noLabel || undefined,
        }),
        // Address is a widget with sub-parts, not a text box: no placeholder. Every part shown unless the AI narrows it.
        ...(fieldType === FieldType.ADDRESS_FIELD && {
          placeholder: '',
          shownParts: op.shownParts?.length ? op.shownParts : [...ADDRESS_PARTS],
          requiredParts: op.requiredParts ?? [...DEFAULT_ADDRESS_REQUIRED_PARTS],
          defaultCountry: op.defaultCountry || undefined,
        }),
        ...(fieldType === FieldType.RANKING_FIELD && { placeholder: '' }),
      };

      // addField with gridId: the new question goes straight into that grid column (builder's addFieldToGrid)
      if (op.gridId) {
        const target = isGridLayoutEnabled() ? gridFieldTarget(store, targetPageId, op.gridId, op.gridColumn) : null;
        if (!target) {
          console.warn('[applyAIOp] ADD_FIELD: grid not found or grid layout disabled, skipping', op.gridId);
          break;
        }
        highlightField(store, store.addFieldToGrid(targetPageId, fieldType, fieldData, target) ?? null);
        break;
      }

      if (op.insertAfterFieldId) {
        const page = (store.pages as any[]).find((p: any) => p.id === targetPageId);
        const idx = (page?.fields ?? []).findIndex((f: any) => f.id === op.insertAfterFieldId);
        if (idx !== -1) {
          store.addFieldAtIndex(targetPageId, fieldType, fieldData, idx + 1);
          // highlight the newly inserted field (now at idx+1)
          const updatedPage = (store.pages as any[]).find((p: any) => p.id === targetPageId);
          const newFieldId = updatedPage?.fields?.[idx + 1]?.id;
          if (newFieldId) {
            store.setAIHighlightedFieldId(newFieldId);
            setTimeout(() => store.setAIHighlightedFieldId(null), 2000);
          }
          break;
        }
      }
      store.addField(targetPageId, fieldType, fieldData);
      // highlight the last field on the page (the one just added)
      const updatedPage = (store.pages as any[]).find((p: any) => p.id === targetPageId);
      const fields = updatedPage?.fields ?? [];
      const newFieldId = fields[fields.length - 1]?.id;
      if (newFieldId) {
        store.setAIHighlightedFieldId(newFieldId);
        setTimeout(() => store.setAIHighlightedFieldId(null), 2000);
      }
      break;
    }

    case 'UPDATE_FIELDS': {
      const fieldIds: string[] = Array.isArray(op.fieldIds) ? op.fieldIds : [];
      let lastUpdatedId: string | null = null;
      for (const fieldId of fieldIds) {
        if (applyFieldUpdates(store, fieldId, op.updates)) lastUpdatedId = fieldId;
      }
      // Highlight the last successfully updated field (single edit = 1-elem array)
      highlightField(store, lastUpdatedId);
      break;
    }

    case 'UPDATE_FIELDS_BATCH': {
      // Each item is applied exactly like a one-field UPDATE_FIELDS. The whole AI turn is already
      // one undo step (useAIChat wraps it in a Y.js undo batch), so no extra transaction here.
      const items: unknown[] = Array.isArray(op.items) ? op.items : [];
      let lastUpdatedId: string | null = null;
      for (const item of items) {
        const fieldId = (item as { fieldId?: unknown } | null)?.fieldId;
        if (typeof fieldId !== 'string') continue;
        if (applyFieldUpdates(store, fieldId, (item as { updates?: unknown }).updates)) lastUpdatedId = fieldId;
      }
      highlightField(store, lastUpdatedId);
      break;
    }

    // ── Destructive proposals: DO NOT mutate. Enqueue for user confirmation. ──
    case 'PROPOSE_DELETE_FIELDS': {
      const fields = (op.fields ?? []).filter((f: any) => findPageForField(store.pages, f.fieldId));
      if (fields.length === 0) break;
      const id = toolCallId ?? `delete-fields-${fields.map((f: any) => f.fieldId).join(',')}`;
      store.addPendingDestructiveAction({ id, kind: 'delete-fields', fields });
      break; // no schema invalidation — nothing changed yet
    }

    case 'PROPOSE_DELETE_PAGE': {
      const exists = (store.pages as any[]).some((p: any) => p.id === op.pageId);
      if (!exists) break;
      const id = toolCallId ?? `delete-page-${op.pageId}`;
      store.addPendingDestructiveAction({
        id,
        kind: 'delete-page',
        pageId: op.pageId,
        pageTitle: op.pageTitle ?? 'Untitled page',
        fieldCount: op.fieldCount ?? 0,
        responseCount: op.responseCount ?? 0,
      });
      break;
    }

    case 'PROPOSE_FIELD_TYPE_CHANGE': {
      const pageId = findPageForField(store.pages, op.fieldId);
      if (!pageId) break;
      const id = toolCallId ?? `convert-${op.fieldId}-${op.newFieldType}`;
      store.addPendingDestructiveAction({
        id,
        kind: 'convert',
        fieldId: op.fieldId,
        label: op.label ?? op.fieldId,
        currentType: op.currentType ?? '',
        newFieldType: op.newFieldType,
        responseCount: op.responseCount ?? 0,
      });
      break;
    }

    case 'REORDER': {
      if (op.scope === 'pages') {
        const desired: string[] = op.ids ?? [];
        const current: string[] = (store.pages as any[]).map((p: any) => p.id);
        for (let i = 0; i < desired.length; i++) {
          const fromIdx = current.indexOf(desired[i]);
          if (fromIdx !== -1 && fromIdx !== i) {
            store.reorderPages(fromIdx, i);
            const [moved] = current.splice(fromIdx, 1);
            current.splice(i, 0, moved);
          }
        }
      } else {
        // scope === 'fields'
        const page = (store.pages as any[]).find((p: any) => p.id === op.pageId);
        if (!page) break;
        const current: string[] = (page.fields ?? []).map((f: any) => f.id);
        const desired: string[] = op.ids ?? [];
        for (let i = 0; i < desired.length; i++) {
          const fromIdx = current.indexOf(desired[i]);
          if (fromIdx !== -1 && fromIdx !== i) {
            store.reorderFields(op.pageId, fromIdx, i);
            const [moved] = current.splice(fromIdx, 1);
            current.splice(i, 0, moved);
          }
        }
      }
      break;
    }

    case 'UPDATE_LAYOUT': {
      // Whitelist only the fields the AI updateLayout tool exposes.
      // If the tool schema grows, add the new fields here too.
      const updates: Record<string, unknown> = {};
      let introContentRejected = false;
      if (op.content !== undefined) {
        const existingContent = store.layout?.content;
        if (
          typeof existingContent === 'string' &&
          typeof op.content === 'string' &&
          omitsExistingRecallTokens(existingContent, op.content)
        ) {
          introContentRejected = true;
        } else {
          updates.content = op.content;
        }
      }
      if (op.customCTAButtonName !== undefined) updates.customCTAButtonName = op.customCTAButtonName;
      // A form that follows a brand kit takes its style from the kit (the builder disables its
      // style controls too); the backend refuses these, so this only guards against a stale turn
      if (op.tokens !== undefined && !store.layout?.tokens?.kitId) {
        // AI sends only changed tokens; merge over the current look and re-validate.
        const merged = sanitizeDesignTokens({ ...(store.layout?.tokens ?? {}), ...op.tokens });
        if (merged) updates.tokens = merged;
      }
      // Form style: only offered while card forms are enabled, same gate as the Design drawer
      if (isCardFormsEnabled()) {
        if (op.pageMode === PageModeType.CARDS || op.pageMode === PageModeType.MULTIPAGE) {
          updates.pageMode = op.pageMode;
        }
        if (op.cards !== undefined) {
          const merged = sanitizeCardOptions({ ...(store.layout?.cards ?? {}), ...op.cards });
          if (merged) updates.cards = merged;
        }
      }
      if (Object.keys(updates).length > 0) store.updateLayout(updates);
      if (introContentRejected) return 'INTRO_RECALL_TOKENS_PRESERVED';
      break;
    }

    case 'RENAME_PAGE': {
      const pageExists = (store.pages as any[]).some((p: any) => p.id === op.pageId);
      if (!pageExists) return;
      store.updatePageTitle(op.pageId, op.newTitle);
      break;
    }

    case 'ADD_PAGE': {
      // Pass the pre-generated pageId from the backend so subsequent ADD_FIELD ops
      // can reference the new page by the same ID the AI already knows.
      store.addPageAtPosition(op.title ?? 'New Page', op.insertAfterPageId ?? null, op.pageId);
      break;
    }

    case 'RELOCATE_FIELD': {
      if (op.mode === 'copy') {
        // Reconstruct fieldData from source field and add a copy on the target page.
        let sourceField: any = null;
        for (const page of store.pages as any[]) {
          sourceField = (page.fields ?? []).find((f: any) => f.id === op.fieldId) ?? null;
          if (sourceField) break;
        }
        if (!sourceField) break;

        const targetPage = (store.pages as any[]).find((p: any) => p.id === op.targetPageId);
        if (!targetPage) break;

        const fieldType = AI_TYPE_MAP[sourceField.type] ?? FieldType.TEXT_INPUT_FIELD;
        const isChoice = CHOICE_TYPES.has(fieldType);
        const fieldData = {
          label: sourceField.label,
          required: sourceField.required ?? false,
          placeholder: sourceField.placeholder ?? '',
          defaultValue: '',
          prefix: sourceField.prefix ?? '',
          suffix: sourceField.suffix ?? '',
          hint: sourceField.hint ?? '',
          ...(isChoice && { options: sourceField.options ?? [] }),
          ...(fieldType === FieldType.RATING_FIELD && {
            ratingStyle: sourceField.ratingStyle,
            minValue: sourceField.minValue,
            maxValue: sourceField.maxValue,
            lowLabel: sourceField.lowLabel,
            highLabel: sourceField.highLabel,
          }),
          ...(fieldType === FieldType.SIGNATURE_FIELD && {
            placeholder: '',
            allowTyped: sourceField.allowTyped,
          }),
          ...(fieldType === FieldType.MATRIX_FIELD && {
            placeholder: '',
            rows: sourceField.rows,
            columns: sourceField.columns,
            requireAllRows: sourceField.requireAllRows,
          }),
          ...(fieldType === FieldType.TIME_FIELD && {
            placeholder: '',
            timeFormat: sourceField.timeFormat,
            minTime: sourceField.minTime,
            maxTime: sourceField.maxTime,
          }),
          ...(fieldType === FieldType.YES_NO_FIELD && {
            placeholder: '',
            yesLabel: sourceField.yesLabel,
            noLabel: sourceField.noLabel,
          }),
          ...(fieldType === FieldType.SLIDER_FIELD && {
            placeholder: '',
            defaultValue: sourceField.defaultValue ?? '',
            minValue: sourceField.minValue,
            maxValue: sourceField.maxValue,
            step: sourceField.step,
            showValue: sourceField.showValue,
            lowLabel: sourceField.lowLabel,
            highLabel: sourceField.highLabel,
          }),
          ...(fieldType === FieldType.IMAGE_CHOICE_FIELD && {
            placeholder: '',
            optionImages: sourceField.optionImages ?? [],
            multiple: sourceField.multiple === true,
          }),
          ...(fieldType === FieldType.ADDRESS_FIELD && {
            placeholder: '',
            shownParts: sourceField.shownParts,
            requiredParts: sourceField.requiredParts,
            defaultCountry: sourceField.defaultCountry,
          }),
          ...(fieldType === FieldType.RANKING_FIELD && { placeholder: '' }),
          // A hidden field's fallback value is part of its setup, not an answer
          ...(fieldType === FieldType.HIDDEN_FIELD && {
            defaultValue: sourceField.defaultValue ?? '',
            paramName: sourceField.paramName,
          }),
        };

        if (op.insertAfterFieldId) {
          const idx = (targetPage.fields ?? []).findIndex((f: any) => f.id === op.insertAfterFieldId);
          if (idx !== -1) {
            store.addFieldAtIndex(op.targetPageId, fieldType, fieldData, idx + 1);
            break;
          }
        }
        store.addField(op.targetPageId, fieldType, fieldData);
        break;
      }

      // mode === 'move'
      const sourcePageId = findPageForField(store.pages, op.fieldId);
      if (!sourcePageId) break;

      const targetPage = (store.pages as any[]).find((p: any) => p.id === op.targetPageId);
      if (!targetPage) break;

      let insertIndex: number | undefined;
      if (op.insertAfterFieldId) {
        const idx = (targetPage.fields ?? []).findIndex((f: any) => f.id === op.insertAfterFieldId);
        if (idx !== -1) insertIndex = idx + 1;
      }

      store.moveFieldBetweenPages(sourcePageId, op.targetPageId, op.fieldId, insertIndex);
      break;
    }

    case 'NAVIGATE_TO_PAGE': {
      const pageExists = (store.pages as any[]).some((p: any) => p.id === op.pageId);
      if (pageExists) store.setSelectedPage(op.pageId);
      break;
    }

    case 'PROPOSE_VALIDATION': {
      store.setPendingValidationSuggestions(op.suggestions ?? []);
      break;
    }

    // ── Integration (plugin) proposals: DO NOT mutate. Enqueue for confirmation. ──
    // Accept applies them via the plugin GraphQL mutations (PluginProposalCard),
    // never through the Y.js doc — plugins are Postgres rows, not schema state.
    case 'PROPOSE_CREATE_PLUGIN': {
      if (!op.pluginType || !op.name || !op.config) break;
      store.addPendingPluginProposal({
        id: toolCallId ?? `create-plugin-${op.pluginType}-${op.name}`,
        kind: 'create',
        pluginType: op.pluginType,
        name: op.name,
        config: op.config ?? {},
        events: Array.isArray(op.events) ? op.events : ['form.submitted'],
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    case 'PROPOSE_UPDATE_PLUGIN': {
      if (!op.pluginId) break;
      store.addPendingPluginProposal({
        id: toolCallId ?? `update-plugin-${op.pluginId}`,
        kind: 'update',
        pluginId: op.pluginId,
        pluginType: op.pluginType ?? '',
        name: op.name ?? op.pluginId,
        updates: op.updates ?? {},
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    case 'PROPOSE_DELETE_PLUGIN': {
      if (!op.pluginId) break;
      store.addPendingPluginProposal({
        id: toolCallId ?? `delete-plugin-${op.pluginId}`,
        kind: 'delete',
        pluginId: op.pluginId,
        pluginType: op.pluginType ?? '',
        name: op.name ?? op.pluginId,
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    // ── Automation proposals: DO NOT mutate. Accept creates a draft (AutomationProposalCard). ──
    case 'PROPOSE_CREATE_AUTOMATION': {
      const graph = op.graph;
      if (!op.name || !op.summary || !graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) break;
      if (op.triggerType !== 'form.submitted' && op.triggerType !== 'schedule') break;
      store.addPendingAutomationProposal({
        id: toolCallId ?? `create-automation-${op.name}`,
        name: String(op.name),
        triggerType: op.triggerType,
        triggerConfig: op.triggerConfig ?? null,
        graph: { nodes: graph.nodes, edges: graph.edges },
        summary: op.summary,
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    // ── Brand kit + form settings proposals: DO NOT mutate. Enqueue for confirmation. ──
    // Accept applies them via setFormBrandKit / updateForm (BrandKitProposalCard,
    // SettingsProposalCard), the same mutations the kit picker and the settings page use.
    case 'PROPOSE_APPLY_BRAND_KIT': {
      if (op.kitId !== null && typeof op.kitId !== 'string') break;
      store.addPendingRecordProposal({
        id: toolCallId ?? `brand-kit-${op.kitId ?? 'detach'}`,
        kind: 'brandKit',
        kitId: op.kitId,
        kitName: typeof op.kitName === 'string' ? op.kitName : null,
        previousKitName: typeof op.previousKitName === 'string' ? op.previousKitName : null,
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    case 'PROPOSE_SETTINGS_CHANGE': {
      if (!op.settings || typeof op.settings !== 'object' || Array.isArray(op.settings)) break;
      const changes = Array.isArray(op.changes)
        ? op.changes.filter((c: any) => c && typeof c.setting === 'string')
        : [];
      if (changes.length === 0) break;
      store.addPendingRecordProposal({
        id: toolCallId ?? `settings-${changes.map((c: any) => c.setting).join('-')}`,
        kind: 'settings',
        settings: op.settings,
        changes,
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    case 'SET_THANK_YOU_MESSAGE': {
      if (typeof op.content !== 'string' || op.content.trim() === '') break;
      // Same recall-token guard as the intro: a rewrite may not drop a quoted answer
      const existing = store.layout?.thankYouContent;
      if (typeof existing === 'string' && omitsExistingRecallTokens(existing, op.content)) {
        return 'THANK_YOU_RECALL_TOKENS_PRESERVED';
      }
      store.updateLayout({ thankYouContent: op.content });
      break;
    }

    case 'PROPOSE_CONDITION_RULE': {
      // Treat streamed AI output as untrusted even though the backend validates it.
      // Nothing reaches the conditions slice until an explicit user acceptance.
      const rule = sanitizeConditions([op.rule])?.[0];
      if (!rule) break;
      store.addPendingConditionSuggestion({
        id: toolCallId ?? rule.id,
        rule,
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    case 'PROPOSE_CONDITION_CHANGE': {
      // A change to an EXISTING rule; applied only when the user confirms in ConditionChangeCard.
      const actions = ['disable', 'enable', 'delete', 'replace'];
      if (typeof op.ruleId !== 'string' || !op.ruleId || !actions.includes(op.action)) break;
      let rule;
      if (op.action === 'replace') {
        // Untrusted stream output: sanitize, and never let a replacement retarget another rule
        rule = sanitizeConditions([op.rule])?.[0];
        if (!rule || rule.id !== op.ruleId) break;
      }
      store.addPendingConditionChange({
        id: toolCallId ?? `condition-change-${op.action}-${op.ruleId}`,
        action: op.action,
        ruleId: op.ruleId,
        ...(rule ? { rule } : {}),
        rationale: typeof op.rationale === 'string' ? op.rationale : '',
      });
      break;
    }

    default: {
      // Rich text and grid layout ops (applyAILayoutOp.ts)
      if (AI_LAYOUT_OP_TYPES.has(op.type)) {
        applyAILayoutOp(op, store as any);
        if (formId) invalidateSchema(formId);
        return;
      }
      // Defensive no-op: legacy op types from old conversations are never
      // re-applied (applyAIOp only runs on live tool calls), but guard anyway.
      break;
    }
  }

  // Invalidate backend schema cache after any mutation. Proposal ops (validation + destructive
  // confirmations) do not mutate the form yet, so they skip invalidation — the real mutation
  // happens on Accept (DestructiveActionCard / ValidationSuggestionCard) which invalidates then.
  const PROPOSAL_OPS = new Set([
    'PROPOSE_VALIDATION',
    'PROPOSE_DELETE_FIELDS',
    'PROPOSE_DELETE_PAGE',
    'PROPOSE_FIELD_TYPE_CHANGE',
    'PROPOSE_CONDITION_RULE',
    'PROPOSE_CONDITION_CHANGE',
    'PROPOSE_CREATE_PLUGIN',
    'PROPOSE_UPDATE_PLUGIN',
    'PROPOSE_DELETE_PLUGIN',
    'PROPOSE_CREATE_AUTOMATION',
    'PROPOSE_APPLY_BRAND_KIT',
    'PROPOSE_SETTINGS_CHANGE',
  ]);
  if (formId && !PROPOSAL_OPS.has(op.type)) invalidateSchema(formId);
}
