import React, { useState } from 'react';
import { AlertTriangle, Copy, ExternalLink, Radio, RefreshCw } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Switch,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { useTranslation } from '../../hooks/useTranslation';
import { useLiveResultsShare } from '../../hooks/useLiveResultsShare';

interface ShareLiveResultsProps {
  formId: string;
  /** EDITOR or OWNER. Everyone else gets nothing (the backend withholds the token too). */
  canEdit: boolean;
}

/**
 * "Share live results" control for the Field Insights toolbar: a switch that
 * publishes a read-only live tally at a public link, with copy and
 * regenerate actions. The regenerate confirmation is a step inside the same
 * dialog rather than a second modal on top of it.
 */
export const ShareLiveResults: React.FC<ShareLiveResultsProps> = ({ formId, canEdit }) => {
  const { t } = useTranslation('shareLiveResults');
  const [open, setOpen] = useState(false);
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
  const [confirmingEnable, setConfirmingEnable] = useState(false);
  const { enabled, url, questions, loading, saving, setEnabled, regenerate } = useLiveResultsShare(formId, !canEdit);

  if (!canEdit) return null;

  const onError = () => toastError(t('errorTitle'), t('errorDescription'));

  const handleToggle = async (next: boolean) => {
    if (next) {
      // Turning on publishes to anyone with the link: confirm what becomes public first.
      setConfirmingEnable(true);
      return;
    }
    try {
      await setEnabled(next);
      toastSuccess(next ? t('enabledToast') : t('disabledToast'));
    } catch {
      onError();
    }
  };

  const handleConfirmEnable = async () => {
    try {
      await setEnabled(true);
      toastSuccess(t('enabledToast'));
    } catch {
      onError();
    } finally {
      setConfirmingEnable(false);
    }
  };

  const questionsSummary =
    questions.length > 0 ? (
      <p className="text-sm text-foreground" data-testid="live-results-questions">
        {t('questionsShown', { values: { count: questions.length, list: questions.join(', ') } })}
      </p>
    ) : (
      <p
        role="alert"
        data-testid="live-results-no-questions"
        className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t('noQuestionsWarning')}
      </p>
    );

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess(t('copiedTitle'), t('copiedDescription'));
    } catch {
      toastError(t('copyFailedTitle'), t('copyFailedDescription'));
    }
  };

  const handleRegenerate = async () => {
    try {
      await regenerate();
      toastSuccess(t('regeneratedToast'));
    } catch {
      onError();
    } finally {
      setConfirmingRegenerate(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setConfirmingRegenerate(false);
          setConfirmingEnable(false);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium">
          <Radio className="w-3.5 h-3.5" aria-hidden="true" />
          {t('trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {confirmingEnable ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('enableConfirmTitle')}</DialogTitle>
              <DialogDescription>{t('enableConfirmDescription')}</DialogDescription>
            </DialogHeader>
            {questionsSummary}
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmingEnable(false)} disabled={saving}>
                {t('cancel')}
              </Button>
              <Button onClick={handleConfirmEnable} disabled={saving}>
                {t('enableConfirm')}
              </Button>
            </DialogFooter>
          </>
        ) : confirmingRegenerate ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('regenerateConfirmTitle')}</DialogTitle>
              <DialogDescription>{t('regenerateConfirmDescription')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmingRegenerate(false)} disabled={saving}>
                {t('cancel')}
              </Button>
              <Button onClick={handleRegenerate} disabled={saving}>
                {t('regenerateConfirm')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('description')}</DialogDescription>
            </DialogHeader>

            <div className="flex items-start justify-between gap-4 py-2">
              <div>
                <Label htmlFor="live-results-switch" className="text-sm font-medium">
                  {t('switchLabel')}
                </Label>
                <p className="text-xs text-muted-foreground mt-1">{t('switchHint')}</p>
              </div>
              <Switch
                id="live-results-switch"
                checked={enabled}
                disabled={loading || saving}
                onCheckedChange={handleToggle}
              />
            </div>

            {enabled && url && (
              <div className="space-y-3">
                {questionsSummary}
                <div className="space-y-1.5">
                  <Label htmlFor="live-results-url" className="text-xs">
                    {t('linkLabel')}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input id="live-results-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
                    <Button variant="outline" onClick={handleCopy} className="shrink-0 gap-1.5">
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('copy')}
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="ghost" asChild className="gap-1.5 h-8 px-2 text-xs">
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('open')}
                    </a>
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmingRegenerate(true)}
                    disabled={saving}
                    className="gap-1.5 h-8 px-2 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('regenerate')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ShareLiveResults;
