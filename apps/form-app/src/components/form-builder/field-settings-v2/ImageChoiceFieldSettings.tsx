import React, { useRef, useState } from 'react';
import { useParams } from 'react-router';
import {
  ImageChoiceField,
  IMAGE_CHOICE_MAX_OPTIONS,
  type ImageChoiceFieldFormData,
} from '@dculus/types';
import { clampSinglePickGrading } from '@dculus/types/quiz.js';
import { Controller, useWatch, type FieldErrors } from 'react-hook-form';
import { ImageOff, ImagePlus, Plus, Settings, Trash2, X } from 'lucide-react';
import { Button, Checkbox, Input, Label, Switch, toastError } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';
import { uploadFileHTTP, UploadError } from '../../../services/fileUploadService';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { GradingSettings } from './GradingSettings';
import { resolveUploadTarget } from './imageChoiceUpload';

interface ImageChoiceFieldSettingsProps {
  field: ImageChoiceField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/**
 * Settings for IMAGE_CHOICE_FIELD: the option cards (a label and an optional picture each),
 * single or multiple pick, required, and (quiz mode) the correct option(s).
 *
 * `options` and `optionImages` are parallel arrays: every add, remove and edit below changes
 * both together so a picture always stays with its label.
 */
export const ImageChoiceFieldSettings: React.FC<ImageChoiceFieldSettingsProps> = ({
  field,
  isConnected,
  isReadOnly = false,
  onUpdate,
  onFieldSwitch: _onFieldSwitch,
}) => {
  const constants = useFieldSettingsConstants();
  const { t } = useTranslation('fieldSettingsConstants');
  const { formId } = useParams<{ formId: string }>();
  const isEditable = isConnected && !isReadOnly;
  const {
    form,
    errors: formErrors,
    saveStatus,
    handleSave,
  } = useFieldEditor({
    field,
    enabled: isEditable && !!onUpdate,
    onSave: (updates, fieldId) => onUpdate?.(updates, fieldId),
  });

  const { control, watch, setValue, getValues } = form;
  const errors = formErrors as FieldErrors<ImageChoiceFieldFormData>;
  const { enabled: isQuizModeEnabled } = useQuizMode();
  const watched = useWatch({ control }) as Partial<ImageChoiceFieldFormData>;
  const options: string[] = watched?.options ?? [];
  const images: string[] = watched?.optionImages ?? [];

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadIndexRef = useRef<number>(-1);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  // The field being edited right now, so a finished upload can tell the field changed meanwhile
  const currentFieldIdRef = useRef<string | undefined>(undefined);
  currentFieldIdRef.current = field?.id;

  if (!field) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground dark:text-gray-400">
        <div className="text-center">
          <Settings className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">{constants.INFO_MESSAGES.SELECT_FIELD_TO_EDIT}</p>
        </div>
      </div>
    );
  }

  const readPair = () => ({
    labels: [...((getValues('options') as string[] | undefined) ?? [])],
    pics: [...((getValues('optionImages') as string[] | undefined) ?? [])],
  });

  // Keeps the two arrays the same length however the document got out of step
  const commit = (labels: string[], pics: string[]) => {
    const aligned = labels.map((_, i) => pics[i] ?? '');
    setValue('options', labels, { shouldDirty: true, shouldValidate: true });
    setValue('optionImages', aligned, { shouldDirty: true, shouldValidate: true });
  };

  const addOption = () => {
    const { labels, pics } = readPair();
    if (labels.length >= IMAGE_CHOICE_MAX_OPTIONS) return;
    commit([...labels, ''], [...pics, '']);
  };

  const updateLabel = (index: number, value: string) => {
    const { labels, pics } = readPair();
    labels[index] = value;
    commit(labels, pics);
  };

  const removeOption = (index: number) => {
    const { labels, pics } = readPair();
    commit(
      labels.filter((_, i) => i !== index),
      pics.filter((_, i) => i !== index)
    );
  };

  const setImage = (index: number, url: string) => {
    const { labels, pics } = readPair();
    pics[index] = url;
    commit(labels, pics);
  };

  const openPicker = (index: number) => {
    uploadIndexRef.current = index;
    fileInputRef.current?.click();
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const index = uploadIndexRef.current;
    event.target.value = '';
    if (!file || index < 0 || !formId) return;
    // Remember which field and option the picture is for: both can change during the upload
    const startFieldId = field?.id;
    const startLabel = readPair().labels[index] ?? '';
    setUploadingIndex(index);
    try {
      const result = await uploadFileHTTP(file, 'FormOptionImage', formId);
      const target = resolveUploadTarget(
        index,
        startLabel,
        readPair().labels,
        currentFieldIdRef.current === startFieldId
      );
      if (target >= 0) setImage(target, result.url);
    } catch (error) {
      const code = error instanceof UploadError ? error.code : '';
      if (code === 'FILE_TOO_LARGE') {
        toastError(
          t('imageChoiceSettings.errors.tooLarge.title'),
          t('imageChoiceSettings.errors.tooLarge.message')
        );
      } else if (code === 'EDITOR_ACCESS_REQUIRED' || code === 'FORBIDDEN') {
        toastError(
          t('imageChoiceSettings.errors.denied.title'),
          t('imageChoiceSettings.errors.denied.message')
        );
      } else {
        toastError(
          t('imageChoiceSettings.errors.failed.title'),
          t('imageChoiceSettings.errors.failed.message')
        );
      }
    } finally {
      setUploadingIndex(null);
    }
  };

  const optionErrors = Array.isArray(errors.options) ? errors.options : undefined;
  const optionsListError =
    errors.options && !Array.isArray(errors.options) ? (errors.options as any) : undefined;
  const imageErrors = Array.isArray(errors.optionImages) ? errors.optionImages : undefined;

  return (
    <div className="h-full flex flex-col">
      <FieldSettingsHeader field={field} saveStatus={saveStatus} isConnected={isConnected} />

      <div className="flex-1 overflow-y-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          className="p-4 space-y-6"
        >
          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.BASIC_SETTINGS}
            </h4>

            <FormInputField
              name="label"
              recallFieldId={field.id}
              label={constants.LABELS.LABEL}
              placeholder={constants.PLACEHOLDERS.FIELD_LABEL}
              multiline={true}
              rows={2}
              control={control}
              error={errors.label}
              disabled={!isEditable}
            />

            <FormInputField
              name="hint"
              recallFieldId={field.id}
              label={constants.LABELS.HELP_TEXT}
              placeholder={constants.PLACEHOLDERS.HELP_TEXT}
              multiline={true}
              rows={2}
              control={control}
              error={errors.hint}
              disabled={!isEditable}
            />
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>{constants.SECTION_TITLES.OPTIONS}</h4>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              data-testid="image-choice-file-input"
              onChange={handleFile}
            />

            <div
              data-settings-field
              data-field-path="options"
              className="space-y-2"
              data-testid="image-choice-options"
            >
              {options.map((label, index) => {
                const url = images[index] ?? '';
                const busy = uploadingIndex === index;
                return (
                  <div
                    key={index}
                    className="flex items-start gap-2 rounded-lg border border-input p-2"
                    data-testid={`image-choice-option-${index}`}
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
                      {url ? (
                        <img src={url} alt={label} className="h-full w-full object-cover" />
                      ) : (
                        <ImageOff className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Input
                        value={label}
                        onChange={(e) => updateLabel(index, e.target.value)}
                        placeholder={t('placeholders.optionPlaceholder', {
                          values: { index: index + 1 },
                        })}
                        aria-label={t('imageChoiceSettings.optionLabel', {
                          values: { index: index + 1 },
                        })}
                        disabled={!isEditable}
                        data-testid={`image-choice-option-label-${index}`}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openPicker(index)}
                          disabled={!isEditable || busy || !formId}
                          data-testid={`image-choice-upload-${index}`}
                        >
                          <ImagePlus className="mr-1.5 h-3.5 w-3.5" />
                          {busy
                            ? t('imageChoiceSettings.uploading')
                            : url
                              ? t('imageChoiceSettings.replaceImage')
                              : t('imageChoiceSettings.uploadImage')}
                        </Button>
                        {url && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setImage(index, '')}
                            disabled={!isEditable || busy}
                            data-testid={`image-choice-remove-image-${index}`}
                          >
                            <X className="mr-1 h-3.5 w-3.5" />
                            {t('imageChoiceSettings.removeImage')}
                          </Button>
                        )}
                      </div>
                      <ErrorMessage error={optionErrors?.[index]} />
                      <ErrorMessage error={imageErrors?.[index]} />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeOption(index)}
                      disabled={!isEditable || uploadingIndex !== null}
                      aria-label={t('imageChoiceSettings.removeOption', {
                        values: { index: index + 1 },
                      })}
                      data-testid={`image-choice-remove-option-${index}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
            <ErrorMessage error={optionsListError} />

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addOption}
              disabled={!isEditable || options.length >= IMAGE_CHOICE_MAX_OPTIONS}
              data-testid="image-choice-add-option"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {t('imageChoiceSettings.addOption')}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t('imageChoiceSettings.optionsHint', { values: { max: IMAGE_CHOICE_MAX_OPTIONS } })}
            </p>

            <div
              className="flex items-center justify-between gap-3"
              data-testid="image-choice-multiple-setting"
            >
              <Label htmlFor="image-choice-multiple" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {t('labels.imageChoiceMultiple')}
              </Label>
              <Controller
                name="multiple"
                control={control}
                render={({ field: cf }) => (
                  <Switch
                    id="image-choice-multiple"
                    checked={cf.value === true}
                    onCheckedChange={(checked) => {
                      cf.onChange(checked);
                      // A single-pick field has one correct option; keep the answer key to that
                      if (!checked) {
                        const grading = getValues('grading');
                        const clamped = clampSinglePickGrading(grading);
                        if (clamped !== grading) {
                          setValue('grading', clamped, { shouldDirty: true, shouldValidate: true });
                        }
                      }
                    }}
                    disabled={!isEditable}
                  />
                )}
              />
            </div>
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.VALIDATION}
            </h4>

            <div className="flex items-center space-x-2">
              <Controller
                name="required"
                control={control}
                render={({ field: controllerField }) => (
                  <Checkbox
                    id="field-required"
                    checked={controllerField.value || false}
                    onCheckedChange={controllerField.onChange}
                    disabled={!isEditable}
                  />
                )}
              />
              <Label htmlFor="field-required" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {constants.LABELS.REQUIRED_FIELD}
              </Label>
            </div>
          </div>

          {isQuizModeEnabled && (
            <GradingSettings
              fieldType={field.type}
              options={options}
              multiple={watched?.multiple === true}
              watch={watch as any}
              setValue={setValue as any}
              errors={formErrors as any}
              isEditable={isEditable}
            />
          )}

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default ImageChoiceFieldSettings;
