import { describe, it, expect } from 'vitest';
import {
  ADDRESS_PARTS,
  ADDRESS_PART_MAX_LENGTH,
  AddressField,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  FieldType,
  FillableFormFieldValidation,
  deserializeFormField,
  describeAddressIssue,
  evaluateConditions,
  formatAddressValue,
  getAddressIssue,
  getFieldValidationSchema,
  isEmptyAddressValue,
  isGradableFieldType,
  normalizeAddressConfig,
  normalizeAddressValue,
  serializeFormField,
  type ConditionalRule,
} from '../index';

const make = (shown?: unknown, required?: unknown, country?: unknown, isRequired = false) =>
  new AddressField('a1', 'Home address', '', '', '', '', new FillableFormFieldValidation(isRequired), shown, required, country);

describe('normalizeAddressConfig', () => {
  it('defaults to every part shown and none required (new fields are seeded with the default required parts)', () => {
    const config = normalizeAddressConfig({});
    expect(config.shownParts).toEqual([...ADDRESS_PARTS]);
    expect(config.requiredParts).toEqual([]);
    expect(DEFAULT_ADDRESS_REQUIRED_PARTS).toEqual(['line1', 'city', 'country']);
    expect(config.defaultCountry).toBeFalsy();
  });

  it('repairs corrupt lists instead of throwing', () => {
    expect(normalizeAddressConfig(null).shownParts).toEqual([...ADDRESS_PARTS]);
    expect(normalizeAddressConfig({ shownParts: 'city', requiredParts: 5 }).shownParts).toEqual([...ADDRESS_PARTS]);
    expect(normalizeAddressConfig({ shownParts: [], requiredParts: [] }).shownParts).toEqual([...ADDRESS_PARTS]);
    expect(normalizeAddressConfig({ shownParts: ['bogus', 'city'] }).shownParts).toEqual(['city']);
  });

  it('keeps parts in display order and drops required parts that are not shown', () => {
    const config = normalizeAddressConfig({ shownParts: ['country', 'city'], requiredParts: ['country', 'line1', 'city'] });
    expect(config.shownParts).toEqual(['city', 'country']);
    expect(config.requiredParts).toEqual(['city', 'country']);
  });

  it('trims and caps the default country', () => {
    expect(normalizeAddressConfig({ defaultCountry: '  India ' }).defaultCountry).toBe('India');
    expect(normalizeAddressConfig({ defaultCountry: 'x'.repeat(500) }).defaultCountry).toHaveLength(
      ADDRESS_PART_MAX_LENGTH.country
    );
    expect(normalizeAddressConfig({ defaultCountry: 7 }).defaultCountry).toBeFalsy();
  });
});

describe('address values', () => {
  it('treats blank parts as empty', () => {
    expect(isEmptyAddressValue('')).toBe(true);
    expect(isEmptyAddressValue(undefined)).toBe(true);
    expect(isEmptyAddressValue({})).toBe(true);
    expect(isEmptyAddressValue({ line1: '  ', city: '' })).toBe(true);
    expect(isEmptyAddressValue({ city: 'Chennai' })).toBe(false);
  });

  it('formats one line in display order and skips blanks', () => {
    expect(formatAddressValue({ country: 'India', line1: '1 Main St', city: ' Chennai ', state: '' })).toBe(
      '1 Main St, Chennai, India'
    );
    expect(formatAddressValue('')).toBe('');
    expect(formatAddressValue(['a'])).toBe('');
  });

  it('normalizes to the shown parts only, trimmed, or to an empty string', () => {
    expect(normalizeAddressValue({ line1: ' 1 Main ', city: 'X', junk: 'y' }, ['line1'])).toEqual({ line1: '1 Main' });
    expect(normalizeAddressValue({ city: '  ' })).toBe('');
    expect(normalizeAddressValue('text')).toBe('');
  });
});

