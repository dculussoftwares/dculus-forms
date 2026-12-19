/**
 * Undo/redo history for the form builder.
 *
 * Wraps a Y.UndoManager scoped to the shared `formSchema` map. Only transactions with the
 * default (null) origin are tracked: every local store action writes with `ydoc.transact(fn)`
 * and no origin, while edits from collaborators arrive through the Hocuspocus provider (origin =
 * the provider) and are therefore never captured, so undo can never revert someone else's work.
 *
 * Kept free of store / config imports so it can be unit-tested against a bare Y.Doc.
 */
import * as Y from 'yjs';

/** Edits closer together than this merge into one step (typing in a field setting = one undo). */
export const UNDO_CAPTURE_TIMEOUT_MS = 500;

export class BuilderUndoHistory {
  private readonly manager: Y.UndoManager;

  constructor(
    ydoc: Y.Doc,
    private readonly onChange: (state: { canUndo: boolean; canRedo: boolean }) => void
  ) {
    this.manager = new Y.UndoManager([ydoc.getMap('formSchema')], {
      captureTimeout: UNDO_CAPTURE_TIMEOUT_MS,
    });
    const notify = () => this.onChange({ canUndo: this.canUndo, canRedo: this.canRedo });
    this.manager.on('stack-item-added', notify);
    this.manager.on('stack-item-popped', notify);
    this.manager.on('stack-cleared', notify);
  }

  get canUndo(): boolean {
    return this.manager.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.manager.redoStack.length > 0;
  }

  /** Reverts the latest local step. Returns false when there was nothing to undo. */
  undo(): boolean {
    this.manager.stopCapturing();
    return this.manager.undo() != null;
  }

  redo(): boolean {
    this.manager.stopCapturing();
    return this.manager.redo() != null;
  }

  /** Ends the current merge window so the next edit starts a new step. */
  stopCapturing(): void {
    this.manager.stopCapturing();
  }

  clear(): void {
    this.manager.clear();
  }

  destroy(): void {
    this.manager.destroy();
  }
}
