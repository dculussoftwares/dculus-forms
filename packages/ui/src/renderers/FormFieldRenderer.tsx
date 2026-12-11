/**
 * FormFieldRenderer
 *
 * Renders every form field type using the shared UI kit components —
 * the SAME components used in the builder's FieldPreview. This guarantees
 * a single visual source of truth: change a component once, both builder
 * and viewer update together.
 */
import React, { useContext, useMemo } from 'react';
import { Controller, Control, FieldValues, Path } from 'react-hook-form';
import {
  FormField,
  FieldType,
  FileUploadField,
  fileUploadLimits,
  FillableFormField,
  TextFieldValidation,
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
  hasRecallTokens,
  isLayoutField,
} from '@dculus/types';
import { RendererMode, cn } from '@dculus/utils';
import {
  calendarTokenClass,
  checkboxTokenClass,
  inputTokenClass,
  radioTokenClass,
  ratingTokenClass,
  sliderTokenClass,
  imageChoiceTokenClass,
  useFormTheme,
} from '../layouts/shared/tokens';
import { FileUploadInput } from './FileUploadInput';
import { FormResponseContext } from './FormResponseContext';
import { LexicalRichTextEditor } from '../rich-text-editor/LexicalRichTextEditor';
import { hasRecallInHtml, useRecallHtml, useRecallText } from '../hooks/useRecall';
import {
  AffixedInput,
  AffixedTextarea,
  Select, SelectTrigger, SelectContent, SelectItem, SelectValue,
  RadioGroup, RadioGroupItem,
  Checkbox,
  Label,
  DatePicker,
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
} from '../index';

/* ── Types ── */

interface FieldStyles {
  container: string;
  label: string;
  input: string;
  textarea: string;
  select: string;
  /** Card mode: extra classes merged over the label's own (larger, heading font). Absent in classic. */
  labelEmphasis?: string;
  /** Card mode: show A, B, C... hotkey badges on choice options. Absent in classic. */
  optionBadges?: boolean;
}

/**
 * Hotkey badge for a choice option (card mode). Decorative: the option keeps its own accessible name.
 * Only the first 26 options get one, since A-Z are the only hotkeys.
 */
const OptionBadge: React.FC<{ index: number }> = ({ index }) => (
  <span
    aria-hidden="true"
    data-testid="option-badge"
    data-df-muted=""
    className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border border-gray-300 text-[11px] font-semibold leading-none text-gray-500 dark:border-gray-600 dark:text-gray-400"
  >
    {String.fromCharCode(65 + index)}
  </span>
);

interface FormFieldRendererProps<T extends FieldValues = FieldValues> {
  field: FormField;
  control: Control<T>;
  fieldStyles?: FieldStyles;
  className?: string;
  mode?: RendererMode;
  requiredOverride?: boolean;
}

/* ── Error message ── */

/**
 * Long labels wrap inside their box (a narrow grid column included) instead of painting over the next one;
 * `overflow-wrap:anywhere` also breaks single long words, and `leading-snug` keeps wrapped lines apart.
 */
const WRAP_TEXT_CLASS = 'leading-snug break-words [overflow-wrap:anywhere]';

/**
 * Field types whose control is one labelable element carrying `id={field.id}`,
 * so the visible label can point at it with `htmlFor`. Composite controls
 * (rating, matrix, radio/checkbox groups…) are named through `aria-label` or
 * `aria-labelledby` instead.
 */
const LABELLED_BY_FOR = new Set<string>([
  FieldType.TEXT_INPUT_FIELD,
  FieldType.TEXT_AREA_FIELD,
  FieldType.EMAIL_FIELD,
  FieldType.NUMBER_FIELD,
  FieldType.URL_FIELD,
  FieldType.PHONE_NUMBER_FIELD,
  FieldType.SELECT_FIELD,
  // The calendar button carries the field id; buttons are labelable too
  FieldType.DATE_FIELD,
]);

/** DOM ids tying a field's label, hint and error message to its control. */
export const fieldDomIds = (fieldId: string) => ({
  control: fieldId,
  label: `${fieldId}-label`,
  hint: `${fieldId}-hint`,
  error: `${fieldId}-error`,
});

