/**
 * Insights board layout model: pure logic (no React, no network).
 *
 * The persisted shape is `{ version: 1, widgets: InsightWidget[] }` on a 12-column grid.
 * Everything here is deterministic so it can be unit tested: default layout, merge with the
 * form's current fields, size classes, validation/sanitising and keyboard nudging.
 */

export const GRID_COLS = 12;
export const LAYOUT_VERSION = 1;
export const MAX_TITLE_LENGTH = 80;
export const MAX_HEIGHT = 24;
export const MAX_WIDGETS = 200;

export type WidgetKind = 'field' | 'stat' | 'viewsOverTime' | 'completionRate';
export type ChartType = 'bar' | 'donut' | 'table';
export type SizeClass = 'S' | 'M' | 'L' | 'full';

export interface InsightWidget {
  id: string;
  kind: WidgetKind;
  fieldId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
  title?: string;
  chartType?: ChartType;
}

export interface InsightsLayout {
  version: 1;
  widgets: InsightWidget[];
}

/** Minimal slice of a field the layout needs (FieldAnalyticsData satisfies it). */
export interface LayoutField {
  fieldId: string;
  fieldType: string;
}

const KINDS: WidgetKind[] = ['field', 'stat', 'viewsOverTime', 'completionRate'];
const CHART_TYPES: ChartType[] = ['bar', 'donut', 'table'];

/** Snap sizes: width in columns and the default/minimum height in rows. */
export const SIZE_PRESETS: Record<SizeClass, { w: number; h: number; minH: number }> = {
  S: { w: 3, h: 3, minH: 2 },
  M: { w: 6, h: 4, minH: 3 },
  L: { w: 9, h: 5, minH: 4 },
  full: { w: 12, h: 6, minH: 4 },
};
export const SIZE_CLASSES: SizeClass[] = ['S', 'M', 'L', 'full'];

export const fieldWidgetId = (fieldId: string) => `field:${fieldId}`;

/** Size class from grid width/height; a very short widget is always S (no room for a chart). */
export const sizeClassFor = (w: number, h: number): SizeClass => {
  if (h < 3) return 'S';
  if (w >= GRID_COLS) return 'full';
  if (w >= 7) return 'L';
  if (w >= 5) return 'M';
  return 'S';
};

