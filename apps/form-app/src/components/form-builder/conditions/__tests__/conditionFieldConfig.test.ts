import { ConditionalRule, FieldType, FormPage } from '@dculus/types';
import {
  checkBackwardReference,
  checkRuleReferences,
  fieldDisplayLabel,
  getTargetFieldOptions,
  gridGroupLabel,
  getValueInputKind,
  simulatedAnswer,
  TRIGGER_OPERATORS,
} from '../conditionFieldConfig';

const makeRule = (overrides: Partial<ConditionalRule>): ConditionalRule => ({
  id: 'rule-1',
  enabled: true,
  combinator: 'all',
  terms: [],
  actions: [],
  ...overrides,
});

const makePage = (id: string, fields: Array<{ id: string; type: FieldType; options?: string[] }>): FormPage =>
  ({ id, title: id, order: 0, fields } as unknown as FormPage);

describe('checkRuleReferences — field type conversion', () => {
  // fieldsSlice.convertFieldType (apps/form-app/src/store/slices/fieldsSlice.ts) never mutates
  // a field in place: it deletes the old field and inserts a brand-new one with a fresh id at
  // the same index (comment there explains why — old-typed response data must not be
  // reinterpreted under the same id). Any rule that referenced the old id is therefore orphaned
  // exactly like a deletion, even though the field conceptually "still exists" at that slot.
  it('flags a term referencing the pre-conversion field id as a missing reference', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-a', operator: 'equals', value: 'hello' }],
    });

    // Field was TEXT_INPUT_FIELD('field-a'); user converted it to NUMBER_FIELD, which
    // fieldsSlice implements as delete 'field-a' + insert a new field with id 'field-a-v2'.
    const pagesAfterConversion = [makePage('page-1', [{ id: 'field-a-v2', type: FieldType.NUMBER_FIELD }])];

    const result = checkRuleReferences(rule, pagesAfterConversion);

    expect(result.missingTermFieldIds).toEqual(['field-a']);
    expect(result.hasBrokenReferences).toBe(true);
  });

  it('flags an action targeting the pre-conversion field id as a missing reference', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-trigger', operator: 'isFilled' }],
      actions: [{ type: 'showField', fieldIds: ['field-a'] }],
    });

    const pagesAfterConversion = [
      makePage('page-1', [
        { id: 'field-trigger', type: FieldType.TEXT_INPUT_FIELD },
        { id: 'field-a-v2', type: FieldType.CHECKBOX_FIELD },
      ]),
    ];

    const result = checkRuleReferences(rule, pagesAfterConversion);

    expect(result.missingActionFieldIds).toEqual(['field-a']);
    expect(result.hasBrokenReferences).toBe(true);
  });

  it('does not flag anything once the rule is repointed at the new field id', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-a-v2', operator: 'isFilled' }],
    });

    const pagesAfterConversion = [makePage('page-1', [{ id: 'field-a-v2', type: FieldType.NUMBER_FIELD }])];

    const result = checkRuleReferences(rule, pagesAfterConversion);

    expect(result.hasBrokenReferences).toBe(false);
  });
});

describe('checkBackwardReference', () => {
  const page1 = makePage('page-1', [{ id: 'field-p1', type: FieldType.TEXT_INPUT_FIELD }]);
  const page2 = makePage('page-2', [{ id: 'field-p2', type: FieldType.TEXT_INPUT_FIELD }]);
  const page3 = makePage('page-3', [{ id: 'field-p3', type: FieldType.TEXT_INPUT_FIELD }]);
  const pages = [page1, page2, page3];

  it('flags a rule whose showField action targets an earlier page than its trigger', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-p3', operator: 'isFilled' }],
      actions: [{ type: 'showField', fieldIds: ['field-p1'] }],
    });

    const result = checkBackwardReference(rule, pages);

    expect(result.hasBackwardReference).toBe(true);
    expect(result.triggerPageIndex).toBe(2);
    expect(result.earliestTargetPageIndex).toBe(0);
  });

  it('flags a rule whose hidePage action targets an earlier page than its trigger', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-p2', operator: 'isFilled' }],
      actions: [{ type: 'hidePage', pageId: 'page-1' }],
    });

    expect(checkBackwardReference(rule, pages).hasBackwardReference).toBe(true);
  });

  it('does not flag a forward reference (trigger before target)', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-p1', operator: 'isFilled' }],
      actions: [{ type: 'showField', fieldIds: ['field-p3'] }],
    });

    expect(checkBackwardReference(rule, pages).hasBackwardReference).toBe(false);
  });

  it('does not flag a same-page reference', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-p2', operator: 'isFilled' }],
      actions: [{ type: 'showField', fieldIds: ['field-p2'] }],
    });

    expect(checkBackwardReference(rule, pages).hasBackwardReference).toBe(false);
  });

  it('ignores skipToPage actions (already forward-only enforced by the evaluator)', () => {
    const rule = makeRule({
      terms: [{ fieldId: 'field-p3', operator: 'isFilled' }],
      actions: [{ type: 'skipToPage', pageId: 'page-1' }],
    });

    expect(checkBackwardReference(rule, pages).hasBackwardReference).toBe(false);
  });

  it('uses the latest trigger page when a rule has multiple terms across pages', () => {
    const rule = makeRule({
      combinator: 'all',
      terms: [
        { fieldId: 'field-p1', operator: 'isFilled' },
        { fieldId: 'field-p3', operator: 'isFilled' },
      ],
      actions: [{ type: 'showField', fieldIds: ['field-p2'] }],
    });

    // Trigger effectively can't be evaluated until page 3's answer exists, so
    // targeting page 2 still counts as backward even though field-p1 (an
    // earlier trigger) alone wouldn't have made it so.
    expect(checkBackwardReference(rule, pages).hasBackwardReference).toBe(true);
  });
});

