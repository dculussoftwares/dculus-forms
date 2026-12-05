import { describe, it, expect } from 'vitest';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { bearer, emailOTP } from 'better-auth/plugins';

/**
 * Sign-up flow regression (form-app SignUp.tsx):
 *   1. signUp.email() creates an unverified user with a password account.
 *   2. signIn.emailOtp() (type "sign-in") verifies the address. Since better-auth
 *      1.7, that deletes every account of the unverified user (pre-hijack guard),
 *      so the password is gone.
 *   3. The setAccountPassword mutation re-attaches it via auth.api.setPassword.
 *
 * Step 3 broke in production when the root pnpm override pinned better-call
 * below the version better-auth requires: server-only endpoints such as
 * setPassword then threw "handler is not a function", and new users could not
 * sign in with the password they had just chosen.
 */
describe('better-auth sign-up password survives OTP verification', () => {
  it('re-attaches the password with auth.api.setPassword after the OTP sign-in', async () => {
    const db: Record<string, any[]> = { user: [], session: [], account: [], verification: [] };
    let lastOtp = '';
    const auth = betterAuth({
      database: memoryAdapter(db),
      secret: 'test-secret-for-signup-password-regression-0123456789',
      baseURL: 'http://localhost:4000',
      logger: { disabled: true },
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      plugins: [
        bearer(),
        emailOTP({
          async sendVerificationOTP({ otp }) {
            lastOtp = otp;
          },
        }),
      ],
    });

    const email = 'new-user@example.com';
    const password = 'a-long-unique-test-password';

    await auth.api.signUpEmail({ body: { email, password, name: 'New User' } });
    await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
    const { token } = await auth.api.signInEmailOTP({ body: { email, otp: lastOtp } });

    const headers = new Headers({ authorization: `Bearer ${token}` });
    await expect(
      auth.api.setPassword({ body: { newPassword: password }, headers })
    ).resolves.toEqual({ status: true });

    const signIn = await auth.api.signInEmail({ body: { email, password } });
    expect(signIn.user.email).toBe(email);
  });
});
