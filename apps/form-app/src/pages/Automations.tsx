import React, { useState } from 'react';
import { FormNotFoundState } from '../components/FormNotFoundState';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { useTranslation } from '../hooks/useTranslation';
import { useFillableFields } from '../hooks/useFillableFields';
import { useLiveFormSchema } from '../hooks/useLiveFormSchema';
import { Button, LoadingSpinner, EmptyState } from '@dculus/ui';
import { GET_FORM_BY_ID } from '../graphql/queries';
import { GET_FORM_AUTOMATIONS } from '../graphql/automations';
import { Plus, Workflow } from 'lucide-react';
import { AutomationCard, type Automation } from '../components/automations/AutomationCard';
import { AUTOMATION_FILTERS, filterAutomations, type AutomationFilter } from '../components/automations/automationFilters';
import { BackfillOffer } from '../components/automations/sheets/BackfillOffer';
import { NewAutomationGallery } from '../components/automations/NewAutomationGallery';
import { useCreateStepContext } from '../components/automations/catalog/useStepContext';
import { FormPermissionProvider, type PermissionLevel } from '../contexts/FormPermissionContext';
import { useFormPermissions } from '../hooks/useFormPermissions';

const AutomationsContent: React.FC<{ form: any; automations: Automation[] }> = ({ form, automations }) => {
  const { t } = useTranslation('automations');
  const { canEdit } = useFormPermissions();
  // In the URL so the browser's Back button returns from the gallery to the list.
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<AutomationFilter>('all');
  // Kept here because the row can leave the current filter the moment it is turned on.
  const [turnedOn, setTurnedOn] = useState<{ id: string; name: string } | null>(null);

  const formSchema = useLiveFormSchema(form);
  const createContext = useCreateStepContext(form.title, useFillableFields(formSchema), formSchema);

  if (canEdit && searchParams.has('new')) {
    return (
      <NewAutomationGallery
        formId={form.id}
        existingNames={automations.map((a) => a.name)}
        onBack={() => setSearchParams({}, { replace: true })}
      />
    );
  }

  const openGallery = () => setSearchParams({ new: '1' });
  const visible = filterAutomations(automations, filter);

  return (
    <div className="space-y-5 max-w-3xl mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-primary">{t('header.title')}</h1>
          <p className="text-sm mt-1 text-muted-foreground">{t('header.description')}</p>
        </div>
        {canEdit && automations.length > 0 && (
          <Button onClick={openGallery} data-testid="create-automation-button">
            <Plus className="mr-1.5 h-4 w-4" />
            {t('header.createButton')}
          </Button>
        )}
      </div>

      {!canEdit && (
        <p className="text-xs text-muted-foreground" data-testid="automations-readonly-notice">
          {t('readOnlyNotice')}
        </p>
      )}

      {automations.length === 0 ? (
        <EmptyState
          icon={<Workflow className="h-6 w-6" style={{ color: '#3949ab' }} />}
          title={t('emptyState.title')}
          description={t('emptyState.description')}
          action={
            canEdit ? (
              <Button onClick={openGallery} data-testid="create-automation-empty-button">
                <Plus className="mr-1.5 h-4 w-4" />
                {t('emptyState.createButton')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {turnedOn && (
            <BackfillOffer
              key={turnedOn.id}
              automationId={turnedOn.id}
              name={turnedOn.name}
              onClose={() => setTurnedOn(null)}
            />
          )}
          <div role="group" aria-label={t('filters.label')} className="flex flex-wrap gap-2">
            {AUTOMATION_FILTERS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={filter === option}
                onClick={() => setFilter(option)}
                data-testid={`automation-filter-${option}`}
                className="h-9 rounded-full px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                  color: 'var(--tf-dark)',
                  border: `1px solid ${filter === option ? 'var(--tf-dark)' : 'var(--tf-border-medium)'}`,
                  backgroundColor: filter === option ? 'var(--tf-tab-bg)' : undefined,
                }}
              >
                {t(`filters.${option}`)} {filterAutomations(automations, option).length}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t('filters.empty')}</p>
          ) : (
            <ul
              className="rounded-xl bg-white dark:bg-card overflow-hidden"
              style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}
            >
              {visible.map((automation, i) => (
                <li
                  key={automation.id}
                  style={{ borderTop: i > 0 ? '1px solid var(--tf-border-light)' : undefined }}
                >
                  <AutomationCard
                    automation={automation}
                    createContext={createContext}
                    onTurnedOn={() => setTurnedOn({ id: automation.id, name: automation.name })}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

const Automations: React.FC = () => {
  const { formId } = useParams<{ formId: string }>();

  const { data: formData, loading: formLoading, error: formError } = useQuery(GET_FORM_BY_ID, {
    variables: { id: formId },
    skip: !formId,
  });

  const { data: automationsData, loading: automationsLoading } = useQuery(GET_FORM_AUTOMATIONS, {
    variables: { formId },
    skip: !formId,
    fetchPolicy: 'cache-and-network',
  });

  if (formLoading) {
    return (
      <div className="flex justify-center items-center h-full">
        <LoadingSpinner fullScreen={false} />
      </div>
    );
  }

  if (formError || !formData?.form) {
    return (
      <div className="h-full overflow-y-auto p-8">
        <FormNotFoundState />
      </div>
    );
  }

  const form = formData.form;
  const userPermission = (form.userPermission as PermissionLevel) || 'VIEWER';
  const automations: Automation[] = automationsData?.formAutomations || [];

  return (
    <div className="h-full overflow-y-auto bg-gray-50 dark:bg-gray-950 px-4 pt-8 pb-28">
      <FormPermissionProvider userPermission={userPermission}>
        {automationsLoading && !automationsData ? (
          <div className="flex justify-center items-center py-16">
            <LoadingSpinner fullScreen={false} />
          </div>
        ) : (
          <AutomationsContent form={form} automations={automations} />
        )}
      </FormPermissionProvider>
    </div>
  );
};

export default Automations;
