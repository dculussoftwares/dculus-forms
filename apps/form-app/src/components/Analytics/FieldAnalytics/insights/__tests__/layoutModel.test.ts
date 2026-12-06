import {
  compactWidgetsVertically,
  buildDefaultLayout,
  mergeLayoutWithFields,
  validateLayout,
  sizeClassFor,
  snapSize,
  nudgeWidget,
  setWidgetSize,
  chartTypesFor,
  sortReadingOrder,
  applyGridPositions,
  GRID_COLS,
  InsightWidget,
} from '../layoutModel';

const fields = [
  { fieldId: 'a', fieldType: 'select_field' },
  { fieldId: 'b', fieldType: 'text_input_field' },
  { fieldId: 'c', fieldType: 'number_field' },
];

describe('sizeClassFor', () => {
  it.each([
    [3, 3, 'S'],
    [6, 4, 'M'],
    [9, 5, 'L'],
    [12, 6, 'full'],
    [12, 2, 'S'],
    [4, 4, 'S'],
    [5, 4, 'M'],
    [7, 4, 'L'],
  ])('w=%i h=%i -> %s', (w, h, expected) => {
    expect(sizeClassFor(w, h)).toBe(expected);
  });
});

describe('snapSize', () => {
  it('snaps width to the nearest preset and enforces min height', () => {
    expect(snapSize(5, 1)).toEqual({ w: 6, h: 3 });
    expect(snapSize(11, 8)).toEqual({ w: 12, h: 8 });
    expect(snapSize(1, 1)).toEqual({ w: 3, h: 2 });
  });
});

describe('buildDefaultLayout', () => {
  it('has the summary widgets then one field widget per question, in bounds and without overlap', () => {
    const l = buildDefaultLayout(fields);
    expect(l.version).toBe(1);
    expect(l.widgets.map((w) => w.id)).toEqual(['stat', 'completionRate', 'viewsOverTime', 'field:a', 'field:b', 'field:c']);
    l.widgets.forEach((w) => expect(w.x + w.w).toBeLessThanOrEqual(GRID_COLS));
    for (const a of l.widgets) {
      for (const b of l.widgets) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
    }
  });
  it('works with no fields', () => {
    expect(buildDefaultLayout([]).widgets).toHaveLength(3);
  });
});

describe('validateLayout', () => {
  it('rejects non-layouts and wrong versions', () => {
    expect(validateLayout(null)).toBeNull();
    expect(validateLayout('x')).toBeNull();
    expect(validateLayout({ version: 2, widgets: [] })).toBeNull();
    expect(validateLayout({ version: 1 })).toBeNull();
  });
  it('drops bad widgets, clamps numbers and trims fields', () => {
    const l = validateLayout({
      version: 1,
      widgets: [
        { id: 'ok', kind: 'stat', x: 11, y: -4, w: 99, h: 0, title: '  Hi  ', chartType: 'pie', hidden: true },
        { id: 'ok', kind: 'stat', x: 0, y: 0, w: 3, h: 3 },
        { id: 'nofield', kind: 'field', x: 0, y: 0, w: 3, h: 3 },
        { id: 'badkind', kind: 'x', x: 0, y: 0, w: 3, h: 3 },
        { kind: 'stat' },
        7,
      ],
    });
    expect(l?.widgets).toHaveLength(1);
    expect(l?.widgets[0]).toEqual({ id: 'ok', kind: 'stat', x: 0, y: 0, w: 12, h: 1, title: 'Hi', hidden: true });
  });
});

describe('mergeLayoutWithFields', () => {
  it('falls back to the default layout when nothing valid is saved', () => {
    expect(mergeLayoutWithFields(null, fields)).toEqual(buildDefaultLayout(fields));
    expect(mergeLayoutWithFields({ junk: true }, fields)).toEqual(buildDefaultLayout(fields));
  });
  it('drops widgets of deleted fields, keeps customisation, appends new fields at the end', () => {
    const saved = buildDefaultLayout([fields[0], fields[1]]);
    saved.widgets.find((w) => w.id === 'field:a')!.title = 'Renamed';
    const merged = mergeLayoutWithFields(saved, [fields[0], fields[2]]);
    const ids = merged.widgets.map((w) => w.id);
    expect(ids).not.toContain('field:b');
    expect(ids[ids.length - 1]).toBe('field:c');
    expect(merged.widgets.find((w) => w.id === 'field:a')?.title).toBe('Renamed');
    const c = merged.widgets.find((w) => w.id === 'field:c')!;
    const bottomOthers = Math.max(...merged.widgets.filter((w) => w !== c).map((w) => w.y + w.h));
    expect(c.y + c.h).toBeGreaterThan(Math.min(...merged.widgets.filter((w) => w !== c).map((w) => w.y)));
    expect(c.y).toBeLessThanOrEqual(bottomOthers);
  });
  it('keeps hidden state and dedupes a field that has two widgets', () => {
    const saved = {
      version: 1,
      widgets: [
        { id: 'field:a', kind: 'field', fieldId: 'a', x: 0, y: 0, w: 6, h: 4, hidden: true },
        { id: 'dup', kind: 'field', fieldId: 'a', x: 6, y: 0, w: 6, h: 4 },
      ],
    };
    const merged = mergeLayoutWithFields(saved, [fields[0]]);
    expect(merged.widgets).toHaveLength(1);
    expect(merged.widgets[0].hidden).toBe(true);
  });
});

