/**
 * Store Type Definitions
 *
 * Centralized type definitions for all Zustand store slices.
 */

import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { FormField, FormPage, FormLayout, FieldType, ConditionalRule } from '@dculus/types';
import { FieldData } from '../collaboration/CollaborationManager';

/**
 * Collaboration Slice
 *
 * Manages YJS document lifecycle and WebSocket connection state
 */
export interface CollaborationSlice {
  // Connection state
  isConnected: boolean;
  isLoading: boolean;
  isCollaborationFailed: boolean;
  formId: string | null;

  // YJS internals
  ydoc: Y.Doc | null;
  provider: HocuspocusProvider | null;
  observerCleanups: Array<() => void>;

  // Actions
  initializeCollaboration: (formId: string) => Promise<void>;
  disconnectCollaboration: () => void;
  setConnectionState: (isConnected: boolean) => void;
  setLoadingState: (isLoading: boolean) => void;

  // Local undo/redo (Y.UndoManager scoped to this client's edits; collaborators' edits are never undone)
  canUndo: boolean;
  canRedo: boolean;
  undo: () => boolean;
  redo: () => boolean;

  // Internal helpers (exposed for other slices)
  _getYDoc: () => Y.Doc | null;
  _isYJSReady: () => boolean;
}

/**
 * Pages Slice
 *
 * Manages form pages (add, remove, reorder, duplicate, update)
 */
export interface PagesSlice {
  // State
  pages: FormPage[];

  // Actions
  setPages: (pages: FormPage[]) => void;
  addEmptyPage: () => string | undefined;
  addPageAtPosition: (title: string, insertAfterPageId: string | null, pageId?: string) => string | undefined;
  removePage: (pageId: string) => void;
  duplicatePage: (pageId: string) => void;
  updatePageTitle: (pageId: string, title: string) => void;
  updatePageShowName: (pageId: string, showPageName: boolean) => void;
  resetPageShowName: (pageId: string) => void;
  reorderPages: (oldIndex: number, newIndex: number) => void;

  // Internal helpers
  _findPageById: (pageId: string) => FormPage | null;
  _getPageIndex: (pageId: string) => number;
}

/** A slot inside a grid column; `beforeFieldId` null or absent means the end of the column. */
export type GridTarget = { gridId: string; column: number; beforeFieldId?: string | null };

/** Where `placeField` puts a field: a grid slot, or a top-level slot before a node (null = end). */
export type PlaceTarget = GridTarget | { gridId?: undefined; beforeNodeId?: string | null };

/** Exactly the ids `removeGrid` soft-deleted, so `restoreGrid` can bring back only those. */
export type GridSnapshot = { gridId: string; fieldIds: string[] };

/**
 * Fields Slice
 *
 * Manages form fields within pages (CRUD, reorder, move between pages)
 */
export interface FieldsSlice {
  // No direct state (fields are nested in pages)

  // Actions
  addField: (pageId: string, fieldType: FieldType, fieldData?: Partial<FieldData>) => void;
  addFieldAtIndex: (
    pageId: string,
    fieldType: FieldType,
    fieldData: Partial<FieldData>,
    insertIndex: number
  ) => void;
  updateField: (pageId: string, fieldId: string, updates: Partial<FieldData>) => void;
  removeField: (pageId: string, fieldId: string) => boolean;
  reorderFields: (pageId: string, oldIndex: number, newIndex: number) => void;
  duplicateField: (pageId: string, fieldId: string) => void;
  restoreField: (pageId: string, field: FormField, index: number) => boolean;
  moveFieldBetweenPages: (
    sourcePageId: string,
    targetPageId: string,
    fieldId: string,
    insertIndex?: number
  ) => void;
  copyFieldToPage: (sourcePageId: string, targetPageId: string, fieldId: string) => void;
  /**
   * Convert a field to a different type by deleting it and creating a new field of the new type
   * at the same position with a NEW id. Label/required/placeholder/hint carry over where
   * compatible. The new id keeps response analytics/exports consistent (old responses for the
   * old id remain as immutable history and do not carry over).
   */
  convertFieldType: (pageId: string, fieldId: string, newType: FieldType) => void;

