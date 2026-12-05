import React, { useEffect, useRef, useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Check, Globe, Loader2 } from 'lucide-react';
import type { FormDesignTokens, FormFontId } from '@dculus/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  toastError,
} from '@dculus/ui';
import { FONT_CATALOG, cn, trackEvent } from '@dculus/utils';
import { IMPORT_BRAND_FROM_WEBSITE, IMPORT_BRAND_LOGO } from '../../../graphql/brandKit';

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

interface WebsiteImport {
  sourceUrl: string;
  siteName: string | null;
  colors: { hex: string; source: string }[];
  suggestedPrimary: string | null;
  headingFont: string | null;
  bodyFont: string | null;
  logoCandidates: string[];
}

export interface ImportedBrand {
  name: string | null;
  sourceUrl: string;
  /** Style tokens plus `logoKey` when a logo was imported. */
  tokens: Partial<FormDesignTokens>;
}

interface WebsiteImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  /** "create" makes a new kit, "apply" fills the kit being edited. */
  mode: 'create' | 'apply';
  /** Resolve to false when the brand could not be used (the dialog then stays open). */
  onImported: (brand: ImportedBrand) => Promise<boolean | void> | boolean | void;
  t: (key: string, options?: { values?: Record<string, string | number> }) => string;
}

const isFontId = (value: string | null): value is FormFontId => !!value && value in FONT_CATALOG;

/**
 * Reads a website's colours, fonts and logo (on the server, without AI) and
 * lets the owner pick what to keep before anything is saved.
 */
