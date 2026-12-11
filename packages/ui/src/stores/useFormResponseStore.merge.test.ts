import { describe, it, expect, beforeEach } from 'vitest';
import { useFormResponseStore } from './useFormResponseStore';
import { projectToScope } from '../utils/projectToScope';

describe('mergePageResponses', () => {
  beforeEach(() => useFormResponseStore.getState().clearAllResponses());

  it('shallow-merges into the page bucket and keeps other keys', () => {
    const s = useFormResponseStore.getState();
    s.setPageResponses('p1', { a: '1', b: '2' });
    s.mergePageResponses('p1', { b: 'x', c: 'y' });
    expect(useFormResponseStore.getState().getPageResponses('p1')).toEqual({ a: '1', b: 'x', c: 'y' });
  });

  it('creates the bucket when missing and does not touch other pages', () => {
    const s = useFormResponseStore.getState();
    s.setPageResponses('p2', { z: 1 });
    s.mergePageResponses('p1', { a: 'A' });
    expect(useFormResponseStore.getState().getPageResponses('p1')).toEqual({ a: 'A' });
    expect(useFormResponseStore.getState().getPageResponses('p2')).toEqual({ z: 1 });
  });

  it('setPageResponses still replaces the bucket', () => {
    const s = useFormResponseStore.getState();
    s.setPageResponses('p1', { a: '1', b: '2' });
    s.setPageResponses('p1', { a: 'only' });
    expect(useFormResponseStore.getState().getPageResponses('p1')).toEqual({ a: 'only' });
  });
});

describe('projectToScope', () => {
  it('returns the same reference without a scope', () => {
    const v = { a: 1 };
    expect(projectToScope(v)).toBe(v);
  });
  it('keeps only scoped keys that exist', () => {
    expect(projectToScope({ a: 1, b: 2 }, ['a', 'c'])).toEqual({ a: 1 });
  });
});
