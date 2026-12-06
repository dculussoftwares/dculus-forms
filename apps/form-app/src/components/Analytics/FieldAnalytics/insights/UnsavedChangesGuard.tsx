/**
 * Warns before losing unsaved layout edits: native prompt on tab close/reload, and a confirm dialog
 * for in-app navigation when the app runs on a data router (react-router useBlocker).
 */
import React, { useContext, useEffect } from 'react';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@dculus/ui';
import { useTranslation } from '../../../../hooks/useTranslation';
import { isIntentionalNavigationPending } from '../../../../lib/intentionalNavigation';

const RouterBlocker: React.FC<{ when: boolean }> = ({ when }) => {
  const { t } = useTranslation('insights');
  const blocker = useBlocker(when);
  const blocked = blocker.state === 'blocked';
  return (
    <Dialog open={blocked} onOpenChange={(o) => { if (!o && blocker.state === 'blocked') blocker.reset(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('guard.title')}</DialogTitle>
          <DialogDescription>{t('guard.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => blocker.reset?.()}>{t('guard.stay')}</Button>
          <Button variant="destructive" onClick={() => blocker.proceed?.()}>{t('guard.leave')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const UnsavedChangesGuard: React.FC<{ when: boolean }> = ({ when }) => {
  const dataRouter = useContext(UNSAFE_DataRouterContext);

  useEffect(() => {
    if (!when) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isIntentionalNavigationPending()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [when]);

  // useBlocker throws outside a data router (e.g. a plain <MemoryRouter> in tests)
  return dataRouter ? <RouterBlocker when={when} /> : null;
};
