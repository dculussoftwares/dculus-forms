import './instrument.js';
import { sentryEnabled } from './instrument.js';
import { closeRealtimeBus } from './lib/realtimeBus.js';
import { closeSharedRedis } from './lib/redisClient.js';
import * as Sentry from '@sentry/node';
import express from 'express';
import { createServer } from 'http';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express4';
import type { ExpressContextFunctionArgument } from '@as-integrations/express4';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { clusterRateLimitStore } from './lib/redisRateLimitStore.js';
import { describeTopology } from './lib/cluster.js';
import { runExclusive } from './lib/clusterLock.js';
import depthLimit from 'graphql-depth-limit';
import { GraphQLError, validate } from 'graphql';
import { liveInsightsPubSub } from './services/liveInsightsPubSub.js';
import { createQueryCostRule } from './graphql/validationRules.js';
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node';
import { auth, DEV_ORIGINS } from './lib/better-auth.js';
import { typeDefs } from './graphql/schema.js';
import { resolvers } from './graphql/resolvers.js';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { useServer } from 'graphql-ws/use/ws';
import { healthRouter } from './routes/health.js';
import { uploadRouter } from './routes/upload.js';
import { chargebeeWebhookRouter } from './routes/chargebee-webhooks.js';
import { getEdition, isBillingEnabled } from './lib/edition.js';
import { ensureSingleOrganizationIndex, organizationCreationLockMiddleware } from './lib/selfHostedOrganization.js';
import { pixabayRouter } from './routes/pixabay.js';
import { pexelsRouter } from './routes/pexels.js';
import { ogRouter } from './routes/og.js';
import { aiChatRouter } from './routes/aiChat.js';
import { googleOAuthRouter } from './routes/google-oauth.js';
import { microsoftOAuthRouter } from './routes/microsoft-oauth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { edgeGeolocationMiddleware } from './middleware/edge-geolocation.js';
import { createBetterAuthContext } from './middleware/better-auth-middleware.js';
import { prisma } from './lib/prisma.js';
import {
  createHocuspocusServer,
  createClusterExtensions,
  shutdownCollaboration,
  COLLAB_MAX_WS_PAYLOAD_BYTES,
} from './services/hocuspocus.js';
import { appConfig, proxyConfig } from './lib/env.js';
import { resolveClientIp, createConnectionLimiter } from './lib/clientIp.js';
import { initializePluginSystem } from './plugins/index.js';
import { initializeSubscriptionSystem } from './subscriptions/index.js';
import { trackWebSocketServer, terminateTrackedWebSocketClients } from './services/collaborationConnections.js';
import { initializeAutomationEngine, shutdownAutomationEngine } from './services/automation/engine.js';
import { initializeAutomationTriggers, initializeAutomationScheduleTrigger } from './services/automation/triggerService.js';
import { startPeriodicCleanup, tempFilesMockStore } from './services/temporaryFileService.js';
import { cleanupOldAnalytics } from './services/analyticsService.js';
import { runDataRetention } from './services/dataRetentionService.js';
import { initializeProductAnalyticsSnapshot } from './services/productAnalyticsSnapshot.js';
import { setEmailSentObserver } from './services/emailService.js';
import { trackEmailSentEvent } from './lib/productAnalyticsContext.js';
import { deleteExpiredDrafts } from './services/responseDraftService.js';
import { sweepUnusedResponseUploads } from './services/responseUploadSweep.js';
import { logger } from './lib/logger.js';
import { deriveGraphQLErrorCode, sanitizeFormattedError } from './lib/graphqlErrors.js';
import { randomUUID } from 'node:crypto';
import { unwrapResolverError } from '@apollo/server/errors';

const app = express();
const httpServer = createServer(app);
const PORT = appConfig.port;

// Without this, req.ip is the reverse proxy's address and every visitor shares
// one rate-limit bucket. Set TRUST_PROXY_HOPS to the exact number of proxies in
// front of the backend so req.ip is the real client address.
if (proxyConfig.trustProxyHops !== undefined) {
  app.set('trust proxy', proxyConfig.trustProxyHops);
}

// Holds the graphql-ws dispose function so the shutdown handler can close it cleanly
let disposeGqlWs: (() => void | Promise<void>) | undefined;

// Middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'default-src': [
          "'self'",
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://embeddable-sandbox.cdn.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        // P4-09: unsafe-inline removed from script directives in production.
        // Apollo Studio (which requires it) is disabled in production anyway.
        // Style directives intentionally retain unsafe-inline — removing it
        // requires a nonce-based approach which is out of scope here.
        'script-src': [
          "'self'",
          ...(appConfig.isProduction ? [] : ["'unsafe-inline'", 'https://studio.apollographql.com']),
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://embeddable-sandbox.cdn.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'script-src-elem': [
          "'self'",
          ...(appConfig.isProduction ? [] : ["'unsafe-inline'", 'https://studio.apollographql.com']),
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://embeddable-sandbox.cdn.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'style-src': [
          "'self'",
          "'unsafe-inline'",
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://studio.apollographql.com',
          'https://fonts.googleapis.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'style-src-elem': [
          "'self'",
          "'unsafe-inline'",
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://studio.apollographql.com',
          'https://fonts.googleapis.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'font-src': ["'self'", 'https://fonts.gstatic.com'],
        'img-src': [
          "'self'",
          'data:',
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://studio.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'connect-src': [
          "'self'",
          'https://apollo-server-landing-page.cdn.apollographql.com',
          'https://studio.apollographql.com',
          'https://embeddable-sandbox.cdn.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'frame-src': [
          "'self'",
          'https://studio.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'frame-ancestors': [
          "'self'",
          'https://studio.apollographql.com',
          'https://sandbox.embed.apollographql.com',
        ],
        'manifest-src': [
          "'self'",
          'https://apollo-server-landing-page.cdn.apollographql.com',
        ],
      },
    },
  })
);
// Rate limiters — disabled in test environments so integration/E2E suites are not throttled
const isTestEnv = appConfig.nodeEnv === 'test';

// With no trusted-proxy hop count configured every visitor shares one bucket, so
// the limit has to stay high; once req.ip is the real client it can be tight.
const authLimiter = rateLimit({
  ...clusterRateLimitStore('auth'),
  windowMs: 60_000,
  max: isTestEnv ? 10_000 : proxyConfig.trustProxyHops !== undefined ? 300 : 5000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTestEnv,
  message: { error: 'Too many auth requests, please try again later' },
});

const uploadLimiter = rateLimit({
  ...clusterRateLimitStore('upload'),
  windowMs: 60_000,
  max: isTestEnv ? 10_000 : 5000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTestEnv,
  message: { error: 'Too many upload requests, please try again later' },
});

const graphqlLimiter = rateLimit({
  ...clusterRateLimitStore('graphql'),
  windowMs: 60_000,
  max: isTestEnv ? 10_000 : 5000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTestEnv,
  message: { error: 'Too many requests, please try again later' },
});

const envCorsOrigins = process.env.CORS_ORIGINS?.split(',').map(o => o.trim()).filter(Boolean) ?? [];
const apolloStudioOrigins = appConfig.isProduction
  ? []
  : ['https://studio.apollographql.com', 'https://sandbox.embed.apollographql.com'];
const allOrigins = [
  ...new Set([
    ...envCorsOrigins,
    ...(appConfig.isProduction ? [] : DEV_ORIGINS),
    ...apolloStudioOrigins,
  ]),
];

logger.info('🔧 Configured CORS origins:', allOrigins);

// Apply CORS first - this must be before ALL other middleware
app.use(
  cors({
    origin: allOrigins,
    credentials: true,
  })
);

app.use(compression());
// P3-07: Custom Morgan format — logs path without query strings (which may contain tokens)
// and omits client IP to reduce PII in logs. 'combined' format exposed both.
app.use(morgan(':method :url :status :res[content-length] - :response-time ms', {
  stream: { write: (msg: string) => logger.info(msg.trim()) }
}));

// Mount Better Auth handler AFTER CORS middleware — with rate limiting on auth routes
// Self-hosted: one organization creation at a time (see withOrganizationCreationLock).
app.post('/api/auth/organization/create', organizationCreationLockMiddleware);
app.all('/api/auth/*', authLimiter, toNodeHandler(auth));

// Bridges form-viewer's respondent Google sign-in across sites. This route is
// the OAuth `callbackURL` (same origin as the cookie better-auth's own
// /api/auth/callback/google just set), so it can call generateOneTimeToken
// server-side with no cross-site issue, then hands the token to form-viewer
// via a redirect query param — form-viewer has no cookie and no bearer token
// yet, so it can't call generateOneTimeToken itself. See
// apps/form-viewer/src/pages/OAuthCallback.tsx for the receiving end.
// Only a same-origin relative path is safe to redirect to — a bare "/x" is
// fine, but "//evil.com" and "https://evil.com" are protocol-relative/absolute
// URLs a browser will happily follow. Also reject a leading "/\" — some
// browsers normalize backslashes to slashes when parsing a URL, so "/\evil.com"
// can be reinterpreted as "//evil.com" (protocol-relative) after this check
// would otherwise have let it through.
function isSafeReturnPath(value: string): boolean {
  return /^\/[^/\\]/.test(value);
}

