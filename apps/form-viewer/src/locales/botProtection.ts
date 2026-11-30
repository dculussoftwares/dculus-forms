/**
 * Copy for the bot check on protected forms. form-viewer has no i18n framework
 * (see quizResult.ts), so this is the single home for these strings.
 */
export const botProtectionLabels = {
  challengePrompt: 'Please confirm you are human to continue',
  blocked:
    "We couldn't run the security check. Turn off any content blocker for this page, then try again.",
  failed: "We couldn't verify that you're human. Please try again.",
  timeout: 'The security check took too long. Please try again.',
  unsupported: "Your browser can't run the security check. Please try a different browser.",
  rateLimited: 'Too many attempts in a short time. Please wait a few minutes and try again.',
  required: 'The security check expired. Please submit again.',
};
