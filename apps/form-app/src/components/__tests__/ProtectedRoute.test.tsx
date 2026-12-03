import { render, screen } from '@testing-library/react';
import { ProtectedRoute } from '../ProtectedRoute';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('react-router', () => ({
  Navigate: () => <div>redirect</div>,
  useLocation: () => ({ pathname: '/' }),
}));
jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../AwaitingInvitation', () => ({
  AwaitingInvitation: () => <div>awaiting-invitation</div>,
}));
jest.mock('@dculus/ui', () => ({ LoadingSpinner: () => <div>loading</div> }));

type ConfigWindow = { __APP_CONFIG__?: Record<string, string | undefined> };

const auth = (overrides: Record<string, unknown>) =>
  (useAuth as jest.Mock).mockReturnValue({
    isAuthenticated: true,
    isLoading: false,
    activeOrganization: null,
    isOrganizationLoading: false,
    organizationError: null,
    ...overrides,
  });

const renderRoute = () =>
  render(
    <ProtectedRoute>
      <div>app</div>
    </ProtectedRoute>
  );

describe('ProtectedRoute', () => {
  afterEach(() => {
    delete (globalThis as ConfigWindow).__APP_CONFIG__;
  });

  it('cloud: renders the app for a signed-in user without an organization, as before', () => {
    auth({});
    renderRoute();
    expect(screen.getByText('app')).toBeInTheDocument();
  });

  describe('self-hosted', () => {
    beforeEach(() => {
      (globalThis as ConfigWindow).__APP_CONFIG__ = { VITE_DCULUS_EDITION: 'selfhosted' };
    });

    it('shows the invitation notice to an account outside the organization', () => {
      auth({});
      renderRoute();
      expect(screen.getByText('awaiting-invitation')).toBeInTheDocument();
    });

    it('waits for the organization query before deciding', () => {
      auth({ isOrganizationLoading: true });
      renderRoute();
      expect(screen.getByText('loading')).toBeInTheDocument();
    });

    it('renders the app for a member', () => {
      auth({ activeOrganization: { id: 'org_1', name: 'Acme', slug: 'acme' } });
      renderRoute();
      expect(screen.getByText('app')).toBeInTheDocument();
    });
  });
});
