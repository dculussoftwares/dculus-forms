import React from 'react';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import { getCardNumbers } from '../../../utils/cardNumbering';

/** The card number of a canvas item in card mode; undefined in classic mode or for unnumbered items. */
export function useCardNumber(fieldId: string): number | undefined {
  const pages = useFormBuilderStore((s) => s.pages);
  const layout = useFormBuilderStore((s) => s.layout);
  return getCardNumbers(pages, layout).get(fieldId);
}

/**
 * Small number badge on a canvas question/grid card, shown only in card mode. Absolutely positioned,
 * so the parent must be `relative`; renders nothing in classic mode.
 */
export const CardNumberBadge: React.FC<{ number: number | undefined }> = ({ number }) => {
  const { t } = useTranslation('pageBuilderTab');
  if (number === undefined) return null;
  return (
    <span
      data-testid="card-number-badge"
      title={t('cardMode.cardNumber', { values: { number } })}
      aria-label={t('cardMode.cardNumber', { values: { number } })}
      className="pointer-events-none absolute -left-2 -top-2 z-10 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#3c323e] px-1.5 text-[10px] font-semibold leading-none text-white shadow-sm dark:bg-white dark:text-[#3c323e]"
    >
      {number}
    </span>
  );
};
