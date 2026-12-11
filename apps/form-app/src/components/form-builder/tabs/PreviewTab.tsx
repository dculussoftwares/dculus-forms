import React, { useCallback, useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Monitor, Smartphone } from 'lucide-react';
import { useFormBuilderStore } from '@/store/useFormBuilderStore.ts';
import { FormRenderer, toastSuccess, toastError } from '@dculus/ui';
import {
  DEFAULT_THANK_YOU_CONTENT,
  PageModeType,
  buildFlowSteps,
  resolvePageMode,
  type FormSchema,
} from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { getCdnEndpoint } from '../../../lib/config';
import { SUBMIT_RESPONSE } from '../../../graphql/mutations';
import { useTranslation } from '../../../hooks/useTranslation';
import { MOBILE_CANVAS_CSS } from '../shared/mobileCanvasStyles';

type PreviewMode = 'desktop' | 'mobile';
type PreviewStep = 'form' | 'finish';

interface PreviewTabProps {
  formId?: string;
}

export const PreviewTab: React.FC<PreviewTabProps> = ({ formId }) => {
  const { t } = useTranslation('previewTab');
  const { pages, layout, conditions, selectedPageId, selectedFieldId } = useFormBuilderStore();
  const cdnEndpoint = getCdnEndpoint();
  const [submitCount, setSubmitCount] = useState(0);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('desktop');
  const [previewStep, setPreviewStep] = useState<PreviewStep>('form');
  // Server-resolved (mention-substituted) message from the last preview submit.
  const [submittedThankYouMessage, setSubmittedThankYouMessage] = useState<string | undefined>();

  const changePreviewStep = useCallback((step: PreviewStep) => {
    setSubmittedThankYouMessage(undefined);
    setPreviewStep(step);
  }, []);

  const [submitResponse] = useMutation(SUBMIT_RESPONSE);

  const formSchema: FormSchema = React.useMemo(
    () => ({
      pages: pages || [],
      layout: layout || {
        code: 'L1',
        theme: 'light' as const,
        textColor: '#1f2937',
        spacing: 'normal' as const,
        content: '<h1>Form Preview</h1>',
        thankYouContent: DEFAULT_THANK_YOU_CONTENT,
        customBackGroundColor: '',
        backgroundImageKey: '',
        pageMode: PageModeType.MULTIPAGE,
      },
      isShuffleEnabled: false,
      ...(conditions.length > 0 ? { conditions } : {}),
    }),
    [pages, layout, conditions]
  );

  // Card mode: land on the card holding the field selected in the builder; otherwise the page.
  const initialPageId = React.useMemo(() => {
    if (resolvePageMode(layout) === PageModeType.CARDS && selectedFieldId) {
      const step = buildFlowSteps(pages || [], 'cards').find((s) => s.fieldIds.includes(selectedFieldId));
      if (step) return step.key;
    }
    return selectedPageId ?? undefined;
  }, [pages, layout, selectedFieldId, selectedPageId]);

  const handlePreviewSubmit = useCallback(
    async (_formId: string, data: Record<string, any>) => {
      if (!formId) {
        changePreviewStep('finish');
        return;
      }
      try {
        const result = await submitResponse({
          variables: { input: { formId, data, isPreview: true } },
        });
        if (result.error) {
          toastError(t('toasts.submissionFailed'), result.error.message);
          return;
        }
        toastSuccess(t('toasts.previewSubmitted.title'), t('toasts.previewSubmitted.description'));
        // Remount (clears answers) and land on the thank-you screen, like the live viewer.
        setSubmitCount((c) => c + 1);
        setPreviewStep('finish');
        setSubmittedThankYouMessage(result.data?.submitResponse?.thankYouMessage ?? undefined);
      } catch (err: unknown) {
        toastError(
          t('toasts.submissionFailed'),
          err instanceof Error ? err.message : t('toasts.genericError')
        );
      }
    },
    [formId, submitResponse, t, changePreviewStep]
  );

  const content = (
    <FormRenderer
      key={`${previewMode}-${submitCount}`}
      formSchema={formSchema}
      cdnEndpoint={cdnEndpoint}
      className="preview-mode"
      mode={RendererMode.PREVIEW}
      formId={formId}
      onFormSubmit={handlePreviewSubmit}
      initialPageId={initialPageId}
      screenOverride={previewStep === 'finish' ? 'thankYou' : undefined}
      thankYouMessage={submittedThankYouMessage}
    />
  );

  return (
    <div className="flex flex-col h-full">
      {/* ── Step + viewport toggle bar ── */}
      <div
        className="flex justify-center items-center gap-4 py-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--tf-border-medium)' }}
      >
        <div
          className="flex items-center rounded-lg overflow-hidden"
          style={{ border: '1px solid var(--tf-border-strong)' }}
        >
          <button
            onClick={() => changePreviewStep('form')}
            title={t('stepToggle.formTooltip')}
            data-testid="preview-step-form"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: previewStep === 'form' ? 'var(--tf-faint)' : 'transparent',
              color: previewStep === 'form' ? 'var(--tf-dark)' : 'var(--tf-muted)',
              borderRight: '1px solid var(--tf-border-strong)',
            }}
          >
            {t('stepToggle.form')}
          </button>
          <button
            onClick={() => changePreviewStep('finish')}
            title={t('stepToggle.finishTooltip')}
            data-testid="preview-step-finish"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: previewStep === 'finish' ? 'var(--tf-faint)' : 'transparent',
              color: previewStep === 'finish' ? 'var(--tf-dark)' : 'var(--tf-muted)',
            }}
          >
            {t('stepToggle.finish')}
          </button>
        </div>

        <div
          className="flex items-center rounded-lg overflow-hidden"
          style={{ border: '1px solid var(--tf-border-strong)' }}
        >
          <button
            onClick={() => setPreviewMode('desktop')}
            title={t('viewportToggle.desktopTooltip')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: previewMode === 'desktop' ? 'var(--tf-faint)' : 'transparent',
              color: previewMode === 'desktop' ? 'var(--tf-dark)' : 'var(--tf-muted)',
              borderRight: '1px solid var(--tf-border-strong)',
            }}
          >
            <Monitor className="h-3.5 w-3.5" />
            {t('viewportToggle.desktop')}
          </button>
          <button
            onClick={() => setPreviewMode('mobile')}
            title={t('viewportToggle.mobileTooltip')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              background: previewMode === 'mobile' ? 'var(--tf-faint)' : 'transparent',
              color: previewMode === 'mobile' ? 'var(--tf-dark)' : 'var(--tf-muted)',
            }}
          >
            <Smartphone className="h-3.5 w-3.5" />
            {t('viewportToggle.mobile')}
          </button>
        </div>
      </div>

      {/* ── Preview area ── */}
      {previewMode === 'desktop' ? (
        <div className={`flex-1 ${previewStep === 'finish' ? 'overflow-y-auto' : 'overflow-hidden'}`}>
          {content}
        </div>
      ) : (
        /* Mobile: scrollable panel with centered phone frame */
        <div
          className="flex-1 overflow-y-auto flex flex-col items-center py-8 px-4"
          style={{ background: 'var(--tf-faint)' }}
        >
          {/* Scoped CSS overrides — simulate narrow viewport inside the phone */}
          <style dangerouslySetInnerHTML={{ __html: MOBILE_CANVAS_CSS }} />

          {/* Phone outer shell */}
          <div
            className="relative shrink-0 rounded-[44px] shadow-2xl overflow-hidden"
            style={{
              width: 390,
              height: 780,
              border: '10px solid #1c1c1e',
              background: '#1c1c1e',
            }}
          >
            {/* Notch */}
            <div
              className="absolute top-0 left-1/2 -translate-x-1/2 z-10 rounded-b-2xl"
              style={{ width: 90, height: 22, background: '#1c1c1e' }}
            />
            {/* Screen — scoped overrides applied via .mobile-preview wrapper */}
            <div className="mobile-preview w-full h-full overflow-y-auto bg-white">
              {content}
            </div>
          </div>

          <p className="mt-4 text-xs text-muted-foreground">{t('viewportToggle.mobileFrameCaption')}</p>
        </div>
      )}
    </div>
  );
};
