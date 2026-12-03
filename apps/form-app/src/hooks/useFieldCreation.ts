import { useCallback } from 'react';
import {
  ADDRESS_PARTS,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  FieldType,
  normalizeMatrixConfig,
  setColumnCount,
} from '@dculus/types';
import { FieldTypeConfig } from '../components/form-builder/FieldTypesPanel';

export const useFieldCreation = () => {
  const createFieldData = useCallback((fieldType: FieldTypeConfig) => {
    // A grid holds no answer: its only data is the equal split for the tile's column count
    if (fieldType.type === FieldType.GRID_FIELD) {
      return { columnWidths: setColumnCount([], fieldType.preset?.columns ?? 2) };
    }

    const baseData = {
      label: fieldType.label,
      required: false,
      placeholder: `Enter ${fieldType.label.toLowerCase()}`,
      defaultValue: '',
      prefix: '',
      hint: '',
    };

    // Add type-specific default data
    if (
      fieldType.type === FieldType.SELECT_FIELD ||
      fieldType.type === FieldType.RADIO_FIELD ||
      fieldType.type === FieldType.CHECKBOX_FIELD
    ) {
      return {
        ...baseData,
        options: ['Option 1', 'Option 2'],
        ...(fieldType.type === FieldType.SELECT_FIELD
          ? { multiple: false }
          : {}),
      };
    }

    // File upload field has specific structure (no placeholder/defaultValue)
    if (fieldType.type === FieldType.FILE_UPLOAD_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        allowedMimeTypes: [],
        maxFileSizeMb: 5,
        maxFiles: 1,
      };
    }

    // Rating field: five stars by default; no placeholder (it's a widget, not a text box)
    if (fieldType.type === FieldType.RATING_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        ratingStyle: 'stars' as const,
        minValue: 1,
        maxValue: 5,
      };
    }

    // Time and Yes/No are widgets, not text boxes: no placeholder. A new time field starts on the 12-hour display.
    if (fieldType.type === FieldType.TIME_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        timeFormat: '12h' as const,
      };
    }
    // Signature is a drawing pad and Matrix a grid of radios: neither has a placeholder
    if (fieldType.type === FieldType.SIGNATURE_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        allowTyped: true,
      };
    }
    if (fieldType.type === FieldType.MATRIX_FIELD) {
      const matrix = normalizeMatrixConfig({
        rows: DEFAULT_MATRIX_ROW_LABELS,
        columns: DEFAULT_MATRIX_COLUMN_LABELS,
      });
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        rows: matrix.rows,
        columns: matrix.columns,
        requireAllRows: true,
      };
    }
    if (fieldType.type === FieldType.YES_NO_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
      };
    }

    // Slider: a 0-100 track by default; a widget, so no placeholder. Image choice starts with two
    // option cards (no pictures yet: they show a placeholder until one is uploaded).
    if (fieldType.type === FieldType.SLIDER_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        minValue: 0,
        maxValue: 100,
        step: 1,
        showValue: true,
      };
    }
    if (fieldType.type === FieldType.IMAGE_CHOICE_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        options: ['Option 1', 'Option 2'],
        optionImages: ['', ''],
        multiple: false,
      };
    }

    // Address and Ranking are widgets, not text boxes: no placeholder. A new address asks for a street, city
    // and country (every part shown); a new ranking starts with three options to put in order.
    if (fieldType.type === FieldType.ADDRESS_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        shownParts: [...ADDRESS_PARTS],
        requiredParts: [...DEFAULT_ADDRESS_REQUIRED_PARTS],
      };
    }
    if (fieldType.type === FieldType.RANKING_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
        options: ['Option 1', 'Option 2', 'Option 3'],
      };
    }

    // Hidden field: nothing to type, so no placeholder. Without a param name it is filled by its id.
    if (fieldType.type === FieldType.HIDDEN_FIELD) {
      return {
        label: fieldType.label,
        required: false,
        hint: '',
        prefix: '',
        defaultValue: '',
      };
    }

    // Rich text field has different structure (non-fillable)
    if (fieldType.type === FieldType.RICH_TEXT_FIELD) {
      return {
        content: '<p>Enter your rich text content here...</p>',
      };
    }

    return baseData;
  }, []);

  return { createFieldData };
};
