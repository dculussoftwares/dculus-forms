import { deserializeFormSchema, formatAddressValue, formatRankingValue } from '@dculus/types';
import { formatMatrixAnswer, normalizeMatrixConfig } from '@dculus/types';
import type { PluginHandler } from '../core/types.js';
import type { GoogleSheetsPluginConfig, GoogleSheetsResult, GoogleToken } from './types.js';
import {
  bootstrapColumnsFromHeader,
  buildInitialColumns,
  buildRowFromColumns,
  collectAnsweredIds,
  collectSchemaFields,
  columnHeaders,
  reconcileColumns,
  type SheetColumn,
} from '../core/sheetColumns.js';
import { describeSheetFailure, providerApiError, type SheetDocument, type SheetStore } from '../core/sheetStore.js';
import { normalizeFileName } from '../core/fileName.js';

/** One response embedded in a digest node's output (see services/automation/types.ts DigestResponseSummary). */
interface DigestResponseEntry {
  id: string;
  submittedAt: string;
  data: Record<string, any>;
}

/**
 * `event.data` is a plain `Record<string, any>` — `__digestResponses` reaches this handler via
 * that generic channel with no compile-time guarantee of its shape, so a bare `as
 * DigestResponseEntry[]` cast could let a malformed entry (e.g. a bug upstream in engine.ts's
 * triggerData merge) crash deep inside row-building logic with a cryptic error instead of failing
 * predictably here.
 */
function isValidDigestResponseEntry(entry: unknown): entry is DigestResponseEntry {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    typeof (entry as Record<string, unknown>).id === 'string' &&
    typeof (entry as Record<string, unknown>).submittedAt === 'string' &&
    typeof (entry as Record<string, unknown>).data === 'object' &&
    (entry as Record<string, unknown>).data !== null
  );
}

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const TOKEN_REFRESH_URL = 'https://oauth2.googleapis.com/token';

class SpreadsheetNotFoundError extends Error {
  constructor() { super('Spreadsheet not found (404)'); }
}

/**
 * Refreshes the Google OAuth access token when it is within 5 minutes of expiry.
 * Updates the plugin config in the database with the new token.
 * Returns the refreshed token on success, or null on failure.
 */
const refreshTokenIfNeeded = async (
  pluginId: string,
  config: GoogleSheetsPluginConfig,
  context: Parameters<PluginHandler>[2]
): Promise<GoogleToken | null> => {
  const token = config.googleToken!;
  const expiresAt = new Date(token.expiresAt).getTime();
  const now = Date.now();

  if (expiresAt - now > 300_000) {
    // Token is still valid for more than 5 minutes — no refresh needed
    return token;
  }

  context.logger.info('Google Sheets: refreshing access token', { pluginId });

  try {
    const response = await fetch(TOKEN_REFRESH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: process.env.GOOGLE_CLIENT_ID ?? '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        refresh_token: token.refreshToken,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      context.logger.error('Google Sheets: token refresh failed', {
        status: response.status,
        body,
      });
      return null;
    }

    const refreshData = await response.json() as any;

    const newToken: GoogleToken = {
      accessToken: refreshData.access_token,
      refreshToken: refreshData.refresh_token ?? token.refreshToken,
      expiresAt: new Date(
        Date.now() + (refreshData.expires_in ?? 3600) * 1000
      ).toISOString(),
      email: token.email,
    };

    // Persist the refreshed token back to the plugin config
    await context.updatePluginConfig({ ...config, googleToken: newToken });

    context.logger.info('Google Sheets: token refreshed successfully', { pluginId });
    return newToken;
  } catch (error: any) {
    context.logger.error('Google Sheets: token refresh threw an error', {
      error: error.message,
    });
    return null;
  }
};

/**
 * Builds a headers map with the Bearer token for Google API calls.
 */
const authHeaders = (accessToken: string): Record<string, string> => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
});

