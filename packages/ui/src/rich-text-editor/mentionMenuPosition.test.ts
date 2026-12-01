import { describe, expect, it } from 'vitest';
import { shiftIntoViewport } from './MentionPlainTextEditor';

describe('shiftIntoViewport', () => {
  it('leaves a menu that already fits', () => {
    expect(shiftIntoViewport(100, 324, 1000)).toBe(0);
  });

  it('brings back a menu hanging off the left edge (narrow editor in the page rail)', () => {
    expect(shiftIntoViewport(-158, 66, 1000)).toBe(166);
  });

  it('brings back a menu hanging off the right edge', () => {
    expect(shiftIntoViewport(900, 1124, 1000)).toBe(-132);
  });

  it('keeps the left edge visible when the viewport is narrower than the menu', () => {
    expect(shiftIntoViewport(0, 288, 200)).toBe(8);
  });
});
