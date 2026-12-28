
import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router';
import { AuthProvider } from './contexts/AuthContext';
import { LocaleProvider } from './contexts/LocaleContext';
import { Toaster, LoadingSpinner } from '@dculus/ui';
import { ProtectedRoute } from './components/ProtectedRoute';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { Dashboard, FormsListDashboard } from './components/Dashboard';
import NotFound from './pages/NotFound';
import { ConnectionReturnHandler } from './components/connections/ConnectionReturnHandler';
import { PendingTemplateHandler } from './components/PendingTemplateHandler';
// Auth pages — kept as static imports (small, needed immediately on page load)
import { SignUp } from './pages/SignUp';
import { SignIn } from './pages/SignIn';
import { EmailVerification } from './pages/EmailVerification';
import { ForgotPassword } from './pages/ForgotPassword';
import { MagicLinkCallback } from './pages/MagicLinkCallback';
import { OAuthCallback } from './pages/OAuthCallback';
import { OAuthGoogleSheetsCallback } from './pages/OAuthGoogleSheetsCallback';
import InviteAcceptance from './pages/InviteAcceptance';
import { isBillingUiEnabled } from './lib/edition';

// Heavy pages — lazy-loaded to reduce initial bundle size (P2-20)
const CollaborativeFormBuilder = lazy(() =>
  import('./pages/CollaborativeFormBuilder')
);
const FormAnalytics = lazy(() => import('./pages/FormAnalytics'));
const FormSettings = lazy(() => import('./pages/FormSettings'));
const Integrations = lazy(() => import('./pages/Integrations'));
const PluginConfiguration = lazy(() => import('./pages/PluginConfiguration'));
const AutomationRedirect = lazy(() => import('./pages/AutomationRedirect'));
const ResponsesAnalytics = lazy(() => import('./pages/ResponsesAnalytics'));
const ResponsesIndividual = lazy(() => import('./pages/ResponsesIndividual'));
const ResponseEdit = lazy(() => import('./pages/ResponseEdit'));
const CreateFormWizard = lazy(() => import('./pages/CreateFormWizard'));
const FormDashboard = lazy(() => import('./pages/FormDashboard'));
const Responses = lazy(() => import('./pages/Responses'));
const EmbedPreviewSite = lazy(() => import('./pages/EmbedPreviewSite'));
const PdfTemplates = lazy(() => import('./pages/PdfTemplates'));
const PdfTemplateDesigner = lazy(() => import('./pages/PdfTemplateDesigner'));
// Billing pages — cloud edition only, so keep them out of the entry chunk.
const Pricing = lazy(() => import('./pages/Pricing').then(m => ({ default: m.Pricing })));
const CheckoutSuccess = lazy(() =>
  import('./pages/subscription/success').then(m => ({ default: m.CheckoutSuccess }))
);
const CheckoutCancel = lazy(() =>
  import('./pages/subscription/cancel').then(m => ({ default: m.CheckoutCancel }))
);
const Settings = lazy(() => import('./pages/Settings'));
// Architecture docs — lazy so the Markdown and React Flow canvas never land in
// the initial bundle for people who never open /docs.
const DocsIndex = lazy(() => import('./pages/docs/DocsIndex'));
const DocPage = lazy(() => import('./pages/docs/DocPage'));
const ResponseEditHistory = lazy(() =>
  import('./pages/ResponseEditHistory').then(m => ({ default: m.ResponseEditHistory }))
);

const RouteSpinner = () => (
  <div className="flex items-center justify-center h-screen">
    <LoadingSpinner size="lg" />
  </div>
);


function App() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <div className="min-h-screen bg-background">
          <PendingTemplateHandler />
          <ConnectionReturnHandler />
          <Routes>
          {/* Public routes — static imports, needed immediately */}
          <Route path="/signin" element={<SignIn />} />
          <Route path="/verify-email" element={<EmailVerification />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/magic-link/verify" element={<MagicLinkCallback />} />
          <Route path="/oauth/callback" element={<OAuthCallback />} />
          <Route path="/oauth/google/sheets" element={<OAuthGoogleSheetsCallback />} />
          <Route path="/invite/:invitationId" element={<InviteAcceptance />} />
          {/* Billing pages exist only in the cloud edition; self-hosted falls through to the app. */}
          {isBillingUiEnabled() && <Route path="/pricing" element={<Suspense fallback={<RouteSpinner />}><Pricing /></Suspense>} />}
          {isBillingUiEnabled() && <Route path="/subscription/success" element={<Suspense fallback={<RouteSpinner />}><CheckoutSuccess /></Suspense>} />}
          {isBillingUiEnabled() && <Route path="/subscription/cancel" element={<Suspense fallback={<RouteSpinner />}><CheckoutCancel /></Suspense>} />}

          {/* Protected routes — lazy-loaded heavy pages wrapped in Suspense (P2-20) */}
          <Route path="/" element={
            <ProtectedRoute><PageErrorBoundary><FormsListDashboard /></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/forms" element={
            <ProtectedRoute><PageErrorBoundary><FormsListDashboard /></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/*" element={
            <ProtectedRoute><PageErrorBoundary><Dashboard /></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><FormDashboard /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          {/* Sample website for trying a form's embed code, opened from the Embed tab. */}
          <Route path="/dashboard/form/:formId/embed-preview" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><EmbedPreviewSite /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/builder/:tab?" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><CollaborativeFormBuilder /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          {/* Automations tab (#233): nested canvas builder / runs views, still rendered by
              CollaborativeFormBuilder — see its automationId-based routing. */}
          <Route path="/dashboard/form/:formId/builder/automations/:automationId" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><CollaborativeFormBuilder /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/builder/automations/:automationId/runs" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><CollaborativeFormBuilder /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/analytics" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><FormAnalytics /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/settings" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><FormSettings /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/integrations" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><Integrations /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/integrations/configure/:pluginType" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><PluginConfiguration /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/integrations/:pluginId/edit" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><PluginConfiguration /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          {/* Old standalone automations routes redirect into the builder shell (#233). */}
          <Route path="/dashboard/form/:formId/automations" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><AutomationRedirect kind="list" /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/automations/:automationId" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><AutomationRedirect kind="builder" /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/automations/:automationId/runs" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><AutomationRedirect kind="runs" /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/pdf-templates" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><PdfTemplates /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/pdf-templates/:templateId" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><PdfTemplateDesigner /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/settings/:section?" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><Settings /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/forms/create" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><CreateFormWizard /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/responses" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><Responses /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/responses/:responseId/edit" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><ResponseEdit /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/responses/:responseId/history" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><ResponseEditHistory /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/responses/analytics" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><ResponsesAnalytics /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/dashboard/form/:formId/responses/individual" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><ResponsesIndividual /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/forms/:id/responses" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><Responses /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/responses" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><Responses /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          {/* Architecture docs ("How Dculus Works") — /docs and /docs/:slug.
              More specific than the /* catch-all, so ranking picks these first. */}
          <Route path="/docs" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><DocsIndex /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          <Route path="/docs/:slug" element={
            <ProtectedRoute><PageErrorBoundary><Suspense fallback={<RouteSpinner />}><DocPage /></Suspense></PageErrorBoundary></ProtectedRoute>
          } />
          {/* Templates is now nested under Dashboard */}
          {/* Anything else is a real 404 (not the dashboard under a wrong URL) */}
          <Route path="*" element={
            <ProtectedRoute><PageErrorBoundary><NotFound /></PageErrorBoundary></ProtectedRoute>
          } />
          </Routes>
          <Toaster />
        </div>
      </AuthProvider>
    </LocaleProvider>
  );
}

export default App; 
