import React, { useRef, useState } from 'react';
import { ImageIcon, Loader2, Trash2, Upload } from 'lucide-react';
import { Button, Label, toastError } from '@dculus/ui';
import { uploadFileHTTP } from '../../../services/fileUploadService';
import { brandImageUrl } from './brandKitUtils';

interface BrandImageFieldProps {
  label: string;
  hint: string;
  value: string | undefined;
  organizationId: string;
  disabled: boolean;
  /** Square preview (icons) instead of a wide one (logos). */
  square?: boolean;
  darkPreview?: boolean;
  onChange: (key: string | undefined) => void;
  t: (key: string) => string;
  testId: string;
}

/** Upload / replace / remove one brand image (stored in the public org-logo folder). */
export const BrandImageField: React.FC<BrandImageFieldProps> = ({
  label,
  hint,
  value,
  organizationId,
  disabled,
  square,
  darkPreview,
  onChange,
  t,
  testId,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const url = brandImageUrl(value);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const result = await uploadFileHTTP(file, 'OrganizationLogo', undefined, organizationId);
      onChange(result.key);
    } catch (error) {
      toastError(t('editor.uploadError'), error instanceof Error ? error.message : '');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <Label className="block text-sm font-medium">{label}</Label>
      <div className="flex items-center gap-3">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border ${
            square ? 'h-14 w-14' : 'h-14 w-36'
          } ${darkPreview ? 'bg-gray-800 border-gray-700' : 'bg-white border-[var(--tf-border-medium)]'}`}
        >
          {url ? (
            <img src={url} alt="" className="max-h-full max-w-full object-contain p-1.5" />
          ) : (
            <ImageIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => pick(e.target.files?.[0])}
            data-testid={`${testId}-input`}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            // Three of these fields share the action names: say which image each acts on
            aria-label={`${uploading ? t('editor.uploading') : value ? t('editor.replace') : t('editor.upload')}: ${label}`}
          >
            {uploading ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="mr-1.5 h-3.5 w-3.5" />
            )}
            {uploading ? t('editor.uploading') : value ? t('editor.replace') : t('editor.upload')}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || uploading}
              onClick={() => onChange(undefined)}
              aria-label={`${t('editor.remove')}: ${label}`}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              {t('editor.remove')}
            </Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
};
