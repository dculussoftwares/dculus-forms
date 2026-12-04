/**
 * A required radio or checkbox question left untouched must show its inline
 * error (and aria-invalid) once page validation fails, not only in the summary.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  type FormPage,
  CheckboxField,
  CheckboxFieldValidation,
  FillableFormFieldValidation,
  RadioField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormResponseContext, PageRenderer, useFormResponseStore } from '@dculus/ui';

const pages: FormPage[] = [
  {
    id: 'p-1',
    title: 'Choices',
    order: 0,
    fields: [
      new RadioField('size', 'Size', '', '', '', new FillableFormFieldValidation(true), ['S', 'M']),
      new CheckboxField('toppings', 'Toppings', [], '', '', '', new CheckboxFieldValidation(true), ['Cheese', 'Olives']),
    ],
  },
  { id: 'p-2', title: 'Next', order: 1, fields: [] },
];

describe('required choice groups', () => {
  beforeEach(() => useFormResponseStore.getState().clearAllResponses());

  it('show their inline errors after a failed page validation', async () => {
    render(
      <FormResponseContext.Provider
        value={{
          mode: RendererMode.SUBMISSION,
          formId: 'form-1',
          hiddenFieldIds: new Set(),
          hiddenPageIds: new Set(),
          getHiddenFieldIds: () => new Set(),
          requiredOverrides: new Map(),
          getRequiredOverrides: () => new Map(),
        }}
      >
        <PageRenderer pages={pages} />
      </FormResponseContext.Provider>
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });

    await screen.findByTestId('validation-error-summary');
    await waitFor(() => expect(document.getElementById('size-error')).not.toBeNull());
    expect(document.getElementById('toppings-error')).not.toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Cheese' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('viewer-page').getAttribute('data-page-index')).toBe('0');
  });
});
