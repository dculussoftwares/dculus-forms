import { z } from 'zod';

/**
 * Saved Field Insights dashboard layout (Form.insightsLayout).
 * 12-column grid; widgets reference form fields by id (ids survive form duplication).
 * Validated and size-capped on write: the column is user-controlled JSON.
 */
export const INSIGHTS_LAYOUT_MAX_WIDGETS = 200;
export const INSIGHTS_LAYOUT_MAX_BYTES = 64 * 1024;

const shortString = (max: number) => z.string().min(1).max(max);

export const insightsWidgetSchema = z
  .object({
    id: shortString(100),
    kind: z.enum(['field', 'stat', 'viewsOverTime', 'completionRate']),
    fieldId: shortString(200).optional(),
    x: z.number().int().min(0).max(11),
    y: z.number().int().min(0).max(100_000),
    w: z.number().int().min(1).max(12),
    h: z.number().int().min(1).max(100),
    hidden: z.boolean().optional(),
    title: z.string().max(200).optional(),
    chartType: z.enum(['bar', 'donut', 'table']).optional(),
  })
  .strict()
  .refine((widget) => widget.x + widget.w <= 12, { message: 'Widget exceeds the 12-column grid' });

export const insightsLayoutSchema = z
  .object({
    version: z.literal(1),
    widgets: z.array(insightsWidgetSchema).max(INSIGHTS_LAYOUT_MAX_WIDGETS),
  })
  .strict()
  .refine((layout) => new Set(layout.widgets.map((w) => w.id)).size === layout.widgets.length, {
    message: 'Widget ids must be unique',
  });

export type InsightsLayout = z.infer<typeof insightsLayoutSchema>;

export type InsightsLayoutParseResult =
  | { ok: true; layout: InsightsLayout }
  | { ok: false; message: string };

export const parseInsightsLayout = (input: unknown): InsightsLayoutParseResult => {
  let size: number;
  try {
    size = JSON.stringify(input)?.length ?? 0;
  } catch {
    return { ok: false, message: 'Layout is not valid JSON' };
  }
  if (size > INSIGHTS_LAYOUT_MAX_BYTES) {
    return { ok: false, message: 'Layout is too large' };
  }
  const result = insightsLayoutSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join('.');
    return { ok: false, message: `Invalid layout${path ? ` at ${path}` : ''}: ${issue?.message ?? 'invalid'}` };
  }
  return { ok: true, layout: result.data };
};
