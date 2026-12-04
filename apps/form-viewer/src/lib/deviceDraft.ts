import { pruneDraftData, type DraftData } from './draftData';

/**
 * Answers a respondent who isn't signed in has typed, kept in this browser so
 * a refresh, a crash or a closed tab doesn't lose them. Signed-in respondents
 * get server drafts instead. Files are never kept (a File can't be stored).
 */
export interface DeviceDraft {
  answers: DraftData;
  currentPageId: string | null;
  /** ISO time of the last save. */
  savedAt: string;
}

/** Shorter than the server's 30 days: the browser may be shared. */
export const DEVICE_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const storageKey = (formId: string) => `dculus_device_draft:${formId}`;

/** The saved answers for this form, or null when there are none or they expired. */
export function readDeviceDraft(formId: string, now = Date.now()): DeviceDraft | null {
  try {
    const raw = localStorage.getItem(storageKey(formId));
    if (!raw) return null;
    const parsed: Partial<DeviceDraft> | null = JSON.parse(raw);
    const savedAtMs = typeof parsed?.savedAt === 'string' ? Date.parse(parsed.savedAt) : NaN;
    const answers = parsed?.answers;
    if (
      !Number.isFinite(savedAtMs) ||
      now - savedAtMs > DEVICE_DRAFT_MAX_AGE_MS ||
      !answers ||
      typeof answers !== 'object' ||
      Array.isArray(answers)
    ) {
      clearDeviceDraft(formId);
      return null;
    }
    // May be empty: the respondent cleared what the form link filled in.
    const pruned = pruneDraftData(answers as DraftData);
    return {
      answers: pruned,
      currentPageId: typeof parsed?.currentPageId === 'string' ? parsed.currentPageId : null,
      savedAt: parsed!.savedAt!,
    };
  } catch {
    return null;
  }
}

/**
 * Saves the answers. An empty set is saved too: it records that the
 * respondent cleared answers the form link filled in (the caller decides
 * whether there is any progress worth keeping).
 */
export function writeDeviceDraft(formId: string, answers: DraftData, currentPageId: string | null, now = Date.now()): void {
  try {
    const draft: DeviceDraft = { answers, currentPageId, savedAt: new Date(now).toISOString() };
    localStorage.setItem(storageKey(formId), JSON.stringify(draft));
  } catch {
    // Storage unavailable (private browsing, quota, blocked in a frame): nothing is kept.
  }
}

export function clearDeviceDraft(formId: string): void {
  try {
    localStorage.removeItem(storageKey(formId));
  } catch {
    // Nothing to clear.
  }
}
