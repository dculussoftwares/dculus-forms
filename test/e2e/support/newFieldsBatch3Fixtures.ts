/**
 * Form schemas (sent through the createForm mutation) for the "new fields batch 3" E2E feature:
 * Address and Ranking fields. Field ids are stable so steps can address widgets by id.
 */

export const NF3_IDS = {
  address: 'nf3-address',
  ranking: 'nf3-ranking',
  seed: 'nf3-seed',
  probe: 'nf3-probe',
  probeOther: 'nf3-probe-other',
} as const;

export const NF3_BUILDER_PAGE_TITLE = 'New Fields';
export const NF3_ADDRESS_LABEL = 'Home Address';
export const NF3_RANKING_LABEL = 'Preference Order';

type Json = Record<string, unknown>;

const baseField = (id: string, type: string, label: string, extra: Json = {}): Json => ({
  id,
  type,
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { required: false, type: 'fillable_form_field' },
  ...extra,
});

const required = { required: true, type: 'fillable_form_field' };

export const addressField = (extra: Json = {}): Json =>
  baseField(NF3_IDS.address, 'address_field', NF3_ADDRESS_LABEL, extra);

export const rankingField = (extra: Json = {}): Json =>
  baseField(NF3_IDS.ranking, 'ranking_field', NF3_RANKING_LABEL, { options: ['Red', 'Green', 'Blue'], ...extra });

const textField = (id: string, label: string): Json =>
  baseField(id, 'text_input_field', label, {
    placeholder: label,
    validation: { required: false, type: 'text_field_validation' },
  });

const schema = (code: 'L1' | 'L9', pageTitle: string, fields: Json[], conditions?: Json[]) => ({
  layout: {
    theme: 'light',
    textColor: '#000000',
    spacing: 'normal',
    code,
    content: '<h1>New Fields Batch 3</h1>',
    customBackGroundColor: '#ffffff',
    backgroundImageKey: '',
    pageMode: 'multipage',
    isCustomBackgroundColorEnabled: false,
  },
  isShuffleEnabled: false,
  pages: [{ id: 'nf3-page-1', title: pageTitle, order: 0, fields }],
  ...(conditions ? { conditions } : {}),
});

const showFieldRule = (id: string, fieldId: string, operator: string, value: string, targetId: string): Json => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId, operator, value }],
  actions: [{ type: 'showField', fieldIds: [targetId] }],
});

export const NF3_FIXTURE_NAMES = [
  'blank builder',
  'reorder',
  'address required parts',
  'address hidden parts',
  'address default country',
  'ranking',
  'ranking required',
  'address and ranking',
  'address condition',
  'ranking condition',
] as const;
export type Nf3FixtureName = (typeof NF3_FIXTURE_NAMES)[number];

export function buildNf3Fixture(name: string): Json {
  switch (name as Nf3FixtureName) {
    // Builder: one seed field (L1 layout + rail page, like @field-library)
    case 'blank builder':
      return schema('L1', NF3_BUILDER_PAGE_TITLE, [textField(NF3_IDS.seed, 'Seed Question')]);

    // Builder: a configured address (4 parts, 2 required, default country) and a ranking, reorder/duplicate material
    case 'reorder':
      return schema('L1', NF3_BUILDER_PAGE_TITLE, [
        addressField({
          shownParts: ['line1', 'city', 'postalCode', 'country'],
          requiredParts: ['line1', 'city'],
          defaultCountry: 'India',
        }),
        rankingField({ options: ['Red', 'Green', 'Blue'] }),
        textField(NF3_IDS.seed, 'Seed Question'),
      ]);

    // Viewer: line1, city and country are required; postal code is shown but optional
    case 'address required parts':
      return schema('L9', 'Details', [
        addressField({
          shownParts: ['line1', 'city', 'postalCode', 'country'],
          requiredParts: ['line1', 'city', 'country'],
        }),
      ]);

    // Viewer: only line1 and city exist, nothing required
    case 'address hidden parts':
      return schema('L9', 'Details', [addressField({ shownParts: ['line1', 'city'], requiredParts: [] })]);

    case 'address default country':
      return schema('L9', 'Details', [
        addressField({ shownParts: ['line1', 'city', 'country'], requiredParts: ['line1'], defaultCountry: 'India' }),
      ]);

    case 'ranking':
      return schema('L9', 'Details', [rankingField({ options: ['Alpha', 'Beta', 'Gamma'] })]);

    case 'ranking required':
      return schema('L9', 'Details', [rankingField({ options: ['Alpha', 'Beta', 'Gamma'], validation: required })]);

    // Responses / filters / analytics: all six address parts + a Red/Green/Blue ranking
    case 'address and ranking':
      return schema('L9', 'Details', [
        addressField({
          shownParts: ['line1', 'line2', 'city', 'state', 'postalCode', 'country'],
          requiredParts: ['line1', 'city', 'country'],
        }),
        rankingField({ options: ['Red', 'Green', 'Blue'] }),
      ]);

    // Text rule on the joined address line: contains "chennai" (case-insensitive) shows the probe
    case 'address condition':
      return schema(
        'L9',
        'Details',
        [
          addressField({ shownParts: ['line1', 'city', 'country'], requiredParts: [] }),
          textField(NF3_IDS.probe, 'Chennai Follow-up'),
        ],
        [showFieldRule('rule-address-chennai', NF3_IDS.address, 'contains', 'Chennai', NF3_IDS.probe)]
      );

    // Choice rules on the top-ranked option
    case 'ranking condition':
      return schema(
        'L9',
        'Details',
        [
          rankingField({ options: ['Red', 'Green', 'Blue'] }),
          textField(NF3_IDS.probe, 'Red Fan Question'),
          textField(NF3_IDS.probeOther, 'Not Red Question'),
        ],
        [
          showFieldRule('rule-ranking-red', NF3_IDS.ranking, 'equals', 'Red', NF3_IDS.probe),
          showFieldRule('rule-ranking-not-red', NF3_IDS.ranking, 'notEquals', 'Red', NF3_IDS.probeOther),
        ]
      );

    default:
      throw new Error(`Unknown batch 3 fixture "${name}". Known: ${NF3_FIXTURE_NAMES.join(', ')}`);
  }
}
