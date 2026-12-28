/**
 * @fileoverview FormField Type System - Central type definitions for the collaborative form builder
 *
 * This file contains the core FormField class hierarchy and type definitions used throughout
 * the dculus-forms monorepo. All form fields extend from the base FormField class.
 *
 * 🚨 IMPORTANT: When adding new field types or modifying existing ones, you must update
 * multiple files across the codebase. See the checklist in the FormField class documentation.
 *
 * ARCHITECTURE OVERVIEW:
 *
 * FormField (base)
 * └── FillableFormField (adds label, validation, etc.)
 *     ├── TextInputField (uses TextFieldValidation for character limits)
 *     ├── TextAreaField (uses TextFieldValidation for character limits)
 *     ├── EmailField (uses base FillableFormFieldValidation)
 *     ├── NumberField (adds min/max properties)
 *     ├── SelectField (adds options array, multiple boolean)
 *     ├── RadioField (adds options array)
 *     ├── CheckboxField (adds options array)
 *     └── DateField (adds minDate/maxDate properties)
 *
 * VALIDATION SYSTEM:
 *
 * FillableFormFieldValidation (base)
 * └── TextFieldValidation (adds minLength/maxLength for text fields)
 *
 * SERIALIZATION:
 * - serializeFormField() converts instances to plain objects for storage
 * - deserializeFormField() reconstructs instances from stored data
 * - Used for database storage and YJS collaborative editing
 *
 * RECENT CHANGES:
 * - Added TextFieldValidation class for character limit support
 * - Updated TextInputField and TextAreaField to use specialized validation
 * - Enhanced deserialization to handle character limits
 * - Updated seed templates to use new validation structure
 * - Added TEXT_FIELD_VALIDATION type for specialized validation objects
 */

import { sanitizeConditions, type ConditionalRule } from './conditions.js';
import {
  canonicalizeFields,
  sanitizeGridColumn,
  sanitizeGridColumnWidths,
  sanitizeGridId,
} from './grid.js';
import { sanitizeFieldGrading, type FieldGrading, type QuizSettings } from './quiz.js';
import type { EmbedSettings } from './embed.js';

// Form Settings types
export interface MaxResponsesSettings {
  enabled: boolean;
  limit: number;
}

export interface TimeWindowSettings {
  enabled: boolean;
  // Either a legacy "YYYY-MM-DD" date (whole-day window, pre-existing forms)
  // or a full ISO 8601 datetime string (absolute UTC instant, precise
  // start/end time) — see apps/form-app/src/lib/timeWindowDateTime.ts and
  // apps/backend/src/graphql/resolvers/responses.ts for the parsing logic.
  startDate?: string;
  endDate?: string;
}

export interface SubmissionLimitsSettings {
  maxResponses?: MaxResponsesSettings;
  timeWindow?: TimeWindowSettings;
}

export type ResponseCopyMode = 'always' | 'respondentChoice';

export interface ResponseCopySettings {
  enabled: boolean;
  mode: ResponseCopyMode;
  emailFieldId?: string;
  pdfTemplateId?: string;
  subject?: string;
}

export interface AccessControlSettings {
  enabled: boolean;
  requireSignIn: boolean;
  // Lowercase, no leading "@" (e.g. "dculus.com") — matched against the
  // verified respondent email's domain.
  allowedDomains?: string[];
}

/**
 * True when a form has SOME way to identify the respondent later — either
 * sign-in is required to respond (`accessControl.enabled`) or a verified
 * email is captured (`collectRespondentEmail`), independent of each other.
 * Shared between backend (submission gating, `accessControlEnforcement.ts`)
 * and form-app (Quiz Settings panel, epic #289 D9 / Story 17, #321) so
 * server and client eligibility checks can't drift.
 */
export function requiresRespondentIdentity(
  accessControl: AccessControlSettings | undefined | null,
  collectRespondentEmail: boolean | undefined | null
): boolean {
  return !!accessControl?.enabled || !!collectRespondentEmail;
}

export interface SaveProgressSettings {
  enabled: boolean;
}

/**
 * True when signed-in respondents get their in-progress answers autosaved
 * as a server-side draft. It is on for every form unless the owner turned it
 * off: `saveProgress` absent means enabled, so existing forms get it without a
 * migration. A draft is keyed on the respondent's account, so on a form that
 * doesn't require sign-in it only applies to visitors who choose to sign in.
 */
export function isSaveProgressEnabled(
  settings: Pick<FormSettings, 'saveProgress'> | undefined | null
): boolean {
  return settings?.saveProgress?.enabled !== false;
}

/** Cloudflare Turnstile bot protection on the public form. */
export interface BotProtectionSettings {
  enabled: boolean;
}

/** Off unless the owner turned it on: `botProtection` absent means disabled. */
export function isBotProtectionEnabled(
  settings: Pick<FormSettings, 'botProtection'> | undefined | null
): boolean {
  return settings?.botProtection?.enabled === true;
}

// Only what the checks below read, so a partial copy (a query result) passes too.
type RespondentSettings = Pick<
  FormSettings,
  'accessControl' | 'collectRespondentEmail' | 'oneResponsePerRespondent' | 'allowRespondentEdit'
> & { quiz?: Pick<NonNullable<FormSettings['quiz']>, 'enabled'> };

/** True when each signed-in respondent may submit this form only once. */
export function isOneResponsePerRespondent(settings: RespondentSettings | undefined | null): boolean {
  if (!settings) return false;
  return (
    requiresRespondentIdentity(settings.accessControl, settings.collectRespondentEmail) &&
    settings.oneResponsePerRespondent === true
  );
}

/**
 * True when signed-in respondents may change their answers after submitting.
 * Never on quiz forms: an edit would leave the stored grade describing
 * answers that no longer exist.
 */
export function isRespondentEditEnabled(settings: RespondentSettings | undefined | null): boolean {
  if (!settings) return false;
  return (
    requiresRespondentIdentity(settings.accessControl, settings.collectRespondentEmail) &&
    settings.allowRespondentEdit === true &&
    !settings.quiz?.enabled
  );
}

export interface FormSettings {
  submissionLimits?: SubmissionLimitsSettings;
  responseCopy?: ResponseCopySettings;
  accessControl?: AccessControlSettings;
  // Independent of accessControl.enabled — asks respondents to sign in
  // (Google/OTP) purely to capture a verified email, without restricting
  // who may respond (no domain allowlist applies to this flag alone).
  collectRespondentEmail?: boolean;
  // Absent = enabled; see isSaveProgressEnabled. On a form that doesn't
  // require sign-in, respondents opt in by signing in.
  saveProgress?: SaveProgressSettings;
  // Absent = off; see isBotProtectionEnabled.
  botProtection?: BotProtectionSettings;
  // Signed-in respondents may submit only once; see isOneResponsePerRespondent.
  oneResponsePerRespondent?: boolean;
  // Signed-in respondents may edit their latest response; see isRespondentEditEnabled.
  allowRespondentEdit?: boolean;
  // Absent or enabled: false = byte-for-byte identical to a non-quiz form
  // (see docs/native-quiz-strategy.md and GitHub issue #289's additive guarantee).
  quiz?: QuizSettings;
  // Absent = DEFAULT_EMBED_SETTINGS. Purely additive; no migration.
  embed?: EmbedSettings;
}

