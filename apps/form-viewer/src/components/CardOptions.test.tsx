/**
 * Card mode owner options (`layout.cards`): autoAdvance, showQuestionNumbers, progressStyle.
 * Absent options behave exactly as before (covered by the other card suites).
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

import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  type CardOptions,
  type FormLayout,
  type FormPage,
  type FormSchema,
  FillableFormFieldValidation,
  RadioField,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormRenderer, useFormResponseStore } from '@dculus/ui';

vi.setConfig({ testTimeout: 30_000 });

const optional = () => new FillableFormFieldValidation(false);
const text = (id: string, label: string) => new TextInputField(id, label, '', '', '', '', optional());
const radio = (id: string, label: string, options: string[]) =>
  new RadioField(id, label, '', '', '', optional(), options);

const schemaWith = (cards?: unknown): FormSchema => ({
  pages: [
    {
      id: 'p1',
      title: 'p1',
      order: 0,
      fields: [radio('a', 'Colour', ['Red', 'Green']), text('b', 'Beta'), text('c', 'Gamma')],
    } as FormPage,
  ],
  layout: { theme: 'light', spacing: 'normal', code: 'L9', pageMode: 'cards', ...(cards === undefined ? {} : { cards }) } as unknown as FormLayout,
  isShuffleEnabled: false,
});

const renderForm = (cards?: CardOptions | unknown) =>
  render(
    <FormRenderer
      formSchema={schemaWith(cards)}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      screenOverride="pages"
      onFormSubmit={() => Promise.resolve()}
      onPageChange={vi.fn()}
    />
  );

const stepKey = () => screen.getByTestId('viewer-card').getAttribute('data-step-key');
const sleep = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('layout.cards: autoAdvance', () => {
  it('false stops auto-advance on click', async () => {
    renderForm({ autoAdvance: false });
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await sleep(1000);
    expect(stepKey()).toBe('p1::a');
    expect(useFormResponseStore.getState().getFieldValue('p1', 'a')).toBe('Red');
  });

  it('false still lets hotkeys select, without advancing', async () => {
    renderForm({ autoAdvance: false });
    await userEvent.keyboard('b');
    expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked();
    await sleep(1000);
    expect(stepKey()).toBe('p1::a');
  });

  it('true and absent keep advancing', async () => {
    const view = renderForm({ autoAdvance: true });
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
    view.unmount();
    useFormResponseStore.getState().clearAllResponses();
    renderForm();
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
  });

  it('garbage options fall back to the defaults', async () => {
    renderForm({ autoAdvance: 'no', progressStyle: 'ring' });
    expect(screen.getByTestId('viewer-card-number')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
  });
});

describe('layout.cards: showQuestionNumbers', () => {
  it('shows the number by default and hides it when false', () => {
    const view = renderForm();
    expect(screen.getByTestId('viewer-card-number')).toHaveTextContent('1 →');
    view.unmount();
    renderForm({ showQuestionNumbers: false });
    expect(screen.queryByTestId('viewer-card-number')).not.toBeInTheDocument();
  });
});

describe('layout.cards: progressStyle', () => {
  it('bar (default) shows the bar and "X of Y"', () => {
    renderForm({ progressStyle: 'bar' });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-progress')).toHaveTextContent('1 of 3');
  });

  it('fraction shows only the text', () => {
    renderForm({ progressStyle: 'fraction' });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-progress')).toHaveTextContent('1 of 3');
  });

  it('none hides the bar and text but keeps arrows and the announcer', () => {
    renderForm({ progressStyle: 'none' });
    expect(screen.queryByTestId('viewer-card-progress')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByTestId('viewer-prev-button')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-next-arrow')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-announcer')).toHaveTextContent('Question 1 of 3');
  });
});
