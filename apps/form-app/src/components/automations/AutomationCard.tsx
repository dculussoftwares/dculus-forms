import React, { useState } from 'react';
import { Link } from 'react-router';
import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  Button,
  Input,
  toastSuccess,
  toastError,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Label,
  Switch,
} from '@dculus/ui';
import { MoreVertical, Trash2, PencilLine, Loader2, History, AlertTriangle, Copy, Rocket, Undo2 } from 'lucide-react';
import {
  UPDATE_AUTOMATION,
  SET_AUTOMATION_STATUS,
  DELETE_AUTOMATION,
  DUPLICATE_AUTOMATION,
  PUBLISH_AUTOMATION,
  DISCARD_AUTOMATION_DRAFT,
  GET_FORM_AUTOMATIONS,
} from '../../graphql/automations';
import { useTranslation } from '../../hooks/useTranslation';
import { useFormPermissions } from '../../hooks/useFormPermissions';
import { definitionForNode, graphDeliversOffPlatform, type StepContext } from './catalog';
import { describeAutomation } from './catalog/sentence';
import type { GraphEdge, GraphNode } from './builder/graphPath';
import { StepIcon } from './builder/StepIcon';
import { needsAttention } from './automationFilters';
import { extractValidationErrors } from './builder/validation';
import { formatRelativeTime } from './relativeTime';

interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Automation {
  id: string;
  formId: string;
  name: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED';
  triggerType: string;
  triggerConfig?: Record<string, any> | null;
  graph?: Graph | null;
  /** Withheld from viewers. */
  draftGraph?: Graph | null;
  draftTriggerConfig?: Record<string, any> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Outcome of the most recent run — null until this automation has run at all. */
  lastRunStatus?: string | null;
  lastRunAt?: string | null;
  consecutiveFailureCount?: number;
  /** Autosaved edits that are not live yet. */
  hasUnpublishedChanges?: boolean;
  draftRevision?: number;
  draftUpdatedAt?: string | null;
  draftUpdatedBy?: { id: string; name: string } | null;
  draftIssueCount?: number;
  publishedAt?: string | null;
}

interface AutomationCardProps {
  automation: Automation;
  createContext: (triggerConfig: Record<string, any> | null, hasDigest: boolean) => StepContext;
  onTurnedOn?: () => void;
}