describe('getTargetFieldOptions', () => {
  it('omits a grid layout field but keeps the fields inside it', () => {
    const page = {
      id: 'page-1',
      title: 'page-1',
      order: 0,
      fields: [
        { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
        { id: 'field-a', type: FieldType.TEXT_INPUT_FIELD, label: 'Name', gridId: 'g1', gridColumn: 0 },
        { id: 'field-b', type: FieldType.EMAIL_FIELD, label: 'Email', gridId: 'g1', gridColumn: 1 },
      ],
    } as unknown as FormPage;

    const options = getTargetFieldOptions([page], 'Untitled');

    expect(options.map((option) => [option.field.id, option.label])).toEqual([
      ['field-a', 'Name'],
      ['field-b', 'Email'],
    ]);
  });

  it('names a field quoting another answer by the quoted label, never the raw token', () => {
    const page = {
      id: 'page-1',
      title: 'page-1',
      order: 0,
      fields: [
        { id: 'f8a7Kq2Lm', type: FieldType.TEXT_INPUT_FIELD, label: 'Full name' },
        { id: 'session', type: FieldType.RADIO_FIELD, label: 'Thanks {{f8a7Kq2Lm}}! Which session suits you?' },
      ],
    } as unknown as FormPage;

    const options = getTargetFieldOptions([page], 'Untitled');

    expect(options.map((option) => option.label)).toEqual([
      'Full name',
      'Thanks [Full name]! Which session suits you?',
    ]);
    expect(fieldDisplayLabel(page.fields[1], 'Untitled', { pages: [page] })).toBe(
      'Thanks [Full name]! Which session suits you?'
    );
  });
});

describe('getTargetFieldOptions with column groups', () => {
  const gridPage = {
    id: 'page-1',
    title: 'page-1',
    order: 0,
    fields: [
      { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
      { id: 'field-a', type: FieldType.TEXT_INPUT_FIELD, label: 'Name', gridId: 'g1', gridColumn: 0 },
      { id: 'field-b', type: FieldType.EMAIL_FIELD, label: 'Email', gridId: 'g1', gridColumn: 1 },
      { id: 'g2', type: FieldType.GRID_FIELD, columnWidths: [100] },
      { id: 'field-c', type: FieldType.TEXT_INPUT_FIELD, label: 'Solo' },
    ],
  } as unknown as FormPage;

  it('offers each non-empty grid as a group above its indented children', () => {
    const options = getTargetFieldOptions([gridPage], 'Untitled', { includeGroups: true });

    expect(options.map((option) => [option.field.id, option.label, option.isGroup ?? false, option.parentGridId])).toEqual([
      ['g1', 'Name, Email', true, undefined],
      ['field-a', 'Name', false, 'g1'],
      ['field-b', 'Email', false, 'g1'],
      ['field-c', 'Solo', false, undefined],
    ]);
  });

  it('abbreviates long group labels', () => {
    expect(gridGroupLabel(['A', 'B', 'C', 'D'], 'Untitled')).toBe('A, B, C…');
    expect(gridGroupLabel([], 'Untitled')).toBe('Untitled');
  });
});

describe('rating field as a condition trigger', () => {
  it('offers the same numeric operators as a number field', () => {
    expect(TRIGGER_OPERATORS[FieldType.RATING_FIELD]).toEqual(TRIGGER_OPERATORS[FieldType.NUMBER_FIELD]);
    expect(TRIGGER_OPERATORS[FieldType.RATING_FIELD]).toEqual(
      expect.arrayContaining(['equals', 'notEquals', 'lessThan', 'greaterThan', 'isEmpty', 'isFilled'])
    );
  });

  it('edits the comparison value as a number', () => {
    expect(getValueInputKind(FieldType.RATING_FIELD, 'lessThan')).toBe('number');
    expect(getValueInputKind(FieldType.RATING_FIELD, 'isEmpty')).toBe('none');
  });
});

describe('hidden field as a condition trigger', () => {
  it('offers the text operators and a text value', () => {
    expect(TRIGGER_OPERATORS[FieldType.HIDDEN_FIELD]).toEqual(TRIGGER_OPERATORS[FieldType.TEXT_INPUT_FIELD]);
    expect(getValueInputKind(FieldType.HIDDEN_FIELD, 'equals')).toBe('text');
  });
});

describe('url, time and yes/no fields as condition triggers', () => {
  it('url offers the text operators and a text value', () => {
    expect(TRIGGER_OPERATORS[FieldType.URL_FIELD]).toEqual(TRIGGER_OPERATORS[FieldType.EMAIL_FIELD]);
    expect(getValueInputKind(FieldType.URL_FIELD, 'contains')).toBe('text');
  });

  it('time compares like a date and edits the value as a time', () => {
    // Same operators as a date, except the date-only `between` range
    expect(TRIGGER_OPERATORS[FieldType.TIME_FIELD]).toEqual(
      (TRIGGER_OPERATORS[FieldType.DATE_FIELD] ?? []).filter((operator) => operator !== 'between')
    );
    for (const type of [FieldType.NUMBER_FIELD, FieldType.RATING_FIELD, FieldType.SLIDER_FIELD, FieldType.DATE_FIELD]) {
      expect(TRIGGER_OPERATORS[type]).toContain('between');
    }
    expect(getValueInputKind(FieldType.DATE_FIELD, 'between')).toBe('date');
    expect(getValueInputKind(FieldType.NUMBER_FIELD, 'between')).toBe('number');
    expect(getValueInputKind(FieldType.TIME_FIELD, 'before')).toBe('time');
    expect(getValueInputKind(FieldType.TIME_FIELD, 'isFilled')).toBe('none');
  });

  it('yes/no offers equality and picks between the two stored keys', () => {
    expect(TRIGGER_OPERATORS[FieldType.YES_NO_FIELD]).toEqual(['equals', 'notEquals', 'isEmpty', 'isFilled']);
    expect(getValueInputKind(FieldType.YES_NO_FIELD, 'equals')).toBe('yesNo');
  });
});

describe('simulatedAnswer', () => {
  it('keeps only the first answer of a single-pick image choice', () => {
    expect(simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD, multiple: false }, ['A', 'B'])).toEqual(['A']);
    expect(simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD }, ['A', 'B'])).toEqual(['A']);
  });

  it('keeps every answer of a multi-pick image choice and of checkboxes', () => {
    expect(simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD, multiple: true }, ['A', 'B'])).toEqual(['A', 'B']);
    expect(simulatedAnswer({ type: FieldType.CHECKBOX_FIELD }, ['A', 'B'])).toEqual(['A', 'B']);
  });
});

