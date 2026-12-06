import React from 'react';
import { BarChart3 } from 'lucide-react';
import { cn } from '@dculus/utils';

interface EmptyStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

/** Centered empty / no-data message. Never renders a missing title as "undefined". */
export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, icon, className }) => (
  <div className={cn('flex flex-col items-center justify-center text-center py-10 px-4', className)}>
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--tf-faint)] text-muted-foreground mb-3" aria-hidden="true">
      {icon ?? <BarChart3 className="h-6 w-6" />}
    </div>
    {title ? <p className="font-medium text-primary">{title}</p> : null}
    {description ? <p className="mt-1 text-sm text-foreground max-w-md">{description}</p> : null}
  </div>
);
