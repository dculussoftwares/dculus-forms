import { describe, it, expect } from 'vitest';
import { withoutNulls } from './withoutNulls';

describe('withoutNulls', () => {
  it('turns nulls into undefined at every depth', () => {
    expect(
      withoutNulls({ a: null, b: { c: null, d: 1 }, e: [null, { f: null }], g: 'x' })
    ).toEqual({ a: undefined, b: { c: undefined, d: 1 }, e: [undefined, { f: undefined }], g: 'x' });
  });

  it('keeps falsy values that are not null', () => {
    expect(withoutNulls({ a: 0, b: false, c: '' })).toEqual({ a: 0, b: false, c: '' });
  });

  it('leaves non-plain objects as they are', () => {
    const date = new Date(0);
    expect(withoutNulls({ date }).date).toBe(date);
  });

  it('maps a top-level null', () => {
    expect(withoutNulls(null)).toBeUndefined();
  });
});
