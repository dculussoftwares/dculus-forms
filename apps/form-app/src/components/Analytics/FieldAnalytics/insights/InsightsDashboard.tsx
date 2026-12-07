/**
 * Live-customisable Insights dashboard: toolbar (edit / save / cancel / reset), draft state,
 * announcements, and widget rendering. Data comes in through `data` (see useInsightsData) and the
 * persisted layout through useInsightsLayout, so those are the only seams follow-ups need to touch.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Gauge, LineChart, Pencil, Presentation, RefreshCw, RotateCcw, Save, Search, X } from 'lucide-react';
import { Button, Input, Switch, toastError, toastSuccess } from '@dculus/ui';
import { cn, getFieldTypeDisplayName } from '@dculus/utils';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useInsightsLayout } from '../../../../hooks/useInsightsLayout';
import { getFieldTheme } from '../shared';
import { EmptyState } from '../shared';
import { getAnalyticsIcon } from '../registry';
import { TimeRangeSelector } from '../../TimeRangeSelector';
import type { TimeRange, TimeRangePreset } from '../../../../hooks/useFormAnalytics';
import { ActiveFilterChips } from './ActiveFilterChips';
import { getFilterableRows } from './fieldChartRows';
import { InsightsGrid, stackedSizeClass } from './InsightsGrid';
import { DismissibleHint } from './DismissibleHint';
import { EDIT_HINT_KEY, FILTER_HINT_KEY, useDismissedHint } from './useDismissedHint';
import { UpdatedAgo } from './UpdatedAgo';
import { LivePill } from './LivePill';
import { PresenterMode } from './PresenterMode';
import { PresenterSetupDialog } from './PresenterSetupDialog';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';
import { InsightWidgetFrame, type WidgetActions } from './InsightWidget';
import { CompletionWidgetBody, FieldWidgetBody, StatWidgetBody, ViewsWidgetBody } from './WidgetBodies';
import {
  buildDefaultLayout,
  chartTypesFor,
  layoutsEqual,
  mergeLayoutWithFields,
  nudgeWidget,
  setWidgetSize,
  sizeClassFor,
  updateWidget,
  type ChartType,
  type Direction,
  type InsightsLayout,
  type InsightWidget,
  type SizeClass,
} from './layoutModel';
import type { InsightsData } from './useInsightsData';

interface Props {
  formId: string;
  data: InsightsData;
  canEdit: boolean;
  /** Extra toolbar actions (e.g. the public-link share button), shown next to Present. */
  toolbarExtra?: React.ReactNode;
  onOpenField: (fieldId: string) => void;
}

