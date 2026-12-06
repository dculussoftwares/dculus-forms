/**
 * The board: a 12-column react-grid-layout on wide screens, a plain stacked list on narrow ones
 * (no drag/resize there). Pure presentation: the draft layout lives in InsightsDashboard.
 */
import React, { useMemo } from 'react';
import { cn } from '@dculus/utils';
import ReactGridLayout, { useContainerWidth, verticalCompactor } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import {
  GRID_COLS,
  SIZE_PRESETS,
  applyGridPositions,
  compactWidgetsVertically,
  positionsEqual,
  sizeClassFor,
  snapSize,
  sortReadingOrder,
  type InsightWidget,
  type SizeClass,
} from './layoutModel';

/** Below this container width the board stacks into one column and drag/resize is off. */
export const STACK_BREAKPOINT = 640;
export const ROW_HEIGHT = 72;
const MARGIN = 16;
/** Edit mode: make the resize grip obvious (larger, 60% opacity, primary colour). */
const RESIZE_HANDLE_CLASSES =
  '[&_.react-resizable-handle]:!h-6 [&_.react-resizable-handle]:!w-6 [&_.react-resizable-handle]:!opacity-60 hover:[&_.react-resizable-handle]:!opacity-100 [&_.react-resizable-handle::after]:!h-3 [&_.react-resizable-handle::after]:!w-3 [&_.react-resizable-handle::after]:!border-primary [&_.react-resizable-handle::after]:!border-r-2 [&_.react-resizable-handle::after]:!border-b-2 [&_.react-resizable-handle]:!right-1 [&_.react-resizable-handle]:!bottom-1';

/**
 * Stacked (mobile) heights: stat widgets size to their content, charts get a fixed height (a chart
 * with `height: 100%` inside an auto-height parent collapses to 0, which left Views over time empty).
 */
export const stackedHeightClass = (w: InsightWidget): string => {
  if (w.kind === 'stat' || w.kind === 'completionRate') return '';
  if (w.kind === 'viewsOverTime') return 'h-56';
  return sizeClassFor(w.w, w.h) === 'S' ? '' : 'h-72';
};

/** Body size class used in the stacked layout: summary widgets use the compact S body, everything else a chart. */
export const stackedSizeClass = (w: InsightWidget): SizeClass => {
  if (w.kind === 'stat' || w.kind === 'completionRate') return 'S';
  if (w.kind === 'viewsOverTime') return 'M';
  return sizeClassFor(w.w, w.h) === 'S' ? 'S' : 'M';
};

interface Props {
  widgets: InsightWidget[];
  editing: boolean;
  label: string;
  onWidgetsChange: (widgets: InsightWidget[]) => void;
  /** Renders one widget; `stacked` is true in the single-column layout. */
  renderWidget: (widget: InsightWidget, ctx: { stacked: boolean }) => React.ReactNode;
}

export const InsightsGrid: React.FC<Props> = ({ widgets, editing, label, onWidgetsChange, renderWidget }) => {
  const { width, containerRef, mounted } = useContainerWidth();
  const stacked = mounted && width > 0 && width < STACK_BREAKPOINT;

  const gridLayout = useMemo(
    () =>
      (editing ? widgets : compactWidgetsVertically(widgets)).map((w) => ({
        i: w.id, x: w.x, y: w.y, w: w.w, h: w.h,
        minW: SIZE_PRESETS.S.w, minH: SIZE_PRESETS.S.minH, static: !editing,
      })),
    [widgets, editing]
  );

  const accept = (next: InsightWidget[]) => {
    if (!positionsEqual(next, widgets)) onWidgetsChange(next);
  };

  return (
    <div ref={containerRef as React.RefObject<HTMLDivElement>} role="list" aria-label={label} className={cn('[&_.react-grid-placeholder]:!bg-primary/15 [&_.react-grid-placeholder]:rounded-xl', editing && RESIZE_HANDLE_CLASSES)}>
      {!mounted ? null : stacked ? (
        <div className="flex flex-col gap-4">
          {sortReadingOrder(widgets).map((w) => (
            <div key={w.id} role="listitem" className={stackedHeightClass(w)}>
              {renderWidget(w, { stacked: true })}
            </div>
          ))}
        </div>
      ) : (
        <ReactGridLayout
          width={width}
          layout={gridLayout}
          gridConfig={{ cols: GRID_COLS, rowHeight: ROW_HEIGHT, margin: [MARGIN, MARGIN], containerPadding: [0, 0] }}
          dragConfig={{ enabled: editing, handle: '.insight-drag-handle' }}
          resizeConfig={{ enabled: editing }}
          compactor={verticalCompactor}
          onLayoutChange={(layout) => {
            // The library also reports its own mount-time compaction; only edits count
            if (editing) accept(applyGridPositions(widgets, layout));
          }}
          onResizeStop={(layout, _old, item) => {
            const next = applyGridPositions(widgets, layout);
            if (!item) return accept(next);
            const snapped = snapSize(item.w, item.h);
            accept(next.map((w) => (w.id === item.i ? { ...w, ...snapped, x: Math.min(w.x, GRID_COLS - snapped.w) } : w)));
          }}
        >
          {widgets.map((w) => (
            <div key={w.id} role="listitem">{renderWidget(w, { stacked: false })}</div>
          ))}
        </ReactGridLayout>
      )}
    </div>
  );
};