export const AutomationCard: React.FC<AutomationCardProps> = ({ automation, createContext, onTurnedOn }) => {
  const { t, locale } = useTranslation('automations');
  const { canEdit, userPermission } = useFormPermissions();

  const [isTogglingStatus, setIsTogglingStatus] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [renameValue, setRenameValue] = useState(automation.name);
  const [isRenaming, setIsRenaming] = useState(false);

  const refetchQueries = [{ query: GET_FORM_AUTOMATIONS, variables: { formId: automation.formId } }];

  const [updateAutomation] = useMutation(UPDATE_AUTOMATION);
  const [setAutomationStatus] = useMutation(SET_AUTOMATION_STATUS);
  const [deleteAutomation] = useMutation(DELETE_AUTOMATION);
  const [duplicateAutomation] = useMutation(DUPLICATE_AUTOMATION);
  const [publishAutomation] = useMutation(PUBLISH_AUTOMATION);
  const [discardAutomationDraft] = useMutation(DISCARD_AUTOMATION_DRAFT);
  const client = useApolloClient();
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

  const isNeverPublished = automation.status === 'DRAFT';
  // A never-published automation has no live version to differ from, so "unpublished changes"
  // only means something once it has been activated at least once.
  const hasUnpublished = !!automation.hasUnpublishedChanges && !isNeverPublished;

  // A draft has nothing live yet, so its sentence describes what it would do.
  const shownGraph = (isNeverPublished && automation.draftGraph) || automation.graph;
  const shownConfig = (isNeverPublished && automation.draftTriggerConfig) || automation.triggerConfig;
  const sentence = describeAutomation(
    shownGraph,
    automation.triggerType,
    createContext(shownConfig ?? null, !!shownGraph?.nodes?.some((n) => n.type === 'digest'))
  );
  const mainNode = shownGraph?.nodes?.find((n) => n.type === 'action') ?? { id: '', type: 'trigger' };

  // The server refuses these for editors; say so up front instead of failing on click.
  const isOwner = userPermission === 'OWNER';
  const isOn = automation.status === 'ACTIVE';
  const needsOwnerToTurnOn = canEdit && !isOwner && !isOn && graphDeliversOffPlatform(shownGraph);
  const needsOwnerToPublish = !isOwner && graphDeliversOffPlatform(automation.draftGraph ?? automation.graph);

  const builderPath = `/dashboard/form/${automation.formId}/builder/automations/${automation.id}`;
  const runsPath = `${builderPath}/runs`;

  const handlePublish = async (activate: boolean) => {
    setIsPublishing(true);
    try {
      const result = await publishAutomation({
        variables: { id: automation.id, baseRevision: automation.draftRevision ?? 0, activate },
        refetchQueries,
      });
      if (result.error) throw result.error;
      const version = result.data?.publishAutomation?.version ?? automation.version;
      toastSuccess(
        activate ? t('toasts.activatedTitle') : t('builder.header.publishedToastTitle', { values: { version } }),
        activate
          ? t('toasts.activatedMessage', { values: { name: automation.name } })
          : t('builder.header.publishedToastMessage')
      );
      if (activate) onTurnedOn?.();
    } catch (error: any) {
      // The list can be stale (another editor saved/published since it loaded) — pull a fresh one
      // so the next attempt uses the current draft revision instead of failing identically.
      void client.refetchQueries({ include: [GET_FORM_AUTOMATIONS] });
      const issues = extractValidationErrors(error);
      toastError(
        t('builder.header.publishErrorTitle'),
        issues ? t('card.actions.fixIssuesToActivate', { values: { count: issues.length } }) : error.message
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDiscard = async () => {
    setShowDiscardDialog(false);
    setIsDiscarding(true);
    try {
      const result = await discardAutomationDraft({ variables: { id: automation.id }, refetchQueries });
      if (result.error) throw result.error;
      toastSuccess(t('builder.header.discardedToastTitle'), t('builder.header.discardedToastMessage'));
    } catch (error: any) {
      void client.refetchQueries({ include: [GET_FORM_AUTOMATIONS] });
      toastError(t('builder.header.discardErrorTitle'), error.message);
    } finally {
      setIsDiscarding(false);
    }
  };

  const handleToggleStatus = async () => {
    const nextStatus = automation.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setIsTogglingStatus(true);
    try {
      const result = await setAutomationStatus({ variables: { id: automation.id, status: nextStatus }, refetchQueries });
      // Apollo Client v4's mutate() resolves (doesn't reject) on GraphQL-level errors, so a
      // failed activation (e.g. an invalid graph) must be read off the result.
      if (result.error) throw result.error;
      toastSuccess(
        nextStatus === 'ACTIVE' ? t('toasts.activatedTitle') : t('toasts.pausedTitle'),
        nextStatus === 'ACTIVE'
          ? t('toasts.activatedMessage', { values: { name: automation.name } })
          : t('toasts.pausedMessage', { values: { name: automation.name } })
      );
      if (nextStatus === 'ACTIVE') onTurnedOn?.();
    } catch (error: any) {
      toastError(t('toasts.statusErrorTitle'), error.message);
    } finally {
      setIsTogglingStatus(false);
    }
  };

  const handleDuplicate = async () => {
    setIsDuplicating(true);
    try {
      const { data, error } = await duplicateAutomation({ variables: { id: automation.id }, refetchQueries });
      if (error) throw error;
      toastSuccess(
        t('toasts.duplicatedTitle'),
        // Apollo can resolve with `data` undefined (a partial GraphQL error, say). Reading through
        // it unguarded would throw inside the try and show the "couldn't duplicate" toast over a
        // copy that was in fact created.
        t('toasts.duplicatedMessage', {
          values: { name: data?.duplicateAutomation?.name ?? automation.name },
        })
      );
    } catch (error: any) {
      toastError(t('toasts.duplicateErrorTitle'), error.message);
    } finally {
      setIsDuplicating(false);
    }
  };

  const handleRenameConfirm = async () => {
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === automation.name) {
      setShowRenameDialog(false);
      return;
    }
    setIsRenaming(true);
    try {
      const result = await updateAutomation({ variables: { id: automation.id, name: trimmed }, refetchQueries });
      if (result.error) throw result.error;
      toastSuccess(t('toasts.renamedTitle'), t('toasts.renamedMessage', { values: { name: trimmed } }));
      setShowRenameDialog(false);
    } catch (error: any) {
      toastError(t('toasts.renameErrorTitle'), error.message);
    } finally {
      setIsRenaming(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setShowDeleteDialog(false);
    setIsDeleting(true);
    try {
      const result = await deleteAutomation({ variables: { id: automation.id }, refetchQueries });
      if (result.error) throw result.error;
      toastSuccess(t('toasts.deletedTitle'), t('toasts.deletedMessage', { values: { name: automation.name } }));
    } catch (error: any) {
      toastError(t('toasts.deleteErrorTitle'), error.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const failures = automation.consecutiveFailureCount ?? 0;
  const attention = !needsAttention(automation)
    ? null
    : failures >= 1
      ? t('card.health.failing', { values: { count: failures } })
      : t('card.health.partial');

  const lastRun = automation.lastRunAt
    ? t('card.health.lastRun', {
        values: {
          time: formatRelativeTime(automation.lastRunAt, locale),
          status: t(`runs.statuses.${automation.lastRunStatus}`, { defaultValue: automation.lastRunStatus ?? '' }),
        },
      })
    : t('card.health.neverRun');
  const stateLine = automation.status === 'PAUSED' ? t('card.health.pausedNote') : isNeverPublished ? null : lastRun;

  const editedLabel =
    hasUnpublished && automation.draftUpdatedAt
      ? t('card.meta.publishedEdited', {
          values: {
            version: automation.version,
            time: formatRelativeTime(automation.draftUpdatedAt, locale),
            name: automation.draftUpdatedBy?.name ?? t('card.meta.unknownEditor'),
          },
        })
      : undefined;

  const isSwitching = isTogglingStatus || isPublishing;

  return (
    <>
      <div
        className="relative flex items-start gap-3 px-4 py-4 transition-colors hover:bg-[rgba(87,84,91,0.03)] sm:gap-4 sm:px-5"
        data-testid="automation-row"
      >
        <StepIcon definition={definitionForNode(mainNode, automation.triggerType)} size="lg" />

        <div className="flex-1 min-w-0 space-y-0.5">
          {/* The link covers the whole row; the controls to its right sit above it. */}
          <Link
            to={builderPath}
            className="block break-words text-sm font-medium text-primary after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            {sentence}
          </Link>
          <p className="text-xs text-muted-foreground break-words">
            {automation.name}
            {stateLine && ` · ${stateLine}`}
          </p>

          {attention && (
            <p
              className="text-xs flex flex-wrap items-center gap-x-1.5"
              style={{ color: failures >= 1 ? 'var(--tf-error)' : '#7a5c0f' }}
            >
              <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
              {attention}
              <Link to={runsPath} className="relative z-10 underline underline-offset-2">
                {t('card.health.seeRuns')}
              </Link>
            </p>
          )}
          {hasUnpublished && (
            <p
              className="text-xs"
              style={{ color: '#7a5c0f' }}
              title={editedLabel}
              data-testid="automation-unpublished-chip"
            >
              {t('builder.header.unpublishedChip')}
              {automation.status === 'PAUSED' &&
                `. ${t('card.actions.resumeVersionHint', { values: { version: automation.version } })}`}
            </p>
          )}
          {needsOwnerToTurnOn && (
            <p id={`ask-owner-${automation.id}`} className="text-xs text-muted-foreground">
              {t('card.askOwner')}
            </p>
          )}
        </div>

        <div className="relative z-10 shrink-0 flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">{t(`statuses.${automation.status}`)}</span>
          {canEdit && (
            <Switch
              checked={isOn}
              disabled={isSwitching || needsOwnerToTurnOn}
              onCheckedChange={() => void (isNeverPublished ? handlePublish(true) : handleToggleStatus())}
              aria-label={t('card.switchLabel', { values: { name: automation.name } })}
              aria-describedby={needsOwnerToTurnOn ? `ask-owner-${automation.id}` : undefined}
              data-testid="automation-switch"
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="h-9 w-9 flex items-center justify-center rounded-lg p-0"
                aria-label={t('card.actions.menu', { values: { name: automation.name } })}
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem asChild>
                <Link to={runsPath}>
                  <History className="mr-2 h-4 w-4" />
                  {t('card.actions.runHistory')}
                </Link>
              </DropdownMenuItem>
              {canEdit && (
                <>
                  <DropdownMenuSeparator />
                  {hasUnpublished && (
                    <>
                      <DropdownMenuItem
                        onClick={() => void handlePublish(false)}
                        disabled={isPublishing || needsOwnerToPublish || (automation.draftIssueCount ?? 0) > 0}
                      >
                        <Rocket className="mr-2 h-4 w-4" />
                        {needsOwnerToPublish ? t('card.askOwnerPublish') : t('card.actions.publish')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setShowDiscardDialog(true)} disabled={isDiscarding}>
                        <Undo2 className="mr-2 h-4 w-4" />
                        {t('card.actions.discard')}
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuItem
                    onClick={() => {
                      setRenameValue(automation.name);
                      setShowRenameDialog(true);
                    }}
                  >
                    <PencilLine className="mr-2 h-4 w-4" />
                    {t('card.actions.rename')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void handleDuplicate()} disabled={isDuplicating}>
                    {isDuplicating ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Copy className="mr-2 h-4 w-4" />
                    )}
                    {t('card.actions.duplicate')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setShowDeleteDialog(true)}
                    disabled={isDeleting}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    {t('card.actions.delete')}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Rename dialog */}
      <Dialog open={showRenameDialog} onOpenChange={setShowRenameDialog}>
        <DialogContent onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{t('renameDialog.title')}</DialogTitle>
            <DialogDescription>{t('renameDialog.description')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="automation-rename-input">{t('renameDialog.nameLabel')}</Label>
            <Input
              id="automation-rename-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter') handleRenameConfirm(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRenameDialog(false)}>
              {t('renameDialog.cancel')}
            </Button>
            <Button onClick={handleRenameConfirm} disabled={isRenaming || !renameValue.trim()}>
              {isRenaming ? t('renameDialog.saving') : t('renameDialog.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discard unpublished changes — the draft is the only copy, so confirm like Delete does */}
      <AlertDialog open={showDiscardDialog} onOpenChange={setShowDiscardDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('builder.discardDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('builder.discardDialog.description', { values: { version: automation.version } })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowDiscardDialog(false)}>{t('builder.discardDialog.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDiscard} variant="destructive">
              {t('builder.discardDialog.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('deleteDialog.description', { values: { name: automation.name } })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowDeleteDialog(false)}>
              {t('deleteDialog.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm} variant="destructive">
              {t('deleteDialog.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