/** Darker than the `#ce5d55` borders: small error text needs 4.5:1 contrast on white (WCAG AA). */
const ERROR_TEXT_COLOR = '#b42318';

const ErrorMessage: React.FC<{ message: string; id?: string }> = ({ message, id }) => (
  <p id={id} className="mt-1.5 text-xs flex items-center gap-1.5" style={{ color: ERROR_TEXT_COLOR }} role="alert">
    <svg className="w-3 h-3 flex-shrink-0" aria-hidden="true" fill="currentColor" viewBox="0 0 20 20">
      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
    </svg>
    {message}
  </p>
);

/** Hint and counter text colour; `--df-muted` keeps 4.5:1 on a custom surface colour. */
const MUTED_TEXT_COLOR = '#655d67';
const mutedColor = (hasSurface: boolean) => (hasSurface ? 'var(--df-muted)' : MUTED_TEXT_COLOR);

/* ── Char count ── */

const CharCount: React.FC<{ current: number; min?: number; max?: number }> = ({ current, min, max }) => {
  const theme = useFormTheme();
  const over = max && current > max;
  const under = min && current < min;
  return (
    <div className="flex justify-end mt-1">
      <span className="text-[10px]" style={{ color: over || under ? '#ce5d55' : mutedColor(theme.hasSurface) }}>
        {current}{max ? `/${max}` : ''}{min && !max ? ` (min ${min})` : ''}
      </span>
    </div>
  );
};

/* ── Answer recall ── */

type RecallableProps = { label?: string; hint?: string; placeholder?: string; content?: string };

const fieldHasRecall = (field: FormField): boolean => {
  const f = field as FormField & RecallableProps;
  return (
    hasRecallTokens(f.label) ||
    hasRecallTokens(f.hint) ||
    hasRecallTokens(f.placeholder) ||
    (field.type === FieldType.RICH_TEXT_FIELD && hasRecallInHtml(f.content))
  );
};

/** Same field, with label, hint, placeholder and rich text showing the answers they quote. */
const RecalledFieldRenderer: React.FC<FormFieldRendererProps> = (props) => {
  const source = props.field as FormField & RecallableProps;
  const location = { kind: 'field' as const, fieldId: source.id };
  const label = useRecallText(source.label ?? '', location);
  const hint = useRecallText(source.hint ?? '', location);
  const placeholder = useRecallText(source.placeholder ?? '', location);
  const content = useRecallHtml(
    source.type === FieldType.RICH_TEXT_FIELD ? source.content ?? '' : '',
    location
  );

  const field = useMemo(() => {
    const resolved: RecallableProps = {};
    if (typeof source.label === 'string') resolved.label = label;
    if (typeof source.hint === 'string') resolved.hint = hint;
    if (typeof source.placeholder === 'string') resolved.placeholder = placeholder;
    if (source.type === FieldType.RICH_TEXT_FIELD) resolved.content = content;
    // Keep the prototype so instanceof checks below still hold
    return Object.assign(Object.create(Object.getPrototypeOf(source)), source, resolved) as FormField;
  }, [source, label, hint, placeholder, content]);

  return <FieldRenderer {...props} field={field} />;
};

/* ── Main renderer ── */

export const FormFieldRenderer: React.FC<FormFieldRendererProps> = (props) =>
  fieldHasRecall(props.field) ? <RecalledFieldRenderer {...props} /> : <FieldRenderer {...props} />;

