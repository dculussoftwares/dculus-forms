import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import {
  createClusterExtensions,
  createHocuspocusServer,
  mergeStoredState,
  persistCollaborativeDocument,
  shutdownCollaboration,
} from '../hocuspocus.js';
import { collaborativeDocumentRepository } from '../../repositories/index.js';

vi.mock('../formMetadataService.js');
vi.mock('../../graphql/resolvers/formSharing.js');
vi.mock('../../lib/better-auth.js');
vi.mock('../../repositories/index.js');
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

const docWith = (key: string, value: string, base?: Uint8Array): Y.Doc => {
  const doc = new Y.Doc();
  if (base) Y.applyUpdate(doc, base);
  doc.getMap('m').set(key, value);
  return doc;
};
const read = (update: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc.getMap('m').toJSON();
};

describe('mergeStoredState', () => {
  it('keeps edits from both writers', () => {
    const base = Y.encodeStateAsUpdate(docWith('a', '1'));
    const replicaA = docWith('b', '2', base);
    const replicaB = docWith('c', '3', base);
    const merged = mergeStoredState(Y.encodeStateAsUpdate(replicaB), replicaA);
    expect(read(merged)).toEqual({ a: '1', b: '2', c: '3' });
  });

  it('is idempotent and tolerates empty or corrupt stored state', () => {
    const live = docWith('a', '1');
    expect(read(mergeStoredState(null, live))).toEqual({ a: '1' });
    expect(read(mergeStoredState(new Uint8Array([255, 1, 2]), live))).toEqual({ a: '1' });
    const once = mergeStoredState(Y.encodeStateAsUpdate(live), live);
    expect(read(mergeStoredState(once, live))).toEqual({ a: '1' });
  });
});

describe('persistCollaborativeDocument', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(collaborativeDocumentRepository.saveDocumentState).mockResolvedValue({} as any);
  });
  afterEach(() => {
    delete process.env.REDIS_URL;
  });

  it('single-node: saves the live state without reading the stored copy', async () => {
    const doc = docWith('a', '1');
    await persistCollaborativeDocument('form-1', Y.encodeStateAsUpdate(doc), doc);
    expect(collaborativeDocumentRepository.fetchDocumentWithState).not.toHaveBeenCalled();
    const saved = vi.mocked(collaborativeDocumentRepository.saveDocumentState).mock.calls[0][1] as Buffer;
    expect(read(new Uint8Array(saved))).toEqual({ a: '1' });
  });

  it('cluster: merges what another replica stored before saving', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    const base = Y.encodeStateAsUpdate(docWith('a', '1'));
    const other = docWith('c', '3', base);
    vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockResolvedValue({
      state: Buffer.from(Y.encodeStateAsUpdate(other)),
    } as any);
    const mine = docWith('b', '2', base);
    await persistCollaborativeDocument('form-1', Y.encodeStateAsUpdate(mine), mine);
    const saved = vi.mocked(collaborativeDocumentRepository.saveDocumentState).mock.calls[0][1] as Buffer;
    expect(read(new Uint8Array(saved))).toEqual({ a: '1', b: '2', c: '3' });
  });

  it('cluster: does not write blind when the stored copy cannot be read', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockRejectedValue(new Error('db down'));
    const doc = docWith('a', '1');
    await expect(persistCollaborativeDocument('form-1', Y.encodeStateAsUpdate(doc), doc)).rejects.toThrow('db down');
    expect(collaborativeDocumentRepository.saveDocumentState).not.toHaveBeenCalled();
  });
});

describe('cluster extensions', () => {
  afterEach(() => {
    delete process.env.REDIS_URL;
  });

  it('adds nothing without REDIS_URL', async () => {
    expect(await createClusterExtensions()).toEqual([]);
  });
});

describe('shutdownCollaboration', () => {
  it('flushes pending stores, closes connections and waits for documents to unload', async () => {
    const server = createHocuspocusServer();
    const documents = new Map<string, unknown>([['form-1', {}]]);
    const fake = {
      documents,
      loadingDocuments: new Map(),
      closeConnections: vi.fn(),
      flushPendingStores: vi.fn(() => documents.clear()),
      hooks: vi.fn().mockResolvedValue(undefined),
    };
    const { registerHocuspocusServer } = await import('../collaborationConnections.js');
    registerHocuspocusServer(fake as any);
    await shutdownCollaboration(1000);
    expect(fake.closeConnections).toHaveBeenCalled();
    expect(fake.flushPendingStores).toHaveBeenCalled();
    expect(fake.hooks).toHaveBeenCalledWith('onDestroy', { instance: fake });
    expect(server).toBeDefined();
  });
});
