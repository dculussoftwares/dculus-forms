import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { ApolloProvider } from '@apollo/client/react';
import * as Sentry from '@sentry/react';
import { getRuntimeConfig, initOpenPanel } from '@dculus/utils';
import App from './App';
import { client } from './services/apolloClient';
import { capturePendingTemplateFromUrl } from './lib/pendingTemplate';
import { getOpenPanelApiUrl, getOpenPanelClientId } from './lib/config';
import './index.css';
import './styles.css';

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

// Product analytics (no-op without VITE_OPENPANEL_CLIENT_ID).
initOpenPanel({ clientId: getOpenPanelClientId(), apiUrl: getOpenPanelApiUrl(), app: 'form-app' });

// Before routing: remember ?template=<slug> from dculus.com template pages.
capturePendingTemplateFromUrl();

// A data router (instead of <BrowserRouter>) so `useBlocker` can guard unsaved edits.
// App owns all route definitions, so a single splat route renders it unchanged.
const router = createBrowserRouter([{ path: '*', element: <App /> }]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ApolloProvider client={client}>
      <RouterProvider router={router} />
    </ApolloProvider>
  </React.StrictMode>
); 