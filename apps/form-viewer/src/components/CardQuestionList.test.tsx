/**
 * Card mode question list (`layout.cards.showQuestionList`): hidden by default, lists the
 * visible questions, never lets a respondent jump past an unanswered required card.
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
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  type ConditionalRule,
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

const text = (id: string, label: string, isRequired = false) =>
  new TextInputField(id, label, '', '', '', '', new FillableFormFieldValidation(isRequired));
const radio = (id: string, label: string, options: string[]) =>
  new RadioField(id, label, '', '', '', new FillableFormFieldValidation(false), options);

const hideGamma: ConditionalRule = {
  id: 'r',
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId: 'a', operator: 'equals', value: 'Hide' }],
  actions: [{ type: 'hideField', fieldIds: ['c'] }],
};

const schemaWith = (cards?: unknown, conditions?: ConditionalRule[]): FormSchema => ({
  pages: [
    {
      id: 'p1',
      title: 'p1',
      order: 0,
      fields: [
        radio('a', 'Choice', ['Hide', 'Keep']),
        text('b', '<p>Beta <strong>name</strong></p>', true),
        text('c', 'Gamma'),
        text('d', 'Delta'),
      ],
    } as FormPage,
  ],
  layout: { theme: 'light', spacing: 'normal', code: 'L9', pageMode: 'cards', ...(cards === undefined ? {} : { cards }) } as unknown as FormLayout,
  isShuffleEnabled: false,
  conditions,
});

const renderForm = (cards?: unknown, conditions?: ConditionalRule[]) =>
  render(
    <FormRenderer
      formSchema={schemaWith(cards, conditions)}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      screenOverride="pages"
      onFormSubmit={() => Promise.resolve()}
      onPageChange={vi.fn()}
    />
  );

const stepKey = () => screen.getByTestId('viewer-card').getAttribute('data-step-key');
const openList = async () => {
  await userEvent.click(screen.getByTestId('viewer-question-list-button'));
  return screen.getByTestId('viewer-question-list');
};
const items = () => screen.getAllByTestId('viewer-question-list-item');

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('layout.cards: showQuestionList', () => {
  it('is hidden by default and when false', () => {
    const view = renderForm();
    expect(screen.queryByTestId('viewer-question-list-button')).not.toBeInTheDocument();
    view.unmount();
    renderForm({ showQuestionList: false });
    expect(screen.queryByTestId('viewer-question-list-button')).not.toBeInTheDocument();
  });

  it('lists visible questions in order, as plain text with numbers', async () => {
    renderForm({ showQuestionList: true });
    const button = screen.getByRole('button', { name: 'Questions' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await openList();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(items().map((item) => item.textContent)).toEqual(['1Choice', '2Beta name', '3Gamma', '4Delta']);
  });

  it('omits numbers when question numbers are off and questions hidden by logic', async () => {
    renderForm({ showQuestionList: true, showQuestionNumbers: false }, [hideGamma]);
    await userEvent.click(screen.getByRole('radio', { name: 'Hide' }));
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
    await openList();
    expect(items().map((item) => item.textContent)).toEqual(['ChoiceAnswered', 'Beta name', 'Delta']);
  });

  it('marks answered questions', async () => {
    useFormResponseStore.getState().mergePageResponses('p1', { a: 'Keep' });
    renderForm({ showQuestionList: true, autoAdvance: false });
    await openList();
    expect(items()[0]).toHaveTextContent('Answered');
    expect(items()[1]).not.toHaveTextContent('Answered');
  });

  it('cannot jump past an unanswered required card, but can reach it', async () => {
    renderForm({ showQuestionList: true });
    await openList();
    const [, beta, gamma, delta] = items();
    expect(beta).not.toHaveAttribute('aria-disabled');
    expect(gamma).toHaveAttribute('aria-disabled', 'true');
    expect(gamma).toHaveAttribute('title');
    expect(delta).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(gamma);
    expect(stepKey()).toBe('p1::a');
    expect(screen.getByTestId('viewer-question-list')).toBeInTheDocument();
  });

  it('jumps forward once the required card is answered, then back, and closes', async () => {
    useFormResponseStore.getState().mergePageResponses('p1', { b: 'Ada' });
    renderForm({ showQuestionList: true });
    await openList();
    expect(items()[3]).not.toHaveAttribute('aria-disabled');
    await userEvent.click(items()[3]);
    await waitFor(() => expect(stepKey()).toBe('p1::d'));
    expect(screen.queryByTestId('viewer-question-list')).not.toBeInTheDocument();
    await openList();
    expect(items()[3]).toHaveAttribute('aria-current', 'step');
    await userEvent.click(items()[0]);
    await waitFor(() => expect(stepKey()).toBe('p1::a'));
  });

  it('focuses into the panel, closes on Escape and returns focus to the button', async () => {
    renderForm({ showQuestionList: true });
    const button = screen.getByTestId('viewer-question-list-button');
    await openList();
    await waitFor(() => expect(items()[0]).toHaveFocus());
    fireEvent.keyDown(items()[0], { key: 'Escape' });
    expect(screen.queryByTestId('viewer-question-list')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('opening the list cancels a pending auto-advance', async () => {
    renderForm({ showQuestionList: true });
    const first = stepKey();
    await userEvent.click(screen.getByRole('radio', { name: /Keep/ }));
    await userEvent.click(screen.getByTestId('viewer-question-list-button'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(stepKey()).toBe(first);
    expect(screen.getByTestId('viewer-question-list')).toBeInTheDocument();
  });

  it('does not fire option hotkeys while open', async () => {
    renderForm({ showQuestionList: true });
    await openList();
    await act(async () => {
      fireEvent.keyDown(items()[0], { key: 'a' });
    });
    expect(useFormResponseStore.getState().getFieldValue('p1', 'a')).toBeFalsy();
  });
});
