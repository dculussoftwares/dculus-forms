/**
 * Answer recall: question text quoting an earlier answer updates live from the
 * response store, shows a blank (never a field id) when there is no answer or
 * logic hides the field, and keeps answers as inert text.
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

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  type FormField,
  type FormPage,
  type FormSchema,
  CheckboxField,
  CheckboxFieldValidation,
  FillableFormFieldValidation,
  GridField,
  HiddenField,
  TextInputField,
  TextFieldValidation,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormResponseContext, PageRenderer, useFormResponseStore } from '@dculus/ui';

const text = (id: string, label: string, hint = '', placeholder = '') =>
  new TextInputField(id, label, '', '', hint, placeholder, new TextFieldValidation(false));
const inGrid = <T extends FormField>(field: T, gridId: string, gridColumn: number): T =>
  Object.assign(field, { gridId, gridColumn });

const renderPages = (pages: FormPage[], hiddenFieldIds: ReadonlySet<string> = new Set(), initialPageId?: string) => {
  const formSchema = { pages, layout: {}, isShuffleEnabled: false } as unknown as FormSchema;
  return render(
    <FormResponseContext.Provider
      value={{
        formSchema,
        mode: RendererMode.SUBMISSION,
        hiddenFieldIds,
        hiddenPageIds: new Set(),
        getHiddenFieldIds: () => hiddenFieldIds,
        requiredOverrides: new Map(),
        getRequiredOverrides: () => new Map(),
      }}
    >
      <PageRenderer pages={pages} initialPageId={initialPageId} />
    </FormResponseContext.Provider>
  );
};

describe('answer recall in the viewer', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  it('updates a later label on the same page while the respondent types', async () => {
    renderPages([
      { id: 'p1', title: 'About you', order: 0, fields: [text('name', 'Full name'), text('q', 'Thanks {{name}}! Which session suits you?')] },
    ]);

    expect(screen.getByText('Thanks! Which session suits you?')).toBeInTheDocument();

    await act(async () => {
      fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Ada' } });
    });

    expect(screen.getByText('Thanks Ada! Which session suits you?')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('{{');
  });

  it('quotes earlier pages, hidden link values and checkbox lists in labels, hints, placeholders and page titles', () => {
    const store = useFormResponseStore.getState();
    store.setPageResponses('p1', { topics: ['Design', 'Talks'], company: 'Acme' });
    renderPages([
      {
        id: 'p1',
        title: 'Start',
        order: 0,
        fields: [
          new CheckboxField('topics', 'Topics', [], '', '', '', new CheckboxFieldValidation(false), ['Design', 'Talks']),
          new HiddenField('company', 'Company', '', '', '', '', new FillableFormFieldValidation(false), 'company'),
        ],
      },
      {
        id: 'p2',
        title: 'Hello {{company}}',
        order: 1,
        fields: [text('q', 'How long has {{company}} used us?', 'You picked {{topics}}', 'e.g. {{company}} since 2020')],
      },
    ], new Set(), 'p2');

    expect(screen.getByTestId('viewer-page-title')).toHaveTextContent('Hello Acme');
    expect(screen.getByText('How long has Acme used us?')).toBeInTheDocument();
    expect(screen.getByText('You picked Design, Talks')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('e.g. Acme since 2020')).toBeInTheDocument();
  });

  it('shows a blank for an answer that logic hides', () => {
    useFormResponseStore.getState().setPageResponses('p1', { name: 'Ada' });
    renderPages(
      [{ id: 'p1', title: 'P', order: 0, fields: [text('name', 'Full name'), text('q', 'Thanks {{name}}!')] }],
      new Set(['name'])
    );
    expect(screen.getByText('Thanks!')).toBeInTheDocument();
    expect(screen.queryByText(/Ada/)).toBeNull();
  });

  it('resolves inside a grid column', () => {
    useFormResponseStore.getState().setPageResponses('p1', { name: 'Ada' });
    renderPages([
      {
        id: 'p1',
        title: 'P',
        order: 0,
        fields: [new GridField('g1', [50, 50]), inGrid(text('name', 'Full name'), 'g1', 0), inGrid(text('q', 'Hi {{name}}'), 'g1', 1)],
      },
    ]);
    expect(screen.getByText('Hi Ada')).toBeInTheDocument();
  });

  it('keeps a quoted answer as inert text', () => {
    useFormResponseStore.getState().setPageResponses('p1', { name: '<img src=x onerror="window.__pwned=1">' });
    const { container } = renderPages([
      { id: 'p1', title: 'P', order: 0, fields: [text('name', 'Full name'), text('q', 'Hi {{name}}')] },
    ]);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Hi <img src=x onerror="window.__pwned=1">')).toBeInTheDocument();
  });
});
