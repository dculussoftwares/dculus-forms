/**
 * Create Responses Columns Utility
 *
 * Generates dynamic table columns for the responses table based on:
 * - Form schema (base columns + field columns)
 * - Enabled plugins (plugin-specific columns)
 * - Actions column
 */

import React, { useState } from 'react';
import { ColumnDef } from '@tanstack/react-table';
import type { Column, Row } from '@tanstack/react-table';
import { useNavigate } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  DataTableColumnHeader,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dculus/ui';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  AtSign,
  Award,
  Calendar,
  CheckSquare,
  Clock,
  Edit,
  Eye,
  Hash,
  History,
  List,
  MoreHorizontal,
  Phone,
  Star,
  EyeOff,
  Link,
  ToggleLeft,
  SlidersHorizontal,
  Images,
  PenTool,
  Table,
  MapPin,
  ListOrdered,
  Tag,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  deserializeFormSchema,
  FieldType,
  FormResponse,
  FormSchema,
  RatingField,
  resolveLabelForDisplay,
  formatStoredTime,
  formatMatrixAnswer,
  normalizeMatrixConfig,
  MatrixField,
  YesNoField,
  TimeField,
} from '@dculus/types';
import { formatFieldValue as formatFieldValueUtil } from '@dculus/utils';
import { getPluginColumns, PluginInstance } from '../plugins/core/registry';
import { planResponseFieldColumns } from './responseFieldColumns';
import { formatLocalizedYesNo } from '../lib/yesNoLabels';
import { formatRelativeFromNow } from '../lib/relativeTime';
import { TagsCell } from '../components/Responses/TagsCell';
import { PdfGeneratorResultCell } from '../components/Responses/PdfGeneratorResultCell';
import { ResponseFileLink } from '../components/Responses/files/ResponseFileLink';
import '../plugins/index';

interface ResponseTagItem {
  id: string;
  name: string;
  color: string;
}

interface PdfGeneratorColumnItem {
  id: string;
  name: string;
  columnName?: string | null;
}

interface CreateResponsesColumnsOptions {
  formSchema: any; // serialized form schema
  formId: string;
  pluginsData: any;
  locale: string;
  formTags?: ResponseTagItem[];
  generators?: PdfGeneratorColumnItem[];
  // Only forms that actually capture respondent identity (accessControl or
  // collectRespondentEmail enabled) get the "Respondent" column — most forms
  // are anonymous and every response's respondentEmail would just be empty.
  showRespondentEmail?: boolean;
  // Native Quiz (epic #289, Story 11): additive guarantee — Score/Status
  // columns are built ONLY when true. For a non-quiz form this stays false,
  // so the returned column set/layout is byte-identical to before this
  // feature existed.
  quizEnabled?: boolean;
  // Native Quiz — when 'afterReview', the Status column also shows a
  // Released/Not released indicator alongside pass/fail.
  quizGradeRelease?: string;
  onViewGrade?: (responseId: string) => void;
  onPluginClick: (
    pluginType: string,
    metadata: any,
    responseId: string
  ) => void;
  onDeleteResponse: (responseId: string) => void;
  responses?: FormResponse[];
  // Soft-deleted field ids that at least one response (across the whole form,
  // not just this page) answered. Deleted fields outside this set get no
  // column. Undefined while unknown, which keeps every deleted column.
  answeredDeletedFieldIds?: ReadonlySet<string>;
  t: (
    key: string,
    options?: {
      values?: Record<string, string | number>;
      defaultValue?: string;
    }
  ) => string;
}

