/**
 * useResponsesState Hook
 *
 * Manages all state for the Responses page including:
 * - Pagination, sorting, and filtering
 * - Column visibility + order (persisted to localStorage)
 * - Plugin dialogs
 * - Export functionality
 */

import { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation } from '@apollo/client/react';
import { ColumnSizingState, OnChangeFn, RowSelectionState, VisibilityState } from '@tanstack/react-table';
import { FormResponse } from '@dculus/types';
import type { DateTimeRangeValue } from '@dculus/ui';
import { FilterState } from '../components/Filters';
import { buildSubmittedAtGraphqlFilter } from '../lib/submittedAtFilter';
import { columnIdToSortBy, sortByToColumnId } from '../lib/responseSort';
import { GENERATE_FORM_RESPONSE_REPORT } from '../graphql/queries';
import { DELETE_RESPONSES, RELEASE_RESPONSE_GRADES } from '../graphql/mutations';

const getStorageKey = (formId: string) => `dculus-responses-col-${formId}`;

const SINGLE_VALUE_DATE_TIME_OPERATORS = new Set<string>([
  'DATE_EQUALS',
  'DATE_BEFORE',
  'DATE_AFTER',
  'TIME_BEFORE',
  'TIME_AFTER',
  'MATRIX_IS',
  'MATRIX_IS_NOT',
  'RANKED_FIRST',
]);

export const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100] as const;
const DEFAULT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function parsePositiveInt(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function loadPersistedColState(formId: string | undefined): { order: string[]; visibility: VisibilityState } {
  if (!formId) return { order: [], visibility: {} };
  try {
    const raw = localStorage.getItem(getStorageKey(formId));
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        order: Array.isArray(parsed.order) ? parsed.order : [],
        visibility: parsed.visibility && typeof parsed.visibility === 'object' ? parsed.visibility : {},
      };
    }
  } catch { /* ignore */ }
  return { order: [], visibility: {} };
}

function persistColState(formId: string | undefined, update: Partial<{ order: string[]; visibility: VisibilityState; density: string; sizing: ColumnSizingState }>) {
  if (!formId) return;
  try {
    const raw = localStorage.getItem(getStorageKey(formId));
    const existing = raw ? JSON.parse(raw) : {};
    localStorage.setItem(getStorageKey(formId), JSON.stringify({ ...existing, ...update }));
  } catch { /* ignore */ }
}

export interface UseResponsesStateProps {
  formId: string | undefined;
}

export interface UseResponsesStateReturn {
  // Pagination
  currentPage: number;
  pageSize: number;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  // The ServerDataTable column id currently sorted — see the `sortColumnId`
  // implementation for why this differs from `sortBy` for some columns.
  sortColumnId: string;
  setCurrentPage: (page: number) => void;
  setPageSize: (size: number) => void;
  handlePageChange: (page: number) => void;
  handlePageSizeChange: (size: number) => void;
  handleSortingChange: (columnId: string) => void;

  // Search and filters
  globalFilter: string;
  setGlobalFilter: (filter: string) => void;
  filters: Record<string, FilterState>;
  graphqlFilters: any[] | null;
  filterLogic: 'AND' | 'OR';
  showFilterModal: boolean;
  setShowFilterModal: (show: boolean) => void;
  handleApplyFilters: (filters: Record<string, FilterState>, filterLogic: 'AND' | 'OR') => void;

  // Column visibility + order
  columnVisibility: VisibilityState;
  setColumnVisibility: React.Dispatch<React.SetStateAction<VisibilityState>>;
  columnOrder: string[];
  setColumnOrder: (order: string[]) => void;

  // Bulk row selection
  rowSelection: RowSelectionState;
  setRowSelection: React.Dispatch<React.SetStateAction<RowSelectionState>>;
  selectedResponseIds: string[];
  clearRowSelection: () => void;
  handleBulkDelete: (formId: string) => Promise<void>;
  handleBulkExport: (format: 'EXCEL' | 'CSV') => Promise<void>;
  isBulkDeleting: boolean;
  // Native Quiz — bulk "Release results" for gradeRelease: 'afterReview'
  handleBulkRelease: (formId: string) => Promise<{ releasedCount: number; skippedCount: number } | undefined>;
  isBulkReleasing: boolean;

  // Submission date filter (presets or custom range)
  submittedAtFilter: DateTimeRangeValue | null;
  setSubmittedAtFilter: (filter: DateTimeRangeValue | null) => void;

  // Row density
  rowDensity: 'compact' | 'default' | 'comfortable';
  setRowDensity: (density: 'compact' | 'default' | 'comfortable') => void;

  // Tag filter
  selectedTagIds: string[];
  toggleTagFilter: (tagId: string) => void;
  clearTagFilters: () => void;

