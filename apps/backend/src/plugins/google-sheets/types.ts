import type { PluginConfig } from '../core/types.js';

export interface GoogleSheetsPluginConfig extends PluginConfig {
  type: 'google-sheets';
  /** File name for the spreadsheet; when blank the form title is used. Renamed in Drive when changed. */
  spreadsheetName?: string;
  /** Drive folder the spreadsheet is created in; fixed once the spreadsheet exists. */
  destinationFolder?: { id: string; name: string };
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