const fieldIconStyle = (fieldType: FieldType): { bg: string; color: string } => {
  switch (fieldType) {
    case FieldType.DATE_FIELD:
      return { bg: '#c9ece3', color: '#0f7a63' };
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
      return { bg: '#ddd6fa', color: '#6d4fc6' };
    case FieldType.FILE_UPLOAD_FIELD:
      return { bg: '#f8cdd8', color: '#c4436d' };
    case FieldType.EMAIL_FIELD:
      return { bg: '#dbeafe', color: '#1d4ed8' };
    case FieldType.NUMBER_FIELD:
      return { bg: '#fef3c7', color: '#b45309' };
    case FieldType.PHONE_NUMBER_FIELD:
      return { bg: '#dbeafe', color: '#1d4ed8' };
    case FieldType.RATING_FIELD:
    case FieldType.SLIDER_FIELD:
      return { bg: '#fef3c7', color: '#b45309' };
    case FieldType.URL_FIELD:
      return { bg: '#dbeafe', color: '#1d4ed8' };
    case FieldType.TIME_FIELD:
      return { bg: '#c9ece3', color: '#0f7a63' };
    case FieldType.YES_NO_FIELD:
    case FieldType.MATRIX_FIELD:
      return { bg: '#ddd6fa', color: '#6d4fc6' };
    case FieldType.SIGNATURE_FIELD:
      return { bg: '#f8cdd8', color: '#c4436d' };
    case FieldType.ADDRESS_FIELD:
      return { bg: '#c9ece3', color: '#0f7a63' };
    case FieldType.RANKING_FIELD:
      return { bg: '#ddd6fa', color: '#6d4fc6' };
    default:
      return { bg: '#dedcde', color: '#655d67' };
  }
};

const CHIP_STYLE: React.CSSProperties = { width: '24px', height: '24px', borderRadius: '6px', flexShrink: 0, overflow: 'hidden' };

const fieldIconNode = (fieldType: FieldType) => {
  switch (fieldType) {
    case FieldType.CHECKBOX_FIELD:    return <CheckSquare className="h-4 w-4" />;
    case FieldType.DATE_FIELD:        return <Calendar className="h-4 w-4" />;
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:       return <List className="h-4 w-4" />;
    case FieldType.FILE_UPLOAD_FIELD: return <Upload className="h-4 w-4" />;
    case FieldType.EMAIL_FIELD:       return <AtSign className="h-4 w-4" />;
    case FieldType.NUMBER_FIELD:      return <Hash className="h-4 w-4" />;
    case FieldType.PHONE_NUMBER_FIELD: return <Phone className="h-4 w-4" />;
    case FieldType.RATING_FIELD:      return <Star className="h-4 w-4" />;
    case FieldType.SLIDER_FIELD:      return <SlidersHorizontal className="h-4 w-4" />;
    case FieldType.IMAGE_CHOICE_FIELD: return <Images className="h-4 w-4" />;
    case FieldType.URL_FIELD:         return <Link className="h-4 w-4" />;
    case FieldType.TIME_FIELD:        return <Clock className="h-4 w-4" />;
    case FieldType.YES_NO_FIELD:      return <ToggleLeft className="h-4 w-4" />;
    case FieldType.SIGNATURE_FIELD:   return <PenTool className="h-4 w-4" />;
    case FieldType.MATRIX_FIELD:      return <Table className="h-4 w-4" />;
    case FieldType.ADDRESS_FIELD:     return <MapPin className="h-4 w-4" />;
    case FieldType.RANKING_FIELD:     return <ListOrdered className="h-4 w-4" />;
    case FieldType.HIDDEN_FIELD:      return <EyeOff className="h-4 w-4" />;
    default:                          return <Type className="h-4 w-4" />;
  }
};

const FieldIconChip: React.FC<{ fieldType: FieldType }> = ({ fieldType }) => {
  const { bg, color } = fieldIconStyle(fieldType);
  return (
    <span
      className="inline-flex items-center justify-center"
      style={{ ...CHIP_STYLE, backgroundColor: bg, color }}
    >
      {fieldIconNode(fieldType)}
    </span>
  );
};

const BaseIconChip: React.FC<{ bg: string; color: string; children: React.ReactNode }> = ({ bg, color, children }) => (
  <span
    className="inline-flex items-center justify-center"
    style={{ ...CHIP_STYLE, backgroundColor: bg, color }}
  >
    {children}
  </span>
);

const TFColumnHeader: React.FC<{
  column: Column<FormResponse, unknown>;
  icon: React.ReactNode;
  title: string;
}> = ({ column, icon, title }) => (
  <button
    className="flex items-center gap-2 group/th text-left w-full"
    onClick={() => column.getCanSort() && column.toggleSorting(column.getIsSorted() === 'asc')}
  >
    {icon}
    <span className="text-[13px] font-normal text-[#3c323e] truncate">{title}</span>
    {column.getCanSort() && (
      column.getIsSorted() === 'desc' ? (
        <ArrowDown className="h-3 w-3 text-[#4c414e] flex-shrink-0 ml-0.5" />
      ) : column.getIsSorted() === 'asc' ? (
        <ArrowUp className="h-3 w-3 text-[#4c414e] flex-shrink-0 ml-0.5" />
      ) : (
        <ArrowUpDown className="h-3 w-3 text-[#655d67] flex-shrink-0 ml-0.5 opacity-0 group-hover/th:opacity-50 transition-opacity" />
      )
    )}
  </button>
);

