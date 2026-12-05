import { describe, expect, it } from 'vitest';
import type { LayoutStyles } from '../../renderers/PageRenderer';
import { contrastRatio } from '@dculus/utils';
import {
  CARD_MUTED_TEXT_ATTR,
  MIN_TEXT_CONTRAST,
  buttonTokenClass,
  ensureContrast,
  inputTokenClass,
  mutedTextTokenClass,
  onPrimaryColor,
  ratingTokenClass,
  resolveFormTheme,
  themedButtonClass,
  withTokens,
} from './tokens';

const styles = {
  field: { container: 'mb-4', input: 'border', textarea: 'border', select: 'border' },
  submitButton: 'bg-primary text-white rounded-full',
} as unknown as LayoutStyles;

describe('resolveFormTheme', () => {
  it('is unbranded with no tokens', () => {
    const theme = resolveFormTheme(undefined, 'light');
    expect(theme.branded).toBe(false);
    expect(theme.cssVars).toEqual({});
  });

  it('is unbranded for an empty token object', () => {
    expect(resolveFormTheme({ version: 1 }, 'light').branded).toBe(false);
  });

  it('derives primary variables', () => {
    const theme = resolveFormTheme({ version: 1, primaryColor: '#1d4ed8' }, 'light');
    expect(theme.branded).toBe(true);
    expect(theme.cssVars).toMatchObject({
      '--df-primary': '#1d4ed8',
      '--df-on-primary': '#ffffff',
    });
    expect(theme.cssVars).not.toHaveProperty('--df-radius');
  });

  it('applies the surface colour in light mode only', () => {
    const tokens = { version: 1 as const, surfaceColor: '#fafafa' };
    expect(resolveFormTheme(tokens, 'light').cssVars).toHaveProperty('--df-surface', '#fafafa');
    expect(resolveFormTheme(tokens, 'dark').branded).toBe(false);
  });

  it('sets radius and fonts', () => {
    const theme = resolveFormTheme(
      { version: 1, radius: 'pill', headingFont: 'inter', bodyFont: 'system' },
      'light'
    );
    expect(theme.cssVars).toMatchObject({ '--df-radius': '9999px' });
    expect(theme.cssVars).toHaveProperty('--df-font-heading');
    expect(theme.cssVars).toHaveProperty('--df-font-body');
  });
});

describe('withTokens', () => {
  it('returns the same reference when unbranded', () => {
    expect(withTokens(styles, resolveFormTheme(undefined, 'light'))).toBe(styles);
  });

  it('themes the submit button with the primary colour', () => {
    const theme = resolveFormTheme({ version: 1, primaryColor: '#1d4ed8' }, 'light');
    const out = withTokens(styles, theme);
    expect(out.submitButton).toContain('bg-[var(--df-primary)]');
    expect(out.submitButton).not.toMatch(/(^| )bg-primary( |$)/);
  });

  it('adds input classes for filled style and radius', () => {
    const theme = resolveFormTheme({ version: 1, inputStyle: 'filled', radius: 'md' }, 'light');
    const cls = inputTokenClass(theme);
    expect(cls).toContain('bg-[var(--df-primary-soft,#f3f4f6)]');
    expect(cls).toContain('rounded-[min(var(--df-radius),1.5rem)]');
  });

  it('drops radius on underline inputs', () => {
    const theme = resolveFormTheme({ version: 1, inputStyle: 'underline', radius: 'lg' }, 'light');
    expect(inputTokenClass(theme)).not.toContain('var(--df-radius)');
  });
});

describe('button helpers', () => {
  it('outline and soft styles differ from solid', () => {
    const t = (buttonStyle: 'solid' | 'outline' | 'soft') =>
      buttonTokenClass(resolveFormTheme({ version: 1, primaryColor: '#1d4ed8', buttonStyle }, 'light'));
    expect(t('outline')).toContain('border-2');
    expect(t('soft')).toContain('--df-primary-soft');
    expect(t('solid')).toContain('text-[color:var(--df-on-primary)]');
  });

  it('keeps the base class when unbranded', () => {
    expect(themedButtonClass('bg-primary', resolveFormTheme(undefined, 'light'))).toBe('bg-primary');
  });
});

describe('ratingTokenClass', () => {
  it('is empty without a primary colour', () => {
    expect(ratingTokenClass(resolveFormTheme(undefined, 'light'))).toBe('');
    expect(ratingTokenClass(resolveFormTheme({ version: 1, radius: 'lg' }, 'light'))).toBe('');
  });

  it('recolours the selected button with a primary colour', () => {
    const cls = ratingTokenClass(resolveFormTheme({ version: 1, primaryColor: '#1d4ed8' }, 'light'));
    expect(cls).toContain('aria-checked=true');
    expect(cls).toContain('--df-primary');
  });
});

/** The light-mode soft tint, `mixWithWhite(hex, 0.88)`, as hex. */
const softTint = (hex: string) => {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `#${channels.map((c) => Math.round(c + (255 - c) * 0.88).toString(16).padStart(2, '0')).join('')}`;
};

