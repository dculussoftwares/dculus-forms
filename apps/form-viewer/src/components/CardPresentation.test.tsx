/**
 * Card forms are always full screen, in the composition of their layout code
 * (docs/card-forms-v2-plan.md B1, B3, B4, B6, B7, B8, B10). Classic forms never change.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  type FormLayout,
  type FormPage,
  type FormSchema,
  FillableFormFieldValidation,
  RadioField,
  RatingField,
  TextInputField,
} from '@dculus/types';
import { RendererMode, contrastRatio } from '@dculus/utils';
import { CardStage, FormRenderer, useFormResponseStore } from '@dculus/ui';

const optional = () => new FillableFormFieldValidation(false);
const text = (id: string, label: string) => new TextInputField(id, label, '', '', '', '', optional());

const defaultFields = () => [text('a', 'Alpha'), text('b', 'Beta')];

interface Options {
  embedded?: boolean;
  screen?: 'pages' | 'thankYou' | null;
  mode?: RendererMode;
  fields?: FormPage['fields'];
  conditions?: FormSchema['conditions'];
}

const renderForm = (layout: Record<string, unknown>, opts: Options = {}) => {
  const schema: FormSchema = {
    pages: [{ id: 'p1', title: 'p1', order: 0, fields: opts.fields ?? defaultFields() } as FormPage],
    layout: { theme: 'light', spacing: 'normal', code: 'L9', ...layout } as unknown as FormLayout,
    isShuffleEnabled: false,
    conditions: opts.conditions,
  };
  return render(
    <FormRenderer
      formSchema={schema}
      formId="form-1"
      cdnEndpoint="https://cdn.example.com"
      mode={opts.mode ?? RendererMode.SUBMISSION}
      screenOverride={opts.screen === null ? undefined : (opts.screen ?? 'pages')}
      embedded={opts.embedded}
      onFormSubmit={() => Promise.resolve()}
    />
  );
};

const cards = (extra: Record<string, unknown> = {}) => ({ pageMode: 'cards', ...extra });
const stage = () => screen.getByTestId('card-stage');
const media = () => screen.queryByTestId('card-media');

const stageWidth = (width: number) =>
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width, height: 800, top: 0, left: 0, right: width, bottom: 800, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect);

beforeEach(() => {
  useFormResponseStore.getState().clearAllResponses();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('card forms: always full screen (B1)', () => {
  it.each([undefined, 'card', 'fullscreen', 'poster'])('stored presentation %s renders full screen', (presentation) => {
    renderForm(cards(presentation ? { cards: { presentation } } : {}), { screen: 'pages' });
    expect(screen.getByTestId('viewer-card')).toHaveAttribute('data-presentation', 'fullscreen');
    expect(stage()).toBeInTheDocument();
    expect(document.querySelector('[class*="shadow-lg"][class*="rounded-2xl"]')).toBeNull();
  });

  it('keeps the progress bar, count and corner arrows', () => {
    renderForm(cards());
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-progress')).toHaveTextContent('1 of 2');
    expect(screen.getByTestId('viewer-prev-button')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-next-arrow')).toBeInTheDocument();
  });

  it('progressStyle fraction hides the bar, none hides both', () => {
    const { unmount } = renderForm(cards({ cards: { progressStyle: 'fraction' } }));
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByTestId('viewer-card-progress')).toHaveTextContent('1 of 2');
    unmount();
    renderForm(cards({ cards: { progressStyle: 'none' } }));
    expect(screen.queryByTestId('viewer-card-progress')).not.toBeInTheDocument();
  });
});

describe('card forms: layout composition', () => {
  it.each([
    ['L1', 'overlap'], ['L2', 'imageRight'], ['L3', 'panel'], ['L4', 'rail'], ['L5', 'half'],
    ['L6', 'banner'], ['L7', 'plain'], ['L8', 'fullBleed'], ['L9', 'plain'],
  ])('%s uses %s on the question and thank-you screens', (code, composition) => {
    for (const screenName of ['pages', 'thankYou'] as const) {
      const { unmount } = renderForm(cards({ code, backgroundImageKey: 'pic.jpg' }), { screen: screenName });
      expect(stage()).toHaveAttribute('data-composition', composition);
      expect(!!media()).toBe(composition !== 'plain');
      unmount();
    }
  });

  it('starts the form when Enter is pressed on the welcome screen', () => {
    renderForm(cards({ code: 'L7' }), { screen: null });
    expect(screen.getByTestId('card-welcome')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(screen.getByTestId('viewer-card')).toBeInTheDocument();
  });

  it('keeps one picture mounted from welcome to the first question', () => {
    renderForm(cards({ code: 'L2' }), { screen: null });
    const picture = media();
    fireEvent.click(screen.getByTestId('viewer-cta-button'));
    expect(screen.getByTestId('viewer-card')).toBeInTheDocument();
    expect(media()).toBe(picture);
  });

  it('shows the picture when there is one, and no empty picture side or band when there is not (B3)', () => {
    stageWidth(1200);
    const { unmount } = renderForm(cards({ code: 'L2' }));
    expect(media()).toBeNull();
    unmount();
    stageWidth(390);
    const phone = renderForm(cards({ code: 'L2' }));
    expect(media()).toBeNull();
    phone.unmount();
    renderForm(cards({ code: 'L2', backgroundImageKey: 'pic.jpg' }));
    expect((media()!.firstElementChild as HTMLElement).getAttribute('style')).toContain('pic.jpg');
  });

  it('phone width puts a short band above the question, inside the scrolling side (B4)', () => {
    stageWidth(390);
    renderForm(cards({ code: 'L2', backgroundImageKey: 'pic.jpg' }));
    expect(stage()).toHaveAttribute('data-narrow');
    expect(media()!.className).toContain('h-36');
    expect(screen.getByTestId('card-pane')).toContainElement(media());
    expect(screen.getByText('Alpha').className).toContain('text-[23px]');
  });

  it('phone width keeps the L8 image behind (B4)', () => {
    stageWidth(390);
    renderForm(cards({ code: 'L8' }));
    expect(media()!.className).toContain('inset-0');
    expect(screen.getByTestId('card-pane')).not.toContainElement(media());
  });

  it('desktop keeps the picture outside the scrolling side, with a 30px question', () => {
    stageWidth(1200);
    renderForm(cards({ code: 'L2', backgroundImageKey: 'pic.jpg' }));
    expect(screen.getByTestId('card-pane')).not.toContainElement(media());
    expect(screen.getByText('Alpha').className).toContain('text-[30px]');
  });

  it('standalone fills its parent; embedded keeps a 560px floor and no inner scroll (B6)', () => {
    const { unmount } = renderForm(cards({ code: 'L2' }));
    expect(stage().className).toContain('h-full');
    expect(screen.getByTestId('card-pane').className).toContain('overflow-y-auto');
    unmount();
    renderForm(cards({ code: 'L2' }), { embedded: true });
    expect(stage().className).toContain('min-h-[560px]');
    expect(screen.getByTestId('card-pane').className).not.toContain('overflow-y-auto');
    expect(screen.getByTestId('viewer-card').style.minHeight).toBe('560px');
  });
});

describe('card forms: L8 contrast (B8)', () => {
  it('puts a dark tint over the image and applies the dark scheme', () => {
    renderForm(cards({ code: 'L8' }));
    expect(stage().className).toContain('dark');
    expect(screen.getByTestId('card-scrim').className).toContain('bg-black/70');
  });

  it('an owner background colour wins over the tint', () => {
    renderForm(cards({ code: 'L8', isCustomBackgroundColorEnabled: true, customBackGroundColor: '#fef3c7' }));
    expect(stage().className).not.toContain('dark');
    expect(media()).toBeNull();
    expect(screen.queryByTestId('card-scrim')).not.toBeInTheDocument();
  });

  it('a brand surface colour wins over the tint', () => {
    renderForm(cards({ code: 'L8', tokens: { version: 1, surfaceColor: '#fff7ed' } }));
    expect(stage().className).not.toContain('dark');
    expect(media()).toBeNull();
    expect(screen.getByTestId('card-scrim').className).toContain('--df-surface');
  });

  it('a dark owner colour gets light text', () => {
    renderForm(cards({ code: 'L2', isCustomBackgroundColorEnabled: true, customBackGroundColor: '#0f172a' }));
    expect(stage().className).toContain('dark');
  });
});

describe('card forms: buttons on a dark stage keep 4.5:1', () => {
  const classes = (testId: string) => screen.getByTestId(testId).className.split(/\s+/);

  /** The CTA of each screen: welcome (Start), question (OK/Skip, Submit), thank-you (submit another). */
  const buttons = async (tokens: Record<string, unknown> | undefined, check: (cta: string[]) => void) => {
    const layout = cards({ code: 'L8', ...(tokens ? { tokens: { version: 1, ...tokens } } : {}) });
    const welcome = renderForm(layout, { screen: null });
    check(classes('viewer-cta-button'));
    fireEvent.click(screen.getByTestId('viewer-cta-button'));
    check(classes('viewer-next-button'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-next-button'));
    });
    check(classes('viewer-submit-button'));
    welcome.unmount();
    render(
      <FormRenderer
        formSchema={{
          pages: [{ id: 'p1', title: 'p1', order: 0, fields: defaultFields() } as FormPage],
          layout: { theme: 'light', spacing: 'normal', ...layout } as unknown as FormLayout,
          isShuffleEnabled: false,
        }}
        formId="form-1"
        mode={RendererMode.SUBMISSION}
        screenOverride="thankYou"
        onSubmitAnother={() => undefined}
      />
    );
    check(classes('thank-you-submit-another-button'));
  };

  it('without brand tokens: the primary pair, never fixed white text', async () => {
    await buttons(undefined, (cta) => {
      expect(cta).toContain('bg-primary');
      expect(cta).toContain('text-primary-foreground');
      expect(cta).not.toContain('text-white');
    });
  });

  it.each([
    ['solid', '#2563eb'],
    ['outline', '#0f172a'],
    ['soft', '#fde047'],
  ])('with a %s brand button of %s: solid, with a readable text colour', async (buttonStyle, primaryColor) => {
    await buttons({ primaryColor, buttonStyle }, (cta) => {
      expect(cta).toContain('bg-[var(--df-primary)]');
      expect(cta).toContain('text-[color:var(--df-on-primary)]');
      const style = stage().style;
      expect(
        contrastRatio(style.getPropertyValue('--df-on-primary'), style.getPropertyValue('--df-primary'))
      ).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('card forms: corner buttons stay inside a floating panel', () => {
  const chrome = () => screen.getByTestId('viewer-card-chrome').className;

  it('insets them for L1 and L3 only', () => {
    stageWidth(1200);
    const first = renderForm(cards({ code: 'L1' }));
    expect(chrome()).toContain('pr-11 pb-11');
    first.unmount();
    const second = renderForm(cards({ code: 'L3' }));
    expect(chrome()).toContain('pb-11');
    second.unmount();
    renderForm(cards({ code: 'L2' }));
    expect(chrome()).not.toContain('pb-11');
  });
});

describe('card forms: numbered rating scale', () => {
  const rating = () => [new RatingField('n', 'How likely are you to recommend us?', '', '', '', '', optional(), 'scale', 0, 10)];
  const group = () => screen.getByRole('radiogroup', { name: /recommend/ });

  it('is one row in a roomy column and balanced 6 + 5 rows in a narrow one', () => {
    renderForm(cards({ code: 'L1' }), { fields: rating() });
    const classes = group().parentElement!.className;
    expect(within(group()).getAllByRole('radio')).toHaveLength(11);
    expect(classes).toContain('@container');
    expect(classes).toContain('[&_[role=radiogroup]]:grid-cols-6 ');
    expect(classes).toContain('@[420px]:[&_[role=radiogroup]]:grid-cols-11');
  });

  it('keeps a short scale on one row at any width', () => {
    renderForm(cards({ code: 'L1' }), {
      fields: [new RatingField('n', 'Rate us', '', '', '', '', optional(), 'scale', 1, 5)],
    });
    const classes = screen.getByRole('radiogroup', { name: /Rate us/ }).parentElement!.className;
    expect(classes).toContain('[&_[role=radiogroup]]:grid-cols-5 ');
    expect(classes).toContain('@[420px]:[&_[role=radiogroup]]:grid-cols-5');
  });
});

describe('card forms: welcome info (B10)', () => {
  const info = () => screen.queryByTestId('card-welcome-info');
  const many = (count: number) => Array.from({ length: count }, (_, i) => text(`q${i}`, `Question ${i}`));

  it('counts questions at about 20 seconds each', () => {
    renderForm(cards({ code: 'L1' }), { screen: null, fields: many(4) });
    expect(info()).toHaveTextContent('4 questions · about 2 min');
  });

  it('uses the singular for one question', () => {
    renderForm(cards({ code: 'L1' }), { screen: null, fields: many(1) });
    expect(info()).toHaveTextContent('1 question · about 1 min');
  });

  it('is hidden with conditional rules or without questions', () => {
    const rule = {
      id: 'r', enabled: true, combinator: 'all' as const,
      terms: [{ fieldId: 'a', operator: 'equals' as const, value: 'x' }],
      actions: [{ type: 'hideField' as const, fieldIds: ['b'] }],
    };
    const { unmount } = renderForm(cards({ code: 'L1' }), { screen: null, conditions: [rule] });
    expect(info()).toBeNull();
    unmount();
    renderForm(cards({ code: 'L1' }), { screen: null, fields: [] });
    expect(info()).toBeNull();
  });

  it('L6 has a welcome only when the owner wrote one; L9 never', () => {
    const { unmount } = renderForm(cards({ code: 'L6', content: '<h1>Hello</h1>' }), { screen: null });
    expect(screen.getByTestId('viewer-cta-button')).toBeInTheDocument();
    unmount();
    const second = renderForm(cards({ code: 'L6', content: '<p></p>' }), { screen: null });
    expect(screen.getByTestId('viewer-card')).toBeInTheDocument();
    second.unmount();
    renderForm(cards({ code: 'L9', content: '<h1>Hello</h1>' }), { screen: null });
    expect(screen.getByTestId('viewer-card')).toBeInTheDocument();
  });
});

describe('card forms: respondent focus (B7)', () => {
  const pointer = (fine: boolean) =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: fine && query === '(pointer: fine)',
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
        }) as unknown as MediaQueryList
    );
  const start = async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId('viewer-cta-button'));
    });
  };

  it('focuses the first control after Start on a fine pointer', async () => {
    pointer(true);
    renderForm(cards({ code: 'L1' }), { screen: null });
    await start();
    expect(document.activeElement).toBe(screen.getByLabelText('Alpha'));
  });

  it('never opens the keyboard on touch', async () => {
    pointer(false);
    renderForm(cards({ code: 'L1' }), { screen: null });
    await start();
    expect(document.activeElement).toBe(screen.getByTestId('viewer-card'));
  });

  it('never focuses on a first page load', () => {
    pointer(true);
    renderForm(cards({ code: 'L9' }), { screen: null });
    expect(document.activeElement).toBe(document.body);
  });
});

