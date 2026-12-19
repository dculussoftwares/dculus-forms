const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function isEmptyAnswer(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function toSortableNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toSortableTime(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value.trim())) return null;
  const t = Date.parse(value.trim());
  return Number.isNaN(t) ? null : t;
}

/**
 * Compares two stored answers for a form-field sort. Numbers compare numerically, ISO dates
 * chronologically and everything else locale-aware (numeric collation, case-insensitive).
 * Empty answers always sort last, whichever the direction.
 */
export function compareAnswerValues(a: unknown, b: unknown, order: 'asc' | 'desc'): number {
  const aEmpty = isEmptyAnswer(a);
  const bEmpty = isEmptyAnswer(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  let comparison: number;
  const aNum = toSortableNumber(a);
  const bNum = toSortableNumber(b);
  if (aNum !== null && bNum !== null) {
    comparison = aNum - bNum;
  } else {
    const aTime = toSortableTime(a);
    const bTime = toSortableTime(b);
    if (aTime !== null && bTime !== null) {
      comparison = aTime - bTime;
    } else {
      const aStr = Array.isArray(a) ? a.join(', ') : typeof a === 'object' ? JSON.stringify(a) : String(a);
      const bStr = Array.isArray(b) ? b.join(', ') : typeof b === 'object' ? JSON.stringify(b) : String(b);
      comparison = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
    }
  }
  return order === 'asc' ? comparison : -comparison;
}

