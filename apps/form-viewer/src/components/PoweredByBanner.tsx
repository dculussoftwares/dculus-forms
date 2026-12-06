/** Destination for the banner link; the UTM tags let OpenPanel attribute signups. */
export const POWERED_BY_URL =
  'https://dculus.com/forms?utm_source=powered_by&utm_medium=form_footer&utm_campaign=free_plan_branding';

interface PoweredByBannerProps {
  /** Tighter padding for the embedded (`/embed/:shortUrl`) frame. */
  embedded?: boolean;
}

/** The Dculus Forms mark (same artwork as public/favicon.svg). */
function DculusMark() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#3c323e" />
      <rect x="14" y="14" width="30" height="38" rx="6" fill="#f7f7f8" />
      <rect x="20" y="21" width="12" height="3" rx="1.5" fill="#3c323e" />
      <rect x="20" y="28" width="18" height="7" rx="3.5" fill="#dedcde" />
      <rect x="20" y="38" width="18" height="7" rx="3.5" fill="#dedcde" />
      <path
        d="M40 25C40 15 46 9 55 9c1 10-6 16-15 16Z"
        fill="#36b59d"
        stroke="#3c323e"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Microsoft Forms-style footer shown on forms owned by free-plan
 * organizations. A real link (no `nofollow`) opening in a new tab, so
 * respondents keep their in-progress answers. Server-decided via
 * `Form.showBranding`; the viewer never sees plan details.
 */
export default function PoweredByBanner({ embedded = false }: PoweredByBannerProps) {
  return (
    <footer
      data-testid="powered-by-banner"
      className={`w-full shrink-0 border-t border-border bg-background/95 text-foreground ${embedded ? 'py-2' : 'py-3'}`}
    >
      <a
        href={POWERED_BY_URL}
        target="_blank"
        rel="noopener"
        className="mx-auto flex w-fit items-center gap-2 rounded px-2 text-sm text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <DculusMark />
        <span>
          Powered by <strong className="font-semibold text-foreground">Dculus Forms</strong>
        </span>
        <span aria-hidden="true" className="text-muted-foreground/60">|</span>
        <span className="underline underline-offset-2">Create your own form</span>
      </a>
    </footer>
  );
}
