/**
 * Previous-period comparison badge: "▲ 12%" / "▼ 8%" with the full sentence for screen readers.
 * Direction is carried by the arrow glyph and the text, never by colour alone.
 */
import React from 'react';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import { computeDelta } from './insightsScope';

interface Props {
  current: number;
  previous: number | null | undefined;
  className?: string;
}

export const DeltaBadge: React.FC<Props> = ({ current, previous, className }) => {
  const { t } = useTranslation('insights');
  if (previous === null || previous === undefined) return null;
  const delta = computeDelta(current, previous);
  if (delta.kind === 'none') return null;

  const values = { percent: delta.kind === 'up' || delta.kind === 'down' ? delta.percent : 0, previous: previous.toLocaleString() };
  const visible =
    delta.kind === 'up' ? `▲ +${delta.percent}%` : delta.kind === 'down' ? `▼ −${delta.percent}%` : delta.kind === 'new' ? `▲ ${t('compare.newShort')}` : `● 0%`;
  const sentence = t(`compare.${delta.kind}`, { values });

  return (
    <span
      data-testid="delta-badge"
      data-delta={delta.kind}
      className={cn(
        'inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
        delta.kind === 'up' || delta.kind === 'new' ? 'bg-emerald-50 text-emerald-800' : delta.kind === 'down' ? 'bg-red-50 text-red-800' : 'bg-[var(--tf-faint)] text-muted-foreground',
        className
      )}
    >
      <span aria-hidden="true">{visible}</span>
      <span className="sr-only">{sentence}</span>
    </span>
  );
};