// Form related types
export interface Form {
  id: string;
  title: string;
  description?: string;
  shortUrl: string;
  formSchema: FormSchema;
  settings?: FormSettings;
  isPublished: boolean;
  organizationId: string;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FormSchema {
  pages: FormPage[];
  layout: FormLayout;
  isShuffleEnabled: boolean;
  conditions?: ConditionalRule[]; // absent = no conditional logic (back-compat)
}

export interface FormPage {
  id: string;
  title: string;
  fields: FormField[];
  order: number;
  showPageName?: boolean; // Whether the page title is shown to respondents; see isPageNameShown
  showPageNameChosen?: boolean; // Set once the author picks show/hide, ending the automatic behaviour
}

// The names the builder, server and AI give a new page (and copies of them), in every locale
const DEFAULT_PAGE_TITLE = /^(page|பக்கம்)(\s*\d+)?(\s*\(copy\))*$/i;

export const isDefaultPageTitle = (title?: string): boolean =>
  !title?.trim() || DEFAULT_PAGE_TITLE.test(title.trim());

/**
 * Hidden stays hidden. Otherwise the author's choice wins, and without one only a custom name shows.
 * A bare `showPageName: true` is not a choice: every new page was saved with it.
 */
export const isPageNameShown = (
  page: Pick<FormPage, 'title' | 'showPageName' | 'showPageNameChosen'>
): boolean =>
  page.showPageName !== false && (page.showPageNameChosen === true || !isDefaultPageTitle(page.title));

export type LayoutCode =
  | 'L1'
  | 'L2'
  | 'L3'
  | 'L4'
  | 'L5'
  | 'L6'
  | 'L7'
  | 'L8'
  | 'L9';

export type FormRadius = 'none' | 'sm' | 'md' | 'lg' | 'pill';
export type FormInputStyle = 'outlined' | 'filled' | 'underline';
export type FormButtonStyle = 'solid' | 'outline' | 'soft';
export type FormFontId =
  | 'inter'
  | 'roboto'
  | 'poppins'
  | 'lora'
  | 'playfair'
  | 'merriweather'
  | 'space-grotesk'
  | 'dm-sans'
  | 'noto-sans-tamil'
  | 'mukta-malar'
  | 'system';

/** All optional: an unset token means "use the layout's built-in look". */
export interface FormDesignTokens {
  version: 1;
  primaryColor?: string; // #RRGGBB — buttons, CTA, checked states, focus ring, progress, links
  surfaceColor?: string; // #RRGGBB — page/field card background (light scheme only)
  headingFont?: FormFontId;
  bodyFont?: FormFontId;
  radius?: FormRadius;
  inputStyle?: FormInputStyle;
  buttonStyle?: FormButtonStyle;
  /**
   * Organisation brand kit this form follows. While set, the server rewrites the
   * other tokens whenever the kit changes; removing it turns the form into a copy.
   */
  kitId?: string;
  /** Public-bucket keys (files/organization-logo/...) of the brand logo and square mark. */
  logoKey?: string;
  logoDarkKey?: string;
  markKey?: string;
}

export interface FormLayout {
  theme: ThemeType;
  textColor: string;
  spacing: SpacingType;
  code: LayoutCode; // Layout code (L1-L9)
  content: string; // Rich text content for layout
  thankYouContent: string; // Rich text content for the post-submission thank-you screen
  customBackGroundColor: string; // Custom background color overlay for background image layer
  customCTAButtonName?: string; // Custom call to action name
  backgroundImageKey: string; // Image key of layout background image
  backgroundVideoKey?: string; // Video key of layout background video (mutually exclusive with backgroundImageKey)
  backgroundDominantColor?: string; // Hex color sampled from the applied background image/video, used for the outer-area wash
  pageMode: PageModeType; // Page navigation mode
  isCustomBackgroundColorEnabled?: boolean; // Toggle between custom color overlay vs blur background
  tokens?: FormDesignTokens; // Design tokens; absent = legacy look (zero regression)
  cards?: CardOptions; // Card-mode owner options; absent = default behaviour
}

export type CardProgressStyle = 'bar' | 'fraction' | 'none';

/** No longer a choice: card forms are always full screen. Kept so stored layouts stay valid. */
export type CardPresentation = 'card' | 'fullscreen';

/** Owner options for card mode (`layout.pageMode === 'cards'`). Every key is optional. */
export interface CardOptions {
  /** Advance after a single-answer choice (default true). */
  autoAdvance?: boolean;
  /** Show the question number on each card (default true). */
  showQuestionNumbers?: boolean;
  /** Footer progress: bar plus "X of Y" (default), "X of Y" only, or nothing. */
  progressStyle?: CardProgressStyle;
  /** Let respondents open a list of the questions and jump back to earlier ones (default false). */
  showQuestionList?: boolean;
  /** Ignored: `resolveCardOptions` always returns `fullscreen`. */
  presentation?: CardPresentation;
}

export type ResolvedCardOptions = Required<CardOptions>;

// Literal default shown on the thank-you screen until a form owner edits it.
export const DEFAULT_THANK_YOU_CONTENT =
  '<h1>Thank you!</h1><p>Your response has been submitted.</p>';

export enum ThemeType {
  LIGHT = 'light',
  DARK = 'dark',
  AUTO = 'auto',
}

export enum SpacingType {
  COMPACT = 'compact',
  NORMAL = 'normal',
  SPACIOUS = 'spacious',
}

export enum PageModeType {
  MULTIPAGE = 'multipage',
  CARDS = 'cards',
}

/**
 * Resolve a layout's presentation mode. Only an explicit 'cards' selects the
 * cards mode; absent, unknown and legacy values (e.g. 'single_page') all fall
 * back to MULTIPAGE so existing forms render exactly as before.
 */
export function resolvePageMode(
  layout: { pageMode?: unknown } | null | undefined
): PageModeType {
  return layout?.pageMode === PageModeType.CARDS
    ? PageModeType.CARDS
    : PageModeType.MULTIPAGE;
}

/**
 * Base FormField class - all form fields extend from this
 *
 * When adding new field types or properties, ensure you update:
 * 1. Field class definitions (below)
 * 2. FieldType enum (below)
 * 3. Serialization/deserialization functions (deserializeFormField)
 * 4. Validation schemas (validation.ts - getFieldValidationSchema)
 * 5. Form renderer (packages/ui/src/renderers/FormFieldRenderer.tsx)
 * 6. Field settings components (apps/form-app/src/components/form-builder/field-settings/)
 * 7. Field editor hook (apps/form-app/src/hooks/useFieldEditor.ts - extractFieldData and handleSave)
 * 8. Form builder store (apps/form-app/src/store/useFormBuilderStore.ts):
 *    - createFormField function for field creation
 *    - serializeFieldToYMap function for YJS storage
 *    - extractFieldData function for YJS retrieval
 *    - createYJSFieldMap function for validation storage
 *    - updateField function for field updates (handle validation object format)
 *    - deserializePagesFromYJS function for page loading
 * 9. Seed templates (apps/backend/src/scripts/seed-templates.ts)
 *
 * CRITICAL: For fields with specialized validation (like TextFieldValidation):
 * - Ensure validation data is properly stored in YJS validation maps
 * - Update updateField function to handle validation object format from field editor
 * - Test both field saving and field duplication after changes
 */
export class FormField {
  id: string;
  type: FieldType;
  deleted?: boolean;
  // `declare` emits no class field, so fields without a grid never get an own `gridId: undefined` key.
  /** Id of the GridField this field lives in; absent = top level. */
  declare gridId?: string;
  /** 0-based column inside that grid; absent = column 0. */
  declare gridColumn?: number;
  constructor(id: string) {
    this.id = id;
    this.type = FieldType.FORM_FIELD;
  }
}

/**
 * Base validation class for fillable form fields
 *
 * When creating specialized validation classes:
 * 1. Extend this class (like TextFieldValidation)
 * 2. Update field classes to use specialized validation
 * 3. Update validation schemas in validation.ts
 * 4. Update deserializeFormField function
 * 5. Update field editor extractFieldData and save logic
 */
export class FillableFormFieldValidation {
  required: boolean;
  type: FieldType;
  constructor(required: boolean) {
    this.required = required;
    this.type = FieldType.FILLABLE_FORM_FIELD;
  }
}

/**
 * Specialized validation class for text fields (TextInputField and TextAreaField)
 * Contains character limit validation properties
 *
 * Example of extending validation for other field types:
 * - Create similar classes for specific validation needs
 * - Update corresponding field classes to use the specialized validation
 * - Ensure validation schemas match the structure
 */
export class TextFieldValidation extends FillableFormFieldValidation {
  minLength?: number;
  maxLength?: number;

