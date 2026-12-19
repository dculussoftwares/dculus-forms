/**
 * Responses Table Component
 *
 * Displays form responses in a data table with:
 * - Server-side pagination
 * - Column visibility controls
 * - Row click handlers
 */

import React from 'react';
import { ColumnDef, ColumnSizingState, OnChangeFn, RowSelectionState, VisibilityState } from '@tanstack/react-table';
import { ServerDataTable } from '@dculus/ui';
import { FormResponse } from '@dculus/types';

interface ResponsesTableProps {
  // Data
  columns: ColumnDef<FormResponse>[];
  responses: FormResponse[];
  loading: boolean;

  // Pagination
  currentPage: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;

  // Search runs on the server (a `__search` filter), so the rows arrive already filtered
  columnVisibility: VisibilityState;

  // Sorting (server-side)
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSortingChange?: (columnId: string) => void;

  // Row selection (bulk actions)
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;

  // Row density
  density?: 'compact' | 'default' | 'comfortable';

  // Column sizing (persistence)
  columnSizing?: ColumnSizingState;
  onColumnSizingChange?: OnChangeFn<ColumnSizingState>;

  // Columns frozen to the left while scrolling horizontally
  stickyColumnIds?: string[];

  // Handlers
  onRowClick?: (row: FormResponse) => void;

  // Translation
  t: (key: string, options?: { values?: Record<string, string | number>; defaultValue?: string }) => string;
}

export const ResponsesTable: React.FC<ResponsesTableProps> = ({
  columns,
  responses,
  loading,
  currentPage,
  pageSize,
  totalPages,
  totalItems,
  onPageChange,
  onPageSizeChange,
  columnVisibility,
  sortBy,
  sortOrder,
  onSortingChange,
  rowSelection,
  onRowSelectionChange,
  density,
  columnSizing,
  onColumnSizingChange,
  stickyColumnIds,
  onRowClick,
  t,
}) => {
  // Apply column visibility to columns
  const visibleColumns = columns
    .map((col) => ({
      ...col,
      meta: {
        ...col.meta,
        hidden: col.id ? columnVisibility[col.id] === false : false,
      },
    }))
    .filter((col) => !col.meta?.hidden);

  return (
    <div className="flex-1 overflow-hidden" data-testid="responses-table">
      <ServerDataTable
        columns={visibleColumns}
        data={responses}
        searchPlaceholder={t('table.searchPlaceholder')}
        emptyTitle={t('table.noData.title')}
        emptyDescription={t('table.noData.description')}
        onRowClick={(row) => {
          if (onRowClick) {
            onRowClick(row as FormResponse);
          }
        }}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortingChange={onSortingChange}
        pageCount={totalPages}
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        loading={loading}
        maxHeight="100%"
        className="border-0 h-full"
        rowSelection={rowSelection}
        onRowSelectionChange={onRowSelectionChange}
        getRowId={(row) => (row as FormResponse).id}
        density={density}
        columnSizing={columnSizing}
        onColumnSizingChange={onColumnSizingChange}
        stickyColumnIds={stickyColumnIds}
      />
    </div>
  );
};
