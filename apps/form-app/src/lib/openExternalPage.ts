/** Leaves the app in this tab. On its own so tests can replace it (jsdom cannot navigate). */
export const openExternalPage = (url: string): void => window.location.assign(url);