/**
 * Creates a new Google Spreadsheet and returns the spreadsheet ID and URL. The Sheets API can only
 * create in My Drive, so a chosen folder is applied by moving the file afterwards (the default
 * worksheet is then always "Sheet1", unlike a Drive-created sheet which follows the user's locale).
 */
const createSpreadsheet = async (
  title: string,
  accessToken: string,
  folderId?: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> => {
  // Checked first so an inaccessible folder fails before a file exists that nothing would track.
  if (folderId) {
    const check = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?fields=id`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!check.ok) {
      throw new Error(`Destination folder is not accessible (${check.status}). Choose the folder again.`);
    }
  }

  const response = await fetch(`${SHEETS_API_BASE}/spreadsheets`, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify({ properties: { title } }),
  });

  if (!response.ok) {
    throw await providerApiError('Failed to create spreadsheet', response);
  }

  const data = await response.json() as any;
  const spreadsheetId: string = data.spreadsheetId;
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

  if (folderId) {
    // Best-effort cleanup: otherwise the retry would leave this sheet untracked in My Drive and create another.
    try {
      await moveToFolder(spreadsheetId, folderId, accessToken);
    } catch (error) {
      await fetch(`${DRIVE_API_BASE}/files/${spreadsheetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => undefined);
      throw error;
    }
  }

  return { spreadsheetId, spreadsheetUrl };
};

const renameSpreadsheet = async (spreadsheetId: string, name: string, accessToken: string): Promise<void> => {
  const response = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(spreadsheetId)}?fields=id`, {
    method: 'PATCH',
    headers: authHeaders(accessToken),
    body: JSON.stringify({ name }),
  });
  if (!response.ok) {
    throw await providerApiError('Failed to rename spreadsheet', response);
  }
};

const moveToFolder = async (fileId: string, folderId: string, accessToken: string): Promise<void> => {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const parentsRes = await fetch(`${DRIVE_API_BASE}/files/${fileId}?fields=parents`, { headers });
  if (!parentsRes.ok) {
    throw await providerApiError('Failed to read spreadsheet location', parentsRes);
  }
  const parents: string[] = ((await parentsRes.json()) as any).parents ?? [];

  const params = new URLSearchParams({ addParents: folderId, fields: 'id' });
  if (parents.length > 0) params.set('removeParents', parents.join(','));
  const moveRes = await fetch(`${DRIVE_API_BASE}/files/${fileId}?${params.toString()}`, {
    method: 'PATCH',
    headers: authHeaders(accessToken),
    body: '{}',
  });
  if (!moveRes.ok) {
    throw await providerApiError('Failed to move spreadsheet into the destination folder', moveRes);
  }
};

/**
 * Writes the header row to Sheet1!A1 using the Sheets values.update endpoint.
 */
const writeHeaderRow = async (
  spreadsheetId: string,
  headers: string[],
  accessToken: string
): Promise<void> => {
  const url = `${SHEETS_API_BASE}/spreadsheets/${spreadsheetId}/values/Sheet1!A1?valueInputOption=RAW`;

  const response = await fetch(url, {
    method: 'PUT',
    headers: authHeaders(accessToken),
    body: JSON.stringify({ values: [headers] }),
  });

  if (response.status === 404) throw new SpreadsheetNotFoundError();

  if (!response.ok) {
    throw await providerApiError('Failed to write header row', response);
  }
};

/**
 * Reads the header row (row 1) of Sheet1, with trailing empty cells dropped.
 */
const readHeaderRow = async (spreadsheetId: string, accessToken: string): Promise<string[]> => {
  const url = `${SHEETS_API_BASE}/spreadsheets/${spreadsheetId}/values/Sheet1!1:1`;

  const response = await fetch(url, { headers: authHeaders(accessToken) });

  if (response.status === 404) throw new SpreadsheetNotFoundError();

  if (!response.ok) {
    throw await providerApiError('Failed to read header row', response);
  }

  const data = await response.json() as any;
  const cells: unknown[] = Array.isArray(data?.values?.[0]) ? data.values[0] : [];
  const header = cells.map((cell) => String(cell ?? ''));
  while (header.length > 0 && header[header.length - 1] === '') header.pop();
  return header;
};

/**
 * Appends one or more data rows to the spreadsheet in a SINGLE API call (the Sheets
 * `values.append` endpoint natively accepts multiple rows in one `values` array — a digest
 * batch of up to 1000 responses (#automations-digest) writes as one request here, not one
 * request per response, avoiding both per-minute write-quota exhaustion and a slow, serially
 * awaited loop). Returns the first written row's number, parsed from the updatedRange in the
 * API response (e.g. "Sheet1!A5:Z20" for a 16-row batch starting at row 5 → 5).
 */
// Keeps a single values.append request comfortably under Google's ~2MB request-body limit for a
// digest batch of up to 5000 rows with wide forms (many fields per row).
const MAX_ROWS_PER_APPEND_REQUEST = 500;

const appendDataRows = async (
  spreadsheetId: string,
  rows: string[][],
  accessToken: string
): Promise<number | undefined> => {
  const url =
    `${SHEETS_API_BASE}/spreadsheets/${spreadsheetId}/values/Sheet1!A1:append` +
    `?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;

  const response = await fetch(url, {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify({ values: rows }),
  });

  if (response.status === 404) throw new SpreadsheetNotFoundError();

  if (!response.ok) {
    throw await providerApiError('Failed to append data row(s)', response);
  }

  const data = await response.json() as any;

  // Parse the first row number from updatedRange, e.g. "Sheet1!A5:Z20" → 5
  const updatedRange: string | undefined = data.updates?.updatedRange;
  if (updatedRange) {
    const match = updatedRange.match(/![A-Z]+(\d+):/);
    if (match) return parseInt(match[1], 10);
  }

  return undefined;
};

