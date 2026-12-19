import React, { useRef } from 'react';
import { Palette, Monitor, Smartphone, Play, Files, SquareStack, Undo2, Redo2 } from 'lucide-react';
import { PageModeType, resolvePageMode, type FormLayout } from '@dculus/types';
import { Button } from '@dculus/ui';
import { cn, trackEvent } from '@dculus/utils';
import { isCardFormsEnabled } from '../../lib/config';
import { useTranslation } from '../../hooks/useTranslation';
import { CoachMark } from './coachmarks/CoachMark';
import { ThemeStrip } from './design/ThemeStrip';

export type CanvasDevice = 'desktop' | 'mobile';

interface PillOption<T extends string> {
  value: T;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  title?: string;
  testId: string;
}

/** Sliding pill: a two-option switch whose white thumb glides under the active label. */
function SlidingPill<T extends string>({
  options,
  value,
  onChange,
  disabled,
  ariaLabel,
  semantics,
  testId,
}: {
  options: [PillOption<T>, PillOption<T>];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel: string;
  /** radio: roving group (style); pressed: independent toggle buttons (device) */
  semantics: 'radio' | 'pressed';
  testId?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = options[0].value === value ? 0 : 1;
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
      : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    refs.current[next]?.focus();
    onChange(options[next].value);
  };
  return (
    <div
      className="relative grid shrink-0 grid-cols-2 rounded-full p-[3px]"
      style={{ background: 'var(--tf-faint)', border: '1px solid var(--tf-border-medium)' }}
      role={semantics === 'radio' ? 'radiogroup' : 'group'}
      aria-label={ariaLabel}
      data-testid={testId}
    >
      <span
        aria-hidden
        className="absolute bottom-[3px] left-[3px] top-[3px] rounded-full bg-primary shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none"
        style={{ width: 'calc(50% - 3px)', transform: `translateX(${activeIndex * 100}%)` }}
      />
      {options.map(({ value: optionValue, label, Icon, title, testId: optionTestId }, index) => {
        const active = index === activeIndex;
        return (
          <button
            key={optionValue}
            type="button"
            {...(semantics === 'radio'
              ? { role: 'radio', 'aria-checked': active, tabIndex: active ? 0 : -1 }
              : { 'aria-pressed': active })}
            ref={(element) => {
              refs.current[index] = element;
            }}
            disabled={disabled}
            onClick={() => onChange(optionValue)}
            onKeyDown={semantics === 'radio' ? (event) => onKeyDown(event, index) : undefined}
            title={title}
            data-testid={optionTestId}
            className={cn(
              'relative z-10 flex items-center justify-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed',
              active && 'text-primary-foreground'
            )}
            style={active ? undefined : { color: 'var(--tf-muted)' }}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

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
  /** Undo/redo of the builder's local edit history. Buttons render only when `onUndo` is given. */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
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
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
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
  const styleOptions = [
    { value: PageModeType.MULTIPAGE, Icon: Files, label: t('styleSwitch.pages'), title: canEditLayout ? t('styleSwitch.pagesTooltip') : t('styleSwitch.readOnly'), testId: `canvas-toolbar-style-${PageModeType.MULTIPAGE}` },
    { value: PageModeType.CARDS, Icon: SquareStack, label: t('styleSwitch.cards'), title: canEditLayout ? t('styleSwitch.cardsTooltip') : t('styleSwitch.readOnly'), testId: `canvas-toolbar-style-${PageModeType.CARDS}` },
  ] as [PillOption<PageModeType>, PillOption<PageModeType>];
  const deviceOptions = [
    { value: 'desktop', Icon: Monitor, label: t('deviceToggle.desktop'), title: t('deviceToggle.desktopTooltip'), testId: 'canvas-toolbar-device-desktop' },
    { value: 'mobile', Icon: Smartphone, label: t('deviceToggle.mobile'), title: t('deviceToggle.mobileTooltip'), testId: 'canvas-toolbar-device-mobile' },
  ] as [PillOption<CanvasDevice>, PillOption<CanvasDevice>];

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
      {onUndo && (
        <div className="flex shrink-0 items-center" role="group" aria-label={t('history.ariaLabel')}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onUndo}
            disabled={!canUndo}
            title={t('history.undoTooltip')}
            aria-label={t('history.undo')}
            className="h-8 w-8 p-0"
            data-testid="canvas-toolbar-undo"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onRedo}
            disabled={!canRedo}
            title={t('history.redoTooltip')}
            aria-label={t('history.redo')}
            className="h-8 w-8 p-0"
            data-testid="canvas-toolbar-redo"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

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
        <SlidingPill
          options={styleOptions}
          value={pageMode}
          onChange={selectPageMode}
          disabled={!canEditLayout}
          ariaLabel={t('styleSwitch.ariaLabel')}
          semantics="radio"
          testId="canvas-toolbar-style-switch"
        />
      )}

      <SlidingPill
        options={deviceOptions}
        value={device}
        onChange={onDeviceChange}
        ariaLabel={t('deviceToggle.ariaLabel')}
        semantics="pressed"
      />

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
