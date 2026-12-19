/**
 * The welcome screen must pick its phone composition on first paint. The hero measures its
 * parent's root element, whose ref attaches after the hero's own layout effect, so the
 * measurement has to be retried (regression: phone viewers kept the desktop hero).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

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

import { render } from '@testing-library/react';
import { LayoutRenderer } from '@dculus/ui';
import { RendererMode } from '@dculus/utils';
import type { FormLayout, FormPage } from '@dculus/types';

const renderIntro = (width: number) => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = () => ({ width, height: 600 }) as DOMRect;
  try {
    return render(
      <LayoutRenderer
        layoutCode="L1"
        pages={[] as FormPage[]}
        layout={{ code: 'L1', theme: 'light' } as unknown as FormLayout}
        mode={RendererMode.PREVIEW}
      />
    ).container;
  } finally {
    HTMLElement.prototype.getBoundingClientRect = original;
  }
};

describe('welcome screen composition', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses the phone sheet when the container is phone-width on first mount', () => {
    const c = renderIntro(390);
    expect(c.querySelector('[class*="rounded-t-[28px]"]')).not.toBeNull();
    expect(c.querySelector('[class*="-left-14"]')).toBeNull();
  });

  it('keeps the desktop hero on wide containers', () => {
    const c = renderIntro(1280);
    expect(c.querySelector('[class*="-left-14"]')).not.toBeNull();
  });
});