describe('simulatedAnswer display selection', () => {
  it('shows one checked option when a stored multi-answer is read as single-pick', () => {
    const stored = ['A', 'B', 'C'];
    const shown = simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD, multiple: false }, stored) as string[];
    expect(['A', 'B', 'C'].filter((o) => shown.includes(o))).toEqual(['A']);
    // switching back to multi-pick shows all again
    expect(simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD, multiple: true }, stored)).toEqual(stored);
    expect(simulatedAnswer({ type: FieldType.IMAGE_CHOICE_FIELD }, undefined)).toBeUndefined();
  });
});

describe('signature and matrix fields as condition triggers', () => {
  it('signature only checks whether it is there', () => {
    expect(TRIGGER_OPERATORS[FieldType.SIGNATURE_FIELD]).toEqual(['isEmpty', 'isFilled']);
    expect(getValueInputKind(FieldType.SIGNATURE_FIELD, 'isFilled')).toBe('none');
  });

  it('matrix offers equality on one row and column', () => {
    expect(TRIGGER_OPERATORS[FieldType.MATRIX_FIELD]).toEqual(['equals', 'notEquals', 'isEmpty', 'isFilled']);
    expect(getValueInputKind(FieldType.MATRIX_FIELD, 'equals')).toBe('matrixCell');
    expect(getValueInputKind(FieldType.MATRIX_FIELD, 'isEmpty')).toBe('none');
  });
});

describe('address and ranking fields as condition triggers', () => {
  it('address offers the text rules that suit one line of text, with a text value', () => {
    expect(TRIGGER_OPERATORS[FieldType.ADDRESS_FIELD]).toEqual(['contains', 'notContains', 'isEmpty', 'isFilled']);
    expect(getValueInputKind(FieldType.ADDRESS_FIELD, 'contains')).toBe('text');
    expect(getValueInputKind(FieldType.ADDRESS_FIELD, 'isFilled')).toBe('none');
  });

  it('ranking compares the top choice, picked from its options', () => {
    expect(TRIGGER_OPERATORS[FieldType.RANKING_FIELD]).toEqual(['equals', 'notEquals', 'isEmpty', 'isFilled']);
    expect(getValueInputKind(FieldType.RANKING_FIELD, 'equals')).toBe('option');
  });
});
