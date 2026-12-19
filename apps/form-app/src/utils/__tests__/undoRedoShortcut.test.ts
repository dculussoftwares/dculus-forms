import { getUndoRedoAction } from '../undoRedoShortcut';

/** Dispatches a keydown on `target` and returns what the handler would decide. */
const wrapperOf = (el: HTMLElement): HTMLElement => (el.parentElement ? wrapperOf(el.parentElement) : el);

const actionFor = (init: KeyboardEventInit, target: HTMLElement = document.createElement('div')) => {
  let result: ReturnType<typeof getUndoRedoAction> = null;
  target.addEventListener('keydown', (e) => {
    result = getUndoRedoAction(e);
  });
  // a target nested in a wrapper keeps its wrapper (role="dialog") in the document
  document.body.appendChild(wrapperOf(target));
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  document.body.innerHTML = '';
  return result;
};

describe('getUndoRedoAction', () => {
  it('maps Cmd/Ctrl+Z to undo', () => {
    expect(actionFor({ key: 'z', metaKey: true })).toBe('undo');
    expect(actionFor({ key: 'z', ctrlKey: true })).toBe('undo');
  });

  it('maps Cmd/Ctrl+Shift+Z and Ctrl+Y to redo', () => {
    expect(actionFor({ key: 'Z', metaKey: true, shiftKey: true })).toBe('redo');
    expect(actionFor({ key: 'Z', ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(actionFor({ key: 'y', ctrlKey: true })).toBe('redo');
  });

  it('ignores Cmd+Y, Ctrl+Shift+Y, plain keys and Alt combos', () => {
    expect(actionFor({ key: 'y', metaKey: true })).toBeNull();
    expect(actionFor({ key: 'y', ctrlKey: true, shiftKey: true })).toBeNull();
    expect(actionFor({ key: 'z' })).toBeNull();
    expect(actionFor({ key: 'a', ctrlKey: true })).toBeNull();
    expect(actionFor({ key: 'z', ctrlKey: true, altKey: true })).toBeNull();
  });

  it('leaves native text undo alone in inputs, textareas and contenteditable', () => {
    expect(actionFor({ key: 'z', ctrlKey: true }, document.createElement('input'))).toBeNull();
    expect(actionFor({ key: 'z', metaKey: true, shiftKey: true }, document.createElement('textarea'))).toBeNull();
    expect(actionFor({ key: 'y', ctrlKey: true }, document.createElement('input'))).toBeNull();
    const editable = document.createElement('div');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(actionFor({ key: 'z', ctrlKey: true }, editable)).toBeNull();
  });

  it('does not act inside open dialogs or menus', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const button = document.createElement('button');
    dialog.appendChild(button);
    expect(actionFor({ key: 'z', ctrlKey: true }, button)).toBeNull();
  });

  it('ignores events another handler already handled', () => {
    const el = document.createElement('div');
    let result: ReturnType<typeof getUndoRedoAction> = 'undo';
    el.addEventListener('keydown', (e) => e.preventDefault());
    el.addEventListener('keydown', (e) => {
      result = getUndoRedoAction(e);
    });
    document.body.appendChild(el);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    document.body.innerHTML = '';
    expect(result).toBeNull();
  });
});
