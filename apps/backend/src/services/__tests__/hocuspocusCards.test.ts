/**
 * Card options (layout.cards) survive Hocuspocus (JSON -> Y.Doc -> reconstructed schema).
 * Dropping layout.cards on the Y.js -> DB read would silently strip it from the viewer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Y from 'yjs';
import { getFormSchemaFromHocuspocus, initializeHocuspocusDocument } from '../hocuspocus.js';
import { collaborativeDocumentRepository } from '../../repositories/index.js';

vi.mock('../../repositories/index.js');
vi.mock('../../lib/better-auth.js', () => ({ auth: { api: {} } }));
vi.mock('../../graphql/resolvers/formSharing.js', () => ({
  checkFormAccess: vi.fn(),
  PermissionLevel: { VIEWER: 'VIEWER', EDITOR: 'EDITOR' },
}));
vi.mock('../../lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

let savedState: Buffer;

const seed = async (layout: object) => {
  vi.mocked(collaborativeDocumentRepository.saveDocumentState).mockImplementation(
    async (_name: string, state: Buffer) => {
      savedState = state;
      return undefined as never;
    }
  );
  await initializeHocuspocusDocument('form-cards', { pages: [], layout, isShuffleEnabled: false });
  vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockResolvedValue({
    state: savedState,
  } as never);
};

const layoutKeys = () => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(savedState));
  return Object.keys(doc.getMap('formSchema').toJSON().layout);
};

beforeEach(() => vi.clearAllMocks());

describe('layout.cards persistence', () => {
  const cards = { autoAdvance: false, showQuestionNumbers: false, progressStyle: 'fraction' };

  it('round-trips card options through the Y.Doc', async () => {
    await seed({ theme: 'light', pageMode: 'cards', cards });
    const schema = await getFormSchemaFromHocuspocus('form-cards');
    expect(schema.layout.cards).toEqual(cards);
  });

  it('leaves the key absent when not set', async () => {
    await seed({ theme: 'light' });
    expect(layoutKeys()).not.toContain('cards');
    const schema = await getFormSchemaFromHocuspocus('form-cards');
    expect(Object.keys(schema.layout)).not.toContain('cards');
  });

  it('drops garbage on write and on read', async () => {
    await seed({ theme: 'light', cards: { autoAdvance: 'yes', progressStyle: 'ring', extra: 1 } });
    expect(layoutKeys()).not.toContain('cards');

    await seed({ theme: 'light', cards });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(savedState));
    (doc.getMap('formSchema').get('layout') as Y.Map<unknown>).set('cards', {
      autoAdvance: false,
      progressStyle: 'ring',
      extra: 1,
    });
    savedState = Buffer.from(Y.encodeStateAsUpdate(doc));
    vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockResolvedValue({
      state: savedState,
    } as never);
    const schema = await getFormSchemaFromHocuspocus('form-cards');
    expect(schema.layout.cards).toEqual({ autoAdvance: false });
  });
});
