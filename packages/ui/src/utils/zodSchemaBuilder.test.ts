import { describe, it, expect } from 'vitest';
import {
  FormPage,
  TextInputField,
  EmailField,
  PhoneNumberField,
  NumberField,
  RatingField,
  UrlField,
  TimeField,
  YesNoField,
  SliderField,
  ImageChoiceField,
  SignatureField,
  MatrixField,
  AddressField,
  RankingField,
  DateField,
  SelectField,
  CheckboxField,
  FileUploadField,
  HiddenField,
  TextFieldValidation,
  CheckboxFieldValidation,
  FillableFormFieldValidation,
} from '@dculus/types';
import { createPageDefaultValues, createPageSchema, validatePageData } from './zodSchemaBuilder';

const required = new FillableFormFieldValidation(true);
const optional = new FillableFormFieldValidation(false);

const page: FormPage = {
  id: 'p1',
  title: 'Page 1',
  order: 0,
  fields: [
    new TextInputField('text', 'Name', '', '', '', '', new TextFieldValidation(true, 3)),
    new EmailField('email', 'Email', '', '', '', '', required),
    new PhoneNumberField('phone', 'Phone', '', '', '', '', required),
    new NumberField('number', 'Age', '', '', '', '', required, 18, 99),
    new DateField('date', 'Date', '', '', '', '', optional, '2026-01-01', '2026-12-31'),
    new SelectField('select', 'Pick', '', '', '', required, ['A', 'B']),
    new CheckboxField('checkbox', 'Choose', [], '', '', '', new CheckboxFieldValidation(false, 2), ['X', 'Y', 'Z']),
    new FileUploadField('file', 'Upload', '', '', required, undefined, undefined, 3),
  ],
};

// Data that satisfies every visible field on the page
const validData = {
  text: 'Jane',
  email: 'jane@example.com',
  phone: '+14155552671',
  number: 30,
  date: '2026-06-15',
  select: 'A',
  checkbox: ['X', 'Y'],
  file: [{ name: 'a.pdf' }],
};

describe('createPageSchema without hidden fields (back-compat)', () => {
  it('accepts valid data and rejects missing required fields', () => {
    expect(createPageSchema(page).safeParse(validData).success).toBe(true);
    expect(
      createPageSchema(page).safeParse({ ...validData, text: '' }).success
    ).toBe(false);
  });

  it('an explicit empty hidden set behaves like no hidden set', () => {
    const schema = createPageSchema(page, new Set());
    expect(schema.safeParse({ ...validData, email: 'junk' }).success).toBe(false);
  });
});

describe('createPageSchema with hidden fields — schema-key omission (§9.6)', () => {
  it('omits the hidden field key entirely instead of relaxing it', () => {
    const schema = createPageSchema(page, new Set(['text']));
    expect(Object.keys(schema.shape)).not.toContain('text');
    expect(Object.keys(schema.shape)).toContain('email');
  });

  it('hidden required text with minLength never blocks (missing or invalid value)', () => {
    const schema = createPageSchema(page, new Set(['text']));
    const withoutText = Object.fromEntries(
      Object.entries(validData).filter(([key]) => key !== 'text')
    );
    expect(schema.safeParse(withoutText).success).toBe(true);
    // stale too-short value still in the data (kept-while-filling policy)
    expect(schema.safeParse({ ...validData, text: 'ab' }).success).toBe(true);
  });

  it('hidden required email ignores an invalid stale value', () => {
    const schema = createPageSchema(page, new Set(['email']));
    expect(schema.safeParse({ ...validData, email: 'not-an-email' }).success).toBe(true);
  });

  it('hidden required phone never demands a value', () => {
    const schema = createPageSchema(page, new Set(['phone']));
    expect(schema.safeParse({ ...validData, phone: '' }).success).toBe(true);
  });

  it("hidden required number with '' passes and its min/max refine cannot fire", () => {
    const schema = createPageSchema(page, new Set(['number']));
    expect(schema.safeParse({ ...validData, number: '' }).success).toBe(true);
    expect(schema.safeParse({ ...validData, number: 7 }).success).toBe(true); // out of 18–99
  });

  it('hidden date with a value outside minDate/maxDate passes', () => {
    const schema = createPageSchema(page, new Set(['date']));
    expect(schema.safeParse({ ...validData, date: '2020-01-01' }).success).toBe(true);
  });

  it('hidden required select never demands a choice', () => {
    const schema = createPageSchema(page, new Set(['select']));
    expect(schema.safeParse({ ...validData, select: '' }).success).toBe(true);
  });

  it('hidden optional checkbox with minSelections cannot block (§4 nuance)', () => {
    // visible: 1 of minimum 2 selections → blocks
    expect(
      createPageSchema(page).safeParse({ ...validData, checkbox: ['X'] }).success
    ).toBe(false);
    // hidden: same data passes
    expect(
      createPageSchema(page, new Set(['checkbox'])).safeParse({
        ...validData,
        checkbox: ['X'],
      }).success
    ).toBe(true);
  });

  it('hidden required file upload never demands an upload', () => {
    const schema = createPageSchema(page, new Set(['file']));
    expect(schema.safeParse({ ...validData, file: [] }).success).toBe(true);
  });

  it('visible fields keep validating while others are hidden', () => {
    const schema = createPageSchema(page, new Set(['text', 'number']));
    expect(
      schema.safeParse({ ...validData, text: '', number: '', email: 'junk' }).success
    ).toBe(false);
    expect(
      schema.safeParse({ ...validData, text: '', number: '' }).success
    ).toBe(true);
  });

  it('a fully hidden page validates any data', () => {
    const allIds = new Set(page.fields.map((f) => f.id));
    expect(createPageSchema(page, allIds).safeParse({}).success).toBe(true);
  });
});

