/**
 * Path the admin app asks reset links to return to. Must match
 * ADMIN_RESET_CALLBACK_PATH in the backend, which only emails admin accounts.
 */
export const ADMIN_RESET_PATH = '/admin-reset-password';

// The reset email links to the backend, which redirects back here with
// ?token=... (valid link) or ?error=INVALID_TOKEN (expired or already used).
// Only the reset path is honoured, matching the path the backend gates to admins.
export const readResetParams = () => {
  if (window.location.pathname.replace(/\/+$/, '') !== ADMIN_RESET_PATH) return { token: '', error: '' };
  const params = new URLSearchParams(window.location.search);
  return { token: params.get('token') ?? '', error: params.get('error') ?? '' };
};

/** True when the page was opened from a reset link, valid or not. */
export const isResetLinkVisit = () => {
  const { token, error } = readResetParams();
  return token !== '' || error !== '';
};

/** Drop the token from the address bar and history as soon as it has been read. */
export const clearResetParams = () => {
  window.history.replaceState(null, '', '/');
};
