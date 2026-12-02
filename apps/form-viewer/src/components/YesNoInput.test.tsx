/**
 * Yes/No input keyboard and focus behaviour: arrow keys wrap at both ends of the radio group,
 * and the forwarded ref (what react-hook-form focuses on an error) is a focusable answer button.
 */
import { describe, it, expect, vi } from 'vitest';

// jsdom lacks these; @dculus/ui reads matchMedia at import time and Radix needs ResizeObserver.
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

import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { YesNoInput } from '@dculus/ui';

describe('YesNoInput', () => {
  it('wraps ArrowRight from No to Yes and ArrowLeft from Yes to No', () => {
    const onChange = vi.fn();
    const { rerender } = render(<YesNoInput value="no" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('radio', { name: 'No' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('yes');

    rerender(<YesNoInput value="yes" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Yes' }), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('no');
  });

  it('forwards the ref to the first button when empty and to the selected one otherwise', () => {
    const ref = React.createRef<HTMLButtonElement>();
    const { rerender } = render(<YesNoInput ref={ref} value="" />);
    expect(ref.current).toBe(screen.getByRole('radio', { name: 'Yes' }));
    ref.current?.focus();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Yes' }));

    rerender(<YesNoInput ref={ref} value="no" />);
    expect(ref.current).toBe(screen.getByRole('radio', { name: 'No' }));
  });
});
