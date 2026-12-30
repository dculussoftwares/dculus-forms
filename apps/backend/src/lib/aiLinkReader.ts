/**
 * Reads a link the user pasted into the builder chat, so a form can be rebuilt from it.
 *
 * A public Google Form carries its whole definition in the page, so its questions, options and
 * required flags are read exactly. Any other page is reduced to its text. When neither works the
 * result is an error that says why: a guess made from the words in a URL would look like an import.
 */
import { tool } from 'ai';
import * as cheerio from 'cheerio';
import { z } from 'zod';
import { logger } from './logger.js';
import { safeFetch, UnsafeUrlError, type SafeFetchResponse } from './safeFetch.js';

const MAX_REDIRECTS = 4;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
/** For the whole read, redirects included. */
const READ_TIMEOUT_MS = 15_000;
const MAX_LINKS_PER_TURN = 3;
const MAX_PAGE_TEXT = 12_000;
/** Less text than this is a cookie notice or a script-only shell, not a page to build from. */
const MIN_PAGE_TEXT = 200;
const MAX_FORM_CHARS = 30_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; DculusLinkReader/1.0; +https://dculus.com)';

const LINK_RE = /(?:https?:\/\/|www\.|forms\.gle\/|docs\.google\.com\/forms\/)[^\s<>"'`]+/gi;
/** Forms drawn by JavaScript: their pages hold no questions, only text that invites a guess. */
const SCRIPTED_FORM_HOSTS = /(^|\.)(typeform\.com|forms\.office\.com|forms\.microsoft\.com|forms\.cloud\.microsoft)$/i;

const PASTE_HINT = 'Tell the user, and ask them to paste the questions as text. Do not guess them.';
class LinkError extends Error {}

/** One spelling per address: https, no fragment. null when it is not a web address. */
function normalizeLink(raw: string): string | null {
  const trimmed = raw.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.username || url.password) return null;
    url.protocol = 'https:';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/** The links in what the user wrote, without the punctuation of the sentence around them. */
export function findLinks(texts: string[]): string[] {
  const links = texts.flatMap((text) => text.match(LINK_RE) ?? []).map((link) => normalizeLink(link.replace(/[).,;:!?\]}*]+$/, '')));
  return Array.from(new Set(links.filter((link): link is string => link !== null)));
}

const isGoogleForm = (url: URL) => url.hostname === 'docs.google.com' && url.pathname.startsWith('/forms/');

/** The owner often pastes the address of the editor; the public page is next to it. */
function publicFormUrl(raw: string): string {
  const url = new URL(raw);
  if (isGoogleForm(url)) {
    url.pathname = url.pathname.replace(/^(.*\/d\/(?:e\/)?[^/]{20,})(?:\/(?:edit|prefill|preview|formResponse|viewanalytics))?\/?$/, '$1/viewform');
  }
  return url.toString();
}

async function fetchPage(rawUrl: string): Promise<{ url: URL; res: SafeFetchResponse }> {
  const deadline = Date.now() + READ_TIMEOUT_MS;
  let current = publicFormUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (SCRIPTED_FORM_HOSTS.test(new URL(current).hostname)) throw new LinkError('Forms from this provider cannot be read from a link.');
    const res = await safeFetch(current, {
      maxResponseBytes: MAX_PAGE_BYTES,
      timeoutMs: Math.max(1, deadline - Date.now()),
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain', 'Accept-Encoding': 'identity' },
      // What is read here is shown to the user, so the private-network option for webhooks never applies
      allowLocal: false,
      allowPrivateNetwork: false,
    });
    if (res.status < 300 || res.status >= 400) return { url: new URL(current), res };
    if (!res.headers.location) break;
    const next = new URL(res.headers.location, current);
    if (next.protocol === 'http:') next.protocol = 'https:';
    current = publicFormUrl(next.toString());
  }
  throw new LinkError('The link redirects too many times.');
}

// ---------------------------------------------------------------------------
// Google Forms

/** `FB_PUBLIC_LOAD_DATA_` is undocumented, so every read of it allows for a missing or changed part. */
const FORM_DATA_RE = /FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\])\s*;\s*<\/script>/;

const clip = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? (text.length > max ? `${text.slice(0, max)}…` : text) : undefined;
};
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

