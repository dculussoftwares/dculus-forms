import { describe, it, expect } from 'vitest';
import { parseInsightsLayout, INSIGHTS_LAYOUT_MAX_WIDGETS } from '../insightsLayout.js';

const widget = (over: Record<string, unknown> = {}) => ({ id: 'w1', kind: 'field', fieldId: 'f1', x: 0, y: 0, w: 6, h: 4, ...over });

describe('parseInsightsLayout', () => {
  it('accepts a valid layout', () => {
    const r = parseInsightsLayout({ version: 1, widgets: [widget({ chartType: 'donut', hidden: false, title: 'T' })] });
    expect(r.ok).toBe(true);
  });

  it('accepts an empty widget list', () => {
    expect(parseInsightsLayout({ version: 1, widgets: [] }).ok).toBe(true);
  });

  it.each([
    ['wrong version', { version: 2, widgets: [] }],
    ['unknown kind', { version: 1, widgets: [widget({ kind: 'nope' })] }],
    ['unknown chart type', { version: 1, widgets: [widget({ chartType: 'pie' })] }],
    ['w out of range', { version: 1, widgets: [widget({ w: 13 })] }],
    ['w zero', { version: 1, widgets: [widget({ w: 0 })] }],
    ['non-integer', { version: 1, widgets: [widget({ x: 1.5 })] }],
    ['overflows grid', { version: 1, widgets: [widget({ x: 8, w: 6 })] }],
    ['extra widget key', { version: 1, widgets: [widget({ evil: 1 })] }],
    ['extra top-level key', { version: 1, widgets: [], evil: 1 }],
    ['duplicate ids', { version: 1, widgets: [widget(), widget()] }],
    ['not an object', 'hello'],
    ['null', null],
  ])('rejects %s', (_name, input) => {
    expect(parseInsightsLayout(input).ok).toBe(false);
  });

  it('rejects too many widgets', () => {
    const widgets = Array.from({ length: INSIGHTS_LAYOUT_MAX_WIDGETS + 1 }, (_, i) => widget({ id: `w${i}` }));
    expect(parseInsightsLayout({ version: 1, widgets }).ok).toBe(false);
  });

  it('rejects oversized payloads', () => {
    const r = parseInsightsLayout({ version: 1, widgets: [widget({ title: 'x'.repeat(200) })], pad: 'y'.repeat(70_000) });
    expect(r.ok).toBe(false);
  });
});
