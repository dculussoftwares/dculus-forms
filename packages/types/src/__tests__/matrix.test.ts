import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  MatrixField,
  MATRIX_MAX_COLUMNS,
  MATRIX_MAX_ROWS,
  deserializeFormField,
  encodeMatrixPair,
  evaluateConditions,
  formatMatrixAnswer,
  getFieldValidationSchema,
  isGradableFieldType,
  isMatrixAnswerEmpty,
  normalizeMatrixConfig,
  normalizeMatrixItems,
  parseMatrixPair,
  sanitizeMatrixAnswer,
  serializeFormField,
  validateMatrixAnswer,
  type ConditionalRule,
} from '../index';

const rows = [
  { id: 'r1', label: 'Service' },
  { id: 'r2', label: 'Price' },
];
const columns = [
  { id: 'c1', label: 'Poor' },
  { id: 'c2', label: 'Fair' },
  { id: 'c3', label: 'Great' },
];
const config = { rows, columns, requireAllRows: true };

describe('normalizeMatrixItems / normalizeMatrixConfig', () => {
  it('accepts plain labels and gives them deterministic position ids', () => {
    const a = normalizeMatrixItems(['Service', 'Price'], 'r', MATRIX_MAX_ROWS);
    const b = normalizeMatrixItems(['Service', 'Price'], 'r', MATRIX_MAX_ROWS);
    expect(a).toEqual(b);
    expect(a.map((i) => i.label)).toEqual(['Service', 'Price']);
    expect(new Set(a.map((i) => i.id)).size).toBe(2);
  });

  it('keeps existing ids, drops blank labels and duplicate ids, and caps the count', () => {
    const items = normalizeMatrixItems(
      [{ id: 'x', label: 'A' }, { id: 'x', label: 'B' }, { id: 'y', label: '  ' }, 'C'],
      'r',
      MATRIX_MAX_ROWS
    );
    expect(items.map((i) => i.label)).toEqual(['A', 'B', 'C']);
    expect(new Set(items.map((i) => i.id)).size).toBe(3);
    const many = normalizeMatrixItems(Array.from({ length: 50 }, (_, i) => `R${i}`), 'r', MATRIX_MAX_ROWS);
    expect(many).toHaveLength(MATRIX_MAX_ROWS);
    expect(normalizeMatrixItems(Array.from({ length: 50 }, (_, i) => `C${i}`), 'c', MATRIX_MAX_COLUMNS)).toHaveLength(
      MATRIX_MAX_COLUMNS
    );
  });

  it('never throws on garbage', () => {
    for (const bad of [null, undefined, 5, 'x', {}, [null, 3, {}]]) {
      expect(() => normalizeMatrixConfig({ rows: bad, columns: bad })).not.toThrow();
    }
    expect(normalizeMatrixConfig(null).requireAllRows).toBe(true);
    expect(normalizeMatrixConfig({ requireAllRows: false }).requireAllRows).toBe(false);
  });
});

describe('MatrixField', () => {
  const make = () =>
    new MatrixField('m1', 'Rate us', '', '', new FillableFormFieldValidation(true), rows, columns, false);

  it('is a matrix_field and round-trips rows, columns and requireAllRows', () => {
    const field = make();
    expect(field.type).toBe(FieldType.MATRIX_FIELD);
    const back = deserializeFormField(serializeFormField(field)) as MatrixField;
    expect(back).toBeInstanceOf(MatrixField);
    expect(back.rows).toEqual(rows);
    expect(back.columns).toEqual(columns);
    expect(back.requireAllRows).toBe(false);
  });

  it('repairs bad stored config instead of throwing', () => {
    expect(() => new MatrixField('m', 'L', '', '', new FillableFormFieldValidation(false), 'oops', 7)).not.toThrow();
  });

  it('is not gradable', () => {
    expect(isGradableFieldType(FieldType.MATRIX_FIELD)).toBe(false);
  });
});