app.get('/respondent-oauth-callback', authLimiter, async (req, res) => {
  const formViewerUrl = process.env.FORM_VIEWER_URL || 'http://localhost:5173';
  const requestedReturnTo = req.query.returnTo;
  const returnTo = typeof requestedReturnTo === 'string' && isSafeReturnPath(requestedReturnTo) ? requestedReturnTo : '/';
  // Echoed back so form-viewer can check the sign-in was started in the same browser tab.
  const requestedNonce = req.query.nonce;
  const nonceParam =
    typeof requestedNonce === 'string' && /^[A-Za-z0-9_-]{22,128}$/.test(requestedNonce)
      ? `&nonce=${encodeURIComponent(requestedNonce)}`
      : '';

  try {
    const result = await auth.api.generateOneTimeToken({
      headers: fromNodeHeaders(req.headers),
    });
    const redirectUrl = `${formViewerUrl}/auth/callback?ott=${encodeURIComponent(result.token)}&returnTo=${encodeURIComponent(returnTo)}${nonceParam}`;
    res.redirect(redirectUrl);
  } catch (error) {
    logger.error('Failed to generate one-time token for respondent OAuth callback:', error);
    res.redirect(`${formViewerUrl}/auth/callback?error=sign_in_failed&returnTo=${encodeURIComponent(returnTo)}`);
  }
});

// Rate-limit /graphql before any body is buffered or parsed (and before the
// session lookup below), so oversized requests are throttled first.
app.use('/graphql', graphqlLimiter);

// Apply express.json() AFTER Better Auth handler
// Callers without a valid session (public form viewer, anonymous attackers) get a
// small limit. Authenticated callers keep 10 MB for legitimate large payloads
// (form schema saves, imports, AI chat context).
const GRAPHQL_BODY_LIMIT_ANONYMOUS_BYTES = 1024 * 1024;
const anonymousJsonParser = express.json({ limit: GRAPHQL_BODY_LIMIT_ANONYMOUS_BYTES });
const credentialedJsonParser = express.json({ limit: '10mb' });
app.use(async (req, res, next) => {
  // Headers alone prove nothing (`Authorization: x` is enough to fake them), so
  // the larger limit is only granted after the session is actually validated.
  // Only JSON bodies need the lookup; bodyless requests (GET /health) skip it.
  const hasJsonBody = !!req.is('application/json');
  const claimsCredentials =
    hasJsonBody &&
    (!!req.headers.authorization || /session_token/.test(req.headers.cookie ?? ''));
  let hasValidSession = false;
  if (claimsCredentials) {
    try {
      const sessionData = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
      hasValidSession = !!sessionData?.user;
    } catch {
      hasValidSession = false;
    }
  }
  (hasValidSession ? credentialedJsonParser : anonymousJsonParser)(req, res, next);
});
app.use(express.urlencoded({ extended: true }));
app.use(edgeGeolocationMiddleware);

// graphqlUploadExpress will be added in the async startServer function

// Routes
app.use('/health', healthRouter);
// Public link-preview images and gallery thumbnails (no auth).
app.use('/', ogRouter);
app.use('/', uploadLimiter, uploadRouter);
// Chargebee webhooks exist only in the cloud edition.
if (isBillingEnabled()) {
  app.use('/api', chargebeeWebhookRouter);
}
app.use('/api/ai', graphqlLimiter, aiChatRouter);
app.use('/api', pixabayRouter);
app.use('/api', pexelsRouter);
app.use('/api', googleOAuthRouter);
app.use('/api', microsoftOAuthRouter);

