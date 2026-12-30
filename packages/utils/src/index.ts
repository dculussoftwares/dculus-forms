// Dependencies
import { mentionSpansToRecallTokens } from './recall.js';
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { nanoid, customAlphabet } from "nanoid";

// Use nanoid for secure ID generation
export const generateId = (): string => {
  return nanoid();
};

export const createApiResponse = <T>(
  success: boolean,
  data?: T,
  error?: string,
  message?: string
) => {
  return {
    success,
    data,
    error,
    message,
  };
};

export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

export const formatDate = (date: Date): string => {
  return date.toISOString();
};

export const parseDate = (dateString: string): Date => {
  // Handle numeric timestamp strings as well as ISO strings
  if (!isNaN(Number(dateString))) {
    return new Date(Number(dateString));
  }
  return new Date(dateString);
};

/**
 * Parse a YYYY-MM-DD string as local midnight.
 * `new Date("YYYY-MM-DD")` parses as UTC and shifts the day in non-UTC timezones.
 * Calendar dates have no time component and must stay in the user's local day.
 */
export const parseCalendarDate = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Format a Date as YYYY-MM-DD using local date parts.
 * `toISOString()` converts to UTC first, shifting the day in non-UTC timezones.
 */
export const formatCalendarDate = (date: Date): string => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** Alias for parseCalendarDate — parses "YYYY-MM-DD" as local midnight. */
export const parseLocalDate = parseCalendarDate;

/** Alias for formatCalendarDate — formats a Date as "YYYY-MM-DD" using local date parts. */
export const formatLocalDate = formatCalendarDate;

/** Returns true when the given ISO/timestamp date string is in the past. */
export const isDateExpired = (dateString: string): boolean => {
  return new Date() > parseDate(dateString);
};

/**
 * Format a Date's local hours/minutes as "HH:MM" for a native `<input type="time">`.
 */
export const formatTimeForInput = (date: Date): string => {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

/**
 * Combine a calendar Date with a "HH:MM" time-of-day string (both interpreted
 * in the browser's local timezone) into a single local Date.
 */
export const combineDateAndTime = (date: Date, time: string): Date => {
  const [hoursStr, minutesStr] = time.split(':');
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  const combined = new Date(date);
  combined.setHours(
    Number.isFinite(hours) ? hours : 0,
    Number.isFinite(minutes) ? minutes : 0,
    0,
    0
  );
  return combined;
};

export function slugify(str: string): string {
  // Normalise to NFKD so diacritics become base-char + combining mark,
  // then strip the combining marks — handles é→e, ñ→n, ü→u, Tamil, etc.
  str = str.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  // Trim leading/trailing whitespace
  str = str.trim();
  // Convert to lowercase
  str = str.toLowerCase();
  // Remove non-alphanumeric characters (keeping spaces and hyphens)
  let result = '';
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if ((char >= 'a' && char <= 'z') || (char >= '0' && char <= '9') || char === ' ' || char === '-') {
      result += char;
    }
  }
  // Replace spaces with hyphens and collapse consecutive hyphens
  let finalResult = '';
  let lastWasHyphen = false;
  for (let i = 0; i < result.length; i++) {
    const char = result[i];
    if (char === ' ' || char === '-') {
      if (!lastWasHyphen) {
        finalResult += '-';
        lastWasHyphen = true;
      }
    } else {
      finalResult += char;
      lastWasHyphen = false;
    }
  }
  // Remove leading/trailing hyphens using loops (avoids polynomial regex ReDoS)
  while (finalResult.startsWith('-')) {
    finalResult = finalResult.substring(1);
  }
  while (finalResult.endsWith('-')) {
    finalResult = finalResult.substring(0, finalResult.length - 1);
  }
  return finalResult;
}

// Use nanoid with custom alphabet for secure random string generation
const alphanumericNanoid = customAlphabet('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');

export function generateRandomString(length: number): string {
  return alphanumericNanoid(length);
}

export async function generateShortUrl(length: number = 8): Promise<string> {
  const safeLength = Math.min(Math.max(1, length), 12);
  try {
    const { customAlphabet } = await import('nanoid');
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return customAlphabet(alphabet, safeLength)();
  } catch (error) {
    // Fallback uses crypto.randomUUID (cryptographically secure) rather than Math.random
    console.warn('nanoid failed, using crypto fallback:', error);
    const uuid = crypto.randomUUID().replace(/-/g, '');
    return uuid.substring(0, safeLength);
  }
}

/**
 * Frontend-only utility to construct full CDN URL from S3 key
 * Pass the CDN endpoint from your environment variables
 */
// Allowed pattern: alphanumeric, slashes, hyphens, underscores, dots
const S3_KEY_PATTERN = /^[a-zA-Z0-9/_.-]+$/;

