/**
 * A whole BATCH through the real store, CollaborationManager and Y.Doc: every part has to see what
 * the parts before it did, although the store normally catches up only a microtask later.
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
jest.mock('../config', () => ({ getApiBaseUrl: () => '', getWebSocketUrl: () => '', isCardFormsEnabled: () => true, isGridLayoutEnabled: () => true }));
jest.mock('../auth-client', () => ({ getBearerToken: () => '' }));
jest.mock('../aiChatApi', () => ({ invalidateAISchema: jest.fn() }));
jest.mock('@dculus/ui', () => ({ toastError: jest.fn() }));
jest.mock('@hocuspocus/provider', () => ({
  HocuspocusProvider: class { on = jest.fn(); off = jest.fn(); destroy = jest.fn(); disconnect = jest.fn(); },
}));

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import { createCollaborationSlice } from '../../store/slices/collaborationSlice';
import { createConditionsSlice } from '../../store/slices/conditionsSlice';
import { createFieldsSlice } from '../../store/slices/fieldsSlice';
import { createPagesSlice } from '../../store/slices/pagesSlice';
import { createSelectionSlice } from '../../store/slices/selectionSlice';
import { applyAIOp } from '../applyAIOp';

async function setup() {
  const store = create<any>()((set: any, get: any) => ({
    ...createCollaborationSlice(set, get), ...createPagesSlice(set, get), ...createFieldsSlice(set, get),
    ...createConditionsSlice(set, get), ...createSelectionSlice(set, get), setAIHighlightedFieldId: jest.fn(),
  }));
  await store.getState().initializeCollaboration('form-1');
  store.setState({ isConnected: true });
  const page = new Y.Map<any>(Object.entries({ id: 'p1', title: 'One', order: 0, fields: new Y.Array() }));
  store.getState().ydoc.getMap('formSchema').set('pages', Y.Array.from([page]));
  store.getState().syncFromYDoc();
  // Like the chat's live store
  const live = new Proxy({} as any, { get: (_target, key) => (store.getState() as any)[key] });
  const ids = (pageId: string) => store.getState().pages.find((p: any) => p.id === pageId)?.fields.map((f: any) => f.id);
  return { apply: (...ops: any[]) => applyAIOp({ type: 'BATCH', ops }, live, 'form-1'), ids };
}
const field = (fieldId: string, pageId = 'p1', insertAfterFieldId: string | null = null) =>
  ({ type: 'ADD_FIELD', fieldType: 'text', label: fieldId, fieldId, pageId, insertAfterFieldId });

describe('applyAIOp: a batch on the real store', () => {
  it('puts questions on a page the same batch adds', async () => {
    const { apply, ids } = await setup();
    apply({ type: 'ADD_PAGE', pageId: 'p2', title: 'Two', insertAfterPageId: null }, field('a', 'p2'), field('b', 'p2'));
    expect(ids('p2')).toEqual(['a', 'b']);
  });

  it('chains positions, and reorders what it just added', async () => {
    const { apply, ids } = await setup();
    apply(field('x1'), field('x2'), field('x3'));
    apply(field('a', 'p1', 'x1'), field('b', 'p1', 'a'));
    expect(ids('p1')).toEqual(['x1', 'a', 'b', 'x2', 'x3']);
    apply(field('s'), field('t'), { type: 'REORDER', scope: 'fields', pageId: 'p1', ids: ['s', 't', 'x1', 'a', 'b', 'x2', 'x3'] });
    expect(ids('p1')).toEqual(['s', 't', 'x1', 'a', 'b', 'x2', 'x3']);
  });

  it('moves several questions in order', async () => {
    const { apply, ids } = await setup();
    apply(field('x1'), field('x2'), field('x3'));
    const move = (fieldId: string, insertAfterFieldId: string) => ({ type: 'RELOCATE_FIELD', mode: 'move', fieldId, targetPageId: 'p2', insertAfterFieldId });
    apply({ type: 'ADD_PAGE', pageId: 'p2', title: 'Two', insertAfterPageId: null }, field('y1', 'p2'), field('y2', 'p2'), move('x1', 'y1'), move('x2', 'x1'));
    expect(ids('p2')).toEqual(['y1', 'x1', 'x2', 'y2']);
    expect(ids('p1')).toEqual(['x3']);
  });
});
