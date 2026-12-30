// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the matrix field's pure rules; the MatrixField class itself lives in index.ts.

/**
 * Matrix / Likert field. Rows (statements) and columns (scale points) are `{ id, label }` items.
 * The stored answer is `{ [rowId]: columnId }` (single choice per row), keyed by stable ids rather
 * than labels, so renaming a row or a column never orphans collected answers.
 */
export interface MatrixItem {
  id: string;
  label: string;
}

export type MatrixAnswer = Record<string, string>;

export const MATRIX_MAX_ROWS = 20;
export const MATRIX_MAX_COLUMNS = 10;
export const MATRIX_MIN_ROWS = 1;
export const MATRIX_MIN_COLUMNS = 2;
export const MATRIX_LABEL_MAX_LENGTH = 120;
export const MATRIX_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/** The five-point agreement scale new matrix fields start with. */
export const DEFAULT_MATRIX_COLUMN_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
export const DEFAULT_MATRIX_ROW_LABELS = ['Statement 1', 'Statement 2', 'Statement 3'];

/** A new random id for a builder-added item. Random (not "next number") so a deleted item's old answers never resurface on a new one. */
export const createMatrixItemId = (prefix: 'r' | 'c'): string =>
  `${prefix}${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;

/**
 * Cleans stored or AI/template-supplied rows or columns into valid items. Accepts plain strings
 * (labels only) or `{ id, label }` objects. Deterministic: an item without a usable id gets
 * `${prefix}${position}` so reloading the same data always yields the same ids. Never throws.
 */
export const normalizeMatrixItems = (input: unknown, prefix: 'r' | 'c', max: number): MatrixItem[] => {
  if (!Array.isArray(input)) return [];
  const taken = new Set<string>();
  for (const raw of input) {
    if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string') {
      const id = (raw as { id: string }).id;
      if (MATRIX_ID_PATTERN.test(id)) taken.add(id);
    }
  }
  const used = new Set<string>();
  const items: MatrixItem[] = [];
  input.forEach((raw, index) => {
    if (items.length >= max) return;
    const label =
      typeof raw === 'string'
        ? raw
        : raw && typeof raw === 'object' && typeof (raw as { label?: unknown }).label === 'string'
          ? (raw as { label: string }).label
          : '';
    const text = label.trim().slice(0, MATRIX_LABEL_MAX_LENGTH);
    if (text === '') return;
    let id =
      raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string'
        ? (raw as { id: string }).id
        : '';
    if (!MATRIX_ID_PATTERN.test(id) || used.has(id)) {
      let n = index + 1;
      id = `${prefix}${n}`;
      while (used.has(id) || taken.has(id)) {
        n += 1;
        id = `${prefix}${n}`;
      }
    }
    used.add(id);
    items.push({ id, label: text });
  });
  return items;
};

/**
 * New rows or columns written as plain labels, matched to the existing items: a label that already
 * exists keeps its id, then an unclaimed id at the same position is reused, and only genuinely new
 * items get fresh ids. So renaming or re-adding a row keeps its answers. Items that already carry a
 * valid id (assigned by the AI chat server) keep it.
 */
export const relabelMatrixItems = (existing: unknown, labels: unknown, prefix: 'r' | 'c'): MatrixItem[] => {
  const current = Array.isArray(existing)
    ? existing.filter((item): item is MatrixItem => !!item && typeof (item as { id?: unknown }).id === 'string')
    : [];
  const wanted = (Array.isArray(labels) ? labels : [])
    .map((item) => ({
      id: typeof item === 'string' ? undefined : (item as { id?: unknown } | null)?.id,
      label: typeof item === 'string' ? item : (item as { label?: unknown } | null)?.label,
    }))
    .filter((item): item is { id: unknown; label: string } => typeof item.label === 'string' && item.label.trim() !== '')
    .map(({ id, label }) => ({ id, label: label.trim() }));
  const used = new Set<string>();
  const assigned: Array<string | undefined> = wanted.map(({ id }) => {
    if (typeof id !== 'string' || !MATRIX_ID_PATTERN.test(id) || used.has(id)) return undefined;
    used.add(id);
    return id;
  });
  // A label that already exists keeps its own id, so a later label cannot take it by position
  wanted.forEach(({ label }, index) => {
    if (assigned[index]) return;
    const match = current.find((item) => !used.has(item.id) && String(item.label ?? '').trim().toLowerCase() === label.toLowerCase());
    if (match) {
      assigned[index] = match.id;
      used.add(match.id);
    }
  });
  // A renamed row takes the id at its position, but only if that id is still unclaimed
  wanted.forEach((_, index) => {
    const byIndex = current[index];
    if (!assigned[index] && byIndex && !used.has(byIndex.id)) {
      assigned[index] = byIndex.id;
      used.add(byIndex.id);
    }
  });
  return wanted.map(({ label }, index) => {
    let id = assigned[index];
    if (!id) {
      do id = createMatrixItemId(prefix);
      while (used.has(id));
      used.add(id);
    }
    return { id, label };
  });
};

export interface MatrixConfig {
  rows: MatrixItem[];
  columns: MatrixItem[];
  /** Only enforced when the field is required: every row needs an answer, not just one. */
  requireAllRows: boolean;
}

export const normalizeMatrixConfig = (
  input: { rows?: unknown; columns?: unknown; requireAllRows?: unknown } | null | undefined
): MatrixConfig => ({
  rows: normalizeMatrixItems(input?.rows, 'r', MATRIX_MAX_ROWS),
  columns: normalizeMatrixItems(input?.columns, 'c', MATRIX_MAX_COLUMNS),
  requireAllRows: input?.requireAllRows !== false,
});

/** A plain `{ rowId: columnId }` object of strings (what the widget and the server store). */
export const isMatrixAnswerShape = (value: unknown): value is MatrixAnswer =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.values(value as Record<string, unknown>).every((v) => typeof v === 'string');

/** Keeps only entries whose row and column still exist; anything else is dropped (draft restore, edit pre-fill). */
export const sanitizeMatrixAnswer = (config: MatrixConfig, value: unknown): MatrixAnswer => {
  const result: MatrixAnswer = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  const columnIds = new Set(config.columns.map((c) => c.id));
  const record = value as Record<string, unknown>;
  for (const row of config.rows) {
    const picked = record[row.id];
    if (typeof picked === 'string' && columnIds.has(picked)) result[row.id] = picked;
  }
  return result;
};

export const isMatrixAnswerEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);

/**
 * The one rule set the widget, client validation and server check all use. Returns an error message
 * (a plain-English reason, no label) or null. `partial` skips the required rules (draft data).
 */
export const validateMatrixAnswer = (
  config: MatrixConfig,
  value: unknown,
  { required, partial = false }: { required: boolean; partial?: boolean }
): string | null => {
  if (isMatrixAnswerEmpty(value)) {
    return required && !partial ? 'this field is required' : null;
  }
  if (!isMatrixAnswerShape(value)) return 'an answer for each row is required';
  const record = value as MatrixAnswer;
  const rowIds = new Set(config.rows.map((r) => r.id));
  const columnIds = new Set(config.columns.map((c) => c.id));
  for (const [rowId, columnId] of Object.entries(record)) {
    if (!rowIds.has(rowId)) return 'contains a row that is not available';
    if (!columnIds.has(columnId)) return 'contains a choice that is not available';
  }
  if (required && !partial && config.requireAllRows) {
    const missing = config.rows.find((row) => !record[row.id]);
    if (missing) return `choose an answer for "${missing.label}"`;
  }
  return null;
};

/** `rowId:columnId`, the value of a matrix condition rule or filter ("row X is Y"). Ids never contain ':'. */
export const encodeMatrixPair = (rowId: string, columnId: string): string => `${rowId}:${columnId}`;

export const parseMatrixPair = (value: unknown): { rowId: string; columnId: string } | null => {
  if (typeof value !== 'string') return null;
  const index = value.indexOf(':');
  if (index <= 0 || index === value.length - 1) return null;
  const rowId = value.slice(0, index);
  const columnId = value.slice(index + 1);
  return MATRIX_ID_PATTERN.test(rowId) && MATRIX_ID_PATTERN.test(columnId) ? { rowId, columnId } : null;
};

export interface MatrixAnswerEntry {
  rowId: string;
  row: string;
  columnId: string;
  column: string;
}

/** The answered rows as label pairs, in the field's row order. Unknown rows/columns are skipped. */
export const getMatrixAnswerEntries = (config: MatrixConfig, value: unknown): MatrixAnswerEntry[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  const entries: MatrixAnswerEntry[] = [];
  for (const row of config.rows) {
    const picked = record[row.id];
    const column = typeof picked === 'string' ? config.columns.find((c) => c.id === picked) : undefined;
    if (column) entries.push({ rowId: row.id, row: row.label, columnId: column.id, column: column.label });
  }
  return entries;
};

/** "Row: Column; Row: Column" for one cell of text (email copy, PDF, history, mentions). */
export const formatMatrixAnswer = (config: MatrixConfig, value: unknown, separator = '; '): string =>
  getMatrixAnswerEntries(config, value)
    .map((e) => `${e.row}: ${e.column}`)
    .join(separator);

/** The column label for one row, '' when unanswered (one export column per row). */
export const getMatrixRowAnswerLabel = (config: MatrixConfig, value: unknown, rowId: string): string =>
  getMatrixAnswerEntries(config, value).find((e) => e.rowId === rowId)?.column ?? '';
