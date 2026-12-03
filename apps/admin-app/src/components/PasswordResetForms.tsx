import { useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { Button, Input, Label } from '@dculus/ui';
import { authService } from '../services/auth';
import { useTranslation } from '../hooks/useTranslation';
import { ADMIN_RESET_PATH } from '../lib/passwordReset';

const MIN_PASSWORD_LENGTH = 8;

const errorBoxStyle = {
  backgroundColor: 'rgba(206,93,85,0.06)',
  color: 'var(--tf-error)',
  border: '1px solid rgba(206,93,85,0.14)',
};

function ErrorBox({ message }: { message: string }) {
  return <p className="py-2 px-3 rounded-lg text-xs" style={errorBoxStyle}>{message}</p>;
}

function SubmitButton({ loading, label, loadingLabel }: { loading: boolean; label: string; loadingLabel: string }) {
  return (
    <Button type="submit" disabled={loading} className="w-full h-10 mt-2">
      {loading ? (
        <span className="flex items-center justify-center gap-2">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
          {loadingLabel}
        </span>
      ) : label}
    </Button>
  );
}

/** Step 1: ask for the email and send a reset link. */
export function ForgotPasswordForm({ initialEmail, initialError = '', onBack }: {
  initialEmail: string;
  initialError?: string;
  onBack: () => void;
}) {
  const { t } = useTranslation('login');
  const [email, setEmail] = useState(initialEmail);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [sentTo, setSentTo] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    const redirectTo = `${window.location.origin}${ADMIN_RESET_PATH}`;
    const submitted = email.trim();
    const result = await authService.requestPasswordReset(submitted, redirectTo);
    setIsLoading(false);
    if (result.success) setSentTo(submitted);
    else setError(t('forgot.error'));
  };

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold mb-1.5 text-primary">{t('forgot.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('forgot.subtitle')}</p>
      </div>
      {sentTo ? (
        <div className="p-5 rounded-xl text-center border border-green-200 bg-green-50">
          <CheckCircle className="w-8 h-8 mx-auto mb-3 text-green-600" />
          <p className="text-sm font-medium mb-1 text-primary">{t('forgot.sentTitle')}</p>
          <p className="text-xs text-muted-foreground">{t('forgot.sentDescription', { values: { email: sentTo } })}</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <ErrorBox message={error} />}
          <div>
            <Label htmlFor="reset-email" className="text-xs font-medium block mb-1.5 text-foreground">{t('email')}</Label>
            <Input id="reset-email" type="email" autoComplete="email" required value={email} disabled={isLoading}
              onChange={(e) => setEmail(e.target.value)} placeholder={t('email')} />
          </div>
          <SubmitButton loading={isLoading} label={t('forgot.send')} loadingLabel={t('forgot.sending')} />
        </form>
      )}
      <button type="button" onClick={onBack} className="block mx-auto text-xs mt-6 text-muted-foreground hover:underline">
        {t('forgot.backToSignIn')}
      </button>
    </>
  );
}

/** Step 2: the user arrived from the email link with ?token=..., set the new password. */
export function ResetPasswordForm({ token, onDone }: { token: string; onDone: (success: boolean) => void }) {
  const { t } = useTranslation('login');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('reset.errors.length', { values: { min: MIN_PASSWORD_LENGTH } }));
      return;
    }
    if (password !== confirm) {
      setError(t('reset.errors.mismatch'));
      return;
    }
    setIsLoading(true);
    setError('');
    const result = await authService.resetPassword(token, password);
    setIsLoading(false);
    if (result.success) {
      onDone(true);
    } else if (result.code === 'PASSWORD_COMPROMISED') {
      setError(t('reset.errors.compromised'));
    } else if (result.code === 'INVALID_TOKEN') {
      setError(t('reset.errors.invalidToken'));
    } else {
      setError(t('reset.errors.failed'));
    }
  };

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold mb-1.5 text-primary">{t('reset.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('reset.subtitle')}</p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <div>
          <Label htmlFor="new-password" className="text-xs font-medium block mb-1.5 text-foreground">{t('reset.newPassword')}</Label>
          <Input id="new-password" type="password" autoComplete="new-password" required value={password}
            onChange={(e) => setPassword(e.target.value)} placeholder={t('reset.newPassword')} />
        </div>
        <div>
          <Label htmlFor="confirm-password" className="text-xs font-medium block mb-1.5 text-foreground">{t('reset.confirmPassword')}</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" required value={confirm}
            onChange={(e) => setConfirm(e.target.value)} placeholder={t('reset.confirmPassword')} />
        </div>
        <SubmitButton loading={isLoading} label={t('reset.submit')} loadingLabel={t('reset.submitting')} />
      </form>
      <button type="button" onClick={() => onDone(false)} className="block mx-auto text-xs mt-6 text-muted-foreground hover:underline">
        {t('forgot.backToSignIn')}
      </button>
    </>
  );
}