const FieldRenderer: React.FC<FormFieldRendererProps> = ({
  field,
  control,
  fieldStyles,
  className = '',
  mode = RendererMode.PREVIEW,
  requiredOverride,
}) => {
  const theme = useFormTheme();
  // Absent outside a FormRenderer (builder previews); the file field then keeps picked Files.
  const uploadFile = useContext(FormResponseContext)?.uploadFile;
  // Layout containers render through GridRenderer; the fillable heuristic below would treat them as inputs
  if (isLayoutField(field)) return null;
  // A hidden field is never shown; its value is seeded from the form link and kept in the page's form state
  if (field.type === FieldType.HIDDEN_FIELD) return null;

  const isFillableField = (f: FormField): f is FillableFormField =>
    f instanceof FillableFormField || (f as any).label !== undefined || f.type !== FieldType.FORM_FIELD;

  const fillableField = isFillableField(field) ? (field as FillableFormField) : null;
  const isRequired = requiredOverride ?? fillableField?.validation?.required ?? false;

  /* Container class — from formStyles or default */
  const containerClass = fieldStyles?.container ?? 'mb-5';
  /* Label class — hardcoded to match builder's FieldPreview exactly */
  const baseLabelClass = `min-w-0 flex-1 text-sm font-medium text-gray-900 dark:text-white ${WRAP_TEXT_CLASS}`;
  const labelClass = fieldStyles?.labelEmphasis ? cn(baseLabelClass, fieldStyles.labelEmphasis) : baseLabelClass;

  const isInteractive = mode === RendererMode.PREVIEW || mode === RendererMode.SUBMISSION || mode === RendererMode.EDIT;
  const ids = fieldDomIds(field.id);

  /* ── Rich text: uncontrolled, just render ── */
  if (field.type === FieldType.RICH_TEXT_FIELD) {
    const richTextField = field as RichTextFormField;
    const safeContent = useMemo(() => {
      try {
        const doc = new DOMParser().parseFromString(richTextField.content || '', 'text/html');
        doc.querySelectorAll('script').forEach((el) => el.remove());
        doc.querySelectorAll('*').forEach((el) => {
          Array.from(el.attributes).forEach((attr) => {
            if (attr.name.toLowerCase().startsWith('on')) el.removeAttribute(attr.name);
          });
        });
        return doc.body.innerHTML;
      } catch { return ''; }
    }, [richTextField.content]);

    return (
      <div className={`${containerClass} ${className}`}>
        <LexicalRichTextEditor value={safeContent} editable={false} className="border-none shadow-none" />
      </div>
    );
  }

  return (
    <div className={`${containerClass} ${className}`} data-field-id={field.id}>

      {/* ── Field label ── */}
      {fillableField?.label && (
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <Label
            id={ids.label}
            htmlFor={LABELLED_BY_FOR.has(field.type) ? ids.control : undefined}
            className={labelClass}
          >
            {fillableField.label}
            {isRequired && (
              <>
                <span className="text-red-500 ml-1" aria-hidden="true">*</span>
                <span className="sr-only"> (required)</span>
              </>
            )}
          </Label>
          {/* Real-time validation indicator */}
          {mode === RendererMode.PREVIEW && (
            <Controller
              name={field.id as Path<FieldValues>}
              control={control}
              render={({ fieldState }) => {
                if (!fieldState.isTouched) return <span />;
                return (
                  <span className="shrink-0 text-xs" style={{ color: fieldState.error ? '#ce5d55' : theme.hasPrimary ? 'var(--df-primary)' : '#177767' }}>
                    {fieldState.error ? '✕' : '✓'}
                  </span>
                );
              }}
            />
          )}
        </div>
      )}

      {/* ── Controlled field ── */}
      <Controller
        name={field.id as Path<FieldValues>}
        control={control}
        render={({ field: cf, fieldState, formState }) => {
          const hasError = !!(fieldState.error && (fieldState.isTouched || formState.isSubmitted));
          /* Accessible state for the control: its error and hint are read along with its name */
          const describedBy =
            [hasError ? ids.error : undefined, fillableField?.hint ? ids.hint : undefined]
              .filter(Boolean)
              .join(' ') || undefined;
          const a11y = {
            'aria-invalid': hasError || undefined,
            'aria-required': isRequired || undefined,
            'aria-describedby': describedBy,
          };
          /*
           * Composite controls (rating, matrix, ranking…) are named by the visible label, so
           * screen readers hear the same "(required)" it carries, and described by the hint
           * and error. Each widget applies aria-required only where its role allows it.
           */
          const groupA11y = {
            'aria-labelledby': fillableField?.label ? ids.label : undefined,
            'aria-describedby': describedBy,
          };
          /* Error className — appended to Input/Textarea/SelectTrigger for consistent red border */
          const errCls = hasError ? 'border-[#ce5d55] focus-visible:border-[#ce5d55]' : '';
          /* Design-token classes sit before errCls so the semantic red border wins */
          const inputCls = cn(inputTokenClass(theme, 'input'), errCls);
          const textareaCls = cn(inputTokenClass(theme, 'textarea'), errCls);
          const selectCls = cn(inputTokenClass(theme, 'select'), errCls);

          switch (field.type) {

            /* ─── Short text ─── */
            case FieldType.TEXT_INPUT_FIELD: {
              const v = fillableField?.validation as TextFieldValidation;
              const len = String(cf.value || '').length;
              return (
                <div>
                  <AffixedInput
                    {...cf}
                    {...a11y}
                    id={ids.control}
                    value={cf.value ?? ''}
                    type="text"
                    prefixText={fillableField?.prefix}
                    suffixText={fillableField?.suffix}
                    invalid={hasError}
                    placeholder={fillableField?.placeholder || 'Type your answer here…'}
                    maxLength={v?.maxLength}
                    disabled={!isInteractive}
                    className={inputCls}
                  />
                  {(v?.minLength || v?.maxLength) && <CharCount current={len} min={v?.minLength} max={v?.maxLength} />}
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Long text ─── */
            case FieldType.TEXT_AREA_FIELD: {
              const v = fillableField?.validation as TextFieldValidation;
              const len = String(cf.value || '').length;
              return (
                <div>
                  <AffixedTextarea
                    {...cf}
                    {...a11y}
                    id={ids.control}
                    value={cf.value ?? ''}
                    prefixText={fillableField?.prefix}
                    suffixText={fillableField?.suffix}
                    invalid={hasError}
                    placeholder={fillableField?.placeholder || 'Type your answer here…'}
                    maxLength={v?.maxLength}
                    disabled={!isInteractive}
                    className={textareaCls}
                  />
                  {(v?.minLength || v?.maxLength) && <CharCount current={len} min={v?.minLength} max={v?.maxLength} />}
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Email ─── */
            case FieldType.EMAIL_FIELD:
              return (
                <div>
                  <AffixedInput
                    {...cf}
                    {...a11y}
                    id={ids.control}
                    value={cf.value ?? ''}
                    type="email"
                    autoComplete="email"
                    prefixText={fillableField?.prefix}
                    suffixText={fillableField?.suffix}
                    invalid={hasError}
                    placeholder={fillableField?.placeholder || 'name@example.com'}
                    disabled={!isInteractive}
                    className={inputCls}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );

            /* ─── Phone number ─── */
            case FieldType.PHONE_NUMBER_FIELD: {
              const pf = field as PhoneNumberField;
              return (
                <div>
                  <PhoneNumberInput
                    id={ids.control}
                    name={cf.name}
                    ref={cf.ref}
                    value={cf.value ?? ''}
                    onChange={cf.onChange}
                    onBlur={cf.onBlur}
                    defaultCountry={pf.defaultCountry as any}
                    // Only guess the respondent's country from their browser locale on the
                    // public submission flow — never in the builder preview/edit tools.
                    browserLocaleFallback={mode === RendererMode.SUBMISSION}
                    placeholder={fillableField?.placeholder || 'Phone number'}
                    disabled={!isInteractive}
                    error={hasError}
                    aria-describedby={describedBy}
                    aria-required={isRequired || undefined}
                    controlClassName={inputTokenClass(theme, 'input')}
                    contentStyle={theme.portalStyle}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Rating ─── */
            case FieldType.RATING_FIELD: {
              const rf = field as RatingField;
              return (
                <div>
                  <RatingInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={typeof cf.value === 'number' ? cf.value : ''}
                    onChange={(next) => {
                      cf.onChange(next);
                      // A pointer/keyboard pick is a complete interaction, mark touched so validation shows
                      cf.onBlur();
                    }}
                    onBlur={cf.onBlur}
                    ratingStyle={rf.ratingStyle}
                    minValue={rf.minValue}
                    maxValue={rf.maxValue}
                    lowLabel={rf.lowLabel}
                    highLabel={rf.highLabel}
                    allowClear={!isRequired}
                    disabled={!isInteractive}
                    error={hasError}
                    className={rf.ratingStyle !== 'stars' ? ratingTokenClass(theme) || undefined : undefined}
                    {...groupA11y}
                    aria-required={isRequired || undefined}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Website URL ─── */
            case FieldType.URL_FIELD:
              return (
                <div>
                  <UrlInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={typeof cf.value === 'string' ? cf.value : ''}
                    onChange={cf.onChange}
                    onBlur={cf.onBlur}
                    prefixText={fillableField?.prefix}
                    suffixText={fillableField?.suffix}
                    placeholder={fillableField?.placeholder || 'https://example.com'}
                    disabled={!isInteractive}
                    error={hasError}
                    className={inputCls}
                    aria-describedby={describedBy}
                    aria-required={isRequired || undefined}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );

            /* ─── Time of day ─── */
            case FieldType.TIME_FIELD: {
              const tf = field as TimeField;
              return (
                <div>
                  <TimeInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={typeof cf.value === 'string' ? cf.value : ''}
                    onChange={(next) => {
                      cf.onChange(next);
                    }}
                    onBlur={cf.onBlur}
                    timeFormat={tf.timeFormat}
                    disabled={!isInteractive}
                    error={hasError}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Yes / No ─── */
            case FieldType.YES_NO_FIELD: {
              const yn = field as YesNoField;
              return (
                <div>
                  <YesNoInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={cf.value === 'yes' || cf.value === 'no' ? cf.value : ''}
                    onChange={(next) => {
                      cf.onChange(next);
                      // A click is a complete interaction, mark touched so validation shows
                      cf.onBlur();
                    }}
                    onBlur={cf.onBlur}
                    yesLabel={yn.yesLabel}
                    noLabel={yn.noLabel}
                    allowClear={!isRequired}
                    disabled={!isInteractive}
                    error={hasError}
                    className={ratingTokenClass(theme) || undefined}
                    {...groupA11y}
                    aria-required={isRequired || undefined}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Slider ─── */
            case FieldType.SLIDER_FIELD: {
              const sf = field as SliderField;
              return (
                <div>
                  <SliderInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={typeof cf.value === 'number' ? cf.value : ''}
                    onChange={cf.onChange}
                    onBlur={cf.onBlur}
                    minValue={sf.minValue}
                    maxValue={sf.maxValue}
                    step={sf.step}
                    lowLabel={sf.lowLabel}
                    highLabel={sf.highLabel}
                    showValue={sf.showValue}
                    allowClear={!isRequired}
                    disabled={!isInteractive}
                    error={hasError}
                    className={sliderTokenClass(theme) || undefined}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Image choice ─── */
            case FieldType.IMAGE_CHOICE_FIELD: {
              const icf = field as ImageChoiceField;
              return (
                <div>
                  <ImageChoiceInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    options={icf.options}
                    optionImages={icf.optionImages}
                    multiple={icf.multiple}
                    value={Array.isArray(cf.value) ? cf.value : []}
                    onChange={(next) => {
                      cf.onChange(next);
                      // A pick is a complete interaction, mark touched so validation shows
                      cf.onBlur();
                    }}
                    onBlur={cf.onBlur}
                    allowClear={!isRequired}
                    showBadges={fieldStyles?.optionBadges || undefined}
                    disabled={!isInteractive}
                    error={hasError}
                    className={imageChoiceTokenClass(theme) || undefined}
                    {...groupA11y}
                    aria-required={isRequired || undefined}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Address ─── */
            case FieldType.ADDRESS_FIELD: {
              const config = normalizeAddressConfig(field as AddressField);
              return (
                <div>
                  <AddressInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={cf.value}
                    onChange={cf.onChange}
                    onBlur={cf.onBlur}
                    shownParts={config.shownParts}
                    requiredParts={config.requiredParts}
                    defaultCountry={config.defaultCountry}
                    disabled={!isInteractive}
                    error={hasError}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Ranking ─── */
            case FieldType.RANKING_FIELD: {
              const rf = field as RankingField;
              return (
                <div>
                  <RankingInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={cf.value}
                    options={rf.options}
                    onChange={(next) => {
                      cf.onChange(next);
                      // Moving a row is a complete interaction, mark touched so validation shows
                      cf.onBlur();
                    }}
                    onBlur={cf.onBlur}
                    allowClear={!isRequired}
                    disabled={!isInteractive}
                    error={hasError}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Number ─── */
            case FieldType.NUMBER_FIELD: {
              const nf = field as any;
              return (
                <div>
                  <AffixedInput
                    name={cf.name}
                    ref={cf.ref}
                    onBlur={cf.onBlur}
                    {...a11y}
                    id={ids.control}
                    value={cf.value ?? ''}
                    type="number"
                    inputMode="decimal"
                    prefixText={fillableField?.prefix}
                    suffixText={fillableField?.suffix}
                    invalid={hasError}
                    min={nf.min}
                    max={nf.max}
                    // The schema accepts decimals; without this the browser's default step of 1
                    // (based on min) rejects valid values, e.g. 2 when min is 0.5.
                    step="any"
                    placeholder={fillableField?.placeholder || '0'}
                    disabled={!isInteractive}
                    className={inputCls}
                    onChange={(e) => cf.onChange(e.target.value === '' ? '' : Number(e.target.value))}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Dropdown ─── */
            case FieldType.SELECT_FIELD:
              return (
                <div>
                  <Select value={cf.value ?? ''} onValueChange={cf.onChange} disabled={!isInteractive}>
                    <SelectTrigger id={ids.control} {...a11y} onBlur={cf.onBlur} className={selectCls}>
                      <SelectValue placeholder={fillableField?.placeholder || 'Select an option…'} />
                    </SelectTrigger>
                    <SelectContent style={theme.portalStyle}>
                      {(fillableField as any)?.options?.map((opt: string, i: number) => (
                        <SelectItem key={i} value={opt}>{opt}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );

            /* ─── Radio ─── */
            case FieldType.RADIO_FIELD: {
              const options: string[] = (fillableField as any)?.options ?? [];
              return (
                <div>
                  <RadioGroup
                    value={cf.value ?? ''}
                    onValueChange={(val) => isInteractive && cf.onChange(val)}
                    disabled={!isInteractive}
                    className="space-y-2"
                    aria-labelledby={fillableField?.label ? ids.label : undefined}
                    {...a11y}
                  >
                    {options.map((option, i) => (
                      <div key={i} className="flex items-center gap-2.5">
                        <RadioGroupItem
                          // The first option is the field's focus target, and leaving any option marks it
                          // touched, so page validation can show the inline error (it focuses then blurs fields)
                          ref={i === 0 ? cf.ref : undefined}
                          onBlur={cf.onBlur}
                          value={option}
                          id={`${field.id}-radio-${i}`}
                          className={radioTokenClass(theme)}
                          style={hasError && !cf.value ? { borderColor: '#ce5d55' } : {}}
                        />
                        {fieldStyles?.optionBadges && i < 26 && <OptionBadge index={i} />}
                        <Label
                          htmlFor={`${field.id}-radio-${i}`}
                          className={`min-w-0 text-sm font-normal cursor-pointer ${WRAP_TEXT_CLASS}`}
                          style={{ color: '#4c414e' }}
                        >
                          {option}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Checkbox ─── */
            case FieldType.CHECKBOX_FIELD: {
              const options: string[] = (fillableField as any)?.options ?? [];
              const selected: string[] = cf.value ?? [];
              return (
                <div>
                  <div
                    role="group"
                    className="space-y-2"
                    aria-labelledby={fillableField?.label ? ids.label : undefined}
                    aria-describedby={describedBy}
                  >
                    {options.map((option, i) => {
                      const checked = selected.includes(option);
                      return (
                        <div key={i} className="flex items-center gap-2.5">
                          <Checkbox
                            // Same as radio: a focus target and blur handler so page validation can mark it touched
                            ref={i === 0 ? cf.ref : undefined}
                            onBlur={cf.onBlur}
                            id={`${field.id}-cb-${i}`}
                            className={checkboxTokenClass(theme)}
                            checked={checked}
                            aria-invalid={hasError || undefined}
                            onCheckedChange={(val) => {
                              if (!isInteractive) return;
                              const next = val
                                ? [...selected, option]
                                : selected.filter((v) => v !== option);
                              cf.onChange(next);
                            }}
                            disabled={!isInteractive}
                          />
                          {fieldStyles?.optionBadges && i < 26 && <OptionBadge index={i} />}
                          <Label
                            htmlFor={`${field.id}-cb-${i}`}
                            className={`min-w-0 text-sm font-normal cursor-pointer ${WRAP_TEXT_CLASS}`}
                            style={{ color: '#4c414e' }}
                          >
                            {option}
                          </Label>
                        </div>
                      );
                    })}
                  </div>
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Date ─── */
            case FieldType.DATE_FIELD: {
              const df = field as any;
              const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
              return (
                <div>
                  <DatePicker
                    name={field.id}
                    date={cf.value ? parse(cf.value) : undefined}
                    onDateChange={(date) => {
                      cf.onChange(date
                        ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
                        : '');
                    }}
                    minDate={df.minDate ? parse(df.minDate) : undefined}
                    maxDate={df.maxDate ? parse(df.maxDate) : undefined}
                    placeholder={fillableField?.placeholder || 'Pick a date'}
                    disabled={!isInteractive}
                    error={hasError}
                    className={inputTokenClass(theme, 'input')}
                    contentClassName={calendarTokenClass(theme)}
                    contentStyle={theme.portalStyle}
                    triggerId={ids.control}
                    // Focusable and blurrable by page validation, so a failed "next" shows the inline error
                    triggerRef={cf.ref}
                    onBlur={cf.onBlur}
                    aria-labelledby={fillableField?.label ? ids.label : undefined}
                    aria-describedby={describedBy}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── File upload ─── */
            case FieldType.FILE_UPLOAD_FIELD: {
              const limits = fileUploadLimits(field as FileUploadField);
              return (
                <>
                  <FileUploadInput
                    fieldId={field.id}
                    value={cf.value}
                    onChange={cf.onChange}
                    maxFiles={limits.maxFiles}
                    maxMb={limits.maxMb}
                    allowedMimeTypes={limits.allowedMimeTypes}
                    uploadFile={isInteractive ? uploadFile : undefined}
                    isInteractive={isInteractive}
                    hasError={hasError}
                    ariaDescribedBy={describedBy}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </>
              );
            }

            /* ─── Signature ─── */
            case FieldType.SIGNATURE_FIELD: {
              const sf = field as SignatureField;
              return (
                <div>
                  <SignatureInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    value={cf.value}
                    onChange={cf.onChange}
                    onBlur={cf.onBlur}
                    allowTyped={sf.allowTyped}
                    disabled={!isInteractive}
                    error={hasError}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            /* ─── Matrix / Likert ─── */
            case FieldType.MATRIX_FIELD: {
              const mf = field as MatrixField;
              return (
                <div>
                  <MatrixInput
                    id={field.id}
                    name={cf.name}
                    ref={cf.ref}
                    rows={mf.rows}
                    columns={mf.columns}
                    value={cf.value}
                    onChange={(next) => {
                      cf.onChange(next);
                      // Picking a radio is a complete interaction, mark touched so validation shows
                      cf.onBlur();
                    }}
                    onBlur={cf.onBlur}
                    allowClear={!isRequired}
                    disabled={!isInteractive}
                    error={hasError}
                    {...groupA11y}
                  />
                  {hasError && <ErrorMessage id={ids.error} message={fieldState.error!.message!} />}
                </div>
              );
            }

            default:
              return <p className="text-xs" style={{ color: '#655d67' }}>Unsupported field: {field.type}</p>;
          }
        }}
      />

      {/* ── Hint ── */}
      {fillableField?.hint && (
        <p id={ids.hint} className="text-xs mt-1.5" style={{ color: mutedColor(theme.hasSurface) }}>{fillableField.hint}</p>
      )}
    </div>
  );
};