describe('card forms: choice rows', () => {
  const choice = () => [new RadioField('r', 'Colour', '', '', '', optional(), ['Red', 'Green'])];

  it('renders large rows with letter badges and a check on the selected one', () => {
    renderForm(cards({ cards: { autoAdvance: false } }), { fields: choice() });
    const rows = screen.getAllByTestId('card-choice-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].className).toContain('min-h-[52px]');
    expect(screen.getAllByTestId('option-badge')).toHaveLength(2);
    fireEvent.click(screen.getByRole('radio', { name: 'Green' }));
    expect(rows[1]).toHaveAttribute('data-checked', 'true');
    expect(rows[0]).not.toHaveAttribute('data-checked');
  });
});

describe('classic forms are unchanged', () => {
  it('keeps its panel and renders no card stage, whatever layout.cards says', () => {
    renderForm({ pageMode: 'multipage', code: 'L2', cards: { presentation: 'fullscreen' } });
    expect(screen.queryByTestId('card-stage')).not.toBeInTheDocument();
    expect(screen.queryByTestId('viewer-card')).not.toBeInTheDocument();
    expect(document.querySelector('[class*="shadow-lg"][class*="rounded-2xl"]')).not.toBeNull();
  });

  it('editing a submitted response of a card form stays classic', () => {
    renderForm(cards({ code: 'L2' }), { mode: RendererMode.EDIT });
    expect(screen.queryByTestId('card-stage')).not.toBeInTheDocument();
  });
});

describe('CardStage on its own (builder canvas)', () => {
  it('composes a layout around any children', () => {
    render(
      <CardStage layout={{ code: 'L2', theme: 'light' } as unknown as FormLayout}>
        <p>canvas</p>
      </CardStage>
    );
    expect(stage()).toHaveAttribute('data-composition', 'imageRight');
    expect(screen.getByTestId('card-pane')).toHaveTextContent('canvas');
  });
});
