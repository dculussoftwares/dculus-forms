import { describe, it, expect } from 'vitest';
import type { FormSchema } from '@dculus/types';
import { groupAnswersByPage } from './groupAnswersByPage';

const schema = {
  pages: [
    { id: 'p1', title: 'One', order: 0, fields: [{ id: 'name' }] },
    { id: 'p2', title: 'Two', order: 1, fields: [{ id: 'city' }] },
  ],
} as unknown as FormSchema;

describe('groupAnswersByPage', () => {
  it("files each answer under its field's page", () => {
    expect(groupAnswersByPage(schema, { name: 'Ada', city: 'London' })).toEqual({
      p1: { name: 'Ada' },
      p2: { city: 'London' },
    });
  });

  it('puts answers of unknown fields on the first page', () => {
    expect(groupAnswersByPage(schema, { removed: 'x' })).toEqual({ p1: { removed: 'x' } });
  });

  it('uses a default page when the form has none', () => {
    expect(groupAnswersByPage(undefined, { name: 'Ada' })).toEqual({ default: { name: 'Ada' } });
  });

  it('drops answers keyed by prototype names', () => {
    const grouped = groupAnswersByPage(schema, JSON.parse('{"name":"Ada","__proto__":{"polluted":true},"constructor":1}'));
    expect(Object.keys(grouped.p1)).toEqual(['name']);
    expect(Object.getPrototypeOf(grouped.p1)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
