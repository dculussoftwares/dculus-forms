import { isTypingTarget } from './isTypingTarget';

export type UndoRedoAction = 'undo' | 'redo';

/**
 * Maps a keydown to a builder undo/redo action, or null when the event must be left alone:
 * - Cmd/Ctrl+Z → undo, Cmd/Ctrl+Shift+Z and Ctrl+Y → redo
 * - typing surfaces (input, textarea, contenteditable) keep their native text undo
 * - open dialogs/menus own the keyboard, so the form behind them is not edited
 */
export const getUndoRedoAction = (event: KeyboardEvent): UndoRedoAction | null => {
  if (event.defaultPrevented || event.altKey) return null;
  const mod = event.metaKey || event.ctrlKey;
  if (!mod) return null;

  const key = event.key.toLowerCase();
  let action: UndoRedoAction | null = null;
  if (key === 'z') action = event.shiftKey ? 'redo' : 'undo';
  else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) action = 'redo';
  if (!action) return null;

  if (isTypingTarget(event.target)) return null;
  const el = event.target as HTMLElement | null;
  if (el?.closest?.('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')) return null;
  return action;
};
