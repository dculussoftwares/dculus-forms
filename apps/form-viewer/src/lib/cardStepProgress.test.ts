import { describe, it, expect } from 'vitest';
import { cardStepProgress } from './cardStepProgress';

const page = (id: string, ids: string[]) => ({
  id, title: id, fields: ids.map((f) => ({ id: f, type: 'text_input_field', label: f, required: false })),
});
const schema = (pageMode: string) =>
  ({ pages: [page('p1', ['a', 'b']), page('p2', ['c'])], layout: { pageMode } }) as never;

describe('cardStepProgress', () => {
  it('returns index and count among the card steps', () => {
    expect(cardStepProgress(schema('cards'), 'p1::b')).toEqual({ index: 1, count: 3 });
    expect(cardStepProgress(schema('cards'), 'p2::c')).toEqual({ index: 2, count: 3 });
  });
  it('is null for classic forms and missing schemas', () => {
    expect(cardStepProgress(schema('multipage'), 'p1')).toBeNull();
    expect(cardStepProgress(null, 'p1::a')).toBeNull();
  });
});