/** Snap a free-form width/height to the nearest size preset (by width), keeping a taller height if the user chose it. */
export const snapSize = (w: number, h: number): { w: number; h: number } => {
  let best: SizeClass = 'S';
  let bestDist = Infinity;
  for (const c of SIZE_CLASSES) {
    const d = Math.abs(SIZE_PRESETS[c].w - w);
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  const p = SIZE_PRESETS[best];
  return { w: p.w, h: Math.min(MAX_HEIGHT, Math.max(p.minH, Math.round(h))) };
};

/** Chart types a question supports as an override of its default preview. */
export const chartTypesFor = (fieldType: string): ChartType[] => {
  switch (fieldType) {
    case 'select_field':
    case 'radio_field':
    case 'yes_no_field':
    case 'checkbox_field':
    case 'image_choice_field':
    case 'time_field':
    case 'address_field':
      return ['bar', 'donut', 'table'];
    case 'number_field':
    case 'slider_field':
    case 'rating_field':
    case 'date_field':
    case 'email_field':
    case 'ranking_field':
    case 'file_upload_field':
      return ['bar', 'table'];
    default:
      return [];
  }
};

const nextBottom = (widgets: InsightWidget[]) => widgets.reduce((m, w) => Math.max(m, w.y + w.h), 0);

/** Place a widget of a given size at the end of the board (two medium widgets per row). */
const appendPosition = (widgets: InsightWidget[], w: number): { x: number; y: number } => {
  const bottom = nextBottom(widgets);
  // Fill the right half of the last row when the last widget is a half-width one on the left
  const last = [...widgets].sort((a, b) => b.y - a.y || b.x - a.x)[0];
  if (last && last.y + last.h === bottom && last.x + last.w + w <= GRID_COLS) {
    return { x: last.x + last.w, y: last.y };
  }
  return { x: 0, y: bottom };
};

const builtIns = (): InsightWidget[] => [
  { id: 'stat', kind: 'stat', x: 0, y: 0, w: 3, h: 3 },
  { id: 'completionRate', kind: 'completionRate', x: 0, y: 3, w: 3, h: 3 },
  { id: 'viewsOverTime', kind: 'viewsOverTime', x: 3, y: 0, w: 9, h: 6 },
];

/** Default board: two short summary widgets stacked beside Views over time in the first block, then one medium widget per question, two per row. */
export const buildDefaultLayout = (fields: LayoutField[]): InsightsLayout => {
  const widgets: InsightWidget[] = builtIns();
  const top = 6;
  fields.forEach((f, i) => {
    widgets.push({
      id: fieldWidgetId(f.fieldId),
      kind: 'field',
      fieldId: f.fieldId,
      x: (i % 2) * 6,
      y: top + Math.floor(i / 2) * SIZE_PRESETS.M.h,
      w: SIZE_PRESETS.M.w,
      h: SIZE_PRESETS.M.h,
    });
  });
  return { version: LAYOUT_VERSION, widgets };
};

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Validate and sanitise untrusted JSON. Returns null when it is not a usable v1 layout. */
export const validateLayout = (raw: unknown): InsightsLayout | null => {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { version?: unknown; widgets?: unknown };
  if (obj.version !== LAYOUT_VERSION || !Array.isArray(obj.widgets)) return null;

  const seen = new Set<string>();
  const widgets: InsightWidget[] = [];
  for (const item of obj.widgets.slice(0, MAX_WIDGETS)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    if (!KINDS.includes(r.kind as WidgetKind)) continue;
    const kind = r.kind as WidgetKind;
    if (kind === 'field' && (typeof r.fieldId !== 'string' || !r.fieldId)) continue;

    const w = clampInt(r.w, 1, GRID_COLS, SIZE_PRESETS.M.w);
    const widget: InsightWidget = {
      id: r.id,
      kind,
      x: clampInt(r.x, 0, GRID_COLS - w, 0),
      y: clampInt(r.y, 0, 10_000, 0),
      w,
      h: clampInt(r.h, 1, MAX_HEIGHT, SIZE_PRESETS.M.h),
    };
    if (kind === 'field') widget.fieldId = r.fieldId as string;
    if (r.hidden === true) widget.hidden = true;
    if (typeof r.title === 'string' && r.title.trim()) widget.title = r.title.trim().slice(0, MAX_TITLE_LENGTH);
    if (CHART_TYPES.includes(r.chartType as ChartType)) widget.chartType = r.chartType as ChartType;
    seen.add(widget.id);
    widgets.push(widget);
  }
  return { version: LAYOUT_VERSION, widgets };
};

/**
 * Reconcile a saved layout with the form's current questions: widgets of deleted questions are dropped
 * and new questions are appended at the end. A missing/invalid layout yields the default layout.
 */
export const mergeLayoutWithFields = (saved: unknown, fields: LayoutField[]): InsightsLayout => {
  const valid = validateLayout(saved);
  if (!valid) return buildDefaultLayout(fields);

  const known = new Set(fields.map((f) => f.fieldId));
  const widgets = valid.widgets.filter((w) => w.kind !== 'field' || (w.fieldId && known.has(w.fieldId)));

  // One widget per question: drop duplicates for the same field
  const placed = new Set<string>();
  const deduped = widgets.filter((w) => {
    if (w.kind !== 'field' || !w.fieldId) return true;
    if (placed.has(w.fieldId)) return false;
    placed.add(w.fieldId);
    return true;
  });

  const added: InsightWidget[] = [];
  for (const f of fields) {
    if (placed.has(f.fieldId)) continue;
    const { w, h } = SIZE_PRESETS.M;
    const pos = appendPosition([...deduped, ...added], w);
    added.push({ id: fieldWidgetId(f.fieldId), kind: 'field', fieldId: f.fieldId, ...pos, w, h });
  }
  return { version: LAYOUT_VERSION, widgets: [...deduped, ...added] };
};

/** Reading order (top-to-bottom, left-to-right): used for the stacked mobile layout. */
export const sortReadingOrder = (widgets: InsightWidget[]): InsightWidget[] =>
  [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);

export interface GridItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Copy positions/sizes from the grid library's layout onto widgets (metadata is untouched). */
export const applyGridPositions = (widgets: InsightWidget[], grid: ReadonlyArray<GridItem>): InsightWidget[] => {
  const byId = new Map(grid.map((g) => [g.i, g]));
  return widgets.map((w) => {
    const g = byId.get(w.id);
    return g ? { ...w, x: g.x, y: g.y, w: g.w, h: g.h } : w;
  });
};

export const positionsEqual = (a: InsightWidget[], b: InsightWidget[]): boolean =>
  a.length === b.length &&
  a.every((w) => {
    const o = b.find((x) => x.id === w.id);
    return !!o && o.x === w.x && o.y === w.y && o.w === w.w && o.h === w.h;
  });

export const layoutsEqual = (a: InsightsLayout, b: InsightsLayout): boolean => JSON.stringify(a) === JSON.stringify(b);

export type Direction = 'left' | 'right' | 'up' | 'down';

/** One keyboard step: move by a cell, or resize (width snaps through presets, height by a row). */
export const nudgeWidget = (widgets: InsightWidget[], id: string, dir: Direction, mode: 'move' | 'resize'): InsightWidget[] =>
  widgets.map((w) => {
    if (w.id !== id) return w;
    if (mode === 'move') {
      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      return { ...w, x: Math.min(GRID_COLS - w.w, Math.max(0, w.x + dx)), y: Math.max(0, w.y + dy) };
    }
    if (dir === 'up' || dir === 'down') {
      const min = SIZE_PRESETS[sizeClassFor(w.w, Math.max(w.h, 3))].minH;
      return { ...w, h: Math.min(MAX_HEIGHT, Math.max(min, w.h + (dir === 'down' ? 1 : -1))) };
    }
    const widths = SIZE_CLASSES.map((c) => SIZE_PRESETS[c].w);
    const nw =
      dir === 'right'
        ? (widths.find((p) => p > w.w) ?? w.w)
        : ([...widths].reverse().find((p) => p < w.w) ?? w.w);
    return { ...w, w: nw, x: Math.min(w.x, GRID_COLS - nw) };
  });

export const setWidgetSize = (widgets: InsightWidget[], id: string, size: SizeClass): InsightWidget[] =>
  widgets.map((w) => {
    if (w.id !== id) return w;
    const p = SIZE_PRESETS[size];
    return { ...w, w: p.w, h: p.h, x: Math.min(w.x, GRID_COLS - p.w) };
  });

export const updateWidget = (widgets: InsightWidget[], id: string, patch: Partial<InsightWidget>): InsightWidget[] =>
  widgets.map((w) => (w.id === id ? { ...w, ...patch } : w));


/**
 * Pull widgets up so there are no vertical gaps. The grid library does not move `static` items (everything is
 * static outside edit mode), so a filtered or hidden-widget view would keep the saved y and leave holes.
 * Pure: returns new objects with only `y` changed; relative order is by (y, x).
 */
export const compactWidgetsVertically = <T extends { id: string; x: number; y: number; w: number; h: number }>(widgets: T[]): T[] => {
  const placed: T[] = [];
  const ordered = [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);
  const out = new Map<string, T>();
  for (const w of ordered) {
    let y = 0;
    for (const p of placed) {
      const overlapsX = w.x < p.x + p.w && p.x < w.x + w.w;
      if (overlapsX) y = Math.max(y, p.y + p.h);
    }
    const next = { ...w, y: Math.min(y, w.y) };
    placed.push(next);
    out.set(w.id, next);
  }
  return widgets.map((w) => out.get(w.id) as T);
};
