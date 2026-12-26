import React from 'react';
import { BUTTON_EFFECTS, type ButtonEffect } from '@dculus/types/embed.js';
import { useTranslation } from '../../hooks/useTranslation';

/** The same motion embed.js gives the real button; keep the two in step. */
const CSS = `
@keyframes df-glow{0%,100%{box-shadow:0 0 6px 1px var(--df-fx)}50%{box-shadow:0 0 18px 7px var(--df-fx)}}
@keyframes df-pulse{0%{box-shadow:0 0 0 0 var(--df-fx)}70%,100%{box-shadow:0 0 0 12px transparent}}
@keyframes df-bounce{0%,60%,100%{transform:translateY(0)}70%{transform:translateY(-10px)}80%{transform:translateY(0)}90%{transform:translateY(-4px)}}
@keyframes df-wiggle{0%,70%,100%{transform:rotate(0)}75%,85%{transform:rotate(-6deg)}80%,90%{transform:rotate(6deg)}}
@media (prefers-reduced-motion:no-preference){
[data-df-effect=glow]{animation:df-glow 2s ease-in-out infinite}
[data-df-effect=pulse]{animation:df-pulse 1.6s ease-out infinite}
[data-df-effect=bounce]{animation:df-bounce 2.4s ease infinite}
[data-df-effect=wiggle]{animation:df-wiggle 2.6s ease infinite}}`;

export const ButtonEffectStyles: React.FC = () => <style>{CSS}</style>;

/** Props that animate an element the way the chosen effect will. */
export const effectProps = (effect: ButtonEffect, color: string) => ({
  'data-df-effect': effect,
  style: { '--df-fx': color } as React.CSSProperties,
});

interface ButtonEffectPickerProps {
  value: ButtonEffect;
  color: string;
  onChange: (effect: ButtonEffect) => void;
}

/** Each choice plays its own effect, so they can be compared before picking. */
export const ButtonEffectPicker: React.FC<ButtonEffectPickerProps> = ({
  value,
  color,
  onChange,
}) => {
  const { t } = useTranslation('embed');
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const count = BUTTON_EFFECTS.length;
    const next = BUTTON_EFFECTS[(BUTTON_EFFECTS.indexOf(value) + step + count) % count];
    onChange(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-testid="embed-effect-${next}"]`)?.focus();
  };
  return (
    <div
      className="grid grid-cols-2 gap-2"
      role="radiogroup"
      aria-label={t('options.effect')}
      onKeyDown={onKeyDown}
    >
      <ButtonEffectStyles />
      {BUTTON_EFFECTS.map((effect) => (
        <button
          key={effect}
          type="button"
          role="radio"
          aria-checked={value === effect}
          tabIndex={value === effect ? 0 : -1}
          onClick={() => onChange(effect)}
          className={`flex h-20 flex-col items-center justify-center gap-3 rounded-xl border-2 text-xs ${
            value === effect
              ? 'border-primary bg-primary/5 font-semibold'
              : 'border-border hover:border-primary/40'
          }`}
          data-testid={`embed-effect-${effect}`}
        >
          <span
            aria-hidden="true"
            className="rounded-full"
            {...effectProps(effect, color)}
          >
            <span
              className="block h-4 w-12 rounded-full"
              style={{ background: color }}
            />
          </span>
          {t(`options.effects.${effect}`)}
        </button>
      ))}
    </div>
  );
};
