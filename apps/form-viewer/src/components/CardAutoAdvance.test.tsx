/**
 * Card mode choice shortcuts (docs/card-forms-strategy.md §3.3): auto-advance after a pointer
 * click or hotkey, hotkeys, and option badges.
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

import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  type ConditionalRule,
  type FormLayout,
  type FormPage,
  type FormSchema,
  FillableFormFieldValidation,
  CheckboxField,
  CheckboxFieldValidation,
  ImageChoiceField,
  RadioField,
  RatingField,
  YesNoField,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormRenderer, useFormResponseStore } from '@dculus/ui';
import { axeFindings, describeFindings } from '../test/axe';

vi.setConfig({ testTimeout: 30_000 });

const optional = () => new FillableFormFieldValidation(false);
const required = () => new FillableFormFieldValidation(true);

const text = (id: string, label: string, isRequired = false) =>
  new TextInputField(id, label, '', '', '', '', isRequired ? required() : optional());
const radio = (id: string, label: string, options: string[]) =>
  new RadioField(id, label, '', '', '', optional(), options);

const cardsLayout = { theme: 'light', spacing: 'normal', code: 'L9', pageMode: 'cards' } as unknown as FormLayout;
const classicLayout = { theme: 'light', spacing: 'normal', code: 'L9' } as unknown as FormLayout;

const page = (id: string, order: number, fields: FormPage['fields'], title = id): FormPage => ({ id, title, order, fields });

const schemaOf = (pages: FormPage[], conditions?: ConditionalRule[], layout = cardsLayout): FormSchema => ({
  pages,
  layout,
  isShuffleEnabled: false,
  conditions,
});

interface RenderOptions {
  mode?: RendererMode;
  initialPageId?: string;
}

const renderForm = (schema: FormSchema, options: RenderOptions = {}) => {
  const onFormSubmit = vi.fn(() => Promise.resolve());
  const onPageChange = vi.fn();
  const utils = render(
    <FormRenderer
      formSchema={schema}
      formId="form-1"
      mode={options.mode ?? RendererMode.SUBMISSION}
      screenOverride="pages"
      onFormSubmit={onFormSubmit}
      onPageChange={onPageChange}
      initialPageId={options.initialPageId}
    />
  );
  return { ...utils, onFormSubmit, onPageChange };
};

const stepKey = () => screen.getByTestId('viewer-card').getAttribute('data-step-key');

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});


const checkbox = (id: string, label: string, options: string[]) =>
  new CheckboxField(id, label, [], '', '', '', new CheckboxFieldValidation(false), options);
const twoQuestions = (first: FormPage['fields'][number]) =>
  schemaOf([page('p1', 0, [first, text('b', 'Beta')])]);

const ADVANCE_MS = 450;
const sleep = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe('CardRenderer: auto-advance', () => {
  it('a pointer click on a radio advances after 450 ms', async () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    expect(stepKey()).toBe('p1::a');
    await sleep(200);
    expect(stepKey()).toBe('p1::a');
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
    expect(useFormResponseStore.getState().getFieldValue('p1', 'a')).toBe('Red');
  });

  it('a new change cancels the pending advance', async () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await sleep(300);
    await userEvent.click(screen.getByRole('radio', { name: 'Green' }));
    await sleep(300);
    expect(stepKey()).toBe('p1::a');
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
  });

  it('an arrow-key selection never advances', async () => {
    renderForm(twoQuestions(new RatingField('a', 'Score', '', '', '', '', optional())));
    screen.getByRole('radio', { name: /^1 of 5/ }).focus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(useFormResponseStore.getState().getFieldValue('p1', 'a')).toBe(2));
    await sleep(ADVANCE_MS + 400);
    expect(stepKey()).toBe('p1::a');
  });

  it('a restored value never advances', async () => {
    useFormResponseStore.getState().setFieldValue('p1', 'a', 'Green');
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    await sleep(ADVANCE_MS + 400);
    expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked();
    expect(stepKey()).toBe('p1::a');
  });

  it('the last card does not advance', async () => {
    const { onFormSubmit } = renderForm(schemaOf([page('p1', 0, [radio('a', 'Colour', ['Red', 'Green'])])]));
    await userEvent.click(screen.getByRole('radio', { name: 'Red' }));
    await sleep(ADVANCE_MS + 400);
    expect(onFormSubmit).not.toHaveBeenCalled();
    expect(stepKey()).toBe('p1::a');
  });

  it('yes/no and rating advance on click', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [
          new YesNoField('y', 'Happy?', '', '', '', '', optional()),
          new RatingField('r', 'Score', '', '', '', '', optional()),
          text('t', 'Name'),
        ]),
      ])
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    await waitFor(() => expect(stepKey()).toBe('p1::r'), { timeout: 2000 });
    await userEvent.click(screen.getByRole('radio', { name: /^3 of 5/ }));
    await waitFor(() => expect(stepKey()).toBe('p1::t'), { timeout: 2000 });
  });
});

describe('CardRenderer: hotkeys', () => {
  it('B selects the second option and advances', async () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green', 'Blue'])));
    await userEvent.keyboard('b');
    expect(screen.getByRole('radio', { name: 'Green' })).toBeChecked();
    await waitFor(() => expect(stepKey()).toBe('p1::b'), { timeout: 2000 });
    expect(useFormResponseStore.getState().getFieldValue('p1', 'a')).toBe('Green');
  });

  it('Y and N answer a yes/no, a digit answers a rating', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [
          new YesNoField('y', 'Happy?', '', '', '', '', optional()),
          new RatingField('r', 'Score', '', '', '', '', optional()),
          text('t', 'Name'),
        ]),
      ])
    );
    await userEvent.keyboard('n');
    expect(useFormResponseStore.getState().getFieldValue('p1', 'y')).toBe('no');
    await waitFor(() => expect(stepKey()).toBe('p1::r'), { timeout: 2000 });
    await userEvent.keyboard('4');
    expect(useFormResponseStore.getState().getFieldValue('p1', 'r')).toBe(4);
  });

  it('0 picks zero on an NPS (0-10) scale and ten on a 1-10 scale', async () => {
    const nps = renderForm(
      twoQuestions(new RatingField('r', 'Recommend?', '', '', '', '', optional(), 'scale', 0, 10))
    );
    await userEvent.keyboard('0');
    expect(useFormResponseStore.getState().getFieldValue('p1', 'r')).toBe(0);
    nps.unmount();
    useFormResponseStore.getState().clearAllResponses();
    renderForm(twoQuestions(new RatingField('r', 'Score', '', '', '', '', optional(), 'scale', 1, 10)));
    await userEvent.keyboard('0');
    expect(useFormResponseStore.getState().getFieldValue('p1', 'r')).toBe(10);
  });

  it('ignores keys aimed at something outside the card', async () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    await userEvent.keyboard('b');
    expect(screen.getByRole('radio', { name: 'Green' })).not.toBeChecked();
    outside.remove();
  });

  it('a multi-select image choice hotkey toggles like a checkbox', async () => {
    const images = new ImageChoiceField('a', 'Pick', '', '', '', optional(), ['One', 'Two'], [], true);
    renderForm(twoQuestions(images));
    await userEvent.keyboard('a');
    expect(screen.getByRole('checkbox', { name: /One/ })).toBeChecked();
    await userEvent.keyboard('a');
    expect(screen.getByRole('checkbox', { name: /One/ })).not.toBeChecked();
  });

  it('does not fire with a modifier held', async () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    await userEvent.keyboard('{Control>}b{/Control}');
    expect(screen.getByRole('radio', { name: 'Green' })).not.toBeChecked();
  });

  it('a hotkey typed into a text control on the card does not select', async () => {
    renderForm(
      schemaOf([page('p1', 0, [text('t', 'Name'), radio('a', 'Colour', ['Red', 'Green'])])])
    );
    const input = screen.getByLabelText('Name');
    input.focus();
    await userEvent.keyboard('b');
    expect(input).toHaveValue('b');
    expect(stepKey()).toBe('p1::t');
  });

  it('a checkbox hotkey toggles without advancing', async () => {
    renderForm(twoQuestions(checkbox('a', 'Pick', ['One', 'Two'])));
    await userEvent.keyboard('b');
    expect(screen.getByRole('checkbox', { name: 'Two' })).toBeChecked();
    await userEvent.keyboard('b');
    expect(screen.getByRole('checkbox', { name: 'Two' })).not.toBeChecked();
    await userEvent.keyboard('a');
    await sleep(ADVANCE_MS + 400);
    expect(screen.getByRole('checkbox', { name: 'One' })).toBeChecked();
    expect(stepKey()).toBe('p1::a');
  });
});

describe('CardRenderer: option badges', () => {
  it('shows aria-hidden letters in card mode without changing option names', () => {
    renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    const badges = screen.getAllByTestId('option-badge');
    expect(badges.map((badge) => badge.textContent)).toEqual(['A', 'B']);
    for (const badge of badges) expect(badge).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('radio', { name: 'Red' })).toBeInTheDocument();
  });

  it('shows none in classic mode', () => {
    renderForm(schemaOf([page('p1', 0, [radio('a', 'Colour', ['Red', 'Green'])])], undefined, classicLayout));
    expect(screen.queryAllByTestId('option-badge')).toHaveLength(0);
  });

  it('has no axe violations with badges', async () => {
    const { container } = renderForm(twoQuestions(radio('a', 'Colour', ['Red', 'Green'])));
    const findings = await axeFindings(container);
    expect(findings, describeFindings(findings)).toEqual([]);
  });
});
