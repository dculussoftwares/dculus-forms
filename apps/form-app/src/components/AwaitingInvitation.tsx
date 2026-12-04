import { MailCheck } from 'lucide-react';
import { Button, Logo } from '@dculus/ui';
import { signOut } from '../lib/auth-client';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../hooks/useTranslation';

/**
 * Self-hosted only: a signed-in account that does not belong to the instance's
 * organization (it signed up after the organization existed). An administrator
 * has to invite it; opening the invitation link adds it to the organization.
 */
export const AwaitingInvitation = () => {
  const { user } = useAuth();
  const { t } = useTranslation('selfHosted');

  const handleSignOut = async () => {
    await signOut();
    window.location.replace('/signin');
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-white">
      <div className="w-full max-w-sm text-center space-y-5">
        <div className="flex justify-center">
          <Logo variant="full" />
        </div>
        <div className="bg-blue-50 p-3 rounded-xl w-14 h-14 flex items-center justify-center mx-auto">
          <MailCheck className="h-6 w-6 text-blue-600" />
        </div>
        <div>
          <h1 className="text-xl font-semibold mb-1.5 text-primary">{t('awaitingInvitation.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('awaitingInvitation.message', { values: { email: user?.email ?? '' } })}
          </p>
        </div>
        <Button variant="outline" onClick={handleSignOut} className="w-full h-10">
          {t('awaitingInvitation.signOut')}
        </Button>
      </div>
    </div>
  );
};
