import { describe, it, expect } from 'vitest';
import { validateResponseAnswers } from '../responseAnswerValidation.js';

const schema = {
  pages: [
    {
      id: 'p1',
      title: 'Page',
      order: 0,
      fields: [
        { id: 'name', type: 'text_input_field', label: 'Name', validation: { required: true, maxLength: 5 } },
        { id: 'mail', type: 'email_field', label: 'Mail', validation: { required: false } },
        { id: 'age', type: 'number_field', label: 'Age', min: 18, max: 99, validation: { required: false } },
        { id: 'color', type: 'select_field', label: 'Color', options: ['red', 'blue'], validation: { required: false } },
        {
          id: 'tags',
          type: 'checkbox_field',
          label: 'Tags',
          options: ['a', 'b'],
          validation: { required: false, maxSelections: 1 },
        },
      ],
    },
  ],
  layout: { theme: 'light', textColor: '#000', spacing: 'normal', code: 'L1', content: '', customBackGroundColor: '', backgroundImageKey: '' },
  isShuffleEnabled: false,
};

const opts = { formId: 'form-1' };

describe('validateResponseAnswers', () => {
  it('accepts valid answers and drops unknown keys', () => {
    const result = validateResponseAnswers(schema, { name: 'Bob', ghost: 'x' }, opts);
    expect(result).toEqual({ name: 'Bob' });
  });

  it('rejects missing required field', () => {
    expect(() => validateResponseAnswers(schema, {}, opts)).toThrow(/Name/);
  });

  it('allows missing required field in partial mode', () => {
    expect(validateResponseAnswers(schema, {}, { ...opts, partial: true })).toEqual({});
  });

  it('rejects over-long text, bad email, out-of-range number, unknown option', () => {
    expect(() => validateResponseAnswers(schema, { name: 'Roberto' }, opts)).toThrow(/exceed/);
    expect(() => validateResponseAnswers(schema, { name: 'Bob', mail: 'nope' }, opts)).toThrow(/email/);
    expect(() => validateResponseAnswers(schema, { name: 'Bob', age: 5 }, opts)).toThrow(/at least 18/);
    expect(() => validateResponseAnswers(schema, { name: 'Bob', color: 'green' }, opts)).toThrow(/options/);
  });

  it('enforces checkbox max selections', () => {
    expect(() => validateResponseAnswers(schema, { name: 'Bob', tags: ['a', 'b'] }, opts)).toThrow(/at most 1/);
  });

  it('fails closed when the schema is missing', () => {
    expect(() => validateResponseAnswers(null, { name: 'Bob' }, opts)).toThrow(/unavailable/);
  });

  it('accepts a JSON-encoded string schema', () => {
    expect(validateResponseAnswers(JSON.stringify(schema), { name: 'Bob', extra: 1 }, opts)).toEqual({ name: 'Bob' });
  });

  it('fails closed when the string schema is not valid JSON', () => {
    expect(() => validateResponseAnswers('{not json', { name: 'Bob' }, opts)).toThrow(/unavailable/);
  });
});

