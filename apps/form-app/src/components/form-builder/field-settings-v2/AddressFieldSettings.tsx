import React from 'react';
import {
  ADDRESS_PARTS,
  AddressField,
  type AddressFieldFormData,
  type AddressPart,
} from '@dculus/types';
import { Controller, useWatch, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';

interface AddressFieldSettingsProps {
  field: AddressField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

const PART_TEST_ID: Record<AddressPart, string> = {
  line1: 'line1',
  line2: 'line2',
  city: 'city',
  state: 'state',
  postalCode: 'postal-code',
  country: 'country',
};

/**
 * Settings for ADDRESS_FIELD: which sub-parts respondents see, which of those they must fill in,
 * and an optional country to pre-fill. A required part must be shown, so hiding a part also
 * un-requires it.
 */
export const AddressFieldSettings: React.FC<AddressFieldSettingsProps> = ({
  field,
  isConnected,
  isReadOnly = false,
  onUpdate,
  onFieldSwitch: _onFieldSwitch,
}) => {
  const constants = useFieldSettingsConstants();
  const { t } = useTranslation('fieldSettingsConstants');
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

  const { control, setValue, getValues } = form;
  const errors = formErrors as FieldErrors<AddressFieldFormData>;
  const watched = useWatch({ control }) as Partial<AddressFieldFormData>;
  const shownParts: AddressPart[] = Array.isArray(watched?.shownParts) ? watched.shownParts : [];
  const requiredParts: AddressPart[] = Array.isArray(watched?.requiredParts) ? watched.requiredParts : [];

  const setShown = (part: AddressPart, shown: boolean) => {
    const current = (getValues('shownParts') as AddressPart[] | undefined) ?? [];
    const next = ADDRESS_PARTS.filter((p) => (p === part ? shown : current.includes(p)));
    setValue('shownParts', next, { shouldDirty: true, shouldValidate: true });
    if (!shown) {
      const required = (getValues('requiredParts') as AddressPart[] | undefined) ?? [];
      if (required.includes(part)) {
        setValue(
          'requiredParts',
          required.filter((p) => p !== part),
          { shouldDirty: true, shouldValidate: true }
        );
      }
    }
  };

  const setRequired = (part: AddressPart, required: boolean) => {
    const current = (getValues('requiredParts') as AddressPart[] | undefined) ?? [];
    const next = ADDRESS_PARTS.filter((p) => (p === part ? required : current.includes(p)));
    setValue('requiredParts', next, { shouldDirty: true, shouldValidate: true });
  };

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
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {t('sectionTitles.addressSettings')}
            </h4>
            <p className="text-xs text-muted-foreground">{t('addressSettings.partsHint')}</p>

            <div
              data-settings-field
              data-field-path="shownParts"
              className="rounded-lg border border-input"
              data-testid="address-parts-setting"
            >
              <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-2 p-3 text-sm">
                <span className="text-xs font-medium text-muted-foreground">{t('addressSettings.partColumn')}</span>
                <span className="text-xs font-medium text-muted-foreground">{t('addressSettings.showColumn')}</span>
                <span className="text-xs font-medium text-muted-foreground">{t('addressSettings.requiredColumn')}</span>
                <Controller
                  name="shownParts"
                  control={control}
                  render={() => (
                    <>
                      {ADDRESS_PARTS.map((part) => {
                        const shown = shownParts.includes(part);
                        const partLabel = t(`addressSettings.parts.${part}`);
                        return (
                          <React.Fragment key={part}>
                            <Label htmlFor={`address-show-${part}`} className="text-sm font-normal">
                              {partLabel}
                            </Label>
                            <Checkbox
                              id={`address-show-${part}`}
                              data-testid={`address-part-show-${PART_TEST_ID[part]}`}
                              aria-label={t('addressSettings.showPart', { values: { part: partLabel } })}
                              checked={shown}
                              onCheckedChange={(checked) => setShown(part, checked === true)}
                              disabled={!isEditable}
                            />
                            <Checkbox
                              data-testid={`address-part-required-${PART_TEST_ID[part]}`}
                              aria-label={t('addressSettings.requirePart', { values: { part: partLabel } })}
                              checked={shown && requiredParts.includes(part)}
                              onCheckedChange={(checked) => setRequired(part, checked === true)}
                              disabled={!isEditable || !shown}
                            />
                          </React.Fragment>
                        );
                      })}
                    </>
                  )}
                />
              </div>
            </div>
            <ErrorMessage error={errors.shownParts as any} />
            <ErrorMessage error={errors.requiredParts as any} />

            {shownParts.includes('country') && (
              <div data-testid="address-default-country-setting">
                <FormInputField
                  name="defaultCountry"
                  label={t('labels.addressDefaultCountry')}
                  placeholder={t('placeholders.addressDefaultCountry')}
                  control={control}
                  error={errors.defaultCountry}
                  disabled={!isEditable}
                />
              </div>
            )}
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
            <p className="text-xs text-muted-foreground">{t('addressSettings.requiredHint')}</p>
          </div>

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default AddressFieldSettings;
