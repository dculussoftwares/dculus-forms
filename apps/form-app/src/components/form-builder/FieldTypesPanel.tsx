import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { FieldType } from '@dculus/types';
import { Card } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { useFormPermissions } from '../../hooks/useFormPermissions';
import { useTranslation } from '../../hooks/useTranslation';
import { useFieldCreation } from '../../hooks/useFieldCreation';
import { useFormBuilderStore } from '../../store/useFormBuilderStore';
import { useGridLayoutEnabled } from '../../contexts/GridLayoutFlagContext';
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
  Upload,
  Phone,
  Link,
  Clock,
  ToggleLeft,
  SlidersHorizontal,
  Images,
  MapPin,
  ListOrdered,
  Star,
  PenTool,
  Table,
  EyeOff,
  Square,
  Columns2,
  Columns3,
} from 'lucide-react';

export { matchesFieldSearch } from './field-library/fieldSearch';

export interface FieldTypeConfig {
  type: FieldType;
  label: string;
  description: string;
  icon: React.ReactNode;
  category: 'input' | 'choice' | 'content' | 'advanced' | 'layout';
  /** Grid tiles share FieldType.GRID_FIELD and differ only by their column count. */
  preset?: { columns: number };
  /** Locale-independent test id slug; tiles without one keep the label-derived id. */
  testIdSlug?: string;
}

/** Unique per tile: grid presets share a type, and dnd-kit ids / React keys must not collide. */
export const getFieldTypeKey = (fieldType: FieldTypeConfig): string =>
  fieldType.preset ? `${fieldType.type}-${fieldType.preset.columns}` : fieldType.type;

