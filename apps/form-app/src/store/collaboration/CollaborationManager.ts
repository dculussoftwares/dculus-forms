import { HocuspocusProvider } from '@hocuspocus/provider';
import { getWebSocketUrl } from '../../lib/config';
import { getBearerToken } from '../../lib/auth-client';
import {
  type AddressPart,
  ConditionalRule,
  deserializeFormField,
  FieldGrading,
  FieldType,
  FormField,
  FormLayout,
  FormPage,
  normalizeRatingConfig,
  normalizeAddressConfig,
  normalizeTimeConfig,
  normalizeSliderConfig,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  normalizeMatrixConfig,
  normalizeSignatureConfig,
  type MatrixItem,
  sanitizeConditions,
  sanitizeDesignTokens,
  sanitizeCardOptions,
  sanitizeFieldGrading,
  sanitizeGridColumnWidths,
} from '@dculus/types';
import * as Y from 'yjs';
import { DEFAULT_LAYOUT } from '../helpers/defaultLayout';
import { translateOutsideReact } from '../../locales/storedLocale';

export type FieldData = {
  /** createFormField only: use this id instead of a new one. Never stored. */
  requestedId?: string;
  id: string;
  type: FieldType;
  label?: string;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  prefix?: string;
  suffix?: string;
  hint?: string;
  options?: string[];
  min?: number;
  max?: number;
  minDate?: string;
  maxDate?: string;
  validation?: any;
  content?: string;
  allowedMimeTypes?: string[];
  maxFileSizeMb?: number;
  maxFiles?: number;
  defaultCountry?: string;
  /** Hidden fields only: the URL parameter that fills the field. */
  paramName?: string;
  /** Rating fields only. */
  ratingStyle?: 'stars' | 'scale';
  minValue?: number;
  maxValue?: number;
  lowLabel?: string;
  highLabel?: string;
  /** Time fields only: the allowed window ("HH:mm") and how the picker is drawn. */
  minTime?: string;
  maxTime?: string;
  timeFormat?: '12h' | '24h';
  /** Yes/No fields only: the two button labels (the stored answer is always yes or no). */
  yesLabel?: string;
  noLabel?: string;
  /** Slider fields only (minValue/maxValue/lowLabel/highLabel are shared with Rating). */
  step?: number;
  showValue?: boolean;
  /** Image choice fields only: one image address per option (parallel to `options`), and the pick mode. */
  optionImages?: string[];
  multiple?: boolean;
  /** Matrix fields only: rows and columns with stable ids, stored as one plain array each. */
  rows?: MatrixItem[];
  columns?: MatrixItem[];
  requireAllRows?: boolean;
  /** Signature fields only: also offer typing a name. */
  allowTyped?: boolean;
  /** Address fields only: the shown / required sub-parts (plain lists) and the pre-filled country. */
  shownParts?: AddressPart[];
  requiredParts?: AddressPart[];
  deleted?: boolean;
  grading?: FieldGrading;
  /** Grid layout pointers; present only on fields that live in a grid. */
  gridId?: string;
  gridColumn?: number;
  /** Grid fields only. */
  columnWidths?: number[];
};

// A plain array as stored, or the plain contents of a Y.Array from an older or foreign writer
const toPlain = (value: any): unknown =>
  value && typeof value.toArray === 'function' ? value.toArray() : value;

// Converts a nested Y.Map (e.g. `grading.text`/`grading.numeric`/`grading.set`) into a
// plain object, leaving primitives untouched. Only used for grading's small,
// flat sub-option-objects — not a general Y-type deep-unwrap.
const yMapToPlainObject = (value: any): any => {
  if (!(value instanceof Y.Map)) return value;
  const plain: Record<string, any> = {};
  value.forEach((v, k) => {
    plain[k] = v;
  });
  return plain;
};

