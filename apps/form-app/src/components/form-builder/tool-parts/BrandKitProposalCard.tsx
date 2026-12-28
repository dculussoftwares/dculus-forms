// apps/form-app/src/components/form-builder/tool-parts/BrandKitProposalCard.tsx
import React, { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Palette } from 'lucide-react';
import { Button, toastError, toastSuccess } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { proposalsForForm } from '../../../store/proposalsForForm';
import { useTranslation } from '../../../hooks/useTranslation';
import type { RecordProposal } from '../../../store/types/store.types';
import { GET_ORGANIZATION_BRAND_SETTINGS, SET_FORM_BRAND_KIT } from '../../../graphql/brandKit';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';

type BrandKitProposal = Extract<RecordProposal, { kind: 'brandKit' }>;

/**
 * Confirmation card for an AI brand kit proposal. Accept calls setFormBrandKit, the mutation the
 * builder's kit picker (OrgBrandKitCard) uses: the server writes the kit's tokens into the form
 * document and enforces the organisation's brand lock, so the builder updates through collaboration.
 */
const BrandKitProposalCard: React.FC = () => {
  const { t } = useTranslation('aiRecordProposals');
  const store = useFormBuilderStore();
  const { pendingRecordProposals, resolveRecordProposal, formId } = store;
  const [busyId, setBusyId] = useState<string | null>(null);
  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const [setFormKit] = useMutation(SET_FORM_BRAND_KIT, {
    refetchQueries: [GET_ORGANIZATION_BRAND_SETTINGS],
    errorPolicy: 'none',
  });

  const proposals = proposalsForForm(pendingRecordProposals, formId).filter(
    (proposal): proposal is BrandKitProposal => proposal.kind === 'brandKit'
  );
  if (proposals.length === 0) return null;

  const title = (proposal: BrandKitProposal) => {
    if (proposal.kitId === null) return t('brandKit.detachTitle', { values: { name: proposal.previousKitName ?? '' } });
    if (proposal.previousKitName) {
      return t('brandKit.switchTitle', { values: { from: proposal.previousKitName, name: proposal.kitName ?? '' } });
    }
    return t('brandKit.linkTitle', { values: { name: proposal.kitName ?? '' } });
  };

  const handleConfirm = async (proposal: BrandKitProposal) => {
    if (!formId) return;
    setBusyId(proposal.id);
    try {
      await setFormKit({ variables: { formId, kitId: proposal.kitId } });
      resolveRecordProposal(proposal.id);
      trackProposalResolved('brand_kit', 'accepted', 1);
      toastSuccess(
        t('brandKit.appliedTitle'),
        proposal.kitId === null ? t('brandKit.detached') : t('brandKit.linked', { values: { name: proposal.kitName ?? '' } })
      );
    } catch (error) {
      toastError(t('brandKit.failedTitle'), error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = (proposal: BrandKitProposal) => {
    resolveRecordProposal(proposal.id);
    trackProposalResolved('brand_kit', 'dismissed', 1);
  };

  return (
    <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm" data-testid="brand-kit-proposal-card">
      <p className="mb-2 flex items-center gap-1.5 font-medium text-indigo-800">
        <Palette className="h-4 w-4" />
        {t('brandKit.cardTitle')}
      </p>
      <div className="space-y-2">
        {proposals.map((proposal) => (
          <div key={proposal.id} className="rounded border border-indigo-100 bg-white p-2" data-testid={`brand-kit-proposal-${proposal.id}`}>
            <p className="text-xs font-medium text-indigo-950">{title(proposal)}</p>
            <p className="mt-1 text-xs text-indigo-800">
              {proposal.kitId === null ? t('brandKit.detachHint') : t('brandKit.linkHint')}
            </p>
            {proposal.rationale && (
              <p className="mt-1 text-xs text-indigo-700">
                <span className="font-medium">{t('rationaleUnverified')}</span> {proposal.rationale}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-1">
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={busyId === proposal.id}
                onClick={() => handleDismiss(proposal)}
              >
                {t('dismiss')}
              </Button>
              <Button
                size="sm"
                className="h-6 px-2 text-xs"
                disabled={busyId === proposal.id || !formId}
                onClick={() => handleConfirm(proposal)}
                data-testid={`brand-kit-proposal-confirm-${proposal.id}`}
              >
                {t('apply')}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default BrandKitProposalCard;
