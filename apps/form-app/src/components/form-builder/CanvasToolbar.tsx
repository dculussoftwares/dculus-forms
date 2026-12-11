import React, { useRef } from 'react';
import { Palette, Monitor, Smartphone, Play, Files, SquareStack } from 'lucide-react';
import { PageModeType, resolvePageMode, type FormLayout } from '@dculus/types';
import { Button } from '@dculus/ui';
import { cn, trackEvent } from '@dculus/utils';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';
import { CoachMark } from './coachmarks/CoachMark';
import { ThemeStrip } from './design/ThemeStrip';

export type CanvasDevice = 'desktop' | 'mobile';

interface CanvasToolbarProps {
  /** Opens the global Design drawer. Stays visible for VIEWER — the drawer's
   * own controls are what get disabled, per docs/form-builder-redesign.md §2.4. */
  onOpenDesign: () => void;
  /** Opens the Design drawer scrolled to Brand & style. */
  onOpenBrand?: () => void;
  /** Opens the Design drawer with the full theme gallery expanded. */
  onOpenThemes?: () => void;
  layout: FormLayout;
  canEditLayout: boolean;
  onLayoutUpdate: (updates: Partial<FormLayout>) => void;
  onTokensReset: () => void;
  device: CanvasDevice;
  onDeviceChange: (device: CanvasDevice) => void;
  /** ▶ Preview — relocated here from FormBuilderHeader per the prototype (ticket #231). */
  onOpenPreview: () => void;
  /** For the `form_presentation_changed` event when the Pages / Cards switch is used. */
  formId?: string;
}

/**
 * CanvasToolbar — slim bar atop the Content canvas: 🎨 Style · theme strip · device toggle
 * · ▶ Preview. See docs/form-builder-redesign.md §2.4 and the prototype's
 * `.canvas .toolbar` markup.
 */
export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  onOpenDesign,
  onOpenBrand,
  onOpenThemes,
  layout,
  canEditLayout,
  onLayoutUpdate,
  onTokensReset,
  device,
  onDeviceChange,
  onOpenPreview,
  formId,
}) => {
  const { t } = useTranslation('canvasToolbar');
  const showStyleSwitch = isCardFormsEnabled();
  const pageMode = resolvePageMode(layout);
  // Same write as the Design drawer's Form style control: only layout.pageMode changes, so
  // switching back and forth never alters questions, logic or responses.
  const selectPageMode = (next: PageModeType) => {
    if (!canEditLayout || next === pageMode) return;
    onLayoutUpdate({ pageMode: next });
    trackEvent('form_presentation_changed', { form_id: formId, page_mode: next, source: 'toolbar' });
  };
  // Roving radio group: one Tab stop (the checked option); arrows move between and select options
  const styleRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onStyleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
      : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + styleOptions.length) % styleOptions.length;
    styleRefs.current[next]?.focus();
    selectPageMode(styleOptions[next].mode);
  };
  const styleOptions = [
    { mode: PageModeType.MULTIPAGE, Icon: Files, label: t('styleSwitch.pages'), hint: t('styleSwitch.pagesTooltip') },
    { mode: PageModeType.CARDS, Icon: SquareStack, label: t('styleSwitch.cards'), hint: t('styleSwitch.cardsTooltip') },
  ];

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-2 px-3',
        // Card forms wrap in a narrow canvas; the classic toolbar stays one fixed-height row so the
        // cards below do not shift (a wrapped row pushed the card actions under the Ask AI pill)
        pageMode === PageModeType.CARDS ? 'min-h-11 flex-wrap gap-y-1 py-1' : 'h-11'
      )}
      style={{ borderBottom: '1px solid var(--tf-border-medium)' }}
      data-testid="canvas-toolbar"
    >
      <CoachMark id="brand" side="bottom" align="start">
        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenBrand ?? onOpenDesign}
          className="h-8 px-3 text-xs"
          data-testid="canvas-toolbar-design-button"
        >
          <Palette className="w-3.5 h-3.5 mr-1.5" />
          {t('buttons.style')}
        </Button>
      </CoachMark>

      <ThemeStrip
        layout={layout}
        canEditLayout={canEditLayout}
        onLayoutUpdate={onLayoutUpdate}
        onReset={onTokensReset}
        onMore={onOpenThemes ?? onOpenBrand ?? onOpenDesign}
      />

      <span className="flex-1" />

      {showStyleSwitch && (
        <div
          className="flex shrink-0 items-center overflow-hidden rounded-lg"
          style={{ border: '1px solid var(--tf-border-strong)' }}
          role="radiogroup"
          aria-label={t('styleSwitch.ariaLabel')}
          data-testid="canvas-toolbar-style-switch"
        >
          {styleOptions.map(({ mode, Icon, label, hint }, index) => {
            const active = pageMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={active}
                ref={(element) => {
                  styleRefs.current[index] = element;
                }}
                tabIndex={active ? 0 : -1}
                disabled={!canEditLayout}
                onClick={() => selectPageMode(mode)}
                onKeyDown={(event) => onStyleKeyDown(event, index)}
                title={canEditLayout ? hint : t('styleSwitch.readOnly')}
                data-testid={`canvas-toolbar-style-${mode}`}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed"
                style={{
                  background: active ? 'var(--tf-faint)' : 'transparent',
                  color: active ? 'var(--tf-dark)' : 'var(--tf-muted)',
                  ...(index === 0 ? { borderRight: '1px solid var(--tf-border-strong)' } : null),
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      )}

      <div
        className="flex shrink-0 items-center overflow-hidden rounded-lg"
        style={{ border: '1px solid var(--tf-border-strong)' }}
        role="group"
        aria-label={t('deviceToggle.ariaLabel')}
      >
        <button
          onClick={() => onDeviceChange('desktop')}
          title={t('deviceToggle.desktopTooltip')}
          data-testid="canvas-toolbar-device-desktop"
          aria-pressed={device === 'desktop'}
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors',
          )}
          style={{
            background: device === 'desktop' ? 'var(--tf-faint)' : 'transparent',
            color: device === 'desktop' ? 'var(--tf-dark)' : 'var(--tf-muted)',
            borderRight: '1px solid var(--tf-border-strong)',
          }}
        >
          <Monitor className="h-3.5 w-3.5" />
          {t('deviceToggle.desktop')}
        </button>
        <button
          onClick={() => onDeviceChange('mobile')}
          title={t('deviceToggle.mobileTooltip')}
          data-testid="canvas-toolbar-device-mobile"
          aria-pressed={device === 'mobile'}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
          style={{
            background: device === 'mobile' ? 'var(--tf-faint)' : 'transparent',
            color: device === 'mobile' ? 'var(--tf-dark)' : 'var(--tf-muted)',
          }}
        >
          <Smartphone className="h-3.5 w-3.5" />
          {t('deviceToggle.mobile')}
        </button>
      </div>

      <span className="flex-1" />

      <Button
        variant="ghost"
        size="sm"
        onClick={onOpenPreview}
        className="h-8 px-3 text-xs"
        data-testid="canvas-toolbar-preview-button"
      >
        <Play className="w-3.5 h-3.5 mr-1.5" />
        {t('buttons.preview')}
      </Button>
    </div>
  );
};

export default CanvasToolbar;
