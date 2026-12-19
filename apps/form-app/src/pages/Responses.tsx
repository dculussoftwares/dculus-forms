import React, { useEffect, useMemo, useState } from 'react';
import { FormNotFoundState } from '../components/FormNotFoundState';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useMutation } from '@apollo/client/react';
import type { ColumnDef } from '@tanstack/react-table';
import { CombinedGraphQLErrors } from '@apollo/client';
import { useTranslation } from '../hooks/useTranslation';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  LoadingSpinner,
  EmptyState,
  ToggleGroup,
  ToggleGroupItem,
  toastSuccess,
  toastError,
} from '@dculus/ui';
import { MainLayout } from '../components/MainLayout';
import { FilterModal, buildMetaFilterFields } from '../components/Filters';
import { QuizResultsDialog } from '../plugins/quiz/ResultsDialog';
import { ResponsesToolbar } from '../components/Responses/ResponsesToolbar';
import { ResponsesTable } from '../components/Responses/ResponsesTable';
import { PrimaryColumnHeader } from '../components/Responses/PrimaryColumnHeader';
import { ResponseDetailPanel } from '../components/Responses/ResponseDetailPanel';
import { GradeDetailDrawer } from '../components/Responses/GradeDetailDrawer';
import { useResponsesState } from '../hooks/useResponsesState';
import { useResponseFileExport } from '../hooks/useResponseFileExport';
import { ResponseFilesView } from '../components/Responses/files/ResponseFilesView';
import { ResponseFileExportProgress } from '../components/Responses/files/ResponseFileExportProgress';
import { createResponsesColumns } from '../utils/createResponsesColumns';
import { buildFieldDisplayLabels } from '../utils/responseFieldLabels';
import { GET_ANSWERED_FIELD_IDS, GET_FORM_BY_ID, GET_FORM_RESPONSES, GET_FORM_TAGS, GET_RESPONSE_BY_ID } from '../graphql/queries';
import { GET_FORM_PLUGINS } from '../graphql/plugins';
import { GET_PDF_GENERATORS } from '../graphql/pdfGenerators';
import {
  DELETE_RESPONSE,
  DELETE_PREVIEW_RESPONSES,
  GENERATE_FAKE_RESPONSES,
  DELETE_AI_GENERATED_RESPONSES,
} from '../graphql/mutations';
import { deserializeFormSchema, FieldType, FillableFormField, FormResponse, FormSchema } from '@dculus/types';
import { AlertCircle, FileDown, FileSpreadsheet, FileText, FolderOpen, RotateCcw, Send, Table2, Trash2, X } from 'lucide-react';

// Mirrors MAX_FAKE_RESPONSES_PER_REQUEST in the backend's fakeResponseService.ts.
const MAX_FAKE_RESPONSES = 10;

interface BulkActionBarProps {
  selectedCount: number;
  onDelete: () => void;
  onExportExcel: () => void;
  onExportCsv: () => void;
  onClear: () => void;
  isDeleting: boolean;
  isExporting: boolean;
  // Native Quiz — only shown when the form's gradeRelease is 'afterReview'
  onRelease?: () => void;
  isReleasing?: boolean;
  // Respondent files as a ZIP — only for forms with file uploads, editors and owners
  onDownloadFiles?: () => void;
  isDownloadingFiles?: boolean;
  t: (key: string, options?: { values?: Record<string, string | number> }) => string;
}

const BulkActionBar: React.FC<BulkActionBarProps> = ({
  selectedCount,
  onDelete,
  onExportExcel,
  onExportCsv,
  onClear,
  isDeleting,
  isExporting,
  onRelease,
  isReleasing,
  onDownloadFiles,
  isDownloadingFiles,
  t,
}) => (
  <div
    className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 text-sm font-medium"
    style={{ background: 'var(--tf-green-bg)', borderBottom: '1px solid var(--tf-green-bg-md)' }}
  >
    <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--tf-green)' }}>
      {t('toolbar.bulkActions.selected', { values: { count: selectedCount } })}
    </span>
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2.5 text-xs gap-1.5 border-red-200 text-red-600 hover:bg-red-50"
        onClick={onDelete}
        disabled={isDeleting}
      >
        <Trash2 className="h-3 w-3" />
        {isDeleting ? t('toolbar.bulkActions.deleting') : t('toolbar.bulkActions.delete')}
      </Button>
      {onRelease && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={onRelease}
          disabled={isReleasing}
        >
          <Send className="h-3 w-3" />
          {isReleasing ? t('toolbar.bulkActions.releasing') : t('toolbar.bulkActions.release')}
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2.5 text-xs gap-1.5"
        onClick={onExportExcel}
        disabled={isExporting}
      >
        <FileSpreadsheet className="h-3 w-3" />
        {t('toolbar.export.excel')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2.5 text-xs gap-1.5"
        onClick={onExportCsv}
        disabled={isExporting}
      >
        <FileText className="h-3 w-3" />
        {t('toolbar.export.csv')}
      </Button>
      {onDownloadFiles && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={onDownloadFiles}
          disabled={isDownloadingFiles}
        >
          <FileDown className="h-3 w-3" />
          {t('toolbar.bulkActions.downloadFiles')}
        </Button>
      )}
    </div>
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6 ml-auto"
      onClick={onClear}
    >
      <X className="h-3.5 w-3.5" />
    </Button>
  </div>
);

