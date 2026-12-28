import React from 'react';
import { Loader2 } from 'lucide-react';
import { definitionForNode, stepName, type StepDefinition } from '../catalog';

export const ACTIVE_RUN_STATUSES = ['RUNNING', 'WAITING'];

export const isRunActive = (status: string | undefined | null) =>
  !!status && ACTIVE_RUN_STATUSES.includes(status);

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

export function formatDuration(startedAt: string, endedAt: string | null | undefined, t: Translate): string | null {
  if (!endedAt) return null;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return t('runs.duration.milliseconds', { values: { count: ms } });
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) return t('runs.duration.seconds', { values: { count: totalSeconds.toFixed(1) } });
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  return t('runs.duration.minutesSeconds', { values: { minutes, seconds } });
}

// Amber, shared by the run- and step-level PARTIAL badge: the work ran but did not fully deliver
// (some emails in a batch failed, or a send was skipped for quota). Deliberately neither the green
// of COMPLETED nor the red of FAILED — reading it as either one is the thing this status exists to
// prevent.
const PARTIAL_STATUS_STYLE: React.CSSProperties = {
  backgroundColor: 'rgba(190,153,58,0.08)',
  color: '#9c7818',
  border: '1px solid rgba(190,153,58,0.16)',
};

const RUN_STATUS_STYLE: Record<string, React.CSSProperties> = {
  RUNNING: { backgroundColor: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe' },
  WAITING: { backgroundColor: 'rgba(190,153,58,0.08)', color: '#9c7818', border: '1px solid rgba(190,153,58,0.16)' },
  COMPLETED: { backgroundColor: 'var(--tf-green-bg)', color: 'var(--tf-green)', border: '1px solid var(--tf-green-bg-md)' },
  PARTIAL: PARTIAL_STATUS_STYLE,
  FAILED: { backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)', border: '1px solid var(--tf-error-bg-md)' },
  // A scheduled tick that never started because the previous run was still going. Muted like
  // CANCELLED — nothing ran and nothing is wrong, it is here so the gap in the history is explained.
  SKIPPED: { backgroundColor: 'var(--tf-faint)', color: 'var(--tf-muted)', border: '1px solid var(--tf-border)' },
  CANCELLED: { backgroundColor: 'var(--tf-faint)', color: 'var(--tf-muted)', border: '1px solid var(--tf-border)' },
};

export const runStatusStyle = (status: string): React.CSSProperties =>
  RUN_STATUS_STYLE[status] ?? RUN_STATUS_STYLE.CANCELLED;

const STEP_STATUS_STYLE: Record<string, React.CSSProperties> = {
  SUCCESS: { backgroundColor: 'var(--tf-green-bg)', color: 'var(--tf-green)', border: '1px solid var(--tf-green-bg-md)' },
  PARTIAL: PARTIAL_STATUS_STYLE,
  FAILED: { backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)', border: '1px solid var(--tf-error-bg-md)' },
  SKIPPED: { backgroundColor: 'var(--tf-faint)', color: 'var(--tf-muted)', border: '1px solid var(--tf-border)' },
};

export const stepStatusStyle = (status: string): React.CSSProperties =>
  STEP_STATUS_STYLE[status] ?? STEP_STATUS_STYLE.SKIPPED;

export function getRunStatusIcon(status: string) {
  if (status === 'RUNNING' || status === 'WAITING') return Loader2;
  return null;
}

/** Step runs record `action:<type>` for actions and the plain node type for everything else. */
export function getStepRunDefinition(nodeType: string): StepDefinition {
  const [type, actionType] = nodeType.split(':');
  return definitionForNode({ id: '', type, data: { actionType } }, 'form.submitted');
}

export function getStepRunLabel(nodeType: string, t: Translate): string {
  // A run doesn't say whether a condition was a split, or which trigger started it.
  if (nodeType === 'condition' || nodeType === 'trigger') return t(`runs.stepTypes.${nodeType}`);
  const definition = getStepRunDefinition(nodeType);
  return definition.id === 'unknown' ? nodeType.replace(/^action:/, '') : stepName(definition, t);
}
