/**
 * AI Slice
 *
 * Manages AI-driven field highlighting and pending validation suggestions.
 */

import type { AISlice, AutomationProposal, ConditionChangeProposal, ConditionSuggestion, DestructiveAction, RecordProposal, SliceCreator, ValidationSuggestion } from '../types/store.types';
import { proposalsForForm } from '../proposalsForForm';

export const createAISlice: SliceCreator<AISlice> = (set, get) => ({
  aiHighlightedFieldId: null,
  setAIHighlightedFieldId: (id) => set({ aiHighlightedFieldId: id }),

  pendingValidationSuggestions: [],
  setPendingValidationSuggestions: (formId, suggestions) =>
    set({
      pendingValidationSuggestions: [
        ...get().pendingValidationSuggestions.filter((s: ValidationSuggestion) => s.formId !== formId),
        ...suggestions.map((s) => ({ ...s, formId })),
      ],
    }),

  // Keyed by field id, which duplicated forms share: only the open form's suggestion matches
  acceptValidationSuggestion: (fieldId): ValidationSuggestion | null => {
    const pending: ValidationSuggestion[] = get().pendingValidationSuggestions;
    const suggestion = proposalsForForm(pending, get().formId).find((s) => s.fieldId === fieldId) ?? null;
    set({ pendingValidationSuggestions: pending.filter((s) => s !== suggestion) });
    return suggestion;
  },

  dismissValidationSuggestion: (fieldId) => {
    get().acceptValidationSuggestion(fieldId);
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
