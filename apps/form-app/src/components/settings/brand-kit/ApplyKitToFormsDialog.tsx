import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Loader2 } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { trackEvent } from '@dculus/utils';
import {
  APPLY_BRAND_KIT_TO_FORMS,
  GET_BRAND_KIT_FORMS,
  GET_ORGANIZATION_BRAND_SETTINGS,
} from '../../../graphql/brandKit';
import type { BrandKit } from '../../../hooks/useOrgBrandKit';

interface BrandKitForm {
  id: string;
  title: string;
  brandKitId: string | null;
  isPublished: boolean;
  updatedAt: string;
}

interface ApplyKitToFormsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  kit: BrandKit;
  kits: BrandKit[];
  t: (key: string, options?: { values?: Record<string, string | number> }) => string;
}

/** Pick forms of the organisation to follow a kit (bulk link). */
export const ApplyKitToFormsDialog: React.FC<ApplyKitToFormsDialogProps> = ({
  open,
  onOpenChange,
  organizationId,
  kit,
  kits,
  t,
}) => {
  const { data, loading } = useQuery<{ brandKitForms: BrandKitForm[] }>(GET_BRAND_KIT_FORMS, {
    variables: { organizationId },
    skip: !open,
    fetchPolicy: 'network-only',
  });
  const [applyMutation, { loading: applying }] = useMutation<{ applyBrandKitToForms: number }>(
    APPLY_BRAND_KIT_TO_FORMS,
    { refetchQueries: [GET_ORGANIZATION_BRAND_SETTINGS, GET_BRAND_KIT_FORMS], errorPolicy: 'none' }
  );
  const forms = useMemo(() => data?.brandKitForms ?? [], [data]);
  const kitNames = useMemo(() => new Map(kits.map((k) => [k.id, k.name])), [kits]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Preselect every form that doesn't follow this kit yet
  useEffect(() => {
    if (open) setSelected(new Set(forms.filter((f) => f.brandKitId !== kit.id).map((f) => f.id)));
  }, [open, forms, kit.id]);

  const candidates = forms.filter((f) => f.brandKitId !== kit.id);
  const allSelected = candidates.length > 0 && candidates.every((f) => selected.has(f.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const apply = async () => {
    try {
      const { data: result } = await applyMutation({ variables: { id: kit.id, formIds: [...selected] } });
      const count = result?.applyBrandKitToForms ?? 0;
      trackEvent('brand_kit_applied_to_forms', { count });
      toastSuccess(t('applyForms.applied', { values: { count } }));
      onOpenChange(false);
    } catch (error) {
      toastError(t('editor.error'), error instanceof Error ? error.message : '');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !applying && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg" data-testid="brand-apply-dialog">
        <DialogHeader>
          <DialogTitle>{t('applyForms.title', { values: { name: kit.name } })}</DialogTitle>
          <DialogDescription>{t('applyForms.description')}</DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : forms.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('applyForms.empty')}</p>
        ) : (
          <div className="space-y-2">
            <label className="flex items-center gap-2 border-b pb-2 text-sm font-medium">
              <Checkbox
                checked={allSelected}
                disabled={candidates.length === 0}
                onCheckedChange={(checked) =>
                  setSelected(checked ? new Set(candidates.map((f) => f.id)) : new Set())
                }
              />
              {t('applyForms.selectAll')}
            </label>
            <ul className="max-h-[45vh] space-y-1 overflow-y-auto pr-1">
              {forms.map((form) => {
                const following = form.brandKitId === kit.id;
                const otherKit = form.brandKitId ? kitNames.get(form.brandKitId) : undefined;
                return (
                  <li key={form.id}>
                    <label
                      className="flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/60"
                      data-testid={`brand-apply-form-${form.id}`}
                    >
                      <Checkbox
                        checked={following || selected.has(form.id)}
                        disabled={following}
                        onCheckedChange={() => toggle(form.id)}
                      />
                      <span className="min-w-0 flex-1 truncate">{form.title}</span>
                      {form.isPublished && (
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          {t('applyForms.published')}
                        </Badge>
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {following
                          ? t('applyForms.following')
                          : otherKit
                            ? t('applyForms.otherKit', { values: { name: otherKit } })
                            : t('applyForms.ownLook')}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>
            {t('applyForms.cancel')}
          </Button>
          <Button
            type="button"
            onClick={apply}
            disabled={applying || selected.size === 0}
            data-testid="brand-apply-confirm"
          >
            {applying && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {t('applyForms.apply', { values: { count: selected.size } })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