describe('validateResponseAnswers: rating field', () => {
  const ratingSchema = (extra: Record<string, unknown>, required = false) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [
          { id: 'r', type: 'rating_field', label: 'Score', validation: { required }, ...extra },
        ],
      },
    ],
  });
  const stars = ratingSchema({ ratingStyle: 'stars', minValue: 1, maxValue: 5 });
  const nps = ratingSchema({ ratingStyle: 'scale', minValue: 0, maxValue: 10 });

  it('keeps a whole number within the range, including 0 on a 0-10 scale', () => {
    expect(validateResponseAnswers(stars, { r: 4 }, opts)).toEqual({ r: 4 });
    expect(validateResponseAnswers(nps, { r: 0 }, opts)).toEqual({ r: 0 });
    expect(validateResponseAnswers(nps, { r: 10 }, opts)).toEqual({ r: 10 });
  });

  it('rejects out-of-range, fractional, string and boolean answers', () => {
    expect(() => validateResponseAnswers(stars, { r: 0 }, opts)).toThrow(/between 1 and 5/);
    expect(() => validateResponseAnswers(stars, { r: 6 }, opts)).toThrow(/between 1 and 5/);
    expect(() => validateResponseAnswers(nps, { r: 11 }, opts)).toThrow(/between 0 and 10/);
    expect(() => validateResponseAnswers(stars, { r: 2.5 }, opts)).toThrow(/whole number/);
    expect(() => validateResponseAnswers(stars, { r: '4' }, opts)).toThrow(/whole number/);
    expect(() => validateResponseAnswers(stars, { r: true }, opts)).toThrow(/whole number/);
  });

  it('enforces required but accepts a blank optional rating', () => {
    const required = ratingSchema({ ratingStyle: 'stars', minValue: 1, maxValue: 5 }, true);
    expect(() => validateResponseAnswers(required, {}, opts)).toThrow(/Score/);
    expect(() => validateResponseAnswers(required, { r: '' }, opts)).toThrow(/required/);
    expect(validateResponseAnswers(required, {}, { ...opts, partial: true })).toEqual({});
    expect(validateResponseAnswers(stars, {}, opts)).toEqual({});
    expect(validateResponseAnswers(stars, { r: '' }, opts)).toEqual({ r: '' });
  });

  it('repairs a corrupt stored range instead of trusting it', () => {
    const corrupt = ratingSchema({ ratingStyle: 'stars', minValue: 0, maxValue: 99 });
    // Stars start at 1 and max is capped at 10
    expect(() => validateResponseAnswers(corrupt, { r: 0 }, opts)).toThrow(/between 1 and 10/);
    expect(validateResponseAnswers(corrupt, { r: 10 }, opts)).toEqual({ r: 10 });
  });
});

describe('validateResponseAnswers: hidden field', () => {
  const hiddenSchema = (conditions?: unknown[]) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [
          { id: 'src', type: 'hidden_field', label: 'Source', paramName: 'utm_source', validation: { required: true } },
          { id: 'name', type: 'text_input_field', label: 'Name', validation: { required: false } },
        ],
      },
    ],
    ...(conditions && { conditions }),
  });

  it('keeps a string value, so it is stored with the response', () => {
    expect(validateResponseAnswers(hiddenSchema(), { src: 'newsletter' }, opts)).toEqual({ src: 'newsletter' });
  });

  it('rejects non-strings and values over the length cap', () => {
    expect(() => validateResponseAnswers(hiddenSchema(), { src: 42 }, opts)).toThrow(/Source/);
    expect(() => validateResponseAnswers(hiddenSchema(), { src: ['a'] }, opts)).toThrow(/text value/);
    expect(() => validateResponseAnswers(hiddenSchema(), { src: 'x'.repeat(1001) }, opts)).toThrow(/1000 characters/);
  });

  it('is never required, even when stored as required or required by a logic rule', () => {
    const requiredByRule = hiddenSchema([
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'name', operator: 'isFilled' }],
        actions: [{ type: 'requireField', fieldIds: ['src'] }],
      },
    ]);
    expect(validateResponseAnswers(hiddenSchema(), {}, opts)).toEqual({});
    expect(validateResponseAnswers(requiredByRule, { name: 'Ada', src: '' }, opts)).toEqual({ name: 'Ada', src: '' });
  });
});

