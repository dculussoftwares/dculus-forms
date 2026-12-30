import React from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dculus/ui';
import { DEFAULT_THANK_YOU_CONTENT, countQuestionFields } from '@dculus/types';
import { useFormBuilderStore } from '../../store/useFormBuilderStore';
import { useTranslation } from '../../hooks/useTranslation';
import { useQuizMode } from '../../contexts/QuizModeContext';
import { PublishAIReview } from './PublishAIReview';
import { analyzePublishReadiness, type ReadinessIssueId } from '../../lib/publishReadiness';

interface PublishPreflightDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formTitle: string;
  loading: boolean;
  onConfirm: () => void;
  onStyle: () => void;
  /** Whether the form is protected against bots; `undefined` skips the check. */
  botProtectionEnabled?: boolean;
  onSecurity?: () => void;
  /** Offers the AI check; leave out when AI is not available to this user. */
  aiReview?: {
    formId: string;
    organizationId: string;
    /** The AI found issues and saved them as this chat conversation. */
    onIssues: (conversationId: string) => void;
  };
}

interface Check {
  id: 'title' | 'questions' | 'thankYou' | 'brand' | 'botProtection' | ReadinessIssueId;
  ok: boolean;
  /** How many fields / pages / rules the warning covers, interpolated into its hint. */
  count?: number;
}

/** Non-blocking checklist shown before publishing; every warning can be skipped. */
export const PublishPreflightDialog: React.FC<PublishPreflightDialogProps> = ({
  open,
  onOpenChange,
  formTitle,
  loading,
  onConfirm,
  onStyle,
  botProtectionEnabled,
  onSecurity,
  aiReview,
}) => {
  const { t } = useTranslation('formBuilderHeader');
  const pages = useFormBuilderStore((s) => s.pages);
  const layout = useFormBuilderStore((s) => s.layout);

  const conditions = useFormBuilderStore((s) => s.conditions);
  const { enabled: quizEnabled } = useQuizMode();

  const questionCount = pages.reduce((n, p) => n + countQuestionFields(p.fields), 0);
  const readinessIssues = React.useMemo(
    () => (open ? analyzePublishReadiness({ pages, conditions, quizEnabled }) : []),
    [open, pages, conditions, quizEnabled]
  );
  const tokens = layout?.tokens;
  const checks: Check[] = [
    { id: 'title', ok: formTitle.trim().length > 0 && !/^untitled/i.test(formTitle.trim()) },
    { id: 'questions', ok: questionCount > 0 },
    {
      id: 'thankYou',
      ok: Boolean(layout?.thankYouContent) && layout?.thankYouContent !== DEFAULT_THANK_YOU_CONTENT,
    },
    { id: 'brand', ok: Boolean(tokens && Object.keys(tokens).some((k) => k !== 'version')) },
    ...(botProtectionEnabled === undefined
      ? []
      : [{ id: 'botProtection' as const, ok: botProtectionEnabled }]),
    // Unfinished-content warnings only appear when they apply, so a clean form keeps the short list
    ...readinessIssues.map((issue) => ({ id: issue.id, ok: false, count: issue.count })),
  ];
  const hasWarnings = checks.some((c) => !c.ok);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="publish-preflight-dialog">
        <DialogHeader>
          <DialogTitle>{t('preflight.title')}</DialogTitle>
          <DialogDescription>
            {hasWarnings ? t('preflight.descriptionWarnings') : t('preflight.descriptionReady')}
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2" aria-label={t('preflight.title')}>
          {checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start gap-2.5 text-sm"
              data-testid={`preflight-${check.id}`}
              data-ok={check.ok}
            >
              {check.ok ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-[var(--tf-green)] shrink-0" />
              ) : (
                <CircleAlert className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="font-medium">
                  {t(`preflight.checks.${check.id}.label`, { values: { count: check.count ?? 0 } })}
                </p>
                {!check.ok && (
                  <p className="text-xs text-muted-foreground">{t(`preflight.checks.${check.id}.hint`, { values: { count: check.count ?? 0 } })}</p>
                )}
              </div>
              {check.id === 'brand' && !check.ok && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs shrink-0"
                  onClick={() => {
                    onOpenChange(false);
                    onStyle();
                  }}
                  data-testid="preflight-style-button"
                >
                  {t('preflight.styleNow')}
                </Button>
              )}
              {check.id === 'botProtection' && !check.ok && onSecurity && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs shrink-0"
                  onClick={() => {
                    onOpenChange(false);
                    onSecurity();
                  }}
                  data-testid="preflight-security-button"
                >
                  {t('preflight.securityNow')}
                </Button>
              )}
            </li>
          ))}
        </ul>

        {aiReview && questionCount > 0 && (
          <PublishAIReview
            open={open}
            formId={aiReview.formId}
            organizationId={aiReview.organizationId}
            onIssues={(conversationId) => {
              onOpenChange(false);
              aiReview.onIssues(conversationId);
            }}
          />
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('preflight.cancel')}
          </Button>
          <Button onClick={onConfirm} disabled={loading} data-testid="preflight-publish-button">
            {loading
              ? t('buttons.publishing')
              : hasWarnings
                ? t('preflight.publishAnyway')
                : t('buttons.publishForm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
