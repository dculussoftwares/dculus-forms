/**
 * Form schemas (sent through the createForm mutation) for the "new fields batch 4"
 * E2E feature: Signature and Matrix fields. Field, row and column ids are stable so steps
 * can address widgets and stored answers by id.
 */

export const NF4_IDS = {
  signature: 'nf4-signature',
  matrix: 'nf4-matrix',
  seed: 'nf4-seed',
  probe: 'nf4-probe',
  rowService: 'r-service',
  rowValue: 'r-value',
  rowSpeed: 'r-speed',
  colPoor: 'c-poor',
  colFair: 'c-fair',
  colExcellent: 'c-excellent',
} as const;

export const NF4_MATRIX_LABEL = 'Satisfaction';
export const NF4_ROW_LABELS = {
  [NF4_IDS.rowService]: 'Service quality',
  [NF4_IDS.rowValue]: 'Value for money',
  [NF4_IDS.rowSpeed]: 'Delivery speed',
} as const;
export const NF4_COLUMN_LABELS = {
  [NF4_IDS.colPoor]: 'Poor',
  [NF4_IDS.colFair]: 'Fair',
  [NF4_IDS.colExcellent]: 'Excellent',
} as const;

/** Title of the single builder page; steps click it in the journey rail. */
export const NF4_BUILDER_PAGE_TITLE = 'Signature and Matrix';

type Json = Record<string, unknown>;

const baseField = (id: string, type: string, label: string, required: boolean, extra: Json = {}): Json => ({
  id,
  type,
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { required, type: 'fillable_form_field' },
  ...extra,
});

export const signatureField = (extra: Json = {}, required = false): Json =>
  baseField(NF4_IDS.signature, 'signature_field', 'Applicant Signature', required, { allowTyped: true, ...extra });

export const matrixField = (opts: { required?: boolean; requireAllRows?: boolean } = {}): Json =>
  baseField(NF4_IDS.matrix, 'matrix_field', NF4_MATRIX_LABEL, opts.required ?? false, {
    rows: [
      { id: NF4_IDS.rowService, label: NF4_ROW_LABELS[NF4_IDS.rowService] },
      { id: NF4_IDS.rowValue, label: NF4_ROW_LABELS[NF4_IDS.rowValue] },
      { id: NF4_IDS.rowSpeed, label: NF4_ROW_LABELS[NF4_IDS.rowSpeed] },
    ],
    columns: [
      { id: NF4_IDS.colPoor, label: NF4_COLUMN_LABELS[NF4_IDS.colPoor] },
      { id: NF4_IDS.colFair, label: NF4_COLUMN_LABELS[NF4_IDS.colFair] },
      { id: NF4_IDS.colExcellent, label: NF4_COLUMN_LABELS[NF4_IDS.colExcellent] },
    ],
    requireAllRows: opts.requireAllRows ?? true,
  });

const textField = (id: string, label: string): Json =>
  baseField(id, 'text_input_field', label, false, {
    placeholder: label,
    validation: { required: false, type: 'text_field_validation' },
  });

const layout = (code: 'L1' | 'L9') => ({
  theme: 'light',
  textColor: '#000000',
  spacing: 'normal',
  code,
  content: '<h1>New Fields Batch 4</h1>',
  customBackGroundColor: '#ffffff',
  backgroundImageKey: '',
  pageMode: 'multipage',
  isCustomBackgroundColorEnabled: false,
});

const schema = (code: 'L1' | 'L9', pageTitle: string, fields: Json[], conditions?: Json[]) => ({
  layout: layout(code),
  isShuffleEnabled: false,
  pages: [{ id: 'nf4-page-1', title: pageTitle, order: 0, fields }],
  ...(conditions ? { conditions } : {}),
});

const showFieldRule = (id: string, fieldId: string, operator: string, value: string | undefined, targetId: string): Json => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId, operator, ...(value === undefined ? {} : { value }) }],
  actions: [{ type: 'showField', fieldIds: [targetId] }],
});

export const NF4_FIXTURE_NAMES = [
  'blank builder',
  'builder with both',
  'matrix optional',
  'matrix required all rows',
  'matrix required any row',
  'matrix rename',
  'signature optional',
  'signature required',
  'signature draw only',
  'matrix condition',
  'signature filled condition',
  'signature empty condition',
] as const;
export type Nf4FixtureName = (typeof NF4_FIXTURE_NAMES)[number];

export function buildFixture(name: string): Json {
  switch (name as Nf4FixtureName) {
    // Builder: L1 layout (like @field-library / @nf-builder) with one seed field
    case 'blank builder':
      return schema('L1', NF4_BUILDER_PAGE_TITLE, [textField(NF4_IDS.seed, 'Seed Question')]);

    // Builder: matrix (3 rows x 3 columns) + signature + a text field, to reorder and duplicate
    case 'builder with both':
      return schema('L1', NF4_BUILDER_PAGE_TITLE, [
        matrixField(),
        signatureField({ allowTyped: false }),
        textField(NF4_IDS.seed, 'Seed Question'),
      ]);

    // Viewer: matrix variants
    case 'matrix optional':
      return schema('L9', 'Details', [matrixField()]);
    case 'matrix required all rows':
      return schema('L9', 'Details', [matrixField({ required: true, requireAllRows: true })]);
    case 'matrix required any row':
      return schema('L9', 'Details', [matrixField({ required: true, requireAllRows: false })]);

    // Rename scenario needs the builder AND the viewer: L1 + the builder page title
    case 'matrix rename':
      return schema('L1', NF4_BUILDER_PAGE_TITLE, [matrixField()]);

    // Viewer: signature variants
    case 'signature optional':
      return schema('L9', 'Details', [signatureField()]);
    case 'signature required':
      return schema('L9', 'Details', [signatureField({}, true)]);
    case 'signature draw only':
      return schema('L9', 'Details', [signatureField({ allowTyped: false })]);

    // Conditions
    case 'matrix condition':
      return schema(
        'L9',
        'Details',
        [matrixField(), textField(NF4_IDS.probe, 'Praise Follow-up')],
        [showFieldRule('rule-matrix-excellent', NF4_IDS.matrix, 'equals', `${NF4_IDS.rowService}:${NF4_IDS.colExcellent}`, NF4_IDS.probe)]
      );
    case 'signature filled condition':
      return schema(
        'L9',
        'Details',
        [signatureField(), textField(NF4_IDS.probe, 'Signed Follow-up')],
        [showFieldRule('rule-signature-filled', NF4_IDS.signature, 'isFilled', undefined, NF4_IDS.probe)]
      );
    case 'signature empty condition':
      return schema(
        'L9',
        'Details',
        [signatureField(), textField(NF4_IDS.probe, 'Unsigned Reminder')],
        [showFieldRule('rule-signature-empty', NF4_IDS.signature, 'isEmpty', undefined, NF4_IDS.probe)]
      );

    default:
      throw new Error(`Unknown batch 4 fixture "${name}". Known: ${NF4_FIXTURE_NAMES.join(', ')}`);
  }
}
