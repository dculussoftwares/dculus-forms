import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  TimeField,
  coercePrefillValue,
  deserializeFormField,
  formatStoredTime,
  getFieldValidationSchema,
  getTimeBucketLabel,
  isStoredTimeValue,
  isTimeInRange,
  normalizeTimeConfig,
  normalizeTimeValue,
  serializeFormField,
  evaluateConditions,
  type ConditionalRule,
} from '../index';

describe('normalizeTimeValue / isStoredTimeValue', () => {
  it('pads and validates', () => {
    expect(normalizeTimeValue('9:05')).toBe('09:05');
    expect(normalizeTimeValue('09:05')).toBe('09:05');
    expect(normalizeTimeValue('23:59')).toBe('23:59');
    expect(normalizeTimeValue('')).toBe('');
    for (const bad of ['24:00', '12:60', '9:5', '12', 'ab:cd', '12:30:00', 5, null]) {
      expect(normalizeTimeValue(bad), String(bad)).toBeNull();
    }
    expect(isStoredTimeValue('09:05')).toBe(true);
    expect(isStoredTimeValue('9:05')).toBe(false);
  });
});

describe('normalizeTimeConfig', () => {
  it('defaults to 12h with no bounds, and repairs bad bounds', () => {
    expect(normalizeTimeConfig(null)).toEqual({ timeFormat: '12h' });
    expect(normalizeTimeConfig({ minTime: '9:00', maxTime: 'late', timeFormat: '24h' })).toEqual({
      timeFormat: '24h',
      minTime: '09:00',
    });
    expect(normalizeTimeConfig({ timeFormat: 'weird' }).timeFormat).toBe('12h');
  });
});

describe('isTimeInRange', () => {
  it('handles min only, max only, both and a window wrapping midnight', () => {
    expect(isTimeInRange('10:00', {})).toBe(true);
    expect(isTimeInRange('08:59', { minTime: '09:00' })).toBe(false);
    expect(isTimeInRange('09:00', { minTime: '09:00' })).toBe(true);
    expect(isTimeInRange('17:01', { maxTime: '17:00' })).toBe(false);
    expect(isTimeInRange('12:00', { minTime: '09:00', maxTime: '17:00' })).toBe(true);
    expect(isTimeInRange('18:00', { minTime: '09:00', maxTime: '17:00' })).toBe(false);
    const night = { minTime: '22:00', maxTime: '02:00' };
    expect(isTimeInRange('23:30', night)).toBe(true);
    expect(isTimeInRange('01:00', night)).toBe(true);
    expect(isTimeInRange('12:00', night)).toBe(false);
  });
});

describe('time display helpers', () => {
  it('buckets by hour', () => {
    expect(getTimeBucketLabel('09:45')).toBe('09:00–09:59');
    expect(getTimeBucketLabel('nope')).toBeNull();
  });
  it('formats 24h as stored and 12h with am/pm', () => {
    expect(formatStoredTime('14:05', '24h')).toBe('14:05');
    expect(formatStoredTime('14:05', '12h', 'en-US')).toMatch(/2:05\s?PM/i);
    expect(formatStoredTime('', '12h')).toBe('');
  });
});

describe('TimeField', () => {
  const make = (...args: unknown[]) =>
    new TimeField('t1', 'Pick up', '', '', '', '', new FillableFormFieldValidation(true), ...(args as [string?, string?, string?]));

  it('is a time_field with a 12h default and no bounds', () => {
    const f = make();
    expect(f.type).toBe(FieldType.TIME_FIELD);
    expect(f.timeFormat).toBe('12h');
    expect('minTime' in f).toBe(false);
    expect('maxTime' in f).toBe(false);
  });

  it('repairs corrupt config without throwing', () => {
    const f = make('99:99', '17:00', 'nonsense');
    expect(f.minTime).toBeUndefined();
    expect(f.maxTime).toBe('17:00');
    expect(f.timeFormat).toBe('12h');
  });

  it('round-trips min, max and format', () => {
    const f = make('22:00', '02:00', '24h');
    const back = deserializeFormField(serializeFormField(f)) as TimeField;
    expect(back).toBeInstanceOf(TimeField);
    expect([back.minTime, back.maxTime, back.timeFormat]).toEqual(['22:00', '02:00', '24h']);
  });
});

describe('time settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.TIME_FIELD);
  it('accepts valid bounds including min after max', () => {
    expect(schema.safeParse({ label: 'T', minTime: '22:00', maxTime: '02:00' }).success).toBe(true);
    expect(schema.safeParse({ label: 'T', minTime: '', maxTime: '' }).success).toBe(true);
  });
  it('rejects malformed times', () => {
    expect(schema.safeParse({ label: 'T', minTime: '25:00' }).success).toBe(false);
    expect(schema.safeParse({ label: 'T', defaultValue: '9:5' }).success).toBe(false);
  });
});

describe('time conditions and prefill', () => {
  const field = new TimeField('t1', 'Time', '', '', '', '', new FillableFormFieldValidation(false));
  const target = new TimeField('x', 'Target', '', '', '', '', new FillableFormFieldValidation(false));
  const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [field, target] }] };
  // "x" is shown only while the rule matches, so hidden === rule did not match
  const matches = (operator: string, value: string | undefined, answer: string) => {
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 't1', operator: operator as never, ...(value !== undefined && { value }) }],
        actions: [{ type: 'showField', fieldIds: ['x'] }],
      },
    ];
    return !evaluateConditions(rules, { p1: { t1: answer } }, schema).hiddenFieldIds.has('x');
  };

  it('compares before and after as the clock does', () => {
    expect(matches('before', '12:00', '09:30')).toBe(true);
    expect(matches('before', '12:00', '15:00')).toBe(false);
    expect(matches('after', '12:00', '15:00')).toBe(true);
    expect(matches('equals', '09:30', '09:30')).toBe(true);
    expect(matches('isFilled', undefined, '09:30')).toBe(true);
    expect(matches('isEmpty', undefined, '')).toBe(true);
    expect(matches('before', '12:00', '')).toBe(false);
  });

  it('prefill pads and drops invalid values', () => {
    expect(coercePrefillValue(field, ['9:30'])).toBe('09:30');
    expect(coercePrefillValue(field, ['25:00'])).toBeUndefined();
  });
});

describe('time settings: default must sit inside the window', () => {
  const base = { label: 'Pickup', hint: '', placeholder: '', prefix: '', required: false };
  it('rejects a default outside min/max and accepts one inside (including a midnight wrap)', async () => {
    const { timeFieldValidationSchema } = await import('../validation.js');
    const parse = (extra: Record<string, unknown>) => timeFieldValidationSchema.safeParse({ ...base, ...extra });
    const outside = parse({ minTime: '09:00', maxTime: '17:00', defaultValue: '08:00' });
    expect(outside.success).toBe(false);
    expect(JSON.stringify(outside.error?.issues)).toContain('defaultTimeOutOfRange');
    expect(parse({ minTime: '09:00', maxTime: '17:00', defaultValue: '12:00' }).success).toBe(true);
    expect(parse({ minTime: '22:00', maxTime: '02:00', defaultValue: '23:30' }).success).toBe(true);
    expect(parse({ minTime: '22:00', maxTime: '02:00', defaultValue: '12:00' }).success).toBe(false);
    expect(parse({ defaultValue: '08:00' }).success).toBe(true);
  });
});
