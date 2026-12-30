import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@dculus/ui';
import { trackEvent } from '@dculus/utils';
import { chatErrorKind, type ChatErrorKind } from '../../hooks/useAIChat';
import { useTranslation } from '../../hooks/useTranslation';
import { requestPublishReview } from '../../lib/aiChatApi';
import { pricingPath } from '../../lib/upgradeAnalytics';
import { GradientSparkles } from './GradientSparkles.js';

interface PublishAIReviewProps {
  formId: string;
  organizationId: string;
  /** The dialog is open; its content stays mounted a moment longer while it fades out. */
  open: boolean;
  /** Issues were found; they are the first messages of this conversation. */
  onIssues: (conversationId: string) => void;
}

type ReviewState = 'idle' | 'running' | 'clean' | ChatErrorKind;

/**
 * The optional AI check in the publish dialog. A clean form is confirmed right here; issues move
 * to the chat. Unmounts with the dialog, so every time it opens the form is checked afresh.
 */
export const PublishAIReview: React.FC<PublishAIReviewProps> = ({ formId, organizationId, open, onIssues }) => {
  const { t } = useTranslation('formBuilderHeader');
  const { t: tChat } = useTranslation('aiEditDrawer');
  const [state, setState] = useState<ReviewState>('idle');
  const requestRef = useRef<AbortController | null>(null);

  // Closing the dialog drops the check: the chat must not open later out of nowhere
  useEffect(() => {
    if (!open) return;
    return () => {
      requestRef.current?.abort();
      setState('idle');
    };
  }, [open]);

  const start = async () => {
    const request = new AbortController();
    requestRef.current = request;
    setState('running');
    trackEvent('ai_assist_used', { surface: 'publish_review' });
    try {
      const result = await requestPublishReview({ formId, organizationId, message: t('preflight.aiReview.request') }, request.signal);
      if (request.signal.aborted) return;
      if (result.conversationId) onIssues(result.conversationId);
      else setState('clean');
    } catch (error) {
      if (!request.signal.aborted) setState(chatErrorKind(error as Error));
    }
  };

  const running = state === 'running';
  const failed = state !== 'idle' && state !== 'clean' && !running;

  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-border p-3 text-sm" data-testid="preflight-ai-review" data-state={state}>
      <span className="mt-0.5 shrink-0">
        {state === 'clean' ? <CheckCircle2 className="h-4 w-4 text-[var(--tf-green)]" /> : <GradientSparkles size={16} />}
      </span>
      <div className="min-w-0 flex-1" aria-live="polite">
        <p className="font-medium">{t(state === 'clean' ? 'preflight.aiReview.cleanTitle' : 'preflight.aiReview.title')}</p>
        <p className="text-xs text-muted-foreground">
          {failed ? tChat(`error.${state}`) : t(`preflight.aiReview.${running ? 'running' : state === 'clean' ? 'cleanHint' : 'hint'}`)}
        </p>
        {state === 'credits' && <a href={pricingPath('paywall')} className="text-xs font-medium underline">{tChat('tokenMeter.upgrade')}</a>}
      </div>
      {state !== 'clean' && state !== 'credits' && (
        <Button variant="outline" size="sm" className="h-7 shrink-0 gap-1.5 text-xs" onClick={start} disabled={running} data-testid="preflight-ai-review-button">
          {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {failed ? tChat('error.retry') : t('preflight.aiReview.start')}
        </Button>
      )}
    </div>
  );
};
