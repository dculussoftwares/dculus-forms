import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  SignatureField,
  SIGNATURE_MAX_FILE_BYTES,
  deserializeFormField,
  evaluateConditions,
  getFieldValidationSchema,
  isGradableFieldType,
  isSignatureAnswerKeys,
  isSignatureFileKey,
  normalizeSignatureConfig,
  serializeFormField,
  type ConditionalRule,
} from '../index';

const key = 'files/form-response/f1/1712345678901-11111111-1111-1111-1111-111111111111-signature.png';

describe('signature helpers', () => {
  it('allows typed names unless explicitly turned off', () => {
    expect(normalizeSignatureConfig({}).allowTyped).toBe(true);
    expect(normalizeSignatureConfig({ allowTyped: false }).allowTyped).toBe(false);
    expect(normalizeSignatureConfig({ allowTyped: 'no' as unknown as boolean }).allowTyped).toBe(true);
    expect(normalizeSignatureConfig(null).allowTyped).toBe(true);
  });

  it('caps the stored image at 1 MB', () => {
    expect(SIGNATURE_MAX_FILE_BYTES).toBe(1024 * 1024);
  });

  it('accepts exactly one png storage key', () => {
    expect(isSignatureFileKey(key)).toBe(true);
    expect(isSignatureFileKey('files/x/evil.exe')).toBe(false);
    expect(isSignatureAnswerKeys([key])).toBe(true);
    expect(isSignatureAnswerKeys([key, key])).toBe(false);
    expect(isSignatureAnswerKeys([])).toBe(false);
    expect(isSignatureAnswerKeys(key)).toBe(false);
  });
});

describe('SignatureField', () => {
  const make = (allowTyped?: boolean) =>
    new SignatureField('s1', 'Sign here', '', '', new FillableFormFieldValidation(true), allowTyped);

  it('is a signature_field, not gradable, with a typed name allowed by default', () => {
    const field = make();
    expect(field.type).toBe(FieldType.SIGNATURE_FIELD);
    expect(field.allowTyped).toBe(true);
    expect(isGradableFieldType(FieldType.SIGNATURE_FIELD)).toBe(false);
  });

  it('round-trips allowTyped through serialize/deserialize', () => {
    const back = deserializeFormField(serializeFormField(make(false))) as SignatureField;
    expect(back).toBeInstanceOf(SignatureField);
    expect(back.allowTyped).toBe(false);
  });

  it('has a settings schema', () => {
    const schema = getFieldValidationSchema(FieldType.SIGNATURE_FIELD);
    expect(schema.safeParse({ label: 'Sign', allowTyped: false }).success).toBe(true);
    expect(schema.safeParse({ label: '' }).success).toBe(false);
  });

  it('works as an isFilled / isEmpty trigger (stored keys)', () => {
    const field = make();
    const target = make();
    target.id = 't';
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [field, target] }] };
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 's1', operator: 'isFilled' }],
        actions: [{ type: 'showField', fieldIds: ['t'] }],
      },
    ];
    const hidden = (answer: unknown) => evaluateConditions(rules, { p1: { s1: answer } }, schema).hiddenFieldIds.has('t');
    expect(hidden([key])).toBe(false);
    expect(hidden([])).toBe(true);
  });
});