describe('validatePageData with hidden fields (§4.2 second gate)', () => {
  it('fails on hidden-field errors without the hidden set (the silent data-loss path)', () => {
    const data = { ...validData, text: '' };
    expect(validatePageData(page, data).isValid).toBe(false);
  });

  it('passes the same data once the hidden set is threaded through', () => {
    const data = { ...validData, text: '' };
    const result = validatePageData(page, data, new Set(['text']));
    expect(result.isValid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('still reports visible-field errors with field ids', () => {
    const result = validatePageData(
      page,
      { ...validData, email: 'junk' },
      new Set(['text'])
    );
    expect(result.isValid).toBe(false);
    expect(result.errors.some((e) => e.field === 'email')).toBe(true);
    expect(result.errors.some((e) => e.field === 'text')).toBe(false);
  });
});

describe('conditional required overrides', () => {
  it('makes an optional text field required without mutating the field', () => {
    const target = page.fields[0];
    expect(createPageSchema(page, undefined, new Map([['text', true]])).safeParse({ ...validData, text: '' }).success).toBe(false);
    expect(target.validation.required).toBe(true);
  });

  it('makes a required field optional in both schema gates', () => {
    const overrides = new Map([['text', false]]);
    expect(createPageSchema(page, undefined, overrides).safeParse({ ...validData, text: '' }).success).toBe(true);
    expect(validatePageData(page, { ...validData, text: '' }, undefined, overrides).isValid).toBe(true);
  });

  it('hidden fields win over a required override', () => {
    const overrides = new Map([['text', true]]);
    expect(createPageSchema(page, new Set(['text']), overrides).safeParse({ ...validData, text: '' }).success).toBe(true);
    expect(validatePageData(page, { ...validData, text: '' }, new Set(['text']), overrides).isValid).toBe(true);
  });
});

describe('rating field validation', () => {
  const ratingPage = (field: RatingField): FormPage => ({ id: 'p', title: 'P', order: 0, fields: [field] });
  const stars = (req: boolean) =>
    ratingPage(new RatingField('r', 'Rating', '', '', '', '', new FillableFormFieldValidation(req), 'stars', 1, 5));
  const nps = (req: boolean) =>
    ratingPage(new RatingField('r', 'Score', '', '', '', '', new FillableFormFieldValidation(req), 'scale', 0, 10));
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { r: value }).isValid;

  it('accepts whole numbers inside the range, including 0 on a 0-10 scale', () => {
    expect(ok(stars(true), 1)).toBe(true);
    expect(ok(stars(true), 5)).toBe(true);
    expect(ok(nps(true), 0)).toBe(true);
    expect(ok(nps(true), 10)).toBe(true);
  });

  it('rejects out-of-range, fractional and non-numeric answers', () => {
    expect(ok(stars(false), 0)).toBe(false);
    expect(ok(stars(false), 6)).toBe(false);
    expect(ok(nps(false), 11)).toBe(false);
    expect(ok(nps(false), -1)).toBe(false);
    expect(ok(stars(false), 2.5)).toBe(false);
    expect(ok(stars(false), 'four')).toBe(false);
  });

  it('enforces required, treating 0 as an answer', () => {
    expect(ok(stars(true), '')).toBe(false);
    expect(ok(stars(true), undefined)).toBe(false);
    expect(ok(nps(true), 0)).toBe(true);
  });

  it('lets an optional rating stay blank', () => {
    expect(ok(stars(false), '')).toBe(true);
    expect(ok(stars(false), undefined)).toBe(true);
    expect(createPageSchema(stars(false)).safeParse({ r: '' }).success).toBe(true);
  });

  it('uses the field own range in the error message', () => {
    const result = validatePageData(nps(false), { r: 12 });
    expect(result.errors[0].message).toContain('between 0 and 10');
  });

  it('starts empty', () => {
    expect(createPageDefaultValues(stars(false))).toEqual({ r: '' });
  });
});

describe('hidden field validation', () => {
  const page = (field: HiddenField): FormPage => ({ id: 'p', title: 'P', order: 0, fields: [field] });
  const source = (defaultValue = '') =>
    page(new HiddenField('h', 'Source', defaultValue, '', '', '', new FillableFormFieldValidation(true), 'utm_source'));
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { h: value }).isValid;

  it('never blocks the page, even when blank or stored as required', () => {
    expect(ok(source(), '')).toBe(true);
    expect(ok(source(), undefined)).toBe(true);
    expect(ok(source(), 'newsletter')).toBe(true);
  });

  it('starts from the default value', () => {
    expect(createPageDefaultValues(source('direct'))).toEqual({ h: 'direct' });
    expect(createPageDefaultValues(source())).toEqual({ h: '' });
  });
});

describe('answer recall in validation messages', () => {
  it('names a question that quotes an answer without the quote, never a field id', () => {
    const recallPage: FormPage = {
      id: 'p-recall',
      title: 'Recall',
      order: 0,
      fields: [new TextInputField('q', 'Thanks {{name}}! Which session?', '', '', '', '', new TextFieldValidation(true))],
    };
    const result = createPageSchema(recallPage).safeParse({ q: '' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('Thanks! Which session? is required');
  });
});

describe('url field validation', () => {
  const urlPage = (req: boolean): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new UrlField('u', 'Website', '', '', '', '', new FillableFormFieldValidation(req))],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { u: value }).isValid;

  it('accepts complete and scheme-less web addresses', () => {
    expect(ok(urlPage(true), 'https://example.com')).toBe(true);
    expect(ok(urlPage(true), 'http://example.com/a?b=1')).toBe(true);
    expect(ok(urlPage(true), 'example.com')).toBe(true);
  });

  it('rejects non-web schemes, plain words and non-strings', () => {
    expect(ok(urlPage(false), 'javascript:alert(1)')).toBe(false);
    expect(ok(urlPage(false), 'ftp://example.com')).toBe(false);
    expect(ok(urlPage(false), 'not a url')).toBe(false);
    expect(ok(urlPage(false), 5)).toBe(false);
  });

  it('enforces required and lets an optional field stay blank', () => {
    expect(ok(urlPage(true), '')).toBe(false);
    expect(ok(urlPage(true), undefined)).toBe(false);
    expect(ok(urlPage(false), '')).toBe(true);
    expect(ok(urlPage(false), undefined)).toBe(true);
    expect(createPageSchema(urlPage(false)).safeParse({ u: '' }).success).toBe(true);
  });

  it('seeds the default value', () => {
    const field = new UrlField('u', 'Website', 'example.com', '', '', '', optional);
    expect(createPageDefaultValues({ id: 'p', title: 'P', order: 0, fields: [field] })).toEqual({
      u: 'https://example.com',
    });
  });
});

describe('time field validation', () => {
  const timePage = (req: boolean, min?: string, max?: string): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new TimeField('t', 'Time', '', '', '', '', new FillableFormFieldValidation(req), min, max)],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { t: value }).isValid;

  it('accepts HH:mm and rejects other shapes', () => {
    expect(ok(timePage(true), '09:30')).toBe(true);
    expect(ok(timePage(true), '23:59')).toBe(true);
    for (const bad of ['9:30', '24:00', '12:60', '12:30:00', 'noon', 930, true]) {
      expect(ok(timePage(false), bad), String(bad)).toBe(false);
    }
  });

  it('enforces min and max, and a window that wraps midnight', () => {
    const day = timePage(true, '09:00', '17:00');
    expect(ok(day, '09:00')).toBe(true);
    expect(ok(day, '17:01')).toBe(false);
    expect(ok(day, '08:59')).toBe(false);
    const night = timePage(true, '22:00', '02:00');
    expect(ok(night, '23:00')).toBe(true);
    expect(ok(night, '01:00')).toBe(true);
    expect(ok(night, '12:00')).toBe(false);
  });

  it('enforces required and lets an optional field stay blank', () => {
    expect(ok(timePage(true), '')).toBe(false);
    expect(ok(timePage(false), '')).toBe(true);
    expect(ok(timePage(false), undefined)).toBe(true);
  });

  it('uses the field own window in the error message', () => {
    const result = validatePageData(timePage(false, '09:00', '17:00'), { t: '20:00' });
    expect(result.errors[0].message).toContain('between 09:00 and 17:00');
  });

  it('repairs corrupt config instead of throwing', () => {
    expect(ok(timePage(true, '99:99', 'later'), '12:00')).toBe(true);
  });
});

