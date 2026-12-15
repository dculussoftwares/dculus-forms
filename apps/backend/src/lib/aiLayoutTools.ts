/**
 * AI chat support for layout content: rich text blocks (`rich_text_field`) and grid layouts
 * (`grid_field`, docs/grid-layout-strategy.md). Layout blocks are never condition triggers or
 * targets (resolveField skips grids; rich text has no label), but the agent needs to see them
 * and to create/edit them. The client applies the ops through the builder store's own grid
 * actions (apps/form-app/src/lib/applyAIOp.ts), so the Y.js invariants stay the builder's.
 *
 * Columns are numbered from 1 everywhere the model sees them; ops carry the stored 0-based
 * `gridColumn`.
 */
import { tool } from 'ai';
import { z } from 'zod';
import {
  MAX_GRID_COLUMNS,
  buildPageTree,
  isLayoutField,
  parseRecallText,
  sanitizeGridColumnWidths,
} from '@dculus/types';
import { generateRandomString, mentionSpansToRecallTokens } from '@dculus/utils';

export const RICH_TEXT_TYPES = new Set(['rich_text_field', 'RICH_TEXT_FIELD']);
export const isRichTextField = (field: any): boolean => RICH_TEXT_TYPES.has(String(field?.type ?? ''));

/** Longest rich text the AI may write in one block. */
export const MAX_RICH_TEXT_CHARS = 5000;

// The safe subset the AI may write: headings, paragraphs, lists, bold/italic/underline, links.
// The client sanitizes again with DOMPurify (the rich text field's own sanitizer) before writing.
export const AI_RICH_TEXT_TAGS = ['h1', 'h2', 'h3', 'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'a'] as const;
const ALLOWED_TAGS = new Set<string>(AI_RICH_TEXT_TAGS);
const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s"'<>]+$/i;

/** Plain text of an HTML snippet, whitespace collapsed. */
export const htmlToText = (html: unknown): string =>
  String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** First `max` characters of a rich text block's visible text, for the compact snapshot. */
export const richTextSnippet = (content: unknown, max = 40): string => {
  const text = htmlToText(content);
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

/**
 * Checks AI-written rich text against the allowed subset. Returns an error for the model, or
 * null when the content is acceptable. This is validation, not sanitization: the client runs
 * DOMPurify with the same allowlist before anything reaches the Y.js document.
 */
export function richTextContentError(content: string): string | null {
  if (content.length > MAX_RICH_TEXT_CHARS) return `The rich text is too long (max ${MAX_RICH_TEXT_CHARS} characters). Shorten it or split it into two blocks.`;
  const tagPattern = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
  for (const match of content.matchAll(tagPattern)) {
    const [, closing, rawName, rawAttrs] = match;
    const name = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) {
      return `<${name}> is not allowed in rich text. Use only: ${AI_RICH_TEXT_TAGS.join(', ')}.`;
    }
    const attrs = rawAttrs.replace(/\/\s*$/, '').trim();
    if (closing || attrs === '') continue;
    if (name !== 'a') return `<${name}> must not have attributes. Only links (<a href>) take one.`;
    const href = /^href\s*=\s*(?:"([^"]*)"|'([^']*)')$/i.exec(attrs);
    const url = href?.[1] ?? href?.[2];
    if (!url || !SAFE_HREF.test(url)) return 'Links need exactly one href attribute with an https://, http:// or mailto: address.';
  }
  if (htmlToText(content) === '') return 'The rich text content is empty. Write at least one heading or paragraph.';
  return null;
}

const recallTokenCounts = (content: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const segment of parseRecallText(mentionSpansToRecallTokens(content))) {
    if (segment.kind === 'ref') counts.set(segment.fieldId, (counts.get(segment.fieldId) ?? 0) + 1);
  }
  return counts;
};

/** The {{fieldId}} answer-recall tokens the new content drops from the existing content. */
export function droppedRecallTokens(existing: string, next: string): string[] {
  const nextCounts = recallTokenCounts(next);
  return [...recallTokenCounts(existing)]
    .filter(([fieldId, count]) => (nextCounts.get(fieldId) ?? 0) < count)
    .map(([fieldId]) => fieldId);
}

/** "2 cols: 50/50" */
export const gridSummary = (grid: any): string => {
  const widths = sanitizeGridColumnWidths(grid?.columnWidths);
  return `grid(${widths.length} col${widths.length !== 1 ? 's' : ''}: ${widths.join('/')})`;
};

/**
 * One page's fields as compact snapshot entries, in layout order: a grid is followed by its
 * children (column by column), each marked `@gridId:column` (1-based). `formatField` renders a
 * question; rich text and grids are rendered here. Deleted fields are skipped.
 */
