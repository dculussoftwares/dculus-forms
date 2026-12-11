import { FieldType, type FormPage } from '@dculus/types';
import { buildBuilderCards, findBuilderCardIndex } from '../builderCards';

const f = (id: string, type: string, extra: Record<string, unknown> = {}) =>
  ({ id, type, label: id, ...extra }) as any;
const page = (id: string, fields: any[]): FormPage => ({ id, title: id, order: 1, fields }) as any;

describe('buildBuilderCards', () => {
  it('splits pages like the respondent: preamble joins its question, trailing text is a statement', () => {
    const cards = buildBuilderCards([
      page('p1', [
        f('intro', FieldType.RICH_TEXT_FIELD),
        f('q1', FieldType.TEXT_INPUT_FIELD),
        f('q2', FieldType.EMAIL_FIELD),
        f('outro', FieldType.RICH_TEXT_FIELD),
      ]),
    ]);
    expect(cards.map((c) => [c.key, c.kind, c.fieldIds, c.start, c.end, c.nextNodeId])).toEqual([
      ['p1::q1', 'question', ['intro', 'q1'], 0, 2, 'q2'],
      ['p1::q2', 'question', ['q2'], 2, 3, 'outro'],
      ['p1::outro', 'statement', ['outro'], 3, 4, null],
    ]);
  });

  it('makes a grid one card with its children, and counts them in the insert slots', () => {
    const cards = buildBuilderCards([
      page('p1', [
        f('g', FieldType.GRID_FIELD, { columnWidths: [50, 50] }),
        f('a', FieldType.TEXT_INPUT_FIELD, { gridId: 'g', gridColumn: 0 }),
        f('b', FieldType.TEXT_INPUT_FIELD, { gridId: 'g', gridColumn: 1 }),
        f('q', FieldType.TEXT_INPUT_FIELD),
      ]),
    ]);
    expect(cards.map((c) => [c.kind, c.anchorId, c.fieldIds, c.start, c.end])).toEqual([
      ['grid', 'g', ['g', 'a', 'b'], 0, 3],
      ['question', 'q', ['q'], 3, 4],
    ]);
  });

  it('gives hidden fields and empty pages their own editable card, in page order', () => {
    const cards = buildBuilderCards([
      page('p1', [
        f('note', FieldType.RICH_TEXT_FIELD),
        f('utm', FieldType.HIDDEN_FIELD),
        f('q', FieldType.TEXT_INPUT_FIELD),
      ]),
      page('p2', []),
    ]);
    expect(cards.map((c) => [c.key, c.kind, c.start])).toEqual([
      ['p1::note', 'statement', 0],
      ['p1::utm', 'hidden', 1],
      ['p1::q', 'question', 2],
      ['p2', 'empty', 0],
    ]);
  });

  it('skips soft-deleted fields', () => {
    const cards = buildBuilderCards([
      page('p1', [f('gone', FieldType.TEXT_INPUT_FIELD, { deleted: true }), f('q', FieldType.TEXT_INPUT_FIELD)]),
    ]);
    expect(cards.map((c) => [c.anchorId, c.start])).toEqual([['q', 0]]);
  });
});

describe('findBuilderCardIndex', () => {
  const cards = buildBuilderCards([
    page('p1', [
      f('g', FieldType.GRID_FIELD, { columnWidths: [50, 50] }),
      f('a', FieldType.TEXT_INPUT_FIELD, { gridId: 'g', gridColumn: 0 }),
      f('q', FieldType.TEXT_INPUT_FIELD),
    ]),
    page('p2', [f('r', FieldType.TEXT_INPUT_FIELD)]),
  ]);

  it('follows the selected field, including a grid child', () => {
    expect(findBuilderCardIndex(cards, 'a', 'p1')).toBe(0);
    expect(findBuilderCardIndex(cards, 'r', 'p2')).toBe(2);
  });

  it('falls back to the selected page, then to the first card', () => {
    expect(findBuilderCardIndex(cards, null, 'p2')).toBe(2);
    expect(findBuilderCardIndex(cards, 'missing', 'nope')).toBe(0);
    expect(findBuilderCardIndex([], 'a', 'p1')).toBe(-1);
  });
});
