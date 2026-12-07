/**
 * Presenter mode: full-screen, big-type view of one question, or an auto-rotating set of them.
 * Uses the Fullscreen API when available and otherwise stays a fixed full-viewport overlay.
 * Data is the live InsightsData, so numbers keep updating while presenting.
 *
 * Keys: Esc exit, ArrowLeft/ArrowRight previous/next, Space pause/resume rotation.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dculus/ui';
import { getFieldTypeDisplayName } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import { EmptyState, HorizontalBars, getFieldHeadline } from '../shared';
import { AnimatedNumber } from './AnimatedNumber';
import { FieldWidgetBody } from './WidgetBodies';
import { getFieldChartRows, getFilterableRows } from './fieldChartRows';
import { ActiveFilterChips } from './ActiveFilterChips';
import { LivePill } from './LivePill';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';
import type { InsightsData } from './useInsightsData';

export const PRESENTER_INTERVALS = [5, 10, 20] as const;
export type PresenterInterval = (typeof PRESENTER_INTERVALS)[number];

interface Props {
  data: InsightsData;
  /** Questions to show, in order. Rotation is only active with more than one. */
  fieldIds: string[];
  initialInterval?: PresenterInterval;
  onExit: () => void;
}

type TFn = (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;

const isTypingTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || el.getAttribute('role') === 'combobox' || el.closest('[role="listbox"]') !== null);