const getFieldIcon = (fieldType: FieldType) => {
  switch (fieldType) {
    case FieldType.TEXT_INPUT_FIELD:
      return <Type className="h-4 w-4" />;
    case FieldType.CHECKBOX_FIELD:
      return <CheckSquare className="h-4 w-4" />;
    case FieldType.DATE_FIELD:
      return <Calendar className="h-4 w-4" />;
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
      return <List className="h-4 w-4" />;
    case FieldType.FILE_UPLOAD_FIELD:
      return <Upload className="h-4 w-4" />;
    case FieldType.PHONE_NUMBER_FIELD:
      return <Phone className="h-4 w-4" />;
    case FieldType.RATING_FIELD:
      return <Star className="h-4 w-4" />;
    case FieldType.SLIDER_FIELD:
      return <SlidersHorizontal className="h-4 w-4" />;
    case FieldType.IMAGE_CHOICE_FIELD:
      return <Images className="h-4 w-4" />;
    case FieldType.URL_FIELD:
      return <Link className="h-4 w-4" />;
    case FieldType.TIME_FIELD:
      return <Clock className="h-4 w-4" />;
    case FieldType.YES_NO_FIELD:
      return <ToggleLeft className="h-4 w-4" />;
    case FieldType.SIGNATURE_FIELD:
      return <PenTool className="h-4 w-4" />;
    case FieldType.MATRIX_FIELD:
      return <Table className="h-4 w-4" />;
    case FieldType.ADDRESS_FIELD:
      return <MapPin className="h-4 w-4" />;
    case FieldType.RANKING_FIELD:
      return <ListOrdered className="h-4 w-4" />;
    case FieldType.HIDDEN_FIELD:
      return <EyeOff className="h-4 w-4" />;
    default:
      return <Type className="h-4 w-4" />;
  }
};

/**
 * Create base columns (Submitted At, Edit Status)
 */