describe('validateResponseAnswers: url, time and yes/no fields', () => {
  const single = (field: Record<string, unknown>, required = false) => ({
    ...schema,
    pages: [{ id: 'p1', title: 'Page', order: 0, fields: [{ id: 'f', label: 'Q', validation: { required }, ...field }] }],
  });
  const url = single({ type: 'url_field' });
  const time = single({ type: 'time_field', minTime: '09:00', maxTime: '17:00' });
  const night = single({ type: 'time_field', minTime: '22:00', maxTime: '02:00' });
  const yesNo = single({ type: 'yes_no_field', yesLabel: 'Agree', noLabel: 'Disagree' });

  it('keeps answers of the new types instead of deleting them (ANSWERABLE_TYPES)', () => {
    expect(validateResponseAnswers(url, { f: 'https://example.com' }, opts)).toEqual({ f: 'https://example.com' });
    expect(validateResponseAnswers(time, { f: '12:30' }, opts)).toEqual({ f: '12:30' });
    expect(validateResponseAnswers(yesNo, { f: 'yes' }, opts)).toEqual({ f: 'yes' });
  });

  it('url: accepts only an already-normalized http(s) address, with no coercion', () => {
    expect(() => validateResponseAnswers(url, { f: 'example.com' }, opts)).toThrow(/web address/);
    expect(() => validateResponseAnswers(url, { f: 'javascript:alert(1)' }, opts)).toThrow(/web address/);
    expect(() => validateResponseAnswers(url, { f: 'ftp://example.com' }, opts)).toThrow(/web address/);
    expect(() => validateResponseAnswers(url, { f: `https://example.com/${'a'.repeat(2100)}` }, opts)).toThrow(/web address/);
    expect(() => validateResponseAnswers(url, { f: 5 }, opts)).toThrow(/web address/);
    expect(() => validateResponseAnswers(url, { f: ['https://example.com'] }, opts)).toThrow(/web address/);
  });

  it('time: accepts HH:mm inside the window and rejects other shapes or times outside it', () => {
    expect(() => validateResponseAnswers(time, { f: '9:30' }, opts)).toThrow(/valid time/);
    expect(() => validateResponseAnswers(time, { f: '24:00' }, opts)).toThrow(/valid time/);
    expect(() => validateResponseAnswers(time, { f: 930 }, opts)).toThrow(/valid time/);
    expect(() => validateResponseAnswers(time, { f: '08:59' }, opts)).toThrow(/between 09:00 and 17:00/);
    expect(() => validateResponseAnswers(time, { f: '17:01' }, opts)).toThrow(/between 09:00 and 17:00/);
    expect(validateResponseAnswers(time, { f: '09:00' }, opts)).toEqual({ f: '09:00' });
    expect(validateResponseAnswers(time, { f: '17:00' }, opts)).toEqual({ f: '17:00' });
  });

  it('time: a min after the max wraps midnight', () => {
    expect(validateResponseAnswers(night, { f: '23:15' }, opts)).toEqual({ f: '23:15' });
    expect(validateResponseAnswers(night, { f: '01:00' }, opts)).toEqual({ f: '01:00' });
    expect(() => validateResponseAnswers(night, { f: '12:00' }, opts)).toThrow(/between 22:00 and 02:00/);
  });

  it('time: ignores a corrupt stored bound instead of trusting it', () => {
    const corrupt = single({ type: 'time_field', minTime: '99:99', maxTime: '17:00' });
    expect(validateResponseAnswers(corrupt, { f: '03:00' }, opts)).toEqual({ f: '03:00' });
    expect(() => validateResponseAnswers(corrupt, { f: '18:00' }, opts)).toThrow(/at or before 17:00/);
  });

  it('yes/no: only the canonical keys, never a boolean or the label', () => {
    expect(validateResponseAnswers(yesNo, { f: 'no' }, opts)).toEqual({ f: 'no' });
    for (const bad of [true, false, 'Yes', 'Agree', 1, 'maybe', ['yes']]) {
      expect(() => validateResponseAnswers(yesNo, { f: bad }, opts), String(bad)).toThrow(/yes or no/);
    }
  });

  it('enforces required and accepts a blank optional answer', () => {
    for (const field of [{ type: 'url_field' }, { type: 'time_field' }, { type: 'yes_no_field' }]) {
      const req = single(field, true);
      expect(() => validateResponseAnswers(req, {}, opts)).toThrow(/Q/);
      expect(() => validateResponseAnswers(req, { f: '' }, opts)).toThrow(/required/);
      expect(validateResponseAnswers(req, {}, { ...opts, partial: true })).toEqual({});
      expect(validateResponseAnswers(single(field), { f: '' }, opts)).toEqual({ f: '' });
    }
  });
});

