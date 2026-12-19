/**
 * Builder undo/redo through the real store slices against a real Y.Doc: field add / delete /
 * reorder / duplicate / settings edit, page add / delete / reorder, the delete-undo toast, and
 * collaborators' edits staying out of the history.
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
jest.mock('../../../lib/config', () => ({ getWebSocketUrl: () => '' }));
jest.mock('../../../lib/auth-client', () => ({ getBearerToken: () => '' }));
jest.mock('@dculus/ui', () => ({ toastError: jest.fn() }));

const mockDoc: { current: any } = { current: null };
jest.mock('../../collaboration/CollaborationManager', () => {
  const actual = jest.requireActual('../../collaboration/CollaborationManager');
  class FakeManager {
    initialize = async () => undefined;
    getYDoc = () => mockDoc.current;
    isConnected = () => true;
    disconnect = () => undefined;
  }
  return { ...actual, CollaborationManager: FakeManager };
});

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import { FieldType } from '@dculus/types';
import { extractFieldData } from '../../collaboration/CollaborationManager';
import { createCollaborationSlice } from '../collaborationSlice';
import { createFieldsSlice } from '../fieldsSlice';
import { createPagesSlice } from '../pagesSlice';
import { createSelectionSlice } from '../selectionSlice';

const pagesOf = (ydoc: Y.Doc) => ydoc.getMap('formSchema').get('pages') as Y.Array<Y.Map<any>>;
const pageIds = (ydoc: Y.Doc) => pagesOf(ydoc).toArray().map((p) => p.get('id'));
const fieldsOf = (ydoc: Y.Doc, pageId: string) =>
  (pagesOf(ydoc).toArray().find((p) => p.get('id') === pageId)!.get('fields') as Y.Array<Y.Map<any>>)
    .toArray()
    .map((m) => extractFieldData(m));
const liveIds = (ydoc: Y.Doc, pageId: string) =>
  fieldsOf(ydoc, pageId).filter((f) => !f.deleted).map((f) => f.id);

async function setup() {
  const ydoc = new Y.Doc();
  mockDoc.current = ydoc;
  const pagesArray = new Y.Array<Y.Map<any>>();
  ydoc.getMap('formSchema').set('pages', pagesArray);
  const pageMap = new Y.Map<any>();
  pageMap.set('id', 'p1');
  pageMap.set('title', 'Page 1');
  pageMap.set('order', 0);
  pageMap.set('fields', new Y.Array());
  pagesArray.push([pageMap]);

  const store = create<any>()((set, get) => ({
    ...createCollaborationSlice(set, get),
    ...createPagesSlice(set, get),
    ...createFieldsSlice(set, get),
    ...createSelectionSlice(set, get),
  }));
  await store.getState().initializeCollaboration('form-1');
  store.setState({ isConnected: true });
  return { ydoc, store, act: () => store.getState() };
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

// addField generates its own id; add a field and return it
const add = (ydoc: Y.Doc, act: () => any, label: string): string => {
  const before = new Set(liveIds(ydoc, 'p1'));
  act().addField('p1', FieldType.TEXT_INPUT_FIELD, { label });
  return liveIds(ydoc, 'p1').find((id) => !before.has(id))!;
};

// Edits closer than the 500 ms capture window merge into one step; wait it out to split them.
// (Real time on purpose: Y.UndoManager reads lib0's Date.now captured at import, so fake timers don't reach it.)
const nextStep = () => new Promise<void>((resolve) => setTimeout(resolve, 520));

describe('builder undo/redo', () => {
  it('has nothing to undo or redo at the start', async () => {
    const { act } = await setup();
    expect(act().canUndo).toBe(false);
    expect(act().canRedo).toBe(false);
    expect(act().undo()).toBe(false);
    expect(act().redo()).toBe(false);
  });

  it('undoes and redoes adding a field', async () => {
    const { ydoc, act } = await setup();
    const f1 = add(ydoc, act, 'Name');
    expect(liveIds(ydoc, 'p1')).toEqual([f1]);
    expect(act().canUndo).toBe(true);

    expect(act().undo()).toBe(true);
    expect(fieldsOf(ydoc, 'p1')).toHaveLength(0);
    expect(act().canUndo).toBe(false);
    expect(act().canRedo).toBe(true);

    expect(act().redo()).toBe(true);
    expect(liveIds(ydoc, 'p1')).toEqual([f1]);
  });

  it('undoes a field setting edit', async () => {
    const { ydoc, act } = await setup();
    const f1 = add(ydoc, act, 'Name');
    await nextStep();
    act().updateField('p1', f1, { label: 'Full name' });
    expect(fieldsOf(ydoc, 'p1')[0].label).toBe('Full name');
    act().undo();
    expect(fieldsOf(ydoc, 'p1')[0].label).toBe('Name');
    act().redo();
    expect(fieldsOf(ydoc, 'p1')[0].label).toBe('Full name');
  });

  it('undoes delete, reorder and duplicate', async () => {
    const { ydoc, act } = await setup();
    const a = add(ydoc, act, 'A');
    const b = add(ydoc, act, 'B');

    await nextStep();
    act().reorderFields('p1', 0, 1);
    expect(liveIds(ydoc, 'p1')).toEqual([b, a]);
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([a, b]);

    await nextStep();
    act().duplicateField('p1', a);
    expect(liveIds(ydoc, 'p1')).toHaveLength(3);
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([a, b]);

    await nextStep();
    act().removeField('p1', a);
    expect(liveIds(ydoc, 'p1')).toEqual([b]);
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([a, b]);
  });

  it('the delete toast "Undo" after Cmd+Z is a no-op, and before Cmd+Z it re-deletes on Cmd+Z', async () => {
    const { ydoc, act } = await setup();
    const a = add(ydoc, act, 'A');
    await nextStep();
    act().removeField('p1', a);

    // Cmd+Z first, then the (still visible) toast button
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([a]);
    const redoable = act().canRedo;
    expect(act().restoreField('p1', { id: a } as any, 0)).toBe(true);
    expect(liveIds(ydoc, 'p1')).toEqual([a]);
    // nothing new was written: redo stack is intact, so Cmd+Shift+Z still re-deletes
    expect(act().canRedo).toBe(redoable);
    act().redo();
    expect(liveIds(ydoc, 'p1')).toEqual([]);

    // Toast first: restoring is one step, Cmd+Z then undoes the restore (field gone again)
    await nextStep();
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([a]);
    await nextStep();
    act().removeField('p1', a);
    await nextStep();
    act().restoreField('p1', { id: a } as any, 0);
    expect(liveIds(ydoc, 'p1')).toEqual([a]);
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual([]);
  });

  it("does not undo a collaborator's edits", async () => {
    const { ydoc, act } = await setup();
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(ydoc));
    const remotePage = (remote.getMap('formSchema').get('pages') as Y.Array<Y.Map<any>>).get(0);
    remote.transact(() => {
      const f = new Y.Map<any>();
      f.set('id', 'theirs');
      f.set('type', FieldType.TEXT_INPUT_FIELD);
      f.set('label', 'Theirs');
      (remotePage.get('fields') as Y.Array<Y.Map<any>>).push([f]);
    });
    Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(remote), 'provider');
    expect(liveIds(ydoc, 'p1')).toEqual(['theirs']);
    expect(act().canUndo).toBe(false);

    const mine = add(ydoc, act, 'Mine');
    expect(liveIds(ydoc, 'p1')).toEqual(['theirs', mine]);
    act().undo();
    expect(liveIds(ydoc, 'p1')).toEqual(['theirs']);
    expect(act().undo()).toBe(false);
  });

  it('undoes page add, reorder and delete', async () => {
    const { ydoc, act, store } = await setup();
    act().addEmptyPage();
    const [, second] = pageIds(ydoc);
    expect(pageIds(ydoc)).toHaveLength(2);

    await nextStep();
    act().reorderPages(0, 1);
    expect(pageIds(ydoc)).toEqual([second, 'p1']);
    act().undo();
    expect(pageIds(ydoc)).toEqual(['p1', second]);

    await nextStep();
    store.setState({ pages: [{ id: 'p1' }, { id: second }] }); // removePage guards on the observer-fed pages
    act().removePage(second);
    expect(pageIds(ydoc)).toEqual(['p1']);
    act().undo();
    expect(pageIds(ydoc)).toEqual(['p1', second]);

    act().undo(); // the page add
    act().undo();
    expect(pageIds(ydoc)).toEqual(['p1']);
  });

  it('moves the selection off a field that undo removed', async () => {
    const { ydoc, act, store } = await setup();
    const f1 = add(ydoc, act, 'A');
    store.setState({ pages: [{ id: 'p1', fields: [{ id: f1 }] }] });
    act().setSelectedField(f1);
    expect(act().selectedFieldId).toBe(f1);

    act().undo();
    store.setState({ pages: [{ id: 'p1', fields: [] }] });
    await Promise.resolve();
    expect(act().selectedFieldId).toBeNull();
    expect(act().selectedPageId).toBe('p1');
  });

  it('drops history and disables undo on disconnect', async () => {
    const { ydoc, act } = await setup();
    add(ydoc, act, 'A');
    expect(act().canUndo).toBe(true);
    act().disconnectCollaboration();
    await new Promise((resolve) => setTimeout(resolve, 350)); // teardown flush delay
    expect(act().canUndo).toBe(false);
    expect(act().undo()).toBe(false);
  });
});
