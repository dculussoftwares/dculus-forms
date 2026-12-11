import { FieldType, type FormLayout, type FormPage } from '@dculus/types';
import { computeCardNumbers, getCardNumbers } from '../cardNumbering';

const f = (id: string, type: string, extra: Record<string, unknown> = {}) =>
  ({ id, type, label: id, ...extra }) as any;

const pages: FormPage[] = [
  {
    id: 'p1',
    title: 'One',
    order: 1,
    fields: [
      f('intro', FieldType.RICH_TEXT_FIELD, { content: 'hi' }),
      f('q1', FieldType.TEXT_INPUT_FIELD),
      f('q2', FieldType.EMAIL_FIELD),
      f('statement', FieldType.RICH_TEXT_FIELD, { content: 'end' }),
    ],
  } as any,
  {
    id: 'p2',
    title: 'Two',
    order: 2,
    fields: [
      f('grid', FieldType.GRID_FIELD),
      f('g1', FieldType.TEXT_INPUT_FIELD, { gridId: 'grid', gridColumn: 0 }),
      f('g2', FieldType.TEXT_INPUT_FIELD, { gridId: 'grid', gridColumn: 1 }),
      f('q3', FieldType.NUMBER_FIELD),
    ],
  } as any,
];

const cards = { pageMode: 'cards' } as unknown as FormLayout;

describe('computeCardNumbers', () => {
  it('numbers question cards across pages, skips statements, counts a grid once', () => {
    const numbers = computeCardNumbers(pages, cards);
    expect(Object.fromEntries(numbers)).toEqual({ q1: 1, q2: 2, grid: 3, q3: 4 });
    expect(numbers.has('intro')).toBe(false);
    expect(numbers.has('statement')).toBe(false);
    expect(numbers.has('g1')).toBe(false);
  });

  it('is empty in classic mode (absent or multipage pageMode)', () => {
    expect(computeCardNumbers(pages, undefined).size).toBe(0);
    expect(computeCardNumbers(pages, {} as FormLayout).size).toBe(0);
    expect(computeCardNumbers(pages, { pageMode: 'multipage' } as unknown as FormLayout).size).toBe(0);
  });

  it('reuses the result for the same pages and layout', () => {
    expect(getCardNumbers(pages, cards)).toBe(getCardNumbers(pages, cards));
    expect(getCardNumbers(pages, cards).get('q3')).toBe(4);
  });
});
