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

const LINK_RE = /(?:https?:\/\/|www\.|forms\.gle\/|docs\.google\.com\/forms\/)[^\s<>"'`[\]“”‘’«»…。，、）】」]+/gi;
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

/** "(see acme.com/a_(b))." → "acme.com/a_(b)": a bracket belongs to the link when it was opened in it. */
function withoutTrailing(link: string): string {
  let end = link.length;
  for (; end > 0; end -= 1) {
    const last = link[end - 1];
    if ('.,;:!?*}'.includes(last)) continue;
    if (last !== ')') break;
    const rest = link.slice(0, end);
    if (rest.split(')').length <= rest.split('(').length) break;
  }
  return link.slice(0, end);
}

/** The links in what the user wrote, without the punctuation of the sentence around them. */
export function findLinks(texts: string[]): string[] {
  const links = texts.flatMap((text) => text.match(LINK_RE) ?? []).map((link) => normalizeLink(withoutTrailing(link)));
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

const clean = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
/** At most `max` characters, the ellipsis included. */
const clip = (value: unknown, max: number): string | undefined => {
  const text = clean(value);
  return text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : undefined;
};
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** The limits of addFields (see fieldSettingsShape): one longer text would fail the whole call. */
const FIT = { pageTitle: 50, scaleLabel: 60, matrixItem: 120, buttonLabel: 40, matrixRows: 20, matrixColumns: 10 };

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
const JUMPS = 'jumps to other sections based on an answer';

/** Clips a text and, when that shortens it, says so. */
const fitter = (lost: Set<string>) => (value: unknown, max: number): string | undefined => {
  if (clean(value).length > max) lost.add(`the full wording of "${clip(value, 60)}"`);
  return clip(value, max);
};

/** The answer rule Google checks, as the min/max of the field; any other rule is reported. */
function readRule(entry: any[], type: string, label: string, lost: Set<string>): { min?: number; max?: number } {
  const [, code, values] = list(list(entry[4])[0]);
  if (code === undefined || code === null || TEXT_CHECKS[code] || code === 9) return {};
  const limit = Number(list(values)[0]);
  if (Number.isInteger(limit) && limit > 0) {
    if (code === 202 && (type === 'text' || type === 'textarea')) return { max: limit };
    if (code === 200 && type === 'checkbox') return { min: limit };
    if (code === 201 && type === 'checkbox') return { max: limit };
  }
  lost.add(`the answer rule on "${clip(label, 80)}"`);
  return {};
}

function readQuestion(item: any[], lost: Set<string>): ImportedQuestion | null {
  const fit = fitter(lost);
  const entries = list(item[4]);
  const entry = list(entries[0]);
  const label = fit(item[1], 2000);
  if (!label || entries.length === 0) {
    if (entries.length > 0) lost.add('questions without a title');
    return null;
  }
  const hint = fit(item[2], 2000);
  const base = {
    label,
    ...(entries.some((row) => list(row)[2] === 1) && { required: true as const }),
    ...(hint && { hint }),
  };
  const drop = (why: string) => {
    lost.add(`"${clip(label, 80)}" (${why})`);
    return null;
  };
  if (list(item[9]).length > 0) lost.add('pictures');

  const choice = (type: 'radio' | 'select' | 'checkbox'): ImportedQuestion | null => {
    const raw = list(entry[1]);
    if (raw.some((option) => list(option)[2] != null)) lost.add(JUMPS);
    const options = Array.from(new Set(raw.flatMap((option) => {
      if (list(option)[4] === 1) {
        lost.add('the write-in text of "Other" (it is a plain option here)');
        return ['Other'];
      }
      return fit(list(option)[0], 500) ?? [];
    })));
    if (options.length > 1) return { ...base, type, options, ...readRule(entry, type, label, lost) };
    if (options.length === 0) return drop('it has no options');
    // "I agree" on its own: choice fields need two options, so it becomes a yes/no question
    lost.add(`the single option of "${clip(label, 80)}" (it is a yes/no question here)`);
    return options[0].length <= FIT.buttonLabel
      ? { ...base, type: 'yesNo', yesLabel: options[0] }
      : { ...base, type: 'yesNo', hint: [hint, options[0]].filter(Boolean).join(' ') };
  };
  const steps = () => list(entry[1]).map((step) => Number(list(step)[0])).filter(Number.isFinite);

  switch (item[3]) {
    case 0: {
      const check = list(list(entry[4])[0]);
      const type = check[0] === 1 ? 'number' : TEXT_CHECKS[check[1]] ?? 'text';
      return { ...base, type, ...readRule(entry, type, label, lost) };
    }
    case 1: return { ...base, type: 'textarea', ...readRule(entry, 'textarea', label, lost) };
    case 2: return choice('radio');
    case 3: return choice('select');
    case 4: return choice('checkbox');
    case 5: {
      const scale = steps();
      const max = scale[scale.length - 1];
      const ends = list(entry[3]);
      if (scale.length < 2) return drop('its scale could not be read');
      // A rating goes up to 3 at least
      if (max < 3) {
        const named = scale.map((step, at) => [step, at === 0 ? clean(ends[0]) : at === scale.length - 1 ? clean(ends[1]) : ''].filter((part) => part !== '').join(' - '));
        return { ...base, type: 'radio', options: named };
      }
      const [lowLabel, highLabel] = [fit(ends[0], FIT.scaleLabel), fit(ends[1], FIT.scaleLabel)];
      return { ...base, type: 'rating', ratingStyle: 'scale', min: scale[0], max, ...(lowLabel && { lowLabel }), ...(highLabel && { highLabel }) };
    }
    case 7: {
      const rows = entries.flatMap((row) => fit(list(list(row)[3])[0], FIT.matrixItem) ?? []);
      const columns = list(entry[1]).flatMap((column) => fit(list(column)[0], FIT.matrixItem) ?? []);
      if (rows.length === 0 || columns.length < 2) return drop('a grid needs at least one row and two columns');
      if (entries.some((row) => list(list(row)[11])[0] === 1)) lost.add('several answers per row in a grid (one per row here)');
      if (rows.length > FIT.matrixRows) lost.add(`the rows after the first ${FIT.matrixRows} of "${clip(label, 80)}"`);
      if (columns.length > FIT.matrixColumns) lost.add(`the columns after the first ${FIT.matrixColumns} of "${clip(label, 80)}"`);
      return { ...base, type: 'matrix', rows: rows.slice(0, FIT.matrixRows), columns: columns.slice(0, FIT.matrixColumns) };
    }
    case 9: return { ...base, type: 'date' };
    case 10: return { ...base, type: 'time' };
    case 13: return { ...base, type: 'file' };
    case 18: {
      const max = steps().length;
      return { ...base, type: 'rating', ratingStyle: 'stars', ...(max >= 3 && max <= 10 && { max }) };
    }
    default: return drop('unknown question type');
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
  const fit = fitter(lost);
  const sections: ImportedSection[] = [{ questions: [] }];
  const current = () => sections[sections.length - 1];
  // Collected by the form itself (2 = from the account, 3 = typed in), so it is not in the list
  if ([2, 3].includes(list(form[10])[6])) current().questions.push({ label: 'Email', type: 'email', required: true });

  let size = 0;
  for (const item of list(form[1]).map(list)) {
    if (item[3] === 8) {
      const title = fit(item[1], FIT.pageTitle);
      const description = fit(item[2], 2000);
      sections.push({ ...(title && { title }), ...(description && { description }), questions: [] });
      if (typeof item[5] === 'number') lost.add(JUMPS);
    } else if (item[3] === 6) {
      const start = clip(item[1], 80) ?? clip(item[2], 80);
      if (start) lost.add(`the text block "${start}"`);
    } else if (item[3] === 11 || item[3] === 12) {
      lost.add(item[3] === 11 ? 'pictures' : 'videos');
    } else {
      const question = readQuestion(item, lost);
      if (!question) continue;
      size += JSON.stringify(question).length;
      if (size > MAX_FORM_CHARS) {
        lost.add(`everything from "${clip(question.label, 80)}" on (the form is too long to read at once)`);
        break;
      }
      current().questions.push(question);
    }
  }

  const filled = sections.filter((section) => section.questions.length > 0);
  if (filled.length === 0) return null;
  for (const section of sections) {
    if (section.questions.length === 0 && (section.title || section.description)) {
      lost.add(`the section "${section.title ?? clip(section.description, 80)}", which has only text`);
    }
  }
  const title = fit(form[8], 200);
  const description = fit(form[0], 2000);
  return { source: 'google_form', ...(title && { title }), ...(description && { description }), sections: filled, notImported: Array.from(lost) };
}

// ---------------------------------------------------------------------------
// Any other page

/** Parsing blocks the server, so a page made of endless tiny tags is cut off. */
const MAX_TAGS = 30_000;
function limitMarkup(html: string): string {
  let at = -1;
  for (let tags = 0; tags < MAX_TAGS; tags += 1) {
    at = html.indexOf('<', at + 1);
    if (at === -1) return html;
  }
  return html.slice(0, at);
}

/** The body in the character set the page declares; UTF-8 when it names none or an unknown one. */
function decodeBody(res: SafeFetchResponse): string {
  const declared = /charset\s*=\s*["']?([\w-]+)/i;
  const charset = declared.exec(String(res.headers['content-type'] ?? ''))?.[1]
    ?? declared.exec(res.bodyBuffer.subarray(0, 2048).toString('latin1'))?.[1];
  if (!charset || /^utf-?8$/i.test(charset)) return res.body;
  try {
    return new TextDecoder(charset).decode(res.bodyBuffer);
  } catch {
    return res.body;
  }
}

export function pageText(html: string): { title?: string; text: string; cut: boolean } {
  const markup = limitMarkup(html);
  const $ = cheerio.load(markup);
  const title = clip($('title').first().text(), 200);
  $('script, style, noscript, template, svg, iframe, nav, aside').remove();
  // An article's own header often holds its title, date and place
  $('header, footer').not('main *, article *, [role="main"] *').remove();
  // Without this, neighbouring blocks and options run together as one word
  $('p, div, li, br, option, label, legend, td, th, h1, h2, h3, h4, h5, h6').append('\n');
  const main = $('main, article, [role="main"]').first();
  const text = (value: string) => value.replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const inMain = text(main.text());
  return { ...(title && { title }), text: inMain.length >= MIN_PAGE_TEXT ? inMain : text($('body').text()), cut: markup.length < html.length };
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
    if (!form && res.truncated) throw new LinkError('The page did not load completely. Trying again may help.');
    if (!form) throw new LinkError('This Google Form is closed, private or has no questions, so its questions cannot be read.');
    return form;
  }

  const type = String(res.headers['content-type'] ?? '');
  if (!/^(text\/(html|plain)|application\/xhtml\+xml)/i.test(type)) throw new LinkError('The link is a file, not a web page.');
  const { cut, ...page } = /^text\/plain/i.test(type) ? { text: decodeBody(res).trim(), cut: false } : pageText(decodeBody(res));
  if (page.text.length < MIN_PAGE_TEXT) throw new LinkError('The page has almost no readable text.');
  return {
    source: 'web_page' as const,
    ...page,
    text: page.text.slice(0, MAX_PAGE_TEXT),
    ...((res.truncated || cut || page.text.length > MAX_PAGE_TEXT) && { shortened: true }),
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
        'Open a link from the user\'s message, to build the form from it or answer about it. Not for links that only belong in the form, an email or a webhook. A Google Form comes back as sections and questions: recreate all of them with the same wording, order, options and settings, one page per section (over 60 questions on a page or 20 pages: split them over several addFields calls), and use its title and description for the intro. A web page comes back as text: ask only what fits it. In your reply, name everything in notImported.',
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
          if (!(error instanceof UnsafeUrlError)) logger.warn('AI chat could not read a link', { err: error, host: new URL(link).hostname });
          return { error: `The link could not be opened. ${PASTE_HINT}` };
        }
      },
    }),
  };
}
