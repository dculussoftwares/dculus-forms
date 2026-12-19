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

const renderToolbar = (extra: Record<string, unknown> = {}) => {
  render(
    <CanvasToolbar
      onOpenDesign={jest.fn()}
      layout={{ code: 'L1' } as unknown as FormLayout}
      canEditLayout
      onLayoutUpdate={jest.fn()}
      onTokensReset={jest.fn()}
      device="desktop"
      onDeviceChange={jest.fn()}
      onOpenPreview={jest.fn()}
      formId="form-1"
      {...extra}
    />
  );
};

describe('CanvasToolbar undo / redo buttons', () => {
  beforeEach(() => {
    mockFlag = false;
  });

  it('renders nothing when no undo handler is wired (read-only viewers)', () => {
    renderToolbar();
    expect(screen.queryByTestId('canvas-toolbar-undo')).toBeNull();
    expect(screen.queryByTestId('canvas-toolbar-redo')).toBeNull();
  });

  it('has accessible names and tooltips, and is disabled when the stacks are empty', () => {
    renderToolbar({ onUndo: jest.fn(), onRedo: jest.fn(), canUndo: false, canRedo: false });
    const undo = screen.getByRole('button', { name: 'Undo' });
    const redo = screen.getByRole('button', { name: 'Redo' });
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
    expect(undo).toHaveAttribute('title', mockEn.history.undoTooltip);
    expect(redo).toHaveAttribute('title', mockEn.history.redoTooltip);
  });

  it('calls the handlers when enabled', () => {
    const onUndo = jest.fn();
    const onRedo = jest.fn();
    renderToolbar({ onUndo, onRedo, canUndo: true, canRedo: true });
    fireEvent.click(screen.getByTestId('canvas-toolbar-undo'));
    fireEvent.click(screen.getByTestId('canvas-toolbar-redo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
  });
});
