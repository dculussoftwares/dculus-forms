import type { UIMessage } from 'ai';

export type ToolState = 'input-streaming' | 'input-available' | 'output-available' | 'output-error';

/** True once a tool step has finished, successfully or not. */
export function isToolSettled(part: { state?: string }): boolean {
  return part.state === 'output-available' || part.state === 'output-error';
}

/**
 * True when a tool step failed: the SDK reports a thrown error as `output-error`, and the form
 * tools return `{ error }` (so the model can recover) instead of an operation.
 */
export function isToolFailed(part: { state?: string; output?: unknown }): boolean {
  if (part.state === 'output-error') return true;
  const output = part.output as { error?: unknown } | undefined;
  return part.state === 'output-available' && typeof output?.error === 'string';
}

// Read-only tools
export interface ListFieldsToolPart {
  type: 'tool-listFields';
  toolCallId: string;
  state: ToolState;
  input?: { pageId?: string };
  output?: { summary: string; pages: string[] };
}

export interface GetFieldToolPart {
  type: 'tool-getField';
  toolCallId: string;
  state: ToolState;
  input?: { fieldId: string };
  output?: { id: string; type: string; label: string; required: boolean; pageId: string; placeholder?: string | null; hint?: string | null; options?: string[] | null };
}

// Mutation tools
export interface AddFieldToolPart {
  type: 'tool-addField';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string; insertAfterFieldId: string | null; fieldType: string; label: string; required: boolean; placeholder: string | null; options: string[] | null; correctAnswers?: string[] | null; sliderMin?: number; sliderMax?: number; sliderStep?: number; multiple?: boolean };
  output?: { type: 'ADD_FIELD'; pageId: string; insertAfterFieldId: string | null; fieldType: string; label: string; required: boolean; placeholder: string | null; options: string[] | null; correctAnswers?: string[] | null };
}

export interface UpdateFieldsToolPart {
  type: 'tool-updateFields';
  toolCallId: string;
  state: ToolState;
  input?: { fieldIds: string[]; updates: Record<string, unknown> };
  output?: { type: 'UPDATE_FIELDS'; fieldIds: string[]; updates: Record<string, unknown> };
}

export interface UpdateFieldsBatchToolPart {
  type: 'tool-updateFieldsBatch';
  toolCallId: string;
  state: ToolState;
  input?: { items: Array<{ fieldId: string; updates: Record<string, unknown> }> };
  output?: { type: 'UPDATE_FIELDS_BATCH'; items: Array<{ fieldId: string; updates: Record<string, unknown> }> };
}

// removeFields is a PROPOSAL: it returns a confirmation op, not an immediate delete.
export interface RemoveFieldsToolPart {
  type: 'tool-removeFields';
  toolCallId: string;
  state: ToolState;
  input?: { fieldIds: string[] };
  output?: { type: 'PROPOSE_DELETE_FIELDS'; fields: Array<{ fieldId: string; label: string; responseCount: number }> };
}

export interface RelocateFieldToolPart {
  type: 'tool-relocateField';
  toolCallId: string;
  state: ToolState;
  input?: { fieldId: string; targetPageId: string; insertAfterFieldId: string | null; mode: 'move' | 'copy' };
  output?: { type: 'RELOCATE_FIELD'; fieldId: string; targetPageId: string; insertAfterFieldId: string | null; mode: 'move' | 'copy' };
}

export interface ReorderToolPart {
  type: 'tool-reorder';
  toolCallId: string;
  state: ToolState;
  input?: { scope: 'fields' | 'pages'; ids: string[]; pageId?: string };
  output?: { type: 'REORDER'; scope: 'fields' | 'pages'; ids: string[]; pageId?: string };
}

export interface UpdateLayoutToolPart {
  type: 'tool-updateLayout';
  toolCallId: string;
  state: ToolState;
  input?: { content?: string; customCTAButtonName?: string; tokens?: Record<string, string>; pageMode?: 'multipage' | 'cards'; cards?: Record<string, unknown> };
  output?: { type: 'UPDATE_LAYOUT'; content?: string; customCTAButtonName?: string; tokens?: Record<string, string>; pageMode?: 'multipage' | 'cards'; cards?: Record<string, unknown> };
}

export interface RenamePageToolPart {
  type: 'tool-renamePage';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string; newTitle: string };
  output?: { type: 'RENAME_PAGE'; pageId: string; newTitle: string };
}

export interface AddPageToolPart {
  type: 'tool-addPage';
  toolCallId: string;
  state: ToolState;
  input?: { title: string; insertAfterPageId: string | null };
  output?: { type: 'ADD_PAGE'; pageId: string; title: string; insertAfterPageId: string | null };
}

// removePage is a PROPOSAL: it returns a confirmation op, not an immediate delete.
export interface RemovePageToolPart {
  type: 'tool-removePage';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string };
  output?: { type: 'PROPOSE_DELETE_PAGE'; pageId: string; pageTitle: string; fieldCount: number; responseCount: number };
}

export interface NavigateToPageToolPart {
  type: 'tool-navigateToPage';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string };
  output?: { type: 'NAVIGATE_TO_PAGE'; pageId: string };
}