app.get('/api/temp-files-mock/*', (req, res) => {
  const fileKey = (req.params as any)[0];
  const file = tempFilesMockStore.get(fileKey);
  if (!file) {
    res.status(404).send('File not found');
    return;
  }
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

// Add favicon route to prevent 404 errors
app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// /debug-sentry intentionally removed — use Sentry CLI or a local test to verify Sentry connectivity

// Sentry Apollo Plugin for GraphQL transaction tracking
const sentryApolloPlugin = {
  async requestDidStart() {
    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async didResolveOperation(requestContext: any) {
        const operationName = requestContext.operationName || 'anonymous';
        const operation = requestContext.operation?.operation || 'query';
        Sentry.getCurrentScope().setTransactionName(`GraphQL ${operation}: ${operationName}`);
      },
    };
  },
};

const MAX_SUBSCRIPTIONS_PER_CONNECTION = 10;
const MAX_GRAPHQL_WS_CONNECTIONS = 2000;
const MAX_GRAPHQL_WS_CONNECTIONS_PER_IP = 20;
const clientIpConfig = { trustProxyHops: proxyConfig.trustProxyHops, trustedIpHeaders: proxyConfig.authIpAddressHeaders };
const gqlWsConnectionsPerIp = createConnectionLimiter(MAX_GRAPHQL_WS_CONNECTIONS_PER_IP);

// Shared by ApolloServer (HTTP) and graphql-ws so both enforce the same limits.
const graphqlValidationRules = [depthLimit(8), createQueryCostRule()];

// Build executable schema — shared between ApolloServer (HTTP) and graphql-ws (WebSocket)
const schema = makeExecutableSchema({ typeDefs, resolvers });

// GraphQL Server
const server = new ApolloServer({
  schema,
  introspection: !appConfig.isProduction,
  validationRules: graphqlValidationRules,
  plugins: [
    ...(sentryEnabled ? [sentryApolloPlugin] : []),
    // Only show Apollo Sandbox in local development — disable in production and
    // test/CI environments where the CDN request in v5's serverWillStart hangs.
    ...(process.env.NODE_ENV === 'development'
      ? [ApolloServerPluginLandingPageLocalDefault({
          footer: false,
          includeCookies: true,
          embed: {
            endpointIsEditable: false,
            runTelemetry: false,
            initialState: {
              pollForSchemaUpdates: true,
              sharedHeaders: { 'content-type': 'application/json' },
            },
          },
        })]
      : [ApolloServerPluginLandingPageDisabled()]),
  ],
  // Stack traces are never sent to clients, in any environment (Apollo adds them
  // by default unless NODE_ENV is exactly production/test).
  includeStacktraceInErrorResponses: false,
  formatError: (formattedError, error) => {
    const code = deriveGraphQLErrorCode(formattedError);
    const requestId = randomUUID();

    logger.error('GraphQL Error:', {
      message: formattedError.message,
      path: formattedError.path,
      code,
      requestId,
      originalError: error,
    });

    return sanitizeFormattedError(
      {
        ...formattedError,
        extensions: { ...formattedError.extensions, code },
      },
      unwrapResolverError(error),
      requestId
    );
  },
});

async function startServer() {
  // Initialize plugin system
  logger.info('🔌 Initializing plugin system...');
  initializePluginSystem();
  logger.info('✅ Plugin system initialized');

  // Initialize automation triggers — a second listener on the same plugin event emitter,
  // registered right after initializePluginSystem() (which wires up initializePluginEvents())
  logger.info('🔁 Initializing automation triggers...');
  initializeAutomationTriggers();
  logger.info('✅ Automation triggers initialized');

  logger.info(`🏷️  Edition: ${getEdition()}${isBillingEnabled() ? '' : ' (billing disabled)'}`);
  await ensureSingleOrganizationIndex();

  // email_sent product events (emailService stays free of the database layer).
  setEmailSentObserver(trackEmailSentEvent);

  // Initialize subscription system
  logger.info('💳 Initializing subscription system...');
  initializeSubscriptionSystem();
  logger.info('✅ Subscription system initialized');

  // Initialize automation engine (pg-boss) — degrades to disabled when DIRECT_URL is unset
  logger.info('⚙️  Initializing automation engine...');
  await initializeAutomationEngine();
  logger.info('✅ Automation engine initialized');

  // Registers the cron worker for `schedule`-triggerType automations (#201). Depends on
  // the automation-cron queue created by initializeAutomationEngine()'s startAutomationBoss().
  logger.info('⏰ Initializing automation schedule trigger...');
  await initializeAutomationScheduleTrigger();
  logger.info('✅ Automation schedule trigger initialized');

  // Daily org_daily_snapshot product event (pg-boss cron). Analytics must never block boot.
  await initializeProductAnalyticsSnapshot().catch((error) =>
    logger.warn('Product analytics snapshot could not be scheduled:', error)
  );

  await server.start();

  // Dynamically import graphql-upload (ESM module)
  const { default: graphqlUploadExpress } = await import(
    'graphql-upload/graphqlUploadExpress.mjs'
  );
  app.use(
    '/graphql',
    graphqlUploadExpress({ maxFileSize: 5000000, maxFiles: 10 })
  );

  // Apply Apollo Server middleware
  app.use(
    '/graphql',
    expressMiddleware(server, {
      context: async ({ req }: ExpressContextFunctionArgument) => {
        const authContext = await createBetterAuthContext(req);
        return {
          user: authContext.user,
          session: authContext.session,
          auth: authContext,
          req, // Add request object for better-auth API calls
          prisma,
        };
      },
    })
  );

  if (sentryEnabled) {
    Sentry.setupExpressErrorHandler(app);
  }

  app.use(errorHandler);

  // Create Hocuspocus Server for collaborative editing
  const hocuspocusServer = createHocuspocusServer(await createClusterExtensions());

  // Use noServer:true on both WebSocket servers and route upgrades manually.
  // If both servers share httpServer with path options, ws v8 calls abortHandshake(400)
  // on every path mismatch — which corrupts already-upgraded sockets and causes
  // "Invalid frame header" errors on the client side.
  const { WebSocketServer } = await import('ws');

  const wss = new WebSocketServer({ noServer: true, maxPayload: COLLAB_MAX_WS_PAYLOAD_BYTES });
  trackWebSocketServer(wss);
  wss.on('connection', (ws, request) => {
    logger.info('🔌 WebSocket connection established');
    // v4 handleConnection expects a Fetch API Request; bridge from Node IncomingMessage
    const host = (request.headers.host ?? 'localhost');
    const url = `http://${host}${request.url ?? '/'}`;
    const fetchHeaders = new Headers();
    const rawHeaders = request.headers as Record<string, string | string[] | undefined>;
    for (const [key, val] of Object.entries(rawHeaders)) {
      if (val === undefined) continue;
      const values = Array.isArray(val) ? val : [val];
      for (const v of values) fetchHeaders.append(key, v);
    }
    const fetchRequest = new Request(url, { headers: fetchHeaders });
    // v4 no longer auto-wires WS events; caller must forward message/close to the ClientConnection
    const clientConnection = hocuspocusServer.handleConnection(ws, fetchRequest);
    ws.on('message', (data: Buffer) => clientConnection.handleMessage(data));
    ws.on('close', (code: number, reason: Buffer) =>
      clientConnection.handleClose({ code, reason: reason.toString() })
    );
    ws.on('error', (err: Error) =>
      logger.error('[Hocuspocus] WebSocket error:', err)
    );
  });

  // GraphQL real-time subscriptions (graphql-ws) on /graphql — separate WebSocketServer from
  // Hocuspocus (/collaboration); the single upgrade router below dispatches by path.
  // graphqlLimiter (Express middleware) does not apply to WebSocket connections, so abuse is
  // bounded here instead: a per-connection cap on concurrent subscriptions, and per-form
  // coalescing of published events (services/liveInsightsPubSub.ts, max 1 event/sec).
  const gqlWss = new WebSocketServer({ noServer: true, maxPayload: GRAPHQL_BODY_LIMIT_ANONYMOUS_BYTES });
  trackWebSocketServer(gqlWss);
  ({ dispose: disposeGqlWs } = useServer(
    {
      schema,
      validate: (schema, document) => validate(schema, document, graphqlValidationRules),
      onSubscribe: (ctx) => {
        if (Object.keys(ctx.subscriptions).length >= MAX_SUBSCRIPTIONS_PER_CONNECTION) {
          return [new GraphQLError('Too many active subscriptions on this connection')];
        }
        return undefined;
      },
      context: async (ctx: {
        connectionParams?: Record<string, unknown>;
        extra?: { request?: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } } };
      }) => {
        // Same derivation as Express' req.ip: forwarding headers only count behind declared proxies.
        const headers = ctx.extra?.request?.headers ?? {};
        const req = { ip: resolveClientIp({ headers, socket: ctx.extra?.request?.socket }, clientIpConfig) };
        const anonymous = { req, auth: { user: null, session: null, isAuthenticated: false } };
        const token = ctx.connectionParams?.token as string | undefined;
        // The browser keeps the bearer token per tab (sessionStorage), so a fresh tab or a restored session
        // connects without one. Fall back to the session cookie, but only for allow-listed origins: a cookie
        // is sent by the browser on any page's WebSocket, so an unchecked Origin would let another site ride it.
        const cookie = headers['cookie'];
        const origin = headers['origin'];
        const cookieAllowed = typeof cookie === 'string' && typeof origin === 'string' && allOrigins.includes(origin);
        let sessionHeaders: Headers | null = null;
        if (token) sessionHeaders = new Headers({ authorization: `Bearer ${token}` });
        else if (cookieAllowed) sessionHeaders = new Headers({ cookie: cookie as string });
        if (!sessionHeaders) return anonymous;
        try {
          const sessionData = await auth.api.getSession({ headers: sessionHeaders });
          return {
            req,
            auth: {
              user: sessionData?.user ?? null,
              session: sessionData?.session ?? null,
              isAuthenticated: !!sessionData?.user,
            },
          };
        } catch {
          return anonymous;
        }
      },
    },
    gqlWss
  ));
  logger.info('🔌 graphql-ws subscription server listening at /graphql');

  // Single upgrade router — prevents ws v8 abortHandshake from corrupting sockets
  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = req.url?.split('?')[0];
    if (pathname === '/collaboration') {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } else if (pathname === '/graphql') {
      if (gqlWss.clients.size >= MAX_GRAPHQL_WS_CONNECTIONS) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const ip = resolveClientIp(req, clientIpConfig);
      if (!gqlWsConnectionsPerIp.acquire(ip)) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      // The raw socket always closes, even when the handshake fails, so the slot cannot leak.
      socket.once('close', () => gqlWsConnectionsPerIp.release(ip));
      gqlWss.handleUpgrade(req, socket, head, (ws) => gqlWss.emit('connection', ws, req));
    } else {
      socket.destroy();
    }
  });

  httpServer.listen(PORT, () => {
    logger.info(`🚀 Server running on http://localhost:${PORT}`);
    logger.info(`📊 GraphQL endpoint: http://localhost:${PORT}/graphql`);
    logger.info(`🤝 Hocuspocus WebSocket server integrated on port ${PORT}`);
    logger.info(`🧭 Topology: ${describeTopology()}`);
    // P3-06: Start periodic 30-min cleanup (also runs immediately on startup)
    startPeriodicCleanup();

    // Run analytics, expired-draft and unused-upload cleanup daily (every 24h)
    // In cluster mode only one replica per day wins the Redis lease and runs the jobs.
    setInterval(() => {
      void runExclusive('daily-cleanup', 23 * 60 * 60 * 1000, () => {
        cleanupOldAnalytics().catch(err => logger.warn('Analytics cleanup failed:', err));
        deleteExpiredDrafts().catch(err => logger.warn('Response draft cleanup failed:', err));
        sweepUnusedResponseUploads().catch(err => logger.warn('Response upload sweep failed:', err));
        runDataRetention().catch(err => logger.warn('Data retention job failed:', err));
      });
    }, 24 * 60 * 60 * 1000).unref(); // .unref() so it doesn't prevent process exit
  });
}