export const PresenterMode: React.FC<Props> = ({ data, fieldIds, initialInterval = 10, onExit }) => {
  const { t } = useTranslation('insights');
  const { t: tv } = useTranslation('fieldAnalyticsViewer');
  const { t: tSel } = useTranslation('selectionFieldAnalytics');
  const reducedMotion = usePrefersReducedMotion();

  const fields = useMemo(
    () => fieldIds.map((id) => data.allFields.find((f) => f.fieldId === id)).filter((f): f is NonNullable<typeof f> => !!f),
    [fieldIds, data.allFields]
  );
  const count = fields.length;
  const multiple = count > 1;

  const [index, setIndex] = useState(0);
  const [interval, setIntervalSec] = useState<PresenterInterval>(initialInterval);
  // Auto-advancing content is motion: start paused when the user asked for reduced motion
  const [rotationPaused, setRotationPaused] = useState(reducedMotion);

  const rootRef = useRef<HTMLDivElement>(null);
  const enteredFullscreen = useRef(false);
  const previousFocus = useRef<Element | null>(null);

  const safeIndex = count ? Math.min(index, count - 1) : 0;
  const go = useCallback((delta: number) => setIndex((i) => (count ? (i + delta + count) % count : 0)), [count]);

  // Rotation. Depends on `safeIndex` so any manual navigation restarts the countdown.
  useEffect(() => {
    if (!multiple || rotationPaused) return undefined;
    const id = setTimeout(() => go(1), interval * 1000);
    return () => clearTimeout(id);
  }, [multiple, rotationPaused, interval, safeIndex, go]);

  // Keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight' && !isTypingTarget(e.target)) {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowLeft' && !isTypingTarget(e.target)) {
        e.preventDefault();
        go(-1);
      } else if ((e.key === ' ' || e.code === 'Space') && !isTypingTarget(e.target)) {
        // A focused button keeps its native Space behaviour
        if (e.target instanceof HTMLElement && e.target.tagName === 'BUTTON') return;
        e.preventDefault();
        if (multiple) setRotationPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, multiple, onExit]);

  // Fullscreen (best effort) + focus management + scroll lock
  useEffect(() => {
    previousFocus.current = document.activeElement;
    rootRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const el = rootRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      Promise.resolve(el.requestFullscreen())
        .then(() => {
          enteredFullscreen.current = true;
        })
        .catch(() => undefined); // denied/unsupported: the fixed overlay is the fallback
    }
    // The browser consumes Esc to leave fullscreen, so mirror that by closing the presenter
    const onFullscreenChange = () => {
      if (enteredFullscreen.current && !document.fullscreenElement) {
        enteredFullscreen.current = false;
        onExit();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.body.style.overflow = prevOverflow;
      if (enteredFullscreen.current && document.fullscreenElement) {
        enteredFullscreen.current = false;
        void document.exitFullscreen?.().catch(() => undefined);
      }
      if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
    };
  }, []);

  const field = fields[safeIndex];
  const rows = field ? getFieldChartRows(field) : null;
  const filterRows = field ? getFilterableRows(field) : null;
  const scope = data.scope;
  const headline = field ? getFieldHeadline(field, tv as TFn, tSel as TFn) : null;

  // Portalled to <body>: a transformed/overflow ancestor in the app shell would otherwise clip the
  // fixed overlay and let the app header show through at the top
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('present.dialogLabel')}
      tabIndex={-1}
      data-testid="presenter"
      className="fixed inset-0 z-[1000] flex h-screen w-screen flex-col bg-background text-foreground outline-none"
    >
      <div className="flex flex-wrap items-center gap-3 px-6 py-4 md:px-10">
        <LivePill status={data.live.status} enabled={data.live.enabled} stale={data.live.stale} lastUpdatedAt={data.live.lastUpdatedAt} onToggle={() => data.live.setEnabled(!data.live.enabled)} large />
        {multiple ? (
          <>
            <span className="text-base text-muted-foreground tabular-nums" data-testid="presenter-position">
              {t('present.position', { values: { current: safeIndex + 1, total: count } })}
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={() => go(-1)} aria-label={t('present.previous')}>
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRotationPaused((p) => !p)}
                aria-label={rotationPaused ? t('present.resumeRotation') : t('present.pauseRotation')}
                aria-pressed={rotationPaused}
              >
                {rotationPaused ? <Play className="h-5 w-5" aria-hidden="true" /> : <Pause className="h-5 w-5" aria-hidden="true" />}
              </Button>
              <Button variant="outline" size="sm" onClick={() => go(1)} aria-label={t('present.next')}>
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
          </>
        ) : null}
        <Button variant="outline" size="sm" className="ml-auto" onClick={onExit} aria-label={t('present.exit')}>
          <X className="h-5 w-5" aria-hidden="true" />
        </Button>
      </div>

      {scope.filters.length > 0 ? (
        <div className="px-6 pb-3 md:px-10">
          <ActiveFilterChips scope={scope} fields={data.allFields} matching={data.totalResponses} total={data.overallResponses} updating={data.updating} large />
        </div>
      ) : null}

      <div className="sr-only" role="status" aria-live={multiple && !rotationPaused ? 'off' : 'polite'}>
        {field ? t('present.announce', { values: { current: safeIndex + 1, total: count, title: field.fieldLabel || field.fieldId } }) : ''}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-6 pb-10 md:px-16">
        {field ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <div className="min-w-0 flex-1">
                <p className="text-lg text-muted-foreground">{getFieldTypeDisplayName(field.fieldType, (key: string) => tv(key))}</p>
                <h2 className="text-3xl font-bold leading-tight text-primary md:text-5xl">{field.fieldLabel || field.fieldId}</h2>
                {headline ? <div className="mt-2 text-xl font-semibold text-foreground md:text-2xl">{headline}</div> : null}
              </div>
              <div className="text-right">
                <div className="text-6xl font-bold tabular-nums text-primary md:text-8xl" data-testid="presenter-count">
                  <AnimatedNumber value={field.totalResponses} />
                </div>
                <div className="text-xl text-muted-foreground">
                  {t('present.answered')}
                </div>
              </div>
            </div>
            <div className="min-h-[40vh] flex-1">
              {rows ? (
                <HorizontalBars
                  items={rows.map((r) => ({ label: r.name, value: r.value, percentage: r.percentage, selectable: filterRows ? r.filterValue !== undefined : undefined }))}
                  ariaLabel={field.fieldLabel || field.fieldId}
                  maxItems={8}
                  overflow="label"
                  categorical
                  large
                  {...(filterRows
                    ? {
                        onSelect: (_: unknown, i: number) => {
                          const v = rows[i]?.filterValue;
                          if (v !== undefined) scope.toggleFilter(field.fieldId, v);
                        },
                        isSelected: (_: unknown, i: number) => {
                          const v = rows[i]?.filterValue;
                          return v !== undefined && scope.isSelected(field.fieldId, v);
                        },
                        selectLabel: (item: { label: string }, count: number) =>
                          t('filters.optionLabel', { values: { question: field.fieldLabel || field.fieldId, option: item.label, count } }),
                      }
                    : {})}
                />
              ) : field.totalResponses > 0 ? (
                <div className="h-full min-h-[40vh]">
                  <FieldWidgetBody field={field} size="full" totalResponses={data.totalResponses} scope={scope} chartOnly />
                </div>
              ) : (
                <EmptyState title={t('present.noData')} />
              )}
            </div>
          </>
        ) : (
          <EmptyState title={t('present.noQuestions')} />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2 px-6 pb-4 pt-2 md:px-10" data-testid="presenter-footer">
        <span className="text-xs text-muted-foreground">{t(multiple ? 'present.keysHint' : 'present.keysHintSingle')}</span>
        {multiple ? (
          <>
            <RotationRing seconds={interval} cycleKey={`${safeIndex}-${interval}`} paused={rotationPaused} reducedMotion={reducedMotion} label={rotationPaused ? t('present.countdownPaused') : t('present.countdown', { values: { count: interval } })} />
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span id="presenter-interval-label">{t('present.interval')}</span>
              <Select value={String(interval)} onValueChange={(v) => setIntervalSec(Number(v) as PresenterInterval)}>
                <SelectTrigger className="h-9 w-[9.5rem]" aria-labelledby="presenter-interval-label" data-testid="presenter-interval">
                  <SelectValue />
                </SelectTrigger>
                {/* Rendered inside the overlay: a body portal would sit behind it and vanish in real fullscreen */}
                <SelectContent container={rootRef.current} side="top" className="z-[1100]">
                  {PRESENTER_INTERVALS.map((s) => (
                    <SelectItem key={s} value={String(s)}>{t('present.intervalOption', { values: { count: s } })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body
  );
};

/** Countdown to the next question. A reduced-motion user gets a static ring plus the text label. */
const RotationRing: React.FC<{ seconds: number; cycleKey: string; paused: boolean; reducedMotion: boolean; label: string }> = ({ seconds, cycleKey, paused, reducedMotion, label }) => (
  <span className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="presenter-countdown" data-paused={paused}>
    <style>{'@keyframes presenter-ring{from{stroke-dashoffset:0}to{stroke-dashoffset:100}}'}</style>
    <svg key={cycleKey} viewBox="0 0 24 24" className="h-7 w-7 -rotate-90" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <circle
        cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
        pathLength={100} strokeDasharray="100"
        style={reducedMotion || paused ? { strokeDashoffset: 0 } : { animation: `presenter-ring ${seconds}s linear forwards` }}
      />
    </svg>
    <span className="hidden sm:inline">{label}</span>
  </span>
);