/**
 * Resolves a field value from the response data into a human-readable string.
 * Handles select, radio, checkbox, file, and plain scalar values.
 */
const resolveFieldValue = (field: any, rawValue: any): string => {
  if (rawValue === null || rawValue === undefined) return '';

  const fieldType: string =
    (field?.type ?? field?.constructor?.name ?? '').toLowerCase();

  if (fieldType.includes('select') || fieldType.includes('radio')) {
    // options may be an array of { label, value } objects or plain strings
    if (Array.isArray(field?.options) && field.options.length > 0) {
      const found = field.options.find(
        (o: any) => (typeof o === 'object' ? o.value : o) === rawValue
      );
      if (found) return typeof found === 'object' ? found.label : String(found);
    }
    return String(rawValue);
  }

  if (fieldType.includes('checkbox')) {
    if (!Array.isArray(rawValue)) return String(rawValue);
    // Map each selected value to its label when possible
    if (Array.isArray(field?.options) && field.options.length > 0) {
      return rawValue
        .map((val: any) => {
          const opt = field.options.find(
            (o: any) => (typeof o === 'object' ? o.value : o) === val
          );
          return opt ? (typeof opt === 'object' ? opt.label : String(opt)) : String(val);
        })
        .join(', ');
    }
    return rawValue.join(', ');
  }

  // Image choice stores option labels as an array (its type name holds none of the words above)
  if (fieldType.includes('image_choice')) {
    return Array.isArray(rawValue) ? rawValue.join(', ') : String(rawValue);
  }

  if (fieldType.includes('file')) {
    if (Array.isArray(rawValue)) return rawValue.join(', ');
    return String(rawValue);
  }

  // Signature: the stored image's file name (the image itself is in the response files export)
  if (fieldType === 'signature_field') {
    return Array.isArray(rawValue)
      ? rawValue.map((key: any) => String(key).split('/').pop() || String(key)).join(', ')
      : '';
  }

  // Matrix: "Row: Column; Row: Column" with the field's current labels (never "[object Object]")
  if (fieldType === 'matrix_field') {
    return formatMatrixAnswer(normalizeMatrixConfig(field), rawValue);
  }

  // Address is an object of parts, ranking an ordered list: keep both readable and in order
  if (fieldType.includes('address')) return formatAddressValue(rawValue);
  if (fieldType.includes('ranking')) return Array.isArray(rawValue) ? formatRankingValue(rawValue) : String(rawValue);

  return String(rawValue);
};


