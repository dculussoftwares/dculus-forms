import { describe, expect, it } from 'vitest';
import { ADMIN_RESET_CALLBACK_PATH, mayReceiveResetEmail } from '../authAccess.js';

const resetUrl = (callbackURL?: string) =>
  `https://api.example.com/api/auth/reset-password/tok123${
    callbackURL === undefined ? '' : `?callbackURL=${encodeURIComponent(callbackURL)}`
  }`;

const adminCallback = `https://form-admin-app.dculus.com${ADMIN_RESET_CALLBACK_PATH}`;

describe('mayReceiveResetEmail', () => {
  it('sends admin-app reset links to admin and superAdmin accounts', () => {
    expect(mayReceiveResetEmail(resetUrl(adminCallback), 'admin')).toBe(true);
    expect(mayReceiveResetEmail(resetUrl(adminCallback), 'superAdmin')).toBe(true);
  });

  it('does not send admin-app reset links to other accounts', () => {
    expect(mayReceiveResetEmail(resetUrl(adminCallback), 'user')).toBe(false);
    expect(mayReceiveResetEmail(resetUrl(adminCallback), null)).toBe(false);
    expect(mayReceiveResetEmail(resetUrl(adminCallback), undefined)).toBe(false);
    expect(mayReceiveResetEmail(resetUrl(`${adminCallback}/`), 'user')).toBe(false);
    expect(mayReceiveResetEmail(resetUrl(`${adminCallback}?x=1`), 'user')).toBe(false);
  });

  it('leaves the form app reset flow open to every account', () => {
    expect(mayReceiveResetEmail(resetUrl('https://forms.dculus.com/forgot-password'), 'user')).toBe(true);
    expect(mayReceiveResetEmail(resetUrl(), 'user')).toBe(true);
  });

  it('refuses an unparseable reset URL', () => {
    expect(mayReceiveResetEmail('not a url', 'superAdmin')).toBe(false);
  });
});
