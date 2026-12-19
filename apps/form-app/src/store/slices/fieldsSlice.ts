/**
 * Fields Slice
 *
 * Manages form fields within pages (CRUD, reorder, move between pages).
 * Depends on: collaborationSlice (for YJS operations), pagesSlice (for page lookups)
 */

import * as Y from 'yjs';
import { toastError } from '@dculus/ui';
import { clampSinglePickGrading } from '@dculus/types/quiz.js';
import { FieldsSlice, SliceCreator } from '../types/store.types';
import {
  FieldType,
  FIELD_TYPE_DEFAULT_GRADING_MODE,
  FieldGrading,
  FormField,
  FormPage,
  ADDRESS_PARTS,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  isGradableFieldType,
  normalizeMatrixConfig,
  sanitizeGridColumnWidths,
} from '@dculus/types';
import { getOrCreatePagesArray } from '../helpers/yjsHelpers';
import {
  createFormField,
  createYJSFieldMap,
  createGradingYMap,
  alignOptionImages,
  serializeFieldToYMap,
  generateUniqueId,
  visualToRawIndex,
  visualSlotToRawIndex,
} from '../helpers/fieldHelpers';
import {
  extractFieldData,
  FieldData,
} from '../collaboration/CollaborationManager';
import { createGridActions, involvesGrid } from './gridActions';
import { detectOptionRenames, renameAcceptedAnswers } from '../../utils/gradingSelection';

/**
 * Quiz answer keys reference choices by their text. When `updates.options` renames options, returns
 * the updates with the key following the rename (in `updates.grading` when it is part of this
 * save, otherwise in the stored grading map, in place). Reorders, additions and deletions leave
 * the key alone; a key left pointing at a deleted option is flagged by the builder as stale.
 */
const followOptionRenames = (fieldMap: Y.Map<any>, updates: Partial<FieldData>): Partial<FieldData> => {
  const nextOptions = updates.options;
  const storedOptions = fieldMap.get('options');
  if (!Array.isArray(nextOptions) || !(storedOptions instanceof Y.Array)) return updates;
  const previous = storedOptions.toArray() as string[];
  const renames = detectOptionRenames(
    previous,
    nextOptions.filter((option) => option && option.trim() !== '')
  );
  if (renames.size === 0) return updates;

  if (updates.grading) {
    return { ...updates, grading: renameAcceptedAnswers(updates.grading as FieldGrading, renames) };
  }
  const gradingMap = fieldMap.get('grading');
  const accepted = gradingMap instanceof Y.Map ? gradingMap.get('acceptedAnswers') : undefined;
  if (accepted instanceof Y.Array) {
    const current = accepted.toArray() as string[];
    const renamed = current.map((answer) => renames.get(answer) ?? answer);
    if (renamed.some((answer, index) => answer !== current[index])) {
      accepted.delete(0, accepted.length);
      accepted.push(renamed);
    }
  }
  return updates;
};

// In updateField, `null` clears a stored setting while `undefined` leaves it untouched.
const setOrClear = (map: Y.Map<any>, key: string, value: unknown) => {
  if (value === null) map.delete(key);
  else if (value !== undefined) map.set(key, value);
};

/**
 * Create the fields slice
 *
 * This slice manages all field operations including:
 * - Adding fields (at end or at specific index)
 * - Updating field properties
 * - Removing fields
 * - Reordering fields within a page
 * - Duplicating fields
 * - Moving fields between pages
 * - Copying fields to other pages
 */
