import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useLazyQuery } from '@apollo/client/react';
import { Globe, Loader2, Star, Trash2, Users } from 'lucide-react';
import type { FormDesignTokens, FormLayout } from '@dculus/types';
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
  Textarea,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { cn, trackEvent } from '@dculus/utils';
import { BrandStyleControls, type BrandSection } from '../../form-builder/design/BrandStyleControls';
import { BrandPreviewCard } from '../../form-builder/design/BrandPreviewCard';
import { useEffectiveTokens } from '../../../store/useBrandPreviewStore';
import { useTranslation } from '../../../hooks/useTranslation';
import { GET_BRAND_LOGO_PALETTE } from '../../../graphql/brandKit';
import type { BrandKit, BrandKitInput } from '../../../hooks/useOrgBrandKit';
import { BrandImageField } from './BrandImageField';
import { WebsiteImportDialog, type ImportedBrand } from './WebsiteImportDialog';
import { ApplyKitToFormsDialog } from './ApplyKitToFormsDialog';
import {
  brandImageUrl,
  thankYouHtmlToText,
  thankYouTextToHtml,
  isKitNameTaken,
  withBrandImages,
  type BrandImageKey,
} from './brandKitUtils';

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

interface Draft {
  name: string;
  tokens: FormDesignTokens;
  emailSenderName: string;
  thankYouText: string;
  sourceUrl: string | null;
}

const draftOf = (kit: BrandKit): Draft => ({
  name: kit.name,
  tokens: kit.tokens ?? { version: 1 },
  emailSenderName: kit.emailSenderName ?? '',
  thankYouText: thankYouHtmlToText(kit.thankYouContent),
  sourceUrl: kit.sourceUrl,
});

const STYLE_SECTIONS: BrandSection[] = [
  'presets',
  'brandColor',
  'surfaceColor',
  'headingFont',
  'bodyFont',
  'corners',
  'inputStyle',
  'buttonStyle',
  'contrast',
];

/** Stand-in layout so the builder's style controls can edit kit tokens. */
const previewLayout = (tokens: FormDesignTokens): FormLayout =>
  ({ textColor: '#111827', tokens } as unknown as FormLayout);

