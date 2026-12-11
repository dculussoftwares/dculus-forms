import React from 'react';
import { Button } from '@dculus/ui';
import { cn } from '@dculus/utils';

export interface ChoiceTile<T extends string> {
  value: T;
  label: string;
  sub: string;
  testId: string;
  visual?: React.ReactNode;
}

interface ChoiceTilesProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: Array<ChoiceTile<T>>;
  ariaLabel: string;
}

/** Large two-up tiles behaving as one radio group: arrows move and select, like native radios. */
export function ChoiceTiles<T extends string>({ value, onChange, options, ariaLabel }: ChoiceTilesProps<T>) {
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const index = options.findIndex((option) => option.value === value);
    const next = options[(index + (forward ? 1 : -1) + options.length) % options.length];
    onChange(next.value);
    (event.currentTarget.querySelector(`[data-testid="${next.testId}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div role="radiogroup" aria-label={ariaLabel} onKeyDown={onKeyDown} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Button
            key={option.value}
            type="button"
            variant="ghost"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-testid={option.testId}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-auto w-full flex-col items-stretch justify-start gap-3 whitespace-normal rounded-xl border-2 p-4 text-left',
              selected
                ? 'border-primary bg-primary/5 text-primary hover:bg-primary/5 hover:text-primary'
                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:bg-background hover:text-foreground'
            )}
          >
            {option.visual}
            <span className="block">
              <span className="block text-base font-semibold">{option.label}</span>
              <span className="block text-sm font-normal opacity-80">{option.sub}</span>
            </span>
          </Button>
        );
      })}
    </div>
  );
}
