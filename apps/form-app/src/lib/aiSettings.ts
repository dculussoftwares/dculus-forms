import type { SettingsOp } from './aiAgentTypes';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** GraphQL adds __typename to what it returns and rejects it in what it is sent. */
const withoutTypename = (value: any): any => {
  if (Array.isArray(value) || !value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '__typename').map(([key, item]) => [key, withoutTypename(item)]));
};

/**
 * The settings to save for a confirmed card. updateForm replaces `submissionLimits`, `quiz` and
 * `accessControl` as a whole, and the card may be older than the last settings change, so only what
 * the card names is taken from it and the rest from the settings as they are now.
 * Null when the dates no longer fit together.
 */
export function settingsToSave(op: SettingsOp, stored: unknown): Record<string, unknown> | null {
  const current = withoutTypename(stored) ?? {};
  const proposed = op.settings as Record<string, any>;
  const changed = new Set(op.changes.map((change) => change.setting));
  const out: Record<string, unknown> = { ...proposed };

  if (proposed.submissionLimits) {
    const limits = { ...current.submissionLimits };
    if (changed.has('maxResponses')) limits.maxResponses = proposed.submissionLimits.maxResponses;
    if (changed.has('openAt') || changed.has('closeAt')) {
      const now = current.submissionLimits?.timeWindow;
      const kept = now?.enabled ? now : {};
      const next = proposed.submissionLimits.timeWindow ?? {};
      const startDate = (changed.has('openAt') ? next.startDate : kept.startDate) || undefined;
      const endDate = (changed.has('closeAt') ? next.endDate : kept.endDate) || undefined;
      // A date without a time closes at the end of that day
      if (startDate && endDate && new Date(DATE_ONLY.test(endDate) ? `${endDate}T23:59:59` : endDate) <= new Date(DATE_ONLY.test(startDate) ? `${startDate}T00:00:00` : startDate)) return null;
      limits.timeWindow = { enabled: Boolean(startDate || endDate), ...(startDate && { startDate }), ...(endDate && { endDate }) };
    }
    out.submissionLimits = Object.fromEntries(Object.entries(limits).filter(([, value]) => value));
  }

  if (proposed.quiz && current.quiz) {
    const visibility = proposed.quiz.respondentVisibility;
    out.quiz = {
      ...current.quiz,
      ...(changed.has('quizEnabled') && { enabled: proposed.quiz.enabled }),
      ...(changed.has('quizPassPercent') && { passThresholdPercent: proposed.quiz.passThresholdPercent }),
      respondentVisibility: {
        ...visibility,
        ...current.quiz.respondentVisibility,
        ...(changed.has('quizShowScore') && { totalScore: visibility?.totalScore }),
        ...(changed.has('quizShowCorrectAnswers') && { correctAnswers: visibility?.correctAnswers }),
      },
    };
  }

  // Turning sign-in on keeps the allowed domains; turning it off clears them
  if (proposed.accessControl?.enabled) {
    out.accessControl = { ...proposed.accessControl, allowedDomains: current.accessControl?.allowedDomains ?? [] };
  }
  return out;
}