// Reads the `grading` Y.Map (built by createYJSFieldMap) back into a plain
// FieldGrading object, then re-validates it through sanitizeFieldGrading so
// downstream code only ever sees well-formed grading — mirrors the same
// trust-boundary treatment applied to conditions/quiz settings elsewhere.
// Returns undefined (never {}) when the field has no grading.
const extractGrading = (fieldMap: Y.Map<any>): FieldGrading | undefined => {
  const gradingYMap = fieldMap.get('grading');
  if (!(gradingYMap instanceof Y.Map)) return undefined;

  const plain: Record<string, any> = {};
  gradingYMap.forEach((value, key) => {
    if (key === 'acceptedAnswers') {
      plain[key] = value instanceof Y.Array ? value.toArray() : value;
    } else if (key === 'optionFeedback') {
      const arr = value instanceof Y.Array ? value.toArray() : value;
      plain[key] = Array.isArray(arr)
        ? arr.map((entry) => yMapToPlainObject(entry))
        : arr;
    } else if (key === 'text' || key === 'numeric' || key === 'set') {
      plain[key] = yMapToPlainObject(value);
    } else {
      plain[key] = value;
    }
  });

  return sanitizeFieldGrading(plain);
};

export const extractFieldData = (fieldMap: Y.Map<any>): FieldData => {
  const validationYMap = fieldMap.get('validation');
  let validation: any = null;

  if (validationYMap && validationYMap instanceof Y.Map) {
    validation = {
      required: validationYMap.get('required'),
      type: validationYMap.get('type'),
      minLength: validationYMap.get('minLength'),
      maxLength: validationYMap.get('maxLength'),
      minSelections: validationYMap.get('minSelections'),
      maxSelections: validationYMap.get('maxSelections'),
    };
  }

  let defaultValue = fieldMap.get('defaultValue') || '';
  const fieldType = fieldMap.get('type');

  if (fieldType === FieldType.CHECKBOX_FIELD) {
    const defaultValueData = fieldMap.get('defaultValue');
    if (defaultValueData && typeof defaultValueData.toArray === 'function') {
      defaultValue = defaultValueData.toArray();
    } else if (Array.isArray(defaultValueData)) {
      defaultValue = defaultValueData;
    } else if (typeof defaultValueData === 'string' && defaultValueData) {
      defaultValue = defaultValueData
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      defaultValue = [];
    }
  }

  const result: FieldData = {
    id: fieldMap.get('id') || '',
    type: fieldType || FieldType.TEXT_INPUT_FIELD,
    label: fieldMap.get('label') || '',
    required: validation?.required || fieldMap.get('required') || false,
    placeholder: fieldMap.get('placeholder') || '',
    defaultValue,
    prefix: fieldMap.get('prefix') || '',
    suffix: fieldMap.get('suffix') || '',
    hint: fieldMap.get('hint') || '',
    options: fieldMap.get('options')
      ? fieldMap.get('options').toArray()
      : undefined,
    min: validation?.minLength ?? fieldMap.get('min'),
    max: validation?.maxLength ?? fieldMap.get('max'),
    minDate: fieldMap.get('minDate'),
    maxDate: fieldMap.get('maxDate'),
    validation,
    allowedMimeTypes: fieldMap.get('allowedMimeTypes')
      ? fieldMap.get('allowedMimeTypes').toArray()
      : undefined,
    maxFileSizeMb: fieldMap.get('maxFileSizeMb'),
    maxFiles: fieldMap.get('maxFiles'),
    defaultCountry: fieldMap.get('defaultCountry') || undefined,
    deleted: fieldMap.get('deleted') || undefined,
    grading: extractGrading(fieldMap),
  };

  if (fieldType === FieldType.RATING_FIELD) {
    // Normalized on read so a hand-edited / stale document can never feed the UI an invalid range
    const rating = normalizeRatingConfig({
      ratingStyle: fieldMap.get('ratingStyle'),
      minValue: fieldMap.get('minValue'),
      maxValue: fieldMap.get('maxValue'),
    });
    result.ratingStyle = rating.ratingStyle;
    result.minValue = rating.minValue;
    result.maxValue = rating.maxValue;
    result.lowLabel = fieldMap.get('lowLabel') || undefined;
    result.highLabel = fieldMap.get('highLabel') || undefined;
  }

  if (fieldType === FieldType.TIME_FIELD) {
    // Normalized on read so a stale or hand-edited document never feeds the UI an invalid bound
    const time = normalizeTimeConfig({
      minTime: fieldMap.get('minTime'),
      maxTime: fieldMap.get('maxTime'),
      timeFormat: fieldMap.get('timeFormat'),
    });
    result.timeFormat = time.timeFormat;
    result.minTime = time.minTime;
    result.maxTime = time.maxTime;
  }

  if (fieldType === FieldType.MATRIX_FIELD) {
    // Plain arrays under non-toArray keys; normalized on read so a stale document never feeds the UI bad ids
    const matrix = normalizeMatrixConfig({
      rows: toPlain(fieldMap.get('rows')),
      columns: toPlain(fieldMap.get('columns')),
      requireAllRows: fieldMap.get('requireAllRows'),
    });
    result.rows = matrix.rows;
    result.columns = matrix.columns;
    result.requireAllRows = matrix.requireAllRows;
  }

  if (fieldType === FieldType.SIGNATURE_FIELD) {
    result.allowTyped = normalizeSignatureConfig({ allowTyped: fieldMap.get('allowTyped') }).allowTyped;
  }

  if (fieldType === FieldType.YES_NO_FIELD) {
    result.yesLabel = fieldMap.get('yesLabel') || undefined;
    result.noLabel = fieldMap.get('noLabel') || undefined;
  }

  if (fieldType === FieldType.SLIDER_FIELD) {
    // Normalized on read so a stale or hand-edited document never feeds the UI an invalid range
    const slider = normalizeSliderConfig({
      minValue: fieldMap.get('minValue'),
      maxValue: fieldMap.get('maxValue'),
      step: fieldMap.get('step'),
    });
    result.minValue = slider.minValue;
    result.maxValue = slider.maxValue;
    result.step = slider.step;
    // Only an explicit false hides the value, matching the class
    result.showValue = fieldMap.get('showValue') !== false;
    result.lowLabel = fieldMap.get('lowLabel') || undefined;
    result.highLabel = fieldMap.get('highLabel') || undefined;
  }

  if (fieldType === FieldType.IMAGE_CHOICE_FIELD) {
    // `optionImages` is a plain array replaced as one value (never a Y.Array, so no .toArray());
    // padded/trimmed to the options so the two always line up
    const choice = normalizeImageChoiceOptions(result.options, fieldMap.get('optionImages'));
    result.options = choice.options;
    result.optionImages = choice.optionImages;
    result.multiple = normalizeImageChoiceMultiple(fieldMap.get('multiple'));
  }

  if (fieldType === FieldType.ADDRESS_FIELD) {
    // Stored as plain lists; repaired on read so a stale or hand-edited document never feeds the UI a bad part list
    const rawParts = (key: string) => {
      const value = fieldMap.get(key);
      return value instanceof Y.Array ? value.toArray() : value;
    };
    const address = normalizeAddressConfig({
      shownParts: rawParts('shownParts'),
      requiredParts: rawParts('requiredParts'),
      defaultCountry: fieldMap.get('defaultCountry'),
    });
    result.shownParts = address.shownParts;
    result.requiredParts = address.requiredParts;
    result.defaultCountry = address.defaultCountry;
  }

  if (fieldType === FieldType.HIDDEN_FIELD) {
    result.paramName = fieldMap.get('paramName') || undefined;
  }

  if (fieldType === FieldType.RICH_TEXT_FIELD) {
    result.content = fieldMap.get('content') || '';
  }

  // Layout keys are added only when stored, so a field without a grid keeps today's shape.
  const gridId = fieldMap.get('gridId');
  if (gridId !== undefined) result.gridId = gridId;
  const gridColumn = fieldMap.get('gridColumn');
  if (gridColumn !== undefined) result.gridColumn = gridColumn;
  if (fieldType === FieldType.GRID_FIELD) {
    // Stored as a plain array; tolerate a Y.Array from an older or foreign writer
    result.columnWidths = sanitizeGridColumnWidths(fieldMap.get('columnWidths'));
  }

  if (fieldType === FieldType.FILE_UPLOAD_FIELD) {
    const allowedMimeTypesData = fieldMap.get('allowedMimeTypes');
    if (
      allowedMimeTypesData &&
      typeof allowedMimeTypesData.toArray === 'function'
    ) {
      result.allowedMimeTypes = allowedMimeTypesData.toArray();
    } else if (Array.isArray(allowedMimeTypesData)) {
      result.allowedMimeTypes = allowedMimeTypesData;
    }
    result.maxFileSizeMb = fieldMap.get('maxFileSizeMb');
    result.maxFiles = fieldMap.get('maxFiles');
  }

  return result;
};

