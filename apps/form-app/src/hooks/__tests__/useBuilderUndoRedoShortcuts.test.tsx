import { renderHook } from '@testing-library/react';

const mockUndo = jest.fn();
const mockRedo = jest.fn();
jest.mock('../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: { getState: () => ({ undo: mockUndo, redo: mockRedo }) },
}));

import { useBuilderUndoRedoShortcuts } from '../useBuilderUndoRedoShortcuts';

const press = (init: KeyboardEventInit, target: Element = document.body) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe('useBuilderUndoRedoShortcuts', () => {
  beforeEach(() => jest.clearAllMocks());

  it('undoes on Cmd/Ctrl+Z and redoes on Cmd/Ctrl+Shift+Z and Ctrl+Y', () => {
    renderHook(() => useBuilderUndoRedoShortcuts(true));
    expect(press({ key: 'z', metaKey: true }).defaultPrevented).toBe(true);
    press({ key: 'z', ctrlKey: true });
    expect(mockUndo).toHaveBeenCalledTimes(2);
    press({ key: 'Z', metaKey: true, shiftKey: true });
    press({ key: 'y', ctrlKey: true });
    expect(mockRedo).toHaveBeenCalledTimes(2);
  });

  it('does not hijack native text undo while typing', () => {
    renderHook(() => useBuilderUndoRedoShortcuts(true));
    const input = document.createElement('input');
    document.body.appendChild(input);
    const event = press({ key: 'z', ctrlKey: true }, input);
    expect(event.defaultPrevented).toBe(false);
    expect(mockUndo).not.toHaveBeenCalled();
    input.remove();
  });

  it('does nothing when disabled and stops listening on unmount', () => {
    const { rerender, unmount } = renderHook(({ on }) => useBuilderUndoRedoShortcuts(on), {
      initialProps: { on: false },
    });
    press({ key: 'z', ctrlKey: true });
    expect(mockUndo).not.toHaveBeenCalled();
    rerender({ on: true });
    press({ key: 'z', ctrlKey: true });
    expect(mockUndo).toHaveBeenCalledTimes(1);
    unmount();
    press({ key: 'z', ctrlKey: true });
    expect(mockUndo).toHaveBeenCalledTimes(1);
  });
});
