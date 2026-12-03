import ExcelJS from 'exceljs';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { z } from 'zod';
import { FormResponse, FormSchema, FieldType, QuestionGradeResult, formatAddressValue, formatMatrixAnswer, formatRankingValue, formatYesNoValue, getMatrixRowAnswerLabel, normalizeMatrixConfig, resolveLabelForDisplay, type MatrixConfig } from '@dculus/types';
import { hasResponseValue } from '@dculus/utils';
import {
  getPluginTypesWithData,
  getPluginExport,
  pluginTypeFromMetadataKey,
} from '../plugins/core/exportRegistry.js';

// TODO(#289): remove once Story 14 (#303, plugin deprecation) lands. Native
// quiz columns are now built directly below from ResponseGrade / legacy
// metadata, and the quiz-grading key is explicitly excluded from the generic
// plugin-column loop (see LEGACY_QUIZ_METADATA_KEY) — this import no longer
// contributes any export columns. It stays only so other code that still
// expects the quiz plugin type to be registered keeps working until #303
// removes it at the source.
import '../plugins/quiz/index.js';
import { logger } from '../lib/logger.js';
import { neutralizeFormula } from '../lib/spreadsheetSafety.js';

export type ExportFormat = 'excel' | 'csv';

/**
 * Native Quiz (epic #289, Story 12/#301): a response's persisted grade,
 * trimmed to exactly what the export needs. Build this from `ResponseGrade`
 * rows (see `services/quiz/gradingService.getGradesForForm`) keyed by
 * `responseId`.
 */
export interface QuizGradeExportRow {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status: string;
  gradedAt: Date | string | null;
  detail: QuestionGradeResult[];
}

export interface UnifiedExportData {
  formTitle: string;
  responses: FormResponse[];
  formSchema: FormSchema;
  format: ExportFormat;
  /**
   * Optional map of plugin type → plugin config JSON.  When supplied, the
   * export service passes each plugin's stored config to
   * `getColumnsWithConfig()` so plugins can honour user-configured column
   * names (e.g. the quiz plugin's `columnName` setting).
   */
  pluginConfigs?: Record<string, Record<string, any>>;
  /**
   * Only forms that actually capture respondent identity (accessControl or
   * collectRespondentEmail enabled) get a "Respondent Email" column — most
   * forms are anonymous and `response.respondentEmail` is always null there.
   */
  includeRespondentEmail?: boolean;
  /**
   * Native Quiz (epic #289): whether `form.settings.quiz?.enabled` is true.
   * Native gradebook columns are emitted when this is true OR when any
   * response carries a `quizGrades` entry or legacy quiz-grading plugin
   * metadata — see `buildQuizExportPlan`. Absent/false with no quiz data
   * anywhere in the responses means zero quiz columns, byte-identical to a
   * form that never had quiz mode at all.
   */
  quizEnabled?: boolean;
  /** responseId -> persisted ResponseGrade row, for quiz-enabled forms. */
  quizGrades?: Record<string, QuizGradeExportRow>;
  /** Emit one column per graded question, headed by the question label. */
  includeQuizQuestionColumns?: boolean;
}

