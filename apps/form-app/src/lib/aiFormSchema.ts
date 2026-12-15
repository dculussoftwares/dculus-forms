import { generateRandomString } from '@dculus/utils';
import type { LayoutCode, FormDesignTokens } from '@dculus/types';
import {
  ADDRESS_PARTS,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
} from '@dculus/types';
import { buildAnswerKeyGrading } from '@dculus/types/quiz.js';
import { formStyleLayoutPatch, type WizardFormStyle } from '../components/wizard/FormStylePicker';

/**
 * Turns a `generateFormWithAI` result into the plain form schema JSON the wizard sends to
 * `createForm`. The backend (apps/backend/src/services/aiService.ts) has already normalised the
 * type-specific settings; this only maps them onto each field type's stored shape.
 */

export type AIPageMode = 'single' | 'multi';

/** Type-specific setup from the generator (every key present when the object is). */
export interface AIFieldSettings {
  ratingStyle?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
  step?: number | null;
  lowLabel?: string | null;
  highLabel?: string | null;
  columns?: string[] | null;
  yesLabel?: string | null;
  noLabel?: string | null;
  multiple?: boolean | null;
  paramName?: string | null;
}

export interface AIField {
  type: string;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: Array<{ value: string; label: string }> | null;
  // Quiz generation only: verbatim label(s) of the correct option(s). Present
  // (non-null) => attach a pre-filled answer key when building the field JSON.
  correctAnswers?: string[] | null;
  section: string;
  settings?: AIFieldSettings | null;
}

/**
 * Generator type token -> builder field type. Must cover every token in the backend's
 * AI_FORM_FIELD_TYPES; the unit test pins the list.
 */
export const AI_TYPE_MAP: Record<string, string> = {
  text: 'text_input_field',
  textarea: 'text_area_field',
  email: 'email_field',
  number: 'number_field',
  date: 'date_field',
  select: 'select_field',
  radio: 'radio_field',
  checkbox: 'checkbox_field',
  file: 'file_upload_field',
  phone: 'phone_number_field',
  rating: 'rating_field',
  url: 'url_field',
  time: 'time_field',
  yesNo: 'yes_no_field',
  slider: 'slider_field',
  imageChoice: 'image_choice_field',
  signature: 'signature_field',
  matrix: 'matrix_field',
  address: 'address_field',
  ranking: 'ranking_field',
  hidden: 'hidden_field',
};

const optionLabels = (f: AIField): string[] =>
  (f.options ?? []).map((o) => o.label).filter((label) => typeof label === 'string' && label.trim() !== '');