  constructor(required: boolean, minLength?: number, maxLength?: number) {
    super(required);
    this.type = FieldType.TEXT_FIELD_VALIDATION;
    this.minLength = minLength;
    this.maxLength = maxLength;
  }
}

/**
 * Specialized validation class for checkbox fields
 * Contains selection limit validation properties (minSelections/maxSelections)
 *
 * Similar to TextFieldValidation but for validating checkbox selection constraints
 */
export class CheckboxFieldValidation extends FillableFormFieldValidation {
  minSelections?: number;
  maxSelections?: number;

  constructor(
    required: boolean,
    minSelections?: number,
    maxSelections?: number
  ) {
    super(required);
    this.type = FieldType.CHECKBOX_FIELD_VALIDATION;
    this.minSelections = minSelections;
    this.maxSelections = maxSelections;
  }
}

/**
 * Base class for fields that can be filled by users
 * Contains common properties like label, placeholder, validation, etc.
 *
 * When adding new fillable properties:
 * 1. Add the property here
 * 2. Update constructor parameters
 * 3. Update extractFieldData in useFieldEditor.ts
 * 4. Update validation schemas in validation.ts
 * 5. Update field settings components
 * 6. Update form renderer display logic
 */
export class FillableFormField extends FormField {
  label: string;
  defaultValue: string;
  prefix: string;
  // Text shown after the input (e.g. "kg", "%"). Optional and not a constructor
  // parameter for the same reason as `grading`; absent means no suffix.
  suffix?: string;
  hint: string;
  placeholder: string;
  validation: FillableFormFieldValidation;
  // Optional quiz answer key, sibling to `validation`. Absent = not a quiz
  // field. Deliberately NOT a constructor parameter — every existing
  // `new XField(...)` call site across the monorepo must keep compiling
  // unchanged; assign after construction instead (see deserializeFormField).
  grading?: FieldGrading;

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation
  ) {
    super(id);
    this.label = label;
    this.defaultValue = defaultValue;
    this.prefix = prefix;
    this.hint = hint;
    this.placeholder = placeholder;
    this.validation = validation;
  }
}

/**
 * Base class for fields that don't accept user input
 * Used for display-only fields like rich text, instructions, etc.
 *
 * When adding new non-fillable properties:
 * 1. Add properties to specific field classes (not here)
 * 2. Update FieldType enum
 * 3. Update deserializeFormField switch case
 * 4. Update FormFieldRenderer switch case
 * 5. Add field-specific settings component
 * 6. Update field settings configuration
 */
export class NonFillableFormField extends FormField {
  constructor(id: string) {
    super(id);
    this.type = FieldType.NON_FILLABLE_FORM_FIELD;
  }
}

/**
 * Rich text field for displaying formatted content (read-only)
 * Contains content property for storing HTML
 *
 * When modifying:
 * 1. Update RichTextSettings component
 * 2. Update FormFieldRenderer case
 * 3. Update field data extraction
 * 4. Update validation schema
 * 5. Update YJS serialization
 */
export class RichTextFormField extends NonFillableFormField {
  content: string;

  constructor(id: string, content: string = '') {
    super(id);
    this.content = content;
    this.type = FieldType.RICH_TEXT_FIELD;
  }
}

/**
 * Grid (column container) for laying fields out side by side. Non-fillable and deliberately
 * label-less: several consumers treat a truthy `label` as "this is an answerable field".
 * Children point at it through `gridId` / `gridColumn`; see grid.ts.
 */
export class GridField extends NonFillableFormField {
  /** Integer percentages, 1..MAX_GRID_COLUMNS entries, summing to 100. */
  columnWidths: number[];

  constructor(id: string, columnWidths: number[] = [50, 50]) {
    super(id);
    this.type = FieldType.GRID_FIELD;
    this.columnWidths = sanitizeGridColumnWidths(columnWidths);
  }
}

/**
 * Text input field with character limit support
 * Uses TextFieldValidation for minLength/maxLength validation
 *
 * When adding field-specific properties:
 * 1. Add properties to this class
 * 2. Update constructor parameters
 * 3. Update FieldType enum
 * 4. Update deserializeFormField switch case
 * 5. Update FormFieldRenderer switch case
 * 6. Add field-specific settings component
 * 7. Update FieldTypeSpecificSettings
 * 8. Update extractFieldData in useFieldEditor
 * 9. Update validation schema in validation.ts
 */
export class TextInputField extends FillableFormField {
  validation: TextFieldValidation;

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
    this.type = FieldType.TEXT_INPUT_FIELD;
    this.validation = validation;
  }
}

/**
 * Text area field with character limit support
 * Uses TextFieldValidation for minLength/maxLength validation
 *
 * Example of field with specialized validation - follows same pattern as TextInputField
 */
export class TextAreaField extends FillableFormField {
  validation: TextFieldValidation;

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
    this.validation = validation;
  }
}

export class EmailField extends FillableFormField {
  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation
  ) {
    super(id, label, defaultValue, prefix, hint, placeholder, validation);
    this.type = FieldType.EMAIL_FIELD;
  }
}

/**
 * Number field with min/max range validation
 * Example of field-specific properties (min, max) stored directly on field
 *
 * Pattern for fields with constraints:
 * - Add constraint properties to field class
 * - Include in constructor parameters
 * - Handle in deserializeFormField
 * - Add to extractFieldData in useFieldEditor
 * - Create specialized settings component
 * - Add validation in validation schema
 */
export class NumberField extends FillableFormField {
  min?: number;
  max?: number;

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation,
    min?: number,
    max?: number
  ) {
    super(id, label, defaultValue, prefix, hint, placeholder, validation);
    this.type = FieldType.NUMBER_FIELD;
    this.min = min;
    this.max = max;
  }
}

export class SelectField extends FillableFormField {
  options: string[];

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    validation: FillableFormFieldValidation,
    options: string[] = []
  ) {
    // SelectField doesn't use placeholder - pass empty string
    super(id, label, defaultValue, prefix, hint, '', validation);
    this.type = FieldType.SELECT_FIELD;
    this.options = options;
  }
}

export class RadioField extends FillableFormField {
  options: string[];

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    validation: FillableFormFieldValidation,
    options: string[] = []
  ) {
    // RadioField doesn't use placeholder - pass empty string
    super(id, label, defaultValue, prefix, hint, '', validation);
    this.type = FieldType.RADIO_FIELD;
    this.options = options;
  }
}

export class CheckboxField extends FillableFormField {
  options: string[];
  defaultValues: string[]; // Array of default selected values
  validation: CheckboxFieldValidation;

  constructor(
    id: string,
    label: string,
    defaultValues: string | string[], // Accept both for backwards compatibility during deserialization
    prefix: string,
    hint: string,
    placeholder: string,
    validation: CheckboxFieldValidation,
    options: string[] = []
  ) {
    // Pass empty string to parent constructor since we don't use the inherited defaultValue
    super(id, label, '', prefix, hint, placeholder, validation);
    this.type = FieldType.CHECKBOX_FIELD;
    this.validation = validation;
    this.options = options;

    // Normalise legacy string representation to array.
    // Try JSON.parse first (modern format: '["val1","val2"]') so values
    // containing commas are preserved; fall back to comma-split for old data.
    if (Array.isArray(defaultValues)) {
      this.defaultValues = defaultValues;
    } else if (defaultValues) {
      try {
        const parsed = JSON.parse(defaultValues);
        this.defaultValues = Array.isArray(parsed) ? parsed : [defaultValues];
      } catch {
        this.defaultValues = defaultValues.split(',').map((s) => s.trim()).filter(Boolean);
      }
    } else {
      this.defaultValues = [];
    }
  }
}

export class DateField extends FillableFormField {
  minDate?: string;
  maxDate?: string;

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation,
    minDate?: string,
    maxDate?: string
  ) {
    super(id, label, defaultValue, prefix, hint, placeholder, validation);
    this.type = FieldType.DATE_FIELD;
    this.minDate = minDate;
    this.maxDate = maxDate;
  }
}

// Limits the form renderer enforces when a file upload field does not set its own.
export const FILE_UPLOAD_DEFAULT_MAX_FILES = 1;
export const FILE_UPLOAD_DEFAULT_MAX_FILE_SIZE_MB = 5;
// Respondent uploads are unauthenticated, so the backend caps them at 25 MB.
export const FILE_UPLOAD_MAX_FILE_SIZE_MB = 25;

