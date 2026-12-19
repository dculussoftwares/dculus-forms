import React, { useEffect, useState } from 'react';
import { Globe, Lock, Loader2, Palette, Plus, Star } from 'lucide-react';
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
  Switch,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { cn, trackEvent } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { useOrgBrandKit, type BrandKit } from '../../../hooks/useOrgBrandKit';
import { BrandKitEditor } from './BrandKitEditor';
import { WebsiteImportDialog, type ImportedBrand } from './WebsiteImportDialog';
import { brandImageUrl, isKitNameTaken, uniqueKitName } from './brandKitUtils';

const KitChip: React.FC<{
  kit: BrandKit;
  selected: boolean;
  onSelect: () => void;
  t: (key: string, options?: { values?: Record<string, string | number> }) => string;
}> = ({ kit, selected, onSelect, t }) => {
  const logo = brandImageUrl(kit.tokens?.logoKey);
  const count = kit.linkedFormCount;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      data-testid={`brand-kit-chip-${kit.id}`}
      className={cn(
        'flex min-w-[180px] items-center gap-3 rounded-xl border bg-white p-3 text-left transition-colors',
        selected ? 'border-foreground ring-1 ring-foreground' : 'border-[var(--tf-border-medium)] hover:bg-muted/40'
      )}
    >
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white"
        style={!logo && kit.tokens?.primaryColor ? { backgroundColor: kit.tokens.primaryColor } : undefined}
      >
        {logo ? <img src={logo} alt="" className="max-h-full max-w-full object-contain p-1" /> : null}
        {!logo && !kit.tokens?.primaryColor && <Palette className="h-4 w-4 text-muted-foreground" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{kit.name}</span>
          {kit.isDefault && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
              <Star className="h-2.5 w-2.5" />
              {t('list.default')}
            </span>
          )}
        </span>
        <span className="block text-xs text-muted-foreground">
          {count === 0
            ? t('list.noForms')
            : count === 1
              ? t('list.linkedFormsOne')
              : t('list.linkedForms', { values: { count } })}
        </span>
      </span>
    </button>
  );
};

