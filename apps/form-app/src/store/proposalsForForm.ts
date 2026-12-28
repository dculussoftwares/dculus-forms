import type { FormScopedProposal } from './types/store.types';

/** The pending AI proposals that may be shown and applied while `formId` is the open form. */
export const proposalsForForm = <T extends FormScopedProposal>(
  proposals: T[] | undefined,
  formId: string | null | undefined
): T[] => (proposals ?? []).filter((proposal) => proposal.formId === formId);