describe('validateResponseAnswers: slider field', () => {
  const sliderSchema = (extra: Record<string, unknown>, required = false) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [{ id: 's', type: 'slider_field', label: 'Level', validation: { required }, ...extra }],
      },
    ],
  });
  const grid = sliderSchema({ minValue: 10, maxValue: 50, step: 5 });

  it('keeps a number on the step grid inside the range', () => {
    for (const ok of [10, 25, 50]) expect(validateResponseAnswers(grid, { s: ok }, opts)).toEqual({ s: ok });
  });

  it('rejects out-of-range, off-step and non-number answers', () => {
    expect(() => validateResponseAnswers(grid, { s: 5 }, opts)).toThrow(/between 10 and 50/);
    expect(() => validateResponseAnswers(grid, { s: 55 }, opts)).toThrow(/between 10 and 50/);
    expect(() => validateResponseAnswers(grid, { s: 12 }, opts)).toThrow(/steps of 5/);
    for (const bad of ['25', true, NaN, Infinity, [25]]) {
      expect(() => validateResponseAnswers(grid, { s: bad }, opts), String(bad)).toThrow(/must be a number/);
    }
  });

  it('accepts float steps without float noise', () => {
    const tenths = sliderSchema({ minValue: 0, maxValue: 1, step: 0.1 });
    expect(validateResponseAnswers(tenths, { s: 0.3 }, opts)).toEqual({ s: 0.3 });
    expect(() => validateResponseAnswers(tenths, { s: 0.35 }, opts)).toThrow(/steps of 0.1/);
  });

  it('enforces required, accepts a blank optional answer, treats 0 as an answer', () => {
    const required = sliderSchema({ minValue: 0, maxValue: 10, step: 1 }, true);
    expect(() => validateResponseAnswers(required, {}, opts)).toThrow(/Level/);
    expect(() => validateResponseAnswers(required, { s: '' }, opts)).toThrow(/required/);
    expect(validateResponseAnswers(required, { s: 0 }, opts)).toEqual({ s: 0 });
    expect(validateResponseAnswers(grid, { s: '' }, opts)).toEqual({ s: '' });
  });

  it('repairs a corrupt stored config instead of trusting it', () => {
    const corrupt = sliderSchema({ minValue: 50, maxValue: 10, step: -1 });
    expect(validateResponseAnswers(corrupt, { s: 100 }, opts)).toEqual({ s: 100 });
    expect(() => validateResponseAnswers(corrupt, { s: 101 }, opts)).toThrow(/between 0 and 100/);
  });
});

describe('validateResponseAnswers: image choice field', () => {
  const choiceSchema = (extra: Record<string, unknown>, required = false) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [
          {
            id: 'i',
            type: 'image_choice_field',
            label: 'Pick',
            options: ['A', 'B', 'C'],
            validation: { required },
            ...extra,
          },
        ],
      },
    ],
  });
  const single = choiceSchema({});
  const multi = choiceSchema({ multiple: true });

  it('keeps one existing option as a list', () => {
    expect(validateResponseAnswers(single, { i: ['A'] }, opts)).toEqual({ i: ['A'] });
    expect(validateResponseAnswers(multi, { i: ['C', 'A'] }, opts)).toEqual({ i: ['C', 'A'] });
  });

  it('rejects wrong shapes, unknown options, duplicates and too many picks', () => {
    expect(() => validateResponseAnswers(single, { i: 'A' }, opts)).toThrow(/list of selected options/);
    expect(() => validateResponseAnswers(single, { i: ['A', 'B'] }, opts)).toThrow(/single available option/);
    expect(() => validateResponseAnswers(multi, { i: ['Z'] }, opts)).toThrow(/not available/);
    expect(() => validateResponseAnswers(multi, { i: ['A', 'A'] }, opts)).toThrow(/not available/);
    expect(() => validateResponseAnswers(multi, { i: [1] }, opts)).toThrow(/not available/);
    expect(() => validateResponseAnswers(single, { i: { 0: 'A' } }, opts)).toThrow(/list of selected options/);
  });

  it('enforces required and accepts an empty optional answer', () => {
    const required = choiceSchema({}, true);
    expect(() => validateResponseAnswers(required, {}, opts)).toThrow(/Pick/);
    expect(() => validateResponseAnswers(required, { i: [] }, opts)).toThrow(/required/);
    expect(validateResponseAnswers(required, {}, { ...opts, partial: true })).toEqual({});
    expect(validateResponseAnswers(single, { i: [] }, opts)).toEqual({ i: [] });
  });

  it('is not dropped as an unknown type', () => {
    expect(Object.keys(validateResponseAnswers(single, { i: ['A'], bogus: 1 }, opts))).toEqual(['i']);
  });
});