interface ImportedQuestion {
  label: string;
  /** A field type as addFields takes it. */
  type: string;
  required?: true;
  hint?: string;
  [setting: string]: unknown;
}

interface ImportedSection {
  title?: string;
  description?: string;
  questions: ImportedQuestion[];
}

export interface ImportedForm {
  source: 'google_form';
  title?: string;
  description?: string;
  sections: ImportedSection[];
  /** What the link does not carry over; the reply names it. */
  notImported: string[];
}

const TEXT_CHECKS: Record<number, string> = { 102: 'email', 103: 'url' };

function readQuestion(item: any[], lost: Set<string>): ImportedQuestion | null {
  const entries = list(item[4]);
  const entry = list(entries[0]);
  const label = clip(item[1], 300);
  if (!label || entries.length === 0) {
    if (entries.length > 0) lost.add('questions without a title');
    return null;
  }
  const hint = clip(item[2], 500);
  const base = {
    label,
    ...(entries.some((row) => list(row)[2] === 1) && { required: true as const }),
    ...(hint && { hint }),
  };
  if (list(item[9]).length > 0) lost.add('pictures');
  const choices = () => {
    const raw = list(entry[1]);
    if (raw.some((option) => list(option)[2] != null)) lost.add('jumps to other sections based on an answer');
    return raw.flatMap((option) => {
      if (list(option)[4] === 1) {
        lost.add('the write-in text of "Other" (it is a plain option here)');
        return ['Other'];
      }
      return clip(list(option)[0], 200) ?? [];
    });
  };
  const numbers = () => list(entry[1]).map((step) => Number(list(step)[0])).filter(Number.isFinite);

  switch (item[3]) {
    case 0: {
      const check = list(list(entry[4])[0]);
      return { ...base, type: check[0] === 1 ? 'number' : TEXT_CHECKS[check[1]] ?? 'text' };
    }
    case 1: return { ...base, type: 'textarea' };
    case 2: return { ...base, type: 'radio', options: choices() };
    case 3: return { ...base, type: 'select', options: choices() };
    case 4: return { ...base, type: 'checkbox', options: choices() };
    case 5: {
      const steps = numbers();
      return {
        ...base,
        type: 'rating',
        ratingStyle: 'scale',
        min: steps[0],
        max: steps[steps.length - 1],
        lowLabel: clip(list(entry[3])[0], 60),
        highLabel: clip(list(entry[3])[1], 60),
      };
    }
    case 7: {
      if (entries.some((row) => list(list(row)[11])[0] === 1)) lost.add('several answers per row in a grid (one per row here)');
      return {
        ...base,
        type: 'matrix',
        rows: entries.flatMap((row) => clip(list(list(row)[3])[0], 120) ?? []),
        columns: list(entry[1]).flatMap((column) => clip(list(column)[0], 120) ?? []),
      };
    }
    case 9: return { ...base, type: 'date' };
    case 10: return { ...base, type: 'time' };
    case 13: return { ...base, type: 'file' };
    case 18: return { ...base, type: 'rating', ratingStyle: 'stars', max: numbers().length || undefined };
    default:
      lost.add(`"${clip(item[1], 80)}" (unknown question type)`);
      return null;
  }
}

/** The form in a Google Forms page, or null when the page holds none (closed, private, changed). */
export function parseGoogleForm(html: string): ImportedForm | null {
  const raw = FORM_DATA_RE.exec(html)?.[1];
  if (!raw) return null;
  let form: any[];
  try {
    form = list(JSON.parse(raw)[1]);
  } catch {
    return null;
  }

  const lost = new Set<string>();
  const sections: ImportedSection[] = [{ questions: [] }];
  const current = () => sections[sections.length - 1];
  // Collected by the form itself (2 = from the account, 3 = typed in), so it is not in the list
  if ([2, 3].includes(list(form[10])[6])) current().questions.push({ label: 'Email', type: 'email', required: true });

  let size = 0;
  for (const item of list(form[1]).map(list)) {
    const title = clip(item[1], 200);
    const description = clip(item[2], 500);
    if (item[3] === 8) {
      sections.push({ ...(title && { title }), ...(description && { description }), questions: [] });
      if (typeof item[5] === 'number') lost.add('jumps to other sections based on an answer');
    } else if (item[3] === 6) {
      if (title || description) lost.add(`the text block "${title ?? clip(description, 80)}"`);
    } else if (item[3] === 11 || item[3] === 12) {
      lost.add(item[3] === 11 ? 'pictures' : 'videos');
    } else {
      const question = readQuestion(item, lost);
      if (!question) continue;
      size += JSON.stringify(question).length;
      if (size > MAX_FORM_CHARS) {
        lost.add(`everything from "${question.label}" on (the form is too long to read at once)`);
        break;
      }
      current().questions.push(question);
    }
  }

  const filled = sections.filter((section) => section.questions.length > 0);
  if (filled.length === 0) return null;
  const title = clip(form[8], 200);
  const description = clip(form[0], 1000);
  return { source: 'google_form', ...(title && { title }), ...(description && { description }), sections: filled, notImported: Array.from(lost) };
}

