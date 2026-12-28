import 'dotenv/config';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { appConfig } from './lib/env.js';
import { withoutQueryStrings } from './lib/sentryScrub.js';

const sentryDsn = process.env.SENTRY_DSN;

if (sentryDsn) {
  const isProd = appConfig.isProduction;
  const tracesSampleRate = isProd ? 0.1 : 1.0;
  const profilingSampleRate = isProd ? 0.05 : 1.0;

  Sentry.init({
    dsn: sentryDsn,
    // SENTRY_ENVIRONMENT separates deployments that all run NODE_ENV=production (e.g. dev vs prod).
    environment: process.env.SENTRY_ENVIRONMENT || appConfig.nodeEnv,
    sendDefaultPii: false,
    // The SDK attaches full request and outgoing URLs whatever `sendDefaultPii` says. A transaction
    // event carries its spans, and both kinds carry the breadcrumbs.
    beforeSend: withoutQueryStrings,
    beforeSendTransaction: withoutQueryStrings,
    beforeSendLog: withoutQueryStrings,
    // Capture fewer transactions in production to limit noise
    tracesSampleRate,
    profileSessionSampleRate: profilingSampleRate,
    profileLifecycle: 'trace',
    integrations: [
      Sentry.expressIntegration(),
      Sentry.graphqlIntegration(),
      nodeProfilingIntegration(),
      Sentry.consoleLoggingIntegration({ levels: ['log', 'warn', 'error'] }),
    ],
    enableLogs: true,
  });
} else if (appConfig.isDevelopment) {
  console.warn('Sentry DSN not provided; error monitoring is disabled.');
}

export const sentryEnabled = Boolean(sentryDsn);
