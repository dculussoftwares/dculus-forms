import { useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useNavigate } from 'react-router';
import { Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  Label,
  toastSuccess,
} from '@dculus/ui';
import { authService } from '../services/auth';
import { useTranslation } from '../hooks/useTranslation';
import { CARD_STYLE } from '../lib/cardTokens';

interface DeleteUserCardProps {
  user: { id: string; name: string; email: string };
}

/** Danger zone on the user page: permanently delete the account (superAdmin only). */
export function DeleteUserCard({ user }: DeleteUserCardProps) {
  const { t } = useTranslation('users');
  const client = useApolloClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  const confirmed = confirmation.trim().toLowerCase() === user.email.toLowerCase();

  const close = () => {
    if (isDeleting) return;
    setOpen(false);
    setConfirmation('');
    setError('');
  };

  const handleDelete = async () => {
    if (!confirmed) return;
    setIsDeleting(true);
    setError('');
    const result = await authService.removeUser(user.id);
    setIsDeleting(false);
    if (!result.success) {
      // The backend explains refusals (forms still owned, only owner of a team).
      setError(result.error || t('deleteUser.failed'));
      return;
    }
    toastSuccess(t('deleteUser.successTitle'), t('deleteUser.successDescription', { values: { email: user.email } }));
    // Leave this page before clearing the cache, so its query does not refetch the
    // deleted user; the lists then load fresh.
    navigate('/users');
    for (const fieldName of ['adminUsers', 'adminUserById', 'adminOrganizations', 'adminOrganizationById']) {
      client.cache.evict({ fieldName });
    }
    client.cache.gc();
  };

  return (
    <>
      <div className="rounded-xl bg-white p-5" style={{ ...CARD_STYLE, borderColor: 'rgba(206,93,85,0.35)' }}>
        <h2 className="text-sm font-semibold text-primary mb-1">{t('deleteUser.dangerZone')}</h2>
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">{t('deleteUser.cardDescription')}</p>
          <Button variant="destructive" size="sm" className="shrink-0 gap-1.5" onClick={() => setOpen(true)}>
            <Trash2 className="w-3.5 h-3.5" />
            {t('deleteUser.button')}
          </Button>
        </div>
      </div>

      <AlertDialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteUser.title', { values: { name: user.name } })}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteUser.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1 mb-4">
            <li>{t('deleteUser.effects.account')}</li>
            <li>{t('deleteUser.effects.soloOrganizations')}</li>
            <li>{t('deleteUser.effects.blockedByForms')}</li>
            <li>{t('deleteUser.effects.blockedByOwnership')}</li>
          </ul>
          {error && (
            <p className="py-2 px-3 mb-3 rounded-lg text-xs" style={{ backgroundColor: 'rgba(206,93,85,0.06)', color: 'var(--tf-error)', border: '1px solid rgba(206,93,85,0.14)' }}>
              {error}
            </p>
          )}
          <Label htmlFor="delete-user-confirm" className="text-xs font-medium block mb-1.5 text-foreground">
            {t('deleteUser.confirmLabel', { values: { email: user.email } })}
          </Label>
          <Input
            id="delete-user-confirm"
            autoComplete="off"
            value={confirmation}
            disabled={isDeleting}
            onChange={(e) => setConfirmation(e.target.value)}
            placeholder={user.email}
          />
          <AlertDialogFooter>
            <AlertDialogCancel onClick={close} disabled={isDeleting}>{t('deleteUser.cancel')}</AlertDialogCancel>
            <Button variant="destructive" onClick={handleDelete} disabled={!confirmed || isDeleting}>
              {isDeleting ? t('deleteUser.deleting') : t('deleteUser.confirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
