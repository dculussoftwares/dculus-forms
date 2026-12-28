import type { Automation } from './AutomationCard';

export const AUTOMATION_FILTERS = ['all', 'on', 'paused', 'attention'] as const;
export type AutomationFilter = (typeof AUTOMATION_FILTERS)[number];

/** The latest runs failed, or only some of what they send went out. */
export const needsAttention = (automation: Pick<Automation, 'consecutiveFailureCount' | 'lastRunStatus'>): boolean =>
  (automation.consecutiveFailureCount ?? 0) >= 1 || automation.lastRunStatus === 'PARTIAL';

const MATCHES: Record<AutomationFilter, (automation: Automation) => boolean> = {
  all: () => true,
  on: (a) => a.status === 'ACTIVE',
  // Everything that is off, drafts included, so On and Paused add up to All.
  paused: (a) => a.status !== 'ACTIVE',
  attention: needsAttention,
};

export const filterAutomations = (automations: Automation[], filter: AutomationFilter): Automation[] =>
  automations.filter(MATCHES[filter]);
