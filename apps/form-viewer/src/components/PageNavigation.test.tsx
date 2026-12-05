/**
 * Respondent-facing page navigation: Enter moves on from a single-line answer,
 * a blocked page points at the fields to fix, labels name their controls, and
 * a failed submit is shown beside the Submit button.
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
  TextAreaField,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormResponseContext, type FormResponseContextValue, PageRenderer, useFormResponseStore } from '@dculus/ui';

const optional = () => new FillableFormFieldValidation(false);
const required = () => new FillableFormFieldValidation(true);

const pages: FormPage[] = [
  {
    id: 'p-1',
    title: 'About you',
    order: 0,
    fields: [
      new TextInputField('name', 'Your name', '', '', 'As on your ID', '', required()),
      new TextAreaField('bio', 'Bio', '', '', '', '', optional()),
    ],
  },
  {
    id: 'p-2',
    title: 'Contact',
    order: 1,
    fields: [new TextInputField('city', 'City', '', '', '', '', optional())],
  },
];

const renderForm = (overrides: Partial<FormResponseContextValue> = {}) => {
  const onFormSubmit = vi.fn(() => Promise.resolve());
  const utils = render(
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
        ...overrides,
      }}
    >
      <PageRenderer pages={pages} />
    </FormResponseContext.Provider>
  );
  return { ...utils, onFormSubmit };
};

const pageIndex = () => screen.getByTestId('viewer-page').getAttribute('data-page-index');

describe('page navigation', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  it('links each label to its control, with the hint as its description', () => {
    renderForm();
    const name = screen.getByLabelText(/Your name/);
    expect(name).toHaveAttribute('id', 'name');
    expect(name).toHaveAttribute('aria-required', 'true');
    expect(name).toHaveAttribute('aria-describedby', 'name-hint');
    expect(screen.getByLabelText('Bio').tagName).toBe('TEXTAREA');
  });

  it('moves to the next page and focuses it, named with its position and title, when Enter is pressed in a text answer', async () => {
    renderForm();
    const name = screen.getByLabelText(/Your name/);
    fireEvent.change(name, { target: { value: 'Ada' } });

    await act(async () => {
      fireEvent.keyDown(name, { key: 'Enter' });
    });

    await waitFor(() => expect(pageIndex()).toBe('1'));
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Page 2 of 2: Contact' }));
  });

  it('commits the answer by blurring it before moving on', async () => {
    renderForm();
    const name = screen.getByLabelText(/Your name/);
    fireEvent.change(name, { target: { value: 'Ada' } });
    const onBlur = vi.fn();
    name.addEventListener('blur', onBlur);
    name.focus();

    await act(async () => {
      fireEvent.keyDown(name, { key: 'Enter' });
    });

    expect(onBlur).toHaveBeenCalled();
  });

  it('keeps Enter for new lines in a long answer', async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: 'Ada' } });

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('Bio'), { key: 'Enter' });
    });

    expect(pageIndex()).toBe('0');
  });

  it('names the field to fix and focuses it when the page cannot be left', async () => {
    renderForm();

    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });

    const summary = await screen.findByTestId('validation-error-summary');
    const link = screen.getByTestId('validation-error-link');
    expect(summary).toContainElement(link);
    expect(link).toHaveTextContent('Your name');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Your name/)));
    expect(screen.getByLabelText(/Your name/)).toHaveAttribute('aria-invalid', 'true');
    expect(pageIndex()).toBe('0');
  });

  it('submits from the last page on Enter', async () => {
    useFormResponseStore.getState().setPageResponses('p-1', { name: 'Ada' });
    const { onFormSubmit } = renderForm();

    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    await waitFor(() => expect(pageIndex()).toBe('1'));

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('City'), { key: 'Enter' });
    });

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
  });

  it('shows a failed submit beside the Submit button and lets it be dismissed', () => {
    const onDismissSubmitError = vi.fn();
    renderForm({ submitError: 'Request timed out.', onDismissSubmitError });

    expect(screen.getByTestId('viewer-submit-error')).toHaveTextContent('Request timed out.');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismissSubmitError).toHaveBeenCalledTimes(1);
  });
});