describe('yes/no field validation', () => {
  const ynPage = (req: boolean): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new YesNoField('y', 'Consent', '', '', '', '', new FillableFormFieldValidation(req), 'Agree', 'Disagree')],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { y: value }).isValid;

  it('accepts only the canonical keys, never booleans or labels', () => {
    expect(ok(ynPage(true), 'yes')).toBe(true);
    expect(ok(ynPage(true), 'no')).toBe(true);
    for (const bad of [true, false, 'Yes', 'Agree', 1, 'maybe']) {
      expect(ok(ynPage(false), bad), String(bad)).toBe(false);
    }
  });

  it('enforces required and lets an optional field stay blank', () => {
    expect(ok(ynPage(true), '')).toBe(false);
    expect(ok(ynPage(true), undefined)).toBe(false);
    expect(ok(ynPage(false), '')).toBe(true);
    expect(ok(ynPage(false), undefined)).toBe(true);
  });

  it('seeds the default value', () => {
    const field = new YesNoField('y', 'Q', 'no', '', '', '', optional);
    expect(createPageDefaultValues({ id: 'p', title: 'P', order: 0, fields: [field] })).toEqual({ y: 'no' });
  });
});

describe('slider field validation', () => {
  const sliderPage = (req: boolean, def = ''): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new SliderField('s', 'Level', def, '', '', '', new FillableFormFieldValidation(req), 10, 50, 5)],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { s: value }).isValid;

  it('accepts numbers on the step grid inside the range', () => {
    expect(ok(sliderPage(true), 10)).toBe(true);
    expect(ok(sliderPage(true), 25)).toBe(true);
    expect(ok(sliderPage(true), 50)).toBe(true);
  });

  it('rejects out-of-range, off-step and non-numeric answers', () => {
    for (const bad of [5, 55, 12, 2.5, '25', 'abc']) expect(ok(sliderPage(false), bad)).toBe(false);
  });

  it('enforces required but lets an optional slider stay blank', () => {
    expect(ok(sliderPage(true), '')).toBe(false);
    expect(ok(sliderPage(true), undefined)).toBe(false);
    expect(ok(sliderPage(false), '')).toBe(true);
    expect(ok(sliderPage(false), undefined)).toBe(true);
  });

  it('puts the field own range in the error message', () => {
    expect(validatePageData(sliderPage(false), { s: 99 }).errors[0].message).toContain('between 10 and 50');
  });

  it('seeds the default (or nothing)', () => {
    expect(createPageDefaultValues(sliderPage(false, '30'))).toEqual({ s: 30 });
    expect(createPageDefaultValues(sliderPage(false))).toEqual({ s: '' });
  });
});