export function formatPageEntries(
  fields: any[],
  formatField: (field: any) => string,
  quote: (value: unknown) => string
): string[] {
  const entry = (field: any): string =>
    isRichTextField(field) ? `${field.id}|richtext|${quote(richTextSnippet(field.content))}` : formatField(field);
  const out: string[] = [];
  for (const node of buildPageTree((fields ?? []) as any[])) {
    if (node.kind === 'field') {
      out.push(entry(node.field));
      continue;
    }
    out.push(`${node.grid.id}|${gridSummary(node.grid)}`);
    for (const column of node.columns) {
      for (const child of column.fields) out.push(`${entry(child)}@${node.grid.id}:${column.index + 1}`);
    }
  }
  return out;
}

/** Number of layout blocks (grids + rich text) on a page, for the large-form page summary. */
export const countLayoutBlocks = (fields: any[]): number =>
  (fields ?? []).filter((field: any) => !field?.deleted && (isLayoutField(field) || isRichTextField(field))).length;

type WorkingSchema = { pages: any[] };

const findField = (schema: WorkingSchema, fieldId: string): { page: any; field: any } | null => {
  for (const page of schema.pages ?? []) {
    const field = (page.fields ?? []).find((f: any) => f.id === fieldId && !f.deleted);
    if (field) return { page, field };
  }
  return null;
};

const findGrid = (schema: WorkingSchema, gridId: string): { page: any; grid: any } | null => {
  const found = findField(schema, gridId);
  return found && isLayoutField(found.field) ? { page: found.page, grid: found.field } : null;
};

const columnCount = (grid: any): number => sanitizeGridColumnWidths(grid?.columnWidths).length;

/** Insert `entry` after `insertAfterFieldId` (after its grid block when it is a grid or a child), or at the end. */
const insertIntoPage = (page: any, entry: any, insertAfterFieldId: string | null): void => {
  if (!page.fields) page.fields = [];
  const fields: any[] = page.fields;
  const anchor = insertAfterFieldId ? fields.find((f) => f.id === insertAfterFieldId) : undefined;
  if (!anchor) {
    fields.push(entry);
    return;
  }
  const blockId = isLayoutField(anchor) ? anchor.id : anchor.gridId && fields.some((f) => f.id === anchor.gridId && isLayoutField(f)) ? anchor.gridId : null;
  let index = fields.indexOf(anchor);
  if (blockId) {
    fields.forEach((f, i) => {
      if (f.id === blockId || f.gridId === blockId) index = Math.max(index, i);
    });
  }
  fields.splice(index + 1, 0, entry);
};

/**
 * Validates an addField / addRichText grid target. Returns the 0-based column, or an error.
 * `column` is the 1-based number the model sends.
 */
export function resolveGridTarget(
  schema: WorkingSchema,
  pageId: string,
  gridId: string,
  column: number | null | undefined,
  gridLayoutEnabled: boolean
): { gridColumn: number } | { error: string } {
  if (!gridLayoutEnabled) return { error: 'Column (grid) layouts are not available in this workspace. Nothing was changed; tell the user.' };
  const found = findGrid(schema, gridId);
  if (!found) return { error: `Grid ${gridId} not found. Use a grid id from the context or from createGrid.` };
  if (found.page.id !== pageId) return { error: `Grid ${gridId} is on page ${found.page.id}, not ${pageId}. Use that pageId.` };
  const count = columnCount(found.grid);
  const wanted = column ?? 1;
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > count) return { error: `Column must be 1 to ${count} for this grid.` };
  return { gridColumn: wanted - 1 };
}

