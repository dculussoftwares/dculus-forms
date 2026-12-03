import { useState } from 'react';
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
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
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { authService } from '../services/auth';
import { ADMIN_CLEAR_USER_DELETION_BLOCKERS_MUTATION, ADMIN_USER_DELETION_CHECK_QUERY } from '../graphql/users';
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

  // Checked when the dialog opens, so a refusal shows before anyone clicks delete.
  const { data: checkData, loading: checking, error: checkError } = useQuery(ADMIN_USER_DELETION_CHECK_QUERY, {
    variables: { userId: user.id },
    skip: !open,
    fetchPolicy: 'network-only',
  });
  const [clearBlockers] = useMutation(ADMIN_CLEAR_USER_DELETION_BLOCKERS_MUTATION);
  const check = checkData?.adminUserDeletionCheck;
  const force = Boolean(check?.refusal);

  const close = () => {
    if (isDeleting) return;
    setOpen(false);
    setConfirmation('');
    setError('');
  };

  const handleDelete = async () => {
    if (!confirmed || !check) return;
    setIsDeleting(true);
    setError('');
    if (force) {
      // Removes the user's forms and the organizations they solely own (cancelling
      // Chargebee), so the deletion below goes through.
      try {
        const { data } = await clearBlockers({ variables: { userId: user.id } });
        const failedSubscriptionIds: string[] = data?.adminClearUserDeletionBlockers?.failedSubscriptionIds ?? [];
        if (failedSubscriptionIds.length) {
          // Shown now, whatever happens to the user deletion below: the organizations
          // are gone but Chargebee may still bill, so these need cancelling by hand.
          toastError(
            t('deleteUser.cancelFailedTitle'),
            t('deleteUser.cancelFailedDescription', { values: { ids: failedSubscriptionIds.join(', ') } })
          );
        }
      } catch (clearError) {
        setIsDeleting(false);
        setError(clearError instanceof Error && clearError.message ? clearError.message : t('deleteUser.forceFailed'));
        return;
      }
    }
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
          </ul>
          {checking && <p className="text-xs text-muted-foreground mb-3">{t('deleteUser.checking')}</p>}
          {checkError && !checking && (
            <p className="py-2 px-3 mb-3 rounded-lg text-xs" style={{ backgroundColor: 'rgba(206,93,85,0.06)', color: 'var(--tf-error)', border: '1px solid rgba(206,93,85,0.14)' }}>
              {t('deleteUser.checkFailed')}
            </p>
          )}
          {check?.refusal && (
            <div className="py-2 px-3 mb-3 rounded-lg text-xs space-y-1.5" style={{ backgroundColor: 'rgba(206,93,85,0.06)', color: 'var(--tf-error)', border: '1px solid rgba(206,93,85,0.14)' }}>
              <p className="font-medium">{check.refusal}</p>
              <p>{t('deleteUser.forceTitle')}</p>
              <ul className="list-disc pl-5 space-y-1">
                {check.forceDeletedFormCount > 0 && (
                  <li>{t('deleteUser.forceForms', { values: { count: check.forceDeletedFormCount } })}</li>
                )}
                {check.forceDeletedOrganizations.length > 0 && (
                  <li>{t('deleteUser.forceOrganizations', { values: { names: check.forceDeletedOrganizations.join(', ') } })}</li>
                )}
              </ul>
            </div>
          )}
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
            <Button variant="destructive" onClick={handleDelete} disabled={!confirmed || !check || isDeleting}>
              {isDeleting ? t('deleteUser.deleting') : force ? t('deleteUser.forceConfirm') : t('deleteUser.confirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
