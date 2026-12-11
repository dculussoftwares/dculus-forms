import { render, screen, fireEvent } from '@testing-library/react';
import type { FormLayout } from '@dculus/types';
import { DesignDrawer } from '../DesignDrawer';
import mockEn from '../../../../locales/en/designDrawer.json';

const mockTrackEvent = jest.fn();
let mockFlag = true;

jest.mock('../../../../lib/config', () => ({ isCardFormsEnabled: () => mockFlag }));
jest.mock('@dculus/utils', () => ({ trackEvent: (...args: unknown[]) => mockTrackEvent(...args) }));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let node: unknown = mockEn;
      for (const segment of key.split('.')) {
        node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined;
      }
      return typeof node === 'string' ? node : key;
    },
  }),
}));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = (tag: string) => ({ children }: any) => React.createElement(tag, null, children);
  return {
    Sheet: pass('div'),
    SheetContent: pass('div'),
    SheetHeader: pass('div'),
    SheetTitle: pass('h2'),
    ScrollArea: pass('div'),
    Label: ({ children, ...p }: any) => React.createElement('label', p, children),
  };
});
jest.mock('../../tabs/layout/LayoutThumbnails', () => ({ LayoutThumbnails: () => null }));
jest.mock('../../shared/BackgroundControls', () => ({ BackgroundControls: () => null }));
jest.mock('../BrandStyleControls', () => ({ BrandStyleControls: () => null }));
jest.mock('../OrgBrandKitCard', () => ({ OrgBrandKitCard: () => null }));

const renderDrawer = (layout: Record<string, unknown> = {}, canEditLayout = true) => {
  const onLayoutUpdate = jest.fn();
  render(
    <DesignDrawer
      isOpen
      onClose={jest.fn()}
      layout={{ code: 'L1', ...layout } as unknown as FormLayout}
      formId="form-1"
      canEditLayout={canEditLayout}
      onLayoutSelect={jest.fn()}
      onLayoutUpdate={onLayoutUpdate}
      onTokensReset={jest.fn()}
    />
  );
  return { onLayoutUpdate };
};

describe('DesignDrawer form style', () => {
  beforeEach(() => {
    mockFlag = true;
    mockTrackEvent.mockClear();
  });

  it('is hidden when the flag is off', () => {
    mockFlag = false;
    renderDrawer();
    expect(screen.queryByTestId('form-style-classic')).toBeNull();
    expect(screen.queryByTestId('form-style-cards')).toBeNull();
  });

  it('is shown when the flag is on and reflects the current value', () => {
    renderDrawer();
    expect(screen.getByRole('radiogroup')).toBeTruthy();
    expect(screen.getByTestId('form-style-classic').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('form-style-cards').getAttribute('aria-checked')).toBe('false');
  });

  it('reflects cards mode', () => {
    renderDrawer({ pageMode: 'cards' });
    expect(screen.getByTestId('form-style-cards').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('form-style-classic').getAttribute('aria-checked')).toBe('false');
  });

  it('writes pageMode and tracks the intent when "One question at a time" is picked', () => {
    const { onLayoutUpdate } = renderDrawer();
    fireEvent.click(screen.getByTestId('form-style-cards'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ pageMode: 'cards' });
    expect(mockTrackEvent).toHaveBeenCalledWith('form_presentation_changed', {
      form_id: 'form-1',
      page_mode: 'cards',
    });
  });

  it('does nothing when re-selecting the current style', () => {
    const { onLayoutUpdate } = renderDrawer();
    fireEvent.click(screen.getByTestId('form-style-classic'));
    expect(onLayoutUpdate).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });

  it('supports arrow-key selection', () => {
    const { onLayoutUpdate } = renderDrawer();
    fireEvent.keyDown(screen.getByTestId('form-style-classic'), { key: 'ArrowRight' });
    expect(onLayoutUpdate).toHaveBeenCalledWith({ pageMode: 'cards' });
  });

  it('is disabled without edit permission', () => {
    const { onLayoutUpdate } = renderDrawer({}, false);
    const cards = screen.getByTestId('form-style-cards') as HTMLButtonElement;
    expect(cards.disabled).toBe(true);
    fireEvent.click(cards);
    expect(onLayoutUpdate).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });
});