export interface ExportResult {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

// Response keys are not guaranteed to match the schema, so unknown keys must not widen the sheet
// without bound (one column per distinct key is a DoS vector).
export const MAX_ORPHAN_EXPORT_COLUMNS = 100;
export const MAX_SCHEMALESS_EXPORT_COLUMNS = 500;

// A Yes/No answer is stored as 'yes' | 'no'; the export shows the field's own button labels
const buildYesNoLabelMap = (formSchema: FormSchema): Map<string, { yesLabel?: string; noLabel?: string }> => {
  const labels = new Map<string, { yesLabel?: string; noLabel?: string }>();
  for (const page of formSchema.pages) {
    for (const field of page.fields) {
      if (field.type === FieldType.YES_NO_FIELD && !labels.has(field.id)) {
        labels.set(field.id, field as { yesLabel?: string; noLabel?: string });
      }
    }
  }
  return labels;
};

// A matrix answer is `{ rowId: columnId }`; the export gets one column per row holding the chosen column's label
const buildMatrixConfigMap = (formSchema: FormSchema): Map<string, MatrixConfig> => {
  const configs = new Map<string, MatrixConfig>();
  for (const page of formSchema.pages) {
    for (const field of page.fields) {
      if (field.type === FieldType.MATRIX_FIELD && !configs.has(field.id)) {
        configs.set(field.id, normalizeMatrixConfig(field as { rows?: unknown; columns?: unknown }));
      }
    }
  }
  return configs;
};

interface ExportFieldColumn {
  fieldId: string;
  header: string;
  /** Set for a matrix row's column. */
  matrixRowId?: string;
}

const buildFieldColumns = (
  orderedFieldIds: string[],
  fieldInfo: Record<string, string>,
  matrixConfigs: Map<string, MatrixConfig>
): ExportFieldColumn[] =>
  orderedFieldIds.flatMap((fieldId): ExportFieldColumn[] => {
    const config = matrixConfigs.get(fieldId);
    if (!config || config.rows.length === 0) return [{ fieldId, header: fieldInfo[fieldId] }];
    return config.rows.map((row) => ({ fieldId, header: `${fieldInfo[fieldId]} - ${row.label}`, matrixRowId: row.id }));
  });

// A signature is a stored image key: the cell names the file (the image itself is in the files ZIP export)
const formatSignatureCell = (value: unknown): string =>
  Array.isArray(value)
    ? value.map((key) => String(key).split('/').pop() || String(key)).join('; ')
    : '';

const buildFieldTypeMap = (formSchema: FormSchema): Map<string, FieldType> => {
  const types = new Map<string, FieldType>();
  for (const page of formSchema.pages) {
    for (const field of page.fields) {
      if (!types.has(field.id)) types.set(field.id, field.type);
    }
  }
  return types;
};

// Helper function to format values based on field type
const formatFieldValue = (
  value: any,
  fieldType?: FieldType,
  format: ExportFormat = 'excel',
  yesNoLabels?: { yesLabel?: string; noLabel?: string }
): string => {
  if (value === null || value === undefined) return '';

  if (fieldType === FieldType.SIGNATURE_FIELD) {
    const cell = formatSignatureCell(value);
    return format === 'csv' ? escapeCsvCell(neutralizeFormula(cell)) : cell;
  }

  // An address is an object of parts: one cell, the parts joined on one line in display order
  if (fieldType === FieldType.ADDRESS_FIELD) {
    const line = formatAddressValue(value);
    return format === 'csv' ? escapeCsvCell(neutralizeFormula(line)) : line;
  }

  // A matrix answer is an object (formatColumnCell writes its per-row columns); never "[object Object]"
  if (fieldType === FieldType.MATRIX_FIELD || (typeof value === 'object' && !Array.isArray(value))) return '';

  // A ranking keeps its order: "A > B > C" in one cell
  if (fieldType === FieldType.RANKING_FIELD && Array.isArray(value)) {
    const ranking = formatRankingValue(value);
    return format === 'csv' ? escapeCsvCell(neutralizeFormula(ranking)) : ranking;
  }

  // Handle arrays (checkboxes, multi-select)
  if (Array.isArray(value)) {
    return format === 'csv'
      ? escapeCsvCell(neutralizeFormula(value.join('; ')))
      : value.join(', ');
  }

  // Convert to string
  let stringValue = String(value);
  let isTrustedPhone = false;

  // Handle specific field types
  if (fieldType) {
    switch (fieldType) {
      case FieldType.DATE_FIELD: {
        const str = String(value ?? '');
        if (!str) { stringValue = ''; break; }
        // YYYY-MM-DD string — parse as local date to avoid UTC day shift
        if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
          const [y, m, d] = str.substring(0, 10).split('-').map(Number);
          const date = new Date(y, m - 1, d);
          stringValue = date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        } else {
          // Legacy: epoch-ms numeric string
          const timestamp = parseInt(str, 10);
          const date = new Date(timestamp);
          stringValue = isNaN(date.getTime()) ? str : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
        break;
      }
      case FieldType.FILE_UPLOAD_FIELD: {
        // Values are arrays of R2 keys — export as comma-separated filenames
        if (Array.isArray(value)) {
          stringValue = value
            .map((key: string) => String(key).split('/').pop() || key)
            .join(format === 'csv' ? '; ' : ', ');
        }
        break;
      }
      case FieldType.PHONE_NUMBER_FIELD: {
        // Values are stored as a plain E.164 string — export in spaced
        // international format; fall back to the raw value if unparseable.
        const parsed = parsePhoneNumberFromString(stringValue);
        if (parsed) {
          stringValue = parsed.formatInternational();
          isTrustedPhone = true;
        }
        break;
      }
      case FieldType.YES_NO_FIELD:
        // The label the respondent saw; an unknown stored value is exported as is
        stringValue = formatYesNoValue(value, yesNoLabels) || stringValue;
        break;
      default:
        // Use the string value as is
        break;
    }
  }

  // CSV-specific escaping
  if (format === 'csv') {
    // A parsed phone number is a trusted "+CC ..." string, not respondent text.
    if (!isTrustedPhone) stringValue = neutralizeFormula(stringValue);
    if (
      stringValue.includes('"') ||
      stringValue.includes(',') ||
      stringValue.includes('\n') ||
      stringValue.includes('\r')
    ) {
      stringValue = '"' + stringValue.replace(/"/g, '""') + '"';
    }
  }

  return stringValue;
};

// One cell of a field column; a matrix row's column shows the chosen scale label
const formatColumnCell = (
  column: ExportFieldColumn,
  value: unknown,
  fieldTypes: Map<string, FieldType>,
  yesNoLabels: Map<string, { yesLabel?: string; noLabel?: string }>,
  matrixConfigs: Map<string, MatrixConfig>,
  format: ExportFormat
): string => {
  const config = matrixConfigs.get(column.fieldId);
  if (config && column.matrixRowId) {
    const label = getMatrixRowAnswerLabel(config, value, column.matrixRowId);
    return format === 'csv' ? escapeCsvCell(neutralizeFormula(label)) : label;
  }
  if (config) {
    // A matrix with no rows has no per-row columns: one cell of "Row: Column; ..."
    const text = formatMatrixAnswer(config, value);
    return format === 'csv' ? escapeCsvCell(neutralizeFormula(text)) : text;
  }
  return formatFieldValue(value, fieldTypes.get(column.fieldId), format, yesNoLabels.get(column.fieldId));
};

// Quotes a CSV cell per RFC 4180 without altering its content.
const escapeCsvCell = (fieldName: string): string => {
  if (
    fieldName.includes('"') ||
    fieldName.includes(',') ||
    fieldName.includes('\n') ||
    fieldName.includes('\r')
  ) {
    return '"' + fieldName.replace(/"/g, '""') + '"';
  }
  return fieldName;
};

// Escapes untrusted CSV text (headers, labels, tags, emails, plugin values): neutralizes spreadsheet
// formula triggers, then quotes.
const escapeCsvFieldName = (fieldName: string): string =>
  escapeCsvCell(neutralizeFormula(fieldName));

// ---------------------------------------------------------------------------
// Native Quiz gradebook columns (epic #289, Story 12/#301)
// ---------------------------------------------------------------------------

// The quiz-grading plugin stored its metadata under this bare key, or
// `${LEGACY_QUIZ_METADATA_KEY}:${pluginId}` for instance-scoped configs (see
// apps/backend/src/plugins/quiz/types.ts). Excluded from the generic
// plugin-column loop below so legacy data never produces a second set of
// quiz columns alongside the native ones.
const LEGACY_QUIZ_METADATA_KEY = 'quiz-grading';

const isLegacyQuizMetadataKey = (key: string): boolean =>
  key === LEGACY_QUIZ_METADATA_KEY || key.startsWith(`${LEGACY_QUIZ_METADATA_KEY}:`);

const hasLegacyQuizMetadata = (responses: FormResponse[]): boolean =>
  responses.some(
    (r) => r.metadata && Object.keys(r.metadata).some(isLegacyQuizMetadataKey)
  );

interface NormalizedQuizQuestion {
  fieldId: string;
  label: string;
  pointsAwarded: number;
  pointValue: number;
}

interface NormalizedQuizGrade {
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status: string;
  gradedAt: Date | string | null;
  questions: NormalizedQuizQuestion[];
}

const normalizeNativeGrade = (row: QuizGradeExportRow): NormalizedQuizGrade => ({
  score: row.score,
  maxScore: row.maxScore,
  percentage: row.percentage,
  passed: row.passed,
  status: row.status,
  gradedAt: row.gradedAt,
  questions: (row.detail ?? []).map((q) => ({
    fieldId: q.fieldId,
    label: q.fieldLabel,
    pointsAwarded: q.pointsAwarded,
    pointValue: q.pointValue,
  })),
});

// Legacy plugin metadata (QuizGradingMetadata, @dculus/types) is untrusted
// persisted JSON — validate it with Zod rather than trusting an `any` cast.
// Invalid/missing fields fall back to safe defaults instead of throwing, the
// same "drop, don't crash" posture as sanitizeFieldGrading in @dculus/types.
const legacyQuizFieldResultSchema = z.object({
  fieldId: z.string(),
  fieldLabel: z.string().optional(),
  marksAwarded: z.number().default(0),
  maxMarks: z.number().default(0),
});

const legacyQuizMetadataSchema = z.object({
  quizScore: z.number().default(0),
  totalMarks: z.number().default(0),
  percentage: z.number().default(0),
  passThreshold: z.number().default(60),
  gradedAt: z.union([z.string(), z.date()]).nullish(),
  gradedBy: z.enum(['plugin', 'manual']).optional(),
  fieldResults: z.array(legacyQuizFieldResultSchema).default([]),
});

// Legacy plugin metadata predates ResponseGrade and uses a different
// shape/status vocabulary — map it onto the same fields the native path
// produces so a single set of columns covers both. 'plugin' grading was
// always fully automatic; 'manual' meant a human had entered the score,
// closest today to REVIEWED.
const normalizeLegacyQuizMetadata = (raw: unknown): NormalizedQuizGrade => {
  const parsed = legacyQuizMetadataSchema.safeParse(raw);
  const data = parsed.success ? parsed.data : legacyQuizMetadataSchema.parse({});
  return {
    score: data.quizScore,
    maxScore: data.totalMarks,
    percentage: data.percentage,
    passed: data.percentage >= data.passThreshold,
    status: data.gradedBy === 'manual' ? 'REVIEWED' : 'AUTO_GRADED',
    gradedAt: data.gradedAt ?? null,
    questions: data.fieldResults.map((fr) => ({
      fieldId: fr.fieldId,
      label: fr.fieldLabel || fr.fieldId,
      pointsAwarded: fr.marksAwarded,
      pointValue: fr.maxMarks,
    })),
  };
};

/**
 * Resolve the single grade a response should be exported with. A
 * ResponseGrade row always wins over legacy metadata — once a response has
 * a native grade it owns the export row, and the two are never combined.
 */
const resolveQuizGrade = (
  response: FormResponse,
  quizGrades: Record<string, QuizGradeExportRow>
): NormalizedQuizGrade | null => {
  const native = quizGrades[response.id];
  if (native) return normalizeNativeGrade(native);

  const metadata = response.metadata;
  if (!metadata) return null;
  const legacyKey = Object.keys(metadata).filter(isLegacyQuizMetadataKey).sort()[0];
  if (!legacyKey || !metadata[legacyKey]) return null;
  return normalizeLegacyQuizMetadata(metadata[legacyKey]);
};

const QUIZ_BASE_HEADERS = [
  'Score',
  'Max Score',
  'Percentage',
  'Result',
  'Grading Status',
  'Graded At',
];

const formatQuizGradedAt = (value: Date | string | null): string => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};

const quizBaseValues = (grade: NormalizedQuizGrade | null): string[] => {
  if (!grade) return QUIZ_BASE_HEADERS.map(() => '');
  return [
    `${grade.score}/${grade.maxScore}`,
    `${grade.maxScore}`,
    `${grade.percentage.toFixed(1)}%`,
    grade.passed ? 'Pass' : 'Fail',
    grade.status,
    formatQuizGradedAt(grade.gradedAt),
  ];
};

/** Disambiguates repeated question labels: first occurrence unchanged, then " (2)", " (3)", ... */
const dedupeLabel = (label: string, seen: Map<string, number>): string => {
  const count = (seen.get(label) ?? 0) + 1;
  seen.set(label, count);
  return count === 1 ? label : `${label} (${count})`;
};

/**
 * Stable per-question column order: schema field order first (so re-running
 * an export keeps columns in place as new responses arrive), then any
 * graded fieldId the schema doesn't know about (deleted fields, or legacy
 * plugin data for a field that's since been removed).
 */
const buildQuizQuestionColumns = (
  formSchema: FormSchema,
  grades: NormalizedQuizGrade[]
): Array<{ fieldId: string; header: string }> => {
  const ordered: Array<{ fieldId: string; label: string }> = [];
  const seenIds = new Set<string>();

  formSchema.pages.forEach((page) => {
    page.fields.forEach((field) => {
      const grading = (field as any).grading;
      if (grading && field.id && 'label' in field && (field as any).label) {
        ordered.push({ fieldId: field.id, label: resolveLabelForDisplay((field as any).label, formSchema) });
        seenIds.add(field.id);
      }
    });
  });

  // Fields the schema doesn't know about (deleted fields, or legacy data for
  // a field that's since been removed) — sorted by fieldId so their column
  // order is deterministic regardless of response/grade iteration order,
  // which changes between a full export and a filtered/selected one.
  const unknown: Array<{ fieldId: string; label: string }> = [];
  grades.forEach((grade) => {
    grade.questions.forEach((q) => {
      if (!seenIds.has(q.fieldId)) {
        unknown.push({ fieldId: q.fieldId, label: q.label });
        seenIds.add(q.fieldId);
      }
    });
  });
  unknown.sort((a, b) => a.fieldId.localeCompare(b.fieldId));
  ordered.push(...unknown);

  const seenLabels = new Map<string, number>();
  return ordered.map(({ fieldId, label }) => ({
    fieldId,
    header: dedupeLabel(label, seenLabels),
  }));
};

const quizQuestionValues = (
  grade: NormalizedQuizGrade | null,
  columns: Array<{ fieldId: string }>
): string[] => {
  if (!grade) return columns.map(() => '');
  // Indexed once per response rather than re-scanning `questions` for every
  // column — matters once a quiz has many graded questions and exports can
  // run to tens of thousands of responses.
  const byFieldId = new Map(grade.questions.map((q) => [q.fieldId, q]));
  return columns.map(({ fieldId }) => {
    const q = byFieldId.get(fieldId);
    return q ? `${q.pointsAwarded}/${q.pointValue}` : '';
  });
};

interface QuizExportPlan {
  emit: boolean;
  headers: string[];
  questionColumns: Array<{ fieldId: string; header: string }>;
  gradesByResponseId: Map<string, NormalizedQuizGrade | null>;
}

/**
 * Decides whether this export gets native quiz columns at all, and if so
 * builds the header list and a per-response lookup of the normalized grade
 * to render. Emission is gated on `quizEnabled` OR the presence of actual
 * quiz data (native or legacy) in the given responses, so a plugin-graded
 * form keeps exporting its (now-native-shaped) columns even if
 * `form.settings.quiz` was never turned on.
 */
const buildQuizExportPlan = (
  formSchema: FormSchema,
  responses: FormResponse[],
  data: Pick<UnifiedExportData, 'quizEnabled' | 'quizGrades' | 'includeQuizQuestionColumns'>
): QuizExportPlan => {
  const quizGrades = data.quizGrades ?? {};
  const emit =
    !!data.quizEnabled || Object.keys(quizGrades).length > 0 || hasLegacyQuizMetadata(responses);

  if (!emit) {
    return { emit: false, headers: [], questionColumns: [], gradesByResponseId: new Map() };
  }

  const gradesByResponseId = new Map<string, NormalizedQuizGrade | null>();
  responses.forEach((r) => gradesByResponseId.set(r.id, resolveQuizGrade(r, quizGrades)));

  const questionColumns = data.includeQuizQuestionColumns
    ? buildQuizQuestionColumns(
        formSchema,
        Array.from(gradesByResponseId.values()).filter(
          (g): g is NormalizedQuizGrade => !!g
        )
      )
    : [];

  return {
    emit: true,
    headers: [...QUIZ_BASE_HEADERS, ...questionColumns.map((c) => c.header)],
    questionColumns,
    gradesByResponseId,
  };
};

const quizRowValues = (plan: QuizExportPlan, responseId: string): string[] => {
  const grade = plan.gradesByResponseId.get(responseId) ?? null;
  return [...quizBaseValues(grade), ...quizQuestionValues(grade, plan.questionColumns)];
};

// Extract field information from responses or schema
const extractFieldInfo = (
  formSchema: FormSchema,
  responses: FormResponse[]
): { fieldInfo: Record<string, string>; orderedFieldIds: string[] } => {
  const fieldInfo: Record<string, string> = {};
  let orderedFieldIds: string[] = [];

  if (formSchema.pages.length === 0 && responses.length > 0) {
    logger.info(
      'Unified Export - Form schema is empty, extracting field info from response data...'
    );

    // Get all unique field IDs from all responses
    const allFieldIds = new Set<string>();
    responses.forEach((response) => {
      Object.keys(response.data).forEach((fieldId) => {
        allFieldIds.add(fieldId);
      });
    });

    // Convert to array and sort for consistent column order
    orderedFieldIds = Array.from(allFieldIds).sort();
    if (orderedFieldIds.length > MAX_SCHEMALESS_EXPORT_COLUMNS) {
      logger.warn(
        `Unified Export - ${orderedFieldIds.length} distinct response keys; exporting the first ${MAX_SCHEMALESS_EXPORT_COLUMNS}`
      );
      orderedFieldIds = orderedFieldIds.slice(0, MAX_SCHEMALESS_EXPORT_COLUMNS);
    }

    // Create a mapping of field ID to a human-readable label
    orderedFieldIds.forEach((fieldId) => {
      let label = fieldId;
      if (fieldId.includes('field-')) {
        const parts = fieldId.split('-');
        if (parts.length > 2) {
          label = `Field ${parts[2]}`;
        } else {
          label = `Field ${fieldId.slice(0, 8)}`;
        }
      } else if (fieldId.length > 20) {
        label = `Field ${fieldId.slice(0, 8)}`;
      }
      fieldInfo[fieldId] = label;
    });

    logger.info(
      'Unified Export - Extracted field info:',
      Object.keys(fieldInfo).length,
      'fields'
    );
  } else {
    // Column order: active fields (schema order), then soft-deleted fields,
    // then orphan ids (in response data but absent from the schema). Deleted
    // and orphan columns are only kept when an exported response answered them.
    const answeredIds = new Set<string>();
    responses.forEach((response) => {
      Object.entries(response.data).forEach(([id, value]) => {
        if (hasResponseValue(value)) answeredIds.add(id);
      });
    });

    const knownIds = new Set<string>();
    const deletedIds: string[] = [];
    formSchema.pages.forEach((page) => {
      page.fields.forEach((field) => {
        if (field.type && field.id && 'label' in field && (field as any).label) {
          knownIds.add(field.id);
          // A label quoting another answer ({{fieldId}}) reads "Thanks [Full name]!" in a header
          const label = resolveLabelForDisplay((field as any).label, formSchema);
          if (!field.deleted) {
            fieldInfo[field.id] = label;
            orderedFieldIds.push(field.id);
          } else if (answeredIds.has(field.id)) {
            fieldInfo[field.id] = `${label} (deleted)`;
            deletedIds.push(field.id);
          }
        }
      });
    });

    // Sorted so a filtered export orders orphan columns the same as a full one.
    const allOrphanIds = Array.from(answeredIds)
      .filter((id) => !knownIds.has(id))
      .sort();
    if (allOrphanIds.length > MAX_ORPHAN_EXPORT_COLUMNS) {
      logger.warn(
        `Unified Export - ${allOrphanIds.length} unknown response keys; exporting the first ${MAX_ORPHAN_EXPORT_COLUMNS}`
      );
    }
    const orphanIds = allOrphanIds.slice(0, MAX_ORPHAN_EXPORT_COLUMNS);
    orphanIds.forEach((id) => {
      fieldInfo[id] = 'Unknown field (deleted)';
    });

    orderedFieldIds.push(...deletedIds, ...orphanIds);
  }

  return { fieldInfo, orderedFieldIds };
};

// Generate CSV content
const generateCsvContent = (data: UnifiedExportData): string => {
  const { responses, formSchema, pluginConfigs = {}, includeRespondentEmail } = data;
  const { fieldInfo, orderedFieldIds } = extractFieldInfo(
    formSchema,
    responses
  );
  const fieldTypes = buildFieldTypeMap(formSchema);
  const yesNoLabels = buildYesNoLabelMap(formSchema);
  const matrixConfigs = buildMatrixConfigMap(formSchema);
  const fieldColumns = buildFieldColumns(orderedFieldIds, fieldInfo, matrixConfigs);

  const quizPlan = buildQuizExportPlan(formSchema, responses, data);

  // Get plugin types that have data in any response — quiz-grading is
  // handled natively above (quizPlan) and excluded here so it never
  // produces a second set of quiz columns.
  const activePluginTypes = getPluginTypesWithData(responses).filter(
    (key) => pluginTypeFromMetadataKey(key) !== LEGACY_QUIZ_METADATA_KEY
  );

  // Build CSV header
  const headers = ['Response ID', 'Submitted At', 'Tags'];
  if (includeRespondentEmail) headers.push('Respondent Email');
  quizPlan.headers.forEach((h) => headers.push(escapeCsvFieldName(h)));

  // Add plugin columns — use getColumnsWithConfig when available and config is present
  // activePluginTypes is now a list of metadata keys (e.g. 'quiz-grading:pluginId')
  activePluginTypes.forEach((metadataKey) => {
    const pluginType = pluginTypeFromMetadataKey(metadataKey);
    const pluginExport = getPluginExport(pluginType);
    if (pluginExport) {
      const config = pluginConfigs[metadataKey];
      const pluginColumns =
        config && pluginExport.getColumnsWithConfig
          ? pluginExport.getColumnsWithConfig(config)
          : pluginExport.getColumns();
      pluginColumns.forEach((col) => headers.push(escapeCsvFieldName(col)));
    }
  });

  // Add form field columns
  fieldColumns.forEach((column) => {
    headers.push(escapeCsvFieldName(column.header));
  });

  // P1-11: Accumulate rows in an array and join once at the end.
  // The previous pattern used string concatenation inside a loop which
  // caused O(n²) memory allocation behaviour at large response counts
  // because every `csvContent += ...` copies the entire accumulated string.
  const rows: string[] = [headers.join(',')];

  // Add data rows
  responses.forEach((response) => {
    const row: string[] = [];

    // Add basic fields
    row.push(escapeCsvCell(response.id));
    row.push(
      escapeCsvFieldName(
        new Date(
          typeof response.submittedAt === 'string'
            ? parseInt(response.submittedAt, 10)
            : response.submittedAt
        ).toLocaleString('en-US', {
          timeZone: 'UTC',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      )
    );
    row.push(escapeCsvFieldName((response.tags ?? []).map((t) => t.name).join(', ')));
    if (includeRespondentEmail) row.push(escapeCsvFieldName(response.respondentEmail || ''));

    if (quizPlan.emit) {
      quizRowValues(quizPlan, response.id).forEach((value) => {
        row.push(escapeCsvFieldName(value));
      });
    }

    // Add plugin data
    activePluginTypes.forEach((metadataKey) => {
      const pluginType = pluginTypeFromMetadataKey(metadataKey);
      const pluginExport = getPluginExport(pluginType);
      if (pluginExport) {
        const pluginMetadata = response.metadata?.[metadataKey];
        const values = pluginExport.getValues(pluginMetadata);
        values.forEach((value) => {
          row.push(
            escapeCsvFieldName(
              value !== null && value !== undefined ? String(value) : ''
            )
          );
        });
      }
    });

    // Add form field data in consistent order
    fieldColumns.forEach((column) => {
      row.push(formatColumnCell(column, response.data[column.fieldId], fieldTypes, yesNoLabels, matrixConfigs, 'csv'));
    });

    rows.push(row.join(','));
  });

  // Calculate plugin column count for logging
  const pluginColumnCount = activePluginTypes.reduce((count, metadataKey) => {
    const pluginExport = getPluginExport(pluginTypeFromMetadataKey(metadataKey));
    if (!pluginExport) return count;
    const config = pluginConfigs[metadataKey];
    const cols =
      config && pluginExport.getColumnsWithConfig
        ? pluginExport.getColumnsWithConfig(config)
        : pluginExport.getColumns();
    return count + cols.length;
  }, 0);

  logger.info(
    `Unified Export - Generated CSV with ${responses.length} rows and ${headers.length} columns (${pluginColumnCount} plugin columns, ${quizPlan.headers.length} quiz columns)`
  );
  return rows.join('\n');
};

// Generate Excel content using exceljs
const generateExcelContent = async (
  data: UnifiedExportData
): Promise<Buffer> => {
  const { responses, formSchema, pluginConfigs = {}, includeRespondentEmail } = data;
  const { fieldInfo, orderedFieldIds } = extractFieldInfo(
    formSchema,
    responses
  );
  const fieldTypes = buildFieldTypeMap(formSchema);
  const yesNoLabels = buildYesNoLabelMap(formSchema);
  const matrixConfigs = buildMatrixConfigMap(formSchema);
  const fieldColumns = buildFieldColumns(orderedFieldIds, fieldInfo, matrixConfigs);

  const quizPlan = buildQuizExportPlan(formSchema, responses, data);

  // Get plugin types that have data in any response — quiz-grading is
  // handled natively above (quizPlan) and excluded here so it never
  // produces a second set of quiz columns.
  const activePluginTypes = getPluginTypesWithData(responses).filter(
    (key) => pluginTypeFromMetadataKey(key) !== LEGACY_QUIZ_METADATA_KEY
  );

  // Create workbook and worksheet
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Responses');

  // Build headers
  const headers = ['Response ID', 'Submitted At', 'Tags'];
  if (includeRespondentEmail) headers.push('Respondent Email');
  headers.push(...quizPlan.headers);

  // Add plugin columns to headers — use getColumnsWithConfig when available and config is present
  activePluginTypes.forEach((metadataKey) => {
    const pluginType = pluginTypeFromMetadataKey(metadataKey);
    const pluginExport = getPluginExport(pluginType);
    if (pluginExport) {
      const config = pluginConfigs[metadataKey];
      const cols =
        config && pluginExport.getColumnsWithConfig
          ? pluginExport.getColumnsWithConfig(config)
          : pluginExport.getColumns();
      headers.push(...cols);
    }
  });

  // Add form field columns
  fieldColumns.forEach((column) => {
    headers.push(column.header);
  });

  // Add header row with styling
  const headerRow = worksheet.addRow(headers);
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE0E0E0' },
    };
  });

  // Add data rows
  responses.forEach((response: FormResponse) => {
    const rowData: any[] = [];

    // Add basic fields
    rowData.push(response.id);
    rowData.push(
      new Date(
        typeof response.submittedAt === 'string'
          ? parseInt(response.submittedAt, 10)
          : response.submittedAt
      ).toLocaleString('en-US', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    );
    rowData.push((response.tags ?? []).map((t) => t.name).join(', '));
    if (includeRespondentEmail) rowData.push(response.respondentEmail || '');

    if (quizPlan.emit) {
      rowData.push(...quizRowValues(quizPlan, response.id));
    }

    // Add plugin data
    activePluginTypes.forEach((metadataKey) => {
      const pluginType = pluginTypeFromMetadataKey(metadataKey);
      const pluginExport = getPluginExport(pluginType);
      if (pluginExport) {
        const pluginMetadata = response.metadata?.[metadataKey];
        const values = pluginExport.getValues(pluginMetadata);
        values.forEach((value) => {
          rowData.push(
            value !== null && value !== undefined ? String(value) : ''
          );
        });
      }
    });

    // Add form field data in consistent order
    fieldColumns.forEach((column) => {
      rowData.push(formatColumnCell(column, response.data[column.fieldId], fieldTypes, yesNoLabels, matrixConfigs, 'excel') || '');
    });

    worksheet.addRow(rowData);
  });

  // Auto-size columns based on content
  worksheet.columns.forEach((column, _index) => {
    let maxWidth = 10; // minimum width
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const cellValue = cell.value?.toString() || '';
      maxWidth = Math.max(maxWidth, Math.min(cellValue.length + 2, 50)); // max width 50
    });
    column.width = maxWidth;
  });