export interface ProposeValidationToolPart {
  type: 'tool-proposeValidation';
  toolCallId: string;
  state: ToolState;
  input?: { suggestions: any[]; rationale: string };
  output?: { type: 'PROPOSE_VALIDATION'; suggestions: any[]; rationale: string };
}

export interface ProposeFieldTypeChangeToolPart {
  type: 'tool-proposeFieldTypeChange';
  toolCallId: string;
  state: ToolState;
  input?: { fieldId: string; newFieldType: string };
  output?: { type: 'PROPOSE_FIELD_TYPE_CHANGE'; fieldId: string; label: string; currentType: string; newFieldType: string; responseCount: number };
}

export interface UpsertConditionRuleToolPart {
  type: 'tool-upsertConditionRule';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, unknown>;
  output?: { type: 'PROPOSE_CONDITION_RULE'; rule: import('@dculus/types').ConditionalRule; rationale: string };
}

// Read-only list of the form's existing condition rules (full tier).
export interface ListConditionRulesToolPart {
  type: 'tool-listConditionRules';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, never>;
  output?: { summary: string; rules: Array<{ id: string; enabled: boolean; rule: string; problems: string[]; suggestedFix?: string }> };
}

// proposeConditionChange is a PROPOSAL: Accept applies it in ConditionChangeCard.
export interface ProposeConditionChangeToolPart {
  type: 'tool-proposeConditionChange';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, unknown>;
  output?: { type: 'PROPOSE_CONDITION_CHANGE'; action: 'disable' | 'enable' | 'delete' | 'replace'; ruleId: string; ruleSummary: string; rule?: import('@dculus/types').ConditionalRule; newRuleSummary?: string; rationale: string };
}

/**
 * Integration tools the assistant had before automations replaced them. Nothing emits these any
 * more; stored conversations still contain them and must keep rendering.
 */
export const LEGACY_PLUGIN_TOOL_NAMES = ['listPlugins', 'proposePlugin', 'updatePlugin', 'removePlugin'] as const;

export interface LegacyPluginToolPart {
  type: `tool-${(typeof LEGACY_PLUGIN_TOOL_NAMES)[number]}`;
  toolCallId: string;
  state: ToolState;
  input?: unknown;
  output?: unknown;
}

export function isLegacyPluginToolPart(part: { type: string }): boolean {
  return LEGACY_PLUGIN_TOOL_NAMES.some((name) => part.type === `tool-${name}`);
}

// Read-only automation list (OWNER + full tier only).
export interface ListAutomationsToolPart {
  type: 'tool-listAutomations';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, never>;
  output?: { summary: string; automations: string[] };
}

// proposeAutomation is a PROPOSAL: Accept creates a draft automation via GraphQL.
export interface ProposeAutomationToolPart {
  type: 'tool-proposeAutomation';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, unknown>;
  output?: { type: 'PROPOSE_CREATE_AUTOMATION'; name: string; triggerType: string; triggerConfig: unknown; graph: unknown; summary: unknown; rationale: string } | { error: string };
}

export interface UpdateAutomationToolPart {
  type: 'tool-updateAutomation';
  toolCallId: string;
  state: ToolState;
  input?: { automationId: string; name?: string | null; enabled?: boolean | null; rationale: string };
  output?: { type: 'PROPOSE_UPDATE_AUTOMATION'; automationId: string; name: string; updates: { name?: string; enabled?: boolean }; rationale: string } | { error: string };
}

export interface RemoveAutomationToolPart {
  type: 'tool-removeAutomation';
  toolCallId: string;
  state: ToolState;
  input?: { automationId: string; rationale: string };
  output?: { type: 'PROPOSE_DELETE_AUTOMATION'; automationId: string; name: string; rationale: string } | { error: string };
}

// Layout tools: rich text blocks and grid layouts (applied by applyAILayoutOp.ts)
export interface AddRichTextToolPart {
  type: 'tool-addRichText';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string; insertAfterFieldId: string | null; content: string; gridId?: string | null; column?: number | null };
  output?: { type: 'ADD_RICH_TEXT'; pageId: string; insertAfterFieldId: string | null; content: string; gridId?: string; gridColumn?: number };
}

export interface UpdateRichTextToolPart {
  type: 'tool-updateRichText';
  toolCallId: string;
  state: ToolState;
  input?: { fieldId: string; content: string };
  output?: { type: 'UPDATE_RICH_TEXT'; pageId: string; fieldId: string; content: string };
}

export interface CreateGridToolPart {
  type: 'tool-createGrid';
  toolCallId: string;
  state: ToolState;
  input?: { pageId: string; insertAfterFieldId: string | null; columns: number; columnWidths?: number[] | null };
  output?: { type: 'CREATE_GRID'; pageId: string; gridId: string; insertAfterFieldId: string | null; columnWidths: number[] };
}

export interface PlaceFieldsInGridToolPart {
  type: 'tool-placeFieldsInGrid';
  toolCallId: string;
  state: ToolState;
  input?: { gridId: string; assignments: Array<{ fieldId: string; column: number }> };
  output?: { type: 'PLACE_IN_GRID'; pageId: string; gridId: string; assignments: Array<{ fieldId: string; gridColumn: number }> };
}

