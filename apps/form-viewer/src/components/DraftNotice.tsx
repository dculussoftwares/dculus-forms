import { useEffect, useState } from 'react';
import { Button } from '@dculus/ui';
import { saveProgressLabels as labels } from '../locales/saveProgress';
import type { DraftConflict, DraftSaveStatus } from '../hooks/useResponseDraft';
import { formatDate, formatTime } from '../lib/dateFormat';

/** Quiet autosave state, shown in the respondent account header. */
export function DraftSaveStatusText({ status, lastSavedAt }: { status: DraftSaveStatus; lastSavedAt: string | null }) {
  if (status === 'idle' && !lastSavedAt) return null;

  const text =
    status === 'saving'
      ? labels.saving
      : status === 'error'
        ? labels.saveFailed
        : status === 'stopped'
          ? labels.saveStopped
          : lastSavedAt
          ? labels.savedAt(formatTime(lastSavedAt))
          : labels.saved;

  return (
    <span
      className={`shrink-0 text-xs ${status === 'error' || status === 'stopped' ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}
      data-testid="draft-save-status"
      data-status={status}
    >
      {text}
    </span>
  );
}

interface DraftNoticeProps {
  /** When the restored draft was last saved; null hides the "welcome back" line. */
  restoredAt: string | null;
  /** The form has file fields, which drafts never keep. */
  hasFileFields: boolean;
  /** Changes made elsewhere; non-null shows the conflict prompt instead. */
  conflict: DraftConflict | null;
  embedded?: boolean;
  /** Where the answers were kept: the respondent's account (default) or this browser. */
  source?: 'account' | 'device';
  onStartOver: () => Promise<void>;
  onKeepMine: () => void;
  onUseOther: () => void;
  onDismiss: () => void;
}

/**
 * The strip under the account header that explains save-and-resume state:
 * a "welcome back" note after restoring a draft (with "Start over"), or the
 * conflict prompt when another tab or device saved, submitted or cleared
 * the answers.
 */
export default function DraftNotice({
  restoredAt,
  hasFileFields,
  conflict,
  embedded = false,
  source = 'account',
  onStartOver,
  onKeepMine,
  onUseOther,
  onDismiss,
}: DraftNoticeProps) {
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);

  const restoredMessage =
    !conflict && restoredAt
      ? [
          (source === 'device' ? labels.restoredOnDevice : labels.restored)(formatDate(restoredAt)),
          hasFileFields ? labels.filesNotSaved : '',
        ]
          .filter(Boolean)
          .join(' ')
      : '';

  // A live region that appears with its text already in it is often not read out, so the
  // "welcome back" message goes into an empty one a moment after the notice mounts.
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAnnouncement(restoredMessage), 150);
    return () => clearTimeout(timer);
  }, [restoredMessage]);

  if (!conflict && !restoredAt) return null;

  const shell = [
    'flex w-full shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b text-sm',
    embedded ? 'px-4 py-2.5' : 'px-4 py-3 sm:px-6',
  ].join(' ');

  if (conflict) {
    const isGone = conflict.kind === 'gone';
    return (
      <div
        className={`${shell} border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100`}
        role="alert"
        data-testid="draft-conflict"
      >
        <div className="min-w-0 flex-1">
          <p className="font-medium">{isGone ? labels.goneTitle : labels.conflictTitle}</p>
          <p className="text-xs opacity-80">{isGone ? labels.goneDescription : labels.conflictDescription}</p>
        </div>
        <div className="flex gap-2">
          {!isGone && (
            <Button size="sm" variant="outline" onClick={onUseOther} data-testid="draft-conflict-use-other">
              {labels.useOther}
            </Button>
          )}
          <Button size="sm" onClick={onKeepMine} data-testid="draft-conflict-keep-mine">
            {isGone ? labels.keepSaving : labels.keepMine}
          </Button>
        </div>
      </div>
    );
  }

  const handleClear = async () => {
    setClearing(true);
    try {
      await onStartOver();
    } finally {
      setClearing(false);
      setConfirming(false);
    }
  };

  return (
    <div
      className={`${shell} border-blue-100 bg-blue-50 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-100`}
      data-testid="draft-restored"
    >
      <p className="sr-only" role="status" data-testid="draft-restored-announcement">
        {confirming ? '' : announcement}
      </p>
      {/* Screen readers get this text once, from the status line above */}
      <div className="min-w-0 flex-1" aria-hidden={confirming ? undefined : true}>
        <p>
          {confirming
            ? labels.startOverConfirm
            : (source === 'device' ? labels.restoredOnDevice : labels.restored)(formatDate(restoredAt!))}
        </p>
        {!confirming && hasFileFields && <p className="text-xs opacity-80">{labels.filesNotSaved}</p>}
      </div>
      {confirming ? (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirming(false)}
            disabled={clearing}
            // "Start over" was just replaced by this prompt; keep keyboard focus in it
            autoFocus
          >
            {labels.startOverCancel}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={handleClear}
            disabled={clearing}
            data-testid="draft-start-over-confirm"
          >
            {labels.startOverAction}
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-2"
            data-testid="draft-start-over"
          >
            {labels.startOver}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex h-11 w-11 items-center justify-center text-xs opacity-70 hover:opacity-100"
            aria-label={labels.dismiss}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
