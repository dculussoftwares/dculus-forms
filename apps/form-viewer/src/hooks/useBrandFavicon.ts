import { useEffect } from 'react';
import { getImageUrl } from '@dculus/utils';

/**
 * Uses the brand kit's square mark (`layout.tokens.markKey`) as the tab icon
 * while the form is open, and puts the default icon back afterwards.
 */
export function useBrandFavicon(markKey: string | undefined, cdnEndpoint: string | undefined): void {
  useEffect(() => {
    if (!markKey || !cdnEndpoint || typeof document === 'undefined') return;
    const href = getImageUrl(markKey, cdnEndpoint);
    if (!href) return;
    const icons = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
    const previous = icons.map((link) => ({ link, href: link.href, type: link.type }));
    const added = icons.length === 0 ? document.createElement('link') : null;
    if (added) {
      added.rel = 'icon';
      document.head.appendChild(added);
    }
    for (const link of added ? [added] : icons) {
      link.href = href;
      link.removeAttribute('type');
    }
    return () => {
      added?.remove();
      for (const { link, href: oldHref, type } of previous) {
        link.href = oldHref;
        if (type) link.type = type;
      }
    };
  }, [markKey, cdnEndpoint]);
}
