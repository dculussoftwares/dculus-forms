import React from 'react';
import { useMutation } from '@apollo/client/react';
import { Palette } from 'lucide-react';
import { Button, toastError } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import type { BrandKitOp, ProposalCardProps } from '../../../lib/aiAgentTypes';
import { GET_ORGANIZATION_BRAND_SETTINGS, SET_FORM_BRAND_KIT } from '../../../graphql/brandKit';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';
import ProposalFrame from './ProposalFrame';

/**
 * Confirmation for an AI brand kit change. It calls setFormBrandKit, the mutation the builder's kit
 * picker uses: the server writes the kit's tokens into the form document and enforces the brand
 * lock, so the builder updates through collaboration.
 */
const BrandKitProposalCard: React.FC<ProposalCardProps<BrandKitOp>> = ({ op, result, onResult, disabled }) => {
  const { t } = useTranslation('aiRecordProposals');
  const formId = useFormBuilderStore((state) => state.formId);
  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const [setFormKit, { loading }] = useMutation(SET_FORM_BRAND_KIT, {
    refetchQueries: [GET_ORGANIZATION_BRAND_SETTINGS],
    errorPolicy: 'none',
  });

  const title =
    op.kitId === null ? t('brandKit.detachTitle', { values: { name: op.previousKitName ?? '' } })
    : op.previousKitName ? t('brandKit.switchTitle', { values: { from: op.previousKitName, name: op.kitName ?? '' } })
    : t('brandKit.linkTitle', { values: { name: op.kitName ?? '' } });

  const confirm = async () => {
    if (!formId) return;
    try {
      await setFormKit({ variables: { formId, kitId: op.kitId } });
      trackProposalResolved('brand_kit', 'accepted', 1);
      onResult('applied');
    } catch (error) {
      toastError(t('brandKit.failedTitle'), error instanceof Error ? error.message : String(error));
    }
  };
  const dismiss = () => {
    trackProposalResolved('brand_kit', 'dismissed', 1);
    onResult('dismissed');
  };

  return (
    <ProposalFrame
      icon={Palette}
      title={title}
      testId="ai-card-brand-kit"
      status={result && { done: result.outcome === 'applied', label: t(result.outcome === 'applied' ? 'applied' : 'dismissed') }}
      actions={!result && (
        <>
          <Button size="sm" variant="outline" disabled={disabled || loading} onClick={dismiss}>{t('dismiss')}</Button>
          <Button size="sm" disabled={disabled || loading || !formId} onClick={confirm} data-testid="ai-card-confirm">{t('apply')}</Button>
        </>
      )}
    >
      <p>{op.kitId === null ? t('brandKit.detachHint') : t('brandKit.linkHint')}</p>
    </ProposalFrame>
  );
};

export default BrandKitProposalCard;
