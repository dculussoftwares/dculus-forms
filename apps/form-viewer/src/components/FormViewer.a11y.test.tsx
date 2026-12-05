/**
 * Accessibility regression guard: axe-core over what a respondent sees.
 *
 * Covers a single-page form in every layout, a multi-page form, a page with
 * every field type (before and after a failed "next"), and the thank-you
 * screen. A new violation here means a respondent using a screen reader or a
 * keyboard lost something; fix the markup rather than disabling the rule.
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

import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  type FormLayout,
  type FormPage,
  type LayoutCode,
  deserializeFormField,
  FormField,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { DatePicker, FormRenderer, RankingInput, SignatureInput, useFormResponseStore } from '@dculus/ui';
import { axeFindings, describeFindings } from '../test/axe';
import SignInGate from './SignInGate';
import AccessDeniedScreen from './AccessDeniedScreen';
import FormStatusScreen from './FormStatusScreen';
import DraftNotice from './DraftNotice';

// axe over a 24-field page takes a moment, more so beside the pre-push builds
vi.setConfig({ testTimeout: 30_000 });

const field = (data: Record<string, unknown>): FormField => {
  const built = deserializeFormField(data);
  if (!built) throw new Error(`could not build field ${JSON.stringify(data)}`);
  return built;
};

const required = { validation: { required: true } };

/** One of every field type the viewer renders, all required so a failed "next" flags each. */
const everyFieldType: FormField[] = [
  field({ id: 'f-text', type: 'text_input_field', label: 'Full name', hint: 'As on your ID', ...required }),
  field({ id: 'f-area', type: 'text_area_field', label: 'About you', ...required }),
  field({ id: 'f-email', type: 'email_field', label: 'Email', ...required }),
  field({ id: 'f-number', type: 'number_field', label: 'Age', ...required }),
  field({ id: 'f-date', type: 'date_field', label: 'Start date', ...required }),
  field({ id: 'f-select', type: 'select_field', label: 'Country', options: ['India', 'Kenya'], ...required }),
  field({ id: 'f-radio', type: 'radio_field', label: 'Size', options: ['S', 'M', 'L'], ...required }),
  field({ id: 'f-check', type: 'checkbox_field', label: 'Toppings', options: ['Cheese', 'Olives'], ...required }),
  field({ id: 'f-phone', type: 'phone_number_field', label: 'Phone', ...required }),
  field({ id: 'f-rating', type: 'rating_field', label: 'Stars', ratingStyle: 'stars', ...required }),
  field({ id: 'f-nps', type: 'rating_field', label: 'Recommend us', ratingStyle: 'numbers', minValue: 0, maxValue: 10, ...required }),
  field({ id: 'f-slider', type: 'slider_field', label: 'Satisfaction', minValue: 0, maxValue: 10, ...required }),
  field({ id: 'f-yesno', type: 'yes_no_field', label: 'Attending?', ...required }),
  field({ id: 'f-matrix', type: 'matrix_field', label: 'Rate each', ...required }),
  field({ id: 'f-rank', type: 'ranking_field', label: 'Rank these', options: ['Price', 'Speed', 'Support'], ...required }),
  field({ id: 'f-address', type: 'address_field', label: 'Home address', ...required }),
  field({ id: 'f-image', type: 'image_choice_field', label: 'Pick a colour', options: ['Red', 'Blue'], ...required }),
  field({ id: 'f-url', type: 'url_field', label: 'Website', ...required }),
  field({ id: 'f-time', type: 'time_field', label: 'Arrival time', ...required }),
  field({ id: 'f-sign', type: 'signature_field', label: 'Signature', ...required }),
  field({ id: 'f-rich', type: 'rich_text_field', content: '<p>Please read the <strong>terms</strong>.</p>' }),
  field({ id: 'g1', type: 'grid_field', columnWidths: [50, 50] }),
  field({ id: 'f-first', type: 'text_input_field', label: 'First name', gridId: 'g1', gridColumn: 0, ...required }),
  field({ id: 'f-last', type: 'text_input_field', label: 'Last name', gridId: 'g1', gridColumn: 1 }),
];