const Responses: React.FC = () => {
  const { formId, id } = useParams<{ formId?: string; id?: string }>();
  const navigate = useNavigate();
  const { t, locale } = useTranslation('responses');

  const actualFormId = formId || id;
  const responsesState = useResponsesState({ formId: actualFormId });

  // Clicking several sort headers in quick succession should issue one request for the final
  // sort, not one per click (each server-side field sort scans every response). Page, page
  // size and filter changes still go through immediately.
  const [querySort, setQuerySort] = useState({ sortBy: responsesState.sortBy, sortOrder: responsesState.sortOrder });
  useEffect(() => {
    const handle = setTimeout(
      () => setQuerySort({ sortBy: responsesState.sortBy, sortOrder: responsesState.sortOrder }),
      150
    );
    return () => clearTimeout(handle);
  }, [responsesState.sortBy, responsesState.sortOrder]);

  // cache-and-network: the builder edits the form schema over Y.js and never writes it
  // back to this Apollo cache entry, so a cache-first read would show the schema as it
  // was when the builder first loaded (stale column headers after navigating here).
  const { data: formData, loading: formLoading, error: formError } = useQuery(GET_FORM_BY_ID, {
    variables: { id: actualFormId },
    skip: !actualFormId,
    fetchPolicy: 'cache-and-network',
  });

  // Native Quiz (epic #289, Story 11): additive guarantee — quizEnabled stays
  // false for every non-quiz form (and before formData has loaded), so
  // GET_FORM_RESPONSES's `responseGrade @include(if: $quizEnabled)` field is
  // never sent to the server and fires zero extra work.
  const quizEnabled = !!formData?.form?.settings?.quiz?.enabled;

  // Deep-link support: open a specific response's detail panel via ?responseId=
  // (used by the automation run history trigger link).
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedResponseId = searchParams.get('responseId');
  const view: 'table' | 'files' = searchParams.get('view') === 'files' ? 'files' : 'table';
  const setView = (next: 'table' | 'files') => {
    const params = new URLSearchParams(searchParams);
    if (next === 'files') params.set('view', 'files');
    else params.delete('view');
    setSearchParams(params, { replace: true });
  };
  const fileExport = useResponseFileExport(actualFormId);
  const [hiddenExportId, setHiddenExportId] = useState<string | null>(null);
  const { data: linkedResponseData, loading: linkedResponseLoading } = useQuery(GET_RESPONSE_BY_ID, {
    variables: { id: linkedResponseId },
    skip: !actualFormId || !linkedResponseId,
  });
  useEffect(() => {
    if (!actualFormId || !linkedResponseId || linkedResponseLoading) return;
    // Only open the panel when the response actually belongs to this form — guards against
    // a stale/foreign responseId opening a response from an unrelated form's context.
    const response = linkedResponseData?.response;
    if (response && response.formId === actualFormId) {
      responsesState.openDetailPanel(response);
    }
    // Clear the param once the lookup has settled either way (found, not found, or the
    // response belongs to a different form) so it never gets retried on reload with no feedback.
    const next = new URLSearchParams(searchParams);
    next.delete('responseId');
    setSearchParams(next, { replace: true });
  }, [actualFormId, linkedResponseId, linkedResponseLoading, linkedResponseData]);

  const { fillableFields, deletedFieldIds, hasFileUploadFields, deserializedSchema } = useMemo(() => {
    const fields: FillableFormField[] = [];
    const deletedIds: string[] = [];
    let hasFileFields = false;
    let formSchema: FormSchema | null = null;
    if (formData?.form?.formSchema) {
      formSchema = deserializeFormSchema(formData.form.formSchema);
      formSchema.pages.forEach((page) => {
        page.fields.forEach((field) => {
          if (!(field instanceof FillableFormField)) return;
          if (field.type === FieldType.FILE_UPLOAD_FIELD || field.type === FieldType.SIGNATURE_FIELD) hasFileFields = true;
          if (field.deleted) deletedIds.push(field.id);
          else fields.push(field);
        });
      });
    }
    return {
      fillableFields: fields,
      deletedFieldIds: deletedIds,
      hasFileUploadFields: hasFileFields,
      deserializedSchema: formSchema,
    };
  }, [formData]);

  // Deleted fields only keep a column when some response (on any page) answered them.
  const {
    data: answeredFieldIdsData,
    loading: answeredFieldIdsLoading,
    refetch: refetchAnsweredFieldIds,
  } = useQuery(GET_ANSWERED_FIELD_IDS, {
    variables: { formId: actualFormId, fieldIds: deletedFieldIds },
    skip: !actualFormId || deletedFieldIds.length === 0,
    fetchPolicy: 'cache-and-network',
  });
  const answeredDeletedFieldIds = useMemo<ReadonlySet<string> | undefined>(() => {
    if (deletedFieldIds.length === 0) return new Set();
    const ids: string[] | undefined = answeredFieldIdsData?.answeredFieldIds;
    return ids ? new Set(ids) : undefined;
  }, [deletedFieldIds, answeredFieldIdsData]);

  const handleBulkDelete = async () => {
    if (!actualFormId) return;
    try {
      const deletedIds = new Set(responsesState.selectedResponseIds);
      await responsesState.handleBulkDelete(actualFormId);
      if (responsesState.detailPanelResponse && deletedIds.has(responsesState.detailPanelResponse.id)) {
        responsesState.closeDetailPanel();
      }
      if (deletedFieldIds.length > 0) void refetchAnsweredFieldIds();
      toastSuccess(t('toolbar.bulkActions.deleteSuccess'));
    } catch {
      toastError(t('toolbar.bulkActions.deleteError'));
    }
  };

  const handleBulkRelease = async () => {
    if (!actualFormId) return;
    try {
      const result = await responsesState.handleBulkRelease(actualFormId);
      await refetchResponses();
      if (!result) return;
      toastSuccess(
        result.skippedCount > 0
          ? t('toolbar.bulkActions.releaseSuccessWithSkipped', {
              values: { released: result.releasedCount, skipped: result.skippedCount },
            })
          : t('toolbar.bulkActions.releaseSuccess', { values: { count: result.releasedCount } })
      );
    } catch {
      toastError(t('toolbar.bulkActions.releaseError'));
    }
  };

  // Shared refetch config for every mutation that adds/removes responses —
  // keeps the paginated/filtered GET_FORM_RESPONSES view in sync.
  const responsesRefetchQueries = [
    {
      query: GET_FORM_RESPONSES,
      variables: {
        formId: actualFormId,
        page: responsesState.currentPage,
        limit: responsesState.pageSize,
        sortBy: querySort.sortBy,
        sortOrder: querySort.sortOrder,
        filters: responsesState.graphqlFilters,
        filterLogic:
          responsesState.graphqlFilters &&
          responsesState.graphqlFilters.length > 1
            ? responsesState.filterLogic
            : undefined,
        quizEnabled,
      },
    },
    // Removing responses can leave a deleted field with no answers left.
    ...(deletedFieldIds.length > 0
      ? [{ query: GET_ANSWERED_FIELD_IDS, variables: { formId: actualFormId, fieldIds: deletedFieldIds } }]
      : []),
  ];

  const [deleteResponseMutation] = useMutation(DELETE_RESPONSE, {
    refetchQueries: responsesRefetchQueries,
  });

  const [clearingPreview, setClearingPreview] = useState(false);
  const [showClearPreviewDialog, setShowClearPreviewDialog] = useState(false);
  const [clearingFakeResponses, setClearingFakeResponses] = useState(false);
  const [showClearFakeResponsesDialog, setShowClearFakeResponsesDialog] = useState(false);

  const [deletePreviewResponsesMutation] = useMutation(DELETE_PREVIEW_RESPONSES, {
    refetchQueries: responsesRefetchQueries,
  });

  const [deleteAiGeneratedResponsesMutation] = useMutation(DELETE_AI_GENERATED_RESPONSES, {
    refetchQueries: responsesRefetchQueries,
  });

  const handleDeleteResponse = async (responseId: string) => {
    try {
      await deleteResponseMutation({ variables: { id: responseId } });
      // The drawer must never keep showing a response that no longer exists
      if (responsesState.detailPanelResponse?.id === responseId) responsesState.closeDetailPanel();
      toastSuccess(t('table.actions.deleteSuccess'));
    } catch {
      toastError(t('table.actions.deleteError'));
    }
  };

  const [generateFakeResponsesMutation, { loading: isGeneratingFakeResponses }] = useMutation(
    GENERATE_FAKE_RESPONSES,
    { refetchQueries: responsesRefetchQueries }
  );

  const handleGenerateFakeResponses = async (count: number) => {
    try {
      const { data } = await generateFakeResponsesMutation({
        variables: { formId: actualFormId, count },
      });
      toastSuccess(
        t('toolbar.fakeResponses.success', {
          values: { count: data?.generateFakeResponses ?? count },
        })
      );
    } catch (error) {
      const isLimitError =
        CombinedGraphQLErrors.is(error) &&
        error.errors.some((e) => e.extensions?.code === 'AI_TOKEN_LIMIT_EXCEEDED');
      toastError(
        isLimitError
          ? t('toolbar.fakeResponses.creditLimitError')
          : t('toolbar.fakeResponses.error')
      );
    }
  };

  const { data: pluginsData, loading: pluginsLoading } = useQuery(GET_FORM_PLUGINS, {
    variables: { formId: actualFormId },
    skip: !actualFormId,
  });

  // Existing integration → open its dashboard (has "Backfill existing responses"); otherwise → setup page.
  const handleSyncTo = (pluginType: 'google-sheets' | 'microsoft-sheets') => {
    // Before the list resolves, an existing integration would look like none and open a duplicate setup.
    if (pluginsLoading || !pluginsData) return;
    const matches = (pluginsData?.formPlugins ?? []).filter((p: any) => p.type === pluginType);
    const base = `/dashboard/form/${actualFormId}/integrations`;
    if (matches.length === 0) navigate(`${base}/configure/${pluginType}`);
    else if (matches.length === 1) navigate(`${base}?open=${matches[0].id}`);
    else navigate(base);
  };

  const { data: pdfGeneratorsData } = useQuery(GET_PDF_GENERATORS, {
    variables: { formId: actualFormId },
    skip: !actualFormId,
  });
  const enabledPdfGenerators = useMemo(
    () => (pdfGeneratorsData?.pdfGenerators ?? []).filter((g: any) => g.enabled),
    [pdfGeneratorsData]
  );

  const { data: tagsData } = useQuery(GET_FORM_TAGS, {
    variables: { formId: actualFormId },
    skip: !actualFormId,
  });
  const formTags = tagsData?.formTags ?? [];
  const PREVIEW_TAG_NAME = '__preview__';
  const AI_GENERATED_TAG_NAME = '__ai_generated__';
  const userFormTags = formTags.filter(
    (t: { name: string }) => t.name !== PREVIEW_TAG_NAME && t.name !== AI_GENERATED_TAG_NAME
  );

  const quizGradeRelease = formData?.form?.settings?.quiz?.gradeRelease;
  const canReleaseGrades = quizEnabled && quizGradeRelease === 'afterReview';

  const { data: responsesData, previousData: previousResponsesData, loading: responsesLoading, error: responsesError, refetch: refetchResponses } = useQuery(GET_FORM_RESPONSES, {
    variables: {
      formId: actualFormId,
      page: responsesState.currentPage,
      limit: responsesState.pageSize,
      sortBy: querySort.sortBy,
      sortOrder: querySort.sortOrder,
      filters: responsesState.graphqlFilters,
      filterLogic: responsesState.graphqlFilters && responsesState.graphqlFilters.length > 1 ? responsesState.filterLogic : undefined,
      quizEnabled,
    },
    skip: !actualFormId,
    notifyOnNetworkStatusChange: true,
  });

  // Response meta-filters (beyond form fields): quiz grade, submission analytics, respondent
  // identity, edit history, completeness, and — one per configured generator — PDF
  // generation status. Gated by quizEnabled / enabledPdfGenerators, both already loaded above.
  const metaFields = useMemo(
    () => buildMetaFilterFields({ quizEnabled, pdfGenerators: enabledPdfGenerators }),
    [quizEnabled, enabledPdfGenerators]
  );

  // Fall back to previousData while a refetch (e.g. filter/sort/page change) is in flight,
  // so the table keeps showing rows instead of flashing empty and triggering a full-table loading state.
  const responses: FormResponse[] =
    responsesData?.responsesByForm?.data ??
    previousResponsesData?.responsesByForm?.data ??
    [];

  const columns = useMemo(
    () => createResponsesColumns({
      formSchema: formData?.form?.formSchema,
      formId: actualFormId!,
      pluginsData,
      locale,
      formTags: userFormTags,
      generators: enabledPdfGenerators,
      responses,
      answeredDeletedFieldIds,
      showRespondentEmail: !!(
        formData?.form?.settings?.accessControl?.enabled ||
        formData?.form?.settings?.collectRespondentEmail
      ),
      quizEnabled,
      quizGradeRelease,
      onViewGrade: responsesState.openGradeDrawer,
      onViewResponse: responsesState.openDetailPanel,
      onPluginClick: (pluginType, metadata, responseId) => {
        responsesState.setPluginDialogState({ pluginType, metadata, responseId });
      },
      onDeleteResponse: handleDeleteResponse,
      t,
    }),
    [formData, pluginsData, formTags, enabledPdfGenerators, locale, actualFormId, responses, answeredDeletedFieldIds, quizEnabled, quizGradeRelease, t]
  );

  // Apply stored column order: fixed cols keep their positions; hideable cols are reordered
  const orderedColumns = useMemo(() => {
    const order = responsesState.columnOrder;
    if (!order.length) return columns;

    const fixedStart = columns.filter((c) => c.enableHiding === false && c.id !== 'actions');
    const fixedEnd = columns.filter((c) => c.id === 'actions');
    const hideable = columns.filter((c) => c.enableHiding !== false);

    const orderedHideable = [
      ...order.map((id) => hideable.find((c) => c.id === id)).filter((c): c is typeof hideable[0] => !!c),
      ...hideable.filter((c) => !order.includes(c.id!)),
    ];

    return [...fixedStart, ...orderedHideable, ...fixedEnd];
  }, [columns, responsesState.columnOrder]);

  // Wait for BOTH the form schema AND responses before rendering the table.
  // Without this, when responses arrive before formSchema, field IDs in response data
  // are not found in the (empty) schema, causing them to show as "Unknown field (deleted)".
  // Once we've received data at least once, previousData covers refetches (filter/sort/page
  // changes) so this only gates the true first load — not every subsequent query.
  // Deleted-field answers gate the first load too, so unanswered deleted columns never flash in.
  const loading =
    formLoading ||
    (responsesLoading && !responsesData && !previousResponsesData) ||
    (answeredFieldIdsLoading && !answeredFieldIdsData);
  const error = formError || responsesError;
  const responsePagination = responsesData?.responsesByForm ?? previousResponsesData?.responsesByForm;

  // A page past the end (deleted rows, an old ?page= link, a narrowed search) falls back to the last page
  const knownTotalPages = responsesData?.responsesByForm?.totalPages;
  const { currentPage: statePage, handlePageChange: changePage } = responsesState;
  useEffect(() => {
    if (responsesLoading || knownTotalPages === undefined) return;
    const lastPage = Math.max(1, knownTotalPages);
    if (statePage > lastPage) changePage(lastPage);
  }, [knownTotalPages, statePage, responsesLoading]);

  // Bulk-deleting responses is OWNER-only on the backend.
  const isFormOwner = formData?.form?.userPermission === 'OWNER';

  const previewResponseCount = responses.filter((r: any) =>
    r.tags?.some((tag: any) => tag.name === PREVIEW_TAG_NAME)
  ).length;

  const aiGeneratedResponseCount = responses.filter((r: any) =>
    r.tags?.some((tag: any) => tag.name === AI_GENERATED_TAG_NAME)
  ).length;

  const handleClearPreviewResponses = async () => {
    if (!actualFormId) return;
    setClearingPreview(true);
    try {
      const result = await deletePreviewResponsesMutation({
        variables: { formId: actualFormId },
      });
      const count = result.data?.deletePreviewResponses ?? 0;
      toastSuccess(
        t('toolbar.preview.clearSuccess'),
        t('toolbar.preview.clearSuccessDetail', { values: { count } })
      );
    } catch {
      toastError(t('toolbar.preview.clearError'));
    } finally {
      setClearingPreview(false);
      setShowClearPreviewDialog(false);
    }
  };

  const handleClearFakeResponses = async () => {
    if (!actualFormId) return;
    setClearingFakeResponses(true);
    try {
      const result = await deleteAiGeneratedResponsesMutation({
        variables: { formId: actualFormId },
      });
      const count = result.data?.deleteAiGeneratedResponses ?? 0;
      toastSuccess(
        t('toolbar.fakeResponses.clearSuccess'),
        t('toolbar.fakeResponses.clearSuccessDetail', { values: { count } })
      );
    } catch {
      toastError(t('toolbar.fakeResponses.clearError'));
    } finally {
      setClearingFakeResponses(false);
      setShowClearFakeResponsesDialog(false);
    }
  };

  const fieldDisplayLabels = useMemo(
    () => (deserializedSchema ? buildFieldDisplayLabels(deserializedSchema, t) : new Map<string, string>()),
    [deserializedSchema, t]
  );

  const getColumnLabel = (columnId: string): string => {
    if (columnId.startsWith('field-')) {
      return fieldDisplayLabels.get(columnId.slice('field-'.length)) ?? columnId;
    } else if (columnId.startsWith('orphan-')) {
      return `${t('table.fieldResponses.unknownField')} (${t('table.fieldResponses.deletedBadge')})`;
    } else if (columnId === 'submittedAt') return t('table.columns.submittedAt');
    else if (columnId === 'hasBeenEdited') return t('table.columns.editStatus');
    else if (columnId === 'respondentEmail') return t('table.columns.respondentEmail');
    else if (columnId === 'tags') return t('table.columns.tags');
    else if (columnId === 'score') return t('table.columns.score');
    else if (columnId === 'gradeStatus') return t('table.columns.status');
    else if (columnId.startsWith('pdf-generator-')) {
      const generator = enabledPdfGenerators.find((g: any) => `pdf-generator-${g.id}` === columnId);
      return generator ? generator.columnName || generator.name : columnId;
    }
    const plugin = (pluginsData?.formPlugins ?? []).find((p: any) => p.id === columnId);
    return plugin?.name ?? columnId;
  };

  // The first visible data column is frozen next to the checkbox; its header is a
  // dropdown that swaps another answer column into that slot.
  const { tableColumns, stickyColumnIds } = useMemo(() => {
    const isSwappable = (id?: string) =>
      !!id && (id.startsWith('field-') || id === 'submittedAt' || id === 'respondentEmail');
    const visibleData = orderedColumns.filter(
      (c) => c.id !== 'select' && c.id !== 'actions' && responsesState.columnVisibility[c.id!] !== false
    );
    const primary = visibleData[0];
    if (!primary?.id) return { tableColumns: orderedColumns, stickyColumnIds: ['select'] };

    const options = visibleData.filter((c) => isSwappable(c.id)).map((c) => ({ id: c.id!, label: getColumnLabel(c.id!) }));
    // A first column that can't be swapped (e.g. tags from an old saved order) stays unfrozen
    if (!isSwappable(primary.id)) return { tableColumns: orderedColumns, stickyColumnIds: ['select'] };
    if (options.length < 2) {
      return { tableColumns: orderedColumns, stickyColumnIds: ['select', primary.id] };
    }

    const swapWithPrimary = (targetId: string) => {
      const ids = orderedColumns.filter((c) => c.enableHiding !== false).map((c) => c.id!);
      const from = ids.indexOf(primary.id!);
      const to = ids.indexOf(targetId);
      if (from === -1 || to === -1) return;
      [ids[from], ids[to]] = [ids[to], ids[from]];
      responsesState.setColumnOrder(ids);
    };

    return {
      stickyColumnIds: ['select', primary.id],
      tableColumns: orderedColumns.map((c) =>
        c.id === primary.id
          ? {
              ...c,
              enableSorting: false,
              header: () => (
                <PrimaryColumnHeader
                  value={primary.id!}
                  options={options}
                  onChange={swapWithPrimary}
                  ariaLabel={t('table.columns.primaryColumn')}
                />
              ),
            } as ColumnDef<FormResponse>
          : c
      ),
    };
  }, [orderedColumns, responsesState.columnVisibility, formData, t]);

  if (loading) {
    return (
      <MainLayout
        title={t('layout.breadcrumbResponses')}
        breadcrumbs={[
          { label: t('layout.breadcrumbDashboard'), href: '/dashboard' },
          { label: formData?.form?.title || t('breadcrumbs.formDashboard'), href: `/dashboard/form/${actualFormId}` },
          { label: t('layout.breadcrumbResponses'), href: `/dashboard/form/${actualFormId}/responses` },
        ]}
      >
        <div className="flex justify-center items-center min-h-96">
          <LoadingSpinner />
        </div>
      </MainLayout>
    );
  }

  if (error || !formData?.form) {
    return (
      <MainLayout
        title={t('layout.breadcrumbResponses')}
        breadcrumbs={[
          { label: t('layout.breadcrumbDashboard'), href: '/dashboard' },
          { label: t('layout.breadcrumbFormDashboard'), href: `/dashboard/form/${actualFormId}` },
          { label: t('layout.breadcrumbResponses'), href: `/dashboard/form/${actualFormId}/responses` },
        ]}
      >
        {formData?.form ? (
          <EmptyState
            variant="error"
            icon={<AlertCircle className="h-6 w-6 text-destructive" />}
            title={t('errors.loadingResponses')}
            description={t('errors.loadingResponsesMessage')}
          />
        ) : (
          <FormNotFoundState />
        )}
      </MainLayout>
    );
  }

  const form = formData.form;
  const canBulkDownloadFiles = form.userPermission === 'EDITOR' || form.userPermission === 'OWNER';
  const showFilesView = hasFileUploadFields && view === 'files';
  const downloadResponseFiles = canBulkDownloadFiles && hasFileUploadFields
    ? (responseIds: string[]) => void fileExport.startExport({ responseIds, grouping: 'RESPONSE' })
    : undefined;

  return (
    <MainLayout
      title={t('layout.title', { values: { formTitle: form.title } })}
      visuallyHiddenHeading
      breadcrumbs={[
        { label: t('layout.breadcrumbDashboard'), href: '/dashboard' },
        { label: form.title, href: `/dashboard/form/${actualFormId}` },
        { label: t('layout.breadcrumbResponses'), href: `/dashboard/form/${actualFormId}/responses` },
      ]}
    >
      <div className="flex flex-col h-full w-full gap-0 overflow-x-hidden">

        {/* ── Main content — white table on #f7f7f8 bg ── */}
        {responsesError ? (
          <EmptyState
            variant="error"
            className="flex-1"
            icon={<AlertCircle className="h-6 w-6 text-destructive" />}
            title={t('errors.loadingResponses')}
            description={t('errors.loadingResponsesMessage')}
            action={
              <Button
                onClick={() => window.location.reload()}
                variant="outline"
                className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('table.refreshPage')}
              </Button>
            }
          />
        ) : (
          <div className="flex-1 flex flex-col min-h-0 w-full overflow-x-hidden bg-white dark:bg-card">
            {/* Bulk action bar — shown when rows are selected */}
            {!showFilesView && responsesState.selectedResponseIds.length > 0 && (
              <div className="flex-shrink-0">
                <BulkActionBar
                  selectedCount={responsesState.selectedResponseIds.length}
                  onDelete={handleBulkDelete}
                  onExportExcel={() => responsesState.handleBulkExport('EXCEL')}
                  onExportCsv={() => responsesState.handleBulkExport('CSV')}
                  onClear={responsesState.clearRowSelection}
                  isDeleting={responsesState.isBulkDeleting}
                  isExporting={responsesState.isExporting}
                  onRelease={canReleaseGrades ? handleBulkRelease : undefined}
                  isReleasing={responsesState.isBulkReleasing}
                  onDownloadFiles={
                    downloadResponseFiles && (() => downloadResponseFiles(responsesState.selectedResponseIds))
                  }
                  isDownloadingFiles={fileExport.isPreparing}
                  t={t}
                />
              </div>
            )}

            {/* Toolbar */}
            <div className="flex-shrink-0">
              {/* Clear preview / fake-response buttons — only shown when they exist */}
              {isFormOwner && (previewResponseCount > 0 || aiGeneratedResponseCount > 0) && (
                <div className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 border-b" style={{ borderColor: 'var(--tf-border-medium)' }}>
                  <div className="ml-auto flex items-center gap-2">
                    {aiGeneratedResponseCount > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs gap-1.5 border-red-200 text-red-600 hover:bg-red-50"
                        onClick={() => setShowClearFakeResponsesDialog(true)}
                        disabled={clearingFakeResponses}
                      >
                        <Trash2 className="h-3 w-3" />
                        {t('toolbar.fakeResponses.clearButton', { values: { count: aiGeneratedResponseCount } })}
                      </Button>
                    )}
                    {previewResponseCount > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs gap-1.5 border-red-200 text-red-600 hover:bg-red-50"
                        onClick={() => setShowClearPreviewDialog(true)}
                        disabled={clearingPreview}
                      >
                        <Trash2 className="h-3 w-3" />
                        {t('toolbar.preview.clearButton', { values: { count: previewResponseCount } })}
                      </Button>
                    )}
                  </div>
                </div>
              )}
              <ResponsesToolbar
                globalFilter={responsesState.globalFilter}
                onGlobalFilterChange={responsesState.setGlobalFilter}
                filters={responsesState.filters}
                fillableFields={fillableFields}
                onShowFilterModal={() => responsesState.setShowFilterModal(true)}
                columns={orderedColumns}
                columnVisibility={responsesState.columnVisibility}
                onColumnVisibilityChange={responsesState.setColumnVisibility}
                onColumnOrderChange={responsesState.setColumnOrder}
                submittedAtFilter={responsesState.submittedAtFilter}
                onSubmittedAtFilterChange={responsesState.setSubmittedAtFilter}
                rowDensity={responsesState.rowDensity}
                onRowDensityChange={responsesState.setRowDensity}
                formTags={userFormTags}
                selectedTagIds={responsesState.selectedTagIds}
                onToggleTagFilter={responsesState.toggleTagFilter}
                onClearTagFilters={responsesState.clearTagFilters}
                getColumnLabel={getColumnLabel}
                isExporting={responsesState.isExporting}
                hasResponses={(responsePagination?.total ?? 0) > 0}
                onExportExcel={responsesState.exportToExcel}
                onExportCsv={responsesState.exportToCsv}
                onSyncTo={handleSyncTo}
                leadingSlot={
                  <>
                    {hasFileUploadFields && (
                      <ToggleGroup
                        type="single"
                        size="sm"
                        variant="outline"
                        value={view}
                        onValueChange={(value) => value && setView(value as 'table' | 'files')}
                        aria-label={t('layout.view.label')}
                        className="shrink-0"
                      >
                        <ToggleGroupItem value="table" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t('layout.view.table')}>
                          <Table2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">{t('layout.view.table')}</span>
                        </ToggleGroupItem>
                        <ToggleGroupItem value="files" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t('layout.view.files')}>
                          <FolderOpen className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">{t('layout.view.files')}</span>
                        </ToggleGroupItem>
                      </ToggleGroup>
                    )}
                  </>
                }
                trailingSlot={
                  <>
                    {responsesLoading && (
                      <div
                        className="w-4 h-4 rounded-full border-2 animate-spin shrink-0"
                        style={{ borderColor: 'var(--tf-border-strong)', borderTopColor: 'var(--tf-dark)' }}
                      />
                    )}
                    <span
                      className="px-2.5 py-0.5 text-xs font-medium rounded-full shrink-0"
                      style={{ backgroundColor: '#f6fafd', color: '#01487f', border: '1px solid rgb(189,221,249)' }}
                    >
                      {responsePagination?.total ?? 0}
                    </span>
                  </>
                }
                isGeneratingFakeResponses={isGeneratingFakeResponses}
                maxFakeResponses={MAX_FAKE_RESPONSES}
                onGenerateFakeResponses={handleGenerateFakeResponses}
                variant={showFilesView ? 'files' : 'table'}
                t={t}
              />
            </div>

            {showFilesView ? (
              <ResponseFilesView
                key={actualFormId}
                formId={actualFormId!}
                filters={responsesState.graphqlFilters}
                filterLogic={responsesState.filterLogic}
                canBulkDownload={canBulkDownloadFiles}
                fileExport={fileExport}
              />
            ) : (
              <ResponsesTable
                columns={tableColumns}
                stickyColumnIds={stickyColumnIds}
                responses={responses}
                rowSelection={responsesState.rowSelection}
                onRowSelectionChange={responsesState.setRowSelection}
                density={responsesState.rowDensity}
                columnSizing={responsesState.columnSizing}
                onColumnSizingChange={responsesState.onColumnSizingChange}
                loading={responsesLoading}
                currentPage={responsesState.currentPage}
                pageSize={responsesState.pageSize}
                totalPages={responsePagination?.totalPages || 0}
                totalItems={responsePagination?.total || 0}
                onPageChange={responsesState.handlePageChange}
                onPageSizeChange={responsesState.handlePageSizeChange}
                columnVisibility={responsesState.columnVisibility}
                sortBy={responsesState.sortColumnId}
                sortOrder={responsesState.sortOrder}
                onSortingChange={responsesState.handleSortingChange}
                onRowClick={responsesState.openDetailPanel}
                t={t}
              />
            )}
          </div>
        )}
      </div>

      <ResponseFileExportProgress
        activeExport={fileExport.activeExport?.id === hiddenExportId ? null : fileExport.activeExport}
        onHide={() => setHiddenExportId(fileExport.activeExport?.id ?? null)}
      />

      {/* Filter Modal */}
      <FilterModal
        open={responsesState.showFilterModal}
        onClose={() => responsesState.setShowFilterModal(false)}
        fields={fillableFields}
        metaFields={metaFields}
        formId={actualFormId}
        filters={responsesState.filters}
        filterLogic={responsesState.filterLogic}
        onApplyFilters={responsesState.handleApplyFilters}
        labelSource={deserializedSchema}
      />

      {/* Response detail slide panel */}
      <ResponseDetailPanel
        response={responsesState.detailPanelResponse}
        fillableFields={fillableFields}
        formSchema={deserializedSchema}
        formId={actualFormId!}
        open={!!responsesState.detailPanelResponse}
        onClose={responsesState.closeDetailPanel}
        onDelete={(id) => {
          void handleDeleteResponse(id);
          responsesState.closeDetailPanel();
        }}
        quizEnabled={quizEnabled}
        onViewGrade={responsesState.openGradeDrawer}
        onDownloadFiles={downloadResponseFiles && ((responseId) => downloadResponseFiles([responseId]))}
        isDownloadingFiles={fileExport.isPreparing}
        t={t}
      />

      {/* Native Quiz (epic #289, Story 11): grade detail drawer */}
      <GradeDetailDrawer
        responseId={responsesState.gradeDrawerResponseId}
        open={!!responsesState.gradeDrawerResponseId}
        onClose={responsesState.closeGradeDrawer}
        canRelease={canReleaseGrades}
        onChanged={() => refetchResponses()}
        t={t}
      />

      {responsesState.pluginDialogState.pluginType === 'quiz-grading' &&
        responsesState.pluginDialogState.metadata && (
          <QuizResultsDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) responsesState.setPluginDialogState({ pluginType: null, metadata: null, responseId: null });
            }}
            metadata={responsesState.pluginDialogState.metadata}
            responseId={responsesState.pluginDialogState.responseId || undefined}
          />
        )}

      {/* Clear preview responses confirmation */}
      <AlertDialog open={showClearPreviewDialog} onOpenChange={setShowClearPreviewDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('toolbar.preview.clearConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('toolbar.preview.clearConfirmDescription', { values: { count: previewResponseCount } })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('toolbar.preview.clearConfirmCancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleClearPreviewResponses}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {clearingPreview ? t('toolbar.preview.clearConfirmDeleting') : t('toolbar.preview.clearConfirmConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Clear fake (AI-generated) responses confirmation */}
      <AlertDialog open={showClearFakeResponsesDialog} onOpenChange={setShowClearFakeResponsesDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('toolbar.fakeResponses.clearConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('toolbar.fakeResponses.clearConfirmDescription', { values: { count: aiGeneratedResponseCount } })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('toolbar.fakeResponses.clearConfirmCancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleClearFakeResponses}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {clearingFakeResponses
                ? t('toolbar.fakeResponses.clearConfirmDeleting')
                : t('toolbar.fakeResponses.clearConfirmConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MainLayout>
  );
};

export default Responses;