  // Calculate total columns (basic + plugin + form fields)
  const pluginColumnCount = activePluginTypes.reduce((count, metadataKey) => {
    const pluginExport = getPluginExport(pluginTypeFromMetadataKey(metadataKey));
    if (!pluginExport) return count;
    const config = pluginConfigs[metadataKey];
    const cols =
      config && pluginExport.getColumnsWithConfig
        ? pluginExport.getColumnsWithConfig(config)
        : pluginExport.getColumns();
    return count + cols.length;
  }, 0);
  logger.info(
    `Unified Export - Generated Excel with ${responses.length} rows and ${headers.length} columns (${pluginColumnCount} plugin columns, ${quizPlan.headers.length} quiz columns)`
  );

  // Generate buffer
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};

/**
 * Generate export file (Excel or CSV) from form responses
 */
export async function generateExportFile(
  data: UnifiedExportData
): Promise<ExportResult> {
  const { formTitle, format } = data;

  logger.info(
    `Unified Export - Generating ${format.toUpperCase()} export for form: ${formTitle}`
  );
  logger.info(
    `Unified Export - Form schema pages: ${data.formSchema.pages.length}`
  );
  logger.info(`Unified Export - Total responses: ${data.responses.length}`);

  let buffer: Buffer;
  let filename: string;
  let contentType: string;

  if (format === 'excel') {
    buffer = await generateExcelContent(data);
    filename = generateExcelFilename(formTitle);
    contentType =
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else {
    const csvContent = generateCsvContent(data);
    buffer = Buffer.from(csvContent, 'utf-8');
    filename = generateCsvFilename(formTitle);
    contentType = 'text/csv';
  }

  logger.info(
    `Unified Export - Generated ${format.toUpperCase()} file, size: ${buffer.length} bytes`
  );

  return {
    buffer,
    filename,
    contentType,
  };
}

/**
 * Generate filename for Excel export
 */
export function generateExcelFilename(formTitle: string): string {
  const sanitizedTitle = formTitle.replace(/[^a-zA-Z0-9]/g, '_');
  const timestamp = new Date().toISOString().split('T')[0];
  return `${sanitizedTitle}_responses_${timestamp}.xlsx`;
}

/**
 * Generate filename for CSV export
 */
export function generateCsvFilename(formTitle: string): string {
  const sanitizedTitle = formTitle.replace(/[^a-zA-Z0-9]/g, '_');
  const timestamp = new Date().toISOString().split('T')[0];
  return `${sanitizedTitle}_responses_${timestamp}.csv`;
}