export const createFieldsSlice: SliceCreator<FieldsSlice> = (_set, get) => {
  // Every structural action below starts with one `involvesGrid` branch; grid-less pages skip it
  const grid = createGridActions(get);

  return {
    ...grid.actions,

    /**
     * Add a field to a page
     *
     * Adds a new field at the end of the page's fields array.
     */
    addField: (
      pageId: string,
      fieldType: FieldType,
      fieldData: Partial<FieldData> = {}
    ) => {
      if (involvesGrid(get, [pageId], { type: fieldType, gridId: fieldData.gridId })) return grid.aware.addField(pageId, fieldType, fieldData);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        // Retry once after a short delay to handle race with connection setup
        setTimeout(() => {
          const { _getYDoc: getDoc, _isYJSReady: checkReady } = get() as any;
          const retryDoc = getDoc();
          if (retryDoc && checkReady()) {
            (get() as any).addField(pageId, fieldType, fieldData);
          } else {
            toastError('Not connected', 'Please wait for the collaboration server to connect, then try again.');
          }
        }, 1500);
        return;
      }

      const field = createFormField(fieldType, fieldData);
      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) {
        console.warn(`Page with id ${pageId} not found`);
        return;
      }

      const pageMap = pagesArray.get(pageIndex);
      let fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;

      if (!fieldsArray) {
        fieldsArray = new Y.Array();
        pageMap.set('fields', fieldsArray);
      }

      const fieldMap = serializeFieldToYMap(field);
      fieldsArray.push([fieldMap]);
    },

    /**
     * Add a field at a specific index
     *
     * Inserts a new field at the specified position in the page's fields array.
     */
    addFieldAtIndex: (
      pageId: string,
      fieldType: FieldType,
      fieldData: Partial<FieldData>,
      insertIndex: number
    ) => {
      if (involvesGrid(get, [pageId], { type: fieldType, gridId: fieldData?.gridId })) return grid.aware.addFieldAtIndex(pageId, fieldType, fieldData, insertIndex);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        // Retry once after a short delay to handle race with connection setup
        setTimeout(() => {
          const { _getYDoc: getDoc, _isYJSReady: checkReady } = get() as any;
          const retryDoc = getDoc();
          if (retryDoc && checkReady()) {
            (get() as any).addFieldAtIndex(pageId, fieldType, fieldData, insertIndex);
          } else {
            toastError('Not connected', 'Please wait for the collaboration server to connect, then try again.');
          }
        }, 1500);
        return;
      }

      const field = createFormField(fieldType, fieldData);
      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) {
        console.warn(`Page with id ${pageId} not found`);
        return;
      }

      const pageMap = pagesArray.get(pageIndex);
      let fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;

      if (!fieldsArray) {
        fieldsArray = new Y.Array();
        pageMap.set('fields', fieldsArray);
      }

      const fieldMap = serializeFieldToYMap(field);
      // insertIndex is a visual slot (counts only non-deleted fields); convert
      // to a raw Y.Array index so a drop lands in the intended slot even when
      // soft-deleted fields precede it.
      const rawIndex = visualSlotToRawIndex(fieldsArray, Math.max(0, insertIndex));

      if (rawIndex === fieldsArray.length) {
        fieldsArray.push([fieldMap]);
      } else {
        fieldsArray.insert(rawIndex, [fieldMap]);
      }
    },

    /**
     * Update a field's properties
     *
     * Updates specific properties of a field while preserving others.
     */
    updateField: (
      pageId: string,
      fieldId: string,
      updates: Partial<FieldData>
    ) => {
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) return;

      console.log(
        `🔄 FieldsSlice - Updating field ${fieldId} in page ${pageId}:`,
        {
          updates,
          isRichTextUpdate: updates.content !== undefined,
          richTextContent: updates.content
            ? updates.content.substring(0, 100) + '...'
            : 'N/A',
        }
      );

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);

      if (pageIndex === -1) return;

      const pageMap = pagesArray.get(pageIndex);
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      const fieldIndex = fieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);

      if (fieldIndex === -1) return;

      const fieldMap = fieldsArray.get(fieldIndex);

      // Wrap all property writes in a single transaction so remote collaborators
      // never see a partially-updated field.
      ydoc.transact(() => {
      const fieldType = fieldMap.get('type');

      // An answer key stores option text, so renaming an option must carry its key along
      const effectiveUpdates = followOptionRenames(fieldMap, updates);

      // Get or create validation map
      let validationMap = fieldMap.get('validation');
      if (fieldType !== FieldType.GRID_FIELD && (!validationMap || !(validationMap instanceof Y.Map))) {
        validationMap = new Y.Map();
        validationMap.set('required', false);
        if (
          fieldType === FieldType.TEXT_INPUT_FIELD ||
          fieldType === FieldType.TEXT_AREA_FIELD
        ) {
          validationMap.set('type', FieldType.TEXT_FIELD_VALIDATION);
        } else if (fieldType === FieldType.CHECKBOX_FIELD) {
          validationMap.set('type', FieldType.CHECKBOX_FIELD_VALIDATION);
        } else {
          validationMap.set('type', FieldType.FILLABLE_FORM_FIELD);
        }
        fieldMap.set('validation', validationMap);
      }

      Object.entries(effectiveUpdates).forEach(([key, value]) => {
        // A grid holds no answer, so it has no validation map for these keys to write to
        if (
          fieldType === FieldType.GRID_FIELD &&
          (key === 'validation' || key === 'required' || key === 'min' || key === 'max')
        ) {
          return;
        }
        console.log(`📝 FieldsSlice - Processing update key '${key}':`, {
          fieldId,
          key,
          value:
            key === 'content'
              ? typeof value === 'string'
                ? value.substring(0, 100) + '...'
                : value
              : value,
          valueType: typeof value,
          fieldType,
        });

        if (key === 'optionImages' && Array.isArray(value)) {
          // A plain array replaced as one value; drops the slots `options` drops below so the two stay parallel
          fieldMap.set('optionImages', alignOptionImages(updates.options, value));
        } else if (key === 'options' && Array.isArray(value)) {
          const optionsArray = new Y.Array();
          value
            .filter((option) => option && option.trim() !== '')
            .forEach((option: string) => optionsArray.push([option]));
          fieldMap.set('options', optionsArray);
        } else if (key === 'allowedMimeTypes' && Array.isArray(value)) {
          const mimeArray = new Y.Array();
          value.forEach((mime: string) => mimeArray.push([mime]));
          fieldMap.set('allowedMimeTypes', mimeArray);
        } else if ((key === 'rows' || key === 'columns') && Array.isArray(value) && fieldType === FieldType.MATRIX_FIELD) {
          // Matrix rows/columns are one plain array each (ids must survive reorder/duplicate), never a Y.Array
          const config = normalizeMatrixConfig({ [key]: value });
          fieldMap.set(key, key === 'rows' ? config.rows : config.columns);
        } else if (key === 'grading' && value) {
          // `grading` is a nested shape (acceptedAnswers/text/numeric/set are their own
          // Y.Array/Y.Map, same as `createYJSFieldMap` builds for a new field) — a plain
          // `fieldMap.set('grading', value)` would store a bare JS object instead, which
          // CollaborationManager's `extractGrading` (expects a Y.Map) then can't read back,
          // silently losing the answer key on the next reload despite persisting fine.
          // `value` undefined (untouched, non-quiz field) falls through to the generic
          // `value !== undefined` branch below and skips entirely — no write at all.
          //
          // Update the existing grading Y.Map in place when there is one, rather than
          // `fieldMap.set('grading', new Y.Map())` — keeps the map's own identity
          // stable instead of orphaning it every save. createGradingYMap still clears
          // and fully rewrites the map's keys from this save's complete snapshot (see
          // its own doc comment) — like every other field property in this function
          // (options, validation, ...), this is a whole-field-settings-panel save, not
          // a keystroke-level collab merge, so a concurrent edit to a different part of
          // the same field's grading can still be overwritten by whichever save lands
          // second. Fixing that for real needs per-key diffing, which is out of scope here.
          const existingGradingMap = fieldMap.get('grading');
          if (existingGradingMap instanceof Y.Map) {
            createGradingYMap(value as FieldGrading, existingGradingMap);
          } else {
            fieldMap.set('grading', createGradingYMap(value as FieldGrading));
          }
        } else if (
          key === 'defaultValue' &&
          Array.isArray(value) &&
          fieldType === FieldType.CHECKBOX_FIELD
        ) {
          // Handle checkbox defaultValue arrays
          const defaultValueArray = new Y.Array();
          value
            .filter((val) => val && val.trim() !== '')
            .forEach((val: string) => defaultValueArray.push([val]));
          fieldMap.set('defaultValue', defaultValueArray);
        } else if (
          key === 'validation' &&
          value &&
          typeof value === 'object' &&
          !Array.isArray(value)
        ) {
          // Handle validation object from field editor
          const validationData = value as any;
          console.log(
            `🔄 Setting validation.required to: ${validationData.required} for field ${fieldId}`
          );
          if (validationData.required !== undefined) {
            validationMap.set('required', validationData.required);
          }
          if (
            fieldType === FieldType.TEXT_INPUT_FIELD ||
            fieldType === FieldType.TEXT_AREA_FIELD
          ) {
            setOrClear(validationMap, 'minLength', validationData.minLength);
            setOrClear(validationMap, 'maxLength', validationData.maxLength);
            // Deserialization falls back to these legacy copies, which would resurrect a cleared limit
            if (validationData.minLength !== undefined) fieldMap.delete('min');
            if (validationData.maxLength !== undefined) fieldMap.delete('max');
          } else if (fieldType === FieldType.CHECKBOX_FIELD) {
            setOrClear(validationMap, 'minSelections', validationData.minSelections);
            setOrClear(validationMap, 'maxSelections', validationData.maxSelections);
          }
        } else if (key === 'required') {
          // Update validation required field (fallback for direct required updates)
          validationMap.set('required', value);
        } else if (
          key === 'min' &&
          (fieldType === FieldType.TEXT_INPUT_FIELD ||
            fieldType === FieldType.TEXT_AREA_FIELD)
        ) {
          // For text fields, min maps to minLength in validation (fallback for old format)
          setOrClear(validationMap, 'minLength', value);
          if (value !== undefined) fieldMap.delete('min');
        } else if (
          key === 'max' &&
          (fieldType === FieldType.TEXT_INPUT_FIELD ||
            fieldType === FieldType.TEXT_AREA_FIELD)
        ) {
          // For text fields, max maps to maxLength in validation (fallback for old format)
          setOrClear(validationMap, 'maxLength', value);
          if (value !== undefined) fieldMap.delete('max');
        } else if (key === 'columnWidths' && Array.isArray(value)) {
          // Replaced as one plain array so concurrent resizes cannot interleave into a sum other than 100
          fieldMap.set('columnWidths', sanitizeGridColumnWidths(value));
        } else if (value === null) {
          if (key !== 'id' && key !== 'type') fieldMap.delete(key);
        } else if (value !== undefined) {
          console.log(`✅ FieldsSlice - Setting field property:`, {
            fieldId,
            key,
            value: key === 'content' ? `[${value.length} chars]` : value,
          });
          fieldMap.set(key, value);
        }
      });
      }); // end ydoc.transact
    },

    /**
     * Remove a field from a page
     */
    removeField: (pageId: string, fieldId: string): boolean => {
      if (involvesGrid(get, [pageId], { id: fieldId })) return grid.aware.removeField(pageId, fieldId);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) return false;

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;

      if (!pagesArray) {
        console.warn('YJS formSchema pages array not found');
        return false;
      }
      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);

      if (pageIndex === -1) return false;

      const pageMap = pagesArray.get(pageIndex);
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      const fieldIndex = fieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);

      if (fieldIndex !== -1) {
        ydoc.transact(() => {
          fieldsArray.get(fieldIndex).set('deleted', true);
        });
        return true;
      }
      return false;
    },

    /**
     * Convert a field to a different type.
     *
     * Implemented as delete-old + create-new at the same index. The new field gets a NEW id
     * (via createFormField) — keeping the old id would leave responses, analytics, table, and
     * exports holding values of the old type's shape under that id. Label/required/placeholder/
     * hint always carry over; type-specific properties (options, min/max, date bounds) carry over
     * only when BOTH the old and new types support them (e.g. dropdown→checkbox keeps options).
     * Done in one transaction so collaborators never see a half-converted state.
     */
    convertFieldType: (pageId: string, fieldId: string, newType: FieldType) => {
      if (involvesGrid(get, [pageId], { id: fieldId, type: newType })) return grid.aware.convertFieldType(pageId, fieldId, newType);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        toastError('Connection lost', 'Please wait — reconnecting to the collaboration server.');
        return;
      }

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;
      if (!pagesArray) return;

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) return;

      const pageMap = pagesArray.get(pageIndex);
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      if (!fieldsArray) return;

      const fieldIndex = fieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);
      if (fieldIndex === -1) return;

      // Capture compatible properties from the existing field before removing it.
      const oldFieldMap = fieldsArray.get(fieldIndex);
      const oldData = extractFieldData(oldFieldMap);
      const oldType = oldData.type;

      // Ranking joins: its options are the same list of labels (no answer key carries over: it isn't gradable)
      const CHOICE_TYPES = [FieldType.SELECT_FIELD, FieldType.RADIO_FIELD, FieldType.CHECKBOX_FIELD, FieldType.IMAGE_CHOICE_FIELD, FieldType.RANKING_FIELD];
      const isChoice = (t: FieldType) => CHOICE_TYPES.includes(t);

      const carriedData: Partial<FieldData> = {
        label: oldData.label,
        hint: oldData.hint,
        placeholder: oldData.placeholder,
        required: oldData.validation?.required ?? false,
      };

      // A grid child stays in its column when its type changes
      if (oldData.gridId !== undefined) carriedData.gridId = oldData.gridId;
      if (oldData.gridColumn !== undefined) carriedData.gridColumn = oldData.gridColumn;

      // An address is a widget, not a text box: it starts like a new one (every part shown, a street, city
      // and country required) and has no placeholder to carry over
      if (newType === FieldType.ADDRESS_FIELD) {
        delete carriedData.placeholder;
        carriedData.shownParts = [...ADDRESS_PARTS];
        carriedData.requiredParts = [...DEFAULT_ADDRESS_REQUIRED_PARTS];
      }

      // Carry options when converting between choice types (dropdown ↔ radio ↔ checkbox).
      if (isChoice(oldType) && isChoice(newType) && Array.isArray(oldData.options) && oldData.options.length > 0) {
        carriedData.options = oldData.options;
      }
      // Carry numeric bounds between number fields.
      if (oldType === FieldType.NUMBER_FIELD && newType === FieldType.NUMBER_FIELD) {
        if (oldData.min != null) carriedData.min = oldData.min;
        if (oldData.max != null) carriedData.max = oldData.max;
      }
      // Carry date bounds between date fields.
      if (oldType === FieldType.DATE_FIELD && newType === FieldType.DATE_FIELD) {
        if (oldData.minDate != null) carriedData.minDate = oldData.minDate;
        if (oldData.maxDate != null) carriedData.maxDate = oldData.maxDate;
      }

      // Carry the answer key only when the new type's default grading mode matches
      // the grading's own mode — e.g. radio_field -> select_field (both 'exact').
      // Otherwise drop it: a stale key on an incompatible field (e.g. select_field ->
      // file_upload_field, 'exact' vs 'manual') is worse than no key at all.
      // A Yes/No key holds the stored keys 'yes'/'no' while a radio key holds option labels,
      // so a key never crosses into or out of a Yes/No field even though both are 'exact'.
      if (
        oldData.grading &&
        isGradableFieldType(newType) &&
        oldData.grading.mode === FIELD_TYPE_DEFAULT_GRADING_MODE[newType] &&
        oldType !== FieldType.YES_NO_FIELD &&
        newType !== FieldType.YES_NO_FIELD
      ) {
        carriedData.grading = oldData.grading;
        // An image choice field starts single-pick, so a checkbox key of several answers
        // would be impossible to match
        if (newType === FieldType.IMAGE_CHOICE_FIELD) {
          carriedData.grading = clampSinglePickGrading(carriedData.grading);
        }
      }

      const newField = createFormField(newType, carriedData);
      const newFieldMap = serializeFieldToYMap(newField);

      ydoc.transact(() => {
        fieldsArray.delete(fieldIndex, 1);
        if (fieldIndex >= fieldsArray.length) {
          fieldsArray.push([newFieldMap]);
        } else {
          fieldsArray.insert(fieldIndex, [newFieldMap]);
        }
      });
    },

    /**
     * Reorder fields within a page
     *
     * Moves a field from one position to another within the same page.
     * Uses atomic move operation wrapped in transaction for CRDT safety.
     */
    reorderFields: (pageId: string, oldIndex: number, newIndex: number) => {
      if (involvesGrid(get, [pageId])) return grid.aware.reorderFields(pageId, oldIndex, newIndex);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        toastError('Connection lost', 'Please wait — reconnecting to the collaboration server.');
        return;
      }

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;

      if (!pagesArray) {
        console.warn('Cannot reorder fields: pages array not found');
        return;
      }

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) {
        console.warn(`Page with id ${pageId} not found`);
        return;
      }

      const pageMap = pagesArray.get(pageIndex);
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;

      if (!fieldsArray) {
        console.warn('Fields array not found for page');
        return;
      }

      const rawOldIndex = visualToRawIndex(fieldsArray, oldIndex);
      const rawNewIndex = visualToRawIndex(fieldsArray, newIndex);

      if (rawOldIndex === -1 || rawNewIndex === -1) {
        console.warn(
          `Invalid field reorder indices: oldIndex=${oldIndex} (raw=${rawOldIndex}), newIndex=${newIndex} (raw=${rawNewIndex}), fieldsLength=${fieldsArray.length}`
        );
        return;
      }

      if (rawOldIndex === rawNewIndex) return;

      console.log(
        `Reordering field from visual index ${oldIndex} (raw ${rawOldIndex}) to visual index ${newIndex} (raw ${rawNewIndex}) in page ${pageId}`
      );

      // Atomic move operation wrapped in transaction
      // This is CRDT-safe and produces only 2 observer events (1 delete + 1 insert)
      ydoc.transact(() => {
        // Extract the field data from old position
        const fieldData = extractFieldData(fieldsArray.get(rawOldIndex));

        // Remove from old position
        fieldsArray.delete(rawOldIndex, 1);

        // Insert at the target visual position in the post-deletion array.
        // rawNewIndex is the desired final slot in the original array; after
        // deleting at rawOldIndex the correct insert index is simply rawNewIndex
        // (no direction-based ±1 adjustment — that was causing downward moves
        // to land one position too early, e.g. [B,A,C] instead of [B,C,A]).
        const adjustedNewIndex = rawNewIndex;
        const fieldMap = createYJSFieldMap(fieldData);
        fieldsArray.insert(adjustedNewIndex, [fieldMap]);
      });
    },

    /**
     * Duplicate a field within the same page
     *
     * Creates a copy of the field with a new ID and "(Copy)" suffix.
     */
    duplicateField: (pageId: string, fieldId: string) => {
      if (involvesGrid(get, [pageId], { id: fieldId })) return grid.aware.duplicateField(pageId, fieldId);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) return;

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;

      if (!pagesArray) return;

      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) return;

      const pageMap = pagesArray.get(pageIndex);
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      const fieldIndex = fieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);

      if (fieldIndex === -1) return;

      const originalFieldMap = fieldsArray.get(fieldIndex);
      const fieldData = extractFieldData(originalFieldMap);

      fieldData.id = generateUniqueId();
      fieldData.label = `${fieldData.label} (Copy)`;

      const duplicateFieldMap = createYJSFieldMap(fieldData);
      fieldsArray.insert(fieldIndex + 1, [duplicateFieldMap]);
    },

    /**
     * Restore a deleted field (e.g. from Undo toast)
     */
    restoreField: (pageId: string, field: FormField, index: number): boolean => {
      if (involvesGrid(get, [pageId], field)) return grid.aware.restoreField(pageId, field, index);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        toastError('Connection lost', 'Please wait — reconnecting to the collaboration server.');
        return false;
      }

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);
      const pageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === pageId);
      if (pageIndex === -1) return false;

      const pageMap = pagesArray.get(pageIndex);
      let fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      if (!fieldsArray) {
        fieldsArray = new Y.Array();
        pageMap.set('fields', fieldsArray);
      }

      // If map already exists (e.g. soft-deleted by removeField), restore it directly
      // rather than inserting a duplicate ID map into the Y.Array
      const existingFieldIndex = fieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === field.id);
      if (existingFieldIndex !== -1) {
        // Already live (e.g. Cmd+Z restored it before the toast's Undo was clicked): do not
        // write again, or the no-op would land on the undo stack as a bogus step.
        if (fieldsArray.get(existingFieldIndex).get('deleted') !== true) return true;
        ydoc.transact(() => {
          fieldsArray.get(existingFieldIndex).set('deleted', false);
        });
        return true;
      }

      const fieldMap = serializeFieldToYMap(field);
      // index is the field's visual slot at delete time; convert to a raw
      // Y.Array index so it lands where the user expects, not skewed by any
      // soft-deleted fields that precede it.
      const rawIndex = visualSlotToRawIndex(fieldsArray, Math.max(0, index));
      if (rawIndex >= fieldsArray.length) {
        fieldsArray.push([fieldMap]);
      } else {
        fieldsArray.insert(rawIndex, [fieldMap]);
      }
      return true;
    },

    /**
     * Move a field from one page to another
     *
     * Removes the field from source page and adds it to target page.
     */
    moveFieldBetweenPages: (
      sourcePageId: string,
      targetPageId: string,
      fieldId: string,
      insertIndex?: number
    ) => {
      if (involvesGrid(get, [sourcePageId, targetPageId], { id: fieldId })) return grid.aware.moveFieldBetweenPages(sourcePageId, targetPageId, fieldId, insertIndex);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        toastError('Connection lost', 'Please wait — reconnecting to the collaboration server.');
        return;
      }

      if (sourcePageId === targetPageId) {
        console.warn(
          'Cannot move field to same page - use reorderFields instead'
        );
        return;
      }

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);

      // Find source and target pages
      const sourcePageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === sourcePageId);
      const targetPageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === targetPageId);

      if (sourcePageIndex === -1 || targetPageIndex === -1) {
        console.warn(
          `Page not found - source: ${sourcePageId}, target: ${targetPageId}`
        );
        return;
      }

      const sourcePageMap = pagesArray.get(sourcePageIndex);
      const targetPageMap = pagesArray.get(targetPageIndex);
      const sourceFieldsArray = sourcePageMap.get('fields') as Y.Array<
        Y.Map<any>
      >;
      const targetFieldsArray = targetPageMap.get('fields') as Y.Array<
        Y.Map<any>
      >;

      // Find the field to move
      const fieldIndex = sourceFieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);
      if (fieldIndex === -1) {
        console.warn(
          `Field ${fieldId} not found in source page ${sourcePageId}`
        );
        return;
      }

      // Extract the field data
      const fieldMap = sourceFieldsArray.get(fieldIndex);
      const fieldData = extractFieldData(fieldMap);

      console.log(
        `Moving field ${fieldId} from page ${sourcePageId} to page ${targetPageId} at index ${insertIndex || targetFieldsArray.length}`
      );

      // Wrap delete + insert in a single transaction so the field is never
      // simultaneously absent from both pages if the connection drops mid-operation.
      ydoc.transact(() => {
        // Remove field from source page
        sourceFieldsArray.delete(fieldIndex, 1);

        // Add field to target page at specified index. insertIndex is a
        // visual slot in the target page; convert to a raw Y.Array index.
        const newFieldMap = createYJSFieldMap(fieldData);
        const safeInsertIndex =
          insertIndex !== undefined
            ? visualSlotToRawIndex(targetFieldsArray, Math.max(0, insertIndex))
            : targetFieldsArray.length;

        if (safeInsertIndex === targetFieldsArray.length) {
          targetFieldsArray.push([newFieldMap]);
        } else {
          targetFieldsArray.insert(safeInsertIndex, [newFieldMap]);
        }
      });

      // If the moved field is the one currently selected, follow it to its new page
      // context instead of dropping back to a plain page-level selection (which is
      // what the generic setSelectedPage would do).
      const { selectedFieldId, setSelection } = get() as any;
      if (selectedFieldId === fieldId) {
        setSelection({ kind: 'field', fieldId, pageId: targetPageId });
      }
    },

    /**
     * Copy a field to another page
     *
     * Creates a duplicate of the field on the target page.
     */
    copyFieldToPage: (
      sourcePageId: string,
      targetPageId: string,
      fieldId: string
    ) => {
      if (involvesGrid(get, [sourcePageId, targetPageId], { id: fieldId })) return grid.aware.copyFieldToPage(sourcePageId, targetPageId, fieldId);
      const { _getYDoc, _isYJSReady } = get() as any;
      const ydoc = _getYDoc();
      const isReady = _isYJSReady();

      if (!ydoc || !isReady) {
        toastError('Connection lost', 'Please wait — reconnecting to the collaboration server.');
        return;
      }

      if (sourcePageId === targetPageId) {
        console.warn(
          'Cannot copy field to same page - use duplicateField instead'
        );
        return;
      }

      const formSchemaMap = ydoc.getMap('formSchema');
      const pagesArray = getOrCreatePagesArray(formSchemaMap);

      // Find source and target pages
      const sourcePageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === sourcePageId);
      const targetPageIndex = pagesArray
        .toArray()
        .findIndex((pageMap) => pageMap.get('id') === targetPageId);

      if (sourcePageIndex === -1 || targetPageIndex === -1) {
        console.warn(
          `Page not found - source: ${sourcePageId}, target: ${targetPageId}`
        );
        return;
      }

      const sourcePageMap = pagesArray.get(sourcePageIndex);
      const targetPageMap = pagesArray.get(targetPageIndex);
      const sourceFieldsArray = sourcePageMap.get('fields') as Y.Array<
        Y.Map<any>
      >;
      const targetFieldsArray = targetPageMap.get('fields') as Y.Array<
        Y.Map<any>
      >;

      // Find the field to copy
      const fieldIndex = sourceFieldsArray
        .toArray()
        .findIndex((fieldMap) => fieldMap.get('id') === fieldId);
      if (fieldIndex === -1) {
        console.warn(
          `Field ${fieldId} not found in source page ${sourcePageId}`
        );
        return;
      }

      // Extract the field data
      const originalFieldMap = sourceFieldsArray.get(fieldIndex);
      const fieldData = extractFieldData(originalFieldMap);

      // Create a copy with new ID and modified label
      fieldData.id = generateUniqueId();
      fieldData.label = `${fieldData.label} (Copy)`;

      console.log(
        `Copying field ${fieldId} from page ${sourcePageId} to page ${targetPageId}`
      );

      // Add the copied field to target page at the end
      const copiedFieldMap = createYJSFieldMap(fieldData);
      targetFieldsArray.push([copiedFieldMap]);
    },

    /**
     * Internal helper: Find field in all pages
     *
     * Returns both the page and field if found.
     */
    _findFieldInPages: (
      fieldId: string
    ): { page: FormPage; field: FormField } | null => {
      const { pages } = get() as any;

      for (const page of pages) {
        const field = page.fields.find((f: FormField) => f.id === fieldId);
        if (field) {
          return { page, field };
        }
      }
      return null;
    },
  };
};
