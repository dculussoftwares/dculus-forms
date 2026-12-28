import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@dculus/ui';
import { useTranslation } from '../../../hooks/useTranslation';

/**
 * App config forms keep typing to themselves until their own Apply button is pressed, so anything
 * that would close the open step has to ask first. Every such action (switching step or view,
 * adding a step, leaving) goes through `guard`.
 */
interface UnappliedEdits {
  hasEdits: () => boolean;
  markEdited: () => void;
  markClean: () => void;
  /** Runs `action` now, or once the user has applied or discarded their edits. */
  guard: (action: () => void) => void;
  /** Called after an Apply; returns the action that was waiting for it, if any. */
  takePending: () => (() => void) | null;
  /** The open editor's container, so Apply can submit the form inside it. */
  editorRef: React.RefObject<HTMLDivElement>;
}

const UnappliedEditsContext = createContext<UnappliedEdits | null>(null);

export const useUnappliedEdits = (): UnappliedEdits => {
  const context = useContext(UnappliedEditsContext);
  if (!context) throw new Error('useUnappliedEdits must be used within an UnappliedEditsProvider');
  return context;
};

export const UnappliedEditsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('automations');
  const edited = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = useState<{ action: () => void; form: HTMLFormElement | null } | null>(null);

  const markEdited = useCallback(() => {
    edited.current = true;
    // Still typing after a refused Apply: the earlier request to leave no longer stands.
    pending.current = null;
  }, []);
  const markClean = useCallback(() => {
    edited.current = false;
    pending.current = null;
  }, []);

  const value = useMemo<UnappliedEdits>(
    () => ({
      hasEdits: () => edited.current,
      markEdited,
      markClean,
      guard: (action) => {
        if (!edited.current) action();
        else setBlocked({ action, form: editorRef.current?.querySelector('form') ?? null });
      },
      takePending: () => {
        const action = pending.current;
        markClean();
        return action;
      },
      editorRef,
    }),
    [markEdited, markClean]
  );

  const discard = () => {
    const action = blocked?.action;
    setBlocked(null);
    markClean();
    action?.();
  };
  const apply = () => {
    pending.current = blocked?.action ?? null;
    const form = blocked?.form;
    setBlocked(null);
    form?.requestSubmit();
  };

  return (
    <UnappliedEditsContext.Provider value={value}>
      {children}
      <AlertDialog open={!!blocked} onOpenChange={(open) => !open && setBlocked(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('builder.panel.action.unappliedTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('builder.panel.action.unappliedDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBlocked(null)}>{t('builder.panel.action.keepEditing')}</AlertDialogCancel>
            <Button variant="outline" onClick={discard}>
              {t('builder.panel.action.discardEdits')}
            </Button>
            {/* The Sheets editors aren't native <form>s, so there is nothing to submit for them. */}
            {blocked?.form && (
              <AlertDialogAction onClick={apply}>{t('builder.panel.action.applyButton')}</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UnappliedEditsContext.Provider>
  );
};