/**
 * The limits a file upload field applies to a respondent's files, with the
 * defaults filled in. The picker and the check before submit both use this,
 * so a file the picker accepts is never refused later.
 */
export function fileUploadLimits(field: {
  maxFiles?: number;
  maxFileSizeMb?: number;
  allowedMimeTypes?: string[];
}): { maxFiles: number; maxMb: number; allowedMimeTypes: string[] } {
  return {
    maxFiles: field.maxFiles || FILE_UPLOAD_DEFAULT_MAX_FILES,
    maxMb: Math.min(field.maxFileSizeMb || FILE_UPLOAD_DEFAULT_MAX_FILE_SIZE_MB, FILE_UPLOAD_MAX_FILE_SIZE_MB),
    allowedMimeTypes: field.allowedMimeTypes ?? [],
  };
}

/**
 * Matches a file's MIME type against the field's allowed list, which may hold
 * exact types ("application/pdf") or wildcards ("image/*").
 */
export function isFileTypeAllowed(fileType: string, allowedMimeTypes: string[]): boolean {
  if (allowedMimeTypes.length === 0) return true;
  const type = fileType.toLowerCase();
  return allowedMimeTypes.some((allowed) => {
    const pattern = allowed.toLowerCase();
    if (pattern.endsWith('/*')) return type.startsWith(pattern.slice(0, -1));
    return pattern === type;
  });
}

export class FileUploadField extends FillableFormField {
  allowedMimeTypes?: string[];
  maxFileSizeMb?: number;
  maxFiles?: number;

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
    super(id, label, '', prefix, hint, '', validation);
    this.type = FieldType.FILE_UPLOAD_FIELD;
    this.allowedMimeTypes = allowedMimeTypes;
    this.maxFileSizeMb = maxFileSizeMb;
    this.maxFiles = maxFiles;
  }
}

/**
 * Phone number field with country-aware validation.
 *
 * The stored/submitted value is always a plain E.164 string (e.g. "+14155552671"),
 * same value shape as every other fillable field. `defaultCountry` is only a UI hint
 * (ISO 3166-1 alpha-2, e.g. "IN") used to pre-select the country selector when the
 * field is empty — it is not needed to interpret a non-empty value, since a leading
 * "+" already encodes the country unambiguously.
 *
 * Uses the base FillableFormFieldValidation (required only) — "is this a valid phone
 * number" is a format rule enforced in the Zod schemas (validation.ts and
 * packages/ui/src/utils/zodSchemaBuilder.ts), not a configurable numeric bound like
 * TextFieldValidation's min/max.
 */
export class PhoneNumberField extends FillableFormField {
  defaultCountry?: string;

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
    super(id, label, defaultValue, prefix, hint, placeholder, validation);
    this.type = FieldType.PHONE_NUMBER_FIELD;
    this.defaultCountry = defaultCountry;
  }
}

import {
  RATING_MAX_VALUE_MIN,
  RATING_MAX_VALUE_MAX,
  RATING_DEFAULT_MAX_VALUE,
  normalizeRatingConfig,
  isNpsRatingConfig,
} from './ratingConstants.js';
import type { RatingStyle, RatingConfig } from './ratingConstants.js';
export {
  RATING_MAX_VALUE_MIN,
  RATING_MAX_VALUE_MAX,
  RATING_DEFAULT_MAX_VALUE,
  normalizeRatingConfig,
  isNpsRatingConfig,
};
export type { RatingStyle, RatingConfig };

/**
 * Rating field — stars (1..max) or a number scale (0/1..max), with optional labels
 * under the two ends. The answer is stored as a plain number, like NumberField.
 * A 0–10 scale doubles as an NPS question (see isNpsRatingConfig).
 */
export class RatingField extends FillableFormField {
  ratingStyle: RatingStyle;
  minValue: 0 | 1;
  maxValue: number;
  lowLabel?: string;
  highLabel?: string;

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation,
    ratingStyle: RatingStyle = 'stars',
    minValue: number = 1,
    maxValue: number = 5,
    lowLabel?: string,
    highLabel?: string
  ) {
    super(id, label, defaultValue, prefix, hint, placeholder, validation);
    this.type = FieldType.RATING_FIELD;
    const config = normalizeRatingConfig({ ratingStyle, minValue, maxValue });
    this.ratingStyle = config.ratingStyle;
    this.minValue = config.minValue;
    this.maxValue = config.maxValue;
    if (lowLabel) this.lowLabel = lowLabel;
    if (highLabel) this.highLabel = highLabel;
  }
}

import {
  HIDDEN_FIELD_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_PATTERN,
  RESERVED_PREFILL_PARAMS,
  UTM_PARAM_NAMES,
  isReservedPrefillParam,
  normalizeHiddenParamName,
  clampHiddenFieldValue,
} from './hiddenFieldConstants.js';
export {
  HIDDEN_FIELD_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_MAX_LENGTH,
  HIDDEN_FIELD_PARAM_PATTERN,
  RESERVED_PREFILL_PARAMS,
  UTM_PARAM_NAMES,
  isReservedPrefillParam,
  normalizeHiddenParamName,
  clampHiddenFieldValue,
};

/**
 * Hidden field — never shown to the respondent. Its value comes from the form
 * link (`?<paramName>=value`, or `?<field id>=value` when no name is set),
 * falling back to `defaultValue`. Used for attribution (UTM tags, referrers)
 * and for passing known data (a customer id) through to the response.
 * The answer is a plain string, like TextInputField.
 */
export class HiddenField extends FillableFormField {
  declare paramName?: string;

  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation,
    paramName?: string
  ) {
    super(id, label, clampHiddenFieldValue(defaultValue ?? ''), prefix, hint, placeholder, validation);
    this.type = FieldType.HIDDEN_FIELD;
    // The respondent can't see the field, so it can never be required of them.
    this.validation = new FillableFormFieldValidation(false);
    const name = normalizeHiddenParamName(paramName);
    if (name) this.paramName = name;
  }
}

import { normalizeUrlValue, isStoredUrlValue, URL_FIELD_MAX_LENGTH } from './urlConstants.js';
import {
  TIME_VALUE_PATTERN,
  DEFAULT_TIME_FORMAT,
  isStoredTimeValue,
  normalizeTimeValue,
  normalizeTimeConfig,
  isTimeInRange,
  getTimeBucketLabel,
  formatStoredTime,
} from './timeConstants.js';
import type { TimeFormat, TimeConfig } from './timeConstants.js';
import {
  YES_NO_VALUES,
  YES_NO_LABEL_MAX_LENGTH,
  DEFAULT_YES_LABEL,
  DEFAULT_NO_LABEL,
  isYesNoValue,
  normalizeYesNoLabel,
  getYesNoLabels,
  formatYesNoValue,
} from './yesNoConstants.js';
import type { YesNoValue } from './yesNoConstants.js';
import {
  ADDRESS_PARTS,
  ADDRESS_PART_MAX_LENGTH,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  isAddressPart,
  isAddressObject,
  isEmptyAddressValue,
  normalizeAddressConfig,
  normalizeAddressValue,
  getAddressPartTexts,
  getAddressIssue,
  formatAddressValue,
  describeAddressIssue,
  ADDRESS_PART_NAMES,
} from './addressConstants.js';
import type { AddressPart, AddressValue, AddressConfig, AddressIssue } from './addressConstants.js';
import {
  RANKING_MIN_OPTIONS,
  RANKING_MAX_OPTIONS,
  normalizeRankingOptions,
  isCompleteRanking,
  normalizeRankingValue,
  getRankedFirst,
  formatRankingValue,
} from './rankingConstants.js';
export {
  ADDRESS_PARTS,
  ADDRESS_PART_MAX_LENGTH,
  DEFAULT_ADDRESS_REQUIRED_PARTS,
  isAddressPart,
  isAddressObject,
  isEmptyAddressValue,
  normalizeAddressConfig,
  normalizeAddressValue,
  getAddressPartTexts,
  getAddressIssue,
  formatAddressValue,
  describeAddressIssue,
  ADDRESS_PART_NAMES,
  RANKING_MIN_OPTIONS,
  RANKING_MAX_OPTIONS,
  normalizeRankingOptions,
  isCompleteRanking,
  normalizeRankingValue,
  getRankedFirst,
  formatRankingValue,
};
export type { AddressPart, AddressValue, AddressConfig, AddressIssue };
export {
  normalizeUrlValue,
  isStoredUrlValue,
  URL_FIELD_MAX_LENGTH,
  TIME_VALUE_PATTERN,
  DEFAULT_TIME_FORMAT,
  isStoredTimeValue,
  normalizeTimeValue,
  normalizeTimeConfig,
  isTimeInRange,
  getTimeBucketLabel,
  formatStoredTime,
  YES_NO_VALUES,
  YES_NO_LABEL_MAX_LENGTH,
  DEFAULT_YES_LABEL,
  DEFAULT_NO_LABEL,
  isYesNoValue,
  normalizeYesNoLabel,
  getYesNoLabels,
  formatYesNoValue,
};
export type { TimeFormat, TimeConfig, YesNoValue };