export const getFieldTypesConfig = (t: (key: string) => string): FieldTypeConfig[] => [
  // Input Fields
  {
    type: FieldType.TEXT_INPUT_FIELD,
    label: t('fieldTypes.shortText.label'),
    description: t('fieldTypes.shortText.description'),
    icon: <Type className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.TEXT_AREA_FIELD,
    label: t('fieldTypes.longText.label'),
    description: t('fieldTypes.longText.description'),
    icon: <FileText className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.EMAIL_FIELD,
    label: t('fieldTypes.email.label'),
    description: t('fieldTypes.email.description'),
    icon: <Mail className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.NUMBER_FIELD,
    label: t('fieldTypes.number.label'),
    description: t('fieldTypes.number.description'),
    icon: <Hash className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.DATE_FIELD,
    label: t('fieldTypes.date.label'),
    description: t('fieldTypes.date.description'),
    icon: <Calendar className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.PHONE_NUMBER_FIELD,
    label: t('fieldTypes.phone.label'),
    description: t('fieldTypes.phone.description'),
    icon: <Phone className="w-5 h-5" />,
    category: 'input',
  },
  {
    type: FieldType.URL_FIELD,
    label: t('fieldTypes.url.label'),
    description: t('fieldTypes.url.description'),
    icon: <Link className="w-5 h-5" />,
    category: 'input',
    testIdSlug: 'url',
  },
  {
    type: FieldType.TIME_FIELD,
    label: t('fieldTypes.time.label'),
    description: t('fieldTypes.time.description'),
    icon: <Clock className="w-5 h-5" />,
    category: 'input',
    testIdSlug: 'time',
  },
  {
    type: FieldType.ADDRESS_FIELD,
    label: t('fieldTypes.address.label'),
    description: t('fieldTypes.address.description'),
    icon: <MapPin className="w-5 h-5" />,
    category: 'input',
    testIdSlug: 'address',
  },

  // Choice Fields
  {
    type: FieldType.SELECT_FIELD,
    label: t('fieldTypes.dropdown.label'),
    description: t('fieldTypes.dropdown.description'),
    icon: <ChevronDown className="w-5 h-5" />,
    category: 'choice',
  },
  {
    type: FieldType.RADIO_FIELD,
    label: t('fieldTypes.radio.label'),
    description: t('fieldTypes.radio.description'),
    icon: <Circle className="w-5 h-5" />,
    category: 'choice',
  },
  {
    type: FieldType.CHECKBOX_FIELD,
    label: t('fieldTypes.checkbox.label'),
    description: t('fieldTypes.checkbox.description'),
    icon: <CheckSquare className="w-5 h-5" />,
    category: 'choice',
  },
  {
    type: FieldType.YES_NO_FIELD,
    label: t('fieldTypes.yesNo.label'),
    description: t('fieldTypes.yesNo.description'),
    icon: <ToggleLeft className="w-5 h-5" />,
    category: 'choice',
    testIdSlug: 'yes-no',
  },
  {
    type: FieldType.IMAGE_CHOICE_FIELD,
    label: t('fieldTypes.imageChoice.label'),
    description: t('fieldTypes.imageChoice.description'),
    icon: <Images className="w-5 h-5" />,
    category: 'choice',
    testIdSlug: 'image-choice',
  },
  {
    type: FieldType.SLIDER_FIELD,
    label: t('fieldTypes.slider.label'),
    description: t('fieldTypes.slider.description'),
    icon: <SlidersHorizontal className="w-5 h-5" />,
    category: 'choice',
    testIdSlug: 'slider',
  },
  {
    type: FieldType.RANKING_FIELD,
    label: t('fieldTypes.ranking.label'),
    description: t('fieldTypes.ranking.description'),
    icon: <ListOrdered className="w-5 h-5" />,
    category: 'choice',
    testIdSlug: 'ranking',
  },
  {
    type: FieldType.RATING_FIELD,
    label: t('fieldTypes.rating.label'),
    description: t('fieldTypes.rating.description'),
    icon: <Star className="w-5 h-5" />,
    category: 'choice',
  },
  {
    type: FieldType.MATRIX_FIELD,
    label: t('fieldTypes.matrix.label'),
    description: t('fieldTypes.matrix.description'),
    icon: <Table className="w-5 h-5" />,
    category: 'choice',
    testIdSlug: 'matrix',
  },

  // Content Fields
  {
    type: FieldType.RICH_TEXT_FIELD,
    label: t('fieldTypes.richText.label'),
    description: t('fieldTypes.richText.description'),
    icon: <FileCode className="w-5 h-5" />,
    category: 'content',
  },

  // Advanced Fields
  {
    type: FieldType.FILE_UPLOAD_FIELD,
    label: t('fieldTypes.fileUpload.label'),
    description: t('fieldTypes.fileUpload.description'),
    icon: <Upload className="w-5 h-5" />,
    category: 'advanced',
  },
  {
    type: FieldType.HIDDEN_FIELD,
    label: t('fieldTypes.hidden.label'),
    description: t('fieldTypes.hidden.description'),
    icon: <EyeOff className="w-5 h-5" />,
    category: 'advanced',
    testIdSlug: 'hidden-field',
  },
  {
    type: FieldType.SIGNATURE_FIELD,
    label: t('fieldTypes.signature.label'),
    description: t('fieldTypes.signature.description'),
    icon: <PenTool className="w-5 h-5" />,
    category: 'advanced',
    testIdSlug: 'signature',
  },
];

export const getLayoutFieldTypesConfig = (t: (key: string) => string): FieldTypeConfig[] => [
  {
    type: FieldType.GRID_FIELD,
    label: t('fieldTypes.oneColumn.label'),
    description: t('fieldTypes.oneColumn.description'),
    icon: <Square className="w-5 h-5" />,
    category: 'layout',
    preset: { columns: 1 },
    testIdSlug: '1-column',
  },
  {
    type: FieldType.GRID_FIELD,
    label: t('fieldTypes.twoColumns.label'),
    description: t('fieldTypes.twoColumns.description'),
    icon: <Columns2 className="w-5 h-5" />,
    category: 'layout',
    preset: { columns: 2 },
    testIdSlug: '2-columns',
  },
  {
    type: FieldType.GRID_FIELD,
    label: t('fieldTypes.threeColumns.label'),
    description: t('fieldTypes.threeColumns.description'),
    icon: <Columns3 className="w-5 h-5" />,
    category: 'layout',
    preset: { columns: 3 },
    testIdSlug: '3-columns',
  },
];

/** The palette's tiles: today's field types, plus the layout tiles when grid layout is enabled. */
export const getPaletteFieldTypesConfig = (
  t: (key: string) => string,
  gridLayoutEnabled: boolean
): FieldTypeConfig[] =>
  gridLayoutEnabled
    ? [...getFieldTypesConfig(t), ...getLayoutFieldTypesConfig(t)]
    : getFieldTypesConfig(t);