export function createLayoutTools(workingSchema: WorkingSchema, opts: { gridLayoutEnabled: boolean }) {
  const { gridLayoutEnabled } = opts;
  const gridDisabled = {
    error: 'Column (grid) layouts are not available in this workspace. Nothing was changed; tell the user.',
  };

  const richTextTools = {
    addRichText: tool({
      description:
        `Add a rich text block (a heading, paragraph, instructions or a list shown to respondents; not a question). content is HTML using only ${AI_RICH_TEXT_TAGS.join(', ')}; links need https/mailto href. insertAfterFieldId positions it; null appends. Optional gridId + column (1-based) puts it in a grid column.`,
      inputSchema: z.object({
        pageId: z.string().describe('ID of the page to add the block to'),
        insertAfterFieldId: z.string().nullable().describe('Insert after this field ID; null to append'),
        content: z.string().describe('HTML, e.g. "<h2>About you</h2><p>Tell us a little about yourself.</p>"'),
        gridId: z.string().nullable().optional().describe('Put the block in this grid instead of at the top level'),
        column: z.number().int().nullable().optional().describe('1-based grid column (with gridId)'),
      }),
      execute: async ({ pageId, insertAfterFieldId, content, gridId, column }) => {
        const page = (workingSchema.pages ?? []).find((p: any) => p.id === pageId);
        if (!page) return { error: `Page ${pageId} not found. Use a page id from the context.` };
        const contentError = richTextContentError(content);
        if (contentError) return { error: contentError };
        let gridColumn: number | undefined;
        if (gridId) {
          const target = resolveGridTarget(workingSchema, pageId, gridId, column, gridLayoutEnabled);
          if ('error' in target) return target;
          gridColumn = target.gridColumn;
        }
        const entry = { id: `r${generateRandomString(9)}`, type: 'rich_text_field', content, ...(gridId ? { gridId, gridColumn } : {}) };
        if (gridId) page.fields = [...(page.fields ?? []), entry];
        else insertIntoPage(page, entry, insertAfterFieldId);
        return {
          type: 'ADD_RICH_TEXT' as const,
          pageId,
          insertAfterFieldId: gridId ? null : insertAfterFieldId,
          content,
          ...(gridId ? { gridId, gridColumn } : {}),
        };
      },
    }),

    updateRichText: tool({
      description:
        'Replace the content of an existing rich text block (fieldId from the context, type richtext). Same HTML rules as addRichText. The context shows only the start of the text: call getField first when it is available, and keep every {{fieldId}} token.',
      inputSchema: z.object({
        fieldId: z.string().describe('ID of the rich text block'),
        content: z.string().describe('The complete new HTML content'),
      }),
      execute: async ({ fieldId, content }) => {
        const found = findField(workingSchema, fieldId);
        if (!found || !isRichTextField(found.field)) return { error: `${fieldId} is not a rich text block. Use updateFields for questions.` };
        const contentError = richTextContentError(content);
        if (contentError) return { error: contentError };
        const dropped = droppedRecallTokens(String(found.field.content ?? ''), content);
        if (dropped.length > 0) {
          return { error: `The new content drops answer recall token(s) ${dropped.map((id) => `{{${id}}}`).join(', ')}. Keep them exactly unless the user asked to remove them. Nothing was changed.` };
        }
        found.field.content = content;
        return { type: 'UPDATE_RICH_TEXT' as const, pageId: found.page.id, fieldId, content };
      },
    }),
  };

  const gridTools = {
    createGrid: tool({
      description:
        'Create an empty grid (columns side by side; stacks on phones; one card in card mode). Returns gridId: then addField with gridId + column, or placeFieldsInGrid to move existing fields in. insertAfterFieldId positions it; null appends.',
      inputSchema: z.object({
        pageId: z.string().describe('ID of the page'),
        insertAfterFieldId: z.string().nullable().describe('Insert after this field ID; null to append'),
        columns: z.number().int().min(2).max(MAX_GRID_COLUMNS).describe(`Number of columns, 2-${MAX_GRID_COLUMNS}`),
        columnWidths: z.array(z.number()).nullable().optional().describe('Optional % widths, one per column, summing to 100 (e.g. [70, 30]); null = equal'),
      }),
      execute: async ({ pageId, insertAfterFieldId, columns, columnWidths }) => {
        if (!gridLayoutEnabled) return gridDisabled;
        const page = (workingSchema.pages ?? []).find((p: any) => p.id === pageId);
        if (!page) return { error: `Page ${pageId} not found. Use a page id from the context.` };
        if (columnWidths && columnWidths.length !== columns) return { error: `columnWidths needs exactly ${columns} numbers.` };
        if (columnWidths && Math.round(columnWidths.reduce((sum, w) => sum + w, 0)) !== 100) return { error: 'columnWidths must add up to 100.' };
        const widths = sanitizeGridColumnWidths(columnWidths ?? Array(columns).fill(100 / columns), columns);
        const gridId = `g${generateRandomString(9)}`;
        insertIntoPage(page, { id: gridId, type: 'grid_field', columnWidths: widths }, insertAfterFieldId);
        return { type: 'CREATE_GRID' as const, pageId, gridId, insertAfterFieldId, columnWidths: widths };
      },
    }),

    placeFieldsInGrid: tool({
      description:
        'Move existing fields or rich text blocks into grid columns (column is 1-based). Within a column, fields keep the order given. Fields on another page are moved to the grid\'s page. Grids cannot go inside grids.',
      inputSchema: z.object({
        gridId: z.string().describe('ID of the grid'),
        assignments: z
          .array(z.object({ fieldId: z.string(), column: z.number().int().describe('1-based column') }))
          .min(1)
          .max(40),
      }),
      execute: async ({ gridId, assignments }) => {
        if (!gridLayoutEnabled) return gridDisabled;
        const target = findGrid(workingSchema, gridId);
        if (!target) return { error: `Grid ${gridId} not found. Use a grid id from the context or from createGrid.` };
        const count = columnCount(target.grid);
        for (const { fieldId, column } of assignments) {
          const found = findField(workingSchema, fieldId);
          if (!found) return { error: `Field ${fieldId} not found. Nothing was changed.` };
          if (isLayoutField(found.field)) return { error: 'A grid cannot be placed inside a grid. Nothing was changed.' };
          if (column < 1 || column > count) return { error: `Column must be 1 to ${count} for this grid. Nothing was changed.` };
        }
        const resolved = assignments.map(({ fieldId, column }) => {
          const found = findField(workingSchema, fieldId)!;
          if (found.page !== target.page) {
            found.page.fields = found.page.fields.filter((f: any) => f !== found.field);
            target.page.fields.push(found.field);
          }
          found.field.gridId = gridId;
          found.field.gridColumn = column - 1;
          return { fieldId, gridColumn: column - 1 };
        });
        return { type: 'PLACE_IN_GRID' as const, pageId: target.page.id, gridId, assignments: resolved };
      },
    }),

    removeFromGrid: tool({
      description:
        'Take fields out of their grid; they stay on the page right after the grid. Pass a grid id to ungroup the whole grid (its fields stay in place, the empty grid goes). Never deletes questions.',
      inputSchema: z.object({
        fieldIds: z.array(z.string()).min(1).describe('Fields to take out, or grid ids to ungroup'),
      }),
      execute: async ({ fieldIds }) => {
        const items: Array<{ pageId: string; fieldId: string; kind: 'field' | 'grid' }> = [];
        for (const fieldId of fieldIds) {
          const found = findField(workingSchema, fieldId);
          if (!found) return { error: `Field ${fieldId} not found. Nothing was changed.` };
          if (isLayoutField(found.field)) {
            items.push({ pageId: found.page.id, fieldId, kind: 'grid' });
          } else if (found.field.gridId && findGrid(workingSchema, found.field.gridId)) {
            items.push({ pageId: found.page.id, fieldId, kind: 'field' });
          } else {
            return { error: `${fieldId} is not inside a grid. Nothing was changed.` };
          }
        }
        for (const item of items) {
          const page = (workingSchema.pages ?? []).find((p: any) => p.id === item.pageId);
          if (item.kind === 'grid') {
            page.fields = page.fields.filter((f: any) => f.id !== item.fieldId);
            page.fields.forEach((f: any) => {
              if (f.gridId === item.fieldId) {
                delete f.gridId;
                delete f.gridColumn;
              }
            });
          } else {
            const field = page.fields.find((f: any) => f.id === item.fieldId);
            delete field.gridId;
            delete field.gridColumn;
          }
        }
        return { type: 'REMOVE_FROM_GRID' as const, items };
      },
    }),
  };

  return { richTextTools, gridTools };
}