describe('image choice field validation', () => {
  const choicePage = (req: boolean, multiple = false): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [
      new ImageChoiceField('i', 'Pick', '', '', '', new FillableFormFieldValidation(req), ['A', 'B', 'C'], [], multiple),
    ],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { i: value }).isValid;

  it('accepts one existing option, or several when multiple is on', () => {
    expect(ok(choicePage(true), ['A'])).toBe(true);
    expect(ok(choicePage(true, true), ['A', 'C'])).toBe(true);
  });

  it('rejects several picks on a single-pick field, unknown options and duplicates', () => {
    expect(ok(choicePage(false), ['A', 'B'])).toBe(false);
    expect(ok(choicePage(false, true), ['Z'])).toBe(false);
    expect(ok(choicePage(false, true), ['A', 'A'])).toBe(false);
    expect(ok(choicePage(false), 'A')).toBe(false);
  });

  it('enforces required but lets an optional field stay empty', () => {
    expect(ok(choicePage(true), [])).toBe(false);
    expect(ok(choicePage(false), [])).toBe(true);
    expect(ok(choicePage(false), undefined)).toBe(true);
  });

  it('starts as an empty list', () => {
    expect(createPageDefaultValues(choicePage(false))).toEqual({ i: [] });
  });
});

describe('signature field validation', () => {
  const sigPage = (req: boolean): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new SignatureField('s', 'Signed', '', '', new FillableFormFieldValidation(req))],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { s: value }).isValid;
  const png = () => new File([new Uint8Array([1, 2, 3])], 'signature.png', { type: 'image/png' });

  it('accepts one PNG file or one stored png key', () => {
    expect(ok(sigPage(true), [png()])).toBe(true);
    expect(ok(sigPage(true), ['forms/f1/responses/1-abc-signature.png'])).toBe(true);
  });

  it('rejects other files, several entries and wrong shapes', () => {
    const jpeg = new File([new Uint8Array([1])], 'x.jpg', { type: 'image/jpeg' });
    expect(ok(sigPage(false), [jpeg])).toBe(false);
    expect(ok(sigPage(false), [png(), png()])).toBe(false);
    expect(ok(sigPage(false), ['forms/f1/doc.pdf'])).toBe(false);
    expect(ok(sigPage(false), 'signed')).toBe(false);
  });

  it('enforces required and lets an optional field stay empty', () => {
    expect(ok(sigPage(true), [])).toBe(false);
    expect(ok(sigPage(false), [])).toBe(true);
    expect(ok(sigPage(false), undefined)).toBe(true);
  });

  it('seeds an empty list', () => {
    expect(createPageDefaultValues(sigPage(false))).toEqual({ s: [] });
  });
});