describe('matrix answers', () => {
  it('treats {} and non-objects as empty', () => {
    expect(isMatrixAnswerEmpty({})).toBe(true);
    expect(isMatrixAnswerEmpty('')).toBe(true);
    expect(isMatrixAnswerEmpty(undefined)).toBe(true);
    expect(isMatrixAnswerEmpty({ r1: 'c1' })).toBe(false);
  });

  it('sanitizes to rows and columns that still exist', () => {
    expect(sanitizeMatrixAnswer(config, { r1: 'c2', r2: 'gone', r9: 'c1' })).toEqual({ r1: 'c2' });
    expect(sanitizeMatrixAnswer(config, 'x')).toEqual({});
  });

  it('validates required / requireAllRows / unknown ids', () => {
    expect(validateMatrixAnswer(config, {}, { required: false })).toBeNull();
    expect(validateMatrixAnswer(config, {}, { required: true })).toMatch(/required/);
    expect(validateMatrixAnswer(config, {}, { required: true, partial: true })).toBeNull();
    expect(validateMatrixAnswer(config, { r1: 'c1' }, { required: true })).toMatch(/Price/);
    expect(validateMatrixAnswer({ ...config, requireAllRows: false }, { r1: 'c1' }, { required: true })).toBeNull();
    expect(validateMatrixAnswer(config, { r1: 'c1', r2: 'c3' }, { required: true })).toBeNull();
    expect(validateMatrixAnswer(config, { rX: 'c1' }, { required: false })).toMatch(/row/);
    expect(validateMatrixAnswer(config, { r1: 'cX' }, { required: false })).toMatch(/choice/);
    expect(validateMatrixAnswer(config, { r1: 5 }, { required: false })).not.toBeNull();
    expect(validateMatrixAnswer(config, ['c1'], { required: false })).not.toBeNull();
  });

  it('formats as "Row: Column" in row order', () => {
    expect(formatMatrixAnswer(config, { r2: 'c3', r1: 'c1' })).toBe('Service: Poor; Price: Great');
    expect(formatMatrixAnswer(config, {})).toBe('');
  });

  it('encodes and parses a row/column pair', () => {
    expect(parseMatrixPair(encodeMatrixPair('r1', 'c2'))).toEqual({ rowId: 'r1', columnId: 'c2' });
    for (const bad of ['', 'r1', ':c1', 'r1:', 5, null]) expect(parseMatrixPair(bad)).toBeNull();
  });
});

describe('matrix settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.MATRIX_FIELD);
  it('accepts a normal config', () => {
    expect(schema.safeParse({ label: 'Q', rows, columns, requireAllRows: true }).success).toBe(true);
  });
  it('rejects too few columns, duplicate labels and blank labels', () => {
    expect(schema.safeParse({ label: 'Q', rows, columns: [columns[0]] }).success).toBe(false);
    expect(
      schema.safeParse({ label: 'Q', rows: [{ id: 'a', label: 'X' }, { id: 'b', label: 'x' }], columns }).success
    ).toBe(false);
    expect(schema.safeParse({ label: 'Q', rows: [{ id: 'a', label: '' }], columns }).success).toBe(false);
    expect(schema.safeParse({ label: 'Q', rows: [], columns }).success).toBe(false);
  });
});

describe('matrix as a condition trigger ("row X is Y")', () => {
  const field = new MatrixField('m1', 'Rate', '', '', new FillableFormFieldValidation(false), rows, columns);
  const target = new MatrixField('t', 'Why', '', '', new FillableFormFieldValidation(false), rows, columns);
  const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [field, target] }] };
  const rule = (operator: 'equals' | 'notEquals' | 'isEmpty' | 'isFilled', value?: string): ConditionalRule[] => [
    {
      id: 'c1',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'm1', operator, ...(value !== undefined && { value }) }],
      actions: [{ type: 'showField', fieldIds: ['t'] }],
    },
  ];
  const hidden = (rules: ConditionalRule[], answer: unknown) =>
    evaluateConditions(rules, { p1: { m1: answer } }, schema).hiddenFieldIds.has('t');

  it('equals matches the picked column of the picked row only', () => {
    const equalsPoor = rule('equals', 'r1:c1');
    expect(hidden(equalsPoor, { r1: 'c1' })).toBe(false);
    expect(hidden(equalsPoor, { r1: 'c2' })).toBe(true);
    expect(hidden(equalsPoor, { r2: 'c1' })).toBe(true);
    expect(hidden(equalsPoor, {})).toBe(true);
  });

  it('notEquals is true for an unanswered row', () => {
    const notPoor = rule('notEquals', 'r1:c1');
    expect(hidden(notPoor, {})).toBe(false);
    expect(hidden(notPoor, { r1: 'c1' })).toBe(true);
  });

  it('isEmpty / isFilled read {} as unanswered', () => {
    expect(hidden(rule('isFilled'), {})).toBe(true);
    expect(hidden(rule('isFilled'), { r1: 'c1' })).toBe(false);
    expect(hidden(rule('isEmpty'), {})).toBe(false);
  });

  it('a malformed pair never matches', () => {
    expect(hidden(rule('equals', 'garbage'), { r1: 'c1' })).toBe(true);
  });
});
