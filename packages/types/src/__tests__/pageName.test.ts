import { describe, expect, it } from 'vitest';
import { isPageNameShown } from '../index.js';

describe('isPageNameShown', () => {
  it.each(['', 'Page', 'Page 1', 'page 12', 'பக்கம் 2', 'Page 1 (Copy)'])(
    'hides the default name %j until the author chooses',
    (title) => {
      expect(isPageNameShown({ title, showPageName: true })).toBe(false);
      expect(isPageNameShown({ title, showPageName: true, showPageNameChosen: true })).toBe(true);
    }
  );

  it('shows a custom name unless it was hidden', () => {
    expect(isPageNameShown({ title: 'Contact details' })).toBe(true);
    expect(isPageNameShown({ title: 'Page layout', showPageName: true })).toBe(true);
    expect(isPageNameShown({ title: 'Contact details', showPageName: false })).toBe(false);
    expect(isPageNameShown({ title: 'Contact details', showPageName: false, showPageNameChosen: true })).toBe(false);
  });
});
