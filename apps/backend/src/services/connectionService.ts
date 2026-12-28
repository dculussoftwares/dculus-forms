import { createGraphQLError } from '#graphql-errors';
import type { Prisma } from '#prisma-client';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { generateId } from '@dculus/utils';
import { prisma } from '../lib/prisma.js';
import { issueConnectionTicket, type ConnectionIntent, type ConnectionProvider } from '../lib/connectionTicket.js';
import { sanitizeReturnPath } from '../lib/oauthState.js';
import { withPrisma, type RepositoryContext } from '../repositories/baseRepository.js';
import {
  connectionRepository,
  createConnectionRepository,
  type ConnectionRecord,
} from '../repositories/connectionRepository.js';
import { memberRepository } from '../repositories/memberRepository.js';
import { listSheetNodes, SHEET_ACTIONS } from './automation/sheetGraph.js';
import type { ConnectionFacts } from './automation/graphValidator.js';
import { getConnectionAccessToken } from './connectionCredentials.js';

export interface ConnectionToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  email: string;
}

/** What the API returns about a connection. Never carries credentials. */
export interface ConnectionView {
  id: string;
  provider: string;
  accountEmail: string;
  shared: boolean;
  status: string;
  connectedBy: { id: string; name: string } | null;
  isMine: boolean;
  /** See usage, stop sharing, delete when unused. */
  canManage: boolean;
  /** Start sharing: only ever the connector's own decision. */
  canShare: boolean;
  needsReplacing: boolean;
  createdAt: string;
}

const PROVIDER_ENV: Record<ConnectionProvider, string[]> = {
  google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
  microsoft: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_REDIRECT_URI'],
};