  // Grid layout (docs/grid-layout-strategy.md §7.4). Id-returning actions return undefined when nothing was written.
  addGrid: (
    pageId: string,
    columns: 1 | 2 | 3 | 4,
    /** `id`: use this grid id when it is free on the page (the AI pre-generates one). */
    at?: { beforeNodeId?: string | null; id?: string }
  ) => string | undefined;
  addFieldToGrid: (
    pageId: string,
    fieldType: FieldType,
    fieldData: Partial<FieldData>,
    target: GridTarget
  ) => string | undefined;
  /** Returns false when the move is rejected (unknown field or grid, or a grid dropped into a grid). */
  placeField: (args: { pageId: string; fieldId: string; target: PlaceTarget }) => boolean;
  setGridColumnWidths: (pageId: string, gridId: string, widths: number[]) => void;
  ungroupGrid: (pageId: string, gridId: string) => void;
  removeGrid: (
    pageId: string,
    gridId: string,
    options: { deleteChildren: boolean }
  ) => GridSnapshot | undefined;
  restoreGrid: (pageId: string, snapshot: GridSnapshot) => boolean;
  duplicateGrid: (pageId: string, gridId: string) => string | undefined;

  // Internal helpers
  _findFieldInPages: (fieldId: string) => { page: FormPage; field: FormField } | null;
}

/**
 * Layout Slice
 *
 * Manages form layout and theming configuration
 */
export interface LayoutSlice {
  // State
  layout: FormLayout;
  isShuffleEnabled: boolean;

  // Actions
  updateLayout: (layoutUpdates: Partial<FormLayout>) => void;
  /** Deletes an optional layout key from state and Y.js (updateLayout ignores `undefined`). */
  clearLayoutKey: (key: 'tokens') => void;

  // Internal helpers
  _getDefaultLayout: () => FormLayout;
}

/**
 * Conditions Slice
 *
 * Manages the form-level conditional logic rules (show/hide fields, hide
 * pages). Rules are plain JSON entries in a top-level 'conditions' Y.Array,
 * edited whole-rule-at-a-time (JotForm-style editor semantics).
 */
export interface ConditionsSlice {
  // State
  conditions: ConditionalRule[];

  // Actions
  /** Write actions return false when nothing was written (offline, or the rule is gone). */
  addCondition: (rule: ConditionalRule) => boolean;
  updateCondition: (ruleId: string, rule: ConditionalRule) => boolean;
  removeCondition: (ruleId: string) => boolean;
  setConditionEnabled: (ruleId: string, enabled: boolean) => boolean;
}

/**
 * Selection
 *
 * Generalized builder selection — one of the four "screens" the journey rail
 * exposes. `pageId`/`fieldId` are only meaningful for the 'page'/'field' kinds.
 */
export interface Selection {
  kind: 'intro' | 'page' | 'field' | 'thankYou';
  pageId?: string;
  fieldId?: string;
}

/**
 * Selection Slice
 *
 * Manages current builder selection state. `selectedPageId`/`selectedFieldId` are
 * kept as compatible derived state for existing consumers (FormArea, RightSidebar,
 * FieldSettingsV2, drag handlers) — they are always in sync with `selection`.
 */
export interface SelectionSlice {
  // State
  selection: Selection;
  selectedPageId: string | null;
  selectedFieldId: string | null;

  // Actions
  setSelection: (selection: Selection) => void;
  setSelectedPage: (pageId: string | null) => void;
  setSelectedField: (fieldId: string | null) => void;

  // Computed selectors
  getSelectedField: () => FormField | null;
  getSelectedPage: () => FormPage | null;
}

/**
 * AI Slice
 *
 * Manages AI-driven field highlighting and pending validation suggestions
 */
