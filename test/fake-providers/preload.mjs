/**
 * Test-only preload (`NODE_OPTIONS="--import <this file>"`): sends the backend's Google and Microsoft
 * requests to the local fake (`server.mjs`) named by FAKE_PROVIDERS_URL. It lives under test/, is
 * never part of a build or image, and refuses to run in production.
 */
const HOSTS = new Set([
  'oauth2.googleapis.com',
  'www.googleapis.com',
  'sheets.googleapis.com',
  'login.microsoftonline.com',
  'graph.microsoft.com',
]);

const target = process.env.FAKE_PROVIDERS_URL;

if (target) {
  if (process.env.NODE_ENV === 'production') throw new Error('The fake providers cannot be used in production');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!HOSTS.has(url.hostname)) return realFetch(input, init);
    return realFetch(`${target}/${url.hostname}${url.pathname}${url.search}`, init);
  };
}
