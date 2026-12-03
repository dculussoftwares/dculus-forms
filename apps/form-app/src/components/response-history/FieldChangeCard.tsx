import React from 'react';
import { parseCalendarDate } from '@dculus/utils';
import { ResponseFieldChange, ChangeType, formatAddressValue, formatRankingValue, formatStoredTime } from '@dculus/types';
import {
  Card,
  CardContent,
  Badge,
  Separator
} from '@dculus/ui';
import {
  Plus,
  Minus,
  Edit3,
  FileText,
  Mail,
  Hash,
  Calendar,
  CheckSquare,
  Circle,
  Square,
  Type,
  Link,
  Clock,
  ToggleLeft,
  SlidersHorizontal,
  Images,
  PenTool,
  Table,
  MapPin,
  ListOrdered
} from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

interface FieldChangeCardProps {
  fieldChange: ResponseFieldChange;
}

export const FieldChangeCard: React.FC<FieldChangeCardProps> = ({
  fieldChange
}) => {
  const { t } = useTranslation('responseHistory');
  
  const getChangeTypeColor = (changeType: ChangeType) => {
    switch (changeType) {
      case ChangeType.ADD:
        return 'bg-green-100 text-green-800 border-green-200';
      case ChangeType.UPDATE:
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case ChangeType.DELETE:
        return 'bg-[var(--tf-error-bg)] text-destructive border-[var(--tf-error-bg-lg)]';
      default:
        return 'bg-background text-primary border-[var(--tf-border-medium)]';
    }
  };

  const getChangeTypeIcon = (changeType: ChangeType) => {
    switch (changeType) {
      case ChangeType.ADD:
        return <Plus className="h-3 w-3" />;
      case ChangeType.UPDATE:
        return <Edit3 className="h-3 w-3" />;
      case ChangeType.DELETE:
        return <Minus className="h-3 w-3" />;
      default:
        return <Edit3 className="h-3 w-3" />;
    }
  };

  const getFieldTypeIcon = (fieldType: string) => {
    switch (fieldType) {
      case 'text_input_field':
      case 'text_area_field':
        return <Type className="h-4 w-4" />;
      case 'email_field':
        return <Mail className="h-4 w-4" />;
      case 'number_field':
        return <Hash className="h-4 w-4" />;
      case 'date_field':
        return <Calendar className="h-4 w-4" />;
      case 'checkbox_field':
        return <CheckSquare className="h-4 w-4" />;
      case 'radio_field':
        return <Circle className="h-4 w-4" />;
      case 'select_field':
        return <Square className="h-4 w-4" />;
      case 'url_field':
        return <Link className="h-4 w-4" />;
      case 'time_field':
        return <Clock className="h-4 w-4" />;
      case 'slider_field':
        return <SlidersHorizontal className="h-4 w-4" />;
      case 'image_choice_field':
        return <Images className="h-4 w-4" />;
      case 'yes_no_field':
        return <ToggleLeft className="h-4 w-4" />;
      case 'signature_field':
        return <PenTool className="h-4 w-4" />;
      case 'matrix_field':
        return <Table className="h-4 w-4" />;
      case 'address_field':
        return <MapPin className="h-4 w-4" />;
      case 'ranking_field':
        return <ListOrdered className="h-4 w-4" />;
      case 'rich_text_field':
        return <FileText className="h-4 w-4" />;
      default:
        return <Type className="h-4 w-4" />;
    }
  };

  const formatValue = (value: any, fieldType: string): string => {
    if (value === null || value === undefined) {
      return t('fieldChangeCard.empty');
    }

    if (Array.isArray(value)) {
      return value.length > 0 ? value.join(', ') : t('fieldChangeCard.empty');
    }

    if (typeof value === 'object') {
      return JSON.stringify(value, null, 2);
    }

    if (typeof value === 'boolean') {
      return value ? t('fieldChangeCard.yes') : t('fieldChangeCard.no');
    }

    if (typeof value === 'string' && value.trim() === '') {
      return t('fieldChangeCard.empty');
    }

    // Format based on field type
    switch (fieldType) {
      case 'date_field':
        try {
          // YYYY-MM-DD stored value — parse as local date to avoid UTC day shift
          if (/^\d{4}-\d{2}-\d{2}/.test(String(value))) {
            return parseCalendarDate(String(value)).toLocaleDateString();
          }
          return new Date(value as string).toLocaleDateString();
        } catch {
          return String(value);
        }
      case 'email_field':
        return String(value);
      case 'number_field':
        return isNaN(Number(value)) ? String(value) : Number(value).toLocaleString();
      case 'rating_field':
        return String(value);
      case 'time_field':
        return formatStoredTime(value);
      case 'address_field':
        // An object of parts: one line, in display order
        return formatAddressValue(value);
      case 'ranking_field':
        return formatRankingValue(value);
      case 'yes_no_field':
        // Custom button labels aren't known here; the stored answer is always yes or no
        return value === 'yes' ? t('fieldChangeCard.yes') : value === 'no' ? t('fieldChangeCard.no') : String(value);
      default:
        return String(value);
    }
  };

  const getValueDisplayClass = (changeType: ChangeType, isOldValue: boolean) => {
    if (changeType === ChangeType.ADD && isOldValue) {
      return 'text-muted-foreground italic';
    }
    if (changeType === ChangeType.DELETE && !isOldValue) {
      return 'text-muted-foreground italic';
    }
    if (changeType === ChangeType.UPDATE) {
      return isOldValue ? 'text-destructive bg-[var(--tf-error-bg)]' : 'text-green-600 bg-green-50';
    }
    return '';
  };

  const truncateValue = (value: string, maxLength: number = 100): string => {
    if (value.length <= maxLength) return value;
    return value.substring(0, maxLength) + '...';
  };

  const isLongText = (value: string): boolean => {
    return value.length > 100 || value.includes('\n');
  };

  const renderValue = (value: any, fieldType: string, changeType: ChangeType, isOldValue: boolean) => {
    const formattedValue = formatValue(value, fieldType);
    const displayClass = getValueDisplayClass(changeType, isOldValue);

    if (formattedValue === t('fieldChangeCard.empty')) {
      return (
        <span className={`italic text-muted-foreground ${displayClass}`}>
          {formattedValue}
        </span>
      );
    }

    if (isLongText(formattedValue)) {
      return (
        <div className={`font-mono text-sm whitespace-pre-wrap break-words ${displayClass} p-2 rounded border`}>
          {truncateValue(formattedValue, 300)}
        </div>
      );
    }

    return (
      <span className={`font-mono text-sm ${displayClass} px-1 rounded`}>
        {truncateValue(formattedValue)}
      </span>
    );
  };

  return (
    <Card className="border-l-4 border-l-gray-200">
      <CardContent className="p-4">
        {/* Field Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-2">
            {getFieldTypeIcon(fieldChange.fieldType)}
            <span className="font-medium text-primary">
              {fieldChange.fieldLabel}
            </span>
            <Badge
              variant="outline"
              className={getChangeTypeColor(fieldChange.changeType)}
            >
              {getChangeTypeIcon(fieldChange.changeType)}
              <span className="ml-1">{fieldChange.changeType}</span>
            </Badge>
          </div>

          {/* Character change indicator for text fields */}
          {fieldChange.valueChangeSize !== undefined && fieldChange.valueChangeSize > 0 && (
            <Badge variant="outline" className="text-xs">
              {fieldChange.changeType === ChangeType.UPDATE ? '±' : ''}
              {t('fieldChangeCard.labels.chars', { values: { count: fieldChange.valueChangeSize } })}
            </Badge>
          )}
        </div>

        {/* Value Changes */}
        <div className="space-y-3">
          {fieldChange.changeType === ChangeType.UPDATE && (
            <>
              {/* Before Value */}
              <div>
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">
                  {t('fieldChangeCard.labels.before')}
                </div>
                {renderValue(
                  fieldChange.previousValue,
                  fieldChange.fieldType,
                  fieldChange.changeType,
                  true
                )}
              </div>

              <Separator />

              {/* After Value */}
              <div>
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">
                  {t('fieldChangeCard.labels.after')}
                </div>
                {renderValue(
                  fieldChange.newValue,
                  fieldChange.fieldType,
                  fieldChange.changeType,
                  false
                )}
              </div>
            </>
          )}

          {fieldChange.changeType === ChangeType.ADD && (
            <div>
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">
                {t('fieldChangeCard.labels.addedValue')}
              </div>
              {renderValue(
                fieldChange.newValue,
                fieldChange.fieldType,
                fieldChange.changeType,
                false
              )}
            </div>
          )}

          {fieldChange.changeType === ChangeType.DELETE && (
            <div>
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">
                {t('fieldChangeCard.labels.removedValue')}
              </div>
              {renderValue(
                fieldChange.previousValue,
                fieldChange.fieldType,
                fieldChange.changeType,
                true
              )}
            </div>
          )}
        </div>

        {/* Field metadata */}
        <div className="mt-3 pt-2 border-t border-gray-100">
          <div className="text-xs text-muted-foreground">
            {t('fieldChangeCard.labels.fieldId')} <code className="bg-background px-1 rounded">{fieldChange.fieldId}</code>
            <span className="mx-2">•</span>
            {t('fieldChangeCard.labels.type')} <span className="capitalize">{fieldChange.fieldType.replace('_', ' ')}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};