const textPage = (id: string, title: string, labels: string[]): FormPage => ({
  id,
  title,
  order: 0,
  fields: labels.map((label, i) =>
    field({ id: `${id}-${i}`, type: 'text_input_field', label, ...(i === 0 ? required : {}) })
  ),
});

const layoutFor = (code: LayoutCode): FormLayout =>
  ({ theme: 'light', spacing: 'normal', code, content: '<h1>Welcome</h1>', thankYouContent: '<p>Thanks!</p>' }) as unknown as FormLayout;

const renderForm = (pages: FormPage[], code: LayoutCode = 'L1', screenOverride: 'pages' | 'thankYou' = 'pages') =>
  render(
    <FormRenderer
      formSchema={{ pages, layout: layoutFor(code), isShuffleEnabled: false }}
      formId="form-1"
      mode={RendererMode.SUBMISSION}
      onFormSubmit={vi.fn(() => Promise.resolve())}
      screenOverride={screenOverride}
    />
  );

/**
 * A failed "next" focuses and blurs every field on the page (about 10 ms each) before the
 * summary appears; with 24 fields that outlasts findBy's 1 s default on a slow CI runner.
 */
const findErrorSummary = () => screen.findByTestId('validation-error-summary', {}, { timeout: 15_000 });

const expectNoViolations = async (container: Element) => {
  const findings = await axeFindings(container);
  expect(findings, describeFindings(findings)).toEqual([]);
};

