import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  isLayoutField,
  sanitizeCardOptions,
  type CardOptions,
  type ConditionalRule,
} from '@dculus/types';
import { generateRandomString } from '@dculus/utils';
import { countResponsesPerField, countResponsesReferencingAnyField } from '../services/responseService.js';
import {
  createAutomationTools,
  createRefusingAutomationTool,
  type AutomationDeleteProposal,
  type AutomationProposal,
  type AutomationUpdateProposal,
} from './aiAutomationTools.js';
import { createBrandSettingsTools, type BrandSettingsOperation } from './aiBrandSettingsTools.js';
import { createConditionTools, resolveField, type ConditionOperation } from './aiConditionTools.js';
import {
  FIELD_TYPE_TOKENS,
  buildFieldUpdate,
  buildNewField,
  fieldSettingsShape,
  typeTokenOf,
  type NewFieldOp,
} from './aiFieldInput.js';
import {
  AI_RICH_TEXT_TAGS,
  createLayoutTools,
  droppedRecallTokens,
  expandLayoutDeletions,
  formatPageEntries,
  insertIntoPage,
  isRichTextField,
  resolveGridTarget,
  richTextContentError,
} from './aiLayoutTools.js';
import { createLinkTools } from './aiLinkReader.js';
import { GROUP_PURPOSE, TOOL_GROUP_NAMES, type ToolGroup } from './aiToolGroups.js';

const DESIGN_FONT_IDS = [
  'inter', 'roboto', 'poppins', 'lora', 'playfair', 'merriweather',
  'space-grotesk', 'dm-sans', 'noto-sans-tamil', 'mukta-malar', 'system',
] as const;

/** Most fields one addFields / updateFields call may touch (keeps a single tool call bounded). */
export const MAX_BATCH_ITEMS = 60;

/** The form as the chat tools see it: what getFormSchema reads from the live document. */
export interface AIFormSchema {
  pages: any[];
  conditions?: ConditionalRule[];
  layout?: { content?: string; thankYouContent?: string; customCTAButtonName?: string; pageMode?: string };
}

export interface FormEditToolOptions {
  formId?: string;
  /** Automations send data off-platform, so their tools need form OWNER access. */
  canManageAutomations?: boolean;
  /** Builder flags sent by the client; when off, the builder would discard the change, so the tool refuses. */
  cardFormsEnabled?: boolean;
  gridLayoutEnabled?: boolean;
  currentUserEmail?: string;
  /** Brand kit + settings tools: the turn's organisation, the caller's member role and form permission. */
  organizationId?: string;
  memberRole?: string;
  formPermission?: string;
  /** Links the user wrote in this chat; readLink opens only these. */
  links?: string[];
  /** Groups offered from the first step; loadTools names only the others. */
  toolGroups?: ToolGroup[];
}

const newId = (prefix: 'f' | 'p' | 'r'): string => `${prefix}${generateRandomString(9)}`;

function findFieldInSchema(schema: { pages: any[] }, fieldId: string): { pageId: string; field: any } | null {
  for (const page of (schema.pages ?? []) as any[]) {
    const field = (page.fields ?? []).find((f: any) => f.id === fieldId);
    if (field) return { pageId: page.id, field };
  }
  return null;
}

/** Refuses text that would silently drop an answer the owner quotes, e.g. "Thanks {{f1a2b3c4d}}". */
const recallRefusal = (existing: string | undefined, next: string, what: string): { error: string } | null => {
  const dropped = droppedRecallTokens(existing ?? '', next);
  return dropped.length > 0
    ? { error: `The new ${what} drops ${dropped.map((id) => `{{${id}}}`).join(', ')}, which shows an answer. Keep it, or set removeRecall if the user asked to remove it. Nothing was changed.` }
    : null;
};

/**
 * Tools return operations; the browser applies them to the live document, so the collaboration
 * rules stay the builder's. Each tool also records its change in `workingSchema`: later calls in
 * the same turn can then use the fields, pages and rules this turn created. Every id is made here
 * and the browser keeps it.
 */
