import React, { useMemo } from 'react';
import {
  FormField,
  FieldType,
  RichTextFormField,
  PhoneNumberField,
  RatingField,
  TimeField,
  YesNoField,
  SliderField,
  ImageChoiceField,
  SignatureField,
  MatrixField,
  AddressField,
  RankingField,
  normalizeAddressConfig,
  FILE_UPLOAD_MAX_FILE_SIZE_MB,
  getPrefillParamName,
} from '@dculus/types';
import { cn } from '@dculus/utils';
import { EyeOff, Upload } from 'lucide-react';
import {
  Input,
  AffixedInput,
  AffixedTextarea,
  Select,
  SelectTrigger,
  SelectContent,
  SelectValue,
  SelectItem,
  Label,
  RichTextEditor,
  Checkbox,
  RadioGroup,
  RadioGroupItem,
  PhoneNumberInput,
  RatingInput,
  UrlInput,
  TimeInput,
  YesNoInput,
  SliderInput,
  ImageChoiceInput,
  SignatureInput,
  MatrixInput,
  AddressInput,
  RankingInput,
} from './index';
import type { SignatureInputLabels } from './signature-input';
import type { AddressInputLabels } from './address-input';
import type { RankingInputLabels } from './ranking-input';
import {
  checkboxTokenClass,
  inputTokenClass,
  radioTokenClass,
  ratingTokenClass,
  sliderTokenClass,
  imageChoiceTokenClass,
  useFormTheme,
} from './layouts/shared/tokens';

interface FieldPreviewProps {
  field: FormField;
  disabled?: boolean;
  showValidation?: boolean;
  hideLabel?: boolean;
  editableRichText?: boolean;
  onContentChange?: (content: string) => void;
  richTextPlaceholder?: string;
  /** Turns question text that quotes answers ({{fieldId}}) into something readable, e.g. "[Full name]". */
  displayText?: (text: string) => string;
  /** Earlier fields an editable rich-text block can quote with "@". */
  richTextMentionFields?: { fieldId: string; label: string }[];
  /** Translated text for a signature field's pad; English defaults when omitted. */
  signatureLabels?: Partial<SignatureInputLabels>;
  /** Translated text for an address field's boxes; English defaults when omitted. */
  addressLabels?: Partial<AddressInputLabels>;
  /** Translated text for a ranking field's controls; English defaults when omitted. */
  rankingLabels?: Partial<RankingInputLabels>;
}

const getDefaultLabel = (type: FieldType): string => {
  switch (type) {
    case FieldType.TEXT_INPUT_FIELD:
      return 'Short Text';
    case FieldType.TEXT_AREA_FIELD:
      return 'Long Text';
    case FieldType.EMAIL_FIELD:
      return 'Email';
    case FieldType.NUMBER_FIELD:
      return 'Number';
    case FieldType.SELECT_FIELD:
      return 'Dropdown';
    case FieldType.RADIO_FIELD:
      return 'Radio';
    case FieldType.CHECKBOX_FIELD:
      return 'Checkbox';
    case FieldType.DATE_FIELD:
      return 'Date';
    case FieldType.FILE_UPLOAD_FIELD:
      return 'File Upload';
    case FieldType.PHONE_NUMBER_FIELD:
      return 'Phone Number';
    case FieldType.RATING_FIELD:
      return 'Rating';
    case FieldType.URL_FIELD:
      return 'Website URL';
    case FieldType.TIME_FIELD:
      return 'Time';
    case FieldType.YES_NO_FIELD:
      return 'Yes / No';
    case FieldType.SLIDER_FIELD:
      return 'Slider';
    case FieldType.IMAGE_CHOICE_FIELD:
      return 'Image choice';
    case FieldType.SIGNATURE_FIELD:
      return 'Signature';
    case FieldType.MATRIX_FIELD:
      return 'Matrix';
    case FieldType.ADDRESS_FIELD:
      return 'Address';
    case FieldType.RANKING_FIELD:
      return 'Ranking';
    case FieldType.HIDDEN_FIELD:
      return 'Hidden Field';
    case FieldType.RICH_TEXT_FIELD:
      return 'Rich Text';
    default:
      return 'Field';
  }
};