const parseProvider = (provider: string): ConnectionProvider => {
  if (provider === 'google' || provider === 'microsoft') return provider;
  throw createGraphQLError(`Unknown provider: ${provider}`, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
};

const notFound = () => createGraphQLError('Account not found', GRAPHQL_ERROR_CODES.CONNECTION_NOT_FOUND);

/** Mine or shared. Organization owners get no exception: a private account is the connector's alone. */
export const canUseConnection = (
  connection: Pick<ConnectionRecord, 'connectedById' | 'shared'>,
  userId: string
): boolean => connection.shared || connection.connectedById === userId;

const loadOrganizationRoles = async (organizationId: string): Promise<Map<string, string>> => {
  const members = await memberRepository.findMany({
    where: { organizationId },
    select: { userId: true, role: true },
  });
  return new Map(members.map((member) => [member.userId, member.role]));
};

const isOwnerRole = (role: string | undefined): boolean => !!role?.split(',').some((part) => part.trim() === 'owner');

const toView = (connection: ConnectionRecord, userId: string, roles: Map<string, string>): ConnectionView => {
  const isMine = connection.connectedById === userId;
  return {
    id: connection.id,
    provider: connection.provider,
    accountEmail: connection.accountEmail,
    shared: connection.shared,
    status: connection.status,
    connectedBy: connection.connectedBy,
    isMine,
    canManage: isMine || isOwnerRole(roles.get(userId)),
    canShare: isMine && roles.has(userId),
    needsReplacing: !connection.connectedById || !roles.has(connection.connectedById),
    createdAt: connection.createdAt.toISOString(),
  };
};

/** Called by the OAuth callback once the browser proved to be the intent's user. */
export const saveConnection = async (
  intent: ConnectionIntent,
  token: ConnectionToken
): Promise<{ connection: ConnectionRecord; reconnected: boolean }> => {
  const id = generateId();
  const connection = await connectionRepository.upsertForUser({
    id,
    organizationId: intent.organizationId,
    provider: intent.provider,
    accountEmail: token.email.trim().toLowerCase(),
    connectedById: intent.userId,
    credentials: {
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresAt: token.expiresAt,
    } satisfies Prisma.InputJsonObject,
  });
  return { connection, reconnected: connection.id !== id };
};

/** Backend path that starts the flow. The caller must already be a verified member of the organization. */
export const startConnection = async (
  userId: string,
  input: { organizationId: string; provider: string; returnTo: string }
): Promise<string> => {
  const provider = parseProvider(input.provider);
  if (PROVIDER_ENV[provider].some((name) => !process.env[name])) {
    throw createGraphQLError(
      'This account type is not set up on this server',
      GRAPHQL_ERROR_CODES.CONNECTION_PROVIDER_UNAVAILABLE
    );
  }
  const ticket = await issueConnectionTicket('start', {
    userId,
    organizationId: input.organizationId,
    provider,
    returnTo: sanitizeReturnPath(input.returnTo),
  });
  return `/api/integrations/${provider}/auth?ticket=${encodeURIComponent(ticket)}`;
};

/** Accounts the member may use, plus (for organization owners) the ones that need replacing. */
export const listConnections = async (
  userId: string,
  organizationId: string,
  provider?: string | null
): Promise<ConnectionView[]> => {
  const [connections, roles] = await Promise.all([
    connectionRepository.listByOrganization(organizationId, provider ? parseProvider(provider) : undefined),
    loadOrganizationRoles(organizationId),
  ]);
  const isOwner = isOwnerRole(roles.get(userId));
  return connections
    .map((connection) => ({ connection, view: toView(connection, userId, roles) }))
    .filter(({ connection, view }) => canUseConnection(connection, userId) || (isOwner && view.needsReplacing))
    .map(({ view }) => view);
};

/** The connection, for a member who manages it. Everyone else learns only that they may not. */
const requireManageable = async (id: string, userId: string) => {
  const connection = await connectionRepository.findById(id);
  if (!connection) throw notFound();
  const roles = await loadOrganizationRoles(connection.organizationId);
  // Outside the organization the id must look like any unknown one.
  if (!roles.has(userId)) throw notFound();
  const view = toView(connection, userId, roles);
  if (!view.canManage) {
    throw createGraphQLError(
      'Only the person who connected this account or an organization owner can do this',
      GRAPHQL_ERROR_CODES.CONNECTION_NOT_ALLOWED
    );
  }
  return { connection, view, roles };
};

const usageOf = (connection: ConnectionRecord, repository = connectionRepository) => {
  const actionType = Object.entries(SHEET_ACTIONS).find(([, action]) => action.provider === connection.provider)?.[0];
  return actionType ? repository.listUsage(connection.id, connection.organizationId, actionType) : [];
};

export const getConnectionUsage = async (id: string, userId: string) => {
  const { connection } = await requireManageable(id, userId);
  return usageOf(connection);
};

export const setConnectionShared = async (id: string, shared: boolean, userId: string) => {
  const { connection, view, roles } = await requireManageable(id, userId);
  if (shared && !view.canShare) {
    throw createGraphQLError(
      'Only the person who connected this account can share it',
      GRAPHQL_ERROR_CODES.CONNECTION_NOT_ALLOWED
    );
  }
  const updated = await connectionRepository.setShared(connection.id, shared);
  return { connection: updated, view: toView(updated, userId, roles) };
};

export const deleteConnection = async (id: string, userId: string): Promise<ConnectionRecord> => {
  const { connection } = await requireManageable(id, userId);
  await prisma.$transaction(
    async (tx) => {
      const repository = createConnectionRepository(withPrisma(tx as any));
      await repository.lockForDelete(connection.id);
      const usage = await usageOf(connection, repository);
      if (usage.length > 0) {
        throw createGraphQLError('This account is used by automations', GRAPHQL_ERROR_CODES.CONNECTION_IN_USE, {
          extensions: { automations: usage },
        });
      }
      await repository.deleteById(connection.id);
    },
    // Deleting the row waits for a token refresh that holds it.
    { maxWait: 10_000, timeout: 20_000 }
  );
  return connection;
};

/**
 * Runs `write`, which stores a graph naming these accounts, so that none of them can be deleted
 * between the check that found them and the write. `write` must use the context it is given.
 */
export const writeUsingConnections = async <T>(
  connectionIds: Iterable<string>,
  write: (context?: RepositoryContext) => Promise<T>
): Promise<T> => {
  const ids = [...new Set(connectionIds)];
  if (ids.length === 0) return write();
  return prisma.$transaction(async (tx) => {
    const context = withPrisma(tx as any);
    const repository = createConnectionRepository(context);
    await repository.lockForUse(ids);
    if ((await repository.listByIds(ids)).length !== ids.length) throw notFound();
    return write(context);
  });
};

/** For the provider's folder picker, which runs in the browser. Only ever given to the connector. */
export const getPickerToken = async (id: string, userId: string): Promise<string> => {
  const connection = await connectionRepository.findById(id);
  if (!connection || connection.connectedById !== userId) throw notFound();
  if (!(await loadOrganizationRoles(connection.organizationId)).has(userId)) throw notFound();
  try {
    return await getConnectionAccessToken({
      id,
      organizationId: connection.organizationId,
      provider: parseProvider(connection.provider),
    });
  } catch (error) {
    if ((error as { nonRetryable?: boolean }).nonRetryable) {
      throw createGraphQLError('Connect this account again', GRAPHQL_ERROR_CODES.CONNECTION_NEEDS_RECONNECT);
    }
    throw error;
  }
};

/**
 * The account a step uses, for "Connected by <name>". The caller has already been cleared for the
 * automation; the account's email is blanked when they may neither use nor manage it.
 */
export const getStepConnection = async (
  automation: { organizationId: string },
  graph: unknown,
  nodeId: string,
  userId: string
): Promise<ConnectionView | null> => {
  const connectionId = listSheetNodes(graph).find((node) => node.id === nodeId)?.connectionId;
  if (!connectionId) return null;
  const connection = await connectionRepository.findById(connectionId);
  if (!connection || connection.organizationId !== automation.organizationId) return null;
  const view = toView(connection, userId, await loadOrganizationRoles(connection.organizationId));
  return canUseConnection(connection, userId) || view.canManage ? view : { ...view, accountEmail: '' };
};

/**
 * What the graph check needs to know about every account named in `graph`. `userId` null means
 * "nobody is choosing accounts now" (e.g. switching an unchanged automation back on).
 */
export const loadConnectionFacts = async (
  graph: unknown,
  organizationId: string,
  userId: string | null
): Promise<ConnectionFacts> => {
  const ids = listSheetNodes(graph)
    .map((node) => node.connectionId)
    .filter((id) => id !== '');
  const connections = ids.length > 0 ? await connectionRepository.listByIds([...new Set(ids)]) : [];
  return new Map(
    connections
      .filter((connection) => connection.organizationId === organizationId)
      .map((connection) => [
        connection.id,
        { provider: connection.provider, usable: userId !== null && canUseConnection(connection, userId) },
      ])
  );
};

/** Ids among `graph`'s accounts that the user may use, for keeping them in a copy. */
export const listUsableConnectionIds = async (
  graph: unknown,
  organizationId: string,
  userId: string
): Promise<Set<string>> => {
  const facts = await loadConnectionFacts(graph, organizationId, userId);
  return new Set([...facts].filter(([, fact]) => fact.usable).map(([id]) => id));
};

/** The same question for one account, asked when a step is about to run with it. */
export const canUseConnectionId = async (
  id: string,
  organizationId: string,
  userId: string,
  context?: RepositoryContext
): Promise<boolean> => {
  const connection = await createConnectionRepository(context).findById(id);
  return !connection || connection.organizationId !== organizationId || canUseConnection(connection, userId);
};

/** Whether the user may use every account the graph's steps would run with. A deleted account runs nothing. */
export const canUseStepAccounts = async (graph: unknown, organizationId: string, userId: string): Promise<boolean> =>
  [...(await loadConnectionFacts(graph, organizationId, userId)).values()].every((fact) => fact.usable);
