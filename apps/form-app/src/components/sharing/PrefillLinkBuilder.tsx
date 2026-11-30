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
  deserializeFormSchema,
  getPrefillParamName,
  isPrefillableField,
  type FillableFormField,
  type FormField,
} from '@dculus/types';
import { Check, ChevronDown, Copy, EyeOff, Link2 } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

interface PrefillLinkBuilderProps {
  /** Public respondent URL the query string is added to. */
  formUrl: string;
  /** The form schema as GraphQL returns it (plain JSON). */
  formSchema: unknown;
}

/** Placeholder hints per field type; the reader in @dculus/types accepts exactly these shapes. */
const inputTypeFor = (type: FieldType): 'text' | 'number' | 'date' | 'email' => {
  switch (type) {
    case FieldType.NUMBER_FIELD:
    case FieldType.RATING_FIELD:
      return 'number';
    case FieldType.DATE_FIELD:
      return 'date';
    case FieldType.EMAIL_FIELD:
      return 'email';
    default:
      return 'text';
  }
};

const optionsOf = (field: FormField): string[] => {
  const options = (field as { options?: unknown }).options;
  return Array.isArray(options) ? options.filter((o): o is string => typeof o === 'string' && o !== '') : [];
};

const NO_VALUE = '__none__';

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
    () => (schema?.pages ?? []).flatMap((page) => page.fields.filter(isPrefillableField)) as FillableFormField[],
    [schema]
  );

  const search = useMemo(() => (schema ? buildPrefillSearch(schema, values) : ''), [schema, values]);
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
    if (field.type === FieldType.SELECT_FIELD || field.type === FieldType.RADIO_FIELD) {
      return (
        <Select value={value || NO_VALUE} onValueChange={(next) => setValue(field.id, next === NO_VALUE ? '' : next)}>
          <SelectTrigger id={id} className="h-9" data-testid={`prefill-input-${field.id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_VALUE}>—</SelectItem>
            {optionsOf(field).map((option) => (
              <SelectItem key={option} value={option}>
                {option}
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
        placeholder={field.type === FieldType.CHECKBOX_FIELD ? optionsOf(field).slice(0, 2).join(', ') : undefined}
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
                        {field.label || field.id}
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
                    {field.type === FieldType.CHECKBOX_FIELD && (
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