export const FieldPreview: React.FC<FieldPreviewProps> = ({
  field,
  disabled = true,
  showValidation: _showValidation = true,
  hideLabel = false,
  editableRichText = false,
  onContentChange,
  richTextPlaceholder,
  displayText,
  richTextMentionFields,
  signatureLabels,
  addressLabels,
  rankingLabels,
}) => {
  const theme = useFormTheme();
  // Memoize field data extraction to make it reactive to field changes
  const fieldData = useMemo(() => {
    const getFieldLabel = (): string => {
      if ('label' in field && typeof field.label === 'string' && field.label) {
        return field.label;
      }
      return getDefaultLabel(field.type);
    };

    const getFieldHint = (): string => {
      if ('hint' in field && typeof field.hint === 'string' && field.hint) {
        return field.hint;
      }
      return '';
    };

    const getFieldPlaceholder = (): string => {
      if (
        'placeholder' in field &&
        typeof field.placeholder === 'string' &&
        field.placeholder
      ) {
        return field.placeholder;
      }
      return '';
    };

    const getFieldPrefix = (): string => {
      if (
        'prefix' in field &&
        typeof field.prefix === 'string' &&
        field.prefix
      ) {
        return field.prefix;
      }
      return '';
    };

    const getFieldSuffix = (): string => {
      if (
        'suffix' in field &&
        typeof field.suffix === 'string' &&
        field.suffix
      ) {
        return field.suffix;
      }
      return '';
    };

    const getFieldDefaultValue = (): string => {
      if (
        'defaultValue' in field &&
        typeof field.defaultValue === 'string' &&
        field.defaultValue
      ) {
        return field.defaultValue;
      }
      return '';
    };

    const getFieldDefaultValueArray = (): string[] => {
      const f = field as any;
      // CheckboxField stores as defaultValues (plural); after an update it may be in defaultValue
      if ('defaultValues' in f && Array.isArray(f.defaultValues) && f.defaultValues.length > 0) {
        return f.defaultValues;
      }
      // Fallback: after onUpdate the key is 'defaultValue' and may be an array
      if ('defaultValue' in f && Array.isArray(f.defaultValue)) {
        return f.defaultValue;
      }
      return [];
    };

    const getFieldOptions = (): string[] => {
      if ('options' in field && Array.isArray(field.options)) {
        return field.options;
      }
      return [];
    };

    const getFieldRequired = (): boolean => {
      if (
        'validation' in field &&
        field.validation &&
        typeof field.validation === 'object'
      ) {
        return (field.validation as any).required || false;
      }
      return false;
    };

    const readable = (text: string) => (displayText && text ? displayText(text) : text);
    return {
      label: readable(getFieldLabel()),
      hint: readable(getFieldHint()),
      placeholder: readable(getFieldPlaceholder()),
      prefix: getFieldPrefix(),
      suffix: getFieldSuffix(),
      defaultValue: getFieldDefaultValue(),
      defaultValueArray: getFieldDefaultValueArray(),
      options: getFieldOptions(),
      required: getFieldRequired(),
    };
  }, [
    field,
    displayText,
    // Add specific dependencies to ensure re-computation when field data changes
    'label' in field ? field.label : null,
    'hint' in field ? field.hint : null,
    'placeholder' in field ? field.placeholder : null,
    'prefix' in field ? field.prefix : null,
    'suffix' in field ? field.suffix : null,
    'defaultValue' in field ? (field as any).defaultValue : null,
    'defaultValues' in field ? (field as any).defaultValues : null,
    'options' in field ? field.options : null,
    'validation' in field ? field.validation : null,
    'content' in field ? (field as any).content : null, // Add content dependency for Rich Text fields
  ]);

  const renderFieldInput = () => {
    const placeholder =
      fieldData.placeholder || `Enter your ${fieldData.label.toLowerCase()}`;
    const defaultValue = fieldData.defaultValue;
    const prefix = fieldData.prefix;
    const suffix = fieldData.suffix;
    const options = fieldData.options;

    switch (field.type) {
      case FieldType.TEXT_INPUT_FIELD:
        return (
          <AffixedInput
            id={inputId}
            type="text"
            prefixText={prefix}
            suffixText={suffix}
            placeholder={placeholder}
            defaultValue={defaultValue}
            disabled={disabled}
            className={cn('text-sm', inputTokenClass(theme))}
          />
        );

      case FieldType.TEXT_AREA_FIELD:
        return (
          <AffixedTextarea
            id={inputId}
            prefixText={prefix}
            suffixText={suffix}
            placeholder={placeholder}
            defaultValue={defaultValue}
            disabled={disabled}
            className={inputTokenClass(theme, 'textarea')}
            controlClassName="text-sm min-h-[80px] resize-none"
          />
        );

      case FieldType.EMAIL_FIELD:
        return (
          <AffixedInput
            id={inputId}
            type="email"
            prefixText={prefix}
            suffixText={suffix}
            placeholder={placeholder || 'Enter your email'}
            defaultValue={defaultValue}
            disabled={disabled}
            className={cn('text-sm', inputTokenClass(theme))}
          />
        );

      case FieldType.PHONE_NUMBER_FIELD: {
        const phoneField = field as PhoneNumberField;
        return (
          <PhoneNumberInput
            id={inputId}
            value={defaultValue}
            onChange={() => {}} // Disabled preview - no actual interaction
            defaultCountry={phoneField.defaultCountry as any}
            placeholder={placeholder || 'Phone number'}
            disabled={disabled}
            controlClassName={inputTokenClass(theme)}
          />
        );
      }

      case FieldType.URL_FIELD:
        return (
          <UrlInput
            id={inputId}
            value={defaultValue}
            onChange={() => {}} // Disabled preview - no actual interaction
            prefixText={prefix}
            suffixText={suffix}
            placeholder={placeholder || 'https://example.com'}
            disabled={disabled}
            className={cn('text-sm', inputTokenClass(theme))}
          />
        );

      case FieldType.TIME_FIELD: {
        const timeField = field as TimeField;
        return (
          <TimeInput
            id={inputId}
            value={defaultValue}
            timeFormat={timeField.timeFormat}
            aria-label={fieldData.label}
            disabled={disabled}
          />
        );
      }

      case FieldType.YES_NO_FIELD: {
        const yesNoField = field as YesNoField;
        return (
          <YesNoInput
            id={inputId}
            value={defaultValue === 'yes' || defaultValue === 'no' ? defaultValue : ''}
            yesLabel={yesNoField.yesLabel}
            noLabel={yesNoField.noLabel}
            aria-label={fieldData.label}
            disabled={disabled}
            className={ratingTokenClass(theme) || undefined}
          />
        );
      }

      case FieldType.SLIDER_FIELD: {
        const sliderField = field as SliderField;
        const defaultNumber = Number(sliderField.defaultValue);
        return (
          <SliderInput
            id={inputId}
            value={sliderField.defaultValue !== '' && Number.isFinite(defaultNumber) ? defaultNumber : ''}
            minValue={sliderField.minValue}
            maxValue={sliderField.maxValue}
            step={sliderField.step}
            lowLabel={sliderField.lowLabel}
            highLabel={sliderField.highLabel}
            showValue={sliderField.showValue}
            allowClear={false}
            aria-label={fieldData.label}
            disabled={disabled}
            className={sliderTokenClass(theme) || undefined}
          />
        );
      }

      case FieldType.IMAGE_CHOICE_FIELD: {
        const imageChoiceField = field as ImageChoiceField;
        return imageChoiceField.options.length > 0 ? (
          <ImageChoiceInput
            id={inputId}
            options={imageChoiceField.options}
            optionImages={imageChoiceField.optionImages}
            multiple={imageChoiceField.multiple}
            value={[]}
            aria-label={fieldData.label}
            disabled={disabled}
            className={imageChoiceTokenClass(theme) || undefined}
          />
        ) : (
          <div className="text-sm text-gray-500 italic">No options added yet</div>
        );
      }

      case FieldType.SIGNATURE_FIELD: {
        const signatureField = field as SignatureField;
        return (
          <SignatureInput
            id={inputId}
            allowTyped={signatureField.allowTyped}
            aria-label={fieldData.label}
            labels={signatureLabels}
            disabled={disabled}
          />
        );
      }

      case FieldType.MATRIX_FIELD: {
        const matrixField = field as MatrixField;
        return (
          <MatrixInput
            id={inputId}
            rows={matrixField.rows}
            columns={matrixField.columns}
            aria-label={fieldData.label}
            disabled={disabled}
          />
        );
      }

      case FieldType.ADDRESS_FIELD: {
        const config = normalizeAddressConfig(field as AddressField);
        return (
          <AddressInput
            id={inputId}
            shownParts={config.shownParts}
            requiredParts={config.requiredParts}
            defaultCountry={config.defaultCountry}
            labels={addressLabels}
            aria-label={fieldData.label}
            disabled={disabled}
          />
        );
      }

      case FieldType.RANKING_FIELD: {
        const rankingField = field as RankingField;
        return (
          <RankingInput
            id={inputId}
            options={rankingField.options}
            labels={rankingLabels}
            aria-label={fieldData.label}
            disabled={disabled}
          />
        );
      }

      case FieldType.RATING_FIELD: {
        const ratingField = field as RatingField;
        return (
          <RatingInput
            id={inputId}
            ratingStyle={ratingField.ratingStyle}
            minValue={ratingField.minValue}
            maxValue={ratingField.maxValue}
            lowLabel={ratingField.lowLabel}
            highLabel={ratingField.highLabel}
            aria-label={fieldData.label}
            disabled={disabled}
            className={ratingField.ratingStyle !== 'stars' ? ratingTokenClass(theme) || undefined : undefined}
          />
        );
      }

      case FieldType.NUMBER_FIELD: {
        const numberField = field as any;
        return (
          <AffixedInput
            id={inputId}
            type="number"
            prefixText={prefix}
            suffixText={suffix}
            placeholder={placeholder || 'Enter a number'}
            defaultValue={defaultValue}
            min={numberField.min}
            max={numberField.max}
            step="any"
            disabled={disabled}
            className={cn('text-sm', inputTokenClass(theme))}
          />
        );
      }

      case FieldType.SELECT_FIELD:
        return (
          <Select
            disabled={disabled}
            value={fieldData.defaultValue || undefined}
            onValueChange={() => {}}
          >
            <SelectTrigger className={cn('text-sm', inputTokenClass(theme, 'select'))}>
              <SelectValue placeholder={placeholder || 'Select an option…'} />
            </SelectTrigger>
            <SelectContent>
              {options.length > 0 ? (
                options
                  .filter((option) => option && option.trim() !== '')
                  .map((option, index) => (
                    <SelectItem key={index} value={option}>
                      {option}
                    </SelectItem>
                  ))
              ) : (
                <SelectItem value="no-options-placeholder" disabled>
                  No options added yet
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        );

      case FieldType.RADIO_FIELD:
        return (
          <div>
            {options.length > 0 ? (
              <RadioGroup
                value={fieldData.defaultValue || ''}
                onValueChange={() => {}}
                disabled={disabled}
                className="space-y-2"
              >
                {options.map((option, index) => (
                  <div key={index} className="flex items-center space-x-2">
                    <RadioGroupItem
                      value={option}
                      id={`${field.id}-${index}`}
                      className={radioTokenClass(theme)}
                    />
                    <label
                      htmlFor={`${field.id}-${index}`}
                      className="text-sm text-gray-700 dark:text-gray-300 cursor-pointer"
                    >
                      {option}
                    </label>
                  </div>
                ))}
              </RadioGroup>
            ) : (
              <div className="text-sm text-gray-500 italic">
                No options added yet
              </div>
            )}
          </div>
        );

      case FieldType.CHECKBOX_FIELD: {
        const defaultValues = fieldData.defaultValueArray;
        return (
          <div className="space-y-2">
            {options.length > 0 ? (
              options.map((option, index) => {
                const isChecked = defaultValues.includes(option);
                return (
                  <div key={index} className="flex items-center space-x-2">
                    <Checkbox
                      id={`${field.id}-${index}`}
                      className={checkboxTokenClass(theme)}
                      checked={isChecked}
                      disabled={disabled}
                      onCheckedChange={() => {}} // Disabled preview - no actual interaction
                    />
                    <label
                      htmlFor={`${field.id}-${index}`}
                      className="text-sm text-gray-700 dark:text-gray-300"
                    >
                      {option}
                    </label>
                  </div>
                );
              })
            ) : (
              <div className="text-sm text-gray-500 italic">
                No options added yet
              </div>
            )}
          </div>
        );
      }

      case FieldType.DATE_FIELD: {
        const dateField = field as any;
        return (
          <Input
            id={inputId}
            type="date"
            defaultValue={defaultValue}
            min={dateField.minDate}
            max={dateField.maxDate}
            disabled={disabled}
            className={cn('text-sm', inputTokenClass(theme))}
          />
        );
      }

      case FieldType.FILE_UPLOAD_FIELD: {
        const fileUploadField = field as any;
        const maxFiles: number = fileUploadField.maxFiles || 1;
        const maxFileSizeMb: number = Math.min(
          fileUploadField.maxFileSizeMb || 5,
          FILE_UPLOAD_MAX_FILE_SIZE_MB
        );
        return (
          <div className="border-2 border-dashed border-gray-300 rounded-lg p-5 text-center bg-gray-50 opacity-60 cursor-not-allowed">
            <Upload className="w-7 h-7 text-gray-400 mx-auto mb-1" />
            <p className="text-sm text-gray-500">
              Click or drag files here to upload
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Max {maxFiles} file{maxFiles > 1 ? 's' : ''}, up to{' '}
              {maxFileSizeMb}MB each
            </p>
          </div>
        );
      }

      case FieldType.HIDDEN_FIELD:
        // Builder-only stand-in: respondents never see this field. Shows the link
        // parameter that fills it and the fallback value, if any.
        return (
          <div
            id={inputId}
            data-testid="hidden-field-preview"
            className="flex min-w-0 items-center gap-2 rounded-lg border border-dashed border-[var(--tf-border-strong)] bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-800/60 dark:text-gray-300"
          >
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <code className="min-w-0 truncate font-mono text-xs">
              ?{getPrefillParamName(field)}={defaultValue ? String(defaultValue) : '…'}
            </code>
          </div>
        );

      case FieldType.RICH_TEXT_FIELD: {
        const richTextField = field as RichTextFormField;
        const isEditable = editableRichText && !!onContentChange;
        const richTextContent =
          richTextField.content ||
          (isEditable ? '' : '<p>Rich text content will appear here...</p>');
        return (
          <div
            className={cn(
              'rounded-lg transition-all',
              isEditable
                ? 'border border-[var(--tf-border-strong)] bg-white dark:bg-gray-800 shadow-xs'
                : 'border border-[var(--tf-border-medium)] bg-white dark:bg-gray-900'
            )}
            onClick={(e) => {
              if (isEditable) {
                e.stopPropagation();
              }
            }}
          >
            <RichTextEditor
              value={richTextContent}
              onChange={onContentChange}
              editable={isEditable}
              placeholder={richTextPlaceholder || 'Type rich text content here...'}
              className="min-h-24 border-none shadow-none"
              mentionFields={richTextMentionFields}
            />
          </div>
        );
      }

      default:
        return (
          <div className="text-sm text-gray-500 italic">
            Unsupported field type: {field.type}
          </div>
        );
    }
  };

  // Stable input id used for Label htmlFor association (P2-18)
  const inputId = `fp-${field.id}`;

  return (
    <div className="space-y-2">
      {/* Field Label */}
      {!hideLabel ? (
        <div className="flex items-center space-x-1">
          <Label htmlFor={inputId} className="text-sm font-medium text-gray-900 dark:text-white">
            {fieldData.label}
            {fieldData.required && <span className="text-red-500 ml-1">*</span>}
          </Label>
        </div>
      ) : (
        /* Visually hidden label preserves field-level accessible name when custom question header is rendered */
        <Label htmlFor={inputId} className="sr-only">
          {fieldData.label}
        </Label>
      )}

      {/* Field Input */}
      {renderFieldInput()}

      {/* Field Hint */}
      {fieldData.hint && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {fieldData.hint}
        </p>
      )}
    </div>
  );
};

export default FieldPreview;
