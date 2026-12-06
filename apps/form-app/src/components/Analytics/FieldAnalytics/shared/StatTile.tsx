import React from 'react';
import { cn } from '@dculus/utils';

interface StatTileProps {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

/** Compact "label / big number / hint" tile used across the field analytics views. */
export const StatTile: React.FC<StatTileProps> = ({ label, value, hint, icon, className }) => (
  <div className={cn('rounded-xl border border-[var(--tf-border-medium)] bg-card p-4 min-w-0', className)}>
    <div className="flex items-center justify-between gap-2 text-sm text-foreground">
      <span className="truncate">{label}</span>
      {icon && <span className="text-muted-foreground flex-shrink-0" aria-hidden="true">{icon}</span>}
    </div>
    <div className="mt-1 text-2xl font-bold text-primary truncate">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-muted-foreground truncate">{hint}</div>}
  </div>
);