/**
 * Website URL field. The answer is a plain string holding an absolute http(s) address;
 * the widget adds "https://" when the respondent leaves the scheme off (see normalizeUrlValue).
 */
export class UrlField extends FillableFormField {
  constructor(
    id: string,
    label: string,
    defaultValue: string,
    prefix: string,
    hint: string,
    placeholder: string,
    validation: FillableFormFieldValidation
  ) {
    // A stored default that isn't a valid address is dropped, never thrown
    const normalizedDefault = normalizeUrlValue(defaultValue ?? '');
    super(id, label, normalizedDefault ?? '', prefix, hint, placeholder, validation);
    this.type = FieldType.URL_FIELD;
  }
}

/**
 * Time-of-day field. The answer is a "HH:mm" string on a 24-hour clock; timeFormat only
 * changes how the picker shows it. A min after the max means the window wraps midnight.
 */
export class TimeField extends FillableFormField {
  declare minTime?: string;
  declare maxTime?: string;
  timeFormat: TimeFormat;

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
    const normalizedDefault = normalizeTimeValue(defaultValue ?? '');
    super(id, label, normalizedDefault ?? '', prefix, hint, placeholder, validation);
    this.type = FieldType.TIME_FIELD;
    const config = normalizeTimeConfig({ minTime, maxTime, timeFormat });
    this.timeFormat = config.timeFormat;
    if (config.minTime) this.minTime = config.minTime;
    if (config.maxTime) this.maxTime = config.maxTime;
  }
}

/**
 * Yes/No field: two buttons with customizable labels. The answer is the string 'yes' or
 * 'no' (never the label, and never a boolean), so renaming a label can't orphan answers.
 */
export class YesNoField extends FillableFormField {
  declare yesLabel?: string;
  declare noLabel?: string;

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
    super(id, label, isYesNoValue(defaultValue) ? defaultValue : '', prefix, hint, placeholder, validation);
    this.type = FieldType.YES_NO_FIELD;
    const yes = normalizeYesNoLabel(yesLabel);
    const no = normalizeYesNoLabel(noLabel);
    if (yes) this.yesLabel = yes;
    if (no) this.noLabel = no;
  }
}

import {
  SLIDER_DEFAULT_MIN,
  SLIDER_DEFAULT_MAX,
  SLIDER_DEFAULT_STEP,
  SLIDER_BOUND_LIMIT,
  SLIDER_MAX_STEPS,
  SLIDER_LABEL_MAX_LENGTH,
  normalizeSliderConfig,
  isSliderValueValid,
  snapSliderValue,
  normalizeSliderDefault,
  readSliderAnswer,
  normalizeSliderLabel,
  formatSliderValue,
} from './sliderConstants.js';
import type { SliderConfig } from './sliderConstants.js';
import {
  IMAGE_CHOICE_MIN_OPTIONS,
  IMAGE_CHOICE_MAX_OPTIONS,
  IMAGE_CHOICE_LABEL_MAX_LENGTH,
  IMAGE_CHOICE_IMAGE_URL_MAX_LENGTH,
  normalizeOptionImageUrl,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  isImageChoiceAnswer,
  readImageChoiceAnswer,
} from './imageChoiceConstants.js';
import type { ImageChoiceConfig } from './imageChoiceConstants.js';
export {
  SLIDER_DEFAULT_MIN,
  SLIDER_DEFAULT_MAX,
  SLIDER_DEFAULT_STEP,
  SLIDER_BOUND_LIMIT,
  SLIDER_MAX_STEPS,
  SLIDER_LABEL_MAX_LENGTH,
  normalizeSliderConfig,
  isSliderValueValid,
  snapSliderValue,
  normalizeSliderDefault,
  readSliderAnswer,
  normalizeSliderLabel,
  formatSliderValue,
  IMAGE_CHOICE_MIN_OPTIONS,
  IMAGE_CHOICE_MAX_OPTIONS,
  IMAGE_CHOICE_LABEL_MAX_LENGTH,
  IMAGE_CHOICE_IMAGE_URL_MAX_LENGTH,
  normalizeOptionImageUrl,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  isImageChoiceAnswer,
  readImageChoiceAnswer,
};
export type { SliderConfig, ImageChoiceConfig };

/**
 * Slider field: pick a number on a track. The answer is a plain number (like NumberField and
 * RatingField), '' while unanswered. minValue/maxValue/step are repaired in the constructor by
 * normalizeSliderConfig, and the default (kept as a string like every other default) is dropped
 * unless it is an allowed position.
 */
export class SliderField extends FillableFormField {
  minValue: number;
  maxValue: number;
  step: number;
  showValue: boolean;
  declare lowLabel?: string;
  declare highLabel?: string;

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
    const config = normalizeSliderConfig({ minValue, maxValue, step });
    const normalizedDefault = normalizeSliderDefault(defaultValue, config);
    super(id, label, normalizedDefault === null ? '' : String(normalizedDefault), prefix, hint, placeholder, validation);
    this.type = FieldType.SLIDER_FIELD;
    this.minValue = config.minValue;
    this.maxValue = config.maxValue;
    this.step = config.step;
    this.showValue = showValue !== false;
    const low = normalizeSliderLabel(lowLabel);
    const high = normalizeSliderLabel(highLabel);
    if (low) this.lowLabel = low;
    if (high) this.highLabel = high;
  }
}

/**
 * Image choice field: options that each carry a label and an image. The answer is always a string[]
 * of option labels (like a checkbox), one entry when `multiple` is off. Images live in the parallel
 * `optionImages` array (same length as `options`, '' = no image, shown as a placeholder).
 */
export class ImageChoiceField extends FillableFormField {
  options: string[];
  optionImages: string[];
  multiple: boolean;

  constructor(
    id: string,
    label: string,
    _defaultValue: string,
    prefix: string,
    hint: string,
    validation: FillableFormFieldValidation,
    options: unknown = [],
    optionImages: unknown = [],
    multiple: unknown = false
  ) {
    // A choice field has no placeholder and no default answer
    super(id, label, '', prefix, hint, '', validation);
    this.type = FieldType.IMAGE_CHOICE_FIELD;
    const normalized = normalizeImageChoiceOptions(options, optionImages);
    this.options = normalized.options;
    this.optionImages = normalized.optionImages;
    this.multiple = normalizeImageChoiceMultiple(multiple);
  }
}

