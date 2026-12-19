import React from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@apollo/client/react';
import {
  Button,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@dculus/ui';
import { FillableFormField, FormResponse, FieldType, resolveLabelForDisplay, formatStoredTime, YesNoField, TimeField, MatrixField, formatMatrixAnswer, normalizeMatrixConfig } from '@dculus/types';
import { formatLocalizedYesNo, type YesNoLabelDefaults } from '../../lib/yesNoLabels';
import type { FormSchema } from '@dculus/types';
import { formatFieldValue } from '@dculus/utils';
import { Award, Edit2, FileDown, Loader2, Trash2 } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { TagsCell } from './TagsCell';
import { GeneratePdfButton } from './GeneratePdfButton';
import { ResponseFileLink } from './files/ResponseFileLink';
import { GET_FORM_TAGS } from '../../graphql/queries';

interface ResponseGradeSummary {
  score: number;
  maxScore: number;
  percentage: number;
}

interface ResponseDetailPanelProps {
  response: FormResponse | null;
  fillableFields: FillableFormField[];
  /** Whole schema (deleted fields included) so recalled labels read "Thanks [Full name]!". */
  formSchema?: Pick<FormSchema, 'pages'> | null;
  formId: string;
  open: boolean;
  onClose: () => void;
  onDelete: (responseId: string) => void;
  // Native Quiz — additive: both undefined/false for every non-quiz form, so
  // this banner never renders there (same guarantee as the table's Score/
  // Status columns and "Grade details" menu item).
  quizEnabled?: boolean;
  onViewGrade?: (responseId: string) => void;
  /** Bulk-download this response's files as a ZIP; omitted when the viewer may not. */
  onDownloadFiles?: (responseId: string) => void;
  isDownloadingFiles?: boolean;
  t: (key: string, options?: { values?: Record<string, string | number> }) => string;
}

const FieldValueDisplay: React.FC<{
  field: FillableFormField;
  value: unknown;
  noResponseLabel: string;
  yesNoDefaults: YesNoLabelDefaults;
}> = ({ field, value, noResponseLabel, yesNoDefaults }) => {
  if (value === undefined || value === null || value === '') {
    return <span className="text-xs italic text-muted-foreground">{noResponseLabel}</span>;
  }

  // A drawn signature is a stored PNG, opened like any uploaded file
  if (field.type === FieldType.FILE_UPLOAD_FIELD || field.type === FieldType.SIGNATURE_FIELD) {
    const keys: string[] = Array.isArray(value) ? value : [String(value)];
    return (
      <div className="flex flex-col gap-1">
        {keys.map((key, idx) => (
          <ResponseFileLink key={idx} fileKey={key} />
        ))}
      </div>
    );
  }

  // One line per row: "Statement: Agree"
  if (field.type === FieldType.MATRIX_FIELD) {
    const lines = formatMatrixAnswer(normalizeMatrixConfig(field as MatrixField), value, '\n').split('\n').filter(Boolean);
    if (lines.length === 0) {
      return <span className="text-xs italic text-muted-foreground">{noResponseLabel}</span>;
    }
    return (
      <ul className="flex flex-col gap-1 text-sm">
        {lines.map((line, idx) => (
          <li key={idx}>{line}</li>
        ))}
      </ul>
    );
  }

  // A stored URL is only a link when it is a plain http(s) address; anything else stays text
  if (field.type === FieldType.URL_FIELD && typeof value === 'string' && /^https?:\/\//i.test(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm text-primary underline break-all"
      >
        {value}
      </a>
    );
  }

  let formatted = formatFieldValue(value, field.type);
  // These two read the field's own settings (custom Yes/No labels, 12/24-hour display)
  if (field.type === FieldType.YES_NO_FIELD) formatted = formatLocalizedYesNo(value, field as YesNoField, yesNoDefaults);
  if (field.type === FieldType.TIME_FIELD) formatted = formatStoredTime(value, (field as TimeField).timeFormat);
  return <span className="text-sm">{formatted || <span className="italic text-muted-foreground">{noResponseLabel}</span>}</span>;
};

