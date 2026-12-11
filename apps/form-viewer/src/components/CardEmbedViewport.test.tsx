/**
 * Card mode in an embed (docs/card-forms-strategy.md §3.3, §3.7): a stable stage height for
 * auto-height embeds, and keeping the focused control above the on-screen keyboard.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type RoCallback = (entries: Array<{ target: Element; contentRect: { height: number } }>) => void;

// jsdom lacks these; @dculus/ui reads matchMedia at import time. The ResizeObserver mock lets a
// test report a height for whatever element is observed.
const observers = vi.hoisted(() => {
  const instances: Array<{ cb: RoCallback; targets: Element[] }> = [];
  (globalThis as { ResizeObserver: unknown }).ResizeObserver = class {
    private readonly record: { cb: RoCallback; targets: Element[] };
    constructor(cb: RoCallback) {
      this.record = { cb, targets: [] };
      instances.push(this.record);
    }
    observe(target: Element) {
      this.record.targets.push(target);
    }
    unobserve() {}
    disconnect() {
      const i = instances.indexOf(this.record);
      if (i >= 0) instances.splice(i, 1);
    }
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
  return instances;
});

import { act, fireEvent, render, screen } from '@testing-library/react';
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
const page = (id: string, order: number, fields: FormPage['fields']): FormPage => ({ id, title: id, order, fields });

const cards = { theme: 'light', spacing: 'normal', code: 'L9', pageMode: 'cards' } as unknown as FormLayout;
const classic = { theme: 'light', spacing: 'normal', code: 'L9' } as unknown as FormLayout;

const schemaOf = (layout: FormLayout): FormSchema => ({
  pages: [page('p1', 0, [text('a', 'First'), text('b', 'Second')])],
  layout,
  isShuffleEnabled: false,
});

const renderForm = (layout: FormLayout, embedded?: boolean) =>
  render(
    <FormRenderer
      formSchema={schemaOf(layout)}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      screenOverride="pages"
      onFormSubmit={vi.fn(() => Promise.resolve())}
      embedded={embedded}
    />
  );

const stage = () => screen.getByTestId('viewer-card');
const minHeight = () => stage().style.minHeight;

/** Reports a height for the observed card stage, as the browser would after layout. */
const reportStageHeight = (height: number) => {
  act(() => {
    for (const { cb, targets } of [...observers]) {
      for (const target of targets) {
        if (target === stage()) cb([{ target, contentRect: { height } }]);
      }
    }
  });
};

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('card stage height in an embed', () => {
  it('has a 560px floor when embedded', () => {
    renderForm(cards, true);
    expect(minHeight()).toBe('560px');
  });

  it('grows to the tallest card and never shrinks', () => {
    renderForm(cards, true);
    reportStageHeight(700);
    expect(minHeight()).toBe('700px');
    // The next card is shorter: the stage keeps the larger height
    reportStageHeight(600);
    expect(minHeight()).toBe('700px');
    reportStageHeight(820);
    expect(minHeight()).toBe('820px');
  });

  it('keeps the height when moving to a shorter card', async () => {
    renderForm(cards, true);
    reportStageHeight(750);
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    expect(stage().getAttribute('data-step-key')).toContain('b');
    reportStageHeight(580);
    expect(minHeight()).toBe('750px');
  });

  it('has no floor and observes nothing when not embedded', () => {
    renderForm(cards, false);
    expect(minHeight()).toBe('');
    expect(observers.some(({ targets }) => targets.includes(stage()))).toBe(false);
  });

  it('does not touch classic mode', () => {
    const { container } = renderForm(classic, true);
    expect(screen.queryByTestId('viewer-card')).toBeNull();
    expect(container.querySelector('[style*="min-height: 560px"]')).toBeNull();
  });
});

describe('keeping the focused control above the keyboard', () => {
  class FakeViewport extends EventTarget {
    offsetTop = 0;
    height = 800; // before the keyboard opens
    scale = 1;
  }
  let viewport: FakeViewport | undefined;
  let scrollIntoView: ReturnType<typeof vi.fn>;
  const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');

  const setViewport = (value: FakeViewport | undefined) => {
    viewport = value;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value });
  };
  const rectAt = (top: number, bottom: number) =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    );

  beforeEach(() => {
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    setViewport(new FakeViewport());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(window, 'visualViewport', original);
    else delete (window as { visualViewport?: unknown }).visualViewport;
  });

  const focusInput = () => {
    const input = screen.getAllByRole('textbox')[0] as HTMLElement;
    input.focus();
    scrollIntoView.mockClear();
    return input;
  };

  it('scrolls an obscured focused control into view', () => {
    renderForm(cards);
    focusInput();
    rectAt(380, 430); // bottom edge is under the keyboard (visual viewport ends at 400)
    act(() => {
      viewport!.height = 400; // the keyboard opens
      viewport!.dispatchEvent(new Event('resize'));
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('a pinch zoom (viewport shrinks with a new scale) does not snap to the control', () => {
    renderForm(cards);
    focusInput();
    rectAt(380, 430);
    act(() => {
      viewport!.height = 400;
      viewport!.scale = 2;
      viewport!.dispatchEvent(new Event('resize'));
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('never snaps back when the respondent scrolls, pans or the viewport grows', () => {
    renderForm(cards);
    focusInput();
    rectAt(380, 430);
    act(() => {
      viewport!.height = 400;
      viewport!.dispatchEvent(new Event('resize'));
    });
    scrollIntoView.mockClear();
    act(() => {
      viewport!.dispatchEvent(new Event('scroll')); // a pan with the keyboard open
      viewport!.dispatchEvent(new Event('resize')); // same height: zoom or chrome change
      viewport!.height = 800; // keyboard closes
      viewport!.dispatchEvent(new Event('resize'));
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when the control is already visible', () => {
    renderForm(cards);
    focusInput();
    rectAt(100, 150);
    act(() => {
      viewport!.height = 400;
      viewport!.dispatchEvent(new Event('resize'));
    });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing without a visualViewport', () => {
    setViewport(undefined);
    expect(() => {
      renderForm(cards);
      focusInput();
    }).not.toThrow();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('removes its listeners on unmount', () => {
    const removed = vi.spyOn(viewport!, 'removeEventListener');
    const { unmount } = renderForm(cards);
    unmount();
    expect(removed).toHaveBeenCalledWith('resize', expect.any(Function));
  });
});
