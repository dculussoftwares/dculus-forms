import React, { useEffect, useRef } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Button, Progress, toastError } from '@dculus/ui';
import { ExternalLink } from 'lucide-react';
import { CANCEL_BACKFILL, GET_BACKFILL_JOB, START_BACKFILL } from '../../../graphql/connections';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useErrorText } from '../../../hooks/useErrorText';
import { useTranslation } from '../../../hooks/useTranslation';
import { Notice } from '../../connections/Notice';
import { useStepStates } from './useStepStates';

const POLL_MS = 2000;

/** The file a published spreadsheet step writes to, and the responses it is still missing. */
export const SheetFileStatus: React.FC<{ automationId: string; nodeId: string }> = ({ automationId, nodeId }) => {
  const { t } = useTranslation('connections');
  const errorText = useErrorText();
  const { canEdit, userPermission } = useFormPermissions();
  const { states, isOn, refetch: refetchStates } = useStepStates(automationId);
  const {
    data,
    refetch: refetchJob,
    startPolling,
    stopPolling,
  } = useQuery(GET_BACKFILL_JOB, { variables: { automationId, nodeId }, fetchPolicy: 'cache-and-network' });
  const [start, { loading: isStarting }] = useMutation(START_BACKFILL, { errorPolicy: 'none' });
  const [cancel, { loading: isCancelling }] = useMutation(CANCEL_BACKFILL, { errorPolicy: 'none' });

  const job = data?.automationBackfillJob;
  const isRunning = job?.status === 'running';
  const wasRunning = useRef(false);

  useEffect(() => {
    if (!isRunning) return undefined;
    startPolling(POLL_MS);
    return stopPolling;
  }, [isRunning, startPolling, stopPolling]);

  useEffect(() => {
    if (wasRunning.current && !isRunning) void refetchStates();
    wasRunning.current = isRunning;
  }, [isRunning, refetchStates]);

  const state = states.find((s) => s.nodeId === nodeId);
  // Nothing is published for this step yet, so there is no file and nothing to add.
  if (!state) return null;

  const isOwner = userPermission === 'OWNER';
  const pending = state.pendingResponses;

  const handleStart = async () => {
    try {
      const result = await start({ variables: { automationId, nodeId } });
      if (result.error) throw result.error;
    } catch (error: unknown) {
      toastError(t('backfill.startError'), errorText(error));
    }
    // A short job can be over already, and a refusal can mean one is running.
    await Promise.all([refetchJob(), refetchStates()]);
  };

  const handleCancel = async () => {
    if (!job) return;
    try {
      const result = await cancel({ variables: { jobId: job.id } });
      if (result.error) throw result.error;
    } catch (error: unknown) {
      toastError(t('backfill.cancelError'), errorText(error));
      void refetchJob();
    }
  };

  const renderStatus = () => {
    if (job && isRunning) {
      const percent = job.totalCount > 0 ? Math.min(100, Math.round((job.processedCount / job.totalCount) * 100)) : 0;
      const label = t('backfill.progress', { values: { done: job.processedCount, total: job.totalCount } });
      return (
        <Notice
          action={
            isOwner && (
              <Button type="button" variant="outline" size="sm" onClick={() => void handleCancel()} disabled={isCancelling}>
                {t('backfill.cancel')}
              </Button>
            )
          }
        >
          <p role="status">{label}</p>
          <Progress value={percent} aria-label={label} className="my-1.5" />
          <p>{t('backfill.note')}</p>
        </Notice>
      );
    }
    if (pending === 0) {
      return state.fileUrl ? <p className="text-xs text-muted-foreground">{t('backfill.done')}</p> : null;
    }

    const hasFailed = job?.status === 'failed';
    const wasCancelled = job?.status === 'cancelled';
    return (
      <Notice
        tone={hasFailed ? 'error' : 'info'}
        action={
          isOwner &&
          isOn && (
            <Button type="button" size="sm" onClick={() => void handleStart()} disabled={isStarting} data-testid="backfill-start">
              {t(hasFailed ? 'backfill.tryAgain' : 'backfill.add')}
            </Button>
          )
        }
      >
        {hasFailed && (
          <p className="font-medium">
            {t('backfill.failed')}
            {job.errorMessage && `: ${job.errorMessage}`}
          </p>
        )}
        {wasCancelled && <p>{t('backfill.cancelled', { values: { count: job.succeededCount } })}</p>}
        <p className={hasFailed ? undefined : 'font-medium'}>
          {pending === 1 ? t('backfill.pendingOne') : t('backfill.pendingMany', { values: { count: pending } })}
        </p>
        {isOwner && <p>{t(isOn ? 'backfill.note' : 'backfill.turnOn')}</p>}
        {!isOwner && canEdit && <p>{t('backfill.askOwner')}</p>}
      </Notice>
    );
  };

  return (
    <div className="space-y-2" data-testid="sheet-file-status">
      {state.fileUrl && (
        <a
          href={state.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium underline-offset-2 hover:underline"
          style={{ color: 'var(--tf-dark)' }}
        >
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          {t('file.open')}
        </a>
      )}
      {renderStatus()}
    </div>
  );
};
