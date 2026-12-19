import { useEffect } from 'react';

interface PageMeta {
  /** Tab title; nothing is touched while it is empty. */
  title?: string;
  /** Also set og:title / twitter:title (best effort; the link-preview worker covers `/f/*`). */
  share?: boolean;
  /** Ask crawlers to stay away (not-found and unavailable screens). */
  noindex?: boolean;
}

const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  const created = !el;
  const previous = el?.getAttribute('content') ?? null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
  return () => {
    if (created) el!.remove();
    else if (previous !== null) el!.setAttribute('content', previous);
  };
};

/** Names the tab, and optionally the share tags and robots directive, for as long as the page is shown. */
export function usePageMeta({ title, share = false, noindex = false }: PageMeta) {
  useEffect(() => {
    if (!title) return;
    const previousTitle = document.title;
    document.title = title;
    const undo: Array<() => void> = [];
    if (share) {
      undo.push(upsertMeta('property', 'og:title', title));
      undo.push(upsertMeta('name', 'twitter:title', title));
    }
    if (noindex) undo.push(upsertMeta('name', 'robots', 'noindex, nofollow'));
    return () => {
      document.title = previousTitle;
      undo.forEach((fn) => fn());
    };
  }, [title, share, noindex]);
}