  // Response detail panel
  detailPanelResponse: FormResponse | null;
  openDetailPanel: (response: FormResponse) => void;
  closeDetailPanel: () => void;

  // Native Quiz (epic #289, Story 11): grade detail drawer
  gradeDrawerResponseId: string | null;
  openGradeDrawer: (responseId: string) => void;
  closeGradeDrawer: () => void;

  // Column sizing
  columnSizing: ColumnSizingState;
  onColumnSizingChange: OnChangeFn<ColumnSizingState>;

  // Plugin dialogs
  pluginDialogState: {
    pluginType: string | null;
    metadata: any;
    responseId: string | null;
  };
  setPluginDialogState: React.Dispatch<React.SetStateAction<{
    pluginType: string | null;
    metadata: any;
    responseId: string | null;
  }>>;

  // Export
  isExporting: boolean;
  exportToExcel: () => Promise<void>;
  exportToCsv: () => Promise<void>;
}

export const useResponsesState = ({ formId }: UseResponsesStateProps): UseResponsesStateReturn => {
  // Page and page size live in the URL (?page=&pageSize=) so a reload or shared link keeps them
  const [searchParams, setSearchParams] = useSearchParams();
  const [currentPage, setCurrentPage] = useState(() => parsePositiveInt(searchParams.get('page')) ?? 1);
  const [pageSize, setPageSize] = useState(() => {
    const fromUrl = parsePositiveInt(searchParams.get('pageSize'));
    return fromUrl && (PAGE_SIZE_OPTIONS as readonly number[]).includes(fromUrl) ? fromUrl : DEFAULT_PAGE_SIZE;
  });
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (currentPage > 1) next.set('page', String(currentPage));
    else next.delete('page');
    if (pageSize !== DEFAULT_PAGE_SIZE) next.set('pageSize', String(pageSize));
    else next.delete('pageSize');
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
    // searchParams is read only to preserve unrelated params (view, ...); re-running on its
    // changes would just rewrite the same URL.
  }, [currentPage, pageSize]);

  const [sortBy, setSortBy] = useState('submittedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Enhanced UI state
  // The search box value updates instantly; the server query follows after a short pause
  // (searchTerm), and the page resets to 1 whenever the effective search changes.
  const [globalFilter, setGlobalFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const lastSearchRef = useRef('');
  useEffect(() => {
    const handle = setTimeout(() => {
      const next = globalFilter.trim();
      setSearchTerm(next);
      if (next !== lastSearchRef.current) {
        lastSearchRef.current = next;
        setCurrentPage(1);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [globalFilter]);

  const [columnVisibility, setColumnVisibilityRaw] = useState<VisibilityState>(
    () => loadPersistedColState(formId).visibility
  );
  const setColumnVisibility: React.Dispatch<React.SetStateAction<VisibilityState>> = (update) => {
    setColumnVisibilityRaw((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      persistColState(formId, { visibility: next });
      return next;
    });
  };

  const [columnOrder, setColumnOrderRaw] = useState<string[]>(
    () => loadPersistedColState(formId).order
  );
  const setColumnOrder = (order: string[]) => {
    setColumnOrderRaw(order);
    persistColState(formId, { order });
  };

  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filters, setFilters] = useState<Record<string, FilterState>>({});
  const [filterLogic, setFilterLogic] = useState<'AND' | 'OR'>('AND');

  // Plugin metadata dialog state
  const [pluginDialogState, setPluginDialogState] = useState<{
    pluginType: string | null;
    metadata: any;
    responseId: string | null;
  }>({
    pluginType: null,
    metadata: null,
    responseId: null,
  });

  // Submission date filter (presets or custom range)
  const [submittedAtFilter, setSubmittedAtFilterRaw] = useState<DateTimeRangeValue | null>(null);
  const setSubmittedAtFilter = (filter: DateTimeRangeValue | null) => {
    setSubmittedAtFilterRaw(filter);
    setCurrentPage(1);
  };

  // Column sizing (persisted to localStorage)
  const [columnSizing, setColumnSizingRaw] = useState<ColumnSizingState>(() => {
    try {
      const raw = formId ? localStorage.getItem(getStorageKey(formId)) : null;
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed.sizing && typeof parsed.sizing === 'object' ? parsed.sizing : {};
    } catch { return {}; }
  });
  const onColumnSizingChange: OnChangeFn<ColumnSizingState> = (updater) => {
    setColumnSizingRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistColState(formId, { sizing: next });
      return next;
    });
  };

  // Tag filter
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const toggleTagFilter = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
    setCurrentPage(1);
  };
  const clearTagFilters = () => { setSelectedTagIds([]); setCurrentPage(1); };

  // Response detail panel
  const [detailPanelResponse, setDetailPanelResponse] = useState<FormResponse | null>(null);
  const openDetailPanel = (response: FormResponse) => setDetailPanelResponse(response);
  const closeDetailPanel = () => setDetailPanelResponse(null);

  // Native Quiz (epic #289, Story 11): grade detail drawer
  const [gradeDrawerResponseId, setGradeDrawerResponseId] = useState<string | null>(null);
  const openGradeDrawer = (responseId: string) => setGradeDrawerResponseId(responseId);
  const closeGradeDrawer = () => setGradeDrawerResponseId(null);

  // Row density (persisted)
  const [rowDensity, setRowDensityRaw] = useState<'compact' | 'default' | 'comfortable'>(() => {
    try {
      const raw = formId ? localStorage.getItem(getStorageKey(formId)) : null;
      const parsed = raw ? JSON.parse(raw) : {};
      return (['compact', 'default', 'comfortable'].includes(parsed.density) ? parsed.density : 'default') as 'compact' | 'default' | 'comfortable';
    } catch { return 'default'; }
  });
  const setRowDensity = (d: 'compact' | 'default' | 'comfortable') => {
    setRowDensityRaw(d);
    persistColState(formId, { density: d });
  };

  // Bulk row selection state
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const selectedResponseIds = useMemo(
    () => Object.entries(rowSelection).filter(([, v]) => v).map(([id]) => id),
    [rowSelection]
  );
  const clearRowSelection = () => setRowSelection({});

  // Mutations
  const [generateReport, { loading: exportLoading }] = useMutation(GENERATE_FORM_RESPONSE_REPORT);
  const [bulkDeleteMutation, { loading: bulkDeleteLoading }] = useMutation(DELETE_RESPONSES);
  const [bulkReleaseMutation, { loading: bulkReleaseLoading }] = useMutation(RELEASE_RESPONSE_GRADES);
  const isExporting = exportLoading;
  const isBulkDeleting = bulkDeleteLoading;
  const isBulkReleasing = bulkReleaseLoading;

  // Pagination handlers
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  const handlePageSizeChange = (size: number) => {
    setPageSize(size);
    setCurrentPage(1); // Reset to first page when page size changes
  };

  // The column id ServerDataTable should show as sorted — the inverse of
  // COLUMN_ID_TO_SORT_BY. Passing `sortBy` (a backend field name like
  // 'grade.percentage') straight through as the display value would never
  // match any actual column id ('score'), leaving that header's sort arrow
  // permanently neutral even while a sort is genuinely active.
  const sortColumnId = sortByToColumnId(sortBy);

  // Toggles sort direction when the same column is clicked again, otherwise
  // starts a new sort ascending — mirrors DataTableColumnHeader's own
  // `column.toggleSorting(column.getIsSorted() === "asc")` semantics, which
  // this hook is the (previously missing) other half of: ServerDataTable's
  // `sorting` display state is derived from `sortBy`/`sortOrder` alone, so
  // this handler is the only place those actually change.
  const handleSortingChange = (columnId: string) => {
    const nextSortBy = columnIdToSortBy(columnId);
    const nextSortOrder = sortBy === nextSortBy && sortOrder === 'asc' ? 'desc' : 'asc';
    setSortBy(nextSortBy);
    setSortOrder(nextSortOrder);
    setCurrentPage(1);
  };

  // Commits the Filter Modal's draft filters as the ones that actually drive the GraphQL query.
  const handleApplyFilters = (newFilters: Record<string, FilterState>, newFilterLogic: 'AND' | 'OR') => {
    setFilters(newFilters);
    setFilterLogic(newFilterLogic);
    setCurrentPage(1);
  };

  // Convert filters to GraphQL format (includes synthetic __submittedAt filter when date range is set)
  const graphqlFilters = useMemo(() => {
    // A single-value date/time comparison with no value yet (e.g. a half-picked time) is not sent:
    // the server treats it as "matches nothing", which would empty the table while the user types.
    const activeFilters = Object.values(filters).filter(
      (f) => f.active && !(SINGLE_VALUE_DATE_TIME_OPERATORS.has(f.operator) && !f.value?.trim())
    );
    const mapped = activeFilters.map((filter) => ({
      fieldId: filter.fieldId,
      operator: filter.operator,
      value: filter.operator === 'DATE_LAST_N_DAYS' && (!filter.value || filter.value.trim() === '')
        ? '7'
        : filter.value,
      values: filter.values,
      dateRange: filter.dateRange,
      numberRange: filter.numberRange,
    }));

    const submittedAtGraphqlFilter = buildSubmittedAtGraphqlFilter(submittedAtFilter);
    if (submittedAtGraphqlFilter) {
      mapped.push(submittedAtGraphqlFilter);
    }

    if (searchTerm) {
      mapped.push({
        fieldId: '__search',
        operator: 'CONTAINS',
        value: searchTerm,
        values: undefined,
        dateRange: undefined,
        numberRange: undefined,
      });
    }

    if (selectedTagIds.length > 0) {
      mapped.push({
        fieldId: '__tags',
        operator: 'IN',
        value: undefined,
        values: selectedTagIds,
        dateRange: undefined,
        numberRange: undefined,
      });
    }

    return mapped.length > 0 ? mapped : null;
  }, [filters, submittedAtFilter, selectedTagIds, searchTerm]);

  // Common download function
  const handleDownload = (downloadUrl: string, filename: string) => {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    console.log(`Download initiated: ${filename}`);
  };

  // Handle export with format selection
  const handleExport = async (format: 'EXCEL' | 'CSV') => {
    if (!formId) return;

    try {
      const hasFilters = !!graphqlFilters && graphqlFilters.length > 0;

      console.log(
        `Generating ${format} report on backend${hasFilters ? ` with ${graphqlFilters!.length} filters` : ' (all responses)'}...`
      );

      const { data } = await generateReport({
        variables: {
          formId,
          format,
          filters: hasFilters ? graphqlFilters : undefined,
          filterLogic: hasFilters && graphqlFilters!.length > 1 ? filterLogic : undefined,
        },
      });

      if (data?.generateFormResponseReport?.downloadUrl) {
        const { downloadUrl, filename } = data.generateFormResponseReport;
        console.log(`${format} report generated: ${filename}`);
        handleDownload(downloadUrl, filename);
      }
    } catch (error) {
      console.error(`${format} export failed:`, error);
    }
  };

  // Export functions
  const exportToExcel = () => handleExport('EXCEL');
  const exportToCsv = () => handleExport('CSV');

  // Bulk delete
  const handleBulkDelete = async (fId: string) => {
    if (!selectedResponseIds.length) return;
    try {
      await bulkDeleteMutation({ variables: { formId: fId, ids: selectedResponseIds } });
      clearRowSelection();
      setCurrentPage(1);
    } catch {
      // error toast handled by caller
    }
  };

  // Native Quiz — bulk "Release results" for the selected rows. Returns the
  // released/skipped counts so the caller can compose an accurate toast
  // (skipped = still has an ungraded manual question); throws propagate to
  // the caller's own error toast, same as handleBulkDelete above.
  const handleBulkRelease = async (fId: string) => {
    if (!selectedResponseIds.length) return undefined;
    const { data } = await bulkReleaseMutation({
      variables: { formId: fId, ids: selectedResponseIds },
    });
    clearRowSelection();
    return data?.releaseResponseGrades;
  };

  // Bulk export (selected rows only)
  const handleBulkExport = async (format: 'EXCEL' | 'CSV') => {
    if (!formId || !selectedResponseIds.length) return;
    try {
      const { data } = await generateReport({
        variables: { formId, format, ids: selectedResponseIds },
      });
      if (data?.generateFormResponseReport?.downloadUrl) {
        handleDownload(data.generateFormResponseReport.downloadUrl, data.generateFormResponseReport.filename);
      }
    } catch {
      // error toast handled by caller
    }
  };

  return {
    // Pagination
    currentPage,
    pageSize,
    sortBy,
    sortOrder,
    sortColumnId,
    setCurrentPage,
    setPageSize,
    handlePageChange,
    handlePageSizeChange,
    handleSortingChange,

    // Search and filters
    globalFilter,
    setGlobalFilter,
    filters,
    graphqlFilters,
    filterLogic,
    showFilterModal,
    setShowFilterModal,
    handleApplyFilters,

    // Column visibility + order
    columnVisibility,
    setColumnVisibility,
    columnOrder,
    setColumnOrder,

    // Bulk row selection
    rowSelection,
    setRowSelection,
    selectedResponseIds,
    clearRowSelection,
    handleBulkDelete,
    handleBulkExport,
    isBulkDeleting,
    handleBulkRelease,
    isBulkReleasing,

    // Submission date filter
    submittedAtFilter,
    setSubmittedAtFilter,

    // Tag filter
    selectedTagIds,
    toggleTagFilter,
    clearTagFilters,

    // Row density
    rowDensity,
    setRowDensity,

    // Response detail panel
    detailPanelResponse,
    openDetailPanel,
    closeDetailPanel,

    // Native Quiz (epic #289, Story 11): grade detail drawer
    gradeDrawerResponseId,
    openGradeDrawer,
    closeGradeDrawer,

    // Column sizing
    columnSizing,
    onColumnSizingChange,

    // Plugin dialogs
    pluginDialogState,
    setPluginDialogState,

    // Export
    isExporting,
    exportToExcel,
    exportToCsv,
  };
};
