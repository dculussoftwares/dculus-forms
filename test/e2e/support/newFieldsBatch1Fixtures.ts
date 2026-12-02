/**
 * Form schemas (sent through the createForm mutation) for the "new fields batch 1"
 * E2E feature: URL, Time and Yes/No fields. Field ids are stable so steps can address
 * widgets by id.
 */

export const NF_IDS = {
  url: 'nf-url',
  time: 'nf-time',
  yesNo: 'nf-yes-no',
  seed: 'nf-seed',
  probe: 'nf-probe',
  probeMorning: 'nf-probe-morning',
  probeAfternoon: 'nf-probe-afternoon',
} as const;

type Json = Record<string, unknown>;

const fillable = { required: false, type: 'fillable_form_field' };

const baseField = (id: string, type: string, label: string, extra: Json = {}): Json => ({
  id,
  type,
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { ...fillable },
  ...extra,
});

export const urlField = (extra: Json = {}): Json =>
  baseField(NF_IDS.url, 'url_field', 'Website', { placeholder: 'https://example.com', ...extra });

export const timeField = (extra: Json = {}): Json =>
  baseField(NF_IDS.time, 'time_field', 'Pickup Time', { timeFormat: '24h', ...extra });

export const yesNoField = (extra: Json = {}): Json => baseField(NF_IDS.yesNo, 'yes_no_field', 'Consent', extra);

const textField = (id: string, label: string): Json =>
  baseField(id, 'text_input_field', label, {
    placeholder: label,
    validation: { required: false, type: 'text_field_validation' },
  });

const layout = (code: 'L1' | 'L9') => ({
  theme: 'light',
  textColor: '#000000',
  spacing: 'normal',
  code,
  content: '<h1>New Fields Batch 1</h1>',
  customBackGroundColor: '#ffffff',
  backgroundImageKey: '',
  pageMode: 'multipage',
  isCustomBackgroundColorEnabled: false,
});

const schema = (code: 'L1' | 'L9', pageTitle: string, fields: Json[], conditions?: Json[]) => ({
  layout: layout(code),
  isShuffleEnabled: false,
  pages: [{ id: 'nf-page-1', title: pageTitle, order: 0, fields }],
  ...(conditions ? { conditions } : {}),
});

/** Title of the single builder page; steps click it in the journey rail. */
export const NF_BUILDER_PAGE_TITLE = 'New Fields';

const showFieldRule = (id: string, fieldId: string, operator: string, value: string | undefined, targetId: string): Json => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId, operator, ...(value === undefined ? {} : { value }) }],
  actions: [{ type: 'showField', fieldIds: [targetId] }],
});

export const NF_FIXTURE_NAMES = [
  'blank builder',
  'reorder',
  'all three',
  'url',
  'yes-no custom labels',
  'time 12-hour',
  'yes-no condition',
  'time condition',
  'url condition',
] as const;
export type NfFixtureName = (typeof NF_FIXTURE_NAMES)[number];

export function buildFixture(name: string): Json {
  switch (name as NfFixtureName) {
    // Builder: empty-ish page (L1 layout, like the field-library feature) with one seed field
    case 'blank builder':
      return schema('L1', NF_BUILDER_PAGE_TITLE, [textField(NF_IDS.seed, 'Seed Question')]);

    // Builder: Yes/No with custom labels + Time with a window, then a text field, so they can be reordered/duplicated
    case 'reorder':
      return schema('L1', NF_BUILDER_PAGE_TITLE, [
        yesNoField({ yesLabel: 'Agree', noLabel: 'Decline' }),
        timeField({ minTime: '09:00', maxTime: '17:00' }),
        textField(NF_IDS.seed, 'Seed Question'),
      ]);

    // Viewer: one of each (custom Yes/No labels, 24h time without a window)
    case 'all three':
      return schema('L9', 'Details', [
        urlField(),
        timeField(),
        yesNoField({ yesLabel: 'Agree', noLabel: 'Decline' }),
      ]);

    case 'url':
      return schema('L9', 'Details', [urlField()]);

    case 'yes-no custom labels':
      return schema('L9', 'Details', [yesNoField({ yesLabel: 'Agree', noLabel: 'Decline' })]);

    case 'time 12-hour':
      return schema('L9', 'Details', [timeField({ timeFormat: '12h' })]);

    case 'yes-no condition':
      return schema(
        'L9',
        'Details',
        [yesNoField(), textField(NF_IDS.probe, 'Tell us why')],
        [showFieldRule('rule-yn-yes', NF_IDS.yesNo, 'equals', 'yes', NF_IDS.probe)]
      );

    case 'time condition':
      return schema(
        'L9',
        'Details',
        [timeField(), textField(NF_IDS.probeAfternoon, 'Afternoon Follow-up'), textField(NF_IDS.probeMorning, 'Morning Follow-up')],
        [
          showFieldRule('rule-time-after', NF_IDS.time, 'after', '12:00', NF_IDS.probeAfternoon),
          showFieldRule('rule-time-before', NF_IDS.time, 'before', '12:00', NF_IDS.probeMorning),
        ]
      );

    case 'url condition':
      return schema(
        'L9',
        'Details',
        [urlField(), textField(NF_IDS.probe, 'Website Follow-up')],
        [showFieldRule('rule-url-filled', NF_IDS.url, 'isFilled', undefined, NF_IDS.probe)]
      );

    default:
      throw new Error(`Unknown new-fields fixture "${name}". Known: ${NF_FIXTURE_NAMES.join(', ')}`);
  }
}

/** Viewer form with a single Time field limited to [min, max] (min > max wraps midnight). */
export function buildTimeWindowFixture(min: string, max: string, format: '12h' | '24h'): Json {
  return schema('L9', 'Details', [timeField({ minTime: min, maxTime: max, timeFormat: format })]);
}
