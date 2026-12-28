import 'dotenv/config';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { appConfig } from './lib/env.js';
import { scrubForSentry } from './lib/sentryScrub.js';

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
    // `sendDefaultPii` alone does not decide what is attached about a request. A transaction event
    // carries its spans, and both kinds of event carry the breadcrumbs.
    beforeSend: scrubForSentry,
    beforeSendTransaction: scrubForSentry,
    beforeSendLog: scrubForSentry,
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