interface BrandKitEditorProps {
  kit: BrandKit;
  kits: BrandKit[];
  organizationId: string;
  canEdit: boolean;
  onSave: (input: BrandKitInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onMakeDefault: () => Promise<void>;
  t: Translate;
}

export const BrandKitEditor: React.FC<BrandKitEditorProps> = ({
  kit,
  kits,
  organizationId,
  canEdit,
  onSave,
  onDelete,
  onMakeDefault,
  t,
}) => {
  const { t: tDesign } = useTranslation('designDrawer');
  const [draft, setDraft] = useState<Draft>(() => draftOf(kit));
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [nameError, setNameError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [logoColors, setLogoColors] = useState<string[]>([]);
  const currentLogo = useRef<string | undefined>(kit.tokens?.logoKey);

  // Reset when another kit is selected or its saved content changes. Keyed on the
  // content, not the object: a refetch that only changes the linked-form count
  // must not wipe unsaved edits.
  const savedKey = JSON.stringify([kit.id, kit.name, kit.tokens, kit.thankYouContent, kit.emailSenderName, kit.sourceUrl]);
  const savedDraft = useMemo(() => draftOf(kit), [savedKey]);
  useEffect(() => setDraft(savedDraft), [savedDraft]);
  useEffect(() => setLogoColors([]), [kit.id]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(savedDraft);
  const previewTokens = useEffectiveTokens(draft.tokens);

  const [loadPalette] = useLazyQuery<{ brandLogoPalette: { colors: string[] } }>(GET_BRAND_LOGO_PALETTE, {
    fetchPolicy: 'network-only',
  });

  const setImage = async (key: BrandImageKey, value: string | undefined) => {
    setDraft((prev) => {
      const next: Record<string, unknown> = { ...prev.tokens };
      if (value) next[key] = value;
      else delete next[key];
      return { ...prev, tokens: next as unknown as FormDesignTokens };
    });
    if (key === 'logoKey') {
      currentLogo.current = value;
      setLogoColors([]);
      if (value) {
        try {
          const { data } = await loadPalette({ variables: { organizationId, key: value } });
          // Ignore colours of a logo that was removed or replaced meanwhile
          if (currentLogo.current === value) setLogoColors(data?.brandLogoPalette?.colors ?? []);
        } catch {
          // Colours are a convenience; the upload itself succeeded
        }
      }
    }
  };

  const images = {
    logoKey: draft.tokens.logoKey,
    logoDarkKey: draft.tokens.logoDarkKey,
    markKey: draft.tokens.markKey,
  };

  const setStyle = (style: FormDesignTokens | undefined) =>
    setDraft((prev) => ({ ...prev, tokens: withBrandImages(style, images) }));

  const setPrimary = (hex: string) =>
    setDraft((prev) => ({ ...prev, tokens: { ...prev.tokens, primaryColor: hex } }));

  const applyImport = (brand: ImportedBrand) => {
    setDraft((prev) => ({
      ...prev,
      name: prev.name || brand.name || prev.name,
      sourceUrl: brand.sourceUrl,
      tokens: { ...prev.tokens, ...brand.tokens, version: 1 },
    }));
  };

  const save = async () => {
    const name = draft.name.trim();
    if (!name) {
      setNameError(t('editor.nameRequired'));
      return;
    }
    if (isKitNameTaken(name, kits, kit.id)) {
      setNameError(t('editor.nameTaken'));
      return;
    }
    setNameError('');
    setSaving(true);
    try {
      await onSave({
        name,
        tokens: draft.tokens,
        emailSenderName: draft.emailSenderName.trim() || null,
        // Only when edited: the stored HTML can hold headings or links this plain-text field cannot show
        ...(draft.thankYouText !== savedDraft.thankYouText
          ? { thankYouContent: thankYouTextToHtml(draft.thankYouText) }
          : {}),
        sourceUrl: draft.sourceUrl,
      });
      toastSuccess(kit.linkedFormCount > 0 ? t('editor.savedWithForms') : t('editor.saved'));
      trackEvent('brand_kit_saved', { linked_forms: kit.linkedFormCount });
    } catch (error) {
      toastError(t('editor.error'), error instanceof Error ? error.message : '');
    } finally {
      setSaving(false);
    }
  };

  const run = async (action: () => Promise<void>, success: string) => {
    try {
      await action();
      toastSuccess(success);
    } catch (error) {
      toastError(t('editor.error'), error instanceof Error ? error.message : '');
    }
  };

  const disabled = !canEdit || saving;
  const logoUrl = brandImageUrl(draft.tokens.logoKey);
  const logoDarkUrl = brandImageUrl(draft.tokens.logoDarkKey ?? draft.tokens.logoKey);
  const previewProps = {
    tokens: previewTokens,
    title: tDesign('brandStyle.preview.title'),
    nameLabel: tDesign('brandStyle.preview.nameLabel'),
    namePlaceholder: tDesign('brandStyle.preview.namePlaceholder'),
    optionLabel: tDesign('brandStyle.preview.option'),
    primaryLabel: tDesign('brandStyle.preview.primary'),
    secondaryLabel: tDesign('brandStyle.preview.secondary'),
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="brand-kit-editor">
      <div className="space-y-6">
        {/* Name + actions */}
        <section className="space-y-3 rounded-xl border bg-white p-5">
          <div className="space-y-2">
            <Label htmlFor="brand-kit-name">{t('editor.name')}</Label>
            <Input
              id="brand-kit-name"
              value={draft.name}
              maxLength={60}
              disabled={disabled}
              placeholder={t('editor.namePlaceholder')}
              onChange={(e) => {
                setNameError('');
                setDraft((prev) => ({ ...prev, name: e.target.value }));
              }}
              aria-invalid={Boolean(nameError)}
              data-testid="brand-kit-name"
            />
            {nameError && (
              <p className="text-xs text-red-600" role="alert" data-testid="brand-kit-name-error">
                {nameError}
              </p>
            )}
          </div>
          {draft.sourceUrl && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Globe className="h-3.5 w-3.5" />
              {t('editor.source', { values: { url: draft.sourceUrl } })}
            </p>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)} data-testid="brand-kit-import">
                <Globe className="mr-1.5 h-3.5 w-3.5" />
                {t('empty.import')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setApplyOpen(true)} data-testid="brand-kit-apply">
                <Users className="mr-1.5 h-3.5 w-3.5" />
                {t('editor.applyToForms')}
              </Button>
              {!kit.isDefault && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => run(onMakeDefault, t('editor.defaultSet'))}
                  data-testid="brand-kit-make-default"
                >
                  <Star className="mr-1.5 h-3.5 w-3.5" />
                  {t('editor.makeDefault')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-red-600 hover:text-red-700"
                onClick={() => setDeleteOpen(true)}
                data-testid="brand-kit-delete"
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                {t('editor.delete')}
              </Button>
            </div>
          )}
        </section>

        {/* Logos */}
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <h3 className="text-sm font-semibold">{t('editor.identity')}</h3>
          <BrandImageField
            label={t('editor.logo')}
            hint={t('editor.logoHint')}
            value={draft.tokens.logoKey}
            organizationId={organizationId}
            disabled={disabled}
            onChange={(key) => setImage('logoKey', key)}
            t={t}
            testId="brand-kit-logo"
          />
          {logoColors.length > 0 && (
            <div className="space-y-2" data-testid="brand-kit-logo-colors">
              <p className="text-xs font-medium">{t('editor.logoColors')}</p>
              <div className="flex flex-wrap gap-2">
                {logoColors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    title={hex}
                    disabled={disabled}
                    onClick={() => setPrimary(hex)}
                    className={cn(
                      'h-8 w-8 rounded-full border',
                      draft.tokens.primaryColor === hex && 'ring-2 ring-foreground ring-offset-2'
                    )}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t('editor.logoColorsHint')}</p>
            </div>
          )}
          <BrandImageField
            label={t('editor.logoDark')}
            hint={t('editor.logoDarkHint')}
            value={draft.tokens.logoDarkKey}
            organizationId={organizationId}
            disabled={disabled}
            darkPreview
            onChange={(key) => setImage('logoDarkKey', key)}
            t={t}
            testId="brand-kit-logo-dark"
          />
          <BrandImageField
            label={t('editor.mark')}
            hint={t('editor.markHint')}
            value={draft.tokens.markKey}
            organizationId={organizationId}
            disabled={disabled}
            square
            onChange={(key) => setImage('markKey', key)}
            t={t}
            testId="brand-kit-mark"
          />
        </section>

        {/* Style */}
        <section className="space-y-3 rounded-xl border bg-white p-5">
          <h3 className="text-sm font-semibold">{t('editor.style')}</h3>
          <BrandStyleControls
            layout={previewLayout(draft.tokens)}
            canEditLayout={!disabled}
            onLayoutUpdate={(updates) => setStyle(updates.tokens)}
            onReset={() => setStyle(undefined)}
            sections={STYLE_SECTIONS}
            t={tDesign}
          />
        </section>

        {/* Defaults */}
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <h3 className="text-sm font-semibold">{t('editor.defaults')}</h3>
          <div className="space-y-2">
            <Label htmlFor="brand-kit-sender">{t('editor.senderName')}</Label>
            <Input
              id="brand-kit-sender"
              value={draft.emailSenderName}
              maxLength={60}
              disabled={disabled}
              placeholder={t('editor.senderNamePlaceholder')}
              onChange={(e) => setDraft((prev) => ({ ...prev, emailSenderName: e.target.value }))}
              data-testid="brand-kit-sender"
            />
            <p className="text-xs text-muted-foreground">
              {draft.emailSenderName.trim()
                ? t('editor.senderNameHint', { values: { name: draft.emailSenderName.trim() } })
                : t('editor.senderNameEmptyHint')}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="brand-kit-thank-you">{t('editor.thankYou')}</Label>
            <Textarea
              id="brand-kit-thank-you"
              rows={3}
              value={draft.thankYouText}
              disabled={disabled}
              placeholder={t('editor.thankYouPlaceholder')}
              onChange={(e) => setDraft((prev) => ({ ...prev, thankYouText: e.target.value }))}
              data-testid="brand-kit-thank-you"
            />
            <p className="text-xs text-muted-foreground">{t('editor.thankYouHint')}</p>
          </div>
        </section>
      </div>

      {/* Live preview + save bar */}
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="space-y-3 rounded-xl border bg-white p-4" data-testid="brand-kit-preview">
          <h3 className="text-sm font-semibold">{t('preview.title')}</h3>
          <p className="text-xs text-muted-foreground">{t('preview.light')}</p>
          <BrandPreviewCard {...previewProps} logoUrl={logoUrl} />
          <p className="text-xs text-muted-foreground">{t('preview.dark')}</p>
          <BrandPreviewCard {...previewProps} logoUrl={logoDarkUrl} scheme="dark" />
        </div>
        {canEdit && (
          <div className="flex items-center gap-2 rounded-xl border bg-white p-3">
            <span className={cn('flex-1 text-xs', dirty ? 'text-amber-700' : 'text-muted-foreground')}>
              {dirty ? t('editor.unsaved') : null}
            </span>
            {dirty && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(savedDraft)} disabled={saving}>
                {t('editor.discard')}
              </Button>
            )}
            <Button type="button" size="sm" onClick={save} disabled={!dirty || saving} data-testid="brand-kit-save">
              {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {saving ? t('editor.saving') : t('editor.save')}
            </Button>
          </div>
        )}
      </aside>

      <WebsiteImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        organizationId={organizationId}
        mode="apply"
        onImported={applyImport}
        t={t}
      />
      <ApplyKitToFormsDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        organizationId={organizationId}
        kit={kit}
        kits={kits}
        t={t}
      />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('editor.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {kit.linkedFormCount === 0
                ? t('editor.deleteDescriptionNone')
                : t('editor.deleteDescription', { values: { count: kit.linkedFormCount } })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={deleting} onClick={() => setDeleteOpen(false)}>
              {t('lock.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await onDelete();
                  trackEvent('brand_kit_deleted', { linked_forms: kit.linkedFormCount });
                  toastSuccess(t('editor.deleted', { values: { name: kit.name } }));
                } catch (error) {
                  toastError(t('editor.error'), error instanceof Error ? error.message : '');
                } finally {
                  setDeleting(false);
                  setDeleteOpen(false);
                }
              }}
              data-testid="brand-kit-delete-confirm"
            >
              {deleting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t('editor.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