import {
  SIGNATURE_MIME_TYPE,
  SIGNATURE_MAX_FILES,
  SIGNATURE_MAX_FILE_BYTES,
  SIGNATURE_MAX_FILE_SIZE_MB,
  SIGNATURE_TYPED_NAME_MAX_LENGTH,
  SIGNATURE_FILE_NAME,
  normalizeSignatureConfig,
  isSignatureFileKey,
  isSignatureAnswerKeys,
} from './signatureConstants.js';
import {
  MATRIX_MAX_ROWS,
  MATRIX_MAX_COLUMNS,
  MATRIX_MIN_ROWS,
  MATRIX_MIN_COLUMNS,
  MATRIX_LABEL_MAX_LENGTH,
  MATRIX_ID_PATTERN,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  createMatrixItemId,
  normalizeMatrixItems,
  normalizeMatrixConfig,
  isMatrixAnswerShape,
  isMatrixAnswerEmpty,
  sanitizeMatrixAnswer,
  validateMatrixAnswer,
  encodeMatrixPair,
  parseMatrixPair,
  getMatrixAnswerEntries,
  formatMatrixAnswer,
  getMatrixRowAnswerLabel,
} from './matrixConstants.js';
import type { MatrixItem, MatrixAnswer, MatrixConfig, MatrixAnswerEntry } from './matrixConstants.js';
export {
  SIGNATURE_MIME_TYPE,
  SIGNATURE_MAX_FILES,
  SIGNATURE_MAX_FILE_BYTES,
  SIGNATURE_MAX_FILE_SIZE_MB,
  SIGNATURE_TYPED_NAME_MAX_LENGTH,
  SIGNATURE_FILE_NAME,
  normalizeSignatureConfig,
  isSignatureFileKey,
  isSignatureAnswerKeys,
  MATRIX_MAX_ROWS,
  MATRIX_MAX_COLUMNS,
  MATRIX_MIN_ROWS,
  MATRIX_MIN_COLUMNS,
  MATRIX_LABEL_MAX_LENGTH,
  MATRIX_ID_PATTERN,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  createMatrixItemId,
  normalizeMatrixItems,
  normalizeMatrixConfig,
  isMatrixAnswerShape,
  isMatrixAnswerEmpty,
  sanitizeMatrixAnswer,
  validateMatrixAnswer,
  encodeMatrixPair,
  parseMatrixPair,
  getMatrixAnswerEntries,
  formatMatrixAnswer,
  getMatrixRowAnswerLabel,
};
export type { MatrixItem, MatrixAnswer, MatrixConfig, MatrixAnswerEntry };

/**
 * Signature field. The answer has the same shape as a one-file upload (File[] while filling,
 * string[] of private-bucket keys once submitted), always a single PNG. See signatureConstants.
 */
export class SignatureField extends FillableFormField {
  /** Offer a typed-name signature next to drawing; the typed name is rasterized to the same PNG. */
  allowTyped: boolean;

  constructor(
    id: string,
    label: string,
    prefix: string,
    hint: string,
    validation: FillableFormFieldValidation,
    allowTyped?: boolean
  ) {
    super(id, label, '', prefix, hint, '', validation);
    this.type = FieldType.SIGNATURE_FIELD;
    this.allowTyped = normalizeSignatureConfig({ allowTyped }).allowTyped;
  }
}

/**
 * Matrix / Likert field: statements (rows) answered on a shared scale (columns), one choice per row.
 * The answer is `{ [rowId]: columnId }` keyed by stable ids (see matrixConstants). Bad stored
 * config is repaired by normalizeMatrixConfig, never thrown, so a preview can't blank.
 */
export class MatrixField extends FillableFormField {
  rows: MatrixItem[];
  columns: MatrixItem[];
  requireAllRows: boolean;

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
    super(id, label, '', prefix, hint, '', validation);
    this.type = FieldType.MATRIX_FIELD;
    const config = normalizeMatrixConfig({ rows, columns, requireAllRows });
    this.rows = config.rows;
    this.columns = config.columns;
    this.requireAllRows = config.requireAllRows;
  }
}

/**
 * Address field: a structured answer with up to six sub-parts. The stored answer is an object
 * holding only the shown parts that were filled in (see AddressValue), or '' when left blank.
 * shownParts / requiredParts are plain lists stored as one value; both are repaired on load.
 */
export class AddressField extends FillableFormField {
  declare shownParts?: AddressPart[];
  declare requiredParts?: AddressPart[];
  declare defaultCountry?: string;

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
    // The answer is an object, so there is no text default: the country default is its own setting
    super(id, label, '', prefix, hint, placeholder, validation);
    this.type = FieldType.ADDRESS_FIELD;
    const config = normalizeAddressConfig({ shownParts, requiredParts, defaultCountry });
    this.shownParts = config.shownParts;
    this.requiredParts = config.requiredParts;
    if (config.defaultCountry) this.defaultCountry = config.defaultCountry;
  }
}

/**
 * Ranking field: the respondent orders the options. The stored answer is the option labels in rank
 * order (first = best), always a complete ranking of the field's options, or [] when left unranked.
 */
export class RankingField extends FillableFormField {
  options: string[];

  constructor(
    id: string,
    label: string,
    _defaultValue: string,
    prefix: string,
    hint: string,
    validation: FillableFormFieldValidation,
    options: string[] = []
  ) {
    // Ranking has no placeholder and no default answer
    super(id, label, '', prefix, hint, '', validation);
    this.type = FieldType.RANKING_FIELD;
    this.options = Array.isArray(options) ? options.filter((option) => typeof option === 'string') : [];
  }
}

export enum FieldType {
  TEXT = 'text',
  TEXT_INPUT_FIELD = 'text_input_field',
  EMAIL_FIELD = 'email_field',
  NUMBER_FIELD = 'number_field',
  TEXT_AREA_FIELD = 'text_area_field',
  SELECT_FIELD = 'select_field',
  CHECKBOX_FIELD = 'checkbox_field',
  RADIO_FIELD = 'radio_field',
  DATE_FIELD = 'date_field',
  FILE_UPLOAD_FIELD = 'file_upload_field',
  PHONE_NUMBER_FIELD = 'phone_number_field',
  RATING_FIELD = 'rating_field',
  HIDDEN_FIELD = 'hidden_field',
  URL_FIELD = 'url_field',
  TIME_FIELD = 'time_field',
  YES_NO_FIELD = 'yes_no_field',
  SLIDER_FIELD = 'slider_field',
  IMAGE_CHOICE_FIELD = 'image_choice_field',
  SIGNATURE_FIELD = 'signature_field',
  MATRIX_FIELD = 'matrix_field',
  ADDRESS_FIELD = 'address_field',
  RANKING_FIELD = 'ranking_field',
  RICH_TEXT_FIELD = 'rich_text_field',
  GRID_FIELD = 'grid_field',
  FORM_FIELD = 'form_field',
  FILLABLE_FORM_FIELD = 'fillable_form_field',
  NON_FILLABLE_FORM_FIELD = 'non_fillable_form_field',
  TEXT_FIELD_VALIDATION = 'text_field_validation',
  CHECKBOX_FIELD_VALIDATION = 'checkbox_field_validation',
}

/**
 * Serialization utility for FormField classes
 * Converts field instances to plain objects for storage
 *
 * When adding new field types: No changes needed here - uses spread operator
 */
export const serializeFormField = (field: FormField): any => {
  return {
    ...field,
    __type: field.type,
  };
};

/**
 * Deserialization utility for FormField classes
 * Reconstructs field instances from stored data
 *
 * CRITICAL: When adding new field types, you MUST:
 * 1. Add new case to switch statement
 * 2. Create appropriate validation object using getValidation helper
 * 3. Pass all constructor parameters in correct order
 * 4. Handle any field-specific properties (like min/max, options, etc.)
 *
 * The getValidation helper automatically handles:
 * - TextFieldValidation for TEXT_INPUT_FIELD and TEXT_AREA_FIELD
 * - FillableFormFieldValidation for all other field types
 */
