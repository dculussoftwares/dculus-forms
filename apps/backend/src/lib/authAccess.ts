import { adminAc, defaultAc } from 'better-auth/plugins/admin/access';

// `admin` is read-only inside better-auth's admin endpoints. The plugin's
// set-role / set-password / ban / delete handlers only check the caller's own
// permission, not the target's role, so granting them to `admin` would let any
// admin promote themselves or take over a `superAdmin` account.
export const adminRole = defaultAc.newRole({
  user: ['list', 'get'],
  session: ['list'],
});

export const superAdminRole = adminAc;

export const authAdminRoles = {
  admin: adminRole,
  superAdmin: superAdminRole,
};

// better-auth already throttles sign-in/sign-up (3 per 10s) and the
// email-sending endpoints (3 per 60s) by default. These add limits for the
// token/OTP verification endpoints it leaves on the generic bucket, so OTPs
// cannot be guessed by cycling new codes. Per client IP; see proxyConfig.
export const buildAuthRateLimitRules = (appEnv: string | undefined = process.env.APP_ENV) => ({
  '/email-otp/verify-email': { window: 60, max: 10 },
  '/email-otp/check-verification-otp': { window: 60, max: 10 },
  '/email-otp/reset-password': { window: 60, max: 10 },
  '/reset-password': { window: 60, max: 10 },
  '/magic-link/verify': { window: 60, max: 10 },
  // The dev post-deploy E2E run signs in from one runner IP across parallel
  // workers, which the default 3-per-10s sign-in limit throttles. Staging and
  // production keep the default.
  ...(appEnv === 'dev' ? { '/sign-in/email': { window: 10, max: 200 } } : {}),
});

export const authRateLimitRules = buildAuthRateLimitRules();

/** The admin app asks for reset links that land on this path (the form app uses /forgot-password). */
export const ADMIN_RESET_CALLBACK_PATH = '/admin-reset-password';

const ADMIN_APP_ROLES = new Set(['admin', 'superAdmin']);

/**
 * Whether a password-reset email may be sent for this reset URL. Reset links
 * that return to the admin app go only to admin accounts; any other user who
 * asks from the admin sign-in page gets the same "check your email" reply but
 * no email.
 */
export const mayReceiveResetEmail = (resetUrl: string, role: string | null | undefined): boolean => {
  let isAdminAppLink: boolean;
  try {
    const callbackURL = new URL(resetUrl).searchParams.get('callbackURL') ?? '';
    const callbackPath = callbackURL ? new URL(callbackURL, 'http://placeholder').pathname : '';
    isAdminAppLink = callbackPath.replace(/\/+$/, '') === ADMIN_RESET_CALLBACK_PATH;
  } catch {
    // Can't parse it: only treat it as an admin-app link if it names the admin path,
    // so a malformed base URL never stops the form app's reset emails.
    isAdminAppLink = resetUrl.includes(ADMIN_RESET_CALLBACK_PATH)
      || resetUrl.includes(encodeURIComponent(ADMIN_RESET_CALLBACK_PATH));
  }
  return !isAdminAppLink || ADMIN_APP_ROLES.has(role ?? '');
};