// ---------------------------------------------------------------------------
// Any other page

export function pageText(html: string): { title?: string; text: string } {
  const $ = cheerio.load(html);
  const title = clip($('title').first().text(), 200);
  $('script, style, noscript, template, svg, iframe, nav, header, footer, aside').remove();
  // Without this, neighbouring blocks and options run together as one word
  $('p, div, li, br, option, label, legend, td, th, h1, h2, h3, h4, h5, h6').append('\n');
  const main = $('main, article, [role="main"]').first();
  const text = (value: string) => value.replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const inMain = text(main.text());
  return { ...(title && { title }), text: inMain.length >= MIN_PAGE_TEXT ? inMain : text($('body').text()) };
}

export async function readLink(rawUrl: string) {
  const { url, res } = await fetchPage(rawUrl);
  if (/^accounts\.google\.com$|(^|\.)login\.microsoftonline\.com$/i.test(url.hostname) || res.status === 401 || res.status === 403) {
    throw new LinkError('The page needs a sign-in or does not allow automatic reading.');
  }
  if (res.status === 404 || res.status === 410) throw new LinkError('There is no page at that address.');
  if (res.status !== 200) throw new LinkError(`The site answered with an error (${res.status}).`);

  if (isGoogleForm(url)) {
    const form = parseGoogleForm(res.body);
    if (!form) throw new LinkError('This Google Form is closed, private or has no questions, so its questions cannot be read.');
    return form;
  }

  const type = String(res.headers['content-type'] ?? '');
  if (!/^(text\/(html|plain)|application\/xhtml\+xml)/i.test(type)) throw new LinkError('The link is a file, not a web page.');
  const page = /^text\/plain/i.test(type) ? { text: res.body.trim() } : pageText(res.body);
  if (page.text.length < MIN_PAGE_TEXT) throw new LinkError('The page has almost no readable text.');
  return {
    source: 'web_page' as const,
    ...page,
    text: page.text.slice(0, MAX_PAGE_TEXT),
    ...((res.truncated || page.text.length > MAX_PAGE_TEXT) && { shortened: true }),
  };
}

/**
 * `links` are the ones the user wrote. Nothing else can be opened, so text on a page (or in the
 * form) cannot send the model, or anything it knows, to another address.
 */
export function createLinkTools(links: string[] = []) {
  let reads = 0;
  return {
    readLink: tool({
      description:
        'Open a link from the user\'s message, to build the form from it or answer about it. Not for links that only belong in the form, an email or a webhook. A Google Form comes back as sections and questions: recreate all of them with the same wording, order, options and settings, one page per section, and use its title and description for the intro. A web page comes back as text: ask only what fits it. In your reply, name everything in notImported.',
      inputSchema: z.object({ url: z.string().max(2000) }),
      execute: async ({ url }) => {
        const link = normalizeLink(url);
        if (!link || !links.includes(link)) return { error: 'Only links the user wrote in this chat can be opened.' };
        reads += 1;
        if (reads > MAX_LINKS_PER_TURN) return { error: `At most ${MAX_LINKS_PER_TURN} links can be opened per message.` };
        try {
          return await readLink(link);
        } catch (error) {
          if (error instanceof LinkError) return { error: `${error.message} ${PASTE_HINT}` };
          // The host alone: the path of a private link can be its password
          if (!(error instanceof UnsafeUrlError)) logger.warn({ err: error, host: new URL(link).hostname }, 'AI chat could not read a link');
          return { error: `The link could not be opened. ${PASTE_HINT}` };
        }
      },
    }),
  };
}
