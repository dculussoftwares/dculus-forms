/**
 * Card mode ("one question per screen", docs/card-forms-strategy.md §3) rendered through
 * FormRenderer, so the dispatch, the shared flow core and the submit gate are all exercised.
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
  type ConditionalRule,
  type FormLayout,
  type FormPage,
  type FormSchema,
  FillableFormFieldValidation,
  GridField,
  HiddenField,
  RadioField,
  RichTextFormField,
  TextAreaField,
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
const area = (id: string, label: string) => new TextAreaField(id, label, '', '', '', '', optional());
const inGrid = <T extends object>(field: T, gridColumn: number): T => Object.assign(field, { gridId: 'g1', gridColumn });

const cardsLayout = { theme: 'light', spacing: 'normal', code: 'L9', pageMode: 'cards' } as unknown as FormLayout;
const classicLayout = { theme: 'light', spacing: 'normal', code: 'L9' } as unknown as FormLayout;

const page = (id: string, order: number, fields: FormPage['fields'], title = id): FormPage => ({ id, title, order, fields });

const rule = (
  id: string,
  term: { fieldId: string; value: string },
  actions: ConditionalRule['actions']
): ConditionalRule => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId: term.fieldId, operator: 'equals', value: term.value }],
  actions,
});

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
const progressText = () => screen.getByTestId('viewer-card-progress').textContent;
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (testId: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId));
  });
};
const next = () => click('viewer-next-button');
const prev = () => click('viewer-prev-button');
const submit = () => click('viewer-submit-button');
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const pressEnter = async (element: Element, init: KeyboardEventInit = {}) => {
  await act(async () => {
    fireEvent.keyDown(element, { key: 'Enter', ...init });
  });
};

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('CardRenderer: steps', () => {
  it('shows one question per card, with progress and no page chrome', async () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha'), text('b', 'Beta')]), page('p2', 1, [text('c', 'Gamma')])]));
    expect(screen.getByLabelText('Alpha')).toBeInTheDocument();
    expect(screen.queryByLabelText('Beta')).toBeNull();
    expect(progressText()).toContain('1 of 3');
    expect(screen.getByTestId('viewer-card-number').textContent).toContain('1');
    expect(screen.getByTestId('viewer-card-section').textContent).toBe('p1');
    expect(screen.queryByTestId('viewer-page')).toBeNull();

    await next();
    await waitFor(() => expect(screen.getByLabelText('Beta')).toBeInTheDocument());
    expect(progressText()).toContain('2 of 3');
    await next();
    await waitFor(() => expect(screen.getByLabelText('Gamma')).toBeInTheDocument());
    expect(screen.getByTestId('viewer-submit-button')).toHaveTextContent('Submit');
    expect(screen.queryByTestId('viewer-next-button')).toBeNull();
  });

  it('a grid and its children are one card', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [
          new GridField('g1', [50, 50]),
          inGrid(text('first', 'First name'), 0),
          inGrid(text('last', 'Last name'), 1),
          text('after', 'After'),
        ]),
      ])
    );
    expect(screen.getByLabelText('First name')).toBeInTheDocument();
    expect(screen.getByLabelText('Last name')).toBeInTheDocument();
    expect(screen.queryByLabelText('After')).toBeNull();
    expect(progressText()).toContain('1 of 2');
  });

  it('rich text before a question is shown with it; trailing rich text is a Continue statement', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [new RichTextFormField('intro', '{"root":{"children":[]}}'), text('a', 'Alpha'), new RichTextFormField('outro', '{"root":{"children":[]}}')]),
      ])
    );
    expect(stepKey()).toBe('p1::a');
    expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Skip');
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::outro'));
    expect(screen.getByTestId('viewer-submit-button')).toBeInTheDocument();
    expect(progressText()).toContain('1 of 1');
  });

  it('statement card in the middle shows Continue', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [text('a', 'Alpha'), new RichTextFormField('mid', '{"root":{"children":[]}}')]),
        page('p2', 1, [text('b', 'Beta')]),
      ])
    );
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::mid'));
    expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Continue');
  });

  it('labels the action Skip while an optional answer is empty and Next once answered or required', async () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha'), text('b', 'Beta', true), text('c', 'Gamma')])]));
    expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Skip');
    type('Alpha', 'x');
    await waitFor(() => expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Next'));
    await next();
    await waitFor(() => expect(screen.getByLabelText(/Beta/)).toBeInTheDocument());
    expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Next');
  });

  it('reports step keys through onPageChange', async () => {
    const { onPageChange } = renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha'), text('b', 'Beta')])]));
    expect(onPageChange).toHaveBeenLastCalledWith('p1::a');
    await next();
    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p1::b'));
  });

  it('opens at a page id (its first card) or at a step key', () => {
    const pages = [page('p1', 0, [text('a', 'Alpha')]), page('p2', 1, [text('b', 'Beta'), text('c', 'Gamma')])];
    const first = renderForm(schemaOf(pages), { initialPageId: 'p2' });
    expect(stepKey()).toBe('p2::b');
    first.unmount();
    renderForm(schemaOf(pages), { initialPageId: 'p2::c' });
    expect(stepKey()).toBe('p2::c');
  });

  it('opening at a card that logic hides lands on the nearest earlier visible card, not the first', () => {
    // `c` is shown only after `a` is answered "show", so it starts hidden (e.g. a preview deep-link)
    const pages = [page('p1', 0, [text('a', 'Alpha')]), page('p2', 1, [text('b', 'Beta'), text('c', 'Gamma')])];
    const conditions = [rule('r', { fieldId: 'a', value: 'show' }, [{ type: 'showField', fieldIds: ['c'] }])];
    renderForm(schemaOf(pages, conditions), { initialPageId: 'p2::c' });
    expect(stepKey()).toBe('p2::b');
  });
});

describe('CardRenderer: logic', () => {
  it('a revealed question appears as a later card', async () => {
    renderForm(
      schemaOf(
        [page('p1', 0, [radio('choice', 'Choice', ['yes', 'no']), text('extra', 'Extra'), text('last', 'Last')])],
        [rule('r', { fieldId: 'choice', value: 'no' }, [{ type: 'hideField', fieldIds: ['extra'] }])]
      )
    );
    expect(progressText()).toContain('1 of 3');
    pick('no');
    await waitFor(() => expect(progressText()).toContain('1 of 2'));
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::last'));
  });

  it('hiding the current card lands on the nearest previous one', async () => {
    renderForm(
      schemaOf(
        [page('p1', 0, [radio('choice', 'Choice', ['yes', 'no']), text('later', 'Later')])],
        [rule('r', { fieldId: 'choice', value: 'hide', }, [{ type: 'hideField', fieldIds: ['later'] }])]
      )
    );
    pick('yes');
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::later'));
    // Answering on the previous card can't be done from here; the flow core handles removal directly
    expect(screen.getByLabelText('Later')).toBeInTheDocument();
  });

  it('skipToPage drops the pages in between', async () => {
    const { onPageChange } = renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['skip', 'normal'])]),
          page('p2', 1, [text('a', 'A', true)]),
          page('p3', 2, [text('b', 'B', true)]),
          page('p4', 3, [text('c', 'C')]),
        ],
        [rule('r-skip', { fieldId: 'choice', value: 'skip' }, [{ type: 'skipToPage', pageId: 'p4' }])]
      )
    );
    pick('skip');
    await waitFor(() => expect(progressText()).toContain('1 of 2'));
    await next();
    await waitFor(() => expect(screen.getByLabelText('C')).toBeInTheDocument());
    expect(onPageChange).not.toHaveBeenCalledWith('p2::a');
  });
});

describe('CardRenderer: skipToField', () => {
  it('jumps straight to the target card across pages and skips the questions between', async () => {
    const { onPageChange } = renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['skip', 'normal']), text('a', 'A', true)]),
          page('p2', 1, [text('b', 'B', true)]),
          page('p3', 2, [text('c', 'C', true), text('d', 'D')]),
        ],
        [rule('r-skip', { fieldId: 'choice', value: 'skip' }, [{ type: 'skipToField', fieldId: 'd' }])]
      )
    );
    expect(progressText()).toContain('1 of 5');
    pick('skip');
    await waitFor(() => expect(progressText()).toContain('1 of 2'));
    await next();
    await waitFor(() => expect(stepKey()).toBe('p3::d'));
    expect(screen.getByLabelText('D')).toBeInTheDocument();
    expect(onPageChange).not.toHaveBeenCalledWith('p1::a');
    expect(onPageChange).not.toHaveBeenCalledWith('p2::b');
  });
});

describe('CardRenderer: keyboard', () => {
  it('Enter in a single-line input advances', async () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha'), text('b', 'Beta')])]));
    await pressEnter(screen.getByLabelText('Alpha'));
    await waitFor(() => expect(stepKey()).toBe('p1::b'));
  });

  it('Enter in a textarea stays a newline, Ctrl+Enter advances', async () => {
    renderForm(schemaOf([page('p1', 0, [area('a', 'Story'), text('b', 'Beta')])]));
    await pressEnter(screen.getByLabelText('Story'));
    expect(stepKey()).toBe('p1::a');
    await pressEnter(screen.getByLabelText('Story'), { ctrlKey: true });
    await waitFor(() => expect(stepKey()).toBe('p1::b'));
  });
});

describe('CardRenderer: answers and submit', () => {
  it('Prev keeps answers and Next validates the current card only', async () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha', true), text('b', 'Beta', true)])]));
    await next();
    // A failed Next shows inline errors one field at a time and holds the lock until it is done
    await waitFor(() => expect(screen.getByTestId('viewer-next-button')).not.toBeDisabled());
    expect(stepKey()).toBe('p1::a');
    expect(document.getElementById('a-error')).not.toBeNull();
    expect(screen.queryByTestId('validation-error-summary')).toBeNull();
    type(/Alpha/, 'one');
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::b'));
    await prev();
    await waitFor(() => expect(stepKey()).toBe('p1::a'));
    expect(screen.getByLabelText(/Alpha/)).toHaveValue('one');
  });

  it('answers to different cards of the same page are all submitted, with hidden-type values', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf([
        page('p1', 0, [text('a', 'Alpha'), new HiddenField('src', 'Src', 'utm', '', '', '', optional(), 'src'), text('b', 'Beta')]),
      ])
    );
    type('Alpha', 'one');
    await next();
    await waitFor(() => expect(screen.getByLabelText('Beta')).toBeInTheDocument());
    type('Beta', 'two');
    await submit();
    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    const [, data] = onFormSubmit.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(data).toMatchObject({ a: 'one', b: 'two' });
    expect('src' in data).toBe(true);
  });

  it('a card opened mid-page still submits the defaults of the questions before it', async () => {
    const seeded = new TextInputField('a', 'Alpha', 'seed', '', '', '', optional());
    const { onFormSubmit } = renderForm(schemaOf([page('p1', 0, [seeded, text('b', 'Beta')])]), {
      initialPageId: 'p1::b',
    });
    expect(stepKey()).toBe('p1::b');
    type('Beta', 'two');
    await submit();
    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    const [, data] = onFormSubmit.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(data).toMatchObject({ a: 'seed', b: 'two' });
  });

  it('a required question revealed by a hidden default cannot be skipped', async () => {
    // `gate` sits alone on p2, so it has no card and is only seeded on submit; its
    // default reveals the required `early`, which the sweep must then send the respondent to
    const gate = new HiddenField('gate', 'Gate', 'yes', '', '', '', optional(), 'gate');
    const { onFormSubmit } = renderForm(
      schemaOf(
        [page('p1', 0, [text('early', 'Early', true), text('later', 'Later')]), page('p2', 1, [gate])],
        [rule('r', { fieldId: 'gate', value: 'yes' }, [{ type: 'showField', fieldIds: ['early'] }])]
      )
    );
    expect(stepKey()).toBe('p1::later');
    await submit();
    await waitFor(() => expect(stepKey()).toBe('p1::early'));
    expect(onFormSubmit).not.toHaveBeenCalled();
  });

  it('submits the same payload as classic mode for the same answers', async () => {
    const build = (layout: FormLayout) =>
      schemaOf(
        [
          page('p1', 0, [text('a', 'Alpha'), radio('r', 'Pick', ['x', 'y'])]),
          page('p2', 1, [text('c', 'Gamma'), new HiddenField('src', 'Src', 'utm', '', '', '', optional(), 'src')]),
        ],
        undefined,
        layout
      );
    const answer = async (cards: boolean) => {
      type('Alpha', 'one');
      if (cards) await next();
      else await next();
      await waitFor(() => expect(screen.getByRole('radio', { name: 'y' })).toBeInTheDocument());
      pick('y');
      await next();
      await waitFor(() => expect(screen.getByLabelText('Gamma')).toBeInTheDocument());
      type('Gamma', 'three');
      await submit();
    };

    const classic = renderForm(build(classicLayout));
    // Classic shows the whole first page at once
    type('Alpha', 'one');
    pick('y');
    await next();
    await waitFor(() => expect(screen.getByLabelText('Gamma')).toBeInTheDocument());
    type('Gamma', 'three');
    await submit();
    await waitFor(() => expect(classic.onFormSubmit).toHaveBeenCalled());
    const classicPayload = classic.onFormSubmit.mock.calls[0] as unknown[];
    classic.unmount();
    useFormResponseStore.getState().clearAllResponses();

    const cards = renderForm(build(cardsLayout));
    await answer(true);
    await waitFor(() => expect(cards.onFormSubmit).toHaveBeenCalled());
    expect(cards.onFormSubmit.mock.calls[0]).toEqual(classicPayload);
  });

  it('submit jumps back to an earlier skipped question that a later answer made required', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf(
        [page('p1', 0, [text('early', 'Early'), radio('gate', 'Gate', ['open', 'closed'])])],
        [rule('r', { fieldId: 'gate', value: 'open' }, [{ type: 'requireField', fieldIds: ['early'] }])]
      )
    );
    await next(); // skip Early
    await waitFor(() => expect(stepKey()).toBe('p1::gate'));
    pick('open');
    await submit();
    await waitFor(() => expect(stepKey()).toBe('p1::early'));
    expect(onFormSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(document.getElementById('early-error')).not.toBeNull());
    type(/Early/, 'ok');
    await next();
    await waitFor(() => expect(stepKey()).toBe('p1::gate'));
    await submit();
    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
  });
});

describe('CardRenderer: dispatch', () => {
  it('EDIT mode keeps the classic renderer', () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha'), text('b', 'Beta')])]), { mode: RendererMode.EDIT });
    expect(screen.queryByTestId('viewer-card')).toBeNull();
    expect(screen.getByTestId('viewer-page')).toBeInTheDocument();
  });

  it('a form without pageMode renders classic', () => {
    renderForm(schemaOf([page('p1', 0, [text('a', 'Alpha')])], undefined, classicLayout));
    expect(screen.queryByTestId('viewer-card')).toBeNull();
  });
});

describe('CardRenderer: accessibility', () => {
  it('has no axe violations on a card', async () => {
    const { container } = renderForm(
      schemaOf([page('p1', 0, [text('a', 'Full name', true), text('b', 'Beta')], 'About you')])
    );
    const findings = await axeFindings(container);
    expect(findings, describeFindings(findings)).toEqual([]);
  });
});
