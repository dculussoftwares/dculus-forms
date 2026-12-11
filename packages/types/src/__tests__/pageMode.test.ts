import { describe, expect, it } from 'vitest';
import {
  PageModeType,
  formLayoutValidationSchema,
  resolvePageMode,
} from '../index';

describe('resolvePageMode', () => {
  it('returns CARDS only for an explicit cards layout', () => {
    expect(resolvePageMode({ pageMode: 'cards' })).toBe(PageModeType.CARDS);
    expect(resolvePageMode({ pageMode: PageModeType.CARDS })).toBe('cards');
  });

  it('returns MULTIPAGE for multipage', () => {
    expect(resolvePageMode({ pageMode: 'multipage' })).toBe(PageModeType.MULTIPAGE);
  });

  it.each([
    ['undefined layout', undefined],
    ['null layout', null],
    ['missing key', {}],
    ['legacy single_page', { pageMode: 'single_page' }],
    ['garbage string', { pageMode: 'Cards ' }],
    ['non-string', { pageMode: 42 }],
  ])('falls back to MULTIPAGE for %s', (_name, layout) => {
    expect(resolvePageMode(layout as any)).toBe(PageModeType.MULTIPAGE);
  });
});

describe('formLayoutValidationSchema pageMode', () => {
  const base = {
    theme: 'light',
    textColor: '#000000',
    spacing: 'normal',
    code: 'L1',
    content: '',
    thankYouContent: '',
    customBackGroundColor: '#ffffff',
    backgroundImageKey: '',
  };

  it.each(['multipage', 'cards'])('accepts %s', (pageMode) => {
    expect(formLayoutValidationSchema.safeParse({ ...base, pageMode }).success).toBe(true);
  });

  it.each(['single_page', 'Cards', '', 'carousel'])('rejects %p', (pageMode) => {
    expect(formLayoutValidationSchema.safeParse({ ...base, pageMode }).success).toBe(false);
  });
});
