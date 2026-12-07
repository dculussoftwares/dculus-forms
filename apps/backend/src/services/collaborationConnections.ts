import type { Hocuspocus } from '@hocuspocus/server';
import { logger } from '../lib/logger.js';

// Kept separate from hocuspocus.ts so resolvers/services can reach the running
// server without an import cycle (hocuspocus.ts imports the sharing resolvers).
let hocuspocusServer: Hocuspocus | null = null;

export const registerHocuspocusServer = (server: Hocuspocus): void => {
  hocuspocusServer = server;
};

/** The running collaboration server, or null (tests, CLI scripts). */
export const getHocuspocusServer = (): Hocuspocus | null => hocuspocusServer;

/**
 * S13-01: drops every live collaboration socket for a form so each client must
 * re-run onAuthenticate (and so pick up changed/revoked permissions) to rejoin.
 * A no-op when no server is running (tests, CLI scripts).
 */
export const closeFormCollaborationConnections = (formId: string): void => {
  try {
    hocuspocusServer?.closeConnections(formId);
  } catch (error) {
    logger.error(`[Hocuspocus] Failed to close connections for ${formId}:`, error);
  }
};

// WebSocket servers whose sockets must be torn down on shutdown. Upgraded sockets are not tracked
// by http.Server, so without this httpServer.close() waits on every open editor/subscription socket.
type TrackedSocket = { terminate(): void };
const trackedWebSocketServers: Array<{ clients: Set<TrackedSocket> }> = [];

export const trackWebSocketServer = (wss: { clients: Set<TrackedSocket> }): void => {
  trackedWebSocketServers.push(wss);
};

/** Hard-closes every socket of the tracked servers; returns how many were open. */
export const terminateTrackedWebSocketClients = (): number => {
  let count = 0;
  for (const wss of trackedWebSocketServers) {
    for (const client of wss.clients) {
      count += 1;
      try {
        client.terminate();
      } catch (error) {
        logger.warn('[Shutdown] Failed to terminate a WebSocket client:', error);
      }
    }
  }
  return count;
};
