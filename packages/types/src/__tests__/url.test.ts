import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  UrlField,
  deserializeFormField,
  getFieldValidationSchema,
  isStoredUrlValue,
  normalizeUrlValue,
  serializeFormField,
  evaluateConditions,
  coercePrefillValue,
  type ConditionalRule,
} from '../index';

describe('normalizeUrlValue', () => {
  it('adds https:// when the scheme is missing and keeps the rest as typed', () => {
    expect(normalizeUrlValue('example.com')).toBe('https://example.com');
    expect(normalizeUrlValue('  www.example.com/a?b=1  ')).toBe('https://www.example.com/a?b=1');
    expect(normalizeUrlValue('http://example.com')).toBe('http://example.com');
    expect(normalizeUrlValue('HTTPS://Example.com')).toBe('HTTPS://Example.com');
  });

  it('is idempotent and keeps blank as blank', () => {
    const once = normalizeUrlValue('example.com/x');
    expect(normalizeUrlValue(once)).toBe(once);
    expect(normalizeUrlValue('')).toBe('');
    expect(normalizeUrlValue('   ')).toBe('');
  });

  it('rejects non-web schemes, bad hosts, whitespace, credentials and non-strings', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,hi',
      'file:///etc/passwd',
      'ftp://example.com',
      'mailto:a@b.co',
      'chrome://settings',
      'localhostx',
      'not a url',
      'https://',
      'https://user:pw@example.com',
      'example..',
      '.example.com',
    ]) {
      expect(normalizeUrlValue(bad), bad).toBeNull();
    }
    expect(normalizeUrlValue(42)).toBeNull();
    expect(normalizeUrlValue(null)).toBeNull();
    expect(normalizeUrlValue(`https://example.com/${'a'.repeat(2100)}`)).toBeNull();
  });

  it('accepts localhost and IP hosts', () => {
    expect(normalizeUrlValue('localhost:3000')).toBe('https://localhost:3000');
    expect(normalizeUrlValue('192.168.0.1')).toBe('https://192.168.0.1');
  });

  it('accepts IPv6 literal hosts and still rejects malformed ones', () => {
    expect(normalizeUrlValue('http://[::1]:8080/')).toBe('http://[::1]:8080/');
    expect(normalizeUrlValue('[2001:db8::1]')).toBe('https://[2001:db8::1]');
    expect(isStoredUrlValue('http://[::1]:8080/')).toBe(true);
    expect(normalizeUrlValue('http://[::1')).toBeNull();
    expect(normalizeUrlValue('http://[not-ipv6]/')).toBeNull();
    expect(normalizeUrlValue('http://user:pw@[::1]/')).toBeNull();
  });

  it('isStoredUrlValue only accepts already-normalized values', () => {
    expect(isStoredUrlValue('https://example.com')).toBe(true);
    expect(isStoredUrlValue('example.com')).toBe(false);
    expect(isStoredUrlValue('')).toBe(false);
    expect(isStoredUrlValue(5)).toBe(false);
  });
});

describe('UrlField', () => {
  const make = (def = '') => new UrlField('u1', 'Website', def, '', '', '', new FillableFormFieldValidation(true));

  it('is a url_field and drops an invalid stored default instead of throwing', () => {
    expect(make().type).toBe(FieldType.URL_FIELD);
    expect(make('example.com').defaultValue).toBe('https://example.com');
    expect(() => make('javascript:alert(1)')).not.toThrow();
    expect(make('javascript:alert(1)').defaultValue).toBe('');
  });

  it('round-trips through serialize and deserialize', () => {
    const field = make('https://example.com');
    const back = deserializeFormField(serializeFormField(field)) as UrlField;
    expect(back).toBeInstanceOf(UrlField);
    expect(back.defaultValue).toBe('https://example.com');
    expect(back.validation.required).toBe(true);
  });

  it('keeps grading and suffix through deserialization (withGrading)', () => {
    const data = {
      ...serializeFormField(make()),
      grading: { mode: 'text', pointValue: 2, acceptedAnswers: ['https://dculus.com'] },
    };
    const back = deserializeFormField(data) as UrlField;
    expect(back.grading?.acceptedAnswers).toEqual(['https://dculus.com']);
  });
});

describe('url settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.URL_FIELD);
  it('accepts a label and a valid default, rejects a bad default', () => {
    expect(schema.safeParse({ label: 'Site', defaultValue: 'example.com' }).success).toBe(true);
    const bad = schema.safeParse({ label: 'Site', defaultValue: 'javascript:alert(1)' });
    expect(bad.success).toBe(false);
  });
  it('requires a label', () => {
    expect(schema.safeParse({ label: '' }).success).toBe(false);
  });
});

describe('url conditions and prefill', () => {
  it('uses the text operators as a trigger', () => {
    const field = new UrlField('u1', 'Site', '', '', '', '', new FillableFormFieldValidation(false));
    const target = new UrlField('t', 'Target', '', '', '', '', new FillableFormFieldValidation(false));
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [field, target] }] };
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'u1', operator: 'contains', value: 'dculus' }],
        actions: [{ type: 'showField', fieldIds: ['t'] }],
      },
    ];
    const hidden = (answer: string) =>
      evaluateConditions(rules, { p1: { u1: answer } }, schema).hiddenFieldIds.has('t');
    expect(hidden('https://dculus.com')).toBe(false);
    expect(hidden('https://other.com')).toBe(true);
  });

  it('prefill normalizes a link value and drops garbage', () => {
    const field = new UrlField('u1', 'Site', '', '', '', '', new FillableFormFieldValidation(false));
    expect(coercePrefillValue(field, ['example.com'])).toBe('https://example.com');
    expect(coercePrefillValue(field, ['javascript:alert(1)'])).toBeUndefined();
  });
});
