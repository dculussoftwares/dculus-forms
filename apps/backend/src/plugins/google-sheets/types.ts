import type { PluginConfig } from '../core/types.js';
import type { SheetColumn } from '../core/sheetColumns.js';

export interface GoogleToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: string; // ISO timestamp
  email: string;
}

export interface GoogleSheetsPluginConfig extends PluginConfig {
  type: 'google-sheets';
  googleToken?: GoogleToken;
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  /** File name for the spreadsheet; when blank the form title is used. Renamed in Drive when changed. */
  spreadsheetName?: string;
  /** Drive folder the spreadsheet is created in; fixed once the spreadsheet exists. */
  destinationFolder?: { id: string; name: string };
  /** Persisted column layout of the spreadsheet; only ever grows (see core/sheetColumns.ts). */
  sheetColumns?: SheetColumn[];
}

export interface GoogleSheetsResult {
  success: boolean;
  spreadsheetId?: string;
  rowNumber?: number;
  /** Set instead of rowNumber for a digest batch write (schedule automation, #automations-digest) — one row per response in event.data.__digestResponses. */
  rowsAppended?: number;
  /** The file already holds this response, so nothing was written. */
  alreadyAdded?: boolean;
  syncedAt: string;
  error?: string;
  /** Retrying cannot help (e.g. the account must be connected again). */
  nonRetryable?: boolean;
}
