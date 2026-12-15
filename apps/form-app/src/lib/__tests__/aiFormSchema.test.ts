import { deserializeFormField, FieldType } from '@dculus/types';

// The barrel's circular validation import leaves this undefined under jest's CJS runner.
jest.mock('@dculus/types', () => ({
  ...jest.requireActual('@dculus/types'),
  sanitizeDesignTokens: jest.requireActual('@dculus/types/validation').sanitizeDesignTokens,
  sanitizeCardOptions: jest.requireActual('@dculus/types/validation').sanitizeCardOptions,
}));

// Mock config so the test never evaluates import.meta.env (Jest can't parse it).
jest.mock('../config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  isCardFormsEnabled: () => true,
}));

import { AI_TYPE_MAP, buildFieldJson, buildFormSchema, type AIField } from '../aiFormSchema';

// Mirrors AI_FORM_FIELD_TYPES in apps/backend/src/services/aiService.ts. When the generator
// gains a type, add it here and to AI_TYPE_MAP.
const BACKEND_AI_FORM_FIELD_TYPES = [
  'text', 'textarea', 'email', 'number', 'date', 'select', 'radio', 'checkbox', 'file', 'phone',
  'rating', 'url', 'time', 'yesNo', 'slider', 'imageChoice', 'signature', 'matrix', 'address',
  'ranking', 'hidden',
];

const field = (over: Partial<AIField> = {}): AIField => ({
  type: 'text',
  label: 'Q',
  placeholder: null,
  required: true,
  options: null,
  correctAnswers: null,
  section: 'Details',
  settings: null,
  ...over,
});

const opts = (labels: string[]) => labels.map((l) => ({ value: l, label: l }));

describe('aiFormSchema — type coverage', () => {
  it.each(BACKEND_AI_FORM_FIELD_TYPES)('maps "%s" to a real builder field type', (token) => {
    const mapped = AI_TYPE_MAP[token];
    expect(mapped).toBeDefined();
    expect(Object.values(FieldType)).toContain(mapped);
  });

  it.each(BACKEND_AI_FORM_FIELD_TYPES)('builds a "%s" field that survives deserialisation with its type', (token) => {
    const json = buildFieldJson(
      field({ type: token, options: opts(['A', 'B', 'C']), settings: token === 'hidden' ? { paramName: 'utm_source' } : null })
    );
    const restored = deserializeFormField(json as any) as any;
    expect(restored?.type).toBe(AI_TYPE_MAP[token]);
    expect(restored?.label).toBe('Q');
  });

  it('keeps an unknown type as a text field instead of dropping it', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const schema = buildFormSchema([field({ type: 'somethingNew', label: 'Keep me' })], 'single');
    expect(schema.pages[0].fields).toHaveLength(1);
    expect(schema.pages[0].fields[0]).toMatchObject({ type: 'text_input_field', label: 'Keep me' });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('aiFormSchema — type-specific settings', () => {
  it('builds an image choice with labels and empty pictures', () => {
    const json: any = buildFieldJson(field({ type: 'imageChoice', options: opts(['Red', 'Blue', 'Green']) }));
    expect(json).toMatchObject({ type: 'image_choice_field', options: ['Red', 'Blue', 'Green'], optionImages: ['', '', ''], multiple: false });
    expect(json.placeholder).toBeUndefined();
  });

  it('lets an image choice allow several picks and seeds options when too few', () => {
    const json: any = buildFieldJson(field({ type: 'imageChoice', options: opts(['Only']), settings: { multiple: true } }));
    expect(json.options).toEqual(['Option 1', 'Option 2']);
    expect(json.multiple).toBe(true);
  });

  it('builds a hidden field from its URL parameter, never required', () => {
    const json: any = buildFieldJson(field({ type: 'hidden', required: true, settings: { paramName: 'utm_campaign' } }));
    expect(json).toMatchObject({ type: 'hidden_field', required: false, paramName: 'utm_campaign' });
  });

  it('defaults a rating to five stars', () => {
    const json: any = buildFieldJson(field({ type: 'rating' }));
    expect(json).toMatchObject({ ratingStyle: 'stars', minValue: 1, maxValue: 5 });
  });

  it('applies an NPS scale with end labels', () => {
    const json: any = buildFieldJson(
      field({ type: 'rating', settings: { ratingStyle: 'scale', minValue: 0, maxValue: 10, lowLabel: 'Not likely', highLabel: 'Very likely' } })
    );
    expect(json).toMatchObject({ ratingStyle: 'scale', minValue: 0, maxValue: 10, lowLabel: 'Not likely', highLabel: 'Very likely' });
  });

  it('applies a slider range and falls back to 0-100 when the range is inverted', () => {
    const ok: any = buildFieldJson(field({ type: 'slider', settings: { minValue: 0, maxValue: 40, step: 5 } }));
    expect(ok).toMatchObject({ minValue: 0, maxValue: 40, step: 5 });
    const bad: any = buildFieldJson(field({ type: 'slider', settings: { minValue: 10, maxValue: 5, step: 1 } }));
    expect(bad).toMatchObject({ minValue: 0, maxValue: 100, step: 1 });
  });

  it('uses matrix statements as rows and custom columns when given', () => {
    const json: any = buildFieldJson(
      field({ type: 'matrix', options: opts(['Service', 'Price']), settings: { columns: ['Poor', 'Good', 'Great'] } })
    );
    expect(json.rows).toEqual(['Service', 'Price']);
    expect(json.columns).toEqual(['Poor', 'Good', 'Great']);
  });

  it('falls back to the default agreement scale for a matrix without columns', () => {
    const json: any = buildFieldJson(field({ type: 'matrix', options: opts(['Service']) }));
    expect(json.columns).toEqual(['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']);
  });

  it('applies custom yes/no labels', () => {
    const json: any = buildFieldJson(field({ type: 'yesNo', settings: { yesLabel: 'I agree', noLabel: 'I do not agree' } }));
    expect(json).toMatchObject({ type: 'yes_no_field', yesLabel: 'I agree', noLabel: 'I do not agree' });
  });

  it('keeps a quiz answer key on radio fields', () => {
    const json: any = buildFieldJson(field({ type: 'radio', options: opts(['A', 'B']), correctAnswers: ['B'] }));
    expect(json.grading).toBeDefined();
  });
});

describe('aiFormSchema — pages and form style', () => {
  const fields = [
    field({ label: 'Name', section: 'About you' }),
    field({ type: 'email', label: 'Email', section: 'About you' }),
    field({ type: 'rating', label: 'Score', section: 'Feedback' }),
  ];

  it('groups consecutive sections into pages in multi-page mode', () => {
    const schema = buildFormSchema(fields, 'multi');
    expect(schema.pages.map((p) => p.title)).toEqual(['About you', 'Feedback']);
    expect(schema.pages[0].fields).toHaveLength(2);
  });

  it('puts every field on one page in single-page mode', () => {
    const schema = buildFormSchema(fields, 'single');
    expect(schema.pages).toHaveLength(1);
    expect(schema.pages[0].fields).toHaveLength(3);
  });

  it('marks a card form in the layout', () => {
    expect(buildFormSchema(fields, 'multi', 'L1', undefined, undefined, 'cards').layout).toMatchObject({ pageMode: 'cards' });
    expect(buildFormSchema(fields, 'multi').layout).not.toHaveProperty('pageMode');
  });
});