startServer().catch((error) => {
  Sentry.captureException(error);
  logger.error('Failed to start server:', error);
  process.exit(1);
});

// Container Apps gives a replica 30s after SIGTERM before SIGKILL; stay under it.
const SHUTDOWN_FORCE_EXIT_MS = 25_000;
const COLLAB_SHUTDOWN_BUDGET_MS = 12_000;

const shutdown = async (signal: string) => {
  logger.info(`${signal} received — shutting down gracefully`);
  // Force exit if graceful shutdown stalls (armed first so nothing below can outlive it)
  setTimeout(() => { logger.error('Forced shutdown after timeout'); process.exit(1); }, SHUTDOWN_FORCE_EXIT_MS).unref();
  try {
    liveInsightsPubSub.close();
    // Stop accepting new connections now; the callback fires once every connection has ended.
    const httpClosed = new Promise<void>((resolve) => httpServer.close(() => resolve()));
    // Persist and close editors before anything else: open sockets would keep close() pending,
    // and debounced edits would be lost.
    await shutdownCollaboration(COLLAB_SHUTDOWN_BUDGET_MS);
    if (disposeGqlWs) {
      await Promise.race([
        Promise.resolve(disposeGqlWs()).catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
      ]);
    }
    terminateTrackedWebSocketClients();
    httpServer.closeIdleConnections?.();
    await httpClosed;
    await server.stop();
    await shutdownAutomationEngine();
    await closeRealtimeBus().catch(() => {});
    await closeSharedRedis().catch(() => {});
    await prisma.$disconnect();
    logger.info('Graceful shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error('Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
