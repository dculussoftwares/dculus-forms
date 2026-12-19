/**
 * Characterization tests for the classic paged renderer (PageRenderer, reached
 * through FormRenderer). They pin what it does TODAY so the navigation-core
 * refactor in docs/card-forms-strategy.md can be proven behaviour-preserving.
 * Where current behaviour looks questionable the test says so ("pinned").
 * Do not "fix" an assertion here without deciding the behaviour change is intended.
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
  HiddenField,
  RadioField,
  TextAreaField,
  TextInputField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormRenderer, useFormResponseStore } from '@dculus/ui';

const optional = () => new FillableFormFieldValidation(false);
const required = () => new FillableFormFieldValidation(true);

const text = (id: string, label: string, isRequired = false) =>
  new TextInputField(id, label, '', '', '', '', isRequired ? required() : optional());
const radio = (id: string, label: string, options: string[]) =>
  new RadioField(id, label, '', '', '', optional(), options);

const layout = { theme: 'light', spacing: 'normal', code: 'L9' } as unknown as FormLayout;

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

const page = (id: string, order: number, fields: FormPage['fields'], title = id): FormPage => ({
  id,
  title,
  order,
  fields,
});

const schemaOf = (pages: FormPage[], conditions?: ConditionalRule[]): FormSchema => ({
  pages,
  layout,
  isShuffleEnabled: false,
  conditions,
});

interface RenderOptions {
  onFormSubmit?: (formId: string, data: Record<string, unknown>) => void | Promise<void>;
  onPageChange?: (pageId: string) => void;
  initialPageId?: string;
}

const renderForm = (schema: FormSchema, options: RenderOptions = {}) => {
  const onFormSubmit = options.onFormSubmit ?? vi.fn(() => Promise.resolve());
  const onPageChange = options.onPageChange ?? vi.fn();
  const utils = render(
    <FormRenderer
      formSchema={schema}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      screenOverride="pages"
      onFormSubmit={onFormSubmit}
      onPageChange={onPageChange}
      initialPageId={options.initialPageId}
    />
  );
  return { ...utils, onFormSubmit: onFormSubmit as ReturnType<typeof vi.fn>, onPageChange: onPageChange as ReturnType<typeof vi.fn> };
};

const pageIndex = () => screen.getByTestId('viewer-page').getAttribute('data-page-index');
const indicator = () => screen.getByTestId('viewer-page-indicator').textContent;
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const clickNext = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('viewer-next-button'));
  });
};
const clickPrev = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('viewer-prev-button'));
  });
};
const clickSubmit = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId('viewer-submit-button'));
  });
};
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

const threePages = () =>
  schemaOf([
    page('p1', 0, [text('name', 'Your name', true), new TextAreaField('bio', 'Bio', '', '', '', '', optional())]),
    page('p2', 1, [text('city', 'City')]),
    page('p3', 2, [text('country', 'Country')]),
  ]);

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});

describe('PageRenderer characterization: Next / Prev', () => {
  it('Next validates the current page: a required blank blocks, shows the summary and focuses the field', async () => {
    const { onPageChange } = renderForm(threePages());
    await clickNext();

    const summary = await screen.findByTestId('validation-error-summary');
    expect(summary).toHaveAttribute('role', 'alert');
    expect(summary).toHaveTextContent('Please fix the following errors to continue');
    expect(screen.getByTestId('validation-error-link')).toHaveTextContent('Your name');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Your name/)));
    expect(pageIndex()).toBe('0');
    expect(onPageChange).toHaveBeenCalledTimes(1);
  });

  it('clears the summary on the next attempt once the page is valid, and moves on', async () => {
    renderForm(threePages());
    await clickNext();
    await screen.findByTestId('validation-error-summary');

    type(/Your name/, 'Ada');
    await clickNext();

    await waitFor(() => expect(pageIndex()).toBe('1'));
    expect(screen.queryByTestId('validation-error-summary')).toBeNull();
  });

  it('Prev never validates and keeps answers, even from a page with a required blank', async () => {
    renderForm(
      schemaOf([
        page('p1', 0, [text('name', 'Your name')]),
        page('p2', 1, [text('city', 'City', true)]),
      ])
    );
    type('Your name', 'Ada');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));

    await clickPrev(); // City is required and blank: no validation on the way back
    await waitFor(() => expect(pageIndex()).toBe('0'));
    expect(screen.queryByTestId('validation-error-summary')).toBeNull();
    expect(screen.getByLabelText('Your name')).toHaveValue('Ada');
  });

  it('Prev drops a visible error summary when going back', async () => {
    renderForm(
      schemaOf([page('p1', 0, [text('name', 'Your name')]), page('p2', 1, [text('city', 'City', true)])])
    );
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    await clickSubmit(); // p2 is the last page; City is required
    await screen.findByTestId('validation-error-summary');

    await clickPrev();
    await waitFor(() => expect(pageIndex()).toBe('0'));
    expect(screen.queryByTestId('validation-error-summary')).toBeNull();
  });

  it('Prev is rendered but disabled on the first page, enabled afterwards', async () => {
    renderForm(threePages());
    expect(screen.getByTestId('viewer-prev-button')).toBeDisabled();

    type(/Your name/, 'Ada');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    expect(screen.getByTestId('viewer-prev-button')).toBeEnabled();
  });

  it('shows Next (not Submit) before the last page and Submit (not Next) on it', async () => {
    renderForm(threePages());
    expect(screen.getByTestId('viewer-next-button')).toHaveTextContent('Next');
    expect(screen.queryByTestId('viewer-submit-button')).toBeNull();

    type(/Your name/, 'Ada');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('2'));

    expect(screen.getByTestId('viewer-submit-button')).toHaveTextContent('Submit');
    expect(screen.queryByTestId('viewer-next-button')).toBeNull();
  });
});

describe('PageRenderer characterization: keyboard', () => {
  it('Enter in a single-line input blurs it, then advances', async () => {
    renderForm(threePages());
    const name = screen.getByLabelText(/Your name/);
    type(/Your name/, 'Ada');
    name.focus();
    const onBlur = vi.fn();
    name.addEventListener('blur', onBlur);

    await act(async () => {
      fireEvent.keyDown(name, { key: 'Enter' });
    });

    expect(onBlur).toHaveBeenCalled();
    await waitFor(() => expect(pageIndex()).toBe('1'));
  });

  it('Enter on a blocked page shows the summary instead of advancing', async () => {
    renderForm(threePages());
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/Your name/), { key: 'Enter' });
    });
    await screen.findByTestId('validation-error-summary');
    expect(pageIndex()).toBe('0');
  });

  it('Enter in a textarea does not advance', async () => {
    renderForm(threePages());
    type(/Your name/, 'Ada');
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('Bio'), { key: 'Enter' });
    });
    expect(pageIndex()).toBe('0');
  });

  it('Shift+Enter (and Ctrl/Meta/Alt+Enter) in a single-line input does not advance', async () => {
    renderForm(threePages());
    type(/Your name/, 'Ada');
    const name = screen.getByLabelText(/Your name/);
    for (const modifier of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      await act(async () => {
        fireEvent.keyDown(name, { key: 'Enter', ...modifier });
      });
    }
    expect(pageIndex()).toBe('0');
  });

  it('other keys in a single-line input do not advance', async () => {
    renderForm(threePages());
    type(/Your name/, 'Ada');
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText(/Your name/), { key: 'a' });
    });
    expect(pageIndex()).toBe('0');
  });

  it('Enter on a radio does not advance (it keeps its own behaviour)', async () => {
    renderForm(schemaOf([page('p1', 0, [radio('choice', 'Choice', ['A', 'B'])]), page('p2', 1, [text('x', 'X')])]));
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('radio', { name: 'A' }), { key: 'Enter' });
    });
    expect(pageIndex()).toBe('0');
  });
});

describe('PageRenderer characterization: progress indicator', () => {
  it('shows "Page X of Y" and updates as the user moves', async () => {
    renderForm(threePages());
    expect(indicator()).toBe('Page 1 of 3');
    type(/Your name/, 'Ada');
    await clickNext();
    await waitFor(() => expect(indicator()).toBe('Page 2 of 3'));
    await clickPrev();
    await waitFor(() => expect(indicator()).toBe('Page 1 of 3'));
  });

  it('names the page group with position and title', async () => {
    renderForm(threePages());
    expect(screen.getByRole('group', { name: 'Page 1 of 3: p1' })).toBeInTheDocument();
  });

  it('has no indicator and no group name for a single-page form, and the only page submits directly', () => {
    renderForm(schemaOf([page('p1', 0, [text('name', 'Name')])]));
    expect(screen.queryByTestId('viewer-page-indicator')).toBeNull();
    expect(screen.getByTestId('viewer-page')).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByTestId('viewer-submit-button')).toBeInTheDocument();
    expect(screen.queryByTestId('viewer-next-button')).toBeNull();
    expect(screen.getByTestId('viewer-prev-button')).toBeDisabled();
  });

  it('counts only visible pages, and drops the indicator when one visible page is left', async () => {
    renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['hide', 'show'])]),
          page('p2', 1, [text('a', 'A')]),
          page('p3', 2, [text('b', 'B')]),
        ],
        [
          rule('r-hide', { fieldId: 'choice', value: 'hide' }, [{ type: 'hidePage', pageId: 'p2' }]),
          rule('r-show', { fieldId: 'choice', value: 'show' }, [{ type: 'showPage', pageId: 'p3' }]),
        ]
      )
    );
    expect(indicator()).toBe('Page 1 of 2'); // p3 is hidden until its showPage rule matches
    pick('show');
    await waitFor(() => expect(indicator()).toBe('Page 1 of 3'));
    pick('hide'); // p2 hidden, p3 hidden again
    await waitFor(() => expect(screen.queryByTestId('viewer-page-indicator')).toBeNull());
    expect(screen.getByTestId('viewer-submit-button')).toBeInTheDocument();
  });
});

describe('PageRenderer characterization: conditional logic', () => {
  it('showPage reveals a default-hidden page and hidePage removes one', async () => {
    renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['show', 'hide'])]),
          page('p2', 1, [text('a', 'A')]),
          page('p3', 2, [text('b', 'B')]),
        ],
        [
          rule('r-show', { fieldId: 'choice', value: 'show' }, [{ type: 'showPage', pageId: 'p3' }]),
          rule('r-hide', { fieldId: 'choice', value: 'hide' }, [{ type: 'hidePage', pageId: 'p2' }]),
        ]
      )
    );
    expect(indicator()).toBe('Page 1 of 2'); // p3 default-hidden by its showPage rule

    pick('show');
    await waitFor(() => expect(indicator()).toBe('Page 1 of 3'));

    pick('hide');
    await waitFor(() => expect(screen.queryByTestId('viewer-page-indicator')).toBeNull());
  });

  it('skipToPage hides the intermediate pages so Next lands on the target', async () => {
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
    expect(indicator()).toBe('Page 1 of 4');
    pick('skip');
    await waitFor(() => expect(indicator()).toBe('Page 1 of 2'));
    await clickNext();
    await waitFor(() => expect(screen.getByLabelText('C')).toBeInTheDocument());
    expect(indicator()).toBe('Page 2 of 2');
    expect(onPageChange).toHaveBeenLastCalledWith('p4');
    expect(onPageChange).not.toHaveBeenCalledWith('p2');

    await clickPrev(); // goes back to p1, not to the skipped pages
    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p1'));
  });

  it('skipToField hides the skipped questions on their pages and empty pages entirely', async () => {
    renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['skip', 'normal']), text('a', 'A', true)]),
          page('p2', 1, [text('b', 'B', true)]),
          page('p3', 2, [text('c', 'C', true), text('d', 'D')]),
        ],
        [rule('r-skip', { fieldId: 'choice', value: 'skip' }, [{ type: 'skipToField', fieldId: 'd' }])]
      )
    );
    expect(indicator()).toBe('Page 1 of 3');
    expect(screen.getByLabelText(/^A\b/)).toBeInTheDocument();
    pick('skip');
    // p2 is left empty so it disappears, and A (required) no longer blocks Next
    await waitFor(() => expect(indicator()).toBe('Page 1 of 2'));
    expect(screen.queryByLabelText(/^A\b/)).toBeNull();
    await clickNext();
    await waitFor(() => expect(screen.getByLabelText('D')).toBeInTheDocument());
    expect(screen.queryByLabelText('C')).toBeNull();
    expect(screen.queryByLabelText('B')).toBeNull();
  });

  it('follows the current page by id when an earlier page is hidden from it', async () => {
    const { onPageChange } = renderForm(
      schemaOf(
        [
          page('p1', 0, [text('a', 'A')]),
          page('p2', 1, [text('b', 'B')]),
          page('p3', 2, [radio('toggle', 'Toggle', ['hide-first', 'other'])]),
        ],
        [rule('r-hide-first', { fieldId: 'toggle', value: 'hide-first' }, [{ type: 'hidePage', pageId: 'p1' }])]
      ),
      { initialPageId: 'p3' }
    );
    expect(indicator()).toBe('Page 3 of 3');
    expect(screen.getByRole('radio', { name: 'hide-first' })).toBeInTheDocument();

    pick('hide-first');

    await waitFor(() => expect(indicator()).toBe('Page 2 of 2'));
    expect(pageIndex()).toBe('1');
    expect(screen.getByRole('radio', { name: 'hide-first' })).toBeInTheDocument(); // still on p3
    // Pinned quirk: the index is briefly stale (past the end) before it is reconciled, so the same page id is reported again.
    expect(onPageChange.mock.calls).toEqual([['p3'], ['p3']]);
  });

  it('clamps to the nearest previous visible page when an answer hides the page the user is on', async () => {
    const { onPageChange } = renderForm(
      schemaOf(
        [
          page('p1', 0, [text('a', 'A')]),
          page('p2', 1, [text('b', 'B')]),
          page('p3', 2, [radio('toggle', 'Toggle', ['hide-me', 'other'])]),
        ],
        [rule('r-hide-self', { fieldId: 'toggle', value: 'hide-me' }, [{ type: 'hidePage', pageId: 'p3' }])]
      ),
      { initialPageId: 'p3' }
    );
    expect(indicator()).toBe('Page 3 of 3');

    pick('hide-me');

    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p2'));
    expect(screen.getByLabelText('B')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-page-indicator').textContent).toBe('Page 2 of 2');
  });

  it('steps over a page that holds only hidden-type fields, and still submits their values', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf([
        page('p1', 0, [text('name', 'Name')]),
        page('p-hidden', 1, [new HiddenField('source', 'Source', '', '', '', '', optional(), 'utm_source')]),
        page('p3', 2, [text('city', 'City')]),
      ])
    );
    useFormResponseStore.getState().setPageResponses('p-hidden', { source: 'newsletter' });
    expect(indicator()).toBe('Page 1 of 2');

    type('Name', 'Ada');
    await clickNext();
    await waitFor(() => expect(screen.getByLabelText('City')).toBeInTheDocument());
    expect(indicator()).toBe('Page 2 of 2');
    await clickSubmit();

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    expect(onFormSubmit.mock.calls[0][1]).toMatchObject({ name: 'Ada', source: 'newsletter' });
  });
});

describe('PageRenderer characterization: initialPageId / onPageChange', () => {
  it('opens the page named by initialPageId', () => {
    const { onPageChange } = renderForm(threePages(), { initialPageId: 'p2' });
    expect(pageIndex()).toBe('1');
    expect(screen.getByLabelText('City')).toBeInTheDocument();
    expect(indicator()).toBe('Page 2 of 3');
    expect(onPageChange).toHaveBeenCalledWith('p2');
  });

  it('falls back to the first page for an unknown id', () => {
    const { onPageChange } = renderForm(threePages(), { initialPageId: 'nope' });
    expect(pageIndex()).toBe('0');
    expect(onPageChange).toHaveBeenCalledWith('p1');
  });

  it('fires onPageChange on first render and on every navigation, with page ids', async () => {
    const { onPageChange } = renderForm(threePages());
    expect(onPageChange.mock.calls.map((c) => c[0])).toEqual(['p1']);

    type(/Your name/, 'Ada');
    await clickNext();
    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p2'));
    await clickNext();
    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p3'));
    await clickPrev();
    await waitFor(() => expect(onPageChange).toHaveBeenLastCalledWith('p2'));
    expect(onPageChange.mock.calls.map((c) => c[0])).toEqual(['p1', 'p2', 'p3', 'p2']);
  });

  it('does not steal focus on first render, but focuses the page group after navigating', async () => {
    renderForm(threePages());
    expect(document.activeElement).toBe(document.body);
    type(/Your name/, 'Ada');
    await clickNext();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('viewer-page')));
  });
});

describe('PageRenderer characterization: submit', () => {
  it('submits (formId, FLAT fieldId -> value map) including answers from earlier pages', async () => {
    const { onFormSubmit } = renderForm(threePages());
    type(/Your name/, 'Ada');
    type('Bio', 'Hello');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    type('City', 'Chennai');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('2'));
    type('Country', 'India');
    await clickSubmit();

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    const [formId, data] = onFormSubmit.mock.calls[0];
    expect(formId).toBe('form-1');
    expect(data).toEqual({ name: 'Ada', bio: 'Hello', city: 'Chennai', country: 'India' });
  });

  it('validates the last page before submitting', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf([page('p1', 0, [text('name', 'Name', true)])])
    );
    await clickSubmit();
    await screen.findByTestId('validation-error-summary');
    expect(onFormSubmit).not.toHaveBeenCalled();
  });

  it('strips answers to fields hidden by logic before submitting', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf(
        [page('p1', 0, [radio('choice', 'Choice', ['yes', 'no']), text('extra', 'Extra')])],
        [rule('r-hide-extra', { fieldId: 'choice', value: 'no' }, [{ type: 'hideField', fieldIds: ['extra'] }])]
      )
    );
    pick('yes');
    type('Extra', 'typed while visible');
    pick('no'); // hides Extra; its typed value is still in the store
    await waitFor(() => expect(screen.queryByLabelText('Extra')).toBeNull());
    await clickSubmit();

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    const data = onFormSubmit.mock.calls[0][1];
    expect(data).toMatchObject({ choice: 'no' });
    expect(data).not.toHaveProperty('extra');
  });

  it('strips answers from a whole page hidden by logic', async () => {
    const { onFormSubmit } = renderForm(
      schemaOf(
        [
          page('p1', 0, [radio('choice', 'Choice', ['yes', 'no'])]),
          page('p2', 1, [text('mid', 'Mid')]),
          page('p3', 2, [text('end', 'End')]),
        ],
        [rule('r-hide-p2', { fieldId: 'choice', value: 'no' }, [{ type: 'hidePage', pageId: 'p2' }])]
      )
    );
    pick('yes');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    type('Mid', 'keep?');
    await clickPrev();
    await waitFor(() => expect(pageIndex()).toBe('0'));
    pick('no');
    await waitFor(() => expect(indicator()).toBe('Page 1 of 2'));
    await clickNext();
    await waitFor(() => expect(screen.getByLabelText('End')).toBeInTheDocument());
    type('End', 'done');
    await clickSubmit();

    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    const data = onFormSubmit.mock.calls[0][1];
    expect(data).toMatchObject({ choice: 'no', end: 'done' });
    expect(data).not.toHaveProperty('mid');
  });

  it('submits once on a double click: the in-flight lock disables the button until it settles', async () => {
    let resolveSubmit: () => void = () => undefined;
    const onFormSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve;
        })
    );
    renderForm(schemaOf([page('p1', 0, [text('name', 'Name')])]), { onFormSubmit });
    type('Name', 'Ada');

    const button = screen.getByTestId('viewer-submit-button');
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onFormSubmit).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSubmit();
    });
    await waitFor(() => expect(button).toBeEnabled());
    expect(onFormSubmit).toHaveBeenCalledTimes(1);
  });

  it('Next is disabled while a navigation is in flight (during a pending final submit)', async () => {
    let resolveSubmit: () => void = () => undefined;
    const onFormSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve;
        })
    );
    renderForm(schemaOf([page('p1', 0, [text('name', 'Name')])]), { onFormSubmit });
    await clickSubmit();
    expect(screen.getByTestId('viewer-prev-button')).toBeDisabled();
    await act(async () => {
      resolveSubmit();
    });
  });
});

describe('PageRenderer characterization: answers persist across pages', () => {
  it('keeps every answer when going next and back, and submits all fields of a page', async () => {
    const { onFormSubmit } = renderForm(threePages());
    type(/Your name/, 'Ada');
    type('Bio', 'Likes maths');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    type('City', 'London');

    await clickPrev();
    await waitFor(() => expect(pageIndex()).toBe('0'));
    expect(screen.getByLabelText(/Your name/)).toHaveValue('Ada');
    expect(screen.getByLabelText('Bio')).toHaveValue('Likes maths');

    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    expect(screen.getByLabelText('City')).toHaveValue('London');

    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('2'));
    await clickSubmit();
    await waitFor(() => expect(onFormSubmit).toHaveBeenCalledTimes(1));
    expect(onFormSubmit.mock.calls[0][1]).toMatchObject({ name: 'Ada', bio: 'Likes maths', city: 'London' });
  });

  it('keeps a radio choice when going back to its page', async () => {
    renderForm(schemaOf([page('p1', 0, [radio('choice', 'Choice', ['A', 'B'])]), page('p2', 1, [text('x', 'X')])]));
    pick('B');
    await clickNext();
    await waitFor(() => expect(pageIndex()).toBe('1'));
    await clickPrev();
    await waitFor(() => expect(pageIndex()).toBe('0'));
    expect(screen.getByRole('radio', { name: 'B' })).toBeChecked();
  });
});