const deserializePagesFromYJS = (
  pagesArray: Y.Array<Y.Map<any>>
): FormPage[] => {
  return pagesArray.toArray().map((pageMap, index) => {
    const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
    const pageId = pageMap.get('id') || `page-${index}`;

    const fields: FormField[] = fieldsArray
      ? fieldsArray.toArray().map((fieldMap) => {
          const fieldData = extractFieldData(fieldMap);

          const validationYMap = fieldMap.get('validation');
          let validationObj: any;

          if (validationYMap && validationYMap instanceof Y.Map) {
            validationObj = {
              required: validationYMap.get('required') || false,
              type: validationYMap.get('type') || FieldType.FILLABLE_FORM_FIELD,
              minLength: validationYMap.get('minLength'),
              maxLength: validationYMap.get('maxLength'),
              minSelections: validationYMap.get('minSelections'),
              maxSelections: validationYMap.get('maxSelections'),
            };
          } else {
            validationObj = {
              required: fieldData.required,
              type:
                fieldData.type === FieldType.TEXT_INPUT_FIELD ||
                fieldData.type === FieldType.TEXT_AREA_FIELD
                  ? FieldType.TEXT_FIELD_VALIDATION
                  : fieldData.type === FieldType.CHECKBOX_FIELD
                    ? FieldType.CHECKBOX_FIELD_VALIDATION
                    : FieldType.FILLABLE_FORM_FIELD,
              minLength: fieldData.min,
              maxLength: fieldData.max,
            };
          }

          const field = deserializeFormField({
            ...fieldData,
            validation: validationObj,
          });
          if (field && fieldData.deleted) field.deleted = true;
          return field;
        })
        .filter((f): f is FormField => f !== null && !f.deleted)
      : [];

    return {
      id: pageId,
      title: pageMap.get('title') || `${translateOutsideReact('common', 'defaultPageTitle')} ${index + 1}`,
      order: pageMap.get('order') ?? index,
      showPageName: pageMap.get('showPageName') ?? true,
      ...(pageMap.get('showPageNameChosen') && { showPageNameChosen: true }),
      fields,
    };
  });
};