export const ResponseDetailPanel: React.FC<ResponseDetailPanelProps> = ({
  response,
  fillableFields,
  formSchema,
  formId,
  open,
  onClose,
  onDelete,
  quizEnabled,
  onViewGrade,
  onDownloadFiles,
  isDownloadingFiles,
  t,
}) => {
  const navigate = useNavigate();
  const { locale } = useLocale();

  const { data: tagsData } = useQuery(GET_FORM_TAGS, {
    variables: { formId },
    skip: !open || !formId,
  });
  const formTags = tagsData?.formTags ?? [];

  if (!response) return null;

  const submittedDate = new Date(response.submittedAt);
  const formattedDate = submittedDate.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const handleEdit = () => {
    onClose();
    navigate(`/dashboard/form/${formId}/responses/${response.id}/edit`);
  };

  const handleDelete = () => {
    onDelete(response.id);
    onClose();
  };

  // Swaps this panel for the grade drawer rather than stacking two right-side
  // panels — mirrors handleEdit's onClose()-then-navigate above.
  const handleViewGrade = () => {
    onClose();
    onViewGrade?.(response.id);
  };

  const fileCount = fillableFields
    .filter((field) => field.type === FieldType.FILE_UPLOAD_FIELD || field.type === FieldType.SIGNATURE_FIELD)
    .reduce((count, field) => {
      const value = (response.data as Record<string, unknown>)?.[field.id];
      return count + (Array.isArray(value) ? value.length : value ? 1 : 0);
    }, 0);

  const grade = quizEnabled ? (response as any).responseGrade as ResponseGradeSummary | undefined : undefined;

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-lg flex flex-col p-0 gap-0">
        <SheetHeader className="px-5 py-4 border-b">
          <SheetTitle className="text-sm font-semibold truncate">
            {t('table.columns.responseId')}: <span className="font-mono text-xs text-muted-foreground">{response.id}</span>
          </SheetTitle>
          <p className="text-xs text-muted-foreground mt-0.5">{formattedDate}</p>
          {response.hasBeenEdited && (
            <p className="text-xs text-muted-foreground">
              {t('table.editStatus.editBadgePlural', { values: { count: response.totalEdits ?? 0 } })}
            </p>
          )}
        </SheetHeader>

        {/* Native Quiz — grade banner: additive, only for quiz-enabled forms */}
        {quizEnabled && (
          <div
            className="px-5 py-3 border-b"
            style={{ backgroundColor: 'var(--tf-icon-lavender)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm min-w-0">
                <Award className="h-4 w-4 shrink-0" style={{ color: '#5c2e6b' }} />
                <span className="truncate">
                  {grade
                    ? t('table.grade.scoreFormat', {
                        values: { score: grade.score, maxScore: grade.maxScore, percentage: Math.round(grade.percentage) },
                      })
                    : t('table.grade.notGraded')}
                </span>
              </div>
              <Button
                variant="default"
                size="sm"
                onClick={handleViewGrade}
                disabled={!grade}
                className="shrink-0 gap-1.5"
              >
                <Award className="h-3.5 w-3.5" />
                {t('table.actions.gradeDetails')}
              </Button>
            </div>
            <p className="text-xs mt-1 pl-6" style={{ color: '#5c2e6b', opacity: 0.75 }}>
              {grade ? t('table.grade.detailsHint') : t('table.grade.notGradedHint')}
            </p>
          </div>
        )}

        {/* Tags section */}
        <div className="px-5 py-3 border-b">
          <p className="text-xs font-medium text-muted-foreground mb-2">{t('table.columns.tags')}</p>
          <div className="group">
            <TagsCell
              response={response as any}
              formId={formId}
              formTags={formTags}
              t={t}
            />
          </div>
        </div>

        {/* Field values */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {fillableFields.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('table.empty.noFields')}</p>
          ) : (
            fillableFields.map((field) => {
              const displayLabel = resolveLabelForDisplay(field.label, formSchema);
              return (
                <div key={field.id} className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground truncate" title={displayLabel}>
                    {displayLabel || field.id}
                  </p>
                  <div className="text-sm">
                    <FieldValueDisplay
                      field={field}
                      value={(response.data as Record<string, unknown>)?.[field.id]}
                      noResponseLabel={t('table.fieldResponses.noResponse')}
                      yesNoDefaults={{ yes: t('table.fieldResponses.yes'), no: t('table.fieldResponses.no') }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 px-5 py-4 border-t">
          <Button variant="outline" size="sm" onClick={handleEdit} className="gap-1.5">
            <Edit2 className="h-3.5 w-3.5" />
            {t('table.actions.edit')}
          </Button>
          <GeneratePdfButton formId={formId} responseId={response.id} />
          {onDownloadFiles && fileCount > 1 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onDownloadFiles(response.id)}
              disabled={isDownloadingFiles}
              className="gap-1.5"
            >
              {isDownloadingFiles ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
              {t('table.actions.downloadFiles', { values: { count: fileCount } })}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleDelete}
            className="gap-1.5 border-red-200 text-red-600 hover:bg-red-50 ml-auto"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('table.actions.delete')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
};
