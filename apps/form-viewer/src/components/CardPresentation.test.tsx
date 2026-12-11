/**
 * Card mode presentation (`layout.cards.presentation`): the default keeps the card panel,
 * `fullscreen` drops it for a full-bleed stage. Classic forms never change.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { act, render, screen } from '@testing-library/react';
import {
  type FormLayout,
  type FormPage,
  type FormSchema,
  FillableFormFieldValidation,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormRenderer, useFormResponseStore } from '@dculus/ui';

const text = (id: string, label: string) =>
  new TextInputField(id, label, '', '', '', '', new FillableFormFieldValidation(false));

const schemaOf = (layout: Record<string, unknown>): FormSchema => ({
  pages: [{ id: 'p1', title: 'p1', order: 0, fields: [text('a', 'Alpha'), text('b', 'Beta')] } as FormPage],
  layout: { theme: 'light', spacing: 'normal', code: 'L9', ...layout } as unknown as FormLayout,
  isShuffleEnabled: false,
});

const renderForm = (layout: Record<string, unknown>, opts: { embedded?: boolean; screen?: 'pages' | 'thankYou'; code?: string } = {}) =>
  render(
    <FormRenderer
      formSchema={schemaOf({ ...layout, ...(opts.code ? { code: opts.code } : {}) })}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      screenOverride={opts.screen ?? 'pages'}
      embedded={opts.embedded}
      onFormSubmit={() => Promise.resolve()}
    />
  );

const cards = (presentation?: unknown) => ({
  pageMode: 'cards',
  ...(presentation === undefined ? {} : { cards: { presentation } }),
});
const isPanel = (el: Element | null) => !!el && el.className.includes('shadow-lg') && el.className.includes('rounded-2xl');
const insidePanel = () => {
  for (let el = screen.getByTestId('viewer-card').parentElement; el; el = el.parentElement) {
    if (isPanel(el)) return true;
  }
  return false;
};

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('layout.cards.presentation', () => {
  it('defaults to the card panel, as before', () => {
    renderForm(cards());
    const stage = screen.getByTestId('viewer-card');
    expect(stage).toHaveAttribute('data-presentation', 'card');
    expect(stage.className).not.toContain('min-h-dvh');
    expect(insidePanel()).toBe(true);
    expect(screen.queryByTestId('fullscreen-scrim')).not.toBeInTheDocument();
  });

  it('garbage falls back to the card panel', () => {
    renderForm(cards('poster'));
    expect(screen.getByTestId('viewer-card')).toHaveAttribute('data-presentation', 'card');
    expect(insidePanel()).toBe(true);
  });

  it.each(['L1', 'L6', 'L9'])('fullscreen drops the panel and fills the viewport (%s)', (code) => {
    renderForm(cards('fullscreen'), { code });
    const stage = screen.getByTestId('viewer-card');
    expect(stage).toHaveAttribute('data-presentation', 'fullscreen');
    expect(stage.className).toContain('min-h-dvh');
    expect(insidePanel()).toBe(false);
    expect(screen.getByTestId('viewer-card-progress')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-prev-button')).toBeInTheDocument();
  });

  it('standalone fullscreen stops at the viewport bottom even below a bar (account / sign-in prompt)', () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 63, bottom: 929, left: 0, right: 0, width: 0, height: 866, x: 0, y: 63, toJSON: () => ({}) });
    try {
      renderForm(cards('fullscreen'));
      expect(screen.getByTestId('viewer-card').getAttribute('style')).toBe('min-height: calc(100dvh - 63px);');
    } finally {
      rect.mockRestore();
    }
  });

  it('re-measures when a bar is inserted above the stage', async () => {
    let top = 0;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    );
    try {
      renderForm(cards('fullscreen'));
      const stage = screen.getByTestId('viewer-card');
      expect(stage.getAttribute('style')).toBe('min-height: calc(100dvh - 0px);');
      top = 63;
      await act(async () => {
        document.body.prepend(document.createElement('div'));
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(stage.getAttribute('style')).toBe('min-height: calc(100dvh - 63px);');
    } finally {
      rect.mockRestore();
    }
  });

  it('fullscreen keeps the way back to the intro', () => {
    renderForm(cards('fullscreen'), { code: 'L1' });
    expect(screen.getByRole('button', { name: /Back to Intro/ })).toBeInTheDocument();
  });

  it('fullscreen uses a larger question label', () => {
    renderForm(cards('fullscreen'));
    expect(screen.getByText('Alpha').className).toContain('text-4xl');
  });

  it('embedded fullscreen keeps the stable stage height and never uses 100dvh', () => {
    renderForm(cards('fullscreen'), { embedded: true });
    const stage = screen.getByTestId('viewer-card');
    expect(stage).toHaveAttribute('data-presentation', 'fullscreen');
    expect(stage.className).not.toContain('min-h-dvh');
    expect(stage.style.minHeight).toBe('560px');
  });

  it('thank-you screen drops the panel but keeps a veil in dark mode', () => {
    renderForm({ ...cards('fullscreen'), theme: 'dark' }, { screen: 'thankYou' });
    expect(screen.getByTestId('fullscreen-scrim')).toBeInTheDocument();
    expect(document.querySelector('[class*="shadow-lg"][class*="rounded-2xl"]')).toBeNull();
  });

  it('thank-you keeps its panel when not fullscreen', () => {
    renderForm(cards(), { screen: 'thankYou' });
    expect(document.querySelector('[class*="shadow-lg"][class*="rounded-2xl"]')).not.toBeNull();
  });

  it('classic forms ignore the presentation option', () => {
    renderForm({ pageMode: 'multipage', cards: { presentation: 'fullscreen' } });
    expect(screen.queryByTestId('viewer-card')).not.toBeInTheDocument();
    expect(document.querySelector('[class*="shadow-lg"][class*="rounded-2xl"]')).not.toBeNull();
    expect(screen.queryByTestId('fullscreen-scrim')).not.toBeInTheDocument();
  });
});