export interface ValidationSuggestion {
  fieldId: string;
  fieldLabel: string;
  fieldType: string;
  validation?: {
    minLength?: number | null;
    maxLength?: number | null;
    minSelections?: number | null;
    maxSelections?: number | null;
  };
  min?: number | null;
  max?: number | null;
  required?: boolean;
}

/**
 * A destructive AI action awaiting explicit user confirmation. Mirrors the validation-suggestion
 * pattern: the AI proposes; the store holds it pending; the UI shows a warning + Accept/Dismiss;
 * only Accept applies the real mutation. Each carries a stable `id` so Accept/Dismiss target one.
 */
export type DestructiveAction =
  | {
      id: string;
      kind: 'delete-fields';
      /** `kind` marks layout blocks (a grid, with its column count, or rich text) so the card can name them. */
      fields: Array<{ fieldId: string; label: string; responseCount: number; kind?: 'grid' | 'richtext'; columns?: number }>;
    }
  | {
      id: string;
      kind: 'delete-page';
      pageId: string;
      pageTitle: string;
      fieldCount: number;
      responseCount: number;
    }
  | {
      id: string;
      kind: 'convert';
      fieldId: string;
      label: string;
      currentType: string;
      newFieldType: string;
      responseCount: number;
    };

export interface ConditionSuggestion {
  id: string;
  rule: ConditionalRule;
  rationale: string;
}

/**
 * An AI-proposed change to an EXISTING conditional logic rule, awaiting confirmation in the
 * chat's ConditionChangeCard. 'replace' carries the full corrected rule (same id).
 */
export interface ConditionChangeProposal {
  id: string;
  action: 'disable' | 'enable' | 'delete' | 'replace';
  ruleId: string;
  rule?: ConditionalRule;
  rationale: string;
}

/**
 * An AI-proposed integration (plugin) change awaiting explicit user confirmation.
 * Unlike other proposals, Accept applies it via the createFormPlugin/updateFormPlugin/
 * deleteFormPlugin GraphQL mutations (plugins live in Postgres, not the Y.js doc).
 */
export type PluginProposal =
  | {
      id: string;
      kind: 'create';
      pluginType: string;
      name: string;
      config: Record<string, unknown>;
      events: string[];
      rationale: string;
    }
  | {
      id: string;
      kind: 'update';
      pluginId: string;
      pluginType: string;
      name: string;
      updates: { name?: string; enabled?: boolean };
      rationale: string;
    }
  | {
      id: string;
      kind: 'delete';
      pluginId: string;
      pluginType: string;
      name: string;
      rationale: string;
    };

/**
 * An AI-proposed automation awaiting confirmation. Accept creates it as a DRAFT through the
 * createAutomation + saveAutomationDraft mutations; it runs only after the owner publishes it
 * in the automation editor. `summary` is what the card shows; `graph` is what gets saved.
 */
export interface AutomationProposalSummary {
  trigger:
    | { kind: 'submission' }
    | { kind: 'schedule'; frequency: 'daily' | 'weekly' | 'monthly'; dayOfWeek: string | null; dayOfMonth: number | null; time: string; timezone: string };
  combinator: 'all' | 'any';
  conditions: Array<{ fieldLabel: string; operator: string; value: string | null }>;
  wait: { amount: number; unit: 'minutes' | 'hours' | 'days' } | null;
  actions: Array<
    | { type: 'email'; recipients: string | null; recipientFieldLabel: string | null; subject: string }
    | { type: 'webhook'; url: string }
  >;
}

export interface AutomationProposal {
  id: string;
  name: string;
  triggerType: 'form.submitted' | 'schedule';
  triggerConfig: { cron: string; timezone: string } | null;
  graph: { nodes: unknown[]; edges: unknown[] };
  summary: AutomationProposalSummary;
  rationale: string;
}

/** A setting the AI proposed to change (mirrors AI_SETTING_KEYS in the backend's aiBrandSettingsTools.ts). */
export interface AISettingChange {
  setting: string;
  /** New value; null switches the setting off (no limit, no date). */
  value: string | number | boolean | null;
}

