import * as Y from 'yjs';
import { BuilderUndoHistory } from '../builderUndoHistory';

const setup = () => {
  const ydoc = new Y.Doc();
  const states: Array<{ canUndo: boolean; canRedo: boolean }> = [];
  const history = new BuilderUndoHistory(ydoc, (s) => states.push(s));
  const map = ydoc.getMap('formSchema');
  return { ydoc, history, map, states };
};

describe('BuilderUndoHistory', () => {
  it('starts empty', () => {
    const { history } = setup();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it('undoes and redoes a local edit and reports availability', () => {
    const { ydoc, history, map, states } = setup();
    ydoc.transact(() => map.set('title', 'a'));
    expect(history.canUndo).toBe(true);
    expect(states[states.length - 1]).toEqual({ canUndo: true, canRedo: false });

    expect(history.undo()).toBe(true);
    expect(map.get('title')).toBeUndefined();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
    expect(states[states.length - 1]).toEqual({ canUndo: false, canRedo: true });

    expect(history.redo()).toBe(true);
    expect(map.get('title')).toBe('a');
    expect(history.canRedo).toBe(false);
  });

  it('keeps separate steps separate once capturing is stopped', () => {
    const { ydoc, history, map } = setup();
    ydoc.transact(() => map.set('k', 1));
    history.stopCapturing();
    ydoc.transact(() => map.set('k', 2));
    history.undo();
    expect(map.get('k')).toBe(1);
    history.undo();
    expect(map.get('k')).toBeUndefined();
  });

  it('merges rapid edits (typing) into one step', () => {
    const { ydoc, history, map } = setup();
    ydoc.transact(() => map.set('label', 'H'));
    ydoc.transact(() => map.set('label', 'He'));
    ydoc.transact(() => map.set('label', 'Hel'));
    history.undo();
    expect(map.get('label')).toBeUndefined();
  });

  it("never undoes a collaborator's edits (remote origin)", () => {
    const { ydoc, history, map } = setup();
    const remote = new Y.Doc();
    remote.getMap('formSchema').set('theirs', 'x');
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(remote), 'provider');
    expect(history.canUndo).toBe(false);

    history.stopCapturing();
    ydoc.transact(() => map.set('mine', 'y'));
    history.undo();

    expect(map.get('mine')).toBeUndefined();
    expect(map.get('theirs')).toBe('x');
    expect(history.undo()).toBe(false);
  });

  it('a new edit clears the redo stack', () => {
    const { ydoc, history, map } = setup();
    ydoc.transact(() => map.set('a', 1));
    history.undo();
    expect(history.canRedo).toBe(true);
    ydoc.transact(() => map.set('b', 2));
    expect(history.canRedo).toBe(false);
  });

  it('stops tracking after destroy', () => {
    const { ydoc, history, map } = setup();
    history.destroy();
    ydoc.transact(() => map.set('a', 1));
    expect(history.canUndo).toBe(false);
  });
});
