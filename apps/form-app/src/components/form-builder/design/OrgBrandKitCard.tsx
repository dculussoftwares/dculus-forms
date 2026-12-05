import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Building2, Link2Off, Lock, Settings2 } from 'lucide-react';
import { unlinkTokens } from '@dculus/types/brandKit.js';
import type { FormDesignTokens } from '@dculus/types';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { trackEvent } from '@dculus/utils';
import { useOrgBrandKit } from '../../../hooks/useOrgBrandKit';

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

interface OrgBrandKitCardProps {
  formId: string;
  formTitle?: string;
  tokens: FormDesignTokens | undefined;
  canEditLayout: boolean;
  t: Translate;
}

/**
 * Brand kit link for one form. A form either follows a kit (the server keeps
 * its tokens in step with the kit) or has its own look. Linking and unlinking
 * go through the server, which also enforces the organisation's brand lock.
 */
export const OrgBrandKitCard: React.FC<OrgBrandKitCardProps> = ({ formId, formTitle, tokens, canEditLayout, t }) => {
  const navigate = useNavigate();
  const { kits, defaultKit, loading, busy, isOwner, locked, setFormKit, createKit } = useOrgBrandKit();
  const followedKit = tokens?.kitId ? kits.find((kit) => kit.id === tokens.kitId) : undefined;
  const [choice, setChoice] = useState<string | undefined>(followedKit?.id ?? defaultKit?.id);
  useEffect(() => setChoice(followedKit?.id ?? defaultKit?.id), [followedKit?.id, defaultKit?.id]);
  // Under a brand lock non-owners may only bring the form back to the default kit
  useEffect(() => {
    if (locked && !isOwner && !followedKit && defaultKit) setChoice(defaultKit.id);
  }, [locked, isOwner, followedKit, defaultKit]);

  if (loading) return null;

  const run = async (action: () => Promise<unknown>, success: string, event: string): Promise<boolean> => {
    try {
      await action();
      trackEvent(event, {});
      toastSuccess(success);
      return true;
    } catch (error) {
      toastError(t('orgBrand.error'), error instanceof Error ? error.message : '');
      return false;
    }
  };

  const lockedForMe = locked && !isOwner;
  const kitName = (id: string | undefined) => kits.find((kit) => kit.id === id)?.name ?? '';

  return (
    <div className="mt-5 space-y-3 rounded-lg border p-3" data-testid="org-brand-kit-card">
      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="flex-1">{t('orgBrand.title')}</span>
        {locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label={t('orgBrand.lockedHint')} />}
      </div>

      {kits.length === 0 ? (
        <>
          <p className="text-xs text-muted-foreground">{t('orgBrand.noKit')}</p>
          {isOwner && (
            <div className="flex flex-wrap gap-2">
              {tokens && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  disabled={busy || !canEditLayout}
                  data-testid="org-brand-save"
                  onClick={() =>
                    run(
                      async () => {
                        const id = await createKit(
                          {
                            name: formTitle ? t('orgBrand.newKitName', { values: { title: formTitle } }).slice(0, 60) : undefined,
                            tokens: unlinkTokens(tokens),
                          },
                          true
                        );
                        if (id) await setFormKit(formId, id);
                      },
                      t('orgBrand.saved'),
                      'org_brand_saved'
                    )
                  }
                >
                  {t('orgBrand.saveAsKit')}
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => navigate('/settings/brand')}>
                <Settings2 className="mr-1 h-3.5 w-3.5" />
                {t('orgBrand.manage')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground" data-testid="org-brand-status">
            {followedKit
              ? t('orgBrand.following', { values: { name: followedKit.name } })
              : t('orgBrand.notFollowing')}
          </p>
          <div className="flex items-center gap-2">
            <Select
              value={choice}
              onValueChange={(id) => {
                setChoice(id);
                // Switching between kits takes effect right away for a form that already follows one
                if (followedKit && id !== followedKit.id) {
                  const previous = followedKit.id;
                  void run(
                    () => setFormKit(formId, id),
                    t('orgBrand.linked', { values: { name: kitName(id) } }),
                    'org_brand_switched'
                  ).then((ok) => {
                    if (!ok) setChoice(previous);
                  });
                }
              }}
              // Locked brand: only owners choose kits (others can only follow the default)
              disabled={!canEditLayout || busy || lockedForMe}
            >
              <SelectTrigger className="h-8 flex-1 text-xs" aria-label={t('orgBrand.switchLabel')} data-testid="org-brand-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kits.map((kit) => (
                  <SelectItem key={kit.id} value={kit.id} className="text-xs">
                    {kit.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!followedKit && (
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                disabled={!canEditLayout || busy || !choice}
                data-testid="org-brand-apply"
                onClick={() =>
                  choice &&
                  run(() => setFormKit(formId, choice), t('orgBrand.linked', { values: { name: kitName(choice) } }), 'org_brand_applied')
                }
              >
                {t('orgBrand.useKit')}
              </Button>
            )}
          </div>
          {followedKit && (
            <div className="space-y-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 w-full text-xs"
                disabled={!canEditLayout || busy || lockedForMe}
                data-testid="org-brand-customise"
                onClick={() => run(() => setFormKit(formId, null), t('orgBrand.unlinked'), 'org_brand_detached')}
              >
                <Link2Off className="mr-1 h-3.5 w-3.5" />
                {t('orgBrand.customise')}
              </Button>
              <p className="text-[11px] text-muted-foreground">
                {lockedForMe ? t('orgBrand.lockedHint') : t('orgBrand.customiseHint')}
              </p>
            </div>
          )}
          {isOwner && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-1 text-xs" onClick={() => navigate('/settings/brand')}>
              <Settings2 className="mr-1 h-3.5 w-3.5" />
              {t('orgBrand.manage')}
            </Button>
          )}
        </>
      )}
    </div>
  );
};