describe('token contrast (WCAG 1.4.3)', () => {
  const vars = (tokens: Parameters<typeof resolveFormTheme>[0], scheme: 'light' | 'dark' = 'light') =>
    resolveFormTheme(tokens, scheme).cssVars as Record<string, string>;

  it('keeps the long-standing button text choice when it already passes', () => {
    expect(onPrimaryColor('#1d4ed8')).toBe('#ffffff');
    expect(onPrimaryColor('#facc15')).toBe('#111111');
  });

  it('falls back to pure black for mid-tones where near-black is short of 4.5:1', () => {
    for (const hex of ['#0077dd', '#008877', '#118866']) {
      const on = onPrimaryColor(hex);
      expect(on).toBe('#000000');
      expect(contrastRatio(hex, on), `${hex} on ${on}`).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it('gives every brand colour readable button text', () => {
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
          const on = vars({ version: 1, primaryColor: hex })['--df-on-primary'];
          expect(contrastRatio(hex, on), `${hex} on ${on}`).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        }
      }
    }
  });

  it('darkens a light brand colour used as text, on white and on its soft tint', () => {
    const v = vars({ version: 1, primaryColor: '#facc15' });
    expect(v['--df-primary']).toBe('#facc15');
    expect(contrastRatio(v['--df-primary-text'], '#ffffff')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(contrastRatio(v['--df-primary-soft-text'], softTint('#facc15'))).toBeGreaterThanOrEqual(
      MIN_TEXT_CONTRAST
    );
  });

  it('resolves card text and soft-tint text separately when one colour cannot pass both', () => {
    // A black card beside the near-white soft tint: the card needs light text, the tint dark text
    const v = vars({ version: 1, primaryColor: '#1d4ed8', surfaceColor: '#000000' });
    expect(contrastRatio(v['--df-primary-text'], '#000000')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(contrastRatio(v['--df-primary-soft-text'], softTint('#1d4ed8'))).toBeGreaterThanOrEqual(
      MIN_TEXT_CONTRAST
    );
    // The tint text keeps the readable brand blue instead of turning white
    expect(v['--df-primary-soft-text']).toBe('#1d4ed8');
  });

  it('leaves a brand colour that already reads well as text unchanged', () => {
    expect(vars({ version: 1, primaryColor: '#1d4ed8' })['--df-primary-text']).toBe('#1d4ed8');
  });

  it('measures brand text against the custom surface', () => {
    const v = vars({ version: 1, primaryColor: '#2563eb', surfaceColor: '#dbeafe' });
    expect(contrastRatio(v['--df-primary-text'], '#dbeafe')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('lightens brand text in dark mode', () => {
    const v = vars({ version: 1, primaryColor: '#1e3a8a' }, 'dark');
    expect(contrastRatio(v['--df-primary-text'], '#1f2937')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('keeps muted text at 4.5:1 on light, tinted, mid and dark surfaces', () => {
    for (const surface of ['#ffffff', '#f5f5f4', '#e0e7ff', '#fde68a', '#9ca3af', '#1f2937', '#000000']) {
      const v = vars({ version: 1, surfaceColor: surface });
      expect(contrastRatio(v['--df-muted'], surface), `muted on ${surface}`).toBeGreaterThanOrEqual(
        MIN_TEXT_CONTRAST
      );
    }
  });

  it('adds no muted override without a surface colour', () => {
    expect(vars({ version: 1, primaryColor: '#1d4ed8' })).not.toHaveProperty('--df-muted');
    expect(mutedTextTokenClass(resolveFormTheme({ version: 1, primaryColor: '#1d4ed8' }, 'light'))).toBe('');
    expect(mutedTextTokenClass(resolveFormTheme({ version: 1, surfaceColor: '#fde68a' }, 'light'))).toContain(
      'var(--df-muted)'
    );
  });

  it('re-colours only text marked as sitting on the card, not controls with their own fill', () => {
    const cls = mutedTextTokenClass(resolveFormTheme({ version: 1, surfaceColor: '#1f2937' }, 'light'));
    expect(cls).toBe(`[&_[${CARD_MUTED_TEXT_ATTR}]]:text-[color:var(--df-muted)]`);
    expect(cls).not.toContain('text-muted-foreground');
    expect(cls).not.toContain('text-gray-500');
  });

  it('outline buttons use card text, with tint text on hover; soft buttons use tint text', () => {
    const cls = (buttonStyle: 'outline' | 'soft') =>
      buttonTokenClass(resolveFormTheme({ version: 1, primaryColor: '#facc15', buttonStyle }, 'light'));
    expect(cls('outline')).toContain('text-[color:var(--df-primary-text)]');
    expect(cls('outline')).toContain('hover:text-[color:var(--df-primary-soft-text)]');
    expect(cls('soft')).toContain('text-[color:var(--df-primary-soft-text)]');
    expect(cls('soft')).not.toContain('var(--df-primary-text)');
  });

  it('ensureContrast leaves invalid colours alone', () => {
    expect(ensureContrast('nope', ['#ffffff'])).toBe('nope');
    expect(ensureContrast('#777777', ['nope'])).toBe('#777777');
  });

  it('adds nothing for an unbranded form', () => {
    expect(resolveFormTheme(undefined, 'light').cssVars).toEqual({});
    expect(resolveFormTheme({ version: 1 }, 'light').cssVars).toEqual({});
  });
});