export function createFormEditTools(schema: AIFormSchema, opts: FormEditToolOptions = {}) {
  const { formId } = opts;
  const canManageAutomations = opts.canManageAutomations === true;
  const cardFormsEnabled = opts.cardFormsEnabled !== false;
  const gridLayoutEnabled = opts.gridLayoutEnabled !== false;

  // With every group preloaded the agent leaves loadTools out, so what it lists then does not matter
  const lacking = TOOL_GROUP_NAMES.filter((group) => !opts.toolGroups?.includes(group));
  const missingGroups = lacking.length > 0 ? lacking : TOOL_GROUP_NAMES;

  // Deep-clone so in-turn changes don't corrupt the shared schema cache
  const workingSchema: AIFormSchema = JSON.parse(JSON.stringify(schema));
  workingSchema.pages ??= [];

  const brandSettings = createBrandSettingsTools({
    formId,
    organizationId: opts.organizationId,
    memberRole: opts.memberRole,
    formPermission: opts.formPermission,
  });

  // A result that says "applied" for ids that are not in the form would let the reply claim a
  // change that never happened, so unknown ids fail the whole call.
  const unknownFieldIds = (fieldIds: string[]): { error: string } | null => {
    const unknown = Array.from(new Set(fieldIds.filter((id) => !findFieldInSchema(workingSchema, id))));
    return unknown.length > 0
      ? { error: `Unknown field ids: ${unknown.join(', ')}. Use ids from the form context. Nothing was changed.` }
      : null;
  };

  /** Runs a multi-part change; when any part fails, the working schema is put back as it was. */
  const allOrNothing = <T>(change: () => T | { error: string }): T | { error: string } => {
    const before = JSON.stringify(workingSchema.pages);
    const result = change();
    if (result && typeof result === 'object' && 'error' in result) {
      workingSchema.pages = JSON.parse(before);
      return { error: `${result.error} Nothing was changed.` };
    }
    return result;
  };

  const responseCountFor = async (fieldId: string): Promise<number> => {
    if (!formId) return 0;
    const counts = await countResponsesPerField(formId, [fieldId]);
    return counts[fieldId] ?? 0;
  };

  const readTools = {
    listFields: tool({
      description:
        'List fields as fieldId|type|"label"|req/opt, per page. Omit pageId for all pages.',
      inputSchema: z.object({
        pageId: z.string().optional(),
      }),
      execute: async ({ pageId }) => {
        const pages: any[] = workingSchema.pages ?? [];
        const filtered = pageId ? pages.filter((p: any) => p.id === pageId) : pages;

        return {
          summary: `${pages.length} page${pages.length !== 1 ? 's' : ''} total`,
          pages: filtered.map((p: any) => {
            const pi = pages.indexOf(p) + 1;
            // Layout blocks are listed (grids, rich text) with each grid child marked @gridId:column
            const fields = formatPageEntries(
              p.fields ?? [],
              (f: any) => `${f.id}|${typeTokenOf(f.type)}|"${f.label}"|${(f.required ?? false) ? 'req' : 'opt'}`,
              (value) => `"${String(value ?? '')}"`
            ).join(', ');
            return `p${pi} "${p.title ?? `Page ${pi}`}" [id:${p.id}]: ${fields || '(empty)'}`;
          }),
        };
      },
    }),

    getField: tool({
      description:
        'Read one field in full (placeholder, hint, options, limits, text block content).',
      inputSchema: z.object({
        fieldId: z.string(),
      }),
      execute: async ({ fieldId }) => {
        for (const page of (workingSchema.pages ?? []) as any[]) {
          const field = (page.fields ?? []).find((f: any) => f.id === fieldId);
          if (field) {
            return {
              pageId: page.id,
              id: field.id,
              type: field.type,
              label: field.label,
              required: field.required ?? false,
              placeholder: field.placeholder ?? null,
              hint: field.hint ?? null,
              options: field.options ?? null,
              validation: field.validation ?? null,
              ...(isRichTextField(field) && { content: field.content ?? '' }),
              ...(isLayoutField(field) && { columnWidths: field.columnWidths ?? null }),
              ...(field.gridId && { gridId: field.gridId, column: (field.gridColumn ?? 0) + 1 }),
            };
          }
        }
        return { error: `Field ${fieldId} not found` };
      },
    }),
  };

  const buildTools = {
    addFields: tool({
      description:
        'Add fields, text blocks and pages: everything new in ONE call. An existing page needs pageId; a new page needs pageId null and a title. ' +
        `Type "richtext" is a heading, paragraph or list, not a question: label holds its HTML (${AI_RICH_TEXT_TAGS.join(', ')}). Returns the new ids.`,
      inputSchema: z.object({
        pages: z.array(z.object({
          pageId: z.string().nullable(),
          title: z.string().max(50).nullable().optional().describe('New page title, or a new title for pageId'),
          insertAfterPageId: z.string().nullable().optional().describe('New page: place after this one'),
          insertAfterFieldId: z.string().nullable().describe('Position: the field just before the new ones, "start" for the top of the page, null for the end'),
          gridId: z.string().nullable().optional().describe('Put the fields in this grid'),
          fields: z.array(z.object({
            type: z.enum([...FIELD_TYPE_TOKENS, 'richtext']),
            label: z.string(),
            ...fieldSettingsShape,
            column: z.number().int().nullable().optional().describe('With gridId: column, from 1'),
          })).max(MAX_BATCH_ITEMS),
        })).min(1).max(20),
      }),
      execute: async ({ pages }) =>
        allOrNothing(() => {
          const ops: FormOperation[] = [];
          const created: Array<{ pageId: string; fields: string[] }> = [];
          for (const entry of pages) {
            let page = entry.pageId ? workingSchema.pages.find((candidate) => candidate.id === entry.pageId) : null;
            const title = entry.title?.trim();
            if (entry.pageId && !page) return { error: `Page ${entry.pageId} not found. Use a page id from the context, or null for a new page.` };
            if (!page) {
              if (!title) return { error: 'A new page needs a title.' };
              page = { id: newId('p'), title, fields: [] };
              const after = entry.insertAfterPageId ? workingSchema.pages.findIndex((candidate) => candidate.id === entry.insertAfterPageId) : -1;
              if (after >= 0) workingSchema.pages.splice(after + 1, 0, page);
              else workingSchema.pages.push(page);
              ops.push({ type: 'ADD_PAGE', pageId: page.id, title, insertAfterPageId: after >= 0 ? entry.insertAfterPageId! : null });
            } else if (title && title !== page.title) {
              page.title = title;
              ops.push({ type: 'RENAME_PAGE', pageId: page.id, newTitle: title });
            }
            const atStart = entry.insertAfterFieldId === 'start' && !entry.gridId && (page.fields ?? []).length > 0;
            const after = entry.insertAfterFieldId === 'start' ? null : entry.insertAfterFieldId;
            if (after && !(page.fields ?? []).some((field: any) => field.id === after)) {
              return { error: `Field ${after} is not on page ${page.id}.` };
            }

            const ids: string[] = [];
            let anchor = entry.gridId ? null : after;
            for (const { column, ...input } of entry.fields) {
              let place: { gridId?: string; gridColumn?: number } = {};
              if (entry.gridId) {
                const target = resolveGridTarget(workingSchema, page.id, entry.gridId, column, gridLayoutEnabled);
                if ('error' in target) return target;
                place = { gridId: entry.gridId, gridColumn: target.gridColumn };
              }
              let stored: Record<string, unknown>;
              if (input.type === 'richtext') {
                const problem = richTextContentError(input.label);
                if (problem) return { error: problem };
                stored = { id: newId('r'), type: 'rich_text_field', content: input.label, ...place };
                ops.push({ type: 'ADD_RICH_TEXT', fieldId: stored.id as string, pageId: page.id, insertAfterFieldId: anchor, content: input.label, ...place });
                ids.push(`${stored.id}|text block`);
              } else {
                const built = buildNewField({ ...input, type: input.type });
                if ('error' in built) return built;
                stored = { id: newId('f'), ...built.stored, ...place };
                ops.push({ ...built.op, ...place, type: 'ADD_FIELD', fieldId: stored.id as string, pageId: page.id, insertAfterFieldId: anchor });
                ids.push(`${stored.id}|${built.op.label}`);
              }
              if (entry.gridId) page.fields = [...(page.fields ?? []), stored];
              else insertIntoPage(page, stored, anchor);
              if (anchor) anchor = stored.id as string;
            }
            if (atStart && ids.length > 0) {
              // Added at the end first, then moved to the top as one new order
              page.fields = [...page.fields.slice(-ids.length), ...page.fields.slice(0, -ids.length)];
              ops.push({ type: 'REORDER', scope: 'fields', ids: page.fields.map((field: any) => field.id), pageId: page.id });
            }
            created.push({ pageId: page.id, fields: ids });
          }
          if (ops.length === 0) return { error: 'Nothing to add.' };
          return { type: 'BATCH' as const, ops, created };
        }),
    }),

    updateFields: tool({
      description:
        'Edit existing fields; everything in ONE call. One item per different change, listing every field that gets the same change. ' +
        'Send only what changes; null clears a placeholder, hint or limit. When translating, include options and keep every {{fieldId}}.',
      inputSchema: z.object({
        items: z.array(z.object({
          fieldIds: z.array(z.string()).min(1),
          label: z.string().nullable().optional(),
          ...fieldSettingsShape,
          removeRecall: z.boolean().optional().describe('true only when the user asked to remove a {{fieldId}}'),
        })).min(1).max(MAX_BATCH_ITEMS),
      }),
      execute: async ({ items }) => {
        const unknown = unknownFieldIds(items.flatMap((item) => item.fieldIds));
        if (unknown) return unknown;
        return allOrNothing(() => {
          const changes: Array<{ fieldId: string; updates: Record<string, unknown> }> = [];
          const unchanged: string[] = [];
          for (const { fieldIds, removeRecall, ...input } of items) {
            for (const fieldId of new Set(fieldIds)) {
              const { field } = findFieldInSchema(workingSchema, fieldId)!;
              if (isLayoutField(field) || isRichTextField(field)) {
                return { error: `${fieldId} is a layout block, not a question. Use updateRichText for text blocks.` };
              }
              const dropped = [['label', input.label], ['hint', input.hint], ['placeholder', input.placeholder]] as const;
              for (const [key, next] of dropped) {
                const refusal = !removeRecall && typeof next === 'string' && next.trim() !== '' ? recallRefusal(field[key] ?? '', next, key) : null;
                if (refusal) return refusal;
              }
              const change = buildFieldUpdate(field, input);
              if ('error' in change) return change;
              if (Object.keys(change.updates).length === 0) {
                unchanged.push(String(field.label ?? fieldId));
                continue;
              }
              change.commit();
              changes.push({ fieldId, updates: change.updates });
            }
          }
          if (changes.length === 0) return { error: `Nothing to change on ${unchanged.map((label) => `"${label}"`).join(', ')}.` };
          // Told to the model, so the reply does not claim a hidden field became required
          return { type: 'UPDATE_FIELDS_BATCH' as const, items: changes, ...(unchanged.length > 0 && { unchanged }) };
        });
      },
    }),

    removeFields: tool({
      description:
        'Delete fields. The user confirms first. All ids in one call.',
      inputSchema: z.object({
        fieldIds: z.array(z.string()).min(1),
      }),
      execute: async ({ fieldIds }) => {
        const unknown = unknownFieldIds(fieldIds);
        if (unknown) return unknown;
        // A grid takes its questions with it (the builder's delete), so they are listed too
        const expanded = expandLayoutDeletions(workingSchema, fieldIds);
        const allIds = expanded.map((item) => item.fieldId);
        const counts = formId ? await countResponsesPerField(formId, allIds) : {};
        const fields = expanded.map(({ fieldId, kind, columns, label }) => {
          const found = findFieldInSchema(workingSchema, fieldId);
          return {
            fieldId,
            label: label ?? found?.field?.label ?? fieldId,
            responseCount: counts[fieldId] ?? 0,
            ...(kind && { kind }),
            ...(columns !== undefined && { columns }),
          };
        });
        return { type: 'PROPOSE_DELETE_FIELDS' as const, fields };
      },
    }),

    proposeFieldTypeChange: tool({
      description:
        'Turn an existing field into another type. The user confirms first: its existing answers do not carry over.',
      inputSchema: z.object({
        fieldId: z.string(),
        newFieldType: z.enum(FIELD_TYPE_TOKENS),
      }),
      execute: async ({ fieldId, newFieldType }) => {
        const found = findFieldInSchema(workingSchema, fieldId);
        if (!found) return { error: `Field ${fieldId} not found` };
        const currentType = typeTokenOf(found.field.type);
        if (currentType === newFieldType) {
          return { error: `Field is already a ${newFieldType} field` };
        }
        return {
          type: 'PROPOSE_FIELD_TYPE_CHANGE' as const,
          fieldId,
          label: found.field.label ?? fieldId,
          currentType,
          newFieldType,
          responseCount: await responseCountFor(fieldId),
        };
      },
    }),

    updateLayout: tool({
      description: 'Change the intro screen, start button and look. Send only what changes.',
      inputSchema: z.object({
        content: z.string().optional().describe('Intro HTML: <h1> title + <p> text only'),
        removeRecall: z.boolean().optional().describe('true only when the user asked to remove a {{fieldId}}'),
        customCTAButtonName: z.string().optional().describe('Start button, max 4 words'),
        tokens: z
          .object({
            primaryColor: z.string().optional().describe('#RRGGBB'),
            surfaceColor: z.string().optional().describe('Light page background'),
            headingFont: z.enum(DESIGN_FONT_IDS).optional(),
            bodyFont: z.enum(DESIGN_FONT_IDS).optional(),
            radius: z.enum(['none', 'sm', 'md', 'lg', 'pill']).optional(),
            inputStyle: z.enum(['outlined', 'filled', 'underline']).optional(),
            buttonStyle: z.enum(['solid', 'outline', 'soft']).optional(),
          })
          .optional(),
        pageMode: z
          .enum(['multipage', 'cards'])
          .optional()
          .describe('cards = one question at a time'),
        cards: z
          .object({
            autoAdvance: z.boolean().optional(),
            showQuestionNumbers: z.boolean().optional(),
            showQuestionList: z.boolean().optional(),
            progressStyle: z.enum(['bar', 'fraction', 'none']).optional(),
          })
          .optional()
          .describe('Options of cards mode'),
      }),
      execute: async ({ cards, ...rest }) => {
        if (rest.content !== undefined && !rest.removeRecall) {
          const refusal = recallRefusal(workingSchema.layout?.content, rest.content, 'intro');
          if (refusal) return refusal;
        }
        if (!cardFormsEnabled && (rest.pageMode !== undefined || cards !== undefined)) {
          return {
            error:
              'Form style (one question at a time) is not available in this workspace. Nothing was changed; tell the user.',
          };
        }
        // A form that follows a brand kit takes its style from the kit, as in the builder
        if (rest.tokens && Object.keys(rest.tokens).length > 0) {
          const refusal = await brandSettings.tokenEditRefusal();
          if (refusal) return refusal;
        }
        // Same sanitizer the collaboration server and viewer use; garbage is dropped, not forwarded.
        const cardOptions = cards === undefined ? undefined : sanitizeCardOptions(cards);
        if (rest.content !== undefined) workingSchema.layout = { ...workingSchema.layout, content: rest.content };
        return { type: 'UPDATE_LAYOUT' as const, ...rest, ...(cardOptions ? { cards: cardOptions } : {}) };
      },
    }),

    askUser: tool({
      description:
        'Ask before building, with clickable options. Only when a wrong guess would make the result useless and no sensible default exists; never about wording, field choice or colours. Ends your turn.',
      inputSchema: z.object({
        questions: z.array(z.object({
          question: z.string().min(1).max(200),
          options: z.array(z.string().min(1).max(80)).min(2).max(4),
        })).min(1).max(2),
      }),
      // No execute: the turn ends here and the user's choice arrives as their next message
    }),

    loadTools: tool({
      description: `Get tools that are not in your list. Groups: ${missingGroups.map((group) => `${group} (${GROUP_PURPOSE[group]})`).join(', ')}.`,
      inputSchema: z.object({ groups: z.array(z.enum(missingGroups as [ToolGroup, ...ToolGroup[]])).min(1) }),
      execute: async ({ groups }) => ({ loaded: groups }),
    }),

    moveFields: tool({
      description:
        'Move fields to another page or another place on their page, or copy them (copy true). They keep the order given.',
      inputSchema: z.object({
        fieldIds: z.array(z.string()).min(1).max(MAX_BATCH_ITEMS),
        targetPageId: z.string(),
        insertAfterFieldId: z.string().nullable().optional().describe('Omit for the end of the page'),
        copy: z.boolean().nullable().optional(),
      }),
      execute: async ({ fieldIds, targetPageId, insertAfterFieldId, copy }) => {
        const unknown = unknownFieldIds(fieldIds);
        if (unknown) return unknown;
        return allOrNothing(() => {
          const target = workingSchema.pages.find((page) => page.id === targetPageId);
          if (!target) return { error: `Page ${targetPageId} not found. Use a page id from the context.` };
          target.fields ??= [];
          if (insertAfterFieldId && (fieldIds.includes(insertAfterFieldId) || !target.fields.some((field: any) => field.id === insertAfterFieldId))) {
            return { error: `insertAfterFieldId must be another field on page ${targetPageId}.` };
          }
          const ops: FormOperation[] = [];
          const created: string[] = [];
          let anchor = insertAfterFieldId ?? null;
          let reordered = false;
          for (const fieldId of new Set(fieldIds)) {
            const { pageId, field } = findFieldInSchema(workingSchema, fieldId)!;
            if (copy) {
              if (isLayoutField(field)) return { error: 'A grid cannot be copied. Copy its questions instead.' };
              const rest = JSON.parse(JSON.stringify(field));
              delete rest.gridId;
              delete rest.gridColumn;
              const duplicate = { ...rest, id: newId(isRichTextField(field) ? 'r' : 'f') };
              insertIntoPage(target, duplicate, anchor);
              ops.push({ type: 'RELOCATE_FIELD', fieldId, targetPageId, insertAfterFieldId: anchor, mode: 'copy', newFieldId: duplicate.id });
              created.push(`${duplicate.id}|${field.label ?? 'text block'}`);
              if (anchor) anchor = duplicate.id;
              continue;
            }
            const source = workingSchema.pages.find((page) => page.id === pageId)!;
            // A grid travels with the questions inside it
            const block = isLayoutField(field) ? source.fields.filter((other: any) => other === field || other.gridId === fieldId) : [field];
            source.fields = source.fields.filter((other: any) => !block.includes(other));
            block.reduce((after: string | null, item: any) => {
              insertIntoPage(target, item, after);
              return after === null ? null : item.id;
            }, anchor);
            if (pageId === targetPageId) reordered = true;
            else ops.push({ type: 'RELOCATE_FIELD', fieldId, targetPageId, insertAfterFieldId: anchor, mode: 'move' });
            if (anchor) anchor = fieldId;
          }
          // Moves within a page are one new order; it is applied after fields arrive from other pages
          if (reordered) ops.push({ type: 'REORDER', scope: 'fields', ids: target.fields.map((field: any) => field.id), pageId: targetPageId });
          return { type: 'BATCH' as const, ops, ...(created.length > 0 && { created: [{ pageId: targetPageId, fields: created }] }) };
        });
      },
    }),

    reorder: tool({
      description:
        'Reorder the fields of one page (scope "fields" + pageId) or the pages. Pass all ids in the new order.',
      inputSchema: z.object({
        scope: z.enum(['fields', 'pages']),
        ids: z.array(z.string()),
        pageId: z.string().optional(),
      }),
      execute: async (args) => {
        if (args.scope === 'fields' && !args.pageId) {
          return { error: 'pageId is required when scope is "fields"' };
        }
        // Mirror the new order into workingSchema (as move/addPage do), so later tool calls in
        // this turn — e.g. the skipToField "after the trigger" check — see the order the client
        // applies. Ids not listed keep their relative order after the listed ones.
        const byOrder = <T extends { id: string }>(items: T[]): T[] => {
          const rank = (id: string) => {
            const index = args.ids.indexOf(id);
            return index === -1 ? args.ids.length : index;
          };
          return items
            .map((item, index) => ({ item, index }))
            .sort((a, b) => rank(a.item.id) - rank(b.item.id) || a.index - b.index)
            .map(({ item }) => item);
        };
        if (args.scope === 'pages') {
          workingSchema.pages = byOrder(workingSchema.pages ?? []);
        } else {
          const page = (workingSchema.pages ?? []).find((candidate: any) => candidate.id === args.pageId);
          if (page) page.fields = byOrder(page.fields ?? []);
        }
        return { type: 'REORDER' as const, ...args };
      },
    }),

    renamePage: tool({
      description: 'Rename a page.',
      inputSchema: z.object({
        pageId: z.string(),
        newTitle: z.string().max(50),
      }),
      execute: async (args) => {
        const page = (workingSchema.pages ?? []).find((candidate: any) => candidate.id === args.pageId);
        if (!page) return { error: `Page ${args.pageId} not found. Use a page id from the context. Nothing was changed.` };
        if (args.newTitle.trim() === '') return { error: 'The new page title cannot be empty. Nothing was changed.' };
        page.title = args.newTitle;
        return { type: 'RENAME_PAGE' as const, ...args };
      },
    }),

    removePage: tool({
      description:
        'Delete a page and its fields. The user confirms first. To merge pages, moveFields everything off it before.',
      inputSchema: z.object({
        pageId: z.string(),
      }),
      execute: async ({ pageId }) => {
        const pages = (workingSchema.pages ?? []) as any[];
        if (pages.length <= 1) return { error: 'Cannot remove the last page' };
        const page = pages.find((p) => p.id === pageId);
        if (!page) return { error: `Page ${pageId} not found` };
        const fieldIds = (page.fields ?? []).map((f: any) => f.id);
        const responseCount = formId
          ? await countResponsesReferencingAnyField(formId, fieldIds)
          : 0;
        return {
          type: 'PROPOSE_DELETE_PAGE' as const,
          pageId,
          pageTitle: page.title ?? 'Untitled page',
          fieldCount: fieldIds.length,
          fieldIds,
          responseCount,
            ...(fieldIds.length > 0 && {
            warning: `This page has ${fieldIds.length} field(s) that will be permanently deleted. If you are merging pages, call moveFields first, then removePage on the now-empty page.`,
          }),
        };
      },
    }),
  };

  const layoutTools = createLayoutTools(workingSchema, { gridLayoutEnabled });
  const { setThankYouMessage, ...recordTools } = brandSettings.createTools(workingSchema);

  return withCompactResults({
    // Core (aiToolGroups.ts decides which of the rest are offered on a step)
    ...buildTools,
    setThankYouMessage,
    ...readTools,
    ...createConditionTools(workingSchema),
    ...createLinkTools(opts.links),
    // Everyone but the owner gets a proposeAutomation that always refuses: without it the model,
    // asked for "email me when…", reached for the closest tool it had and proposed a show/hide rule.
    ...(canManageAutomations
      ? createAutomationTools(workingSchema, { formId, resolveField, currentUserEmail: opts.currentUserEmail })
      : { proposeAutomation: createRefusingAutomationTool() }),
    ...recordTools,
    ...layoutTools,
  });
}