/** Settings → Brand kit: an organisation's kits, the brand lock and the kit editor. */
export function BrandKitSettings() {
  const { t } = useTranslation('brandKit');
  const {
    organizationId,
    isOwner,
    loading,
    kits,
    locked,
    createKit,
    updateKit,
    deleteKit,
    setDefaultKit,
    setLocked,
  } = useOrgBrandKit();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNameError, setNewNameError] = useState('');

  const selected = kits.find((kit) => kit.id === selectedId) ?? kits.find((kit) => kit.isDefault) ?? kits[0];
  useEffect(() => {
    if (selectedId && !kits.some((kit) => kit.id === selectedId)) setSelectedId(null);
  }, [kits, selectedId]);

  if (!organizationId) return null;
  if (loading && kits.length === 0) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  /** Creates a kit; resolves to false (after showing the error) when it could not be created. */
  const newKit = async (input: Parameters<typeof createKit>[0] = {}): Promise<boolean> => {
    setCreating(true);
    try {
      const id = await createKit({ ...input, name: uniqueKitName(input.name || t('page.title'), kits) });
      if (id) setSelectedId(id);
      trackEvent('brand_kit_created', { source: input.sourceUrl ? 'website' : 'scratch' });
      toastSuccess(t('editor.created'));
      return true;
    } catch (error) {
      toastError(t('editor.error'), error instanceof Error ? error.message : '');
      return false;
    } finally {
      setCreating(false);
    }
  };

  const openNewKit = () => {
    setNewName(uniqueKitName(t('page.title'), kits));
    setNewNameError('');
    setNewOpen(true);
  };

  const submitNewKit = async () => {
    const name = newName.trim();
    if (!name) return setNewNameError(t('editor.nameRequired'));
    if (isKitNameTaken(name, kits)) return setNewNameError(t('editor.nameTaken'));
    // A new kit starts clean: copying the selected kit would bring its logo along
    if (await newKit({ name, tokens: { version: 1 } })) setNewOpen(false);
  };

  const createFromImport = async (brand: ImportedBrand) => {
    const created = await newKit({
      name: brand.name ?? undefined,
      sourceUrl: brand.sourceUrl,
      tokens: { version: 1, ...brand.tokens },
    });
    return created;
  };

  const changeLock = async (next: boolean) => {
    setLockBusy(true);
    try {
      await setLocked(next);
      trackEvent('brand_lock_changed', { locked: next });
      toastSuccess(next ? t('lock.locked') : t('lock.unlocked'));
      setLockConfirmOpen(false);
    } catch (error) {
      toastError(t('editor.error'), error instanceof Error ? error.message : '');
    } finally {
      setLockBusy(false);
    }
  };

  return (
    <div className="space-y-6 py-5" data-testid="brand-kit-settings">
      <div>
        <h2 className="text-lg font-semibold text-[#3c323e]">{t('page.title')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-[#655d67]">{t('page.subtitle')}</p>
        {!isOwner && <p className="mt-2 text-xs text-muted-foreground">{t('page.memberNote')}</p>}
      </div>

      {kits.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-white p-10 text-center" data-testid="brand-kit-empty">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50">
            <Palette className="h-5 w-5 text-blue-600" />
          </div>
          <h3 className="text-base font-semibold">{t('empty.title')}</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t('empty.description')}</p>
          {isOwner && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button type="button" onClick={() => setImportOpen(true)} data-testid="brand-kit-empty-import">
                <Globe className="mr-1.5 h-4 w-4" />
                {t('empty.import')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={creating}
                onClick={openNewKit}
                data-testid="brand-kit-empty-scratch"
              >
                {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {t('empty.scratch')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Lock */}
          <div className="flex items-start gap-4 rounded-xl border bg-white p-4" data-testid="brand-lock">
            <div className="rounded-xl bg-blue-50 p-3">
              <Lock className="h-5 w-5 text-blue-600" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{locked ? t('lock.on') : t('lock.title')}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('lock.description')}</p>
            </div>
            <Switch
              checked={locked}
              disabled={!isOwner || lockBusy}
              aria-label={t('lock.title')}
              data-testid="brand-lock-switch"
              onCheckedChange={(checked: boolean) => (checked ? setLockConfirmOpen(true) : changeLock(false))}
            />
          </div>

          {/* Kits */}
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('list.label')}</p>
            <div className="flex flex-wrap gap-2">
              {kits.map((kit) => (
                <KitChip key={kit.id} kit={kit} selected={kit.id === selected?.id} onSelect={() => setSelectedId(kit.id)} t={t} />
              ))}
              {isOwner && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-[66px] rounded-xl border-dashed"
                  disabled={creating}
                  onClick={openNewKit}
                  data-testid="brand-kit-new"
                >
                  {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                  {t('list.newKit')}
                </Button>
              )}
            </div>
          </div>

          {selected && (
            <BrandKitEditor
              key={selected.id}
              kit={selected}
              kits={kits}
              organizationId={organizationId}
              canEdit={isOwner}
              onSave={(input) => updateKit(selected.id, input)}
              onDelete={() => deleteKit(selected.id)}
              onMakeDefault={() => setDefaultKit(selected.id)}
              t={t}
            />
          )}
        </>
      )}

      <WebsiteImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        organizationId={organizationId}
        mode="create"
        onImported={createFromImport}
        t={t}
      />

      <Dialog open={newOpen} onOpenChange={(open) => !creating && setNewOpen(open)}>
        <DialogContent className="sm:max-w-md" data-testid="brand-kit-new-dialog">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitNewKit();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('new.title')}</DialogTitle>
              <DialogDescription>{t('new.description')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-4">
              <Label htmlFor="brand-kit-new-name">{t('editor.name')}</Label>
              <Input
                id="brand-kit-new-name"
                value={newName}
                maxLength={60}
                autoFocus
                aria-invalid={Boolean(newNameError)}
                data-testid="brand-kit-new-name"
                onChange={(e) => {
                  setNewName(e.target.value);
                  setNewNameError('');
                }}
              />
              {newNameError && (
                <p className="text-xs text-red-600" role="alert" data-testid="brand-kit-new-error">
                  {newNameError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={creating} onClick={() => setNewOpen(false)}>
                {t('lock.cancel')}
              </Button>
              <Button type="submit" disabled={creating} data-testid="brand-kit-new-create">
                {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {t('new.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={lockConfirmOpen} onOpenChange={(open) => !lockBusy && setLockConfirmOpen(open)}>
        <DialogContent className="sm:max-w-md" data-testid="brand-lock-dialog">
          <DialogHeader>
            <DialogTitle>{t('lock.confirmTitle')}</DialogTitle>
            <DialogDescription>{t('lock.confirmDescription')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={lockBusy} onClick={() => setLockConfirmOpen(false)}>
              {t('lock.cancel')}
            </Button>
            <Button type="button" disabled={lockBusy} onClick={() => changeLock(true)} data-testid="brand-lock-confirm">
              {lockBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('lock.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