describe('validateResponseAnswers: signature field', () => {
  const sigSchema = (required = false) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [{ id: 'sig', type: 'signature_field', label: 'Sign', validation: { required } }],
      },
    ],
  });
  const key = 'files/form-response/form-1/1712345678901-11111111-1111-1111-1111-111111111111-signature.png';

  it('keeps one png key for this form (the answer is not deleted as unknown)', () => {
    expect(validateResponseAnswers(sigSchema(), { sig: [key] }, opts)).toEqual({ sig: [key] });
  });

  it('rejects a key from another form, a non-png, several keys, and non-arrays', () => {
    const other = key.replace('form-1', 'form-2');
    expect(() => validateResponseAnswers(sigSchema(), { sig: [other] }, opts)).toThrow(/invalid file reference/);
    expect(() => validateResponseAnswers(sigSchema(), { sig: [key.replace('.png', '.exe')] }, opts)).toThrow(/signature image/);
    expect(() => validateResponseAnswers(sigSchema(), { sig: [key, key] }, opts)).toThrow(/signature image/);
    expect(() => validateResponseAnswers(sigSchema(), { sig: key }, opts)).toThrow(/signature/);
    expect(() => validateResponseAnswers(sigSchema(), { sig: { a: 1 } }, opts)).toThrow(/signature/);
  });

  it('enforces required but accepts a blank optional signature', () => {
    expect(() => validateResponseAnswers(sigSchema(true), {}, opts)).toThrow(/Sign/);
    expect(() => validateResponseAnswers(sigSchema(true), { sig: [] }, opts)).toThrow(/sign/);
    expect(validateResponseAnswers(sigSchema(true), {}, { ...opts, partial: true })).toEqual({});
    expect(validateResponseAnswers(sigSchema(), {}, opts)).toEqual({});
    expect(validateResponseAnswers(sigSchema(), { sig: [] }, opts)).toEqual({ sig: [] });
  });
});

describe('validateResponseAnswers: matrix field', () => {
  const rows = [
    { id: 'r1', label: 'Service' },
    { id: 'r2', label: 'Price' },
  ];
  const columns = [
    { id: 'c1', label: 'Poor' },
    { id: 'c2', label: 'Good' },
  ];
  const matrixSchema = (extra: Record<string, unknown> = {}, required = false) => ({
    ...schema,
    pages: [
      {
        id: 'p1',
        title: 'Page',
        order: 0,
        fields: [{ id: 'm', type: 'matrix_field', label: 'Rate', rows, columns, validation: { required }, ...extra }],
      },
    ],
  });

  it('keeps an answer keyed by the field\'s own row and column ids', () => {
    expect(validateResponseAnswers(matrixSchema(), { m: { r1: 'c1', r2: 'c2' } }, opts)).toEqual({ m: { r1: 'c1', r2: 'c2' } });
    expect(validateResponseAnswers(matrixSchema(), { m: { r1: 'c2' } }, opts)).toEqual({ m: { r1: 'c2' } });
  });

  it('rejects unknown rows or columns, non-string choices and non-objects', () => {
    expect(() => validateResponseAnswers(matrixSchema(), { m: { rX: 'c1' } }, opts)).toThrow(/row/);
    expect(() => validateResponseAnswers(matrixSchema(), { m: { r1: 'cX' } }, opts)).toThrow(/choice/);
    expect(() => validateResponseAnswers(matrixSchema(), { m: { r1: 1 } }, opts)).toThrow(/Rate/);
    expect(() => validateResponseAnswers(matrixSchema(), { m: ['c1'] }, opts)).toThrow(/Rate/);
    expect(() => validateResponseAnswers(matrixSchema(), { m: 'c1' }, opts)).toThrow(/Rate/);
  });

  it('caps the number of keys so a huge object is rejected before it is walked', () => {
    const huge = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, 'c1']));
    expect(() => validateResponseAnswers(matrixSchema(), { m: huge }, opts)).toThrow(/Rate/);
  });

  it('required: needs every row by default, or at least one when requireAllRows is off', () => {
    expect(() => validateResponseAnswers(matrixSchema({}, true), {}, opts)).toThrow(/Rate/);
    expect(() => validateResponseAnswers(matrixSchema({}, true), { m: {} }, opts)).toThrow(/required/);
    expect(() => validateResponseAnswers(matrixSchema({}, true), { m: { r1: 'c1' } }, opts)).toThrow(/Price/);
    expect(validateResponseAnswers(matrixSchema({}, true), { m: { r1: 'c1', r2: 'c2' } }, opts)).toEqual({ m: { r1: 'c1', r2: 'c2' } });
    expect(validateResponseAnswers(matrixSchema({ requireAllRows: false }, true), { m: { r1: 'c1' } }, opts)).toEqual({ m: { r1: 'c1' } });
  });

  it('accepts a blank optional matrix and partial required data', () => {
    expect(validateResponseAnswers(matrixSchema(), {}, opts)).toEqual({});
    expect(validateResponseAnswers(matrixSchema(), { m: {} }, opts)).toEqual({ m: {} });
    expect(validateResponseAnswers(matrixSchema({}, true), {}, { ...opts, partial: true })).toEqual({});
  });
});