type UpdateCallback = (
  pages: FormPage[],
  layout?: FormLayout,
  isShuffleEnabled?: boolean,
  conditions?: ConditionalRule[]
) => void;
type ConnectionCallback = (isConnected: boolean) => void;
type LoadingCallback = (isLoading: boolean) => void;

export class CollaborationManager {
  private ydoc: Y.Doc | null = null;
  private provider: HocuspocusProvider | null = null;
  private observerCleanups: Array<() => void> = [];
  private pageObserverCleanups: Array<() => void> = [];
  private fieldObserverCleanups: Array<() => void> = [];
  private fieldObserverMap: Map<string, Array<() => void>> = new Map();
  private updateQueued = false;
  private visibilityListener: (() => void) | null = null;
  private onlineListener: (() => void) | null = null;
  // HocuspocusProvider doesn't expose a `status` field of its own — it only
  // forwards its internal websocket wrapper's status as a "status" event —
  // so we track the latest value from that event instead of reading a
  // nonexistent property off the provider.
  private connectionStatus: 'connecting' | 'connected' | 'disconnected' = 'disconnected';

  constructor(
    private readonly updateCallback: UpdateCallback,
    private readonly connectionCallback: ConnectionCallback,
    private readonly loadingCallback: LoadingCallback
  ) {}

