import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation } from '@apollo/client/react';
import { toastError } from '@dculus/ui';
import { uniqueName, type AutomationStart } from '../components/automations/automationStarts';
import { persistSelectedNodeId } from '../components/automations/builder/draftStorage';
import type { GraphNode } from '../components/automations/builder/graphPath';
import { definitionForNode } from '../components/automations/catalog';
import { CREATE_AUTOMATION, GET_FORM_AUTOMATIONS } from '../graphql/automations';
import { useTranslation } from './useTranslation';

/** Creates a draft and opens it on the step that still needs the user. */
export function useCreateAutomation(formId: string) {
  const { t } = useTranslation('automations');
  const navigate = useNavigate();
  const [createAutomation] = useMutation(CREATE_AUTOMATION);
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const create = async (
    { id, template, triggerType, defaultName }: Pick<AutomationStart, 'id' | 'template' | 'triggerType' | 'defaultName'>,
    existingNames: readonly string[]
  ) => {
    if (creatingId) return;
    setCreatingId(id);
    try {
      const result = await createAutomation({
        variables: { formId, name: uniqueName(defaultName, existingNames), triggerType, template },
        refetchQueries: [{ query: GET_FORM_AUTOMATIONS, variables: { formId } }],
      });
      if (result.error) throw result.error;
      const created = result.data.createAutomation;
      const unfinished = (created.graph?.nodes ?? []).find((node: GraphNode) =>
        definitionForNode(node, triggerType).needsSetup(node.data ?? {}, { triggerConfig: null })
      );
      if (unfinished) persistSelectedNodeId(created.id, unfinished.id);
      void navigate(`/dashboard/form/${formId}/builder/automations/${created.id}`);
    } catch (error: unknown) {
      setCreatingId(null);
      toastError(t('toasts.createErrorTitle'), error instanceof Error ? error.message : String(error));
    }
  };

  return { create, creatingId };
}