describe('getAddressIssue', () => {
  const config = { shownParts: ['line1', 'city', 'country'], requiredParts: ['line1', 'city'] };

  it('accepts a complete answer and an empty optional one', () => {
    expect(getAddressIssue({ line1: '1 Main', city: 'Chennai' }, config, true)).toBeNull();
    expect(getAddressIssue('', config, false)).toBeNull();
  });

  it('requires an answer when the field is required', () => {
    expect(getAddressIssue('', config, true)).toEqual({ code: 'required' });
    expect(getAddressIssue({ city: ' ' }, config, true)).toEqual({ code: 'required' });
  });

  it('requires each required part once something is entered', () => {
    expect(getAddressIssue({ line1: '1 Main' }, config, false)).toEqual({ code: 'missingPart', part: 'city' });
  });

  it('rejects wrong shapes, unknown parts, hidden parts and over-long parts', () => {
    expect(getAddressIssue('1 Main', config, false)).toEqual({ code: 'type' });
    expect(getAddressIssue(['x'], config, false)).toEqual({ code: 'type' });
    expect(getAddressIssue({ line1: 5, city: 'X' }, config, false)).toEqual({ code: 'type' });
    expect(getAddressIssue({ line1: 'a', city: 'b', bogus: 'c' }, config, false)).toMatchObject({ code: 'unknownPart' });
    expect(getAddressIssue({ line1: 'a', city: 'b', state: 'c' }, config, false)).toMatchObject({ code: 'unknownPart' });
    expect(
      getAddressIssue({ line1: 'x'.repeat(ADDRESS_PART_MAX_LENGTH.line1 + 1), city: 'b' }, config, false)
    ).toMatchObject({ code: 'tooLong', part: 'line1' });
  });

  it('describes every issue in plain English', () => {
    expect(describeAddressIssue({ code: 'required' })).toMatch(/required/);
    expect(describeAddressIssue({ code: 'missingPart', part: 'city' })).toMatch(/city/);
    expect(describeAddressIssue({ code: 'type' })).toMatch(/address/);
  });
});

describe('AddressField', () => {
  it('is an address_field with defaults and no text default', () => {
    const f = make();
    expect(f.type).toBe(FieldType.ADDRESS_FIELD);
    expect(f.defaultValue).toBe('');
    expect(f.shownParts).toEqual([...ADDRESS_PARTS]);
    expect('defaultCountry' in f).toBe(false);
  });

  it('repairs bad stored config in the constructor', () => {
    const f = make('nope', { a: 1 }, 42);
    expect(f.shownParts).toEqual([...ADDRESS_PARTS]);
    expect(f.requiredParts).toEqual([]);
    expect(f.defaultCountry).toBeUndefined();
  });

  it('round-trips through serialize and deserialize, including grading plumbing', () => {
    const data = { ...serializeFormField(make(['city', 'country'], ['country'], 'India', true)) };
    const back = deserializeFormField(data) as AddressField;
    expect(back).toBeInstanceOf(AddressField);
    expect(back.shownParts).toEqual(['city', 'country']);
    expect(back.requiredParts).toEqual(['country']);
    expect(back.defaultCountry).toBe('India');
    expect(back.validation.required).toBe(true);
  });

  it('is not gradable', () => {
    expect(isGradableFieldType(FieldType.ADDRESS_FIELD)).toBe(false);
  });
});

describe('address settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.ADDRESS_FIELD);
  const base = { label: 'Where do you live?', shownParts: ['line1', 'city'], requiredParts: ['city'] };

  it('accepts a valid configuration', () => {
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, defaultCountry: 'India' }).success).toBe(true);
  });

  it('requires a label and at least one shown part', () => {
    expect(schema.safeParse({ ...base, label: '' }).success).toBe(false);
    expect(schema.safeParse({ ...base, shownParts: [], requiredParts: [] }).success).toBe(false);
  });

  it('rejects a required part that is not shown and unknown parts', () => {
    const hidden = schema.safeParse({ ...base, requiredParts: ['country'] });
    expect(hidden.success).toBe(false);
    expect(schema.safeParse({ ...base, shownParts: ['bogus'] }).success).toBe(false);
  });

  it('caps the default country', () => {
    expect(schema.safeParse({ ...base, defaultCountry: 'x'.repeat(101) }).success).toBe(false);
  });
});

describe('address as a condition trigger', () => {
  const trigger = make();
  const target = make();
  Object.assign(target, { id: 't' });
  const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [trigger, target] }] };
  const rule = (operator: ConditionalRule['terms'][number]['operator'], value?: string): ConditionalRule[] => [
    {
      id: 'c1',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'a1', operator, value }],
      actions: [{ type: 'showField', fieldIds: ['t'] }],
    },
  ];
  const shown = (rules: ConditionalRule[], answer: unknown) =>
    !evaluateConditions(rules, { p1: { a1: answer } }, schema).hiddenFieldIds.has('t');

  it('matches text against the whole address as one line', () => {
    const rules = rule('contains', 'chennai');
    expect(shown(rules, { line1: '1 Main St', city: 'Chennai' })).toBe(true);
    expect(shown(rules, { line1: '1 Main St', city: 'Madurai' })).toBe(false);
  });

  it('knows when the address is filled in', () => {
    expect(shown(rule('isFilled'), { city: 'Chennai' })).toBe(true);
    expect(shown(rule('isFilled'), '')).toBe(false);
    expect(shown(rule('isEmpty'), { city: ' ' })).toBe(true);
  });
});