/**
 * What the model reads back after a call. Operations carry whole fields, rules or automation
 * graphs for the browser; the model wrote that content itself, so it only gets the outcome.
 */
export function compactToolResult(output: any): unknown {
  if (!output || typeof output !== 'object' || output.error || typeof output.type !== 'string') return output;
  if (output.created) return { created: output.created };
  if (output.type === 'CREATE_GRID') return { gridId: output.gridId };
  if (output.summary && String(output.type).endsWith('CONDITION_RULE')) return { applied: output.summary };
  if (String(output.type).startsWith('PROPOSE_')) return { notAppliedYet: 'The user sees a card and must confirm it.' };
  return { applied: true, ...(output.unchanged && { noEffectOn: output.unchanged }) };
}

function withCompactResults<T extends ToolSet>(tools: T): T {
  return Object.fromEntries(
    Object.entries(tools).map(([name, definition]) => [
      name,
      definition.execute
        ? { ...definition, toModelOutput: ({ output }: { output: unknown }) => ({ type: 'json' as const, value: compactToolResult(output) as any }) }
        : definition,
    ])
  ) as T;
}

export type FormOperation =
  | { type: 'BATCH'; ops: FormOperation[]; created?: Array<{ pageId: string; fields: string[] }> }
  | (NewFieldOp & { type: 'ADD_FIELD'; fieldId: string; pageId: string; insertAfterFieldId: string | null; gridId?: string; gridColumn?: number })
  | { type: 'UPDATE_FIELDS_BATCH'; items: Array<{ fieldId: string; updates: Record<string, unknown> }>; unchanged?: string[] }
  | { type: 'RELOCATE_FIELD'; fieldId: string; targetPageId: string; insertAfterFieldId: string | null; mode: 'move' | 'copy'; newFieldId?: string }
  | { type: 'REORDER'; scope: 'fields' | 'pages'; ids: string[]; pageId?: string }
  | { type: 'UPDATE_LAYOUT'; content?: string; removeRecall?: boolean; customCTAButtonName?: string; tokens?: Record<string, string>; pageMode?: 'multipage' | 'cards'; cards?: CardOptions }
  | { type: 'RENAME_PAGE'; pageId: string; newTitle: string }
  | { type: 'ADD_PAGE'; pageId: string; title: string; insertAfterPageId: string | null }
  | { type: 'PROPOSE_DELETE_FIELDS'; fields: Array<{ fieldId: string; label: string; responseCount: number; kind?: 'grid' | 'richtext'; columns?: number }> }
  | { type: 'PROPOSE_DELETE_PAGE'; pageId: string; pageTitle: string; fieldCount: number; fieldIds: string[]; responseCount: number }
  | { type: 'PROPOSE_FIELD_TYPE_CHANGE'; fieldId: string; label: string; currentType: string; newFieldType: string; responseCount: number }
  | ConditionOperation
  | AutomationProposal
  | AutomationUpdateProposal
  | AutomationDeleteProposal
  | { type: 'ADD_RICH_TEXT'; fieldId: string; pageId: string; insertAfterFieldId: string | null; content: string; gridId?: string; gridColumn?: number }
  | { type: 'UPDATE_RICH_TEXT'; pageId: string; fieldId: string; content: string; removeRecall?: boolean }
  | { type: 'CREATE_GRID'; pageId: string; gridId: string; insertAfterFieldId: string | null; columnWidths: number[] }
  | { type: 'PLACE_IN_GRID'; pageId: string; gridId: string; assignments: Array<{ fieldId: string; gridColumn: number }> }
  | { type: 'REMOVE_FROM_GRID'; items: Array<{ pageId: string; fieldId: string; kind: 'field' | 'grid' }> }
  | BrandSettingsOperation;
