import {
  ADDRESS_PARTS,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  FieldType,
  MATRIX_MIN_COLUMNS,
  MATRIX_MIN_ROWS,
  SLIDER_BOUND_LIMIT,
  relabelMatrixItems,
  parseRecallText,
  sanitizeConditions,
  sanitizeDesignTokens,
  sanitizeCardOptions,
  PageModeType,
} from '@dculus/types';
import { buildAnswerKeyGrading, clampSinglePickGrading } from '@dculus/types/quiz.js';
import { mentionSpansToRecallTokens } from '@dculus/utils';
import type { FormBuilderState } from '../store/types/store.types';
import { invalidateAISchema } from './aiChatApi';
import { isCardFormsEnabled, isGridLayoutEnabled } from './config';
import { applyAILayoutOp, AI_LAYOUT_OP_TYPES, gridFieldTarget } from './applyAILayoutOp';

/** The AI's short type names, and stored type names, as field types. */
export const AI_TYPE_MAP: Record<string, FieldType> = {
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
  | 'setAIHighlightedFieldId' | 'moveFieldBetweenPages' | 'addFieldToGrid'
  | 'conditions' | 'addCondition' | 'updateCondition' | 'syncFromYDoc'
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

/** The limits of a new or copied field, under the names createFormField reads. */
function limitsOf(type: FieldType, source: any): Record<string, unknown> {
  const { validation } = source;
  if (type === FieldType.TEXT_INPUT_FIELD || type === FieldType.TEXT_AREA_FIELD) {
    // createFormField takes a text field's length limits as min/max
    return { min: validation?.minLength ?? undefined, max: validation?.maxLength ?? undefined };
  }
  if (type === FieldType.NUMBER_FIELD) return { min: source.min ?? undefined, max: source.max ?? undefined };
  if (type === FieldType.DATE_FIELD) return { minDate: source.minDate || undefined, maxDate: source.maxDate || undefined };
  if (type === FieldType.CHECKBOX_FIELD && validation) {
    return { validation: { minSelections: validation.minSelections, maxSelections: validation.maxSelections } };
  }
  return {};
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
  // The answer key arrives as option texts; the server checked them against the options
  if (Array.isArray(updates.correctAnswers) && existingField && updates.correctAnswers.length > 0) {
    updates.grading = buildAnswerKeyGrading(
      existingField.type, updates.correctAnswers, existingField.grading?.pointValue ?? 1, (updates.multiple ?? existingField.multiple) === true
    );
  }
  delete updates.correctAnswers;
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

/** Field by id with the page it is on; undefined when it is not in the form. */
const findField = (store: Pick<AIOpStore, 'pages'>, fieldId: unknown): any =>
  (store.pages as any[]).flatMap((page) => page.fields ?? []).find((field: any) => field.id === fieldId);

/** Adds a field after `insertAfterFieldId`, or at the end of the page. */
function insertField(store: AIOpStore, pageId: string, type: FieldType, data: any, insertAfterFieldId: unknown): void {
  const page = (store.pages as any[]).find((candidate) => candidate.id === pageId);
  const index = insertAfterFieldId ? (page?.fields ?? []).findIndex((field: any) => field.id === insertAfterFieldId) : -1;
  if (index === -1) store.addField(pageId, type, data);
  else store.addFieldAtIndex(pageId, type, data, index + 1);
}

export type AIOpResult =
  | 'INTRO_RECALL_TOKENS_PRESERVED'
  | 'THANK_YOU_RECALL_TOKENS_PRESERVED'
  /** The rule was not written: collaboration is not connected. */
  | 'NOT_CONNECTED'
  | void;

/**
 * Applies one AI operation to the form builder store. Only operations that change the form live
 * here; PROPOSE_* operations are cards in the chat and apply when the user confirms them there.
 *
 * `store` must read live state (see useAIChat): the parts of a BATCH build on each other, so the
 * store is brought up to date after every part instead of a microtask later. New
 * fields and pages keep the ids the server gave them, so logic, emails and later calls that name
 * them work; an id already in the form means the operation ran before, and is skipped.
 */
export function applyAIOp(op: any, store: AIOpStore, formId = ''): AIOpResult {
  if (!op?.type || String(op.type).startsWith('PROPOSE_')) return;
  const result = applyOne(op, store);
  store.syncFromYDoc();
  if (formId) invalidateAISchema(formId);
  return result;
}

function applyOne(op: any, store: AIOpStore): AIOpResult {
  switch (op.type) {
    case 'BATCH': {
      const ops: any[] = Array.isArray(op.ops) ? op.ops : [];
      // One highlight for the whole batch, not one per field
      const quiet = new Proxy(store, {
        get: (target, key) => (key === 'setAIHighlightedFieldId' ? () => undefined : (target as any)[key]),
      });
      // The other parts still apply; the caller tells the user about the first one that did not
      let problem: AIOpResult = undefined;
      for (const part of ops) {
        const result = applyOne(part, quiet);
        problem ??= result;
        store.syncFromYDoc();
      }
      highlightField(store, ops.find((part) => part?.type === 'ADD_FIELD')?.fieldId ?? null);
      return problem;
    }

    case 'ADD_FIELD': {
      if (op.fieldId && findField(store, op.fieldId)) break;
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
        hint: op.hint ?? '',
        ...(op.fieldId && { requestedId: op.fieldId }),
        ...limitsOf(fieldType, op),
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

      insertField(store, targetPageId, fieldType, fieldData, op.insertAfterFieldId);
      highlightField(store, op.fieldId ?? null);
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
          op.removeRecall !== true &&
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
      if (!pageExists) break;
      store.updatePageTitle(op.pageId, op.newTitle);
      break;
    }

    case 'ADD_PAGE': {
      // Pass the pre-generated pageId from the backend so subsequent ADD_FIELD ops
      // can reference the new page by the same ID the AI already knows.
      if ((store.pages as any[]).some((p: any) => p.id === op.pageId)) break;
      store.addPageAtPosition(op.title ?? 'New Page', op.insertAfterPageId ?? null, op.pageId);
      break;
    }

    case 'RELOCATE_FIELD': {
      if (op.mode === 'copy') {
        const source = findField(store, op.fieldId);
        const targetPage = (store.pages as any[]).find((p: any) => p.id === op.targetPageId);
        if (!source || !targetPage || (op.newFieldId && findField(store, op.newFieldId))) break;
        const isRichText = source.type === FieldType.RICH_TEXT_FIELD;
        const fieldType = isRichText ? FieldType.RICH_TEXT_FIELD : (AI_TYPE_MAP[source.type] ?? FieldType.TEXT_INPUT_FIELD);
        // Everything the owner set up travels; the id and the place in a grid do not
        const { validation, ...settings } = source;
        for (const key of ['id', 'type', 'gridId', 'gridColumn']) delete settings[key];
        insertField(store, op.targetPageId, fieldType, {
          ...settings,
          ...(op.newFieldId && { requestedId: op.newFieldId }),
          ...(!isRichText && { required: source.required ?? validation?.required ?? false, ...limitsOf(fieldType, source) }),
        }, op.insertAfterFieldId);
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

    case 'SET_THANK_YOU_MESSAGE': {
      if (typeof op.content !== 'string' || op.content.trim() === '') break;
      // Same recall-token guard as the intro: a rewrite may not drop a quoted answer
      const existing = store.layout?.thankYouContent;
      if (op.removeRecall !== true && typeof existing === 'string' && omitsExistingRecallTokens(existing, op.content)) {
        return 'THANK_YOU_RECALL_TOKENS_PRESERVED';
      }
      store.updateLayout({ thankYouContent: op.content });
      break;
    }

    case 'ADD_CONDITION_RULE':
    case 'CHANGE_CONDITION_RULE': {
      // Streamed output is untrusted even though the server validated it
      const rule = sanitizeConditions([op.rule])?.[0];
      if (!rule || (op.type === 'CHANGE_CONDITION_RULE' && rule.id !== op.ruleId)) break;
      const exists = (store.conditions ?? []).some((existing) => existing.id === rule.id);
      if (op.type === 'CHANGE_CONDITION_RULE' && !exists) break;
      if (!(exists ? store.updateCondition(rule.id, rule) : store.addCondition(rule))) return 'NOT_CONNECTED';
      break;
    }

    default:
      // Rich text and grid layout ops (applyAILayoutOp.ts); anything unknown is ignored
      if (AI_LAYOUT_OP_TYPES.has(op.type)) applyAILayoutOp(op, store as any);
  }
}
