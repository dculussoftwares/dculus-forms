import { Prisma } from '#prisma-client';
import { resolvePrisma, type RepositoryContext } from './baseRepository.js';

/** Everything except `credentials`, so no ordinary read can carry a token out of this layer. */
const CONNECTION_SELECT = {
  id: true,
  organizationId: true,
  provider: true,
  accountEmail: true,
  shared: true,
  status: true,
  connectedById: true,
  createdAt: true,
  updatedAt: true,
  connectedBy: { select: { id: true, name: true } },
} satisfies Prisma.ConnectionSelect;

export type ConnectionRecord = Prisma.ConnectionGetPayload<{ select: typeof CONNECTION_SELECT }>;

export const createConnectionRepository = (context?: RepositoryContext) => {
  const prisma = resolvePrisma(context);

  const findById = async (id: string): Promise<ConnectionRecord | null> =>
    prisma.connection.findUnique({ where: { id }, select: CONNECTION_SELECT });

  const listByIds = async (ids: string[]): Promise<ConnectionRecord[]> =>
    ids.length === 0 ? [] : prisma.connection.findMany({ where: { id: { in: ids } }, select: CONNECTION_SELECT });

  const listByOrganization = async (organizationId: string, provider?: string): Promise<ConnectionRecord[]> =>
    prisma.connection.findMany({
      where: { organizationId, ...(provider ? { provider } : {}) },
      select: CONNECTION_SELECT,
      orderBy: { createdAt: 'asc' },
    });

  /** The only read that returns tokens. Call it from services/connectionCredentials.ts only. */
  const findWithCredentials = async (id: string) => prisma.connection.findUnique({ where: { id } });

  const updateCredentials = async (id: string, credentials: Prisma.InputJsonValue): Promise<void> => {
    await prisma.connection.update({ where: { id }, data: { credentials, status: 'ACTIVE' }, select: { id: true } });
  };

  const setStatus = async (id: string, status: 'ACTIVE' | 'NEEDS_RECONNECT'): Promise<void> => {
    await prisma.connection.updateMany({ where: { id }, data: { status } });
  };

  /** Connecting the same provider account again repairs the existing row (and keeps its sharing). */
  const upsertForUser = async (input: {
    id: string;
    organizationId: string;
    provider: string;
    accountEmail: string;
    connectedById: string;
    credentials: Prisma.InputJsonValue;
  }): Promise<ConnectionRecord> => {
    const { organizationId, provider, accountEmail, connectedById, credentials } = input;
    return prisma.connection.upsert({
      where: {
        organizationId_provider_accountEmail_connectedById: { organizationId, provider, accountEmail, connectedById },
      },
      create: input,
      update: { credentials, status: 'ACTIVE' },
      select: CONNECTION_SELECT,
    });
  };

  const setShared = async (id: string, shared: boolean): Promise<ConnectionRecord> =>
    prisma.connection.update({ where: { id }, data: { shared }, select: CONNECTION_SELECT });

  const deleteById = async (id: string): Promise<void> => {
    await prisma.connection.deleteMany({ where: { id } });
  };

  /** Holds off `lockForDelete` until the transaction ends; for writing a graph that names these accounts. */
  const lockForUse = async (ids: string[]): Promise<void> => {
    for (const id of [...ids].sort()) {
      await prisma.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`connection-use:${id}`}, 0))`
      );
    }
  };

  /** Waits for graphs being written with this account. Not the row lock, which a token refresh holds. */
  const lockForDelete = async (id: string): Promise<void> => {
    await prisma.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`connection-use:${id}`}, 0))`
    );
  };

  /** Automations of live forms whose published or draft graph has a step using this connection. */
  const listUsage = async (connectionId: string, organizationId: string, actionType: string) => {
    const usesConnection = JSON.stringify({ nodes: [{ type: 'action', data: { actionType, config: { connectionId } } }] });
    return prisma.$queryRaw<Array<{ automationId: string; automationName: string; formId: string; formTitle: string }>>(
      Prisma.sql`
        SELECT a.id AS "automationId", a.name AS "automationName", f.id AS "formId", f.title AS "formTitle"
        FROM "automation" a
        JOIN "form" f ON f.id = a."formId"
        WHERE a."organizationId" = ${organizationId}
          AND f."deletedAt" IS NULL
          AND (a.graph @> ${usesConnection}::jsonb OR a."draftGraph" @> ${usesConnection}::jsonb)
        ORDER BY f.title, a.name
      `
    );
  };

  /**
   * Takes the row lock without waiting; false when another worker holds it (or the row is gone).
   * A row lock rather than an advisory one, so a reconnect landing mid-refresh waits and wins
   * instead of being overwritten by the older grant's token.
   */
  const tryLockForRefresh = async (id: string): Promise<boolean> => {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT id FROM "connection" WHERE id = ${id} FOR UPDATE SKIP LOCKED`
    );
    return rows.length > 0;
  };

  return {
    findById,
    listByIds,
    listByOrganization,
    findWithCredentials,
    updateCredentials,
    setStatus,
    upsertForUser,
    setShared,
    deleteById,
    lockForUse,
    lockForDelete,
    listUsage,
    tryLockForRefresh,
  };
};

export const connectionRepository = createConnectionRepository();
