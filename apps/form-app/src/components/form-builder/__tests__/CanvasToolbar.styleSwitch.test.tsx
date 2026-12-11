import type React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import type { FormLayout } from '@dculus/types';
import { CanvasToolbar } from '../CanvasToolbar';
import mockEn from '../../../locales/en/canvasToolbar.json';

const mockTrackEvent = jest.fn();
let mockFlag = true;

jest.mock('../../../lib/config', () => ({ isCardFormsEnabled: () => mockFlag }));
jest.mock('@dculus/utils', () => ({
  cn: (...classes: unknown[]) => classes.filter(Boolean).join(' '),
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../../hooks/useTranslation', () => ({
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
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
  };
});
jest.mock('../coachmarks/CoachMark', () => ({
  CoachMark: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../design/ThemeStrip', () => ({ ThemeStrip: () => null }));

const renderToolbar = (layout: Record<string, unknown> = {}, canEditLayout = true) => {
  const onLayoutUpdate = jest.fn();
  render(
    <CanvasToolbar
      onOpenDesign={jest.fn()}
      layout={{ code: 'L1', ...layout } as unknown as FormLayout}
      canEditLayout={canEditLayout}
      onLayoutUpdate={onLayoutUpdate}
      onTokensReset={jest.fn()}
      device="desktop"
      onDeviceChange={jest.fn()}
      onOpenPreview={jest.fn()}
      formId="form-1"
    />
  );
  return { onLayoutUpdate };
};

describe('CanvasToolbar Pages / Cards switch', () => {
  beforeEach(() => {
    mockFlag = true;
    mockTrackEvent.mockClear();
  });

  it('is hidden when card forms are off', () => {
    mockFlag = false;
    renderToolbar();
    expect(screen.queryByTestId('canvas-toolbar-style-switch')).toBeNull();
  });

  it('reflects the current style (classic when unset)', () => {
    renderToolbar();
    expect(screen.getByTestId('canvas-toolbar-style-multipage')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('canvas-toolbar-style-cards')).toHaveAttribute('aria-checked', 'false');
  });

  it('writes only pageMode when switching, and tracks it', () => {
    const { onLayoutUpdate } = renderToolbar();
    fireEvent.click(screen.getByTestId('canvas-toolbar-style-cards'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ pageMode: 'cards' });
    expect(mockTrackEvent).toHaveBeenCalledWith('form_presentation_changed', {
      form_id: 'form-1',
      page_mode: 'cards',
      source: 'toolbar',
    });
  });

  it('switches back to pages, and ignores a click on the active style', () => {
    const { onLayoutUpdate } = renderToolbar({ pageMode: 'cards' });
    fireEvent.click(screen.getByTestId('canvas-toolbar-style-cards'));
    expect(onLayoutUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('canvas-toolbar-style-multipage'));
    expect(onLayoutUpdate).toHaveBeenCalledWith({ pageMode: 'multipage' });
  });

  it('works as a radio group from the keyboard: one Tab stop, arrows select', () => {
    const { onLayoutUpdate } = renderToolbar();
    const pages = screen.getByTestId('canvas-toolbar-style-multipage');
    const cards = screen.getByTestId('canvas-toolbar-style-cards');
    expect(pages).toHaveAttribute('tabindex', '0');
    expect(cards).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(pages, { key: 'ArrowRight' });
    expect(cards).toHaveFocus();
    expect(onLayoutUpdate).toHaveBeenCalledWith({ pageMode: 'cards' });
  });

  it('is read-only without layout permission', () => {
    const { onLayoutUpdate } = renderToolbar({}, false);
    const cards = screen.getByTestId('canvas-toolbar-style-cards');
    expect(cards).toBeDisabled();
    fireEvent.click(cards);
    expect(onLayoutUpdate).not.toHaveBeenCalled();
  });
});