export const InsightsDashboard: React.FC<Props> = ({ formId, data, canEdit, toolbarExtra, onOpenField }) => {
  const { t } = useTranslation('insights');
  const { t: tv } = useTranslation('fieldAnalyticsViewer');
  const { savedLayout, initialLoading, error: layoutError, saveLayout, saving } = useInsightsLayout(formId);

  const fields = data.allFields;
  const baseline = useMemo(() => mergeLayoutWithFields(savedLayout, fields), [savedLayout, fields]);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<InsightsLayout | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [presentSetup, setPresentSetup] = useState(false);
  const [presenting, setPresenting] = useState<string[] | null>(null);
  const [editHintDismissed, dismissEditHint] = useDismissedHint(EDIT_HINT_KEY);
  const [filterHintDismissed, dismissFilterHint] = useDismissedHint(FILTER_HINT_KEY);

  // "Updated Ns ago": stamped on mount and whenever a refresh finishes
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  useEffect(() => {
    if (!data.updating) setUpdatedAt(Date.now());
  }, [data.updating, data.totalResponses, data.overallResponses]);

  // Live updates are held back while editing the layout or when the board top is scrolled out of view,
  // so the page never shifts under the user; a "+N new responses" chip applies them on demand.
  const topRef = useRef<HTMLDivElement>(null);
  const [scrolledAway, setScrolledAway] = useState(false);
  useEffect(() => {
    const el = topRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setScrolledAway(!entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [initialLoading]);
  const { setHold } = data.live;
  useEffect(() => {
    setHold(editing || scrolledAway);
  }, [editing, scrolledAway, setHold]);

  // Say so when the last filter goes away (the chips bar, which announces counts, disappears with it)
  const filterCount = data.scope.filters.length;
  const previousFilterCount = useRef(filterCount);
  const rangeKey = `${data.scope.range.preset}|${data.scope.range.from ?? ''}|${data.scope.range.to ?? ''}`;
  const previousRangeKey = useRef(rangeKey);
  const rangeLabel = t(`range.labels.${data.scope.range.preset}`);
  // t is not referentially stable, so the effect is keyed on the values that actually changed
  const announceRef = useRef({ cleared: t('filters.cleared'), range: rangeLabel });
  announceRef.current = { cleared: t('filters.cleared'), range: rangeLabel };
  useEffect(() => {
    if (previousFilterCount.current > 0 && filterCount === 0) setAnnouncement(announceRef.current.cleared);
    previousFilterCount.current = filterCount;
  }, [filterCount]);
  useEffect(() => {
    if (previousRangeKey.current === rangeKey) return;
    previousRangeKey.current = rangeKey;
    setAnnouncement(t('range.announce', { values: { range: announceRef.current.range } }));
  }, [rangeKey]);
  const hasFilterableField = fields.some((f) => !!getFilterableRows(f));

  const current = editing && draft ? draft : baseline;
  const dirty = editing && draft ? !layoutsEqual(draft, baseline) : false;
  const fieldById = useMemo(() => new Map(fields.map((f) => [f.fieldId, f])), [fields]);

  const titleOf = useCallback(
    (w: InsightWidget): string => {
      if (w.title) return w.title;
      if (w.kind === 'field') {
        const f = w.fieldId ? fieldById.get(w.fieldId) : undefined;
        return f?.fieldLabel || t('widgets.fieldFallback', { values: { id: w.fieldId ?? '' } });
      }
      return t(`widgets.${w.kind}`);
    },
    [fieldById, t]
  );

  const mutate = (fn: (widgets: InsightWidget[]) => InsightWidget[]) =>
    setDraft((d) => (d ? { ...d, widgets: fn(d.widgets) } : d));
  const find = (id: string) => draft?.widgets.find((w) => w.id === id);

  const actions: WidgetActions = {
    onRename: (id, title) => {
      mutate((ws) => updateWidget(ws, id, { title: title || undefined }));
      const w = find(id);
      if (w) setAnnouncement(t('announce.renamed', { values: { title: title || titleOf({ ...w, title: undefined }) } }));
    },
    onToggleHidden: (id) => {
      const w = find(id);
      if (!w) return;
      mutate((ws) => updateWidget(ws, id, { hidden: w.hidden ? undefined : true }));
      setAnnouncement(t(w.hidden ? 'announce.shown' : 'announce.hidden', { values: { title: titleOf(w) } }));
    },
    onSize: (id, size: SizeClass) => {
      const w = find(id);
      // Announce the dimensions the size preset actually produces
      const next = w ? setWidgetSize(draft!.widgets, id, size).find((x) => x.id === id) : undefined;
      mutate((ws) => setWidgetSize(ws, id, size));
      if (w && next) {
        setAnnouncement(t('announce.resized', { values: { title: titleOf(w), w: next.w, h: next.h, size: t(`menu.sizes.${size}`) } }));
      }
    },
    onChartType: (id, chartType: ChartType | undefined) => mutate((ws) => updateWidget(ws, id, { chartType })),
    onNudge: (id, dir: Direction, mode) => {
      const w = find(id);
      if (!w) return;
      const next = nudgeWidget(draft!.widgets, id, dir, mode).find((x) => x.id === id)!;
      mutate((ws) => nudgeWidget(ws, id, dir, mode));
      setAnnouncement(
        mode === 'move'
          ? t('announce.moved', { values: { title: titleOf(w), col: next.x + 1, row: next.y + 1 } })
          : t('announce.resized', { values: { title: titleOf(w), w: next.w, h: next.h, size: t(`menu.sizes.${sizeClassFor(next.w, next.h)}`) } })
      );
    },
  };

  // Editing before the questions are known would save a layout without the widgets of questions that
  // merely have not loaded (mergeLayoutWithFields drops widgets for unknown fields), overwriting the saved one.
  const editReady = !(data as { allFieldsLoading?: boolean }).allFieldsLoading && fields.length > 0;

  const startEditing = () => {
    if (!editReady) return;
    setDraft(baseline);
    setEditing(true);
    setAnnouncement(t('announce.editOn'));
  };
  const stopEditing = () => {
    setEditing(false);
    setDraft(null);
    setAnnouncement(t('announce.editOff'));
  };
  const reset = () => {
    setDraft(buildDefaultLayout(fields));
    setAnnouncement(t('announce.reset'));
  };
  const save = async () => {
    if (!draft) return;
    try {
      await saveLayout(draft);
      toastSuccess(t('save.successTitle'), t('save.successDescription'));
      setEditing(false);
      setDraft(null);
      setAnnouncement(t('announce.saved'));
    } catch {
      // The draft is kept so nothing is lost; no success is ever shown for a failed save
      toastError(t('save.errorTitle'), t('save.errorDescription'));
    }
  };

  // Search + type chips only narrow what is shown; they never touch the saved layout
  const typeChips = useMemo(() => {
    const counts = new Map<string, number>();
    fields.forEach((f) => counts.set(f.fieldType, (counts.get(f.fieldType) ?? 0) + 1));
    return Array.from(counts.entries()).map(([type, count]) => ({ type, count, label: getFieldTypeDisplayName(type, (key: string) => tv(key)) }));
  }, [fields, tv]);
  const filtering = !editing && (query.trim() !== '' || typeFilter !== null);
  const visible = current.widgets.filter((w) => {
    if (!editing && w.hidden) return false;
    if (!filtering) return true;
    if (w.kind !== 'field') return false;
    const f = w.fieldId ? fieldById.get(w.fieldId) : undefined;
    if (!f) return false;
    if (typeFilter && f.fieldType !== typeFilter) return false;
    const q = query.trim().toLowerCase();
    return !q || `${titleOf(w)} ${f.fieldLabel ?? ''}`.toLowerCase().includes(q);
  });
  const clearFilters = () => {
    setQuery('');
    setTypeFilter(null);
  };
  const presentable = fields.map((f) => ({ fieldId: f.fieldId, label: f.fieldLabel || f.fieldId }));

  const renderWidget = (w: InsightWidget, { stacked }: { stacked: boolean }) => {
    const size = stacked ? stackedSizeClass(w) : sizeClassFor(w.w, w.h);
    const title = titleOf(w);
    const field = w.kind === 'field' && w.fieldId ? fieldById.get(w.fieldId) : undefined;
    let icon: React.ReactNode;
    let body: React.ReactNode;
    switch (w.kind) {
      case 'field': {
        if (!field) return null;
        const Icon = getAnalyticsIcon(field.fieldType as never);
        const theme = getFieldTheme(field.fieldType);
        icon = <span className="inline-flex items-center justify-center rounded-md p-1" style={{ backgroundColor: theme.bg, color: theme.color }}><Icon className="h-3.5 w-3.5" /></span>;
        body = <FieldWidgetBody field={field} size={size} chartType={w.chartType} totalResponses={data.totalResponses} scope={editing ? undefined : data.scope} />;
        break;
      }
      case 'stat':
        icon = <Eye className="h-4 w-4 text-muted-foreground" />;
        body = <StatWidgetBody data={data} size={size} />;
        break;
      case 'completionRate':
        icon = <Gauge className="h-4 w-4 text-muted-foreground" />;
        body = <CompletionWidgetBody data={data} size={size} />;
        break;
      case 'viewsOverTime':
        icon = <LineChart className="h-4 w-4 text-muted-foreground" />;
        body = <ViewsWidgetBody data={data} size={size} />;
        break;
    }
    return (
      <InsightWidgetFrame
        widget={w}
        title={title}
        icon={icon}
        sizeClass={size}
        editing={editing}
        draggable={!stacked}
        chartTypes={field ? chartTypesFor(field.fieldType) : []}
        actions={actions}
        onOpen={field ? () => onOpenField(field.fieldId) : undefined}
        onPresent={field ? () => setPresenting([field.fieldId]) : undefined}
        openLabel={field ? tv('list.openQuestion', { values: { label: title } }) : undefined}
        testId={field ? 'field-analytics-card' : 'insight-widget'}
        dataLabel={field ? title : undefined}
      >
        {body}
      </InsightWidgetFrame>
    );
  };

  if (initialLoading) {
    return <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07]" role="status" aria-label={tv('header.loading')}><div className="h-full w-2/5 rounded-full bg-primary animate-indeterminate" /></div>;
  }

  return (
    <div className="space-y-4">
      {layoutError && !savedLayout ? <p role="status" className="text-xs text-muted-foreground">{t('toolbar.layoutLoadError')}</p> : null}

      <div ref={topRef} aria-hidden="true" className="h-px -mb-4" />
      <UnsavedChangesGuard when={dirty} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="insights-toolbar">
        {editing ? (
          <div role="group" aria-label={t('toolbar.groupLabel')} className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={save} disabled={!dirty || saving}>
              <Save className="h-4 w-4 mr-2" aria-hidden="true" />
              {saving ? t('toolbar.saving') : t('toolbar.save')}
            </Button>
            <Button size="sm" variant="outline" onClick={stopEditing} disabled={saving}>
              <X className="h-4 w-4 mr-2" aria-hidden="true" />
              {t('toolbar.cancel')}
            </Button>
            <Button size="sm" variant="ghost" onClick={reset} disabled={saving}>
              <RotateCcw className="h-4 w-4 mr-2" aria-hidden="true" />
              {t('toolbar.reset')}
            </Button>
            {dirty ? <span className="text-xs text-muted-foreground">{t('toolbar.unsaved')}</span> : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2" role="group" aria-label={t('range.groupLabel')} data-testid="insights-range-bar">
            <TimeRangeSelector
              value={(data.scope.range.preset === 'all' ? '30d' : data.scope.range.preset) as TimeRangePreset}
              isAllTime={data.scope.range.preset === 'all'}
              customRange={
                data.scope.range.preset === 'custom' && data.scope.range.from && data.scope.range.to
                  ? ({
                      start: new Date(`${data.scope.range.from}T00:00:00`).toISOString(),
                      end: new Date(`${data.scope.range.to}T23:59:59.999`).toISOString(),
                    } as TimeRange)
                  : null
              }
              onChange={(preset, custom) =>
                data.scope.setRange(preset, custom ? { from: new Date(custom.start), to: new Date(custom.end) } : undefined)
              }
              onAllTime={() => data.scope.setRange('all')}
            />
            <label className={cn('flex items-center gap-2 text-sm', data.scope.canCompare ? 'text-foreground' : 'text-muted-foreground')} title={data.scope.canCompare ? undefined : t('range.compareNeedsRange')}>
              <Switch
                checked={data.scope.compare}
                disabled={!data.scope.canCompare}
                onCheckedChange={(on: boolean) => data.scope.setCompare(on)}
                aria-label={t('range.compareLabel')}
                data-testid="insights-compare-toggle"
              />
              {t('range.compareLabel')}
            </label>
            {fields.length > 0 ? (
              <div className="relative w-56" data-testid="insights-filters">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tv('list.searchPlaceholder')}
                  aria-label={tv('list.searchLabel')}
                  className="h-9 pl-9"
                />
              </div>
            ) : null}
            {data.updating ? <span className="text-xs text-muted-foreground" role="status">{t('filters.updating')}</span> : null}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {data.live.pendingNew > 0 ? (
            <Button size="sm" variant="outline" data-testid="live-new-chip" onClick={data.live.flush} aria-label={t('live.newResponsesLabel', { values: { count: data.live.pendingNew } })}>
              {t('live.newResponses', { values: { count: data.live.pendingNew } })}
            </Button>
          ) : null}
          {!editing ? (
            <>
              <LivePill status={data.live.status} enabled={data.live.enabled} stale={data.live.stale} lastUpdatedAt={data.live.lastUpdatedAt} onToggle={() => data.live.setEnabled(!data.live.enabled)} />
              <UpdatedAgo stamp={updatedAt} />
              {!data.live.enabled ? (
                <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => data.refresh()} aria-label={t('live.refresh')} title={t('live.refresh')}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => setPresentSetup(true)} disabled={fields.length === 0}>
                <Presentation className="h-4 w-4 mr-2" aria-hidden="true" />
                {t('present.button')}
              </Button>
              {toolbarExtra}
              {canEdit ? (
                <Button size="sm" variant="outline" onClick={startEditing} disabled={!editReady}>
                  <Pencil className="h-4 w-4 mr-2" aria-hidden="true" />
                  {t('toolbar.editLayout')}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {editing && !editHintDismissed ? (
        <DismissibleHint onDismiss={dismissEditHint} testId="insights-edit-hint">{t('toolbar.editingHint')}</DismissibleHint>
      ) : null}

      {!editing ? (
        <ActiveFilterChips scope={data.scope} fields={fields} matching={data.totalResponses} total={data.overallResponses} updating={data.updating} />
      ) : null}
      {!editing && data.scope.filters.length === 0 && hasFilterableField && !filterHintDismissed && data.overallResponses > 0 ? (
        <DismissibleHint onDismiss={dismissFilterHint} testId="insights-filter-hint">{t('filters.hint')}</DismissibleHint>
      ) : null}
      {!editing && data.scope.filters.length > 0 ? (
        <p className="text-xs text-muted-foreground">{t('filters.trafficNote')}</p>
      ) : null}

      {!editing && typeChips.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={tv('list.filterLabel')} data-testid="insights-type-chips">
          <FilterChip active={typeFilter === null} onClick={() => setTypeFilter(null)}>
            {tv('list.allTypes')} <span className="opacity-70">{fields.length}</span>
          </FilterChip>
          {typeChips.map((chip) => (
            <FilterChip key={chip.type} active={typeFilter === chip.type} onClick={() => setTypeFilter(typeFilter === chip.type ? null : chip.type)}>
              {chip.label} <span className="opacity-70">{chip.count}</span>
            </FilterChip>
          ))}
        </div>
      ) : null}

      <div className="sr-only" role="status" aria-live="polite" data-testid="insights-announcer">{announcement}</div>
      <div className="sr-only" role="status" aria-live="polite">
        {data.live.pendingNew > 0 ? t('live.announceNew', { values: { count: data.live.pendingNew } }) : ''}
      </div>

      {!editing && data.overallResponses === 0 && !data.updating ? (
        <div className="rounded-xl border border-[var(--tf-border-medium)] bg-card" data-testid="insights-no-responses">
          <EmptyState title={t('empty.noResponsesTitle')} description={t('empty.noResponsesDescription')} />
        </div>
      ) : visible.length === 0 && filtering ? (
        <div className="rounded-xl border border-[var(--tf-border-medium)] bg-card">
          <EmptyState title={tv('list.noMatchesTitle')} description={tv('list.noMatchesDescription')} />
          <div className="pb-6 text-center">
            <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {tv('list.clearFilters')}
            </button>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-[var(--tf-border-medium)] bg-card">
          <EmptyState title={t('empty.allHiddenTitle')} description={t('empty.allHiddenDescription')} />
        </div>
      ) : (
        <InsightsGrid
          widgets={visible}
          editing={editing}
          label={t('widgets.board')}
          onWidgetsChange={(next) =>
            // `visible` may omit hidden widgets (view mode never edits); merge positions back
            mutate((all) => all.map((w) => next.find((n) => n.id === w.id) ?? w))
          }
          renderWidget={renderWidget}
        />
      )}

      <PresenterSetupDialog
        open={presentSetup}
        questions={presentable}
        onClose={() => setPresentSetup(false)}
        onStart={(ids) => {
          setPresentSetup(false);
          setPresenting(ids);
        }}
      />
      {presenting ? <PresenterMode data={data} fieldIds={presenting} onExit={() => setPresenting(null)} /> : null}
    </div>
  );
};

const FilterChip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={cn(
      'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
      active ? 'border-primary bg-primary text-primary-foreground' : 'border-[var(--tf-border-medium)] bg-card text-foreground hover:bg-[var(--tf-faint)]'
    )}
  >
    {children}
  </button>
);
