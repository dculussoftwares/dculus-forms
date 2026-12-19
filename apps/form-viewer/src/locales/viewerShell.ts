/**
 * Copy for the viewer's page shell: titles, the not-found screen's way out and
 * the accessibility landmarks. form-viewer has no i18n framework (see
 * quizResult.ts), so this is the single home for these respondent-facing strings.
 */
export const viewerShellLabels = {
  /** Tab title while a form is not shown (not found, unavailable, loading failed). */
  appTitle: 'Dculus Forms',
  notFoundTitle: 'Form not found',
  unavailableTitle: 'Form unavailable',
  /** Where the not-found screen sends people. */
  homeLink: 'Go to Dculus Forms',
  homeUrl: 'https://dculus.com/forms',
  /** Visually hidden skip link target label. */
  skipToForm: 'Skip to form',
};

/** The longest tab title and share title (the share image and og:title use the same cap). */
export const MAX_TITLE_LENGTH = 120;

/** `title` cut to `MAX_TITLE_LENGTH` characters, with an ellipsis when cut. */
export function truncateTitle(title: string, max = MAX_TITLE_LENGTH): string {
  const trimmed = title.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}