/**
 * An AI proposal for a change stored in Postgres rather than the Y.js doc, applied on Accept via
 * the same GraphQL mutation the builder uses: the brand kit picker's setFormBrandKit, or the
 * settings page's updateForm.
 */
export type RecordProposal =
  | {
      id: string;
      kind: 'brandKit';
      /** null = stop following the kit and keep the current look as the form's own. */
      kitId: string | null;
      kitName: string | null;
      previousKitName: string | null;
      rationale: string;
    }
  | {
      id: string;
      kind: 'settings';
      /** updateForm `input.settings`: whole top-level keys, merged over the stored settings by the server. */
      settings: Record<string, unknown>;
      changes: AISettingChange[];
      rationale: string;
    };

export interface AISlice {
  aiHighlightedFieldId: string | null;
  setAIHighlightedFieldId: (id: string | null) => void;
  pendingValidationSuggestions: ValidationSuggestion[];
  setPendingValidationSuggestions: (suggestions: ValidationSuggestion[]) => void;
  acceptValidationSuggestion: (fieldId: string) => ValidationSuggestion | null;
  dismissValidationSuggestion: (fieldId: string) => void;

  pendingConditionSuggestions: ConditionSuggestion[];
  addPendingConditionSuggestion: (suggestion: ConditionSuggestion) => void;
  acceptConditionSuggestion: (id: string) => ConditionSuggestion | null;
  dismissConditionSuggestion: (id: string) => void;

  // Destructive-action confirmations (deletes + field-type conversion)
  pendingDestructiveActions: DestructiveAction[];
  addPendingDestructiveAction: (action: DestructiveAction) => void;
  acceptDestructiveAction: (id: string) => DestructiveAction | null;
  dismissDestructiveAction: (id: string) => void;

  // Integration (plugin) proposals — applied via GraphQL mutations on Accept
  pendingPluginProposals: PluginProposal[];
  addPendingPluginProposal: (proposal: PluginProposal) => void;
  acceptPluginProposal: (id: string) => PluginProposal | null;
  dismissPluginProposal: (id: string) => void;

  // Automation proposals — created as drafts via GraphQL mutations on Accept
  pendingAutomationProposals: AutomationProposal[];
  addPendingAutomationProposal: (proposal: AutomationProposal) => void;
  resolveAutomationProposal: (id: string) => void;
  // Brand kit + form settings proposals — applied via GraphQL mutations on Accept
  pendingRecordProposals: RecordProposal[];
  addPendingRecordProposal: (proposal: RecordProposal) => void;
  /** Removes the proposal (accepted or dismissed) and returns it. */
  resolveRecordProposal: (id: string) => RecordProposal | null;
  // Changes to existing condition rules (disable/enable/delete/replace)
  pendingConditionChanges: ConditionChangeProposal[];
  addPendingConditionChange: (proposal: ConditionChangeProposal) => void;
  acceptConditionChange: (id: string) => ConditionChangeProposal | null;
  dismissConditionChange: (id: string) => void;
}

/**
 * Reset Slice
 *
 * Provides a cross-slice reset action for cleaning up transient builder state
 * when the user navigates away from the form builder.
 */
export interface ResetSlice {
  resetBuilder: () => void;
}

/**
 * Combined Store State
 *
 * All slices combined into a single store
 */
export type FormBuilderState = CollaborationSlice &
  PagesSlice &
  FieldsSlice &
  LayoutSlice &
  ConditionsSlice &
  SelectionSlice &
  AISlice &
  ResetSlice;

/**
 * Slice Creator Function Type
 *
 * Type for functions that create store slices.
 * Uses `any` for set/get to avoid TypeScript conflicts with Zustand's internal types.
 * This is the recommended pattern for Zustand slice creators.
 */
export type SliceCreator<T> = (
  set: any,
  get: any
) => T;