/**
 * removeFields on a grid deletes the whole block, as the builder does: the proposal lists the
 * grid and every question inside it so nothing is deleted unseen. Rich text gets its snippet as
 * the label. `kind` lets the confirmation card name layout blocks in the user's language.
 */
export function expandLayoutDeletions(
  schema: WorkingSchema,
  fieldIds: string[]
): Array<{ fieldId: string; kind?: 'grid' | 'richtext'; columns?: number; label?: string }> {
  const out: Array<{ fieldId: string; kind?: 'grid' | 'richtext'; columns?: number; label?: string }> = [];
  const seen = new Set<string>();
  const push = (item: { fieldId: string; kind?: 'grid' | 'richtext'; columns?: number; label?: string }) => {
    if (seen.has(item.fieldId)) return;
    seen.add(item.fieldId);
    out.push(item);
  };
  for (const fieldId of fieldIds) {
    const found = findField(schema, fieldId);
    if (found && isLayoutField(found.field)) {
      push({ fieldId, kind: 'grid', columns: columnCount(found.field) });
      for (const child of (found.page.fields ?? []) as any[]) {
        if (!child.deleted && child.gridId === fieldId && !isLayoutField(child)) {
          push(isRichTextField(child) ? { fieldId: child.id, kind: 'richtext', label: richTextSnippet(child.content) } : { fieldId: child.id });
        }
      }
    } else if (found && isRichTextField(found.field)) {
      push({ fieldId, kind: 'richtext', label: richTextSnippet(found.field.content) });
    } else {
      push({ fieldId });
    }
  }
  return out;
}