  async initialize(formId: string): Promise<void> {
    if (!formId || formId.trim() === '') {
      throw new Error('Invalid formId provided');
    }

    this.disconnect();

    this.loadingCallback(true);
    this.connectionCallback(false);

    try {
      if (!formId || formId.trim() === '') {
        throw new Error('CollaborationManager: formId must be a non-empty string');
      }
      // Sanitize to alphanumeric + hyphen/underscore — prevents malformed WebSocket paths
      const safeDocumentName = formId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeDocumentName) {
        throw new Error(`CollaborationManager: formId "${formId}" contains no valid characters`);
      }

      this.ydoc = new Y.Doc();
      const wsUrl = getWebSocketUrl();

      const authToken = getBearerToken();

      this.provider = new HocuspocusProvider({
        url: wsUrl,
        name: safeDocumentName,
        document: this.ydoc,
        token: authToken || undefined,
      });

      this.setupConnectionHandlers();
      this.setupObservers();
      this.setupWakeListeners();
    } catch (error) {
      console.error('Failed to initialize collaboration:', error);
      this.loadingCallback(false);
      this.connectionCallback(false);
      throw error;
    }
  }

  disconnect(): void {
    this.teardownWakeListeners();

    this.observerCleanups.forEach((cleanup) => cleanup());
    this.observerCleanups = [];
    this.clearPageObservers();
    this.clearFieldObservers();

    // Clean up all individual field observers
    this.fieldObserverMap.forEach((cleanups) => {
      cleanups.forEach((cleanup) => cleanup());
    });
    this.fieldObserverMap.clear();

    if (this.provider) {
      this.provider.disconnect();
      this.provider = null;
    }

    if (this.ydoc) {
      this.ydoc.destroy();
      this.ydoc = null;
    }

    this.connectionStatus = 'disconnected';
  }

  getYDoc(): Y.Doc | null {
    return this.ydoc;
  }

  isConnected(): boolean {
    return this.connectionStatus === 'connected';
  }

  /**
   * Nudges the existing provider to reconnect without destroying the YDoc
   * or the provider's own pending-message queue. HocuspocusProvider already
   * retries indefinitely with backoff in the background; this just tells it
   * to try immediately (e.g. on tab refocus, where the browser may have
   * throttled its backoff timers) rather than waiting out its own delay.
   * Safe to call when already connected/connecting — it's a no-op then.
   */
  reconnectNow(): void {
    this.provider?.connect();
  }

  // Force an immediate reconnect attempt when the tab regains focus/network,
  // since backgrounded tabs throttle timers and can leave the provider's own
  // backoff retry stalled for far longer than its nominal delay. Only fires
  // while fully `disconnected` — calling connect() while already
  // `connecting` would cancel and restart that in-flight retry.
  private setupWakeListeners(): void {
    this.visibilityListener = () => {
      if (document.visibilityState === 'visible' && this.connectionStatus === 'disconnected') {
        this.reconnectNow();
      }
    };
    this.onlineListener = () => {
      if (this.connectionStatus === 'disconnected') {
        this.reconnectNow();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityListener);
    window.addEventListener('online', this.onlineListener);
  }

  private teardownWakeListeners(): void {
    if (this.visibilityListener) {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    if (this.onlineListener) {
      window.removeEventListener('online', this.onlineListener);
      this.onlineListener = null;
    }
  }

  private setupConnectionHandlers(): void {
    if (!this.provider) return;

    const onConnect = () => {
      this.connectionCallback(true);
      this.scheduleUpdateFromYJS();
    };

    const onDisconnect = () => {
      this.connectionCallback(false);
    };

    const onSynced = () => {
      this.scheduleUpdateFromYJS();
      this.loadingCallback(false);
    };

    const onStatus = ({ status }: { status: string }) => {
      this.connectionStatus = status as 'connecting' | 'connected' | 'disconnected';
    };

    this.provider.on('connect', onConnect);
    this.provider.on('disconnect', onDisconnect);
    this.provider.on('synced', onSynced);
    this.provider.on('status', onStatus);

    this.observerCleanups.push(() => {
      this.provider?.off('connect', onConnect);
      this.provider?.off('disconnect', onDisconnect);
      this.provider?.off('synced', onSynced);
      this.provider?.off('status', onStatus);
    });
  }

  private setupObservers(): void {
    if (!this.ydoc) return;

    const formSchemaMap = this.ydoc.getMap('formSchema');

    const formSchemaObserver = (event: Y.YMapEvent<any>) => {
      this.scheduleUpdateFromYJS();

      if (event.keysChanged.has('pages')) {
        this.setupPageObservers();
      }
      if (event.keysChanged.has('conditions')) {
        this.setupConditionsObserver();
      }
      if (event.keysChanged.has('layout')) {
        this.setupLayoutObserver();
      }
    };

    formSchemaMap.observe(formSchemaObserver);
    this.observerCleanups.push(() =>
      formSchemaMap.unobserve(formSchemaObserver)
    );
    this.observerCleanups.push(() => {
      this.layoutObserverCleanup?.();
      this.layoutObserverCleanup = null;
    });

    this.setupPageObservers();
    this.setupConditionsObserver();
    this.setupLayoutObserver();
  }

  private layoutObserverCleanup: (() => void) | null = null;

  // Layout keys (theme, tokens, background…) are set inside the nested layout
  // map, which the formSchema observer above does not see. Without this, a
  // collaborator's style change, or a brand kit update pushed by the server,
  // only appeared after a reload.
  private setupLayoutObserver(): void {
    if (!this.ydoc) return;

    this.layoutObserverCleanup?.();
    this.layoutObserverCleanup = null;

    const layoutMap = this.ydoc.getMap('formSchema').get('layout');
    if (!(layoutMap instanceof Y.Map)) return;

    const layoutObserver = () => this.scheduleUpdateFromYJS();
    layoutMap.observe(layoutObserver);
    this.layoutObserverCleanup = () => layoutMap.unobserve(layoutObserver);
  }

  private conditionsObserverCleanup: (() => void) | null = null;

  // Rules are plain JSON entries, so a single array observer covers every
  // change (rule edits are whole-entry delete+insert operations)
  private setupConditionsObserver(): void {
    if (!this.ydoc) return;

    this.conditionsObserverCleanup?.();
    this.conditionsObserverCleanup = null;

    const conditionsArray = this.ydoc.getMap('formSchema').get('conditions');
    if (!(conditionsArray instanceof Y.Array)) return;

    const conditionsObserver = () => {
      this.scheduleUpdateFromYJS();
    };
    conditionsArray.observe(conditionsObserver);
    this.conditionsObserverCleanup = () =>
      conditionsArray.unobserve(conditionsObserver);
    this.observerCleanups.push(() => {
      this.conditionsObserverCleanup?.();
      this.conditionsObserverCleanup = null;
    });
  }

  private setupPageObservers(): void {
    if (!this.ydoc) return;

    this.clearPageObservers();
    this.clearFieldObservers();

    const formSchemaMap = this.ydoc.getMap('formSchema');
    const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;

    if (!pagesArray) return;

    const pagesObserver = (_event: Y.YArrayEvent<Y.Map<any>>) => {
      this.scheduleUpdateFromYJS();
      this.setupFieldObservers();
    };

    pagesArray.observe(pagesObserver);
    this.pageObserverCleanups.push(() => pagesArray.unobserve(pagesObserver));

    // Add observers for each individual page map to detect property changes (e.g., title)
    pagesArray.toArray().forEach((pageMap) => {
      const pageMapObserver = () => {
        this.scheduleUpdateFromYJS();
      };

      pageMap.observe(pageMapObserver);
      this.pageObserverCleanups.push(() => pageMap.unobserve(pageMapObserver));
    });

    this.setupFieldObservers();
  }

  private setupFieldObservers(): void {
    if (!this.ydoc) return;

    this.clearFieldObservers();

    const formSchemaMap = this.ydoc.getMap('formSchema');
    const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;

    if (!pagesArray) return;

    pagesArray.toArray().forEach((pageMap) => {
      const fieldsArray = pageMap.get('fields') as Y.Array<Y.Map<any>>;
      if (!fieldsArray) return;

      const fieldsObserver = () => {
        this.scheduleUpdateFromYJS();
        this.setupIndividualFieldObservers(fieldsArray);
      };

      fieldsArray.observe(fieldsObserver);
      this.fieldObserverCleanups.push(() =>
        fieldsArray.unobserve(fieldsObserver)
      );

      this.setupIndividualFieldObservers(fieldsArray);
    });
  }

  private setupIndividualFieldObservers(
    fieldsArray: Y.Array<Y.Map<any>>
  ): void {
    fieldsArray.toArray().forEach((fieldMap) => {
      const fieldId = fieldMap.get('id');
      if (!fieldId) return;

      // Clean up existing observers for this field
      const existingCleanups = this.fieldObserverMap.get(fieldId);
      if (existingCleanups) {
        existingCleanups.forEach((cleanup) => cleanup());
      }

      const cleanups: Array<() => void> = [];

      // Deep so nested-only writes (validation, grading, options) also refresh the store
      const fieldObserver = () => {
        this.scheduleUpdateFromYJS();
      };
      fieldMap.observeDeep(fieldObserver);
      cleanups.push(() => fieldMap.unobserveDeep(fieldObserver));

      // Store cleanups by field ID for surgical removal
      this.fieldObserverMap.set(fieldId, cleanups);
    });
  }

  private clearPageObservers(): void {
    this.pageObserverCleanups.forEach((cleanup) => cleanup());
    this.pageObserverCleanups = [];
  }

  private clearFieldObservers(): void {
    this.fieldObserverCleanups.forEach((cleanup) => cleanup());
    this.fieldObserverCleanups = [];
  }

  /** Rebuilds the store from the document now, for callers that build on their own edits in one tick. */
  syncNow(): void {
    this.updateFromYJS();
  }

  private scheduleUpdateFromYJS(): void {
    if (this.updateQueued) return;
    this.updateQueued = true;

    queueMicrotask(() => {
      this.updateQueued = false;
      this.updateFromYJS();
    });
  }

  private updateFromYJS(): void {
    if (!this.ydoc) return;

    const formSchemaMap = this.ydoc.getMap('formSchema');

    const pagesArray = formSchemaMap.get('pages') as Y.Array<Y.Map<any>>;
    const pages = pagesArray ? deserializePagesFromYJS(pagesArray) : [];

    const layoutMap = formSchemaMap.get('layout') as Y.Map<any>;
    let layout: FormLayout | undefined;

    if (layoutMap) {
      // Fall back to DEFAULT_LAYOUT values so this stays in sync with layoutSlice
      layout = {
        theme: layoutMap.get('theme') || DEFAULT_LAYOUT.theme,
        textColor: layoutMap.get('textColor') || DEFAULT_LAYOUT.textColor,
        spacing: layoutMap.get('spacing') || DEFAULT_LAYOUT.spacing,
        code: layoutMap.get('code') || DEFAULT_LAYOUT.code,
        content: layoutMap.get('content') ?? DEFAULT_LAYOUT.content,
        thankYouContent: layoutMap.get('thankYouContent') ?? DEFAULT_LAYOUT.thankYouContent,
        customBackGroundColor:
          layoutMap.get('customBackGroundColor') || DEFAULT_LAYOUT.customBackGroundColor,
        // `??` for text a user can clear: with the layout observer this readback runs
        // while they type, and `||` would put the default back into an emptied field
        customCTAButtonName:
          layoutMap.get('customCTAButtonName') ?? DEFAULT_LAYOUT.customCTAButtonName,
        backgroundImageKey: layoutMap.get('backgroundImageKey') || DEFAULT_LAYOUT.backgroundImageKey,
        backgroundVideoKey: layoutMap.get('backgroundVideoKey') || DEFAULT_LAYOUT.backgroundVideoKey,
        backgroundDominantColor:
          layoutMap.get('backgroundDominantColor') || DEFAULT_LAYOUT.backgroundDominantColor,
        pageMode: layoutMap.get('pageMode') || DEFAULT_LAYOUT.pageMode,
        isCustomBackgroundColorEnabled:
          layoutMap.get('isCustomBackgroundColorEnabled') ?? DEFAULT_LAYOUT.isCustomBackgroundColorEnabled,
        tokens: sanitizeDesignTokens(layoutMap.get('tokens')),
        cards: sanitizeCardOptions(layoutMap.get('cards')),
      };
    }

    const isShuffleEnabled = formSchemaMap.get('isShuffleEnabled') as
      | boolean
      | undefined;

    const conditionsArray = formSchemaMap.get('conditions');
    const conditions =
      sanitizeConditions(
        conditionsArray instanceof Y.Array ? conditionsArray.toJSON() : undefined
      ) ?? [];

    this.updateCallback(pages, layout, isShuffleEnabled, conditions);
  }
}
