// Readable names for the MIME types a file upload field accepts, and the
// short help line a respondent sees before picking a file. A leaf module (no
// imports) so the index barrel can re-export it without a cycle.

const EXACT_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/jpg': 'JPG',
  'image/pjpeg': 'JPG',
  'image/png': 'PNG',
  'image/gif': 'GIF',
  'image/webp': 'WebP',
  'image/svg+xml': 'SVG',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
  'image/bmp': 'BMP',
  'image/tiff': 'TIFF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'Word',
  'application/vnd.ms-excel': 'Excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  'application/vnd.ms-powerpoint': 'PowerPoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'PowerPoint',
  'application/vnd.oasis.opendocument.text': 'ODT',
  'application/vnd.oasis.opendocument.spreadsheet': 'ODS',
  'application/rtf': 'RTF',
  'text/rtf': 'RTF',
  'text/plain': 'Text',
  'text/csv': 'CSV',
  'application/json': 'JSON',
  'application/zip': 'ZIP',
  'application/x-zip-compressed': 'ZIP',
  'video/mp4': 'MP4',
  'video/quicktime': 'MOV',
  'audio/mpeg': 'MP3',
  'audio/wav': 'WAV',
  'audio/x-wav': 'WAV',
};

const WILDCARD_LABELS: Record<string, string> = {
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  text: 'Text files',
  application: 'Documents',
};

/** One MIME type or wildcard ("image/*") as a respondent would name it. */
export function fileTypeLabel(mimeType: string): string {
  const mime = mimeType.trim().toLowerCase();
  const exact = EXACT_LABELS[mime];
  if (exact) return exact;
  const [group, subtype = ''] = mime.split('/');
  if (subtype === '*') {
    return (
      WILDCARD_LABELS[group] ??
      `${group.charAt(0).toUpperCase()}${group.slice(1)} files`
    );
  }
  // An unlisted type: its subtype ("x-7z-compressed" → "7Z") reads better than the full MIME type.
  const short = subtype.replace(/^(x-|vnd\.)/, '').split(/[.+-]/)[0];
  return short ? short.toUpperCase() : mimeType.trim();
}

/** Readable names for a field's accepted types, without repeats (".doc" and ".docx" are both "Word"). */
export function fileTypeLabels(allowedMimeTypes: string[]): string[] {
  const labels: string[] = [];
  for (const mime of allowedMimeTypes) {
    if (!mime.trim()) continue;
    const label = fileTypeLabel(mime);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

/**
 * The help line shown with a file upload field before anything is picked,
 * e.g. "PDF, PNG, JPG · up to 5 MB each · up to 3 files".
 */
export function describeFileUploadLimits(limits: {
  maxFiles: number;
  maxMb: number;
  allowedMimeTypes: string[];
}): string {
  const labels = fileTypeLabels(limits.allowedMimeTypes);
  const types = labels.length > 0 ? labels.join(', ') : 'Any file type';
  if (limits.maxFiles > 1) {
    return `${types} · up to ${limits.maxMb} MB each · up to ${limits.maxFiles} files`;
  }
  return `${types} · up to ${limits.maxMb} MB · 1 file`;
}