export function buildFieldJson(f: AIField) {
  let fieldType = AI_TYPE_MAP[f.type];
  if (!fieldType) {
    // A type this build does not know yet: keep the question as a short text box rather than lose it
    console.warn('[aiFormSchema] Unknown AI field type, using a text field instead:', f.type);
    fieldType = 'text_input_field';
  }
  const s = f.settings ?? {};
  const id = `f${generateRandomString(9)}`;
  // Widgets (not text boxes) get no placeholder
  const widget = { id, type: fieldType, label: f.label, required: f.required, hint: '', prefix: '', defaultValue: '' };
  const base = { ...widget, placeholder: f.placeholder ?? '' };

  switch (fieldType) {
    case 'select_field':
    case 'radio_field':
    case 'checkbox_field': {
      const grading = f.correctAnswers?.length ? buildAnswerKeyGrading(fieldType, f.correctAnswers) : undefined;
      const options = optionLabels(f);
      return {
        ...base,
        options: options.length > 0 ? options : ['Option 1', 'Option 2'],
        ...(fieldType === 'select_field' ? { multiple: false } : {}),
        ...(grading ? { grading } : {}),
      };
    }
    case 'image_choice_field': {
      // Labels only: people add the pictures in the builder
      const labels = optionLabels(f);
      const options = labels.length >= 2 ? labels : ['Option 1', 'Option 2'];
      const multiple = s.multiple === true;
      const grading = f.correctAnswers?.length
        ? buildAnswerKeyGrading(fieldType, f.correctAnswers, 1, multiple)
        : undefined;
      return {
        ...widget,
        options,
        optionImages: options.map(() => ''),
        multiple,
        ...(grading ? { grading } : {}),
      };
    }
    case 'rating_field':
      // Five stars unless the generator asked for a numbered scale (e.g. NPS 0-10)
      return {
        ...widget,
        ratingStyle: s.ratingStyle === 'scale' ? 'scale' : 'stars',
        minValue: s.ratingStyle === 'scale' && s.minValue === 0 ? 0 : 1,
        maxValue: s.maxValue ?? 5,
        ...(s.lowLabel ? { lowLabel: s.lowLabel } : {}),
        ...(s.highLabel ? { highLabel: s.highLabel } : {}),
      };
    case 'slider_field': {
      const min = s.minValue ?? 0;
      const max = s.maxValue ?? 100;
      const valid = max > min;
      return {
        ...widget,
        minValue: valid ? min : 0,
        maxValue: valid ? max : 100,
        step: valid && s.step && s.step > 0 ? s.step : 1,
        showValue: true,
        ...(s.lowLabel ? { lowLabel: s.lowLabel } : {}),
        ...(s.highLabel ? { highLabel: s.highLabel } : {}),
      };
    }
    case 'signature_field':
      return { ...widget, allowTyped: true };
    case 'matrix_field': {
      // The statements arrive as options; the server seeder gives plain labels their ids
      const statements = optionLabels(f);
      const columns = (s.columns ?? []).filter((c) => typeof c === 'string' && c.trim() !== '');
      return {
        ...widget,
        rows: statements.length > 0 ? statements : [...DEFAULT_MATRIX_ROW_LABELS],
        columns: columns.length >= 2 ? columns : [...DEFAULT_MATRIX_COLUMN_LABELS],
        requireAllRows: true,
      };
    }
    case 'time_field':
      return { ...widget, timeFormat: '12h' };
    case 'yes_no_field':
      return {
        ...widget,
        ...(s.yesLabel ? { yesLabel: s.yesLabel } : {}),
        ...(s.noLabel ? { noLabel: s.noLabel } : {}),
      };
    case 'address_field':
      // Street, city and country are asked by default
      return { ...widget, shownParts: [...ADDRESS_PARTS], requiredParts: [...DEFAULT_ADDRESS_REQUIRED_PARTS] };
    case 'ranking_field': {
      // The options to put in order; seed a few when the generator gave fewer than two
      const options = optionLabels(f);
      return { ...widget, options: options.length >= 2 ? options : ['Option 1', 'Option 2', 'Option 3'] };
    }
    case 'hidden_field':
      // Never shown, never required: filled from the URL parameter
      return { ...widget, required: false, placeholder: '', ...(s.paramName ? { paramName: s.paramName } : {}) };
    case 'file_upload_field':
      return {
        id, type: fieldType, label: f.label, required: f.required,
        hint: '', prefix: '', allowedMimeTypes: [], maxFileSizeMb: 5, maxFiles: 1,
      };
    default:
      return base;
  }
}

export function buildFormSchema(
  fields: AIField[],
  pageMode: AIPageMode,
  layoutCode: LayoutCode = 'L1',
  layoutOverrides?: { content?: string; customCTAButtonName?: string },
  tokens?: FormDesignTokens,
  formStyle: WizardFormStyle = 'classic'
) {
  const layout = {
    theme: 'LIGHT', primaryColor: '#3b82f6',
    backgroundColor: '#ffffff', textColor: '#000000', spacing: 'NORMAL',
    code: layoutCode,
    ...formStyleLayoutPatch(formStyle),
    ...(tokens ? { tokens } : {}),
    ...(layoutOverrides?.content ? { content: layoutOverrides.content } : {}),
    ...(layoutOverrides?.customCTAButtonName ? { customCTAButtonName: layoutOverrides.customCTAButtonName } : {}),
  };
  const fieldJsons = fields.map(buildFieldJson);

  if (pageMode === 'single') {
    return {
      pages: [{ id: `p${generateRandomString(9)}`, title: 'Page 1', fields: fieldJsons, order: 1, showPageName: true }],
      layout, isShuffleEnabled: false,
    };
  }

  // Group consecutive fields sharing the same AI-assigned section name onto one page,
  // using that section name as the page title.
  const pages: Array<{ id: string; title: string; fields: unknown[]; order: number; showPageName: boolean }> = [];
  let start = 0;
  while (start < fields.length) {
    const section = fields[start].section?.trim() || `Page ${pages.length + 1}`;
    let end = start + 1;
    while (end < fields.length && (fields[end].section?.trim() || '') === section) {
      end++;
    }
    pages.push({
      id: `p${generateRandomString(9)}`,
      title: section,
      fields: fieldJsons.slice(start, end),
      order: pages.length + 1,
      showPageName: true,
    });
    start = end;
  }
  return { pages, layout, isShuffleEnabled: false };
}
