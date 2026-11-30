import { describe, it, expect } from 'vitest';
import {
  CheckboxField,
  CheckboxFieldValidation,
  FieldType,
  FillableFormFieldValidation,
  HiddenField,
  HIDDEN_FIELD_MAX_LENGTH,
  NumberField,
  RadioField,
  RatingField,
  TextInputField,
  TextFieldValidation,
  DateField,
  EmailField,
  buildPrefillSearch,
  canPrefillFromLink,
  findPrefillParamCollisions,
  deserializeFormField,
  deserializeFormSchema,
  evaluateConditions,
  getFieldValidationSchema,
  getPrefillParamName,
  normalizeHiddenParamName,
  readPrefillAnswers,
  serializeFormSchema,
  type ConditionalRule,
  type FormPage,
} from '../index';

const optional = () => new FillableFormFieldValidation(false);
const hidden = (id: string, paramName?: string, defaultValue = '') =>
  new HiddenField(id, 'Source', defaultValue, '', '', '', optional(), paramName);

describe('normalizeHiddenParamName', () => {
  it('keeps URL-safe names and trims spaces', () => {
    expect(normalizeHiddenParamName('utm_source')).toBe('utm_source');
    expect(normalizeHiddenParamName('  ref.id-2 ')).toBe('ref.id-2');
  });

  it('drops blank, unsafe, too long and reserved names', () => {
    expect(normalizeHiddenParamName('')).toBeUndefined();
    expect(normalizeHiddenParamName('has space')).toBeUndefined();
    expect(normalizeHiddenParamName('a&b')).toBeUndefined();
    expect(normalizeHiddenParamName('x'.repeat(65))).toBeUndefined();
    expect(normalizeHiddenParamName('mode')).toBeUndefined();
    expect(normalizeHiddenParamName('Origin')).toBeUndefined();
    expect(normalizeHiddenParamName(42)).toBeUndefined();
  });
});

describe('HiddenField', () => {
  it('is never required, whatever the stored validation says', () => {
    const field = new HiddenField('h', 'Source', '', '', '', '', new FillableFormFieldValidation(true), 'src');
    expect(field.type).toBe(FieldType.HIDDEN_FIELD);
    expect(field.validation.required).toBe(false);
  });

  it('repairs a bad param name and an overlong default instead of throwing', () => {
    const field = hidden('h', 'bad name', 'x'.repeat(HIDDEN_FIELD_MAX_LENGTH + 5));
    expect(field.paramName).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(field, 'paramName')).toBe(false);
    expect(field.defaultValue).toHaveLength(HIDDEN_FIELD_MAX_LENGTH);
  });

  it('survives a serialize/deserialize round trip', () => {
    const schema = deserializeFormSchema(
      serializeFormSchema({
        pages: [{ id: 'p1', title: 'P', order: 0, fields: [hidden('h', 'utm_source', 'direct')] }],
        layout: {} as never,
        isShuffleEnabled: false,
      })
    );
    const field = schema.pages[0].fields[0] as HiddenField;
    expect(field).toBeInstanceOf(HiddenField);
    expect(field.paramName).toBe('utm_source');
    expect(field.defaultValue).toBe('direct');
    expect(field.label).toBe('Source');
  });

  it('deserializes a raw stored field', () => {
    const field = deserializeFormField({ id: 'h', type: 'hidden_field', label: 'Ref', paramName: 'ref' }) as HiddenField;
    expect(field).toBeInstanceOf(HiddenField);
    expect(field.paramName).toBe('ref');
  });
});

describe('hidden field settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.HIDDEN_FIELD);

  it('accepts a label with or without a param name', () => {
    expect(schema.safeParse({ label: 'Source', paramName: 'utm_source' }).success).toBe(true);
    expect(schema.safeParse({ label: 'Source', paramName: '' }).success).toBe(true);
  });

  it('rejects unsafe and reserved param names, and a missing label', () => {
    expect(schema.safeParse({ label: 'Source', paramName: 'a b' }).success).toBe(false);
    expect(schema.safeParse({ label: 'Source', paramName: 'preview' }).success).toBe(false);
    expect(schema.safeParse({ label: '', paramName: 'ok' }).success).toBe(false);
  });
});

describe('hidden field in conditional logic', () => {
  const source = hidden('source', 'utm_source');
  const company = new TextInputField('company', 'Company', '', '', '', '', new TextFieldValidation(false));
  const rules: ConditionalRule[] = [
    {
      id: 'c1',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'source', operator: 'equals', value: 'partner' }],
      actions: [{ type: 'hideField', fieldIds: ['company'] }],
    },
  ];

  it('triggers rules with the text operators', () => {
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [source, company] }] };
    expect(evaluateConditions(rules, { p1: { source: 'partner' } }, schema).hiddenFieldIds.has('company')).toBe(true);
    expect(evaluateConditions(rules, { p1: { source: 'ads' } }, schema).hiddenFieldIds.has('company')).toBe(false);
  });

  it('keeps its page (and so its value) when every visible field on the page is hidden', () => {
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [source, company] }] };
    const result = evaluateConditions(rules, { p1: { source: 'partner' } }, schema);
    expect(result.hiddenPageIds.has('p1')).toBe(false);
    expect(result.hiddenFieldIds.has('source')).toBe(false);
  });
});

