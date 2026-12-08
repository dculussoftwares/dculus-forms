import React from 'react';
import ReactDOM from 'react-dom/client';
import { ApolloProvider } from '@apollo/client/react';
import * as Sentry from '@sentry/react';
import { BrowserRouter } from 'react-router';
import App from './App.tsx';
import { AuthProvider } from './hooks/useAuth';
import { LocaleProvider } from './contexts/LocaleContext';
import { client } from './services/apolloClient';
import { Toaster } from '@dculus/ui';
import { getRuntimeConfig, initOpenPanel } from '@dculus/utils';
import { getOpenPanelApiUrl, getOpenPanelClientId } from './lib/config';
import './index.css';

const sentryDsn = getRuntimeConfig('VITE_SENTRY_DSN', import.meta.env.VITE_SENTRY_DSN);
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    // VITE_SENTRY_ENVIRONMENT (prod/dev) comes from /config.js; one build serves every environment.
    environment: getRuntimeConfig('VITE_SENTRY_ENVIRONMENT', import.meta.env.VITE_SENTRY_ENVIRONMENT) || import.meta.env.MODE,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: import.meta.env.DEV ? 1.0 : 0.1,
  });
}

// Product analytics, page views only (no-op without VITE_OPENPANEL_CLIENT_ID).
initOpenPanel({ clientId: getOpenPanelClientId(), apiUrl: getOpenPanelApiUrl(), app: 'admin-app' });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LocaleProvider>
      <ApolloProvider client={client}>
        <AuthProvider>
          <BrowserRouter>
            <App />
            <Toaster />
          </BrowserRouter>
        </AuthProvider>
      </ApolloProvider>
    </LocaleProvider>
  </React.StrictMode>
);