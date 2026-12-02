/**
 * Form schemas (sent through the createForm mutation) for the "new fields batch 2" E2E
 * feature: Slider and Image choice. Field ids are stable so steps can address widgets by id.
 * Conditions are authored here (like Batch 1) rather than through the builder UI.
 */

export const NF2_IDS = {
  slider: 'nf2-slider',
  imageChoice: 'nf2-image-choice',
  seed: 'nf2-seed',
  probe: 'nf2-probe',
  probeHigh: 'nf2-probe-high',
  probeLow: 'nf2-probe-low',
} as const;

type Json = Record<string, unknown>;

const fillable = { required: false, type: 'fillable_form_field' };
const requiredValidation = { required: true, type: 'fillable_form_field' };

/** Never loads in CI (and need not): the viewer falls back to the placeholder, the tile stays selectable. */
export const NF2_IMAGE_URL = 'https://cdn.example.com/e2e/option-image.png';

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

export const sliderField = (extra: Json = {}): Json =>
  baseField(NF2_IDS.slider, 'slider_field', 'Satisfaction', {
    minValue: 0,
    maxValue: 100,
    step: 1,
    showValue: true,
    ...extra,
  });

export const imageChoiceField = (extra: Json = {}): Json =>
  baseField(NF2_IDS.imageChoice, 'image_choice_field', 'Favourite Colour', {
    options: ['Red', 'Green', 'Blue'],
    optionImages: ['', '', ''],
    multiple: false,
    ...extra,
  });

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
  content: '<h1>New Fields Batch 2</h1>',
  customBackGroundColor: '#ffffff',
  backgroundImageKey: '',
  pageMode: 'multipage',
  isCustomBackgroundColorEnabled: false,
});

const schema = (code: 'L1' | 'L9', pageTitle: string, fields: Json[], conditions?: Json[]) => ({
  layout: layout(code),
  isShuffleEnabled: false,
  pages: [{ id: 'nf2-page-1', title: pageTitle, order: 0, fields }],
  ...(conditions ? { conditions } : {}),
});

/** Title of the single builder page; steps click it in the journey rail. */
export const NF2_BUILDER_PAGE_TITLE = 'New Fields 2';

const showFieldRule = (id: string, fieldId: string, operator: string, value: unknown, targetId: string): Json => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId, operator, ...(value === undefined ? {} : { value }) }],
  actions: [{ type: 'showField', fieldIds: [targetId] }],
});

export const NF2_FIXTURE_NAMES = [
  'blank builder',
  'reorder',
  'slider default',
  'slider bounds',
  'slider decorated',
  'slider hidden value',
  'slider required',
  'image choice single',
  'image choice multiple',
  'image choice required',
  'image choice with images',
  'both',
  'slider condition',
  'image choice condition',
] as const;
export type Nf2FixtureName = (typeof NF2_FIXTURE_NAMES)[number];

export function buildFixture(name: string): Json {
  switch (name as Nf2FixtureName) {
    // Builder: L1 layout (like @field-library) with one seed field so the page is never empty
    case 'blank builder':
      return schema('L1', NF2_BUILDER_PAGE_TITLE, [textField(NF2_IDS.seed, 'Seed Question')]);

    // Builder: configured slider + image choice (with a picture and one picture-less option), then a text field
    case 'reorder':
      return schema('L1', NF2_BUILDER_PAGE_TITLE, [
        sliderField({ minValue: 10, maxValue: 50, step: 5, defaultValue: '30', lowLabel: 'Poor', highLabel: 'Great' }),
        imageChoiceField({
          options: ['Red', 'Green', 'Blue'],
          optionImages: [NF2_IMAGE_URL, '', NF2_IMAGE_URL],
          multiple: true,
        }),
        textField(NF2_IDS.seed, 'Seed Question'),
      ]);

    // Viewer: slider 0..100 step 1, optional
    case 'slider default':
      return schema('L9', 'Details', [sliderField(), textField(NF2_IDS.seed, 'Comment')]);

    // Viewer: slider 10..50 step 5
    case 'slider bounds':
      return schema('L9', 'Details', [sliderField({ minValue: 10, maxValue: 50, step: 5 })]);

    case 'slider decorated':
      return schema('L9', 'Details', [sliderField({ minValue: 0, maxValue: 10, step: 1, lowLabel: 'Poor', highLabel: 'Great' })]);

    case 'slider hidden value':
      return schema('L9', 'Details', [sliderField({ showValue: false })]);

    case 'slider required':
      return schema('L9', 'Details', [sliderField({ minValue: 0, maxValue: 100, step: 10, validation: { ...requiredValidation } })]);

    case 'image choice single':
      return schema('L9', 'Details', [imageChoiceField()]);

    case 'image choice multiple':
      return schema('L9', 'Details', [imageChoiceField({ multiple: true })]);

    case 'image choice required':
      return schema('L9', 'Details', [imageChoiceField({ validation: { ...requiredValidation } })]);

    // Red has a (never-loading) picture, Green and Blue have none -> placeholder tiles
    case 'image choice with images':
      return schema('L9', 'Details', [imageChoiceField({ optionImages: [NF2_IMAGE_URL, '', ''] })]);

    case 'both':
      return schema('L9', 'Details', [
        sliderField({ minValue: 0, maxValue: 100, step: 10 }),
        imageChoiceField({ multiple: true }),
      ]);

    case 'slider condition':
      return schema(
        'L9',
        'Details',
        [sliderField({ minValue: 0, maxValue: 100, step: 10 }), textField(NF2_IDS.probeHigh, 'High Score Follow-up'), textField(NF2_IDS.probeLow, 'Low Score Follow-up')],
        [
          showFieldRule('rule-slider-high', NF2_IDS.slider, 'greaterThan', 50, NF2_IDS.probeHigh),
          showFieldRule('rule-slider-low', NF2_IDS.slider, 'lessThan', 50, NF2_IDS.probeLow),
        ]
      );

    case 'image choice condition':
      return schema(
        'L9',
        'Details',
        [imageChoiceField({ multiple: true }), textField(NF2_IDS.probe, 'Why Red Follow-up')],
        [showFieldRule('rule-ic-red', NF2_IDS.imageChoice, 'contains', ['Red'], NF2_IDS.probe)]
      );

    default:
      throw new Error(`Unknown new-fields batch 2 fixture "${name}". Known: ${NF2_FIXTURE_NAMES.join(', ')}`);
  }
}
