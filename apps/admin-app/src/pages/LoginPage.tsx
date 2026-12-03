import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useTranslation } from '../hooks/useTranslation';
import { AlertTriangle } from 'lucide-react';
import { Button, Input, Label, Logo } from '@dculus/ui';
import { Eye, EyeOff, Shield } from 'lucide-react';
import { ForgotPasswordForm, ResetPasswordForm } from '../components/PasswordResetForms';
import { clearResetParams, readResetParams } from '../lib/passwordReset';

type View = 'signIn' | 'forgot' | 'reset';

interface LoginPageProps {
  /** Set while App shows this page for a reset link; called when the user leaves the reset form. */
  onLeaveReset?: (passwordChanged: boolean) => void | Promise<void>;
}

export default function LoginPage({ onLeaveReset }: LoginPageProps) {
  const { signIn, isAuthenticated, user } = useAuth();
  const { t } = useTranslation('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [resetParams] = useState(readResetParams);
  // A valid link opens the new-password form; an expired or used one opens the
  // request form with an explanation, so a fresh link is one click away.
  const [view, setView] = useState<View>(resetParams.token ? 'reset' : resetParams.error ? 'forgot' : 'signIn');
  const [error, setError] = useState('');
  const [linkError, setLinkError] = useState(resetParams.error && !resetParams.token ? t('resetLinkInvalid') : '');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (resetParams.token || resetParams.error) clearResetParams();
  }, [resetParams]);

  const handleResetDone = (success: boolean) => {
    setView('signIn');
    setError('');
    setLinkError('');
    setNotice(success ? t('passwordResetSuccess') : '');
    void onLeaveReset?.(success);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setNotice('');
    const result = await signIn(email, password);
    if (!result.success) setError(result.error || t('error.loginFailed'));
    setIsLoading(false);
  };

  return (
    <div className="h-screen flex overflow-hidden">
      {/* Left dark panel */}
      <div className="hidden lg:flex lg:flex-col lg:w-[400px] shrink-0 p-10 justify-between" style={{ backgroundColor: 'var(--tf-darkest)' }}>
        <Logo variant="full" textClassName="text-white" />
        <div className="space-y-3">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'var(--tf-white-overlay)' }}>
            <Shield className="w-6 h-6 text-[rgba(255,255,255,0.70)]" />
          </div>
          <h2 className="text-white text-2xl font-light leading-snug">Dculus Forms<br />Administration</h2>
          <p className="text-sm text-[rgba(255,255,255,0.55)]">Restricted access — authorized personnel only</p>
        </div>
        <p className="text-xs text-[rgba(255,255,255,0.35)]">© {new Date().getFullYear()} Dculus Forms</p>
      </div>

      {/* Right white panel */}
      <div className="flex-1 flex items-center justify-center px-8 bg-white">
        <div className="w-full max-w-sm">
          {view === 'forgot' && (
            <ForgotPasswordForm
              initialEmail={email}
              initialError={linkError}
              onBack={() => handleResetDone(false)}
            />
          )}
          {view === 'reset' && <ResetPasswordForm token={resetParams.token} onDone={handleResetDone} />}
          {view === 'signIn' && (<>
          <div className="mb-8">
            <h1 className="text-2xl font-semibold mb-1.5 text-primary">{t('subtitle')}</h1>
            <p className="text-sm text-muted-foreground">Admin access only</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {isAuthenticated && user && (
              <div className="py-2 px-3 rounded-lg text-xs flex gap-2 items-start" style={{ backgroundColor: 'rgba(234,179,8,0.06)', color: '#92400e', border: '1px solid rgba(234,179,8,0.20)' }}>
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <span>Signed in as <strong>{user.email}</strong> which lacks admin access. Sign in with an admin account below.</span>
              </div>
            )}
            {notice && (
              <p className="py-2 px-3 rounded-lg text-xs border border-green-200 bg-green-50 text-green-800">{notice}</p>
            )}
            {error && (
              <p className="py-2 px-3 rounded-lg text-xs" style={{ backgroundColor: 'rgba(206,93,85,0.06)', color: 'var(--tf-error)', border: '1px solid rgba(206,93,85,0.14)' }}>
                {error}
              </p>
            )}
            <div>
              <Label htmlFor="email" className="text-xs font-medium block mb-1.5 text-foreground">{t('email')}</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('email')} />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label htmlFor="password" className="text-xs font-medium text-foreground">{t('password')}</Label>
                <button type="button" onClick={() => { setError(''); setNotice(''); setView('forgot'); }}
                  className="text-xs text-muted-foreground hover:underline">
                  {t('forgotPasswordLink')}
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password" name="password" type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password" required value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder={t('password')} className="pr-9"
                />
                <Button type="button" variant="ghost" size="icon" className="absolute inset-y-0 right-0 h-full w-9 rounded-l-none text-muted-foreground"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <Button type="submit" disabled={isLoading} className="w-full h-10 mt-2">
              {isLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  {t('signingIn')}
                </span>
              ) : t('signIn')}
            </Button>
          </form>
          <p className="text-xs text-center mt-6 text-muted-foreground">Contact your system administrator for access.</p>
          </>)}
        </div>
      </div>
    </div>
  );
}