export const WebsiteImportDialog: React.FC<WebsiteImportDialogProps> = ({
  open,
  onOpenChange,
  organizationId,
  mode,
  onImported,
  t,
}) => {
  const [url, setUrl] = useState('');
  const [result, setResult] = useState<WebsiteImport | null>(null);
  const [primary, setPrimary] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [brokenLogos, setBrokenLogos] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);

  const [readWebsite, { loading: reading }] = useMutation<{ importBrandFromWebsite: WebsiteImport }>(
    IMPORT_BRAND_FROM_WEBSITE, { errorPolicy: 'none' }
  );
  const [importLogo] = useMutation<{ importBrandLogo: { key: string; suggestedPrimary: string | null } }>(
    IMPORT_BRAND_LOGO, { errorPolicy: 'none' }
  );

  // Each read and each close gets a new id; a late response for an older one is dropped
  const requestId = useRef(0);
  useEffect(() => {
    if (!open) {
      requestId.current += 1;
      setResult(null);
      setPrimary(null);
      setLogo(null);
      setBrokenLogos(new Set());
    }
  }, [open]);

  const read = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!url.trim()) return;
    const id = ++requestId.current;
    try {
      const { data } = await readWebsite({ variables: { organizationId, url: url.trim() } });
      if (id !== requestId.current) return;
      const found = data?.importBrandFromWebsite ?? null;
      setResult(found);
      setPrimary(found?.suggestedPrimary ?? null);
      setLogo(found?.logoCandidates[0] ?? null);
      setBrokenLogos(new Set());
      trackEvent('brand_kit_website_read', { colors: found?.colors.length ?? 0, logos: found?.logoCandidates.length ?? 0 });
    } catch (error) {
      if (id !== requestId.current) return;
      toastError(t('import.error'), error instanceof Error ? error.message : '');
    }
  };

  const confirm = async () => {
    if (!result) return;
    setApplying(true);
    try {
      const tokens: Partial<FormDesignTokens> = {};
      if (isFontId(result.headingFont)) tokens.headingFont = result.headingFont;
      if (isFontId(result.bodyFont)) tokens.bodyFont = result.bodyFont;
      let chosenPrimary = primary;
      if (logo) {
        try {
          const { data } = await importLogo({ variables: { organizationId, url: logo } });
          if (data?.importBrandLogo?.key) tokens.logoKey = data.importBrandLogo.key;
          // No colour on the site itself: fall back to the logo's
          if (!chosenPrimary) chosenPrimary = data?.importBrandLogo?.suggestedPrimary ?? null;
        } catch (error) {
          toastError(t('import.logoError'), error instanceof Error ? error.message : '');
        }
      }
      if (chosenPrimary) tokens.primaryColor = chosenPrimary;
      // false (or a throw) means the parent could not use it: keep the choices open to retry
      if ((await onImported({ name: result.siteName, sourceUrl: result.sourceUrl, tokens })) === false) return;
      trackEvent('brand_kit_website_imported', { mode, logo: !!tokens.logoKey });
      onOpenChange(false);
    } catch {
      // The parent already showed the error; keep the dialog and its choices
    } finally {
      setApplying(false);
    }
  };

  const logos = result?.logoCandidates.filter((candidate) => !brokenLogos.has(candidate)) ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => !applying && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg" data-testid="brand-import-dialog">
        <DialogHeader>
          <DialogTitle>{t('import.title')}</DialogTitle>
          <DialogDescription>{t('import.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={read} className="space-y-2">
          <Label htmlFor="brand-import-url">{t('import.urlLabel')}</Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="brand-import-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t('import.urlPlaceholder')}
                className="pl-8"
                autoComplete="url"
                inputMode="url"
                data-testid="brand-import-url"
              />
            </div>
            <Button type="submit" variant="outline" disabled={reading || !url.trim()} data-testid="brand-import-read">
              {reading && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {reading ? t('import.fetching') : t('import.fetch')}
            </Button>
          </div>
        </form>

        {result && (
          <div className="max-h-[50vh] space-y-5 overflow-y-auto pr-1" data-testid="brand-import-result">
            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('import.colors')}</h3>
              {result.colors.length ? (
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('import.brandColor')}>
                  {result.colors.map((color) => (
                    <button
                      key={color.hex}
                      type="button"
                      role="radio"
                      aria-checked={primary === color.hex}
                      aria-label={color.hex}
                      onClick={() => setPrimary(color.hex)}
                      className={cn(
                        'flex h-9 w-9 items-center justify-center rounded-full border transition-shadow',
                        primary === color.hex && 'ring-2 ring-foreground ring-offset-2'
                      )}
                      style={{ backgroundColor: color.hex }}
                    >
                      {primary === color.hex && <Check className="h-4 w-4 text-white mix-blend-difference" />}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t('import.noColors')}</p>
              )}
            </section>

            <section className="space-y-1">
              <h3 className="text-sm font-medium">{t('import.fonts')}</h3>
              {isFontId(result.headingFont) || isFontId(result.bodyFont) ? (
                <p className="text-xs text-muted-foreground">
                  {isFontId(result.headingFont) &&
                    t('import.headingFont', { values: { font: FONT_CATALOG[result.headingFont].label } })}
                  {isFontId(result.headingFont) && isFontId(result.bodyFont) && ' · '}
                  {isFontId(result.bodyFont) && t('import.bodyFont', { values: { font: FONT_CATALOG[result.bodyFont].label } })}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">{t('import.noFonts')}</p>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('import.logos')}</h3>
              {logos.length ? (
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('import.logos')}>
                  {logos.map((candidate, index) => (
                    <button
                      key={candidate}
                      type="button"
                      role="radio"
                      aria-checked={logo === candidate}
                      aria-label={t('import.logoOption', { values: { number: index + 1, host: hostOf(candidate) } })}
                      onClick={() => setLogo(candidate)}
                      className={cn(
                        'flex h-20 items-center justify-center rounded-lg border bg-white p-2',
                        logo === candidate ? 'border-foreground ring-2 ring-foreground' : 'border-[var(--tf-border-medium)]'
                      )}
                    >
                      <img
                        src={candidate}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                        onError={() => {
                          setBrokenLogos((prev) => new Set(prev).add(candidate));
                          if (logo === candidate) setLogo(null);
                        }}
                      />
                    </button>
                  ))}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={logo === null}
                    onClick={() => setLogo(null)}
                    className={cn(
                      'flex h-20 items-center justify-center rounded-lg border p-2 text-xs text-muted-foreground',
                      logo === null ? 'border-foreground ring-2 ring-foreground' : 'border-dashed border-[var(--tf-border-medium)]'
                    )}
                  >
                    {t('import.noLogo')}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t('import.noLogos')}</p>
              )}
            </section>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>
            {t('import.cancel')}
          </Button>
          <Button type="button" onClick={confirm} disabled={!result || applying} data-testid="brand-import-confirm">
            {applying && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {applying ? t('import.applying') : mode === 'create' ? t('import.create') : t('import.useForKit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
