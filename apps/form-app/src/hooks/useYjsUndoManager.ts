import { useCallback, useEffect, useRef } from 'react';
import * as Y from 'yjs';
import { useFormBuilderStore } from '../store/useFormBuilderStore';

/**
 * Undo for the AI chat. It records only what runs inside `capture`, one step per AI turn, so
 * undoing a turn never takes back what the user or a collaborator typed in the meantime. (The
 * builder's own Cmd/Ctrl+Z is separate and covers AI edits too.)
 */
export function useYjsUndoManager() {
  const ydoc = useFormBuilderStore((state) => state.ydoc);
  const managerRef = useRef<Y.UndoManager | null>(null);
  const capturing = useRef(false);

  useEffect(() => {
    if (!ydoc) return;
    const manager = new Y.UndoManager([ydoc.getMap('formSchema')], {
      captureTimeout: Number.MAX_SAFE_INTEGER,
      captureTransaction: () => capturing.current,
    });
    managerRef.current = manager;
    return () => {
      manager.destroy();
      managerRef.current = null;
    };
  }, [ydoc]);

  /** Starts a new undo step; everything captured until the next call belongs to it. */
  const beginStep = useCallback(() => managerRef.current?.stopCapturing(), []);

  const capture = useCallback(<T,>(change: () => T): T => {
    capturing.current = true;
    try {
      return change();
    } finally {
      capturing.current = false;
    }
  }, []);

  /** Steps that can be undone; 0 again after a reload or a reconnect. */
  const depth = useCallback(() => managerRef.current?.undoStack.length ?? 0, []);

  /** Takes back the latest step, and only that one. */
  const undo = useCallback(() => {
    const manager = managerRef.current;
    if (!manager) return;
    // Yjs skips a step that no longer changes anything (Cmd/Ctrl+Z already took it back) and undoes
    // the one before it instead, so the earlier steps are out of its reach meanwhile
    const earlier = manager.undoStack.splice(0, Math.max(manager.undoStack.length - 1, 0));
    manager.undo();
    manager.undoStack.unshift(...earlier);
    // An undo is not itself something to redo or undo from the chat
    manager.clear(false, true);
  }, []);

  return { beginStep, capture, depth, undo };
}
