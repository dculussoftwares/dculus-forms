/**
 * AI Slice
 *
 * Manages AI-driven field highlighting and pending validation suggestions.
 */

import type { AISlice, AutomationProposal, ConditionChangeProposal, ConditionSuggestion, DestructiveAction, PluginProposal, RecordProposal, SliceCreator, ValidationSuggestion } from '../types/store.types';

export const createAISlice: SliceCreator<AISlice> = (set, get) => ({
  aiHighlightedFieldId: null,
  setAIHighlightedFieldId: (id) => set({ aiHighlightedFieldId: id }),

  pendingValidationSuggestions: [],
  setPendingValidationSuggestions: (suggestions) =>
    set({ pendingValidationSuggestions: suggestions }),

  acceptValidationSuggestion: (fieldId): ValidationSuggestion | null => {
    const pendingValidationSuggestions: ValidationSuggestion[] = get().pendingValidationSuggestions;
    const suggestion = pendingValidationSuggestions.find((s) => s.fieldId === fieldId) ?? null;
    set({
      pendingValidationSuggestions: pendingValidationSuggestions.filter(
        (s: ValidationSuggestion) => s.fieldId !== fieldId
      ),
    });
    return suggestion;
  },

  dismissValidationSuggestion: (fieldId) => {
    const pendingValidationSuggestions: ValidationSuggestion[] = get().pendingValidationSuggestions;
    set({
      pendingValidationSuggestions: pendingValidationSuggestions.filter(
        (s: ValidationSuggestion) => s.fieldId !== fieldId
      ),
    });
  },

  pendingConditionSuggestions: [],
  addPendingConditionSuggestion: (suggestion: ConditionSuggestion) => {
    const pending = get().pendingConditionSuggestions;
    if (pending.some((existing: ConditionSuggestion) => existing.id === suggestion.id)) return;
    set({ pendingConditionSuggestions: [...pending, suggestion] });
  },
  acceptConditionSuggestion: (id: string) => {
    const pending = get().pendingConditionSuggestions;
    const suggestion = pending.find((item: ConditionSuggestion) => item.id === id) ?? null;
    set({ pendingConditionSuggestions: pending.filter((item: ConditionSuggestion) => item.id !== id) });
    return suggestion;
  },
  dismissConditionSuggestion: (id: string) => {
    set({
      pendingConditionSuggestions: get().pendingConditionSuggestions.filter(
        (item: ConditionSuggestion) => item.id !== id
      ),
    });
  },

  // ── Destructive-action confirmations ──────────────────────────────────────
  pendingDestructiveActions: [],

  addPendingDestructiveAction: (action: DestructiveAction) => {
    const existing: DestructiveAction[] = get().pendingDestructiveActions;
    // De-dupe by id so a re-streamed tool part can't enqueue the same action twice.
    if (existing.some((a: DestructiveAction) => a.id === action.id)) return;
    set({ pendingDestructiveActions: [...existing, action] });
  },

  acceptDestructiveAction: (id: string): DestructiveAction | null => {
    const pending: DestructiveAction[] = get().pendingDestructiveActions;
    const action = pending.find((a: DestructiveAction) => a.id === id) ?? null;
    set({ pendingDestructiveActions: pending.filter((a: DestructiveAction) => a.id !== id) });
    return action;
  },

  dismissDestructiveAction: (id: string) => {
    const pending: DestructiveAction[] = get().pendingDestructiveActions;
    set({ pendingDestructiveActions: pending.filter((a: DestructiveAction) => a.id !== id) });
  },

  // ── Integration (plugin) proposals ────────────────────────────────────────
  pendingPluginProposals: [],

  addPendingPluginProposal: (proposal: PluginProposal) => {
    const existing: PluginProposal[] = get().pendingPluginProposals;
    // De-dupe by id so a re-streamed tool part can't enqueue the same proposal twice.
    if (existing.some((p: PluginProposal) => p.id === proposal.id)) return;
    set({ pendingPluginProposals: [...existing, proposal] });
  },

  acceptPluginProposal: (id: string): PluginProposal | null => {
    const pending: PluginProposal[] = get().pendingPluginProposals;
    const proposal = pending.find((p: PluginProposal) => p.id === id) ?? null;
    set({ pendingPluginProposals: pending.filter((p: PluginProposal) => p.id !== id) });
    return proposal;
  },

  dismissPluginProposal: (id: string) => {
    const pending: PluginProposal[] = get().pendingPluginProposals;
    set({ pendingPluginProposals: pending.filter((p: PluginProposal) => p.id !== id) });
  },

  // ── Automation proposals ──────────────────────────────────────────────────
  pendingAutomationProposals: [],

  addPendingAutomationProposal: (proposal: AutomationProposal) => {
    const existing: AutomationProposal[] = get().pendingAutomationProposals;
    if (existing.some((p: AutomationProposal) => p.id === proposal.id)) return;
    set({ pendingAutomationProposals: [...existing, proposal] });
  },

  resolveAutomationProposal: (id: string) => {
    const pending: AutomationProposal[] = get().pendingAutomationProposals;
    set({ pendingAutomationProposals: pending.filter((p: AutomationProposal) => p.id !== id) });
  },

  // ── Brand kit + form settings proposals ───────────────────────────────────
  pendingRecordProposals: [],

  addPendingRecordProposal: (proposal: RecordProposal) => {
    const existing: RecordProposal[] = get().pendingRecordProposals;
    if (existing.some((p: RecordProposal) => p.id === proposal.id)) return;
    set({ pendingRecordProposals: [...existing, proposal] });
  },

  resolveRecordProposal: (id: string): RecordProposal | null => {
    const pending: RecordProposal[] = get().pendingRecordProposals;
    const proposal = pending.find((p: RecordProposal) => p.id === id) ?? null;
    set({ pendingRecordProposals: pending.filter((p: RecordProposal) => p.id !== id) });
    return proposal;
  },

  // ── Changes to existing condition rules ───────────────────────────────────
  pendingConditionChanges: [],

  addPendingConditionChange: (proposal: ConditionChangeProposal) => {
    const existing: ConditionChangeProposal[] = get().pendingConditionChanges;
    // De-dupe by id so a re-streamed tool part can't enqueue the same proposal twice.
    if (existing.some((p: ConditionChangeProposal) => p.id === proposal.id)) return;
    set({ pendingConditionChanges: [...existing, proposal] });
  },

  acceptConditionChange: (id: string): ConditionChangeProposal | null => {
    const pending: ConditionChangeProposal[] = get().pendingConditionChanges;
    const proposal = pending.find((p: ConditionChangeProposal) => p.id === id) ?? null;
    set({ pendingConditionChanges: pending.filter((p: ConditionChangeProposal) => p.id !== id) });
    return proposal;
  },

  dismissConditionChange: (id: string) => {
    const pending: ConditionChangeProposal[] = get().pendingConditionChanges;
    set({ pendingConditionChanges: pending.filter((p: ConditionChangeProposal) => p.id !== id) });
  },
});