const deserializeFieldByType = (data: any): FormField | null => {
  // `data.validation` is the canonical source; `data.required`/`data.min`/`data.max` are
  // fallbacks for field payloads that set these at the top level instead (e.g. the AI
  // form-edit tools). `??` only falls through on null/undefined, so an explicit `false`
  // or `0` in `data.validation` is never overridden by the fallback.
  const getValidation = (data: any, fieldType: FieldType) => {
    const required = data.validation?.required ?? data.required ?? false;

    if (
      fieldType === FieldType.TEXT_INPUT_FIELD ||
      fieldType === FieldType.TEXT_AREA_FIELD
    ) {
      return new TextFieldValidation(
        required,
        data.validation?.minLength ?? data.min,
        data.validation?.maxLength ?? data.max
      );
    }

    if (fieldType === FieldType.CHECKBOX_FIELD) {
      return new CheckboxFieldValidation(
        required,
        data.validation?.minSelections,
        data.validation?.maxSelections
      );
    }

    return new FillableFormFieldValidation(required);
  };

  // Assigns the sanitized answer key after construction (never a constructor
  // param — see FillableFormField.grading) so every `new XField(...)` call
  // site across the monorepo keeps compiling unchanged.
  const withGrading = <T extends FillableFormField>(field: T): T => {
    const grading = sanitizeFieldGrading(data.grading);
    if (grading) field.grading = grading;
    if (typeof data.suffix === 'string' && data.suffix) field.suffix = data.suffix;
    return field;
  };

  switch (data.type || data.__type) {
    case FieldType.TEXT_INPUT_FIELD:
      return withGrading(new TextInputField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(data, FieldType.TEXT_INPUT_FIELD) as TextFieldValidation
      ));
    case FieldType.TEXT_AREA_FIELD:
      return withGrading(new TextAreaField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(data, FieldType.TEXT_AREA_FIELD) as TextFieldValidation
      ));
    case FieldType.EMAIL_FIELD:
      return withGrading(new EmailField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.EMAIL_FIELD
        ) as FillableFormFieldValidation
      ));
    case FieldType.NUMBER_FIELD:
      return withGrading(new NumberField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.NUMBER_FIELD
        ) as FillableFormFieldValidation,
        data.min,
        data.max
      ));
    case FieldType.SELECT_FIELD:
      return withGrading(new SelectField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.SELECT_FIELD
        ) as FillableFormFieldValidation,
        data.options || []
      ));
    case FieldType.RADIO_FIELD:
      return withGrading(new RadioField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.RADIO_FIELD
        ) as FillableFormFieldValidation,
        data.options || []
      ));
    case FieldType.CHECKBOX_FIELD:
      return withGrading(new CheckboxField(
        data.id,
        data.label || '',
        data.defaultValues || data.defaultValue || [], // Support both new and legacy formats
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.CHECKBOX_FIELD
        ) as CheckboxFieldValidation,
        data.options || []
      ));
    case FieldType.DATE_FIELD:
      return withGrading(new DateField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.DATE_FIELD
        ) as FillableFormFieldValidation,
        data.minDate,
        data.maxDate
      ));
    case FieldType.FILE_UPLOAD_FIELD:
      return withGrading(new FileUploadField(
        data.id,
        data.label || '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.FILE_UPLOAD_FIELD
        ) as FillableFormFieldValidation,
        data.allowedMimeTypes,
        data.maxFileSizeMb,
        data.maxFiles
      ));
    case FieldType.PHONE_NUMBER_FIELD:
      return withGrading(new PhoneNumberField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.PHONE_NUMBER_FIELD
        ) as FillableFormFieldValidation,
        data.defaultCountry
      ));
    case FieldType.RATING_FIELD:
      return withGrading(new RatingField(
        data.id,
        data.label || '',
        data.defaultValue || '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.RATING_FIELD
        ) as FillableFormFieldValidation,
        data.ratingStyle,
        data.minValue,
        data.maxValue,
        typeof data.lowLabel === 'string' ? data.lowLabel : undefined,
        typeof data.highLabel === 'string' ? data.highLabel : undefined
      ));
    case FieldType.HIDDEN_FIELD:
      return withGrading(new HiddenField(
        data.id,
        data.label || '',
        typeof data.defaultValue === 'string' ? data.defaultValue : '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.HIDDEN_FIELD
        ) as FillableFormFieldValidation,
        data.paramName
      ));
    case FieldType.URL_FIELD:
      return withGrading(new UrlField(
        data.id,
        data.label || '',
        typeof data.defaultValue === 'string' ? data.defaultValue : '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.URL_FIELD
        ) as FillableFormFieldValidation
      ));
    case FieldType.TIME_FIELD:
      return withGrading(new TimeField(
        data.id,
        data.label || '',
        typeof data.defaultValue === 'string' ? data.defaultValue : '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.TIME_FIELD
        ) as FillableFormFieldValidation,
        typeof data.minTime === 'string' ? data.minTime : undefined,
        typeof data.maxTime === 'string' ? data.maxTime : undefined,
        typeof data.timeFormat === 'string' ? data.timeFormat : undefined
      ));
    case FieldType.YES_NO_FIELD:
      return withGrading(new YesNoField(
        data.id,
        data.label || '',
        typeof data.defaultValue === 'string' ? data.defaultValue : '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.YES_NO_FIELD
        ) as FillableFormFieldValidation,
        typeof data.yesLabel === 'string' ? data.yesLabel : undefined,
        typeof data.noLabel === 'string' ? data.noLabel : undefined
      ));
    case FieldType.SLIDER_FIELD:
      return withGrading(new SliderField(
        data.id,
        data.label || '',
        typeof data.defaultValue === 'string' ? data.defaultValue : '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.SLIDER_FIELD
        ) as FillableFormFieldValidation,
        data.minValue,
        data.maxValue,
        data.step,
        typeof data.lowLabel === 'string' ? data.lowLabel : undefined,
        typeof data.highLabel === 'string' ? data.highLabel : undefined,
        typeof data.showValue === 'boolean' ? data.showValue : undefined
      ));
    case FieldType.IMAGE_CHOICE_FIELD:
      return withGrading(new ImageChoiceField(
        data.id,
        data.label || '',
        '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.IMAGE_CHOICE_FIELD
        ) as FillableFormFieldValidation,
        data.options,
        data.optionImages,
        data.multiple
      ));
    case FieldType.SIGNATURE_FIELD:
      return withGrading(new SignatureField(
        data.id,
        data.label || '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.SIGNATURE_FIELD
        ) as FillableFormFieldValidation,
        typeof data.allowTyped === 'boolean' ? data.allowTyped : undefined
      ));
    case FieldType.MATRIX_FIELD:
      return withGrading(new MatrixField(
        data.id,
        data.label || '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.MATRIX_FIELD
        ) as FillableFormFieldValidation,
        data.rows,
        data.columns,
        typeof data.requireAllRows === 'boolean' ? data.requireAllRows : undefined
      ));
    case FieldType.ADDRESS_FIELD:
      return withGrading(new AddressField(
        data.id,
        data.label || '',
        '',
        data.prefix || '',
        data.hint || '',
        data.placeholder || '',
        getValidation(
          data,
          FieldType.ADDRESS_FIELD
        ) as FillableFormFieldValidation,
        data.shownParts,
        data.requiredParts,
        data.defaultCountry
      ));
    case FieldType.RANKING_FIELD:
      return withGrading(new RankingField(
        data.id,
        data.label || '',
        '',
        data.prefix || '',
        data.hint || '',
        getValidation(
          data,
          FieldType.RANKING_FIELD
        ) as FillableFormFieldValidation,
        Array.isArray(data.options) ? data.options : []
      ));
    case FieldType.RICH_TEXT_FIELD: {
      const richTextContent = data.content || '';
      return new RichTextFormField(data.id, richTextContent);
    }
    case FieldType.GRID_FIELD:
      return new GridField(data.id, sanitizeGridColumnWidths(data.columnWidths));
    default:
      console.warn(
        `[deserializeFormField] Unknown field type "${(data as { type?: string }).type}" for id "${data.id}". Skipping field.`
      );
      return null;
  }
};

/**
 * Reconstructs a field from stored data. The layout pointers are copied for every type here (not only
 * in deserializeFormSchema) because the viewer and the builder store call this per field. They are set
 * only when valid, so a field without a grid keeps exactly today's shape. A grid never nests (I1).
 */
export const deserializeFormField = (data: any): FormField | null => {
  const field = deserializeFieldByType(data);
  if (!field || field.type === FieldType.GRID_FIELD) return field;

  const gridId = sanitizeGridId(data?.gridId);
  if (gridId === undefined) return field;

  field.gridId = gridId;
  const gridColumn = sanitizeGridColumn(data.gridColumn);
  if (gridColumn !== undefined) field.gridColumn = gridColumn;
  return field;
};

export const serializeFormSchema = (schema: FormSchema): any => {
  return {
    ...schema,
    layout: schema.layout, // Explicitly preserve layout object
    pages: schema.pages.map((page) => ({
      ...page,
      fields: page.fields.map(serializeFormField),
    })),
  };
};

