import React from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import type { LiveStatus } from './useLiveInsights';

interface Props {
  status: LiveStatus;
  enabled: boolean;
  onToggle: () => void;
  /** Large variant for the presenter. */
  large?: boolean;
  className?: string;
}

const DOT: Record<LiveStatus, string> = {
  live: 'bg-green-500',
  connecting: 'bg-green-500',
  reconnecting: 'bg-amber-500',
  paused: 'bg-muted-foreground',
};

/** "Live" pill: pulsing green dot (still when reduced motion is requested) + pause/resume. */
export const LivePill: React.FC<Props> = ({ status, enabled, onToggle, large = false, className }) => {
  const { t } = useTranslation('insights');
  const pulsing = status === 'live' || status === 'connecting';
  return (
    <div
      role="group"
      aria-label={t('live.group')}
      data-testid="live-pill"
      data-status={status}
      className={cn('inline-flex items-center gap-1 rounded-full border border-[var(--tf-border-medium)] bg-card pl-3 pr-1', large ? 'h-11 text-base' : 'h-9 text-xs', className)}
    >
      <span className="relative flex h-2 w-2" aria-hidden="true">
        {pulsing ? <span className={cn('absolute inline-flex h-full w-full rounded-full opacity-60 animate-ping motion-reduce:animate-none', DOT[status])} /> : null}
        <span className={cn('relative inline-flex h-2 w-2 rounded-full', DOT[status])} />
      </span>
      <span role="status" className="font-medium text-foreground px-1">{t(pulsing ? 'live.label' : `live.${status}`)}</span>
      <Button
        variant="ghost"
        size="sm"
        className={cn('rounded-full p-0', large ? 'h-9 w-9' : 'h-7 w-7')}
        onClick={onToggle}
        aria-label={enabled ? t('live.pause') : t('live.resume')}
        aria-pressed={!enabled}
      >
        {enabled ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
      </Button>
    </div>
  );
};