describe('respondent form accessibility (axe)', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  it.each(['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'] as LayoutCode[])(
    'a single-page form in layout %s',
    async (code) => {
      const { container } = renderForm([textPage('p1', 'About you', ['Name', 'City'])], code);
      await expectNoViolations(container);
    }
  );

  it('a multi-page form, on its first and second page', async () => {
    const { container } = renderForm([
      textPage('p1', 'About you', ['Name']),
      textPage('p2', 'Contact', ['City']),
      textPage('p3', 'Extra', ['Notes']),
    ]);
    await expectNoViolations(container);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Ada' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    expect(screen.getByTestId('viewer-page')).toHaveAttribute('data-page-index', '1');
    await expectNoViolations(container);
  });

  it('a page with every field type', async () => {
    const { container } = renderForm([{ id: 'all', title: 'Everything', order: 0, fields: everyFieldType }]);
    await expectNoViolations(container);
  });

  it('a page with every field type showing its validation errors', async () => {
    const { container } = renderForm([
      { id: 'all', title: 'Everything', order: 0, fields: everyFieldType },
      textPage('p2', 'Done', ['Notes']),
    ]);
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    expect(await findErrorSummary()).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('the thank-you screen', async () => {
    const { container } = renderForm([textPage('p1', 'About you', ['Name'])], 'L1', 'thankYou');
    expect(container.textContent).toContain('Thanks!');
    await expectNoViolations(container);
  });

  it('a branded form (design tokens)', async () => {
    const { container } = render(
      <FormRenderer
        formSchema={{
          pages: [{ id: 'all', title: 'Everything', order: 0, fields: everyFieldType }],
          layout: {
            ...layoutFor('L1'),
            tokens: { version: 1, primaryColor: '#facc15', surfaceColor: '#fef3c7', radius: 'lg', buttonStyle: 'outline' },
          } as FormLayout,
          isShuffleEnabled: false,
        }}
        formId="form-1"
        mode={RendererMode.SUBMISSION}
        screenOverride="pages"
      />
    );
    await expectNoViolations(container);
  });
});

describe('respondent screens around the form (axe)', () => {
  it('the sign-in gate', async () => {
    const { container } = render(
      <SignInGate formTitle="Team survey" allowedDomains={['example.com']} onSignedIn={vi.fn()} />
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to continue' })).toBeInTheDocument();
    await expectNoViolations(container);
  });

  it('the access-denied screen', async () => {
    const { container } = render(
      <AccessDeniedScreen signedInEmail="ada@other.org" allowedDomains={['example.com']} onSwitchAccount={vi.fn()} />
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("You can't respond to this form");
    await expectNoViolations(container);
  });

  it.each([
    ['loading', { kind: 'loading' as const }],
    ['a message', { kind: 'message' as const, title: 'Form not found', message: 'Check the link.', tone: 'error' as const }],
  ])('the form status screen showing %s', async (_name, props) => {
    const { container } = render(<FormStatusScreen {...props} />);
    await expectNoViolations(container);
  });

  it('the draft notices', async () => {
    const handlers = { onStartOver: vi.fn(() => Promise.resolve()), onKeepMine: vi.fn(), onUseOther: vi.fn(), onDismiss: vi.fn() };
    const restored = render(
      <DraftNotice restoredAt="2026-12-01T10:00:00.000Z" hasFileFields conflict={null} {...handlers} />
    );
    await expectNoViolations(restored.container);
    restored.unmount();

    const conflict = render(
      <DraftNotice restoredAt={null} hasFileFields={false} conflict={{ kind: 'gone' }} {...handlers} />
    );
    await expectNoViolations(conflict.container);
  });
});

/*
 * What axe cannot see in jsdom: names, descriptions and focus. These pin the
 * fixes from the accessibility pass (WCAG 1.3.1, 2.4.3, 3.3.1, 4.1.2, 4.1.3).
 */
describe('respondent form accessibility (behaviour)', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  const failNext = async () => {
    renderForm([
      { id: 'all', title: 'Everything', order: 0, fields: everyFieldType },
      textPage('p2', 'Done', ['Notes']),
    ]);
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    await findErrorSummary();
  };

  const describedBy = (element: Element) => (element.getAttribute('aria-describedby') ?? '').split(' ');

  // One failed "next" checks every control (validation visits each field, so a render per row is slow)
  it('a failed "next" ties every answer to its label and error', async () => {
    await failNext();
    const controls = [
      ['radiogroup', /^Size/, 'f-radio', true],
      ['radiogroup', /^Stars/, 'f-rating', true],
      ['radiogroup', /^Recommend us/, 'f-nps', true],
      ['radiogroup', /^Attending\?/, 'f-yesno', true],
      ['radiogroup', /^Pick a colour/, 'f-image', true],
      ['group', /^Toppings/, 'f-check', false],
      ['group', /^Rate each/, 'f-matrix', false],
      ['group', /^Home address/, 'f-address', false],
      ['group', /^Arrival time/, 'f-time', false],
      ['group', /^Signature/, 'f-sign', false],
      ['group', /^Rank these/, 'f-rank', false],
      ['slider', /^Satisfaction/, 'f-slider', false],
      ['textbox', /^Website/, 'f-url', true],
      ['textbox', /^Phone/, 'f-phone', true],
      ['textbox', /^Full name/, 'f-text', true],
      ['button', /^Start date ?\(required\)/, 'f-date', false],
    ] as const;
    for (const [role, name, fieldId, required] of controls) {
      const control = screen.getByRole(role, { name });
      // Named by the visible label, which carries the spoken "(required)"
      expect(control, fieldId).toHaveAccessibleName(expect.stringContaining('(required)'));
      expect(describedBy(control), fieldId).toContain(`${fieldId}-error`);
      expect(document.getElementById(`${fieldId}-error`), fieldId).toBeInTheDocument();
      if (required) expect(control, fieldId).toHaveAttribute('aria-required', 'true');
    }
  });

  it('links each summary entry to its field and focuses the first one', async () => {
    await failNext();
    const links = screen.getAllByTestId('validation-error-link');
    expect(links[0]).toHaveTextContent('Full name');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: /^Full name/ }));

    fireEvent.click(links.find((link) => link.textContent === 'Stars')!);
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '1 of 5 star' }));
  });

  it('names the date button with its label and the picked value', () => {
    renderForm([{ id: 'all', title: 'Everything', order: 0, fields: everyFieldType }]);
    expect(screen.getByRole('button', { name: /^Start date ?\(required\) Pick a date$/ })).toBeInTheDocument();
  });

  it('announces the page position and title when moving to the next page', async () => {
    renderForm([textPage('p1', 'About you', ['Name']), textPage('p2', 'Contact', ['City'])]);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Ada' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Page 2 of 2: Contact' }));
  });

  it('moves focus to the thank-you message once the Submit button is gone', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    renderForm([textPage('p1', 'About you', ['Name'])], 'L1', 'thankYou');
    expect(document.activeElement).toBe(screen.getByTestId('thank-you-display'));
  });

  it('shows rich text as text, not as an unnamed text box', () => {
    renderForm([{ id: 'all', title: 'Everything', order: 0, fields: everyFieldType }]);
    expect(screen.getByText('terms').closest('[role="textbox"]')).toBeNull();
  });

  it('tells keyboard users when a signature can only be drawn', () => {
    render(<SignatureInput id="sig" allowTyped={false} aria-label="Signature" />);
    const group = screen.getByRole('group', { name: 'Signature' });
    expect(describedBy(group)).toContain('sig-draw-only');
    expect(screen.getByTestId('signature-draw-only-note')).toHaveTextContent(/cannot draw it/);
  });

  it('links the draw-only note even when the signature is given no id', () => {
    render(<SignatureInput allowTyped={false} aria-label="Signature" />);
    const group = screen.getByRole('group', { name: 'Signature' });
    const note = screen.getByTestId('signature-draw-only-note');
    expect(note.id).not.toBe('');
    expect(describedBy(group)).toContain(note.id);
  });

  it('names and describes the ranking element that validation focuses', () => {
    render(
      <>
        <span id="rank-label">Rank these</span>
        <span id="rank-error">Please rank every option</span>
        <RankingInput
          id="rank"
          options={['Price', 'Speed']}
          error
          aria-labelledby="rank-label"
          aria-describedby="rank-error"
        />
      </>
    );
    const group = screen.getByRole('group', { name: 'Rank these' });
    expect(group).toHaveAttribute('id', 'rank');
    expect(group).toHaveAccessibleDescription('Please rank every option');
    expect(group).toHaveAttribute('aria-invalid', 'true');
    // The list keeps its list semantics without repeating the question
    expect(screen.getByRole('list')).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('list')).not.toHaveAttribute('aria-labelledby');
  });

  it('marks the date field as left when focus moves away with the calendar open', async () => {
    const onBlur = vi.fn();
    render(
      <>
        <DatePicker triggerId="when" onBlur={onBlur} />
        <input aria-label="Next question" />
      </>
    );
    const trigger = document.getElementById('when') as HTMLButtonElement;
    trigger.focus();
    await act(async () => {
      fireEvent.click(trigger);
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(onBlur).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByRole('textbox', { name: 'Next question' }).focus();
    });
    expect(onBlur).toHaveBeenCalled();
  });

  it('does not mark the date field as left when its own button closes the calendar', async () => {
    const onBlur = vi.fn();
    render(<DatePicker triggerId="when" onBlur={onBlur} />);
    const trigger = document.getElementById('when') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(trigger);
    });
    await act(async () => {
      fireEvent.pointerDown(trigger);
      fireEvent.click(trigger);
    });
    expect(onBlur).not.toHaveBeenCalled();
  });

  it('re-colours muted card text on a custom surface, but not a ranking badge on its own fill', () => {
    renderForm([{ id: 'all', title: 'Everything', order: 0, fields: everyFieldType }]);
    const badge = screen.getByText('Price').closest('li')!.querySelector('[aria-hidden="true"]')!;
    expect(badge.className).toContain('bg-muted');
    expect(badge).not.toHaveAttribute('data-df-muted');
    expect(screen.getByText(/^Not ranked yet/, { selector: '[data-df-muted]' })).toBeInTheDocument();
  });

  it('announces a restored draft through a live region', () => {
    vi.useFakeTimers();
    try {
      render(
        <DraftNotice
          restoredAt="2026-12-01T10:00:00.000Z"
          hasFileFields
          conflict={null}
          onStartOver={() => Promise.resolve()}
          onKeepMine={vi.fn()}
          onUseOther={vi.fn()}
          onDismiss={vi.fn()}
        />
      );
      const status = screen.getByTestId('draft-restored-announcement');
      expect(status).toHaveAttribute('role', 'status');
      // Empty at first, so the text arrives as a change that screen readers announce
      expect(status).toHaveTextContent('');
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(status.textContent).toMatch(/file/i);
    } finally {
      vi.useRealTimers();
    }
  });
});
