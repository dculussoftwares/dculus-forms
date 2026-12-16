import { trackEvent } from '@dculus/utils';

/**
 * Browser-only outcome of an AI proposal the user reviewed (OpenPanel). The AI only proposes;
 * these events record whether the owner accepted or dismissed each proposal card.
 * Properties are fixed enums and counts only: never labels, ids, rule content or answers.
 */
export type AIProposalType =
  | 'delete_fields'
  | 'delete_page'
  | 'field_type_change'
  | 'validation'
  | 'condition_rule'
  | 'condition_change'
  | 'plugin_create'
  | 'plugin_update'
  | 'plugin_delete'
  | 'automation_create'
  | 'brand_kit'
  | 'settings_change';

export type AIProposalOutcome = 'accepted' | 'dismissed';

export function trackProposalResolved(
  proposalType: AIProposalType,
  outcome: AIProposalOutcome,
  itemCount = 1
): void {
  trackEvent('ai_proposal_resolved', {
    proposal_type: proposalType,
    outcome,
    item_count: itemCount,
  });
}
