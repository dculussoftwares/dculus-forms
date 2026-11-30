/**
 * Hidden fields are never rendered, yet their seeded value must be submitted,
 * and a page holding nothing else the respondent can see is stepped over.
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
  FillableFormFieldValidation,
  HiddenField,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormResponseContext, PageRenderer, useFormResponseStore } from '@dculus/ui';

const optional = () => new FillableFormFieldValidation(false);

const pages: FormPage[] = [
  {
    id: 'p-hidden',
    title: 'Tracking',
    order: 0,
    fields: [new HiddenField('source', 'Source', '', '', '', '', optional(), 'utm_source')],
  },
  {
    id: 'p-main',
    title: 'About you',
    order: 1,
    fields: [
      new TextInputField('name', 'Name', 'Ada', '', '', '', optional()),
      new HiddenField('ref', 'Referrer', '', '', '', '', optional(), 'ref'),
    ],
  },
];

const renderForm = (onFormSubmit: (formId: string, data: Record<string, unknown>) => Promise<void>) =>
  render(
    <FormResponseContext.Provider
      value={{
        mode: RendererMode.SUBMISSION,
        formId: 'form-1',
        onFormSubmit,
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

describe('hidden field submission', () => {
  beforeEach(() => {
    const store = useFormResponseStore.getState();
    store.clearAllResponses();
    store.setPageResponses('p-hidden', { source: 'newsletter' });
    store.setPageResponses('p-main', { ref: 'partner-42' });
  });

  it('skips the hidden-only page, renders no input for hidden fields and submits their values', async () => {
    const onFormSubmit = vi.fn(() => Promise.resolve());
    renderForm(onFormSubmit);

    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.queryByText('Source')).toBeNull();
    expect(screen.queryByText('Referrer')).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    });

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    expect(onFormSubmit).toHaveBeenCalledWith('form-1', {
      source: 'newsletter',
      name: 'Ada',
      ref: 'partner-42',
    });
  });
});