describe('matrix field validation', () => {
  const rows = [
    { id: 'r1', label: 'Service' },
    { id: 'r2', label: 'Price' },
  ];
  const columns = [
    { id: 'c1', label: 'Bad' },
    { id: 'c2', label: 'Good' },
  ];
  const matrixPage = (req: boolean, requireAllRows = true): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new MatrixField('m', 'Rate us', '', '', new FillableFormFieldValidation(req), rows, columns, requireAllRows)],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { m: value }).isValid;

  it('accepts known row and column ids', () => {
    expect(ok(matrixPage(true), { r1: 'c1', r2: 'c2' })).toBe(true);
  });

  it('rejects unknown rows, unknown columns and non-object answers', () => {
    expect(ok(matrixPage(false), { r9: 'c1' })).toBe(false);
    expect(ok(matrixPage(false), { r1: 'c9' })).toBe(false);
    expect(ok(matrixPage(false), { r1: 3 })).toBe(false);
    expect(ok(matrixPage(false), ['c1'])).toBe(false);
    expect(ok(matrixPage(false), 'Good')).toBe(false);
  });

  it('required means every row, unless requireAllRows is off (then one row is enough)', () => {
    expect(ok(matrixPage(true), { r1: 'c1' })).toBe(false);
    expect(ok(matrixPage(true), {})).toBe(false);
    expect(ok(matrixPage(true, false), { r1: 'c1' })).toBe(true);
    expect(ok(matrixPage(true, false), {})).toBe(false);
  });

  it('lets an optional matrix stay empty or partly answered', () => {
    expect(ok(matrixPage(false), {})).toBe(true);
    expect(ok(matrixPage(false), '')).toBe(true);
    expect(ok(matrixPage(false), undefined)).toBe(true);
    expect(ok(matrixPage(false), { r1: 'c2' })).toBe(true);
  });

  it('names the unanswered row in the message and seeds an empty object', () => {
    const result = validatePageData(matrixPage(true), { m: { r1: 'c1' } });
    expect(result.errors[0].message).toContain('Price');
    expect(createPageDefaultValues(matrixPage(false))).toEqual({ m: {} });
  });
});