/** The old Integrations keep their token and file inside the plugin config. */
const createConfigStore = (
  pluginId: string,
  config: GoogleSheetsPluginConfig,
  context: Parameters<PluginHandler>[2]
): SheetStore => {
  let token = config.googleToken!;
  return {
    getAccessToken: async () => {
      const refreshed = await refreshTokenIfNeeded(pluginId, config, context);
      if (refreshed) token = refreshed;
      return refreshed?.accessToken ?? null;
    },
    document: config,
    saveDocument: (changes: SheetDocument) => context.updatePluginConfig({ ...config, googleToken: token, ...changes }),
  };
};

export const googleSheetsHandler: PluginHandler = async (plugin, event, context) => {
  const syncedAt = new Date().toISOString();
  const config = plugin.config as GoogleSheetsPluginConfig;

  // 1. Validate connection
  if (!context.sheetStore && !config.googleToken) {
    context.logger.warn('Google Sheets: plugin not connected to Google', {
      pluginId: plugin.id,
    });
    return {
      success: false,
      error: 'Not connected to Google',
      syncedAt,
    } satisfies GoogleSheetsResult;
  }

  const store = context.sheetStore ?? createConfigStore(plugin.id, config, context);

  try {
    // 2. Refresh token if within 5 minutes of expiry
    const accessToken = await store.getAccessToken();
    if (!accessToken) {
      return {
        success: false,
        error: 'Failed to refresh Google access token',
        syncedAt,
      } satisfies GoogleSheetsResult;
    }

    if (event.type === 'plugin.rename') {
      const name = normalizeFileName(config.spreadsheetName);
      if (!store.document.spreadsheetId || !name) {
        return { success: false, error: 'Nothing to rename', syncedAt } satisfies GoogleSheetsResult;
      }
      await renameSpreadsheet(store.document.spreadsheetId, name, accessToken);
      context.logger.info('Google Sheets: spreadsheet renamed', { pluginId: plugin.id, spreadsheetId: store.document.spreadsheetId });
      return { success: true, spreadsheetId: store.document.spreadsheetId, syncedAt } satisfies GoogleSheetsResult;
    }

    // Fetch the response(s) to build row values. A digest batch (schedule automation with an
    // upstream digest node, #automations-digest) carries zero-to-many responses in
    // event.data.__digestResponses instead of exactly one event.data.responseId.
    // `plugin.provision` only creates/syncs the spreadsheet so its link exists before any response.
    const isProvision = event.type === 'plugin.provision';
    const isBatchEvent = event.type === 'schedule' || event.type === 'automation.backfill';
    const rawDigestResponses =
      isProvision || !isBatchEvent ? undefined : (event.data as Record<string, any>).__digestResponses;
    let digestResponses = Array.isArray(rawDigestResponses)
      ? (rawDigestResponses as unknown[]).filter(isValidDigestResponseEntry)
      : null;
    if (Array.isArray(rawDigestResponses) && digestResponses!.length < rawDigestResponses.length) {
      context.logger.warn('Digest batch contained malformed response entries — they were dropped, not appended', {
        totalEntries: rawDigestResponses.length,
        validEntries: digestResponses!.length,
        formId: event.formId,
      });
    }

    // A digest window can be covered twice (a later step failed and held the watermark), so rows the
    // file already holds are left out.
    if (digestResponses && store.receipts) {
      const unsent = await store.receipts.unsent(digestResponses.map((entry) => entry.id));
      digestResponses = digestResponses.filter((entry) => unsent.has(entry.id));
    }

    let singleResponse: Awaited<ReturnType<typeof context.getResponseById>> | null = null;
    if (!digestResponses && !isProvision) {
      if (!event.data.responseId) {
        return {
          success: false,
          error: 'No responseId in event data',
          syncedAt,
        } satisfies GoogleSheetsResult;
      }

      // Every edit is a new row by design, so only submissions are written once.
      if (event.type !== 'response.edited' && store.receipts) {
        const unsent = await store.receipts.unsent([event.data.responseId]);
        if (!unsent.has(event.data.responseId)) {
          return {
            success: true,
            spreadsheetId: store.document.spreadsheetId,
            alreadyAdded: true,
            syncedAt,
          } satisfies GoogleSheetsResult;
        }
      }

      singleResponse = await context.getResponseById(event.data.responseId);
      if (!singleResponse) {
        return {
          success: false,
          error: `Response not found: ${event.data.responseId}`,
          syncedAt,
        } satisfies GoogleSheetsResult;
      }
    }

    // Response data of every row this call will write.
    const batchResponseData: Record<string, any>[] = isProvision
      ? []
      : digestResponses
        ? digestResponses.map((r) => r.data ?? {})
        : [(singleResponse?.data as Record<string, any>) ?? {}];

    // Column keys for the no-schema fallback: the union of keys across EVERY response in the
    // batch, so an optional field only a later digest response has is not silently dropped.
    const fallbackKeys: string[] = (() => {
      const skipKeys = new Set(['responseId', 'submittedAt']);
      const seen = new Set<string>();
      const keys: string[] = [];
      for (const data of batchResponseData) {
        for (const key of Object.keys(data)) {
          if (skipKeys.has(key) || seen.has(key)) continue;
          seen.add(key);
          keys.push(key);
        }
      }
      return keys;
    })();

    // 3. Auto-create spreadsheet on first ever submission (or recreate if deleted)
    let spreadsheetId = store.document.spreadsheetId;

    const form = await context.getFormById(event.formId);
    const formSchema = form?.formSchema ? deserializeFormSchema(form.formSchema) : null;

    const answeredIds = collectAnsweredIds(batchResponseData);
    const schemaFields = collectSchemaFields(formSchema, fallbackKeys, answeredIds);
    const fieldsById = new Map(schemaFields.map((f) => [f.id, f.field]));
    // Settled before any row is built: rows are laid out strictly by this list.
    let columns: SheetColumn[] = store.document.sheetColumns ?? [];

    const initSpreadsheet = async (): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> => {
      const formTitle = form?.title?.trim() || 'Form Responses';
      // Append a distinguishing suffix so two Google Sheets actions on the same form (e.g. a
      // condition's "Yes" and "No" branches) don't create identically-titled files that are
      // hard to tell apart in Drive. Automation action nodes use a composite
      // `${runId}:${nodeId}` plugin id (see services/automation/engine.ts) — prefer the
      // trailing node-id segment, which stays stable across re-runs, over the whole composite
      // (which would otherwise change every run). Legacy standalone plugins use a plain
      // FormPlugin id with no colon, so this is a no-op there.
      const idParts = plugin.id.split(':');
      const idSuffix = (idParts[idParts.length - 1] || plugin.id).slice(0, 8);
      const sheetTitle = normalizeFileName(config.spreadsheetName) || `${formTitle} — Responses (${idSuffix})`;

      context.logger.info('Google Sheets: creating new spreadsheet', {
        pluginId: plugin.id,
        title: sheetTitle,
      });

      const created = await createSpreadsheet(sheetTitle, accessToken, config.destinationFolder?.id);
      // A recreated spreadsheet keeps the layout already settled for this run so the rows built
      // from it still line up; only a first-ever creation starts from the schema.
      if (columns.length === 0) columns = buildInitialColumns(schemaFields, answeredIds);
      await writeHeaderRow(created.spreadsheetId, columnHeaders(columns), accessToken);

      const file: SheetDocument = {
        spreadsheetId: created.spreadsheetId,
        spreadsheetUrl: created.spreadsheetUrl,
        sheetColumns: columns,
      };
      await store.saveDocument(file, sheetTitle);

      context.logger.info('Google Sheets: spreadsheet created and header row written', {
        pluginId: plugin.id,
        spreadsheetId: created.spreadsheetId,
      });

      return created;
    };

    // Brings an existing spreadsheet's layout in line with the form schema: new fields get a
    // column appended at the right end and the header row is rewritten; existing columns never
    // move. A sheet that predates persisted layouts has its layout recovered from its header row.
    const syncColumnLayout = async (): Promise<void> => {
      let stored: SheetColumn[] | undefined = columns.length > 0 ? columns : undefined;
      let recovered = false;

      if (!stored) {
        const header = await readHeaderRow(spreadsheetId!, accessToken);
        if (header.length > 0) {
          stored = bootstrapColumnsFromHeader(header, schemaFields);
          recovered = true;
        }
      }

      if (!stored) {
        columns = buildInitialColumns(schemaFields, answeredIds);
        await writeHeaderRow(spreadsheetId!, columnHeaders(columns), accessToken);
        await store.saveDocument({ sheetColumns: columns });
        return;
      }

      const reconciled = reconcileColumns(stored, schemaFields, answeredIds);
      columns = reconciled.columns;
      if (reconciled.changed) {
        await writeHeaderRow(spreadsheetId!, columnHeaders(columns), accessToken);
        context.logger.info('Google Sheets: column layout updated', {
          pluginId: plugin.id,
          spreadsheetId,
          columnCount: columns.length,
        });
      }
      if (reconciled.changed || recovered) {
        await store.saveDocument({ sheetColumns: columns });
      }
    };

    if (!spreadsheetId) {
      const created = await initSpreadsheet();
      spreadsheetId = created.spreadsheetId;
    } else {
      try {
        await syncColumnLayout();
      } catch (err) {
        if (!(err instanceof SpreadsheetNotFoundError)) throw err;
        context.logger.warn('Google Sheets: spreadsheet was deleted — recreating', { pluginId: plugin.id });
        const recreated = await initSpreadsheet();
        spreadsheetId = recreated.spreadsheetId;
      }
    }

    if (isProvision) {
      return { success: true, spreadsheetId, syncedAt } satisfies GoogleSheetsResult;
    }

    const resolveValue = (fieldId: string, raw: any): string =>
      resolveFieldValue(fieldsById.get(fieldId), raw);
    const buildRow = (data: Record<string, any>, responseId: string, submittedAt: string): string[] =>
      buildRowFromColumns(columns, data, responseId, submittedAt, resolveValue);

    // Appends row(s), recreating the spreadsheet once (and retrying) if it was deleted out from
    // under this plugin — same recovery the single-response path always had.
    const appendRowsWithRecovery = async (rows: string[][]): Promise<number | undefined> => {
      try {
        return await appendDataRows(spreadsheetId!, rows, accessToken);
      } catch (err) {
        if (err instanceof SpreadsheetNotFoundError) {
          context.logger.warn('Google Sheets: spreadsheet was deleted — recreating', { pluginId: plugin.id });
          const recreated = await initSpreadsheet();
          spreadsheetId = recreated.spreadsheetId;
          return appendDataRows(spreadsheetId, rows, accessToken);
        }
        throw err;
      }
    };

    // A digest batch can carry up to DIGEST_RESPONSE_SAFETY_CEILING (5000) rows — a single
    // values.append request that large risks exceeding Google's ~2MB request-body limit, so
    // large batches are chunked into sequential requests. The digest path only reports a total
    // rowsAppended count, so the per-chunk row numbers aren't needed there; only the first
    // chunk's result is surfaced, matching the single-row path's existing rowNumber semantics.
    //
    // Recreation-on-delete must restart the WHOLE batch, not just the chunk that hit the 404: if
    // the spreadsheet is deleted mid-batch (e.g. after chunk 2 of 5 has already been written) and
    // only the failed chunk were retried against the freshly recreated spreadsheet, chunks 1-2
    // would be silently lost — they were written to the now-gone spreadsheet, and the new one
    // would start from chunk 3 onward. So the per-chunk loop runs OUTSIDE any recovery: a 404
    // anywhere in it aborts the whole loop, the spreadsheet is recreated once, and every chunk is
    // re-appended from the start against the new (empty) spreadsheet.
    const appendAllRowsChunked = async (rows: string[][], responseIds: string[]): Promise<number | undefined> => {
      if (rows.length === 0) return undefined;

      const writeAllChunks = async (): Promise<number | undefined> => {
        let firstRowNumber: number | undefined;
        for (let i = 0; i < rows.length; i += MAX_ROWS_PER_APPEND_REQUEST) {
          const chunk = rows.slice(i, i + MAX_ROWS_PER_APPEND_REQUEST);
          const result = await appendDataRows(spreadsheetId!, chunk, accessToken);
          await store.receipts?.markSent(responseIds.slice(i, i + MAX_ROWS_PER_APPEND_REQUEST));
          if (i === 0) firstRowNumber = result;
        }
        return firstRowNumber;
      };

      try {
        return await writeAllChunks();
      } catch (err) {
        if (err instanceof SpreadsheetNotFoundError) {
          context.logger.warn(
            'Google Sheets: spreadsheet was deleted mid-digest-write — recreating and restarting the full batch',
            { pluginId: plugin.id }
          );
          const recreated = await initSpreadsheet();
          spreadsheetId = recreated.spreadsheetId;
          return writeAllChunks();
        }
        throw err;
      }
    };

    if (digestResponses) {
      const rows = digestResponses.map((digestResponse) =>
        buildRow(digestResponse.data ?? {}, digestResponse.id, digestResponse.submittedAt)
      );
      // Chunked into MAX_ROWS_PER_APPEND_REQUEST-row requests (not one call per response) — a
      // 1000-response digest would otherwise be 1000 sequential HTTP calls, risking the Sheets
      // API's per-minute write quota and a step that never finishes within a reasonable time.
      if (rows.length > 0) await appendAllRowsChunked(rows, digestResponses.map((entry) => entry.id));
      const rowsAppended = rows.length;

      context.logger.info('Google Sheets: digest rows appended', {
        pluginId: plugin.id,
        spreadsheetId,
        rowsAppended,
      });

      return {
        success: true,
        spreadsheetId,
        rowsAppended,
        syncedAt,
      } satisfies GoogleSheetsResult;
    }

    const responseData = (singleResponse!.data as Record<string, any>) ?? {};
    const submittedAt = String(
      responseData.submittedAt ?? (singleResponse as any).createdAt?.toISOString?.() ?? new Date().toISOString()
    );
    const rowValues = buildRow(responseData, event.data.responseId, submittedAt);
    const rowNumber = await appendRowsWithRecovery([rowValues]);
    await store.receipts?.markSent([event.data.responseId]);

    context.logger.info('Google Sheets: row appended', {
      pluginId: plugin.id,
      spreadsheetId,
      rowNumber,
    });

    return {
      success: true,
      spreadsheetId,
      rowNumber,
      syncedAt,
    } satisfies GoogleSheetsResult;
  } catch (error: any) {
    context.logger.error('Google Sheets: unhandled error', {
      pluginId: plugin.id,
      error: error.message,
    });

    return { ...(await describeSheetFailure(error, store)), syncedAt } satisfies GoogleSheetsResult;
  }
};
