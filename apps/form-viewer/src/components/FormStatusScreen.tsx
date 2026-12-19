import { LoadingSpinner } from '@dculus/ui';
import { usePageMeta } from '../hooks/usePageMeta';
import { viewerShellLabels as shell } from '../locales/viewerShell';

/**
 * The window's height. `100vh` on mobile browsers is the height with the
 * address bar hidden, so a full-height form overflows by the bar and the
 * footer's Submit button hides beneath it; `100dvh` follows the visible area.
 *
 * On a landscape phone (under 500px tall) it becomes content height and the
 * page scrolls, instead of squeezing the question into a small inner scroller.
 */
export const VIEWPORT_HEIGHT =
  'h-screen supports-[height:100dvh]:h-dvh [@media(max-height:500px)_and_(orientation:landscape)]:!h-auto [@media(max-height:500px)_and_(orientation:landscape)]:min-h-dvh';

type FormStatusScreenProps =
  | { kind: 'loading'; embedded?: boolean }
  | {
      kind: 'message';
      title: string;
      message: string;
      /** A destructive title for a refusal (not found, limit reached); neutral otherwise. */
      tone?: 'error' | 'neutral';
      messageTestId?: string;
      embedded?: boolean;
    };

/**
 * What the viewer shows instead of a form: a spinner while it loads, or a
 * short title and message when there is no form to show. Embedded frames get
 * a compact box instead of the full window.
 */
export default function FormStatusScreen(props: FormStatusScreenProps) {
  const embedded = props.embedded ?? false;
  // A screen with no form to show gets its own tab title and stays out of search results
  usePageMeta({
    title: props.kind === 'message' ? `${props.title} | ${shell.appTitle}` : shell.appTitle,
    noindex: props.kind === 'message' && !embedded,
  });

  if (props.kind === 'loading') {
    return (
      <div
        className={embedded ? 'w-full min-h-[240px] flex items-center justify-center' : `${VIEWPORT_HEIGHT} w-full`}
        data-testid="form-viewer-loading"
      >
        <LoadingSpinner fullScreen={!embedded} size="md" />
      </div>
    );
  }

  const { title, message, tone = 'neutral', messageTestId } = props;
  return (
    <div
      className={`w-full flex items-center justify-center ${embedded ? 'min-h-[240px]' : VIEWPORT_HEIGHT}`}
      data-testid="form-viewer-error"
    >
      <div className="text-center p-4 sm:p-8">
        <h1 className={`text-2xl font-bold mb-2 ${tone === 'error' ? 'text-destructive' : 'text-foreground'}`}>
          {title}
        </h1>
        <p className={`text-muted-foreground${tone === 'error' ? ' mb-4' : ''}`} data-testid={messageTestId}>
          {message}
        </p>
        {!embedded && (
          <a
            href={shell.homeUrl}
            className="mt-4 inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-foreground underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {shell.homeLink}
          </a>
        )}
      </div>
    </div>
  );
}
