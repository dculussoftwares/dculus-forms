import { useMemo } from 'react';
import type { FillableFormField, FormSchema } from '@dculus/types';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { TRIGGER_QUIZ_META_FIELDS } from '../../Filters/metaFilterFields';
import { createDigestCountField } from './digestCountField';
import type { StepContext } from './types';

/** Context for describing an automation that is not open in the builder (the list). */
export function useCreateStepContext(
  formTitle: string,
  formFields: FillableFormField[],
  formSchema: Pick<FormSchema, 'pages'> | null
) {
  const { t } = useTranslation('automations');
  const { t: tFilter } = useTranslation('filterRow');

  return useMemo(() => {
    const fields = [...formFields, createDigestCountField(t), ...TRIGGER_QUIZ_META_FIELDS];
    return (triggerConfig: Record<string, any> | null, hasDigest: boolean): StepContext => ({
      t,
      tFilter,
      triggerConfig,
      formTitle,
      fields,
      labelSource: formSchema,
      hasDigest,
    });
  }, [t, tFilter, formTitle, formFields, formSchema]);
}

/** Context for the automation open in the builder. */
export function useStepContext(): StepContext {
  const formTitle = useAutomationBuilderStore((s) => s.formTitle);
  const formFields = useAutomationBuilderStore((s) => s.formFields);
  const formSchema = useAutomationBuilderStore((s) => s.formSchema);
  const triggerConfig = useAutomationBuilderStore((s) => s.triggerConfig);
  const hasDigest = useAutomationBuilderStore((s) => s.nodes.some((n) => n.type === 'digest'));
  const createContext = useCreateStepContext(formTitle, formFields, formSchema);

  return useMemo(() => createContext(triggerConfig, hasDigest), [createContext, triggerConfig, hasDigest]);
}
