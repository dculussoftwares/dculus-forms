import type { PluginConfig } from '../core/types.js';

export interface MicrosoftSheetsPluginConfig extends PluginConfig {
  type: 'microsoft-sheets';
  /** File name for the workbook (without .xlsx); when blank the form title is used. Renamed in OneDrive when changed. */
  workbookName?: string;
  /** OneDrive folder the workbook is created in; fixed once the workbook exists. */
  destinationFolder?: { id: string; name: string };
  /** Target worksheet name (defaults to "Sheet1") */
  worksheetName?: string;
}

export interface MicrosoftSheetsResult {
  success: boolean;
  workbookId?: string;
  rowAdded?: boolean;
  /** Set instead of rowAdded for a digest batch write (schedule automation, #automations-digest) — one row per response in event.data.__digestResponses. */
  rowsAppended?: number;
  /** The file already holds this response, so nothing was written. */
  alreadyAdded?: boolean;
  syncedAt: string;
  error?: string;
  /** Retrying cannot help (e.g. the account must be connected again). */
  nonRetryable?: boolean;
}
