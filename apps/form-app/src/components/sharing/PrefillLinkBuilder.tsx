import React, { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import {
  FieldType,
  buildPrefillSearch,
  canPrefillFromLink,
  coercePrefillValue,
  deserializeFormSchema,
  findPrefillParamCollisions,
  getPrefillParamName,
  normalizeRatingConfig,
  resolveLabelForDisplay,
  type FillableFormField,
  type FormField,
} from '@dculus/types';
import { AlertTriangle, Check, ChevronDown, Copy, EyeOff, Link2 } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { localizedYesNoLabels, type YesNoLabelDefaults } from '../../lib/yesNoLabels';

interface PrefillLinkBuilderProps {
  /** Public respondent URL the query string is added to. */
  formUrl: string;
  /** The form schema as GraphQL returns it (plain JSON). */
  formSchema: unknown;
}

/** Placeholder hints per field type; the reader in @dculus/types accepts exactly these shapes. */
const inputTypeFor = (type: FieldType): 'text' | 'number' | 'date' | 'email' | 'time' => {
  switch (type) {
    case FieldType.NUMBER_FIELD:
    case FieldType.SLIDER_FIELD:
      return 'number';
    case FieldType.DATE_FIELD:
      return 'date';
    case FieldType.EMAIL_FIELD:
      return 'email';
    case FieldType.TIME_FIELD:
      return 'time';
    default:
      return 'text';
  }
};

const choiceLabel = (field: FormField, item: string, defaults: YesNoLabelDefaults): string => {
  if (field.type !== FieldType.YES_NO_FIELD) return item;
  const labels = localizedYesNoLabels(field as { yesLabel?: string; noLabel?: string }, defaults);
  return item === 'yes' ? labels.yes : labels.no;
};

const optionsOf = (field: FormField): string[] => {
  const options = (field as { options?: unknown }).options;
  return Array.isArray(options) ? options.filter((o): o is string => typeof o === 'string' && o !== '') : [];
};

/**
 * Select item values are positions, never the option text, so an option that
 * happens to be named like the "no value" item can still be picked.
 */
const NO_VALUE = 'none';
const choiceItems = (field: FormField): string[] => {
  // The link carries the stored keys; the picker shows the field's own button labels
  if (field.type === FieldType.YES_NO_FIELD) return ['yes', 'no'];
  if (field.type === FieldType.RATING_FIELD) {
    const { minValue, maxValue } = normalizeRatingConfig(field);
    return Array.from({ length: maxValue - minValue + 1 }, (_, i) => String(minValue + i));
  }
  return optionsOf(field);
};

/**
 * "Build a prefilled link": type values for any field a link can fill (hidden
 * fields included) and copy a form link that opens with them already set.
 * Values never leave the browser; they only become the link's query string.
 */
export const PrefillLinkBuilder: React.FC<PrefillLinkBuilderProps> = ({ formUrl, formSchema }) => {
  const { t } = useTranslation('collectResponses');
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  const schema = useMemo(() => {
    try {
      return formSchema ? deserializeFormSchema(formSchema) : null;
    } catch {
      return null;
    }
  }, [formSchema]);

  const fields = useMemo(
    () => (schema?.pages ?? []).flatMap((page) => page.fields.filter(canPrefillFromLink)) as FillableFormField[],
    [schema]
  );

  // Two fields on one link key would both read the first value: no link until that's fixed
  const collisions = useMemo(
    () => (schema ? [...findPrefillParamCollisions(schema).keys()] : []),
    [schema]
  );

  // Values the respondent's form would drop (too long, not an email, no such option)
  const invalidIds = useMemo(
    () =>
      new Set(
        fields
          .filter((field) => {
            const value = values[field.id]?.trim();
            return !!value && coercePrefillValue(field, [value]) === undefined;
          })
          .map((field) => field.id)
      ),
    [fields, values]
  );

  const search = useMemo(
    () =>
      schema && collisions.length === 0 && invalidIds.size === 0 ? buildPrefillSearch(schema, values) : '',
    [schema, values, collisions, invalidIds]
  );
  const link = search ? `${formUrl}${formUrl.includes('?') ? '&' : '?'}${search}` : '';

  const setValue = (fieldId: string, value: string) =>
    setValues((current) => ({ ...current, [fieldId]: value }));

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toastSuccess(t('link.prefill.copiedToast'));
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Failed to copy prefilled link', error);
      toastError(t('link.copyFailed'), t('link.clipboardUnavailable'));
    }
  };

  const renderInput = (field: FillableFormField) => {
    const id = `prefill-${field.id}`;
    const value = values[field.id] ?? '';
    if (
      field.type === FieldType.SELECT_FIELD ||
      field.type === FieldType.RADIO_FIELD ||
      field.type === FieldType.RATING_FIELD ||
      field.type === FieldType.YES_NO_FIELD
    ) {
      const items = choiceItems(field);
      const selected = items.indexOf(value);
      return (
        <Select
          value={selected >= 0 ? `opt-${selected}` : NO_VALUE}
          onValueChange={(next) => setValue(field.id, next === NO_VALUE ? '' : (items[Number(next.slice(4))] ?? ''))}
        >
          <SelectTrigger id={id} className="h-9" data-testid={`prefill-input-${field.id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_VALUE}>—</SelectItem>
            {items.map((option, index) => (
              <SelectItem key={`${index}-${option}`} value={`opt-${index}`}>
                {choiceLabel(field, option, { yes: t('yesNo.yes'), no: t('yesNo.no') })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    return (
      <Input
        id={id}
        type={inputTypeFor(field.type)}
        className="h-9"
        value={value}
        onChange={(event) => setValue(field.id, event.target.value)}
        placeholder={
          field.type === FieldType.CHECKBOX_FIELD ||
          (field.type === FieldType.IMAGE_CHOICE_FIELD && (field as { multiple?: boolean }).multiple === true)
            ? optionsOf(field).slice(0, 2).join(', ')
            : field.type === FieldType.IMAGE_CHOICE_FIELD
              ? optionsOf(field).slice(0, 1).join('')
              : undefined
        }
        data-testid={`prefill-input-${field.id}`}
      />
    );
  };

  return (
    <div className="rounded-xl border border-[var(--tf-border-medium)]" data-testid="prefill-link-builder">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-primary"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        data-testid="prefill-link-toggle"
      >
        <Link2 className="h-4 w-4 shrink-0" />
        <span className="flex-1">{t('link.prefill.toggle')}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 border-t border-[var(--tf-border-medium)] p-3">
          <p className="text-xs text-muted-foreground">{t('link.prefill.help')}</p>

          {collisions.length > 0 && (
            <div
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
              data-testid="prefill-link-collision"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('link.prefill.collision', { values: { names: collisions.join(', ') } })}</span>
            </div>
          )}

          {fields.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="prefill-link-empty">
              {t('link.prefill.empty')}
            </p>
          ) : (
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {fields.map((field) => {
                const isHidden = field.type === FieldType.HIDDEN_FIELD;
                return (
                  <div key={field.id} className="space-y-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <Label htmlFor={`prefill-${field.id}`} className="min-w-0 truncate text-xs font-medium">
                        {resolveLabelForDisplay(field.label, schema) || field.id}
                      </Label>
                      {isHidden && (
                        <Badge variant="secondary" className="shrink-0 gap-1 text-[10px]">
                          <EyeOff className="h-3 w-3" />
                          {t('link.prefill.hidden')}
                        </Badge>
                      )}
                      <code className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                        {getPrefillParamName(field)}
                      </code>
                    </div>
                    {renderInput(field)}
                    {invalidIds.has(field.id) && (
                      <p className="text-[11px] text-[#ce5d55]" data-testid={`prefill-invalid-${field.id}`}>
                        {t('link.prefill.invalidValue')}
                      </p>
                    )}
                    {(field.type === FieldType.CHECKBOX_FIELD ||
                      (field.type === FieldType.IMAGE_CHOICE_FIELD && (field as { multiple?: boolean }).multiple === true)) && (
                      <p className="text-[11px] text-muted-foreground">{t('link.prefill.multiHelp')}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {fields.length > 0 && (
            <div className="space-y-2">
              <div
                className="rounded-lg bg-muted px-2 py-1.5 font-mono text-xs break-all text-foreground"
                data-testid="prefill-link-output"
              >
                {link || <span className="text-muted-foreground">{t('link.prefill.noValues')}</span>}
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setValues({})} disabled={!link}>
                  {t('link.prefill.clear')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopy}
                  disabled={!link}
                  data-testid="prefill-link-copy"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span className="ml-1.5">{copied ? t('link.prefill.copied') : t('link.prefill.copy')}</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PrefillLinkBuilder;