describe('keyboard nudging', () => {
  const base: InsightWidget[] = [{ id: 'w', kind: 'stat', x: 0, y: 0, w: 3, h: 3 }];
  it('moves within bounds', () => {
    expect(nudgeWidget(base, 'w', 'left', 'move')[0].x).toBe(0);
    expect(nudgeWidget(base, 'w', 'up', 'move')[0].y).toBe(0);
    expect(nudgeWidget(base, 'w', 'right', 'move')[0].x).toBe(1);
    expect(nudgeWidget(base, 'w', 'down', 'move')[0].y).toBe(1);
    expect(nudgeWidget([{ ...base[0], x: 9 }], 'w', 'right', 'move')[0].x).toBe(9);
  });
  it('resizes width through presets and height by rows', () => {
    expect(nudgeWidget(base, 'w', 'right', 'resize')[0].w).toBe(6);
    expect(nudgeWidget(base, 'w', 'left', 'resize')[0].w).toBe(3);
    expect(nudgeWidget([{ ...base[0], x: 8, w: 4 }], 'w', 'right', 'resize')[0]).toMatchObject({ w: 6, x: 6 });
    expect(nudgeWidget(base, 'w', 'down', 'resize')[0].h).toBe(4);
    expect(nudgeWidget(base, 'w', 'up', 'resize')[0].h).toBe(2);
  });
  it('setWidgetSize snaps to a preset', () => {
    expect(setWidgetSize([{ ...base[0], x: 8 }], 'w', 'full')[0]).toMatchObject({ w: 12, x: 0, h: 6 });
  });
});

describe('helpers', () => {
  it('chartTypesFor', () => {
    expect(chartTypesFor('radio_field')).toEqual(['bar', 'donut', 'table']);
    expect(chartTypesFor('rating_field')).toEqual(['bar', 'table']);
    expect(chartTypesFor('text_input_field')).toEqual([]);
  });
  it('sortReadingOrder and applyGridPositions', () => {
    const ws: InsightWidget[] = [
      { id: 'b', kind: 'stat', x: 6, y: 0, w: 3, h: 3 },
      { id: 'a', kind: 'stat', x: 0, y: 0, w: 3, h: 3 },
      { id: 'c', kind: 'stat', x: 0, y: 3, w: 3, h: 3 },
    ];
    expect(sortReadingOrder(ws).map((w) => w.id)).toEqual(['a', 'b', 'c']);
    expect(applyGridPositions(ws, [{ i: 'a', x: 3, y: 1, w: 6, h: 4 }])[1]).toMatchObject({ x: 3, y: 1, w: 6, h: 4 });
  });
});


describe('compactWidgetsVertically', () => {
  const w = (id: string, x: number, y: number, ww: number, h: number) => ({ id, kind: 'field' as const, fieldId: id, x, y, w: ww, h });
  it('pulls a lone widget with a large saved y up to the top', () => {
    expect(compactWidgetsVertically([w('a', 0, 11, 6, 4)])[0].y).toBe(0);
  });
  it('keeps widgets that overlap in columns stacked without overlap', () => {
    const out = compactWidgetsVertically([w('a', 0, 5, 6, 4), w('b', 0, 20, 6, 3)]);
    expect(out.find((x) => x.id === 'a')?.y).toBe(0);
    expect(out.find((x) => x.id === 'b')?.y).toBe(4);
  });
  it('never moves a widget down and leaves other columns alone', () => {
    const out = compactWidgetsVertically([w('a', 0, 0, 6, 4), w('b', 6, 7, 6, 3)]);
    expect(out.find((x) => x.id === 'b')?.y).toBe(0);
  });
});