export interface RemoveFromGridToolPart {
  type: 'tool-removeFromGrid';
  toolCallId: string;
  state: ToolState;
  input?: { fieldIds: string[] };
  output?: { type: 'REMOVE_FROM_GRID'; items: Array<{ pageId: string; fieldId: string; kind: 'field' | 'grid' }> };
}

export type LayoutToolPart =
  | AddRichTextToolPart
  | UpdateRichTextToolPart
  | CreateGridToolPart
  | PlaceFieldsInGridToolPart
  | RemoveFromGridToolPart;

// Brand kits + form settings (full tier). Proposals are applied via GraphQL on Accept.
export interface ListBrandKitsToolPart {
  type: 'tool-listBrandKits';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, never>;
  output?: { summary: string; followsKit: string | null; locked: boolean; canChooseAnyKit: boolean; kits: string[] };
}

export interface ApplyBrandKitToolPart {
  type: 'tool-applyBrandKit';
  toolCallId: string;
  state: ToolState;
  input?: { kitId: string | null; rationale: string };
  output?: { type: 'PROPOSE_APPLY_BRAND_KIT'; kitId: string | null; kitName: string | null; previousKitName: string | null; rationale: string };
}

export interface GetFormSettingsToolPart {
  type: 'tool-getFormSettings';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, never>;
  output?: Record<string, unknown>;
}

export interface ProposeSettingsChangeToolPart {
  type: 'tool-proposeSettingsChange';
  toolCallId: string;
  state: ToolState;
  input?: Record<string, unknown>;
  output?: {
    type: 'PROPOSE_SETTINGS_CHANGE';
    settings: Record<string, unknown>;
    changes: Array<{ setting: string; value: string | number | boolean | null }>;
    rationale: string;
  };
}

export interface SetThankYouMessageToolPart {
  type: 'tool-setThankYouMessage';
  toolCallId: string;
  state: ToolState;
  input?: { content: string };
  output?: { type: 'SET_THANK_YOU_MESSAGE'; content: string };
}

export type FormEditToolPart =
  | LayoutToolPart
  | ListFieldsToolPart
  | GetFieldToolPart
  | AddFieldToolPart
  | UpdateFieldsToolPart
  | UpdateFieldsBatchToolPart
  | RemoveFieldsToolPart
  | RelocateFieldToolPart
  | ReorderToolPart
  | UpdateLayoutToolPart
  | RenamePageToolPart
  | AddPageToolPart
  | RemovePageToolPart
  | NavigateToPageToolPart
  | ProposeValidationToolPart
  | ProposeFieldTypeChangeToolPart
  | UpsertConditionRuleToolPart
  | LegacyPluginToolPart
  | ListAutomationsToolPart
  | ProposeAutomationToolPart
  | UpdateAutomationToolPart
  | RemoveAutomationToolPart
  | ListBrandKitsToolPart
  | ApplyBrandKitToolPart
  | GetFormSettingsToolPart
  | ProposeSettingsChangeToolPart
  | SetThankYouMessageToolPart
  | ListConditionRulesToolPart
  | ProposeConditionChangeToolPart;

export type FormEditAgentUIMessage = Omit<UIMessage, 'parts'> & {
  parts: Array<
    | { type: 'text'; text: string }
    | { type: 'reasoning'; text: string }
    | FormEditToolPart
  >;
};

// Tools whose output mutates the form immediately (applied via applyAIOp as they stream).
// removeFields/removePage are NO LONGER here — they are proposals requiring confirmation.
export type MutationToolPart =
  | LayoutToolPart
  | AddFieldToolPart
  | UpdateFieldsToolPart
  | UpdateFieldsBatchToolPart
  | RelocateFieldToolPart
  | ReorderToolPart
  | UpdateLayoutToolPart
  | RenamePageToolPart
  | AddPageToolPart
  | NavigateToPageToolPart
  | SetThankYouMessageToolPart;

export const MUTATION_TOOL_NAMES = new Set([
  'addField', 'updateFields', 'updateFieldsBatch', 'relocateField', 'reorder',
  'updateLayout', 'renamePage', 'addPage', 'navigateToPage',
  'setThankYouMessage',
]);

// Tools that propose a change requiring explicit user confirmation (no immediate mutation):
// validation suggestions, field/page deletion, and field-type conversion.
export const PROPOSAL_TOOL_NAMES = new Set([
  'proposeValidation', 'removeFields', 'removePage', 'proposeFieldTypeChange',
  'upsertConditionRule',
  'proposeAutomation', 'updateAutomation', 'removeAutomation',
  'applyBrandKit', 'proposeSettingsChange',
  'proposeConditionChange',
]);

// Layout tools mutate immediately too (kept as a separate list so parallel additions merge cleanly)
for (const name of ['addRichText', 'updateRichText', 'createGrid', 'placeFieldsInGrid', 'removeFromGrid']) {
  MUTATION_TOOL_NAMES.add(name);
}
