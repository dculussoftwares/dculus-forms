import { Button } from '@dculus/ui';
import {
  OFFLINE_WAITING_MESSAGE,
  RETRYING_MESSAGE,
  RETRY_STOPPED_MESSAGE,
} from '../lib/submission';

interface OfflineSubmitNoticeProps {
  online: boolean;
  autoRetryPending: boolean;
  embedded?: boolean;
  onSendNow: () => void;
}

/**
 * A submit waiting for the connection. Sits over the bottom of the form, which
 * stays on screen with its answers; the response goes out by itself when the
 * connection returns, or at once with "Send now".
 */
export default function OfflineSubmitNotice({
  online,
  autoRetryPending,
  embedded = false,
  onSendNow,
}: OfflineSubmitNoticeProps) {
  const message = !online
    ? OFFLINE_WAITING_MESSAGE
    : autoRetryPending
      ? RETRYING_MESSAGE
      : RETRY_STOPPED_MESSAGE;

  return (
    <div
      className={`${embedded ? 'absolute' : 'fixed'} inset-x-0 bottom-0 z-40 flex justify-center p-4 pointer-events-none`}
    >
      <div
        className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 shadow-lg dark:border-amber-900/60 dark:bg-amber-950/90 dark:text-amber-100"
        role="status"
        aria-live="polite"
        data-testid="offline-submit-notice"
      >
        <svg className="h-5 w-5 flex-shrink-0" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z"
            clipRule="evenodd"
          />
        </svg>
        <p className="min-w-0 flex-1" data-testid="offline-submit-message">
          {message}
        </p>
        <Button size="sm" onClick={onSendNow} data-testid="offline-submit-send-now">
          Send now
        </Button>
      </div>
    </div>
  );
}
