import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import {
  Button,
  Input,
  LoadingSpinner,
  Switch,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { Check, Copy, Monitor, Smartphone } from 'lucide-react';
import type { EmbedType } from '@dculus/types/embed.js';
import {
  BUTTON_EFFECTS,
  canFrameEmbed,
  isFramedEmbedType,
} from '@dculus/types/embed.js';
import { ButtonEffectPicker } from '../components/sharing/ButtonEffects';
import { GET_FORM_BY_ID } from '../graphql/queries';
import { useTranslation } from '../hooks/useTranslation';
import { ChoiceTiles } from '../components/wizard/ChoiceTiles';
import { getFormViewerBaseUrl } from '../lib/config';
import { buildSnippet, resolveEmbedSettings } from '../lib/embedSnippets';
import { PAGES, SampleSite } from '../components/sharing/SampleSite';

const EMBED_TYPES: EmbedType[] = [
  'inline',
  'lightbox',
  'floating',
  'iframe',
  'button',
];

/** Loads the customer-facing loader once; it mounts containers as they appear. */
function loadEmbedScript(viewerOrigin: string) {
  if (document.querySelector('script[data-embed-preview]')) return;
  const script = document.createElement('script');
  script.src = `${viewerOrigin}/embed.js`;
  script.async = true;
  script.dataset.embedPreview = 'true';
  // A failed load must not block the next attempt.
  script.onerror = () => script.remove();
  document.body.appendChild(script);
}

/** Puts the copied snippet into a page, marked so that viewing it isn't counted. */
const Snippet: React.FC<{ html: string; viewerOrigin: string }> = ({
  html,
  viewerOrigin,
}) => {
  const slot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    // Scripts inserted through innerHTML never run, hence the separate loader.
    node.innerHTML = html;
    node
      .querySelector('[data-dculus-form]')
      ?.setAttribute('data-dculus-preview', 'true');
    const frame = node.querySelector('iframe');
    if (frame) frame.src = `${frame.src}&preview=1`;
    loadEmbedScript(viewerOrigin);
    (
      window as Window & { dculusForms?: { refresh(): void } }
    ).dculusForms?.refresh();
  }, [html, viewerOrigin]);

  return <div ref={slot} data-testid="embed-sample-slot" />;
};

const CopyCode: React.FC<{ code: string }> = ({ code }) => {
  const { t } = useTranslation('embed');
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toastSuccess(t('snippet.copiedToast'));
    } catch (error) {
      console.error('Failed to copy embed snippet', error);
      toastError(t('snippet.copyFailed'), t('snippet.clipboardUnavailable'));
    }
  };

  return (
    <Button className="w-full" onClick={copy} data-testid="sample-copy-code">
      {copied ? (
        <Check className="mr-2 h-4 w-4" />
      ) : (
        <Copy className="mr-2 h-4 w-4" />
      )}
      {copied ? t('snippet.copied') : t('snippet.copy')}
    </Button>
  );
};

/**
 * A made-up business website with the form embedded in its contact page, so an
 * owner can try every embed type before touching their own site. It runs the
 * same snippet the Embed tab copies.
 */
