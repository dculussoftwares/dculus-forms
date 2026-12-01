import React from 'react';
import {
  FormField,
  FillableFormField,
  NonFillableFormField,
  RichTextFormField,
  FieldType,
} from '@dculus/types';
import { cn, stripHtmlAndTruncate } from '@dculus/utils';
import { Card } from '@dculus/ui';
import { useReadableRecallText } from '../../hooks/useReadableRecallText';
import {
  Type,
  FileText,
  Mail,
  Hash,
  ChevronDown,
  Circle,
  CheckSquare,
  Calendar,
  FileCode,
  GripVertical,
  Upload,
  Phone,
  Star,
  Columns2,
} from 'lucide-react';

export type CompactFieldCardVariant = 'normal' | 'dragSource' | 'overlay';

interface CompactFieldCardProps {
  field: FormField;
  variant?: CompactFieldCardVariant;
  className?: string;
}

const FIELD_TYPE_LABELS: Partial<Record<FieldType, string>> = {
  [FieldType.TEXT_INPUT_FIELD]: 'Short Text',
  [FieldType.TEXT_AREA_FIELD]: 'Long Text',
  [FieldType.EMAIL_FIELD]: 'Email',
  [FieldType.NUMBER_FIELD]: 'Number',
  [FieldType.SELECT_FIELD]: 'Dropdown',
  [FieldType.RADIO_FIELD]: 'Radio',
  [FieldType.CHECKBOX_FIELD]: 'Checkbox',
  [FieldType.DATE_FIELD]: 'Date',
  [FieldType.RICH_TEXT_FIELD]: 'Rich Text',
  [FieldType.FILE_UPLOAD_FIELD]: 'File Upload',
  [FieldType.PHONE_NUMBER_FIELD]: 'Phone Number',
  [FieldType.RATING_FIELD]: 'Rating',
  [FieldType.GRID_FIELD]: 'Columns',
};

const getFieldIcon = (type: FieldType): React.ReactNode => {
  const iconClass = 'w-4 h-4';
  switch (type) {
    case FieldType.TEXT_INPUT_FIELD:
      return <Type className={iconClass} />;
    case FieldType.TEXT_AREA_FIELD:
      return <FileText className={iconClass} />;
    case FieldType.EMAIL_FIELD:
      return <Mail className={iconClass} />;
    case FieldType.NUMBER_FIELD:
      return <Hash className={iconClass} />;
    case FieldType.SELECT_FIELD:
      return <ChevronDown className={iconClass} />;
    case FieldType.RADIO_FIELD:
      return <Circle className={iconClass} />;
    case FieldType.CHECKBOX_FIELD:
      return <CheckSquare className={iconClass} />;
    case FieldType.DATE_FIELD:
      return <Calendar className={iconClass} />;
    case FieldType.FILE_UPLOAD_FIELD:
      return <Upload className={iconClass} />;
    case FieldType.RICH_TEXT_FIELD:
      return <FileCode className={iconClass} />;
    case FieldType.PHONE_NUMBER_FIELD:
      return <Phone className={iconClass} />;
    case FieldType.RATING_FIELD:
      return <Star className={iconClass} />;
    case FieldType.GRID_FIELD:
      return <Columns2 className={iconClass} />;
    default:
      return <Type className={iconClass} />;
  }
};

const getFieldLabel = (field: FormField): string => {
  // For fillable form fields, show the label
  if (field instanceof FillableFormField) {
    return field.label || FIELD_TYPE_LABELS[field.type] || 'Field';
  }

  // For non-fillable form fields
  if (field instanceof NonFillableFormField) {
    // For rich text fields, show content with ellipsis
    if (
      field.type === FieldType.RICH_TEXT_FIELD &&
      field instanceof RichTextFormField
    ) {
      const content = field.content;
      if (content && content.trim()) {
        return stripHtmlAndTruncate(content, content.length);
      }
      return 'Rich Text';
    }
  }

  return FIELD_TYPE_LABELS[field.type] || 'Field';
};

const truncateFieldLabel = (label: string, maxLength = 30): string =>
  label.length > maxLength ? `${label.slice(0, maxLength)}...` : label;

export const CompactFieldCard: React.FC<CompactFieldCardProps> = ({
  field,
  variant = 'normal',
  className = '',
}) => {
  const fieldTypeLabel = FIELD_TYPE_LABELS[field.type] || 'Field';
  const resolvedFieldLabel = useReadableRecallText(getFieldLabel(field));
  const fieldLabel =
    field instanceof RichTextFormField ? truncateFieldLabel(resolvedFieldLabel) : resolvedFieldLabel;

  // Determine if we should show the label (only if different from type label)
  const showLabel = fieldLabel !== fieldTypeLabel;

  // Variant-specific styles
  const getVariantStyles = () => {
    switch (variant) {
      case 'dragSource':
        // Collapsed placeholder where the dragged item originated
        return {
          container:
            'h-[52px] border-2 border-dashed border-blue-300 dark:border-blue-600 bg-blue-50/50 dark:bg-blue-950/30',
          content: 'opacity-40',
        };
      case 'overlay':
        // Phase 1D: The dragged item overlay - premium elevation and depth
        return {
          container:
            'h-[52px] border-2 border-solid border-blue-500 bg-white dark:bg-gray-800 shadow-2xl',
          content: '',
        };
      case 'normal':
      default:
        // Normal compact state during drag
        return {
          container:
            'h-[52px] border-2 border-dashed border-[var(--tf-border-strong)] dark:border-gray-600 bg-background dark:bg-gray-800/50 hover:border-gray-400 dark:hover:border-gray-500',
          content: '',
        };
    }
  };

  const styles = getVariantStyles();

  return (
    <Card
      data-testid={`compact-field-card-${field.id}`}
      data-variant={variant}
      className={cn(
        styles.container,
        'flex items-center px-3 py-2 rounded-lg transition-colors duration-150',
        className,
      )}
    >
      <div
        className={cn('flex items-center flex-1 min-w-0 space-x-3', styles.content)}
      >
        {/* Drag Handle (visual only in compact mode) */}
        <div className="flex-shrink-0 text-muted-foreground dark:text-gray-500">
          <GripVertical className="w-4 h-4" />
        </div>

        {/* Field Icon */}
        <div
          className={cn(
            'flex-shrink-0 p-1.5 rounded-lg',
            variant === 'overlay'
              ? 'bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400'
              : 'bg-gray-200 dark:bg-gray-700 text-foreground dark:text-gray-400',
          )}
        >
          {getFieldIcon(field.type)}
        </div>

        {/* Field Type Badge */}
        <span
          className={cn(
            'flex-shrink-0 px-2 py-0.5 text-xs font-medium rounded-full',
            variant === 'overlay'
              ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300'
              : 'bg-gray-200 text-foreground dark:bg-gray-700 dark:text-gray-400',
          )}
        >
          {fieldTypeLabel}
        </span>

        {/* Field Label (truncated) */}
        {showLabel && (
          <>
            <span className="flex-shrink-0 text-muted-foreground dark:text-gray-500">
              •
            </span>
            <span
              className={cn(
                'flex-1 min-w-0 truncate text-sm',
                variant === 'overlay'
                  ? 'text-primary dark:text-white font-medium'
                  : 'text-foreground dark:text-gray-400',
              )}
            >
              {fieldLabel}
            </span>
          </>
        )}
      </div>
    </Card>
  );
};

export default CompactFieldCard;
