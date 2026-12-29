import React from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@apollo/client/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@dculus/ui';
import { ExternalLink } from 'lucide-react';
import { GET_FORM_AUTOMATIONS } from '../../graphql/automations';
import { useCreateAutomation } from '../../hooks/useCreateAutomation';
import { useTranslation } from '../../hooks/useTranslation';
import { persistSelectedNodeId } from '../automations/builder/draftStorage';
import { useStepStates } from '../automations/sheets/useStepStates';
import { getStepDefinition, stepName } from '../automations/catalog';
import { GoogleSheetsIcon, MicrosoftExcelIcon } from './SheetsBrandIcons';

export type SheetType = 'google-sheets' | 'microsoft-sheets';

const LOOKS = {
  'google-sheets': { key: 'googleSheets', Icon: GoogleSheetsIcon },
  'microsoft-sheets': { key: 'microsoftExcel', Icon: MicrosoftExcelIcon },
} as const;

interface SheetStep {
  automationId: string;
  /** The automation's name, numbered when it has several of these steps. */
  label: string;
  nodeId: string;
}

interface SheetGraph {
  nodes?: { id: string; type: string; data?: { actionType?: string } }[];
}

export interface SheetAutomation {
  id: string;
  name: string;
  status: string;
  graph?: SheetGraph | null;
  draftGraph?: SheetGraph | null;
}

/**
 * Every step of this form's automations that writes to this kind of spreadsheet. A published step
 * keeps writing until its removal is published too, so the draft alone is not enough.
 */
export function findSheetSteps(automations: readonly SheetAutomation[], type: SheetType): SheetStep[] {
  return automations.flatMap(({ id, name, status, graph, draftGraph }) => {
    const isLive = !draftGraph || status !== 'DRAFT';
    const nodes = [...(draftGraph?.nodes ?? []), ...(isLive ? (graph?.nodes ?? []) : [])];
    const nodeIds = nodes.filter((n) => n.type === 'action' && n.data?.actionType === type).map((n) => n.id);
    return [...new Set(nodeIds)].map((nodeId, index, all) => ({
      automationId: id,
      label: all.length > 1 ? `${name} (${index + 1})` : name,
      nodeId,
    }));
  });
}

/** The step's file once there is one; opening the step itself until then. */
function useSheetStep(formId: string, step: SheetStep | undefined) {
  const navigate = useNavigate();
  const { states, isReady, loading } = useStepStates(step?.automationId);
  const openStep = () => {
    if (!step) return;
    persistSelectedNodeId(step.automationId, step.nodeId);
    void navigate(`/dashboard/form/${formId}/builder/automations/${step.automationId}`);
  };
  return {
    fileUrl: states.find((s) => s.nodeId === step?.nodeId)?.fileUrl ?? null,
    isLoading: !!step && loading && !isReady,
    openStep,
  };
}

const SheetStepItem: React.FC<{ formId: string; step: SheetStep }> = ({ formId, step }) => {
  const { fileUrl, isLoading, openStep } = useSheetStep(formId, step);
  if (!fileUrl) {
    return (
      <DropdownMenuItem onClick={openStep} disabled={isLoading}>
        <span className="break-words">{step.label}</span>
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuItem asChild>
      <a href={fileUrl} target="_blank" rel="noopener noreferrer">
        <span className="min-w-0 flex-1 break-words">{step.label}</span>
        <ExternalLink aria-hidden="true" className="ml-2 h-3.5 w-3.5 shrink-0" />
      </a>
    </DropdownMenuItem>
  );
};

interface SheetSyncButtonProps {
  type: SheetType;
  formId: string;
  canEdit: boolean;
}

/** Takes the user to the spreadsheet their responses go to, or sets one up. */
export const SheetSyncButton: React.FC<SheetSyncButtonProps> = ({ type, formId, canEdit }) => {
  const { t } = useTranslation('responses');
  const { t: tAutomations } = useTranslation('automations');
  const { data } = useQuery(GET_FORM_AUTOMATIONS, { variables: { formId }, fetchPolicy: 'cache-and-network' });
  const { create, creatingId } = useCreateAutomation(formId);
  const steps = findSheetSteps(data?.formAutomations ?? [], type);
  const only = steps.length === 1 ? steps[0] : undefined;
  const { fileUrl, isLoading, openStep } = useSheetStep(formId, only);

  // A viewer has nothing to open here, and cannot set one up.
  if (data && steps.length === 0 && !canEdit) return null;

  const { key, Icon } = LOOKS[type];
  const title = t(`toolbar.sync.${key}.title`);
  const icon = <Icon className="h-6 w-6" />;
  const buttonProps = {
    variant: 'outline' as const,
    className: 'h-9 w-9 p-0 shrink-0',
    'aria-label': title,
    'data-testid': `sync-${type}`,
  };

  if (steps.length > 1) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button {...buttonProps} title={`${title}. ${t('toolbar.sync.manyHint')}`}>
            {icon}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-xs">
          {steps.map((step) => (
            <SheetStepItem key={`${step.automationId}:${step.nodeId}`} formId={formId} step={step} />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const handleClick = () => {
    if (only) return openStep();
    const definition = getStepDefinition(type)!;
    return void create(
      {
        id: type,
        template: definition.startTemplate,
        triggerType: 'form.submitted',
        defaultName: stepName(definition, tAutomations),
      },
      data.formAutomations.map((automation: any) => automation.name)
    );
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {fileUrl ? (
          <Button asChild {...buttonProps}>
            <a href={fileUrl} target="_blank" rel="noopener noreferrer">
              {icon}
            </a>
          </Button>
        ) : (
          // Until the list is here, an existing automation would look like none and be created twice.
          <Button {...buttonProps} onClick={handleClick} disabled={!data || isLoading || creatingId !== null}>
            {icon}
          </Button>
        )}
      </TooltipTrigger>
      <TooltipContent className="max-w-xs space-y-1">
        <p className="font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{t(`toolbar.sync.${key}.description`)}</p>
        <p className="text-xs text-muted-foreground">
          {t(`toolbar.sync.${fileUrl ? 'openHint' : only ? 'stepHint' : 'newHint'}`)}
        </p>
      </TooltipContent>
    </Tooltip>
  );
};
