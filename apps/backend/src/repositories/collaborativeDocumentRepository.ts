import type { Prisma } from '#prisma-client';
import { resolvePrisma, type RepositoryContext } from './baseRepository.js';

export const createCollaborativeDocumentRepository = (
  context?: RepositoryContext
) => {
  const prisma = resolvePrisma(context);

  const findUnique = <T extends Prisma.CollaborativeDocumentFindUniqueArgs>(
    args: Prisma.SelectSubset<T, Prisma.CollaborativeDocumentFindUniqueArgs>
  ) => prisma.collaborativeDocument.findUnique(args);

  const findMany = <T extends Prisma.CollaborativeDocumentFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.CollaborativeDocumentFindManyArgs>
  ) => prisma.collaborativeDocument.findMany(args);

  const create = <T extends Prisma.CollaborativeDocumentCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.CollaborativeDocumentCreateArgs>
  ) => prisma.collaborativeDocument.create(args);

  const update = <T extends Prisma.CollaborativeDocumentUpdateArgs>(
    args: Prisma.SelectSubset<T, Prisma.CollaborativeDocumentUpdateArgs>
  ) => prisma.collaborativeDocument.update(args);

  const fetchDocumentWithState = async (documentName: string) =>
    prisma.collaborativeDocument.findUnique({
      where: { documentName },
      select: { state: true, id: true, updatedAt: true },
    });

  const listDocumentNames = async () =>
    prisma.collaborativeDocument.findMany({
      select: { documentName: true, id: true },
    });

  const saveDocumentState = async (
    documentName: string,
    state: Buffer,
    idFactory: (documentName: string) => string
  ) => {
    // Prisma's generated `Bytes` type is `Uint8Array<ArrayBuffer>`, while
    // Node's `Buffer` type is generic over `ArrayBufferLike` (which also
    // covers `SharedArrayBuffer`), so TS no longer considers `Buffer`
    // structurally assignable. The runtime value is unaffected — `Buffer`
    // instances are `Uint8Array`s — this only widens the type for Prisma.
    const bytes = state as unknown as Uint8Array<ArrayBuffer>;
    return prisma.collaborativeDocument.upsert({
      where: { documentName },
      update: { state: bytes, updatedAt: new Date() },
      create: { id: idFactory(documentName), documentName, state: bytes, updatedAt: new Date() },
    });
  };

  /**
   * Read-merge-write under a per-document transaction advisory lock, so replicas storing the
   * same document serialise at the database (works through PgBouncer transaction pooling:
   * the lock is released at commit). `merge` receives the stored state (or null) and returns
   * the bytes to write, or null to skip the write. Returns whether a write happened.
   */
  const mergeAndSaveDocumentState = async (
    documentName: string,
    merge: (stored: Uint8Array | null) => Uint8Array | null,
    idFactory: (documentName: string) => string
  ): Promise<boolean> =>
    prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`collab:${documentName}`}, 0))`;
        const stored = await tx.collaborativeDocument.findUnique({
          where: { documentName },
          select: { state: true },
        });
        const next = merge(stored?.state ? new Uint8Array(stored.state) : null);
        if (!next) return false;
        const bytes = Buffer.from(next) as unknown as Uint8Array<ArrayBuffer>;
        await tx.collaborativeDocument.upsert({
          where: { documentName },
          update: { state: bytes, updatedAt: new Date() },
          create: { id: idFactory(documentName), documentName, state: bytes, updatedAt: new Date() },
        });
        return true;
      },
      { timeout: 15_000, maxWait: 10_000 }
    );

  return {
    mergeAndSaveDocumentState,
    findUnique,
    findMany,
    create,
    update,
    fetchDocumentWithState,
    listDocumentNames,
    saveDocumentState,
  };
};

export type CollaborativeDocumentRepository = ReturnType<
  typeof createCollaborativeDocumentRepository
>;

export const collaborativeDocumentRepository =
  createCollaborativeDocumentRepository();
