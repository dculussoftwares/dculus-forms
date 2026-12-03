import React, { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { LoadingSpinner } from '@dculus/ui';
import { useAuth } from '../contexts/AuthContext';
import { isSelfHostedEdition } from '../lib/edition';
import { AwaitingInvitation } from './AwaitingInvitation';

interface ProtectedRouteProps {
  children: ReactNode;
}

/**
 * ProtectedRoute - Restricts access to authenticated users. Shows a loading spinner while loading.
 * Uses app's auth context.
 */
export const ProtectedRoute = ({ children }: ProtectedRouteProps): React.ReactElement => {
  const { isAuthenticated, isLoading, activeOrganization, isOrganizationLoading, organizationError } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/signin" state={{ from: location }} replace />;
  }

  // Self-hosted: an account outside the instance's organization waits for an invitation.
  if (isSelfHostedEdition()) {
    if (isOrganizationLoading) {
      return <LoadingSpinner />;
    }
    if (!activeOrganization && !organizationError) {
      return <AwaitingInvitation />;
    }
  }

  return <>{children}</>;
};