describe('URL prefill', () => {
  const page: FormPage = {
    id: 'p1',
    title: 'P',
    order: 0,
    fields: [
      hidden('h1', 'utm_source', 'direct'),
      hidden('h2'),
      new TextInputField('name', 'Name', '', '', '', '', new TextFieldValidation(false)),
      new NumberField('age', 'Age', '', '', '', '', optional()),
      new RatingField('score', 'Score', '', '', '', '', optional()),
      new RadioField('plan', 'Plan', '', '', '', optional(), ['Basic', 'Pro']),
      new CheckboxField('tags', 'Tags', [], '', '', '', new CheckboxFieldValidation(false), ['A', 'B, C', 'D']),
      new DateField('when', 'When', '', '', '', '', optional()),
    ],
  };
  const schema = { pages: [page] };

  it('reads hidden fields by param name (any case) or by id, falling back to the default', () => {
    expect(getPrefillParamName(page.fields[0])).toBe('utm_source');
    expect(getPrefillParamName(page.fields[1])).toBe('h2');
    expect(readPrefillAnswers(schema, '?UTM_SOURCE=mail&h2=42')).toEqual({
      answers: {},
      hiddenFromUrl: { h1: 'mail', h2: '42' },
    });
    expect(readPrefillAnswers(schema, '')).toEqual({ answers: { h1: 'direct' }, hiddenFromUrl: {} });
  });

  it('cuts an overlong hidden value', () => {
    const { hiddenFromUrl } = readPrefillAnswers(schema, `?h2=${'x'.repeat(HIDDEN_FIELD_MAX_LENGTH + 10)}`);
    expect(hiddenFromUrl.h2).toHaveLength(HIDDEN_FIELD_MAX_LENGTH);
  });

  it('shapes visible answers by field type and drops values that do not fit', () => {
    const { answers } = readPrefillAnswers(
      schema,
      '?name=Ada&age=37&score=4&plan=pro&tags=a&tags=B, C&when=2026-02-30'
    );
    expect(answers).toEqual({ h1: 'direct', name: 'Ada', age: 37, score: 4, plan: 'Pro', tags: ['A', 'B, C'] });
    expect(readPrefillAnswers(schema, '?tags=A,D,Z&age=abc&score=4.5&plan=Gold').answers).toEqual({
      h1: 'direct',
      tags: ['A', 'D'],
    });
  });

  it('builds a link that reads back to the same answers', () => {
    const search = buildPrefillSearch(schema, { h1: 'newsletter', name: 'Ada Lovelace', tags: ['A', 'D'], plan: '' });
    expect(search).toBe('utm_source=newsletter&name=Ada+Lovelace&tags=A&tags=D');
    const { answers, hiddenFromUrl } = readPrefillAnswers(schema, `?${search}`);
    expect(hiddenFromUrl).toEqual({ h1: 'newsletter' });
    expect(answers).toEqual({ name: 'Ada Lovelace', tags: ['A', 'D'] });
  });

  it('drops a visible value too long for the field instead of cutting it', () => {
    const short = new TextInputField('code', 'Code', '', '', '', '', new TextFieldValidation(false, undefined, 5));
    const one = { pages: [{ id: 'p', title: 'P', order: 0, fields: [short] }] };
    expect(readPrefillAnswers(one, '?code=abcdef').answers).toEqual({});
    expect(readPrefillAnswers(one, '?code=abc').answers).toEqual({ code: 'abc' });
  });

  it('drops a link value that is not an email address', () => {
    const email = new EmailField('mail', 'Mail', '', '', '', '', optional());
    const one = { pages: [{ id: 'p', title: 'P', order: 0, fields: [email] }] };
    expect(readPrefillAnswers(one, '?mail=not-an-email').answers).toEqual({});
    expect(readPrefillAnswers(one, '?mail=ada%40example.com').answers).toEqual({ mail: 'ada@example.com' });
  });

  it('never fills a field from a key the embed frame reads itself', () => {
    const mode = new TextInputField('mode', 'Mode', '', '', '', '', new TextFieldValidation(false));
    const one = { pages: [{ id: 'p', title: 'P', order: 0, fields: [mode] }] };
    expect(canPrefillFromLink(mode)).toBe(false);
    expect(readPrefillAnswers(one, '?mode=popup').answers).toEqual({});
    expect(buildPrefillSearch(one, { mode: 'x' })).toBe('');
  });

  it('reports fields that share a link key, ignoring case', () => {
    const name = new TextInputField('name', 'Name', '', '', '', '', new TextFieldValidation(false));
    const clash = { pages: [{ id: 'p', title: 'P', order: 0, fields: [name, hidden('h', 'Name'), hidden('ok', 'ref')] }] };
    expect([...findPrefillParamCollisions(clash)]).toEqual([['name', ['name', 'h']]]);
    expect(findPrefillParamCollisions(schema).size).toBe(0);
  });
});