describe('DesignDrawer card options', () => {
  beforeEach(() => {
    mockFlag = true;
    mockTrackEvent.mockClear();
  });

  it('is hidden in classic mode', () => {
    renderDrawer();
    expect(screen.queryByTestId('card-options')).toBeNull();
  });

  it('shows defaults in cards mode', () => {
    renderDrawer({ pageMode: 'cards' });
    expect(screen.getByTestId('card-option-auto-advance').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('card-option-question-numbers').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('card-option-progress-bar').getAttribute('aria-checked')).toBe('true');
  });

  it('reflects stored options', () => {
    renderDrawer({ pageMode: 'cards', cards: { autoAdvance: false, progressStyle: 'none' } });
    expect(screen.getByTestId('card-option-auto-advance').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('card-option-progress-none').getAttribute('aria-checked')).toBe('true');
  });

  it('writes a switch change, keeps the other keys, and tracks it', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards', cards: { progressStyle: 'fraction' } });
    fireEvent.click(screen.getByTestId('card-option-auto-advance'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ cards: { progressStyle: 'fraction', autoAdvance: false } });
    expect(mockTrackEvent).toHaveBeenCalledWith('form_presentation_changed', {
      form_id: 'form-1',
      page_mode: 'cards',
      card_option: 'autoAdvance',
      card_value: 'false',
    });
  });

  it('shows the question list off by default and turning it on writes and tracks it', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards', cards: { autoAdvance: false } });
    const sw = screen.getByTestId('card-option-question-list');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onLayoutUpdate).toHaveBeenCalledWith({ cards: { autoAdvance: false, showQuestionList: true } });
    expect(mockTrackEvent).toHaveBeenCalledWith('form_presentation_changed', {
      form_id: 'form-1',
      page_mode: 'cards',
      card_option: 'showQuestionList',
      card_value: 'true',
    });
  });

  it('writes the progress style', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards' });
    fireEvent.click(screen.getByTestId('card-option-progress-none'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ cards: { progressStyle: 'none' } });
    fireEvent.click(screen.getByTestId('card-option-progress-bar'));
    expect(onLayoutUpdate).toHaveBeenCalledTimes(1);
  });

  it('defaults presentation to card and writes fullscreen with tracking', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards' });
    expect(screen.getByTestId('card-option-presentation-card').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('card-option-presentation-fullscreen'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ cards: { presentation: 'fullscreen' } });
    expect(mockTrackEvent).toHaveBeenCalledWith('form_presentation_changed', {
      form_id: 'form-1',
      page_mode: 'cards',
      card_option: 'presentation',
      card_value: 'fullscreen',
    });
  });

  it('moves the presentation selection with the arrow keys (roving radio group)', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards' });
    expect(screen.getByTestId('card-option-presentation-fullscreen').getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(screen.getByTestId('card-option-presentation-card'), { key: 'ArrowRight' });
    expect(onLayoutUpdate).toHaveBeenCalledWith({ cards: { presentation: 'fullscreen' } });
  });

  it('is disabled without edit permission', () => {
    const { onLayoutUpdate } = renderDrawer({ pageMode: 'cards' }, false);
    const sw = screen.getByTestId('card-option-question-numbers') as HTMLButtonElement;
    expect(sw.disabled).toBe(true);
    fireEvent.click(sw);
    fireEvent.click(screen.getByTestId('card-option-progress-none'));
    fireEvent.click(screen.getByTestId('card-option-presentation-fullscreen'));
    expect(onLayoutUpdate).not.toHaveBeenCalled();
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });
});
