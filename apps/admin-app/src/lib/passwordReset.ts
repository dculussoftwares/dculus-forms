/**
 * Path the admin app asks reset links to return to. Must match
 * ADMIN_RESET_CALLBACK_PATH in the backend, which only emails admin accounts.
 */
export const ADMIN_RESET_PATH = '/admin-reset-password';

// The reset email links to the backend, which redirects back here with
// ?token=... (valid link) or ?error=INVALID_TOKEN (expired or already used).
export const readResetParams = () => {
  const params = new URLSearchParams(window.location.search);
  return { token: params.get('token') ?? '', error: params.get('error') ?? '' };
};

/** True when the page was opened from a valid-looking reset link. */
export const isResetLinkVisit = () =>
  window.location.pathname === ADMIN_RESET_PATH && readResetParams().token !== '';

/** Drop the token from the address bar and history as soon as it has been read. */
export const clearResetParams = () => {
  window.history.replaceState(null, '', '/');
};