describe('address field validation', () => {
  const addressPage = (req: boolean, shown?: string[], requiredParts?: string[]): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [
      new AddressField('a', 'Home address', '', '', '', '', new FillableFormFieldValidation(req), shown, requiredParts),
    ],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { a: value }).isValid;
  const full = { line1: '1 Main St', city: 'Chennai', country: 'India' };

  it('accepts a complete address object', () => {
    expect(ok(addressPage(true, undefined, ['line1', 'city', 'country']), full)).toBe(true);
  });

  it('enforces required and lets an optional field stay blank', () => {
    expect(ok(addressPage(true), '')).toBe(false);
    expect(ok(addressPage(true), undefined)).toBe(false);
    expect(ok(addressPage(true), { city: ' ' })).toBe(false);
    expect(ok(addressPage(false), '')).toBe(true);
    expect(ok(addressPage(false), undefined)).toBe(true);
  });

  it('requires every required part once anything is entered', () => {
    const p = addressPage(false, undefined, ['line1', 'city', 'country']);
    expect(ok(p, { line1: '1 Main St' })).toBe(false);
    expect(ok(p, full)).toBe(true);
  });

  it('rejects wrong shapes, hidden parts and non-text parts', () => {
    const p = addressPage(false, ['line1', 'city'], []);
    expect(ok(p, '1 Main St')).toBe(false);
    expect(ok(p, ['x'])).toBe(false);
    expect(ok(p, { line1: 'a', country: 'India' })).toBe(false);
    expect(ok(p, { line1: 5 })).toBe(false);
  });

  it('seeds an empty answer (a default country is shown by the widget, not stored)', () => {
    const field = new AddressField('a', 'Q', '', '', '', '', optional, undefined, undefined, 'India');
    expect(createPageDefaultValues({ id: 'p', title: 'P', order: 0, fields: [field] })).toEqual({ a: '' });
  });
});

describe('ranking field validation', () => {
  const rankPage = (req: boolean): FormPage => ({
    id: 'p',
    title: 'P',
    order: 0,
    fields: [new RankingField('r', 'Rank them', '', '', '', new FillableFormFieldValidation(req), ['A', 'B', 'C'])],
  });
  const ok = (p: FormPage, value: unknown) => validatePageData(p, { r: value }).isValid;

  it('accepts a complete ranking in any order', () => {
    expect(ok(rankPage(true), ['C', 'A', 'B'])).toBe(true);
  });

  it('rejects partial, repeated, unknown and mistyped rankings', () => {
    for (const bad of [['A', 'B'], ['A', 'A', 'B'], ['A', 'B', 'X'], ['A', 'B', 3], 'A,B,C', { 0: 'A' }]) {
      expect(ok(rankPage(false), bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('enforces required and lets an optional field stay unranked', () => {
    expect(ok(rankPage(true), [])).toBe(false);
    expect(ok(rankPage(true), '')).toBe(false);
    expect(ok(rankPage(true), undefined)).toBe(false);
    expect(ok(rankPage(false), [])).toBe(true);
    expect(ok(rankPage(false), '')).toBe(true);
    expect(ok(rankPage(false), undefined)).toBe(true);
  });

  it('seeds an unranked answer', () => {
    const field = new RankingField('r', 'Q', '', '', '', optional, ['A', 'B']);
    expect(createPageDefaultValues({ id: 'p', title: 'P', order: 0, fields: [field] })).toEqual({ r: [] });
  });
});
