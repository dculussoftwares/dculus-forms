/**
 * Brand-lock reconcile wiring in Hocuspocus: attributed to the user whose
 * change altered the brand, and finished (and persisted) before a document
 * unloads, even when it is already running at that moment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';

vi.mock('../formMetadataService.js');
vi.mock('../../graphql/resolvers/formSharing.js', () => ({
  checkFormAccess: vi.fn(),
  PermissionLevel: { VIEWER: 'VIEWER', EDITOR: 'EDITOR' },
}));
vi.mock('../../lib/better-auth.js', () => ({ auth: { api: {} } }));
vi.mock('../../repositories/index.js');
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

let resolveReconcile: (changed: boolean) => void = () => undefined;
vi.mock('../brandLockGuard.js', async () => {
  const actual = await vi.importActual<typeof import('../brandLockGuard.js')>('../brandLockGuard.js');
  return {
    brandSnapshotOf: actual.brandSnapshotOf,
    reconcileFormBrand: vi.fn(() => new Promise<boolean>((resolve) => (resolveReconcile = resolve))),
  };
});

import { createHocuspocusServer } from '../hocuspocus.js';
import { reconcileFormBrand } from '../brandLockGuard.js';
import { collaborativeDocumentRepository } from '../../repositories/index.js';

const formDoc = (primaryColor: string) => {
  const doc = new Y.Doc();
  const layout = new Y.Map();
  doc.getMap('formSchema').set('layout', layout);
  layout.set('tokens', { version: 1, primaryColor });
  return doc;
};
const setColor = (doc: Y.Doc, primaryColor: string) =>
  (doc.getMap('formSchema').get('layout') as Y.Map<unknown>).set('tokens', { version: 1, primaryColor });
const editBy = (id: string) => ({ user: { id, email: `${id}@x.test`, permission: 'EDITOR' } });

describe('brand reconcile wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('attributes the reconcile to the brand change, not a later unrelated edit', async () => {
    const server = createHocuspocusServer();
    const config = server.configuration;
    const doc = formDoc('#111111');
    await config.afterLoadDocument!({ documentName: 'form-a', document: doc } as never);

    setColor(doc, '#ff0000');
    await config.onChange!({ documentName: 'form-a', document: doc, context: editBy('member-1') } as never);
    doc.getMap('formSchema').set('title', 'Unrelated');
    await config.onChange!({ documentName: 'form-a', document: doc, context: editBy('owner-1') } as never);

    vi.advanceTimersByTime(1600);
    expect(reconcileFormBrand).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reconcileFormBrand).mock.calls[0][2]).toBe('member-1');
    resolveReconcile(false);
  });

  it('waits for a running reconcile before unloading and persists its restore', async () => {
    const server = createHocuspocusServer();
    const config = server.configuration;
    const doc = formDoc('#111111');
    await config.afterLoadDocument!({ documentName: 'form-b', document: doc } as never);
    setColor(doc, '#ff0000');
    await config.onChange!({ documentName: 'form-b', document: doc, context: editBy('member-1') } as never);

    vi.advanceTimersByTime(1600); // the timer fired: the reconcile is now in flight
    expect(reconcileFormBrand).toHaveBeenCalledTimes(1);

    let unloaded = false;
    const unload = Promise.resolve(
      config.beforeUnloadDocument!({ documentName: 'form-b', document: doc } as never)
    ).then(() => (unloaded = true));
    await Promise.resolve();
    expect(unloaded).toBe(false);

    resolveReconcile(true);
    await unload;
    expect(collaborativeDocumentRepository.saveDocumentState).toHaveBeenCalledWith(
      'form-b',
      expect.any(Buffer),
      expect.any(Function)
    );
  });
});
