import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation } from '@apollo/client/react';
import { Button, toastError } from '@dculus/ui';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { CREATE_AUTOMATION, GET_FORM_AUTOMATIONS } from '../../graphql/automations';
import { useTranslation } from '../../hooks/useTranslation';
import { getAutomationStarts, uniqueName, type AutomationStart } from './automationStarts';
import { persistSelectedNodeId } from './builder/draftStorage';
import type { GraphNode } from './builder/graphPath';
import { StepIcon } from './builder/StepIcon';
import { definitionForNode } from './catalog';

interface NewAutomationGalleryProps {
  formId: string;
  existingNames: string[];
  onBack: () => void;
}

/** Picks what a new automation does. Choosing one creates a draft and opens it straight away. */
export const NewAutomationGallery: React.FC<NewAutomationGalleryProps> = ({ formId, existingNames, onBack }) => {
  const { t } = useTranslation('automations');
  const navigate = useNavigate();
  const [createAutomation] = useMutation(CREATE_AUTOMATION);
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const { byOutcome, flows, empty } = useMemo(() => getAutomationStarts(t), [t]);

  const start = async ({ id, template, triggerType, defaultName }: AutomationStart) => {
    if (creatingId) return;
    setCreatingId(id);
    try {
      const result = await createAutomation({
        variables: { formId, name: uniqueName(defaultName, existingNames), triggerType, template },
        refetchQueries: [{ query: GET_FORM_AUTOMATIONS, variables: { formId } }],
      });
      if (result.error) throw result.error;
      const created = result.data.createAutomation;
      // Open on the step that still needs the user, so the first thing they see is what to fill in.
      const unfinished = (created.graph?.nodes ?? []).find((node: GraphNode) =>
        definitionForNode(node, triggerType).needsSetup(node.data ?? {}, { triggerConfig: null })
      );
      if (unfinished) persistSelectedNodeId(created.id, unfinished.id);
      navigate(`/dashboard/form/${formId}/builder/automations/${created.id}`);
    } catch (error: unknown) {
      setCreatingId(null);
      toastError(t('toasts.createErrorTitle'), error instanceof Error ? error.message : String(error));
    }
  };

  const renderGroup = (title: string, items: AutomationStart[]) => (
    <section key={title} aria-label={title} className="space-y-2">
      <h2 className="text-sm font-semibold text-primary">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => void start(item)}
            disabled={creatingId !== null}
            aria-busy={creatingId === item.id}
            data-testid={`automation-start-${item.id}`}
            className="flex min-h-[72px] items-start gap-3 rounded-xl bg-white p-4 text-left transition-colors hover:bg-[var(--tf-faint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:bg-card"
            style={{ border: '1px solid var(--tf-border-medium)' }}
          >
            <StepIcon definition={item.look} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-primary">{item.name}</span>
              <span className="block text-xs text-muted-foreground">
                {creatingId === item.id ? t('gallery.creating') : item.description}
              </span>
            </span>
            {creatingId === item.id && <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />}
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-7" data-testid="automation-gallery">
      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-2 gap-1.5 text-muted-foreground" onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('gallery.back')}
        </Button>
        <h1 className="text-lg font-semibold text-primary">{t('gallery.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('gallery.description')}</p>
      </div>
      {byOutcome.map(({ group, items }) => renderGroup(t(`steps.groups.${group}`), items))}
      {renderGroup(t('gallery.flows.title'), flows)}
      {renderGroup(t('gallery.empty.title'), empty)}
    </div>
  );
};
