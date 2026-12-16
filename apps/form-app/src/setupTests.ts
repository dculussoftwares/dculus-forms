import '@testing-library/jest-dom';
import React from 'react';
import { TextDecoder, TextEncoder } from 'util';

// react-router (data routers) needs these; jsdom does not provide them
Object.assign(global, { TextEncoder, TextDecoder });

// Mock ResizeObserver
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(), // deprecated
    removeListener: jest.fn(), // deprecated
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

// Mock Zustand
jest.mock('zustand', () => ({
  create: jest.fn(() => jest.fn()),
}));

// Mock Apollo Client
jest.mock('@apollo/client', () => ({
  useQuery: jest.fn(),
  useMutation: jest.fn(),
  ApolloClient: jest.fn(),
  InMemoryCache: jest.fn(),
  createHttpLink: jest.fn(),
  from: jest.fn(),
}));

// Mock @dculus/ui components
jest.mock('@dculus/ui', () => {
  const actualRecall = jest.requireActual('../../../packages/types/src/recall');

  return {
    Button: ({ children, ...props }: any) =>
      React.createElement('button', props, children),
    Input: (props: any) => React.createElement('input', props),
    Label: ({ children, ...props }: any) =>
      React.createElement('label', props, children),
    Card: ({ children, ...props }: any) =>
      React.createElement('div', props, children),
    CardContent: ({ children, ...props }: any) =>
      React.createElement('div', props, children),
    CardHeader: ({ children, ...props }: any) =>
      React.createElement('div', props, children),
    CardTitle: ({ children, ...props }: any) =>
      React.createElement('h3', props, children),
    // Tooltips render their children only (no portal/positioning needed in tests).
    Tooltip: ({ children }: any) => React.createElement(React.Fragment, null, children),
    TooltipProvider: ({ children }: any) => React.createElement(React.Fragment, null, children),
    TooltipTrigger: ({ children }: any) => React.createElement(React.Fragment, null, children),
    TooltipContent: () => null,
    // The recall editor is Lexical; tests drive it as a plain text box holding the stored string.
    RecallTextInput: ({ value, onChange, onBlur, multiline, options: _options, describe: _describe, insertLabel: _insertLabel, onEnter: _onEnter, onEscape: _onEscape, autoFocus: _autoFocus, compactInsert: _compactInsert, insertUnavailableHint: _insertUnavailableHint, ariaLabel, ...props }: any) =>
      React.createElement(multiline ? 'textarea' : 'input', {
        ...props,
        'aria-label': ariaLabel,
        value,
        onBlur,
        onChange: (event: any) => onChange(event.target.value),
      }),
    RecallTextPreview: ({ text, describe }: any) =>
      React.createElement(
        React.Fragment,
        null,
        actualRecall
          .parseRecallText(String(text ?? ''))
          .map((segment: { kind: 'text' | 'ref'; text?: string; fieldId?: string }) =>
            segment.kind === 'ref' ? describe(segment.fieldId).label : segment.text
          )
          .join('')
      ),
  };
});

