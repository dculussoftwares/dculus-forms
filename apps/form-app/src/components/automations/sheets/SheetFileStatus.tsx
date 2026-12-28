import React, { useEffect, useRef, useState } from 'react';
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
/** A little longer than the server reuses a count of missing responses (PENDING_CACHE_MS). */
export const COUNT_LAG_MS = 11_000;

/** The file a published spreadsheet step writes to, and the responses it is still missing. */
export const SheetFileStatus: React.FC<{ automationId: string; nodeId: string }> = ({ automationId, nodeId }) => {
  const { t } = useTranslation('connections');
  const errorText = useErrorText();
  const { canEdit, userPermission } = useFormPermissions();
  const { states, isOn, refetch: refetchStates } = useStepStates(automationId);
  const {
    data,
    loading: isJobLoading,
    refetch: refetchJob,
    startPolling,
    stopPolling,
  } = useQuery(GET_BACKFILL_JOB, { variables: { automationId, nodeId }, fetchPolicy: 'cache-and-network' });
  const [start, { loading: isStarting }] = useMutation(START_BACKFILL, {
    errorPolicy: 'none',
    // The new job belongs to another query's result; without this, polling would never begin.
    update: (cache, result) => {
      const started = result.data?.startAutomationBackfill;
      if (!started) return;
      cache.writeQuery({
        query: GET_BACKFILL_JOB,
        variables: { automationId, nodeId },
        data: { automationBackfillJob: started },
      });
    },
  });
  const [cancel, { loading: isCancelling }] = useMutation(CANCEL_BACKFILL, { errorPolicy: 'none' });

  const job = data?.automationBackfillJob;
  const isRunning = job?.status === 'running';
  const wasRunning = useRef(false);
  // Covers the server's count while it can still be older than the job that has just finished.
  const [hasJustCompleted, setHasJustCompleted] = useState(false);

  useEffect(() => {
    if (!isRunning) return undefined;
    startPolling(POLL_MS);
    return stopPolling;
  }, [isRunning, startPolling, stopPolling]);

  useEffect(() => {
    if (isRunning) setHasJustCompleted(false);
    else if (wasRunning.current) {
      setHasJustCompleted(job?.status === 'completed');
      void refetchStates();
    }
    wasRunning.current = isRunning;
  }, [isRunning, job?.status, refetchStates]);

  useEffect(() => {
    if (!hasJustCompleted) return undefined;
    const timer = setTimeout(() => {
      void refetchStates()
        .catch(() => undefined)
        .then(() => setHasJustCompleted(false));
    }, COUNT_LAG_MS);
    return () => clearTimeout(timer);
  }, [hasJustCompleted, refetchStates]);

  const state = states.find((s) => s.nodeId === nodeId);
  // Still being set up: there is no file, and the responses it lacks are not news yet.
  if (!state || (!state.fileUrl && !isOn)) return null;

  const isOwner = userPermission === 'OWNER';
  const pending = hasJustCompleted ? 0 : state.pendingResponses;

  const handleStart = async () => {
    try {
      const result = await start({ variables: { automationId, nodeId } });
      if (result.error) throw result.error;
    } catch (error: unknown) {
      toastError(t('backfill.startError'), errorText(error));
      // A refusal can mean that one is running already.
      await Promise.all([refetchJob(), refetchStates()]);
    }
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
      // The total is unknown until the job's first batch has counted.
      const label =
        job.totalCount > 0
          ? t('backfill.progress', { values: { done: job.processedCount, total: job.totalCount } })
          : t('backfill.counting');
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
      return state.fileUrl || hasJustCompleted ? <p className="text-xs text-muted-foreground">{t('backfill.done')}</p> : null;
    }

    const hasFailed = job?.status === 'failed';
    const wasCancelled = job?.status === 'cancelled';
    return (
      <Notice
        tone={hasFailed ? 'error' : 'info'}
        action={
          isOwner &&
          isOn && (
            <Button type="button" size="sm" onClick={() => void handleStart()} disabled={isStarting || isJobLoading} data-testid="backfill-start">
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
        {wasCancelled && <p>{t('backfill.cancelled')}</p>}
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