// Dark variants are explicit here for the same reason as in
// shared/fieldTypeVisuals: these are hardcoded light pastels, and form-app's
// `.dark` block defines no `--tf-*` overrides, so without them a dark-mode tile
// stays a light pastel carrying a near-black glyph. Dimming the tile and
// brightening the glyph keeps the field library consistent with the journey rail
// and the Logic tab, which use `getCategoryColor`.
export const getCategoriesConfig = (t: (key: string) => string) => ({
  input: {
    label: t('categories.input'),
    color:
      'bg-[#f8cdd8] text-[#3c323e] border-[rgba(248,205,216,0.6)] dark:bg-[rgba(248,205,216,0.16)] dark:text-[#f5bccd] dark:border-[rgba(248,205,216,0.28)]',
  },
  choice: {
    label: t('categories.choice'),
    color:
      'bg-[#ddd6fa] text-[#5c2e6b] border-[rgba(221,214,250,0.6)] dark:bg-[rgba(221,214,250,0.16)] dark:text-[#cfc4f8] dark:border-[rgba(221,214,250,0.28)]',
  },
  content: {
    label: t('categories.content'),
    color:
      'bg-[#c9ece3] text-[#177767] border-[rgba(23,119,103,0.25)] dark:bg-[rgba(201,236,227,0.16)] dark:text-[#a8e2d3] dark:border-[rgba(201,236,227,0.28)]',
  },
  advanced: {
    label: t('categories.advanced'),
    color:
      'bg-[#fbe19d] text-[#8b6a18] border-[rgba(251,225,157,0.6)] dark:bg-[rgba(251,225,157,0.16)] dark:text-[#f3d489] dark:border-[rgba(251,225,157,0.28)]',
  },
  layout: {
    label: t('categories.layout'),
    color:
      'bg-[var(--tf-icon-gray)] text-foreground border-[rgba(81,76,84,0.15)] dark:bg-[rgba(222,220,222,0.14)] dark:text-gray-200 dark:border-[rgba(222,220,222,0.28)]',
  },
});

// Shared component for displaying field type content
interface FieldTypeDisplayProps {
  fieldType: FieldTypeConfig;
  isDragging?: boolean;
  isOverlay?: boolean;
  categories?: ReturnType<typeof getCategoriesConfig>;
}

const FieldTypeDisplay: React.FC<FieldTypeDisplayProps> = ({
  fieldType,
  isDragging = false,
  isOverlay = false,
  categories,
}) => {
  return (
    <Card
      className={cn(
        'h-full p-3',
        isOverlay
          ? 'border-[rgba(81,76,84,0.20)] bg-white shadow-md transition-none'
          : cn(
              'border-[var(--tf-border-medium)] bg-white dark:bg-card',
              'hover:border-[rgba(81,76,84,0.22)] hover:bg-[var(--tf-faint)] hover:shadow-sm',
              'dark:hover:border-white/[0.15]',
              isDragging
                ? 'border-[rgba(81,76,84,0.28)] bg-[var(--tf-faint)] shadow-sm transition-none'
                : 'transition-all duration-150'
            )
      )}
    >
      <div className="flex items-start space-x-2.5">
        <div
          className={cn(
            'p-1.5 rounded-lg flex-shrink-0',
            isOverlay
              ? 'bg-[var(--tf-icon-lavender)] text-[#5c2e6b] dark:bg-[rgba(221,214,250,0.16)] dark:text-[#cfc4f8]'
              : cn(
                  categories?.[fieldType.category as keyof typeof categories]?.color || 'bg-[var(--tf-icon-gray)] text-foreground',
                  isDragging
                    ? 'transition-none'
                    : 'transition-colors duration-150'
                )
          )}
        >
          {fieldType.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div
            className={cn(
              'text-sm font-medium',
              isOverlay
                ? 'text-[#3c323e] dark:text-white'
                : cn(
                    isDragging
                      ? 'text-[#3c323e] dark:text-white'
                      : 'text-[#4c414e] dark:text-white'
                  )
            )}
          >
            {fieldType.label}
          </div>
          <div className="text-xs text-[#655d67] dark:text-gray-400 mt-0.5 leading-tight line-clamp-2">
            {fieldType.description}
          </div>
        </div>
      </div>
    </Card>
  );
};

export interface DraggableFieldTypeProps {
  fieldType: FieldTypeConfig;
  categories: ReturnType<typeof getCategoriesConfig>;
  onAdd?: () => void;
  /** Distinguishes draggable/testid namespaces when more than one FieldTypesPanel is
   * mounted at once (e.g. the rail's "Add content" popover alongside the temporary
   * left field-types column) — dnd-kit requires unique draggable ids. */
  idPrefix?: string;
}

export const DraggableFieldType: React.FC<DraggableFieldTypeProps> = ({
  fieldType,
  categories,
  onAdd,
  idPrefix = '',
}) => {
  const draggableId = `field-type-${idPrefix}${getFieldTypeKey(fieldType)}`;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: draggableId,
    data: {
      type: 'field-type',
      fieldType,
    },
  });

  return (
    <>
      {/* Inject CSS to completely disable transforms for field type elements */}
      <style>{`
        [data-draggable-id*="field-type-"] {
          transform: none !important;
          transition: none !important;
          position: static !important;
          left: auto !important;
          top: auto !important;
          will-change: auto !important;
        }

        [data-draggable-id*="field-type-"] * {
          transform: none !important;
          transition: none !important;
        }
      `}</style>

      <div
        ref={setNodeRef}
        data-draggable-id={draggableId}
        data-testid={`field-type-${idPrefix}${fieldType.testIdSlug ?? fieldType.label.replace(/\s+/g, '-').toLowerCase()}`}
        {...listeners}
        {...attributes}
        onClick={onAdd}
        className={cn(
          'group h-full cursor-grab active:cursor-grabbing',
          isDragging ? 'opacity-50' : ''
        )}
      >
        <FieldTypeDisplay
          fieldType={fieldType}
          isDragging={isDragging}
          categories={categories}
        />
      </div>
    </>
  );
};