const EmbedPreviewSite: React.FC = () => {
  const { formId } = useParams<{ formId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useTranslation('embedPreviewSite');
  const { t: tEmbed } = useTranslation('embed');
  const { data, loading } = useQuery(GET_FORM_BY_ID, {
    variables: { id: formId },
  });
  const form = data?.form;

  // Choices live in the URL so a reload keeps them. They are never saved to the form.
  const page =
    PAGES.find((item) => item === searchParams.get('page')) ?? 'contact';
  const mobile = searchParams.get('device') === 'mobile';
  const set = (key: string, value: string | boolean | number) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, String(value));
        return next;
      },
      { replace: true }
    );

  const settings = useMemo(() => {
    const fromUrl = Object.fromEntries(searchParams);
    const merged: Record<string, unknown> = {
      ...form?.settings?.embed,
      ...fromUrl,
    };
    const asBoolean = (value: unknown) =>
      value == null ? undefined : String(value) === 'true';
    return resolveEmbedSettings({
      type: EMBED_TYPES.find((type) => type === merged.type),
      width: (merged.width as string) || undefined,
      heightMode: merged.heightMode === 'fixed' ? 'fixed' : 'auto',
      heightPx: merged.heightPx == null ? undefined : Number(merged.heightPx),
      transparentBackground: asBoolean(merged.transparentBackground),
      buttonLabel: merged.buttonLabel as string | undefined,
      closeOnSubmit: asBoolean(merged.closeOnSubmit),
      position: merged.position === 'left' ? 'left' : 'right',
      buttonColor: merged.buttonColor as string | undefined,
      buttonEffect: BUTTON_EFFECTS.find((e) => e === merged.buttonEffect),
    });
  }, [form, searchParams]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }
  if (!form) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-1 text-center">
        <p className="font-semibold">{t('error.title')}</p>
        <p className="text-sm text-muted-foreground">
          {t('error.description')}
        </p>
      </div>
    );
  }

  const framingAllowed = canFrameEmbed(
    !!form.settings?.accessControl?.enabled,
    !!form.settings?.collectRespondentEmail
  );
  const type: EmbedType =
    !framingAllowed && isFramedEmbedType(settings.type)
      ? 'button'
      : settings.type;
  const viewerOrigin = getFormViewerBaseUrl();
  const snippet = buildSnippet(
    { viewerOrigin, shortUrl: form.shortUrl, formTitle: form.title, settings },
    type
  );

  return (
    <div className="flex min-h-screen flex-col bg-muted lg:h-screen lg:flex-row">
      <aside className="shrink-0 space-y-5 border-b bg-background p-4 text-sm lg:w-72 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <div className="space-y-2">
          <Link
            to={`/dashboard/form/${formId}`}
            className="underline underline-offset-4"
          >
            {t('toolbar.back')}
          </Link>
          <strong className="block text-base">{t('toolbar.label')}</strong>
          <p className="text-xs text-muted-foreground">
            {t('toolbar.subtitle')}
          </p>
        </div>

        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t('toolbar.typeHeading')}
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {EMBED_TYPES.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={type === option ? 'default' : 'outline'}
              disabled={!framingAllowed && isFramedEmbedType(option)}
              aria-pressed={type === option}
              onClick={() =>
                setSearchParams(
                  (current) => {
                    const next = new URLSearchParams(current);
                    next.set('type', option);
                    next.set('page', 'contact');
                    return next;
                  },
                  { replace: true }
                )
              }
              data-testid={`sample-type-${option}`}
            >
              {tEmbed(`type.options.${option}.label`)}
            </Button>
          ))}
        </div>
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t('toolbar.screenHeading')}
        </h2>
        <ChoiceTiles<'desktop' | 'mobile'>
          value={mobile ? 'mobile' : 'desktop'}
          onChange={(value) => set('device', value)}
          ariaLabel={t('toolbar.screenHeading')}
          options={(
            [
              ['desktop', Monitor],
              ['mobile', Smartphone],
            ] as const
          ).map(([value, Icon]) => ({
            value,
            label: t(`toolbar.${value}`),
            sub: t(`toolbar.${value}Sub`),
            testId: `sample-screen-${value}`,
            visual: <Icon className="h-5 w-5" aria-hidden="true" />,
          }))}
        />

        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t('toolbar.optionsHeading')}
        </h2>
        <div className="space-y-4">
          {(type === 'lightbox' ||
            type === 'floating' ||
            type === 'button') && (
            <label className="flex flex-col gap-2">
              {tEmbed('options.buttonLabel')}
              <Input
                className="h-8 w-full"
                maxLength={60}
                defaultValue={settings.buttonLabel}
                onBlur={(e) => set('buttonLabel', e.target.value)}
              />
            </label>
          )}
          {type === 'floating' && (
            <>
              <ChoiceTiles<'left' | 'right'>
                value={settings.position}
                onChange={(value) => set('position', value)}
                ariaLabel={tEmbed('options.position')}
                options={(['left', 'right'] as const).map((corner) => ({
                  value: corner,
                  label: t(`toolbar.corner.${corner}`),
                  sub: t('toolbar.corner.sub'),
                  testId: `sample-position-${corner}`,
                  visual: (
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-full items-end rounded-md border p-1 ${corner === 'left' ? 'justify-start' : 'justify-end'}`}
                    >
                      <span className="h-2 w-5 rounded-full bg-current" />
                    </span>
                  ),
                }))}
              />
              <label className="flex items-center gap-2">
                <input
                  type="color"
                  value={settings.buttonColor}
                  onChange={(e) => set('buttonColor', e.target.value)}
                  className="h-8 w-12 cursor-pointer rounded-md border bg-transparent p-1"
                />
                {tEmbed('options.buttonColor')}
              </label>
              <div className="flex flex-col gap-2">
                <span>{tEmbed('options.effect')}</span>
                <ButtonEffectPicker
                  value={settings.buttonEffect}
                  color={settings.buttonColor}
                  onChange={(value) => set('buttonEffect', value)}
                />
              </div>
            </>
          )}
          {isFramedEmbedType(type) && (
            <>
              {type !== 'floating' && (
                <label className="flex flex-col gap-2">
                  {tEmbed('options.width')}
                  <Input
                    className="h-8 w-full"
                    defaultValue={settings.width}
                    onBlur={(e) => set('width', e.target.value)}
                  />
                </label>
              )}
              <label className="flex items-center gap-2">
                <Switch
                  checked={settings.transparentBackground}
                  onCheckedChange={(value) =>
                    set('transparentBackground', value)
                  }
                />
                {tEmbed('options.transparent')}
              </label>
            </>
          )}
          {(type === 'lightbox' || type === 'floating') && (
            <label className="flex items-center gap-2">
              <Switch
                checked={settings.closeOnSubmit}
                onCheckedChange={(value) => set('closeOnSubmit', value)}
              />
              {tEmbed('options.closeOnSubmit')}
            </label>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {form.isPublished ? t('toolbar.realResponses') : t('warnings.draft')}
        </p>
        <div className="space-y-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('toolbar.showCode')}
          </h2>
          <pre
            className="whitespace-pre-wrap break-all rounded-lg border bg-muted p-3 text-xs"
            data-testid="sample-code"
          >
            {snippet}
          </pre>
          <CopyCode key={snippet} code={snippet} />
        </div>
      </aside>

      {/* The made-up site. Its colours are deliberately not the app's theme. */}
      <SampleSite
        page={page}
        onPageChange={(next) => set('page', next)}
        mobile={mobile}
        floating={type === 'floating'}
        form={
          <Snippet key={snippet} html={snippet} viewerOrigin={viewerOrigin} />
        }
      />
    </div>
  );
};

export default EmbedPreviewSite;
