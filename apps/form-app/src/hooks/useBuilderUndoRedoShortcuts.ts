import { useEffect } from 'react';
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import { getUndoRedoAction } from '../utils/undoRedoShortcut';

/** Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z and Ctrl+Y drive the builder's undo/redo while `enabled`. */
export const useBuilderUndoRedoShortcuts = (enabled: boolean): void => {
  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const action = getUndoRedoAction(event);
      if (!action) return;
      // Always swallow the shortcut so the browser's own history never fires on the page
      event.preventDefault();
      const { undo, redo } = useFormBuilderStore.getState();
      if (action === 'undo') undo();
      else redo();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
};