describe('validateResponseAnswers: address and ranking fields', () => {
  const single = (field: Record<string, unknown>, required = false) => ({
    ...schema,
    pages: [{ id: 'p1', title: 'Page', order: 0, fields: [{ id: 'f', label: 'Q', validation: { required }, ...field }] }],
  });
  const address = single({
    type: 'address_field',
    shownParts: ['line1', 'city', 'country'],
    requiredParts: ['line1', 'city'],
  });
  const ranking = single({ type: 'ranking_field', options: ['A', 'B', 'C'] });
  const full = { line1: '1 Main St', city: 'Chennai', country: 'India' };

  it('keeps answers of the new types instead of deleting them (ANSWERABLE_TYPES)', () => {
    expect(validateResponseAnswers(address, { f: full }, opts)).toEqual({ f: full });
    expect(validateResponseAnswers(ranking, { f: ['C', 'A', 'B'] }, opts)).toEqual({ f: ['C', 'A', 'B'] });
  });

  it('address: accepts an object of the shown text parts with every required part filled', () => {
    expect(validateResponseAnswers(address, { f: { line1: 'a', city: 'b' } }, opts)).toEqual({
      f: { line1: 'a', city: 'b' },
    });
  });

  it('address: rejects a missing required part, hidden parts, unknown parts, wrong types and long parts', () => {
    expect(() => validateResponseAnswers(address, { f: { line1: '1 Main St' } }, opts)).toThrow(/city/);
    expect(() => validateResponseAnswers(address, { f: { ...full, state: 'TN' } }, opts)).toThrow(/not part of this address/);
    expect(() => validateResponseAnswers(address, { f: { ...full, bogus: 'x' } }, opts)).toThrow(/not part of this address/);
    expect(() => validateResponseAnswers(address, { f: '1 Main St' }, opts)).toThrow(/address/);
    expect(() => validateResponseAnswers(address, { f: ['x'] }, opts)).toThrow(/address/);
    expect(() => validateResponseAnswers(address, { f: { line1: 5, city: 'b' } }, opts)).toThrow(/address/);
    expect(() => validateResponseAnswers(address, { f: { line1: 'a'.repeat(5000), city: 'b' } }, opts)).toThrow(/cannot exceed/);
  });

  it('address: a corrupt stored part list is repaired, not trusted', () => {
    const corrupt = single({ type: 'address_field', shownParts: 'nope', requiredParts: 7 });
    expect(validateResponseAnswers(corrupt, { f: { city: 'Chennai', state: 'TN' } }, opts)).toEqual({
      f: { city: 'Chennai', state: 'TN' },
    });
  });

  it('ranking: only a complete ranking of the current options', () => {
    for (const bad of [['A', 'B'], ['A', 'A', 'B'], ['A', 'B', 'D'], ['A', 'B', 'C', 'A'], 'A,B,C', { 0: 'A' }, ['A', 'B', 3]]) {
      expect(() => validateResponseAnswers(ranking, { f: bad }, opts), JSON.stringify(bad)).toThrow(/rank every option/);
    }
  });

  it('enforces required and accepts a blank optional answer', () => {
    for (const field of [{ type: 'address_field' }, { type: 'ranking_field', options: ['A', 'B'] }]) {
      const req = single(field, true);
      expect(() => validateResponseAnswers(req, {}, opts)).toThrow(/Q/);
      expect(() => validateResponseAnswers(req, { f: '' }, opts)).toThrow(/required/);
      expect(() => validateResponseAnswers(req, { f: [] }, opts)).toThrow(/required/);
      expect(validateResponseAnswers(req, {}, { ...opts, partial: true })).toEqual({});
      expect(validateResponseAnswers(single(field), { f: '' }, opts)).toEqual({ f: '' });
    }
  });

  it('partial mode tolerates an unfinished address but never a malformed one', () => {
    expect(validateResponseAnswers(address, { f: { line1: '1 Main St' } }, { ...opts, partial: true })).toEqual({
      f: { line1: '1 Main St' },
    });
    expect(() => validateResponseAnswers(address, { f: { line1: 5 } }, { ...opts, partial: true })).toThrow(/address/);
  });
});
