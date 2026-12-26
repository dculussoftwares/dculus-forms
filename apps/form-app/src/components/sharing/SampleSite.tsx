import React from 'react';
import { useTranslation } from '../../hooks/useTranslation';

export const PAGES = ['home', 'about', 'contact'] as const;
export type SitePage = (typeof PAGES)[number];

const PRODUCTS = [
  { key: 'bread', price: '$8', art: '🍞', tint: 'from-[#fde7c3] to-[#f6c98a]' },
  { key: 'bun', price: '$4', art: '🥐', tint: 'from-[#fbe0d0] to-[#f0b394]' },
  { key: 'cake', price: '$32', art: '🎂', tint: 'from-[#f7dce4] to-[#e9aebf]' },
] as const;

interface SampleSiteProps {
  page: SitePage;
  onPageChange: (page: SitePage) => void;
  mobile: boolean;
  /** A floating button sits on every page; other embeds only on Contact. */
  floating: boolean;
  form: React.ReactNode;
}

/**
 * A made-up bakery's website. Its colours are deliberately not the app's theme.
 * Layout follows the `mobile` prop rather than breakpoints, which would answer
 * to the browser window instead of the narrowed preview.
 */
export const SampleSite: React.FC<SampleSiteProps> = ({
  page,
  onPageChange,
  mobile,
  floating,
  form,
}) => {
  const { t } = useTranslation('embedPreviewSite');
  const columns = (wide: string) => (mobile ? 'grid-cols-1' : wide);
  const cta = (label: string) => (
    <button
      type="button"
      onClick={() => onPageChange('contact')}
      className="rounded-full bg-[#9a3412] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#7c2a0e]"
    >
      {label}
    </button>
  );
  const navLink = (item: SitePage) => (
    <button
      key={item}
      type="button"
      onClick={() => onPageChange(item)}
      className={
        page === item ? 'font-semibold text-[#9a3412]' : 'hover:text-[#9a3412]'
      }
      data-testid={`sample-nav-${item}`}
    >
      {t(`site.nav.${item}`)}
    </button>
  );

  return (
    /* The transform makes a floating button stick to this area's corner. */
    <div
      className="mx-auto flex min-h-screen w-full min-w-0 flex-1 flex-col [transform:translateZ(0)] lg:min-h-0"
      style={{ maxWidth: mobile ? 390 : undefined }}
    >
      <div className="min-h-0 flex-1 bg-[#fdfaf5] text-[#2b2118] shadow-sm lg:overflow-y-auto">
        <p className="bg-[#2b2118] px-4 py-2 text-center text-xs text-[#fdfaf5]">
          {t('site.announcement')}
        </p>
        <header className="border-b border-[#eadfce] bg-white">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4">
            <span className="flex items-center gap-2 font-serif text-xl font-bold text-[#9a3412]">
              <span aria-hidden="true">🥖</span>
              {t('site.name')}
            </span>
            <nav className="flex gap-6 text-sm">{PAGES.map(navLink)}</nav>
          </div>
        </header>

        <section className="bg-gradient-to-br from-[#fbeed8] via-[#f8dfc0] to-[#f2c9a5]">
          <div className="mx-auto max-w-5xl px-6 py-14">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#9a3412]">
              {t('site.since')}
            </p>
            <h1
              className={`mt-3 max-w-xl font-serif font-bold leading-tight ${mobile ? 'text-3xl' : 'text-5xl'}`}
            >
              {t(`site.${page}.title`)}
            </h1>
            <p className="mt-4 max-w-lg leading-relaxed text-[#5b4a3a]">
              {t(`site.${page}.body`)}
            </p>
            {page === 'home' && (
              <div className="mt-7">{cta(t('site.home.cta'))}</div>
            )}
          </div>
        </section>

        <main className="mx-auto max-w-5xl px-6 py-12">
          {page === 'home' && (
            <>
              <h2 className="font-serif text-2xl font-bold">
                {t('site.home.menu')}
              </h2>
              <div className={`mt-6 grid gap-5 ${columns('grid-cols-3')}`}>
                {PRODUCTS.map((item) => (
                  <article
                    key={item.key}
                    className="overflow-hidden rounded-2xl border border-[#eadfce] bg-white"
                  >
                    <div
                      aria-hidden="true"
                      className={`flex h-32 items-center justify-center bg-gradient-to-br text-5xl ${item.tint}`}
                    >
                      {item.art}
                    </div>
                    <div className="p-4">
                      <div className="flex justify-between gap-2 font-semibold">
                        <h3>{t(`site.products.${item.key}.name`)}</h3>
                        <span className="text-[#9a3412]">{item.price}</span>
                      </div>
                      <p className="mt-1 text-sm text-[#6b5d4f]">
                        {t(`site.products.${item.key}.note`)}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
              <figure className="mt-12 rounded-2xl bg-white p-8 text-center">
                <blockquote className="font-serif text-xl">
                  {t('site.home.quote')}
                </blockquote>
                <figcaption className="mt-3 text-sm text-[#6b5d4f]">
                  {t('site.home.quoteBy')}
                </figcaption>
              </figure>
            </>
          )}

          {page === 'about' && (
            <div className={`grid gap-5 ${columns('grid-cols-3')}`}>
              {(['flour', 'slow', 'local'] as const).map((value) => (
                <div
                  key={value}
                  className="rounded-2xl border border-[#eadfce] bg-white p-6"
                >
                  <h2 className="font-serif text-lg font-bold">
                    {t(`site.values.${value}.title`)}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#6b5d4f]">
                    {t(`site.values.${value}.body`)}
                  </p>
                </div>
              ))}
            </div>
          )}

          {page === 'contact' && (
            <div
              className={`grid items-start gap-8 ${columns('grid-cols-[minmax(0,1fr)_260px]')}`}
            >
              <div className="min-w-0">
                {!floating && form}
                <p className="mt-6 text-sm text-[#6b5d4f]">
                  {t('site.contact.after')}
                </p>
              </div>
              <aside className="space-y-5 rounded-2xl border border-[#eadfce] bg-white p-6 text-sm">
                <div>
                  <h2 className="font-serif text-lg font-bold">
                    {t('site.visit')}
                  </h2>
                  <p className="mt-1">{t('site.address')}</p>
                </div>
                <div>
                  <h3 className="font-semibold">{t('site.hoursTitle')}</h3>
                  <p className="mt-1 text-[#6b5d4f]">{t('site.hours')}</p>
                </div>
                <div className="break-all text-[#6b5d4f]">
                  <p>(555) 010-0142</p>
                  <p>hello@maplestreet.example</p>
                </div>
              </aside>
            </div>
          )}
        </main>

        <footer className="bg-[#2b2118] text-[#e9dccb]">
          <div
            className={`mx-auto grid max-w-5xl gap-8 px-6 py-10 text-sm ${columns('grid-cols-3')}`}
          >
            <div>
              <p className="font-serif text-lg font-bold text-white">
                {t('site.name')}
              </p>
              <p className="mt-2">{t('site.tagline')}</p>
            </div>
            <div>
              <p className="font-semibold text-white">{t('site.visit')}</p>
              <p className="mt-2">{t('site.address')}</p>
              <p>{t('site.hours')}</p>
            </div>
            <div>{cta(t('site.home.cta'))}</div>
          </div>
          <p className="border-t border-white/10 px-6 py-4 text-center text-xs">
            {t('site.footer')}
          </p>
        </footer>
      </div>
      {/* A real site would carry this on every page. */}
      {floating && form}
    </div>
  );
};
