import React from 'react';
import { Navigate, useLocation, useParams } from 'react-router';

interface AutomationRedirectProps {
  kind: 'integrations' | 'list' | 'builder' | 'runs';
}

/**
 * Old standalone automations routes (/dashboard/form/:formId/automations/*) redirect to
 * their new nested-under-builder equivalents (/dashboard/form/:formId/builder/automations/*).
 * See epic #226, ticket #233. The removed Integrations pages lead to the automations list.
 */
const AutomationRedirect: React.FC<AutomationRedirectProps> = ({ kind }) => {
  const { formId, automationId } = useParams<{ formId: string; automationId?: string }>();
  const location = useLocation();

  const target =
    kind === 'list' || kind === 'integrations'
      ? `/dashboard/form/${formId}/builder/automations`
      : kind === 'builder'
        ? `/dashboard/form/${formId}/builder/automations/${automationId}`
        : `/dashboard/form/${formId}/builder/automations/${automationId}/runs`;

  // An old integration link's query (?open=<id>) means nothing to the automations list.
  const search = kind === 'integrations' ? '' : location.search;

  return <Navigate to={`${target}${search}`} replace />;
};

export default AutomationRedirect;
