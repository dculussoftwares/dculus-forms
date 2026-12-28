import React from 'react';
import type { StepDefinition } from '../catalog';

const SIZES = {
  sm: { box: 'h-8 w-8 rounded-lg', icon: 'h-4 w-4' },
  md: { box: 'h-9 w-9 rounded-lg', icon: 'h-4 w-4' },
  lg: { box: 'h-11 w-11 rounded-xl', icon: 'h-5 w-5' },
} as const;

export const StepIcon: React.FC<{
  definition: Pick<StepDefinition, 'icon' | 'color' | 'background'>;
  size?: keyof typeof SIZES;
}> = ({ definition: { icon: Icon, color, background }, size = 'md' }) => (
  <span
    aria-hidden="true"
    className={`flex shrink-0 items-center justify-center ${SIZES[size].box}`}
    style={{ backgroundColor: background }}
  >
    <Icon className={SIZES[size].icon} style={{ color }} />
  </span>
);