export function getImageUrl(s3Key: string, cdnEndpoint: string): string {
  if (!s3Key || !cdnEndpoint) {
    return '';
  }

  // Reject keys that contain path traversal or invalid characters
  if (!S3_KEY_PATTERN.test(s3Key) || s3Key.includes('..')) {
    console.warn(`[getImageUrl] Rejected potentially unsafe s3Key: "${s3Key}"`);
    return '';
  }

  // Remove leading slash if present
  const cleanKey = s3Key.startsWith('/') ? s3Key.slice(1) : s3Key;

  // Ensure endpoint doesn't end with slash
  const cleanEndpoint = cdnEndpoint.endsWith('/') ? cdnEndpoint.slice(0, -1) : cdnEndpoint;

  return `${cleanEndpoint}/${cleanKey}`;
}

/**
 * Converts a "#rrggbb" hex color to an "rgba(r, g, b, alpha)" string.
 * Returns a neutral black at the given alpha if the input isn't a valid hex color,
 * so callers can pass a possibly-empty/unset value without a separate guard.
 */
export function hexToRgba(hex: string, alpha: number): string {
  const safeAlpha = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0;
  const match = /^#([0-9A-Fa-f]{6})$/.exec(hex);
  if (!match) {
    return `rgba(0, 0, 0, ${safeAlpha})`;
  }
  const r = parseInt(match[1].slice(0, 2), 16);
  const g = parseInt(match[1].slice(2, 4), 16);
  const b = parseInt(match[1].slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
}

/**
 * Blends a "#rrggbb" hex color toward white by `ratio` (0-1), producing the pale/pastel
 * wash used behind media backgrounds. Returns a light neutral gray if the input isn't a
 * valid hex color, so callers can pass a possibly-empty/unset value without a separate guard.
 */
export function mixWithWhite(hex: string, ratio: number): string {
  const safeRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  const match = /^#([0-9A-Fa-f]{6})$/.exec(hex);
  if (!match) {
    return `rgb(245, 245, 245)`;
  }
  const r = parseInt(match[1].slice(0, 2), 16);
  const g = parseInt(match[1].slice(2, 4), 16);
  const b = parseInt(match[1].slice(4, 6), 16);
  const mix = (channel: number) => Math.round(channel + (255 - channel) * safeRatio);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/**
 * WCAG 2.1 relative luminance of a "#rrggbb" color (0 = black, 1 = white).
 * Returns 0 for an invalid hex color.
 */
export function relativeLuminance(hex: string): number {
  const match = /^#([0-9A-Fa-f]{6})$/.exec(hex);
  if (!match) return 0;
  const channel = (offset: number) => {
    const c = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** WCAG 2.1 contrast ratio between two "#rrggbb" colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Returns "#ffffff" or "#111111", whichever reads better on the given background color. */
export function readableOn(hex: string): '#ffffff' | '#111111' {
  return contrastRatio(hex, '#ffffff') >= contrastRatio(hex, '#111111')
    ? '#ffffff'
    : '#111111';
}

/**
 * Strips HTML tags from text and truncates with ellipsis
 * @param html - HTML string to process
 * @param maxLength - Maximum length before truncation (default: 50)
 * @returns Plain text with ellipsis if truncated
 */
export function stripHtmlAndTruncate(html: string, maxLength: number = 50): string {
  if (!html) return '';
  // A field pill's own text is "@<fieldId>"; keep it as a {{fieldId}} token callers can make readable
  const source = mentionSpansToRecallTokens(html);

  // Safe HTML tag removal without polynomial regex (avoids ReDoS)
  // Use split-based approach that processes tags linearly
  let plainText = '';
  let inTag = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '<') {
      inTag = true;
    } else if (char === '>') {
      inTag = false;
    } else if (!inTag) {
      plainText += char;
    }
  }

  plainText = plainText.trim();

  // Decode common HTML entities
  // IMPORTANT: Decode &amp; LAST to avoid double-unescaping issues
  // (e.g., &amp;lt; -> &lt; -> <)
  const decodedText = plainText
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

  // Truncate with ellipsis if needed
  if (decodedText.length <= maxLength) {
    return decodedText;
  }

  return decodedText.substring(0, maxLength - 3).trim() + '...';
}

/**
 * Utility function for merging CSS classes with Tailwind support
 * Combines clsx for conditional classes with tailwind-merge for proper Tailwind deduplication
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}


// Re-export constants
export * from './constants.js';

// Re-export mention substitution utilities
export * from './mentionSubstitution.js';

// Re-export font catalog for design tokens
export * from './fonts.js';

// Re-export field type utilities
export * from './fieldTypeUtils.js';

// Re-export field value formatters
export * from './fieldValueFormatters.js';

// Answer recall: live answers in question text
export * from './recall.js';

// Re-export email recipient-list helpers
export * from './emailList.js';

// Re-export deploy-time runtime config reader
export * from './runtimeConfig.js';
// Re-export browser product analytics (OpenPanel)
export * from './openpanel.js';

export { findFieldByReference, normalizeUnicodeLabel, plainTextToEmailHtml, type EmailMessageError } from './emailMessage.js';