interface FieldTypesPanelProps {
  className?: string;
  /** See DraggableFieldType's idPrefix — pass a unique prefix when mounting more
   * than one FieldTypesPanel at the same time. */
  idPrefix?: string;
}

export { FieldTypeDisplay };

export const FieldTypesPanel: React.FC<FieldTypesPanelProps> = ({
  className = '',
  idPrefix = '',
}) => {
  const permissions = useFormPermissions();
  const { t } = useTranslation('fieldTypesPanel');
  const { selectedPageId, addField } = useFormBuilderStore();
  const { createFieldData } = useFieldCreation();
  const gridLayoutEnabled = useGridLayoutEnabled();

  // Hide field types panel for viewers as they can't add fields
  if (!permissions.canAddFields()) {
    return null;
  }

  const FIELD_TYPES = getPaletteFieldTypesConfig(t, gridLayoutEnabled);
  const CATEGORIES = getCategoriesConfig(t);

  const groupedFields = FIELD_TYPES.reduce(
    (acc, field) => {
      if (!acc[field.category]) {
        acc[field.category] = [];
      }
      acc[field.category].push(field);
      return acc;
    },
    {} as Record<string, FieldTypeConfig[]>
  );

  return (
    <div className={cn('h-full flex flex-col overflow-hidden', className)}>
      {/* Header */}
      <div className="px-4 py-3.5" style={{ borderBottom: '1px solid var(--tf-border)' }}>
        <p className="text-xs font-semibold uppercase tracking-wider text-[#655d67]">
          {t('header.title')}
        </p>
      </div>

      {/* Field type list */}
      <div className="flex-1 overflow-y-auto">
        <div className="p-3 space-y-5">
          {Object.entries(groupedFields).map(([category, fields]) => (
            <div key={category}>
              {/* Category label */}
              <div className="flex items-center gap-1.5 mb-2 px-1">
                <span
                  className={cn(
                    'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border tracking-wide uppercase',
                    CATEGORIES[category as keyof typeof CATEGORIES].color
                  )}
                >
                  {CATEGORIES[category as keyof typeof CATEGORIES].label}
                </span>
              </div>

              <div className="space-y-1.5">
                {fields.map((fieldType) => (
                  <DraggableFieldType
                    key={getFieldTypeKey(fieldType)}
                    fieldType={fieldType}
                    categories={CATEGORIES}
                    idPrefix={idPrefix}
                    onAdd={selectedPageId ? () => addField(selectedPageId, fieldType.type as FieldType, createFieldData(fieldType)) : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default FieldTypesPanel;
