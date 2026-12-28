import type { SheetColumn } from './sheetColumns.js';

/** The file a sheet handler created, as far as the handler needs to remember it. */
export interface SheetDocument {
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  workbookId?: string;
  workbookUrl?: string;
  workbookFolderUrl?: string;
  sheetColumns?: SheetColumn[];
}

/**
 * Where a sheet handler gets its token from and keeps its file. The old Integrations keep both in
 * the plugin config; automations keep them in `connection` and `automation_step_state`
 * (services/automation/sheetSteps.ts). The handlers themselves do not know which.
 */
export interface SheetStore {
  /** A token valid for at least a few minutes, or null when it could not be refreshed. */
  getAccessToken(): Promise<string | null>;
  /** The provider rejected the token. Throws when the account has to be connected again. */
  onUnauthorized?(): Promise<void>;
  /** As loaded when the handler was called. */
  document: SheetDocument;
  saveDocument(changes: SheetDocument, fileName?: string): Promise<void>;
  /** Tracks which responses the file already holds. Absent for the old Integrations. */
  receipts?: {
    /** The given responses that were not written yet. */
    unsent(responseIds: string[]): Promise<Set<string>>;
    markSent(responseIds: string[]): Promise<void>;
  };
}

/** An error no retry can fix; the engine fails the step at once instead of retrying it. */
export class NonRetryableError extends Error {
  readonly nonRetryable = true;
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableError';
  }
}

export class ProviderApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'ProviderApiError';
  }
}

const MAX_DETAIL_LENGTH = 300;

/** `<action>: <status> <reason>`, with the provider's own message but never its whole reply. */
export const providerApiError = async (action: string, response: Response): Promise<ProviderApiError> => {
  const body = await response.text().catch(() => '');
  let detail = body;
  try {
    const message = JSON.parse(body)?.error?.message;
    if (typeof message === 'string') detail = message;
  } catch {
    // Not JSON: keep the (truncated) text.
  }
  return new ProviderApiError(`${action}: ${response.status} ${detail.slice(0, MAX_DETAIL_LENGTH)}`.trim(), response.status);
};

/** The failure part of a sheet handler's result; a rejected token is checked with the store first. */
export const describeSheetFailure = async (
  error: any,
  store: SheetStore | undefined
): Promise<{ success: false; error: string; nonRetryable?: true }> => {
  let cause = error;
  if (error instanceof ProviderApiError && error.status === 401 && store?.onUnauthorized) {
    try {
      await store.onUnauthorized();
    } catch (refreshError) {
      cause = refreshError;
    }
  }
  return {
    success: false,
    error: cause?.message ?? 'Unknown error',
    ...(cause?.nonRetryable === true ? { nonRetryable: true as const } : {}),
  };
};