export const deserializeFormSchema = (data: any): FormSchema => {
  const schema: FormSchema = {
    ...data,
    layout: data.layout, // Explicitly preserve layout object
    pages: (data.pages || []).map((page: any) => ({
      ...page,
      // No-op (same array) for a page without a grid
      fields: canonicalizeFields(
        (page.fields || [])
          .map((fieldData: any) => {
            const field = deserializeFormField(fieldData);
            if (field && fieldData.deleted) field.deleted = true;
            return field;
          })
          .filter((f: FormField | null): f is FormField => f !== null)
      ),
    })),
  };

  // Conditions come from persisted JSON / Y.js — validate at this trust
  // boundary so malformed rules are dropped rather than propagated
  const conditions = sanitizeConditions(data?.conditions);
  if (conditions) {
    schema.conditions = conditions;
  } else {
    delete schema.conditions;
  }

  return schema;
};

export interface EmailFieldInfo {
  id: string;
  label: string;
  required: boolean;
}

// Finds every EmailField in a (deserialized) form schema, in page/field order.
// Shared by the email plugin config, the response-copy settings UI, and form-viewer's
// respondent "send me a copy" checkbox, so recipient-field discovery stays consistent.
export const extractEmailFields = (schema: FormSchema | null | undefined): EmailFieldInfo[] => {
  if (!schema?.pages) return [];
  const fields: EmailFieldInfo[] = [];
  for (const page of schema.pages) {
    for (const field of page.fields) {
      if (field instanceof EmailField) {
        fields.push({
          id: field.id,
          label: field.label || 'Unlabeled Field',
          required: field.validation?.required ?? false,
        });
      }
    }
  }
  return fields;
};

// Plugin Metadata Types
export type PluginMetadata = Record<string, any>;

// Quiz-specific metadata (stored under 'quiz-grading' key)
export interface QuizFieldResult {
  fieldId: string;
  fieldLabel: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  marksAwarded: number;
  maxMarks: number;
}

export interface QuizGradingMetadata {
  quizScore: number;
  totalMarks: number;
  percentage: number;
  passThreshold: number;
  fieldResults: QuizFieldResult[];
  gradedAt: string;
  gradedBy: 'plugin' | 'manual';
}

// Response types
export interface ResponseTag {
  id: string;
  formId: string;
  name: string;
  color: string;
  createdAt: Date;
}

export interface FormResponse {
  id: string;
  formId: string;
  data: Record<string, any>;
  metadata?: PluginMetadata;
  respondentEmail?: string;
  submittedAt: Date;
  tags?: ResponseTag[];
  hasBeenEdited?: boolean;
  lastEditedAt?: string;
  lastEditedBy?: User;
  totalEdits?: number;
  editHistory?: ResponseEditHistory[];
}

// Response Edit Tracking Types
export interface ResponseEditHistory {
  id: string;
  responseId: string;
  editedBy: User;
  editedAt: string;
  editType: EditType;
  editReason?: string;
  ipAddress?: string;
  userAgent?: string;
  totalChanges: number;
  changesSummary?: string;
  fieldChanges: ResponseFieldChange[];
}

export interface ResponseFieldChange {
  id: string;
  fieldId: string;
  fieldLabel: string;
  fieldType: string;
  previousValue: any;
  newValue: any;
  changeType: ChangeType;
  valueChangeSize?: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  image?: string;
}

export enum EditType {
  MANUAL = 'MANUAL',
  SYSTEM = 'SYSTEM',
  BULK = 'BULK',
  /** The respondent edited their own submission (see isRespondentEditEnabled). */
  RESPONDENT = 'RESPONDENT',
}

export enum ChangeType {
  ADD = 'ADD',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
}

// Input types for mutations
export interface UpdateResponseInput {
  responseId: string;
  data: Record<string, any>;
  editReason?: string;
}

// API Response types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// GraphQL types
export interface GraphQLContext {
  user?: any; // Will be extended later with auth
  prisma?: any; // Prisma client instance
}

// Common types
export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// Re-export conditional logic types and evaluator
export * from './conditions.js';
// Whole-form logic health (shared by the Logic tab and the AI chat)
export * from './logicHealth.js';

// Grid layout helpers
export * from './grid.js';

// URL prefill: reading answers from a form link, and building such a link
export * from './prefill.js';

// Answer recall: {{fieldId}} tokens in question text
export * from './recall.js';

// Re-export native quiz types, sanitizers and shared defaults
export * from './quiz.js';

// Re-export validation schemas and types
export * from './validation.js';

// Re-export React Hook Form utilities
export * from './formHookUtils.js';

// Re-export plugin types
export * from './plugins.js';

// Re-export Form Embed v1 types, defaults and predicates. These live in their
// own leaf module (no imports at all) so that consumers which only need embed
// constants can import './embed.js' directly and avoid this barrel — several
// modules here import back from index.ts, and that cycle leaves the barrel
// partially initialised under CommonJS test runners.
export * from './embed.js';
export * from './brandKit.js';

// Readable names for accepted file types, and the file upload help line (leaf module)
export * from './fileTypeLabels.js';
export * from './formFlow.js';

/**
 * 📋 INTEGRATION CHECKLIST - When adding new field types or properties:
 *
 * REQUIRED FILES TO UPDATE:
 *
 * 1. 📄 packages/types/src/index.ts (THIS FILE)
 *    - Add field class with proper inheritance
 *    - Add FieldType enum value
 *    - Update deserializeFormField switch case
 *    - Add validation class if needed
 *
 * 2. 📄 packages/types/src/validation.ts
 *    - Add Zod validation schema for new field type
 *    - Update getFieldValidationSchema function
 *    - Add cross-field validation if needed
 *
 * 3. 📄 packages/ui/src/renderers/FormFieldRenderer.tsx
 *    - Add switch case for new field type
 *    - Handle rendering logic and validation display
 *    - Add character counting or constraint display
 *
 * 4. 📄 apps/form-app/src/components/form-builder/field-settings/
 *    - Create new settings component for field-specific properties
 *    - Update FieldTypeSpecificSettings.tsx to include new component
 *
 * 5. 📄 apps/form-app/src/hooks/useFieldEditor.ts
 *    - Update extractFieldData function to handle new properties
 *    - Update handleSave function if specialized validation is used
 *    - Add field watching for validation triggers
 *
 * 6. 📄 apps/form-app/src/store/useFormBuilderStore.ts (CRITICAL for YJS collaboration)
 *    - Update createFormField function for proper field instantiation
 *    - Update serializeFieldToYMap function for YJS storage
 *    - Update extractFieldData function for YJS data retrieval
 *    - Update createYJSFieldMap function for validation object storage
 *    - Update updateField function to handle validation object format from field editor
 *    - Update deserializePagesFromYJS function for proper deserialization
 *
 * 7. 📄 apps/backend/src/scripts/seed-templates.ts
 *    - Update template examples to use new field types
 *    - Ensure proper validation objects are used
 *
 * TESTING CHECKLIST:
 *
 * ✅ Field creation in form builder
 * ✅ Field settings save/load correctly
 * ✅ Field duplication preserves all properties (including validation constraints)
 * ✅ Field rendering in form viewer
 * ✅ Form submission with validation
 * ✅ Serialization/deserialization works
 * ✅ YJS collaborative editing preserves validation data
 * ✅ Template seeding succeeds
 * ✅ Character limits display and validate (for text fields)
 * ✅ Cross-field validation works (min ≤ max constraints)
 *
 * EXAMPLES:
 *
 * For reference on implementing character limits (TextInputField/TextAreaField):
 * - See TextFieldValidation class implementation
 * - See CharacterLimitSettings component
 * - See FormFieldRenderer character count display
 * - See validation schema with cross-field validation
 *
 * For reference on field constraints (NumberField):
 * - See min/max properties stored directly on field
 * - See NumberRangeSettings component
 * - See validation schema with range validation
 */

export {
  GRAPHQL_ERROR_CODES,
  type GraphQLErrorCode,
  isGraphQLErrorCode,
} from './graphql.js';