// Mock @dculus/types
jest.mock('@dculus/types', () => {
  const FieldType = {
    TEXT_INPUT_FIELD: 'text_input_field',
    TEXT_AREA_FIELD: 'text_area_field',
    EMAIL_FIELD: 'email_field',
    NUMBER_FIELD: 'number_field',
    SELECT_FIELD: 'select_field',
    RADIO_FIELD: 'radio_field',
    CHECKBOX_FIELD: 'checkbox_field',
    DATE_FIELD: 'date_field',
    FILE_UPLOAD_FIELD: 'file_upload_field',
    PHONE_NUMBER_FIELD: 'phone_number_field',
    RATING_FIELD: 'rating_field',
    HIDDEN_FIELD: 'hidden_field',
    URL_FIELD: 'url_field',
    TIME_FIELD: 'time_field',
    YES_NO_FIELD: 'yes_no_field',
    SLIDER_FIELD: 'slider_field',
    IMAGE_CHOICE_FIELD: 'image_choice_field',
    SIGNATURE_FIELD: 'signature_field',
    MATRIX_FIELD: 'matrix_field',
    ADDRESS_FIELD: 'address_field',
    RANKING_FIELD: 'ranking_field',
    RICH_TEXT_FIELD: 'rich_text_field',
    GRID_FIELD: 'grid_field',
  };

  class TextFieldValidation {
    required: boolean;
    minLength?: number;
    maxLength?: number;
    type: string;

    constructor(required: boolean, minLength?: number, maxLength?: number) {
      this.required = required;
      this.minLength = minLength;
      this.maxLength = maxLength;
      this.type = 'text_field_validation';
    }
  }

  class TextInputField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: TextFieldValidation;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: TextFieldValidation
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = defaultValue;
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      this.type = FieldType.TEXT_INPUT_FIELD;
    }
  }

  class TextAreaField extends TextInputField {
    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: TextFieldValidation
    ) {
      super(id, label, defaultValue, prefix, hint, placeholder, validation);
      this.type = FieldType.TEXT_AREA_FIELD;
    }
  }

  class FillableFormFieldValidation {
    required: boolean;
    type: string;
    constructor(required: boolean) {
      this.required = required;
      this.type = 'fillable_form_field';
    }
  }

  class FileUploadField {
    id: string;
    label: string;
    prefix: string;
    hint: string;
    validation: FillableFormFieldValidation;
    allowedMimeTypes?: string[];
    maxFileSizeMb?: number;
    maxFiles?: number;
    type: string;

    constructor(
      id: string,
      label: string,
      prefix: string,
      hint: string,
      validation: FillableFormFieldValidation,
      allowedMimeTypes?: string[],
      maxFileSizeMb?: number,
      maxFiles?: number
    ) {
      this.id = id;
      this.label = label;
      this.prefix = prefix;
      this.hint = hint;
      this.validation = validation;
      this.allowedMimeTypes = allowedMimeTypes;
      this.maxFileSizeMb = maxFileSizeMb;
      this.maxFiles = maxFiles;
      this.type = FieldType.FILE_UPLOAD_FIELD;
    }
  }

  class PhoneNumberField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    defaultCountry?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      defaultCountry?: string
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = defaultValue;
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      this.defaultCountry = defaultCountry;
      this.type = FieldType.PHONE_NUMBER_FIELD;
    }
  }

  class RatingField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    ratingStyle: string;
    minValue: number;
    maxValue: number;
    lowLabel?: string;
    highLabel?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      ratingStyle: string = 'stars',
      minValue: number = 1,
      maxValue: number = 5,
      lowLabel?: string,
      highLabel?: string
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = defaultValue;
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      const config = actualRating.normalizeRatingConfig({ ratingStyle, minValue, maxValue });
      this.ratingStyle = config.ratingStyle;
      this.minValue = config.minValue;
      this.maxValue = config.maxValue;
      this.lowLabel = lowLabel;
      this.highLabel = highLabel;
      this.type = FieldType.RATING_FIELD;
    }
  }

  class HiddenField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    paramName?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      _validation: FillableFormFieldValidation,
      paramName?: string
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = defaultValue;
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = new FillableFormFieldValidation(false);
      const name = actualHidden.normalizeHiddenParamName(paramName);
      if (name) this.paramName = name;
      this.type = FieldType.HIDDEN_FIELD;
    }
  }

  class UrlField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = actualUrl.normalizeUrlValue(defaultValue ?? '') ?? '';
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      this.type = FieldType.URL_FIELD;
    }
  }

  class TimeField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    minTime?: string;
    maxTime?: string;
    timeFormat: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      minTime?: string,
      maxTime?: string,
      timeFormat?: string
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = actualTime.normalizeTimeValue(defaultValue ?? '') ?? '';
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      const config = actualTime.normalizeTimeConfig({ minTime, maxTime, timeFormat });
      this.timeFormat = config.timeFormat;
      if (config.minTime) this.minTime = config.minTime;
      if (config.maxTime) this.maxTime = config.maxTime;
      this.type = FieldType.TIME_FIELD;
    }
  }

  class SignatureField {
    id: string;
    label: string;
    defaultValue = '';
    prefix: string;
    hint: string;
    placeholder = '';
    validation: FillableFormFieldValidation;
    allowTyped: boolean;
    type: string;

    constructor(
      id: string,
      label: string,
      prefix: string,
      hint: string,
      validation: FillableFormFieldValidation,
      allowTyped?: boolean
    ) {
      this.id = id;
      this.label = label;
      this.prefix = prefix;
      this.hint = hint;
      this.validation = validation;
      this.allowTyped = actualSignature.normalizeSignatureConfig({ allowTyped }).allowTyped;
      this.type = FieldType.SIGNATURE_FIELD;
    }
  }

  class MatrixField {
    id: string;
    label: string;
    defaultValue = '';
    prefix: string;
    hint: string;
    placeholder = '';
    validation: FillableFormFieldValidation;
    rows: Array<{ id: string; label: string }>;
    columns: Array<{ id: string; label: string }>;
    requireAllRows: boolean;
    type: string;

    constructor(
      id: string,
      label: string,
      prefix: string,
      hint: string,
      validation: FillableFormFieldValidation,
      rows?: unknown,
      columns?: unknown,
      requireAllRows?: boolean
    ) {
      this.id = id;
      this.label = label;
      this.prefix = prefix;
      this.hint = hint;
      this.validation = validation;
      const config = actualMatrix.normalizeMatrixConfig({ rows, columns, requireAllRows });
      this.rows = config.rows;
      this.columns = config.columns;
      this.requireAllRows = config.requireAllRows;
      this.type = FieldType.MATRIX_FIELD;
    }
  }

  class YesNoField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    yesLabel?: string;
    noLabel?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      yesLabel?: string,
      noLabel?: string
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = actualYesNo.isYesNoValue(defaultValue) ? defaultValue : '';
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      const yes = actualYesNo.normalizeYesNoLabel(yesLabel);
      const no = actualYesNo.normalizeYesNoLabel(noLabel);
      if (yes) this.yesLabel = yes;
      if (no) this.noLabel = no;
      this.type = FieldType.YES_NO_FIELD;
    }
  }

  class SliderField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    minValue: number;
    maxValue: number;
    step: number;
    showValue: boolean;
    lowLabel?: string;
    highLabel?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      minValue?: number,
      maxValue?: number,
      step?: number,
      lowLabel?: string,
      highLabel?: string,
      showValue?: boolean
    ) {
      this.id = id;
      this.label = label;
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      const config = actualSlider.normalizeSliderConfig({ minValue, maxValue, step });
      this.minValue = config.minValue;
      this.maxValue = config.maxValue;
      this.step = config.step;
      const normalizedDefault = actualSlider.normalizeSliderDefault(defaultValue, config);
      this.defaultValue = normalizedDefault === null ? '' : String(normalizedDefault);
      this.showValue = showValue !== false;
      const low = actualSlider.normalizeSliderLabel(lowLabel);
      const high = actualSlider.normalizeSliderLabel(highLabel);
      if (low) this.lowLabel = low;
      if (high) this.highLabel = high;
      this.type = FieldType.SLIDER_FIELD;
    }
  }

  class ImageChoiceField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder = '';
    validation: FillableFormFieldValidation;
    options: string[];
    optionImages: string[];
    multiple: boolean;
    type: string;

    constructor(
      id: string,
      label: string,
      _defaultValue: string,
      prefix: string,
      hint: string,
      validation: FillableFormFieldValidation,
      options?: unknown,
      optionImages?: unknown,
      multiple?: unknown
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = '';
      this.prefix = prefix;
      this.hint = hint;
      this.validation = validation;
      const normalized = actualImageChoice.normalizeImageChoiceOptions(options, optionImages);
      this.options = normalized.options;
      this.optionImages = normalized.optionImages;
      this.multiple = actualImageChoice.normalizeImageChoiceMultiple(multiple);
      this.type = FieldType.IMAGE_CHOICE_FIELD;
    }
  }

  class AddressField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    shownParts?: string[];
    requiredParts?: string[];
    defaultCountry?: string;
    type: string;

    constructor(
      id: string,
      label: string,
      _defaultValue: string,
      prefix: string,
      hint: string,
      placeholder: string,
      validation: FillableFormFieldValidation,
      shownParts?: unknown,
      requiredParts?: unknown,
      defaultCountry?: unknown
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = '';
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = placeholder;
      this.validation = validation;
      const config = actualAddress.normalizeAddressConfig({ shownParts, requiredParts, defaultCountry });
      this.shownParts = config.shownParts;
      this.requiredParts = config.requiredParts;
      if (config.defaultCountry) this.defaultCountry = config.defaultCountry;
      this.type = FieldType.ADDRESS_FIELD;
    }
  }

  class RankingField {
    id: string;
    label: string;
    defaultValue: string;
    prefix: string;
    hint: string;
    placeholder: string;
    validation: FillableFormFieldValidation;
    options: string[];
    type: string;

    constructor(
      id: string,
      label: string,
      _defaultValue: string,
      prefix: string,
      hint: string,
      validation: FillableFormFieldValidation,
      options: string[] = []
    ) {
      this.id = id;
      this.label = label;
      this.defaultValue = '';
      this.prefix = prefix;
      this.hint = hint;
      this.placeholder = '';
      this.validation = validation;
      this.options = Array.isArray(options) ? options.filter((option) => typeof option === 'string') : [];
      this.type = FieldType.RANKING_FIELD;
    }
  }

  // Mock validation schema
  const textInputFieldValidationSchema = {
    safeParse: jest.fn((data: any) => {
      const errors = [];

      // Test label requirement
      if (!data.label || data.label.trim() === '') {
        errors.push({ message: 'Field label is required' });
      }

      // Test label length
      if (data.label && data.label.length > 200) {
        errors.push({ message: 'Label is too long' });
      }

      // Test hint length
      if (data.hint && data.hint.length > 500) {
        errors.push({ message: 'Help text is too long' });
      }

      // Test placeholder length
      if (data.placeholder && data.placeholder.length > 100) {
        errors.push({ message: 'Placeholder is too long' });
      }

      // Test character limits
      if (data.validation) {
        const { minLength, maxLength } = data.validation;

        // Test min length limits
        if (minLength !== undefined && minLength !== '') {
          const minNum =
            typeof minLength === 'string' ? parseInt(minLength) : minLength;
          if (minNum < 0) {
            errors.push({ message: 'Minimum length must be 0 or greater' });
          }
          if (minNum > 5000) {
            errors.push({
              message: 'Minimum length cannot exceed 5000 characters',
            });
          }
        }

        // Test max length limits
        if (maxLength !== undefined && maxLength !== '') {
          const maxNum =
            typeof maxLength === 'string' ? parseInt(maxLength) : maxLength;
          if (maxNum < 1) {
            errors.push({ message: 'Maximum length must be 1 or greater' });
          }
          if (maxNum > 5000) {
            errors.push({
              message: 'Maximum length cannot exceed 5000 characters',
            });
          }
        }

        // Test min <= max
        if (
          minLength !== undefined &&
          maxLength !== undefined &&
          minLength !== '' &&
          maxLength !== ''
        ) {
          const minNum =
            typeof minLength === 'string' ? parseInt(minLength) : minLength;
          const maxNum =
            typeof maxLength === 'string' ? parseInt(maxLength) : maxLength;
          if (minNum > maxNum) {
            errors.push({
              message:
                'Minimum length must be less than or equal to maximum length',
            });
          }
        }
      }

      return errors.length === 0
        ? { success: true, data }
        : { success: false, error: { issues: errors } };
    }),
  };

  // The conditional-logic evaluator, cycle detector and their helpers are pure
  // functions with no DOM or network dependencies, so tests run the REAL
  // implementations — a stubbed `detectConditionCycles`/`evaluateConditions`
  // would make logic-health and simulator tests assert against fiction. Required
  // by file path because this factory is replacing the '@dculus/types' module
  // name itself. Spread first so the explicit keys below still win.
  const actualConditions = jest.requireActual('../../../packages/types/src/conditions');
  // Real grid helpers (isLayoutField, sanitizers, tree builders): stubbing them would make
  // layout tests assert against fiction, same reasoning as conditions above.
  const actualGrid = jest.requireActual('../../../packages/types/src/grid');
  const actualRating = jest.requireActual('../../../packages/types/src/ratingConstants');
  const actualHidden = jest.requireActual('../../../packages/types/src/hiddenFieldConstants');
  // Real URL / time / yes-no rules (leaf modules, no import cycle): the mock classes below use them
  const actualUrl = jest.requireActual('../../../packages/types/src/urlConstants');
  const actualTime = jest.requireActual('../../../packages/types/src/timeConstants');
  const actualYesNo = jest.requireActual('../../../packages/types/src/yesNoConstants');
  // Real slider / image choice rules (leaf modules): the mock classes below use them
  const actualSlider = jest.requireActual('../../../packages/types/src/sliderConstants');
  const actualImageChoice = jest.requireActual('../../../packages/types/src/imageChoiceConstants');
  const actualSignature = jest.requireActual('../../../packages/types/src/signatureConstants');
  const actualMatrix = jest.requireActual('../../../packages/types/src/matrixConstants');
  const actualAddress = jest.requireActual('../../../packages/types/src/addressConstants');
  const actualRanking = jest.requireActual('../../../packages/types/src/rankingConstants');
  // Real answer-recall helpers (token parsing, readable labels): pure string functions
  const actualRecall = jest.requireActual('../../../packages/types/src/recall');

  class GridField {
    id: string;
    type: string;
    columnWidths: number[];

    constructor(id: string, columnWidths: number[] = [50, 50]) {
      this.id = id;
      this.type = 'grid_field';
      this.columnWidths = actualGrid.sanitizeGridColumnWidths(columnWidths);
    }
  }

  // Real card-flow helpers (buildFlowSteps, makeStepKey, ...): pure; formFlow.ts only imports
  // `FieldType`/`FormPage` types plus grid helpers, so requiring it here avoids the barrel cycle.
  const actualFormFlow = jest.requireActual('../../../packages/types/src/formFlow');
  // Real logic-health checks (shared with the backend AI chat): pure, same reasoning as conditions.
  const actualLogicHealth = jest.requireActual('../../../packages/types/src/logicHealth');
  const PageModeType = { MULTIPAGE: 'multipage', CARDS: 'cards' };
  const resolvePageMode = (layout: { pageMode?: unknown } | null | undefined) =>
    layout?.pageMode === PageModeType.CARDS ? PageModeType.CARDS : PageModeType.MULTIPAGE;

  return {
    ...actualConditions,
    ...actualGrid,
    ...actualFormFlow,
    ...actualLogicHealth,
    PageModeType,
    resolvePageMode,
    // Real card-option helpers, required lazily: validation.ts sits in the barrel's import cycle
    sanitizeCardOptions: (input: unknown) =>
      jest.requireActual('../../../packages/types/src/validation').sanitizeCardOptions(input),
    resolveCardOptions: (layout: unknown) =>
      jest.requireActual('../../../packages/types/src/validation').resolveCardOptions(layout),
    ...actualRating,
    ...actualHidden,
    ...actualUrl,
    ...actualTime,
    ...actualYesNo,
    ...actualSlider,
    ...actualImageChoice,
    ...actualSignature,
    ...actualMatrix,
    ...actualAddress,
    ...actualRanking,
    ...actualRecall,
    FieldType,
    GridField,
    TextFieldValidation,
    FillableFormFieldValidation,
    TextInputField,
    TextAreaField,
    FileUploadField,
    PhoneNumberField,
    RatingField,
    UrlField,
    TimeField,
    YesNoField,
    SliderField,
    ImageChoiceField,
    SignatureField,
    MatrixField,
    AddressField,
    RankingField,
    HiddenField,
    textInputFieldValidationSchema,
    getFieldValidationSchema: jest.fn(() => ({
      safeParse: (data: unknown) => ({ success: true, data }),
    })),
    // Keep AI proposal tests aligned with the production trust boundary.
    sanitizeConditions: (input: unknown) => {
      if (!Array.isArray(input)) return undefined;
      const valid = input.filter((rule: any) =>
        rule && typeof rule.id === 'string' && typeof rule.enabled === 'boolean' &&
        (rule.combinator === 'any' || rule.combinator === 'all') &&
        Array.isArray(rule.terms) && Array.isArray(rule.actions)
      );
      return valid.length ? valid : undefined;
    },
  };
});
