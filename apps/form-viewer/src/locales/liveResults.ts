/**
 * Copy for the public live-results page. form-viewer has no i18n framework
 * (see quizResult.ts), so this is the single home for these strings.
 */
export const liveResultsLabels = {
  pageTitle: (formTitle: string) => `${formTitle} - Live results`,
  genericTitle: 'Live results',
  loading: 'Loading live results…',
  live: 'Live',
  refreshing: 'Updating every 15 seconds',
  responses: (count: number) => (count === 1 ? 'response' : 'responses'),
  totalLabel: 'Total responses',
  noQuestions: 'This form has no questions that can be shown here yet.',
  noResponses: 'Waiting for the first response…',
  notFoundTitle: 'Live results are not available',
  notFoundMessage: 'This link is invalid, or the owner has turned live results off. Ask them for a new link.',
  errorTitle: 'Could not load live results',
  errorMessage: 'We will keep trying automatically.',
  optionSummary: (label: string, count: number, percent: number) => `${label}: ${count} (${percent}%)`,
  legendLabel: 'Legend',
  poweredBy: 'Powered by Dculus Forms',
};