const createBaseColumns = (
  locale: string,
  t: CreateResponsesColumnsOptions['t']
): ColumnDef<FormResponse>[] => {
  return [
    {
      id: 'submittedAt',
      accessorKey: 'submittedAt',
      header: ({ column }) => (
        <TFColumnHeader
          column={column}
          icon={<BaseIconChip bg="#c9ece3" color="#0f7a63"><Clock className="h-4 w-4" /></BaseIconChip>}
          title={t('table.columns.submittedAt')}
        />
      ),
      cell: ({ row }) => {
        const submittedAt = row.getValue('submittedAt') as string | number;
        // Date constructor handles both ISO strings and Unix timestamps
        const date = new Date(submittedAt);

        if (isNaN(date.getTime())) {
          return (
            <div className="flex items-center space-x-2 text-muted-foreground">
              <Calendar className="h-4 w-4" />
              <span className="text-sm">{t('errors.invalidDate')}</span>
            </div>
          );
        }

        return (
          <div className="flex items-center space-x-2">
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <div className="flex flex-col">
              <span className="text-sm font-medium">
                {date.toLocaleDateString(locale, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
              <span className="text-xs text-muted-foreground">
                {date.toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        );
      },
      enableSorting: true,
      size: 180,
    },
    {
      id: 'hasBeenEdited',
      accessorKey: 'hasBeenEdited',
      header: ({ column }) => (
        <TFColumnHeader
          column={column}
          icon={<BaseIconChip bg="#fff7ed" color="#b45309"><History className="h-4 w-4" /></BaseIconChip>}
          title={t('table.columns.editStatus')}
        />
      ),
      cell: ({ row }) => {
        const response = row.original;
        const hasBeenEdited = response.hasBeenEdited;
        const totalEdits = response.totalEdits || 0;
        const lastEditedAt = response.lastEditedAt;
        const lastEditedBy = response.lastEditedBy;

        if (!hasBeenEdited) {
          return (
            <div className="flex items-center space-x-2">
              <div className="h-2 w-2 bg-primary rounded-full" />
              <span className="text-sm text-muted-foreground">
                {t('table.editStatus.original')}
              </span>
            </div>
          );
        }

        return (
          <div className="flex items-center space-x-2">
            <div className="h-2 w-2 bg-orange-500 rounded-full" />
            <div className="flex flex-col">
              <div className="flex items-center space-x-1">
                <Badge
                  variant="outline"
                  className="bg-orange-50 text-orange-700 border-orange-200"
                >
                  <History className="h-3 w-3 mr-1" />
                  {totalEdits === 1
                    ? t('table.editStatus.editBadge', {
                        values: { count: totalEdits },
                      })
                    : t('table.editStatus.editBadgePlural', {
                        values: { count: totalEdits },
                      })}
                </Badge>
              </div>
              {lastEditedAt && (
                <div className="flex items-center space-x-1 mt-1">
                  <span className="text-xs text-muted-foreground">
                    {formatRelativeFromNow(lastEditedAt, locale)}
                  </span>
                  {lastEditedBy && (
                    <>
                      <span className="text-xs text-muted-foreground">
                        {t('table.editStatus.editedBy')}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {lastEditedBy.name}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      },
      enableSorting: true,
      size: 200,
    },
  ];
};

/**
 * Create field columns based on form schema — three groups:
 * 1. Active fields (sortable)
 * 2. Soft-deleted fields (amber "deleted" badge, no sort), only when answered
 * 3. Orphan field IDs answered in response data but absent from schema (historical deletions)
 */
const createFieldColumns = (
  formSchema: FormSchema,
  responses: FormResponse[],
  answeredDeletedFieldIds: ReadonlySet<string> | undefined,
  t: CreateResponsesColumnsOptions['t'],
  locale: string
): ColumnDef<FormResponse>[] => {
  const { fields, orphanIds } = planResponseFieldColumns(
    formSchema,
    responses,
    answeredDeletedFieldIds
  );

  // --- Groups 1 & 2: active fields, then answered soft-deleted fields ---
  const schemaColumns = fields.map((field): ColumnDef<FormResponse> => {
    const isDeleted = field.deleted === true;
    const displayLabel = resolveLabelForDisplay(field.label, formSchema);

    // TFColumnHeader only accepts title: string, so deleted columns use a custom header
    return {
      accessorKey: `data.${field.id}`,
      id: `field-${field.id}`,
      header: isDeleted
        ? () => (
            <div className="flex items-center gap-1.5">
              <FieldIconChip fieldType={field.type} />
              <span className="text-[13px] text-muted-foreground italic truncate">{displayLabel}</span>
              <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                {t('table.fieldResponses.deletedBadge')}
              </span>
            </div>
          )
        : ({ column }) => (
            <TFColumnHeader
              column={column}
              icon={<FieldIconChip fieldType={field.type} />}
              title={displayLabel}
            />
          ),
      cell: ({ row }) => {
        const value = row.original.data[field.id];

        if (field.type === FieldType.FILE_UPLOAD_FIELD || field.type === FieldType.SIGNATURE_FIELD) {
          const keys: string[] = Array.isArray(value) ? value : [];
          if (keys.length === 0) {
            return null;
          }
          return (
            <div className="flex flex-col gap-1">
              {keys.map((key, idx) => (
                <ResponseFileLink key={idx} fileKey={key} />
              ))}
            </div>
          );
        }

        let formattedValue = formatFieldValueUtil(
          value,
          field.type,
          // Date answers follow the UI language (same style as the Submitted column);
          // other types keep their existing plain formatting.
          field.type === FieldType.DATE_FIELD
            ? { locale, dateOptions: { year: 'numeric', month: 'short', day: 'numeric' } }
            : undefined,
        );
        // These two read the field's own settings (custom Yes/No labels, 12/24-hour display)
        if (field.type === FieldType.MATRIX_FIELD) {
          // "Row: Column; Row: Column" using the field's own labels
          formattedValue = formatMatrixAnswer(normalizeMatrixConfig(field as MatrixField), value);
        } else if (field.type === FieldType.YES_NO_FIELD) {
          formattedValue = formatLocalizedYesNo(value, field as YesNoField, {
            yes: t('table.fieldResponses.yes'),
            no: t('table.fieldResponses.no'),
          });
        } else if (field.type === FieldType.TIME_FIELD) {
          formattedValue = formatStoredTime(value, (field as TimeField).timeFormat);
        }
        // Stars read as "4 / 5" in the table; exports keep the plain number
        if (
          formattedValue &&
          field.type === FieldType.RATING_FIELD &&
          (field as RatingField).ratingStyle === 'stars'
        ) {
          formattedValue = `${formattedValue} / ${(field as RatingField).maxValue}`;
        }
        if (!formattedValue) {
          return null;
        }
        return (
          <div className="flex items-center space-x-2">
            <div className="text-muted-foreground">{getFieldIcon(field.type)}</div>
            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium truncate block" title={formattedValue}>
                {formattedValue}
              </span>
            </div>
          </div>
        );
      },
      enableSorting: !isDeleted,
      enableHiding: true,
      size: 200,
    };
  });

  // --- Group 3: orphan field IDs (historical deletions before this feature) ---
  const orphanColumns: ColumnDef<FormResponse>[] = orphanIds.map((fieldId) => ({
    accessorKey: `data.${fieldId}`,
    id: `orphan-${fieldId}`,
    header: () => (
      <span className="text-muted-foreground italic flex items-center gap-1.5">
        {t('table.fieldResponses.unknownField')}
        <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 not-italic">
          {t('table.fieldResponses.deletedBadge')}
        </span>
      </span>
    ),
    cell: ({ row }) => {
      const value = row.original.data[fieldId];
      if (value === undefined || value === null || value === '') {
        return <span className="text-sm italic text-muted-foreground">—</span>;
      }
      return (
        <span className="text-sm font-medium truncate block" title={String(value)}>
          {String(value)}
        </span>
      );
    },
    enableSorting: false,
    enableHiding: true,
    size: 200,
  }));

  return [...schemaColumns, ...orphanColumns];
};

const ResponsesActionsCell: React.FC<{
  row: Row<FormResponse>;
  formId: string;
  onDeleteResponse: (responseId: string) => void;
  // Native Quiz — additive: both undefined/false for every non-quiz form, so
  // this menu item is never rendered there (same guarantee as the Score/
  // Status columns above).
  quizEnabled: boolean;
  onViewGrade: ((responseId: string) => void) | undefined;
  t: CreateResponsesColumnsOptions['t'];
}> = ({ row, formId, onDeleteResponse, quizEnabled, onViewGrade, t }) => {
  const navigate = useNavigate();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  return (
    <>
      <div className="flex items-center justify-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0 hover:bg-blue-50 hover:text-blue-600"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/dashboard/form/${formId}/responses/${row.original.id}/edit`);
          }}
        >
          <Eye className="h-4 w-4" />
          <span className="sr-only">{t('table.actions.viewResponse')}</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 hover:bg-background"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="h-4 w-4" />
              <span className="sr-only">{t('table.actions.moreActions')}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() =>
                navigate(
                  `/dashboard/form/${formId}/responses/${row.original.id}/edit`
                )
              }
            >
              <Edit className="mr-2 h-4 w-4" />
              {t('table.actions.edit')}
            </DropdownMenuItem>
            {quizEnabled && (
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onViewGrade?.(row.original.id);
                }}
                disabled={!(row.original as any).responseGrade}
              >
                <Award className="mr-2 h-4 w-4" />
                {t('table.actions.gradeDetails')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() =>
                navigate(
                  `/dashboard/form/${formId}/responses/${row.original.id}/history`
                )
              }
              disabled={!row.original.hasBeenEdited}
            >
              <History className="mr-2 h-4 w-4" />
              {t('table.actions.editHistory')}
              {(row.original.totalEdits || 0) > 0 && (
                <Badge
                  variant="outline"
                  className="ml-2 bg-orange-50 text-orange-700 border-orange-200 text-xs"
                >
                  {row.original.totalEdits}
                </Badge>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteDialog(true);
              }}
              className="text-destructive focus:text-destructive"
            >
              <X className="mr-2 h-4 w-4" />
              {t('table.actions.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('table.actions.deleteConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('table.actions.deleteConfirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowDeleteDialog(false)}>
              {t('table.actions.deleteConfirmCancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowDeleteDialog(false);
                onDeleteResponse(row.original.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('table.actions.deleteConfirmConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

interface ResponseGradeSummary {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status: string;
}

/**
 * Native Quiz (epic #289, Story 11): Score + Status columns. Only ever called
 * when quizEnabled is true — createResponsesColumns skips this pair entirely
 * for a non-quiz form, satisfying the additive guarantee (no columns, no
 * extra rendering work).
 */
const createGradeColumns = (
  onViewGrade: ((responseId: string) => void) | undefined,
  quizGradeRelease: string | undefined,
  t: CreateResponsesColumnsOptions['t']
): ColumnDef<FormResponse>[] => {
  const scoreColumn: ColumnDef<FormResponse> = {
    id: 'score',
    accessorFn: (row) => (row as any).responseGrade?.percentage,
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t('table.columns.score')} />
    ),
    cell: ({ row }) => {
      const grade = (row.original as any).responseGrade as ResponseGradeSummary | undefined;
      if (!grade) {
        return <span className="text-sm text-muted-foreground italic">{t('table.grade.notGraded')}</span>;
      }
      return (
        <button
          type="button"
          className="text-sm font-medium text-primary hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            onViewGrade?.(row.original.id);
          }}
        >
          {t('table.grade.scoreFormat', {
            values: {
              score: grade.score,
              maxScore: grade.maxScore,
              percentage: Math.round(grade.percentage),
            },
          })}
        </button>
      );
    },
    enableSorting: true,
    enableHiding: true,
    size: 140,
  };

  const statusColumn: ColumnDef<FormResponse> = {
    id: 'gradeStatus',
    accessorFn: (row) => (row as any).responseGrade?.status,
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t('table.columns.status')} />
    ),
    cell: ({ row }) => {
      const grade = (row.original as any).responseGrade as ResponseGradeSummary | undefined;
      if (!grade) {
        return <span className="text-sm text-muted-foreground">—</span>;
      }
      // Native Quiz — completes the afterReview flow: an owner scanning this
      // column needs to see at a glance which grades are still private.
      const releaseBadge =
        quizGradeRelease === 'afterReview' ? (
          <Badge
            variant="outline"
            className={
              grade.status === 'RELEASED'
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }
          >
            {grade.status === 'RELEASED' ? t('table.grade.released') : t('table.grade.notReleased')}
          </Badge>
        ) : null;

      if (grade.status === 'NEEDS_REVIEW') {
        return (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
              {t('table.grade.statusNeedsReview')}
            </Badge>
            {releaseBadge}
          </div>
        );
      }
      return (
        <div className="flex items-center gap-1.5 flex-wrap">
          {grade.passed ? (
            <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
              {t('table.grade.statusPassed')}
            </Badge>
          ) : (
            <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">
              {t('table.grade.statusFailed')}
            </Badge>
          )}
          {releaseBadge}
        </div>
      );
    },
    enableSorting: true,
    enableHiding: true,
    size: 190,
  };

  return [scoreColumn, statusColumn];
};

/**
 * Create actions column
 * Note: This uses a React component internally that needs navigate context
 */
const createActionsColumn = (
  formId: string,
  onDeleteResponse: (responseId: string) => void,
  quizEnabled: boolean,
  onViewGrade: ((responseId: string) => void) | undefined,
  t: CreateResponsesColumnsOptions['t']
): ColumnDef<FormResponse> => {
  return {
    id: 'actions',
    header: () => (
      <div className="text-center">{t('table.columns.actions')}</div>
    ),
    cell: ({ row }) => (
      <ResponsesActionsCell
        row={row}
        formId={formId}
        onDeleteResponse={onDeleteResponse}
        quizEnabled={quizEnabled}
        onViewGrade={onViewGrade}
        t={t}
      />
    ),
    enableSorting: false,
    enableHiding: false,
    size: 80,
  };
};

/**
 * Main function to create all columns for the responses table
 */
export const createResponsesColumns = ({
  formSchema,
  formId,
  pluginsData,
  locale,
  formTags = [],
  generators = [],
  onPluginClick,
  onDeleteResponse,
  responses = [],
  answeredDeletedFieldIds,
  showRespondentEmail = false,
  quizEnabled = false,
  quizGradeRelease,
  onViewGrade,
  t,
}: CreateResponsesColumnsOptions): ColumnDef<FormResponse>[] => {
  if (!formSchema) return [];

  const deserializedSchema: FormSchema = deserializeFormSchema(formSchema);

  const metaColumns = createBaseColumns(locale, t);

  const selectColumn: ColumnDef<FormResponse> = {
    id: 'select',
    header: ({ table }) => (
      <div className="flex items-center justify-center px-1" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={table.getIsAllPageRowsSelected()}
          onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          aria-label={t('table.selectAll')}
        />
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center justify-center px-1" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(v) => row.toggleSelected(!!v)}
          aria-label={t('table.selectRow')}
        />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
    size: 44,
  };

  const tagsColumn: ColumnDef<FormResponse> = {
    id: 'tags',
    accessorFn: (row) => (row as any).tags,
    header: ({ column }) => (
      <TFColumnHeader
        column={column}
        icon={
          <BaseIconChip bg="#f0fdf4" color="#16a34a">
            <Tag className="h-4 w-4" />
          </BaseIconChip>
        }
        title={t('table.columns.tags')}
      />
    ),
    cell: ({ row }) => (
      <TagsCell
        response={row.original as any}
        formId={formId}
        formTags={formTags}
        t={t}
      />
    ),
    enableSorting: false,
    enableHiding: true,
    size: 220,
  };

  const respondentEmailColumn: ColumnDef<FormResponse> = {
    id: 'respondentEmail',
    accessorFn: (row) => (row as any).respondentEmail,
    header: ({ column }) => (
      <TFColumnHeader
        column={column}
        icon={
          <BaseIconChip bg="#dbeafe" color="#1d4ed8">
            <AtSign className="h-4 w-4" />
          </BaseIconChip>
        }
        title={t('table.columns.respondentEmail')}
      />
    ),
    cell: ({ row }) => {
      const email = (row.original as any).respondentEmail as string | undefined;
      return email ? (
        <span className="text-sm truncate">{email}</span>
      ) : (
        <span className="text-sm text-muted-foreground">—</span>
      );
    },
    // respondentEmail isn't in the backend's allowedSortFields (responseService.ts),
    // so a sort click here would silently no-op / fall back to submittedAt — same
    // reason tagsColumn below has sorting disabled.
    enableSorting: false,
    enableHiding: true,
    size: 220,
  };

  // Field columns
  const fieldColumns = createFieldColumns(deserializedSchema, responses, answeredDeletedFieldIds, t, locale);

  // Native Quiz (epic #289, Story 11): Score/Status columns — built ONLY
  // when quizEnabled. Additive guarantee: a non-quiz form gets an empty
  // array here, so its column set/layout is unchanged from before.
  const gradeColumns = quizEnabled ? createGradeColumns(onViewGrade, quizGradeRelease, t) : [];

  // Plugin columns — pass full plugin instances so column titles can be
  // derived from each plugin's stored config (e.g. quiz columnName setting)
  const enabledPluginInstances: PluginInstance[] =
    pluginsData?.formPlugins
      ?.filter((plugin: any) => plugin.enabled)
      ?.map((plugin: any) => ({
        type: plugin.type,
        id: plugin.id,
        config: plugin.config ?? {},
      })) || [];

  const pluginColumns = getPluginColumns<FormResponse>(
    enabledPluginInstances,
    onPluginClick
  );

  // PDF Generator columns — one per enabled generator, header defaults to the
  // generator's name when no custom columnName is set. The cell handles its
  // own generate/download state (see PdfGeneratorResultCell).
  const generatorColumns: ColumnDef<FormResponse>[] = generators.map((generator) => ({
    id: `pdf-generator-${generator.id}`,
    header: ({ column }) => (
      <TFColumnHeader
        column={column}
        icon={
          <BaseIconChip bg="#f5f3ff" color="#7c3aed">
            <Wand2 className="h-4 w-4" />
          </BaseIconChip>
        }
        title={generator.columnName || generator.name}
      />
    ),
    cell: ({ row }) => (
      <PdfGeneratorResultCell generatorId={generator.id} responseId={row.original.id} />
    ),
    enableSorting: false,
    enableHiding: true,
    size: 90,
  }));

  // Actions column
  const actionsColumn = createActionsColumn(formId, onDeleteResponse, quizEnabled, onViewGrade, t);

  // Checkbox first, then respondent email, field/plugin/generator columns, Submitted At + Edit Status, tags, actions
  return [
    selectColumn,
    ...(showRespondentEmail ? [respondentEmailColumn] : []),
    ...fieldColumns,
    ...pluginColumns,
    ...generatorColumns,
    ...gradeColumns,
    ...metaColumns,
    tagsColumn,
    actionsColumn,
  ];
};
