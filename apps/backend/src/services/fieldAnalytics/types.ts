/**
 * Field Analytics Type Definitions
 *
 * Common types and interfaces used across field analytics services.
 */

import { FieldType } from '@dculus/types';

export interface FieldResponse {
  value: any;
  submittedAt: Date;
  responseId: string;
}

export interface TextFieldAnalytics {
  totalResponses: number;
  averageLength: number;
  minLength: number;
  maxLength: number;
  wordCloud: Array<{ word: string; count: number; weight: number }>;
  lengthDistribution: Array<{ range: string; count: number }>;
  commonPhrases: Array<{ phrase: string; count: number }>;
  recentResponses: Array<{
    value: string;
    submittedAt: Date;
    responseId: string;
  }>;
}

export interface NumberFieldAnalytics {
  totalResponses: number;
  min: number;
  max: number;
  average: number;
  median: number;
  standardDeviation: number;
  distribution: Array<{ range: string; count: number; percentage: number }>;
  trend: Array<{ date: string; average: number; count: number }>;
  percentiles: {
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p95: number;
  };
}

export interface SelectionFieldAnalytics {
  totalResponses: number;
  options: Array<{
    option: string;
    count: number;
    percentage: number;
    /** Stored answer value, set when it differs from the label (Yes/No). */
    value?: string;
  }>;
  trend: Array<{
    date: string;
    options: Array<{ option: string; count: number }>;
  }>;
  topOption: string;
  responseDistribution: 'even' | 'concentrated' | 'polarized';
}

export interface CheckboxFieldAnalytics {
  totalResponses: number;
  individualOptions: Array<{
    option: string;
    count: number;
    percentage: number;
  }>;
  combinations: Array<{
    combination: string[];
    count: number;
    percentage: number;
  }>;
  averageSelections: number;
  selectionDistribution: Array<{
    selectionCount: number;
    responseCount: number;
    percentage: number;
  }>;
  correlations: Array<{
    option1: string;
    option2: string;
    correlation: number;
  }>;
}

export interface DateFieldAnalytics {
  totalResponses: number;
  earliestDate: Date;
  latestDate: Date;
  mostCommonDate: Date;
  dateDistribution: Array<{
    date: string;
    count: number;
  }>;
  weekdayDistribution: Array<{
    weekday: string;
    count: number;
    percentage: number;
  }>;
  monthlyDistribution: Array<{
    month: string;
    count: number;
    percentage: number;
  }>;
  seasonalPatterns: Array<{
    season: string;
    count: number;
    percentage: number;
  }>;
}

export interface RatingNpsBreakdown {
  /** Ratings of 9-10 */
  promoters: number;
  /** Ratings of 7-8 */
  passives: number;
  /** Ratings of 0-6 */
  detractors: number;
  promoterPercentage: number;
  passivePercentage: number;
  detractorPercentage: number;
  /** % promoters minus % detractors, -100..100 */
  score: number;
}

export interface RatingFieldAnalytics {
  totalResponses: number;
  ratingStyle: 'stars' | 'scale';
  minValue: number;
  maxValue: number;
  average: number;
  /** One entry per value from minValue to maxValue, including values with 0 responses. */
  distribution: Array<{ value: number; count: number; percentage: number }>;
  /** True for a 0-10 number scale. */
  isNps: boolean;
  /** Present only when isNps. */
  nps: RatingNpsBreakdown | null;
}

/** Ranking field: how each option fared across all rankings (1 = first place). */
export interface RankingFieldAnalytics {
  totalResponses: number;
  /** Number of positions (the longest ranking seen). */
  positions: number;
  /** Best (lowest average rank) first. */
  options: Array<{
    option: string;
    /** Mean position, 1-based. */
    averageRank: number;
    firstPlaceCount: number;
    firstPlacePercentage: number;
    /** How many rankings put the option at position 1, 2, ... */
    positionCounts: number[];
  }>;
  /** The option with the best average rank. */
  topOption: string;
}

/** The Yes/No field's own button labels, so analytics reads the way the respondent saw it. */
export interface YesNoFieldConfig {
  yesLabel?: string;
  noLabel?: string;
}

/** The matrix field's own rows and columns, so analytics reads under the labels respondents saw. */
export interface MatrixFieldConfig {
  rows?: unknown;
  columns?: unknown;
}

export interface MatrixFieldAnalytics {
  /** Responses that answered at least one row. */
  totalResponses: number;
  columns: Array<{ id: string; label: string }>;
  rows: Array<{
    rowId: string;
    label: string;
    /** Respondents who answered this row; the percentages below are of this number. */
    answered: number;
    /** Mean scale position, 1 = first column; null when nobody answered the row. */
    average: number | null;
    distribution: Array<{ columnId: string; label: string; count: number; percentage: number }>;
  }>;
}

export interface RatingFieldConfig {
  ratingStyle?: unknown;
  minValue?: unknown;
  maxValue?: unknown;
}

export type FileCategory =
  | 'image'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'audio'
  | 'video'
  | 'text'
  | 'other';

export type FileSizeBucket = 'lt100kb' | 'lt1mb' | 'lt5mb' | 'lt25mb' | 'gte25mb';

export interface UploadedFileSummary {
  key: string;
  responseId: string;
  submittedAt: Date;
  originalName: string;
  size: number | null;
  mimeType: string | null;
}

export interface FileUploadFieldAnalytics {
  totalResponses: number;
  totalFilesUploaded: number;
  averageFilesPerResponse: number;
  extensionDistribution: Array<{
    extension: string;
    count: number;
    percentage: number;
  }>;
  responsesWithFiles: number;
  responsesWithoutFiles: number;
  /** Sum of known file sizes in bytes (files with no recorded size are skipped). */
  totalBytes: number;
  averageFileSize: number;
  filesWithKnownSize: number;
  largestFile: UploadedFileSummary | null;
  sizeDistribution: Array<{
    bucket: FileSizeBucket;
    count: number;
    percentage: number;
  }>;
  categoryDistribution: Array<{
    category: FileCategory;
    count: number;
    bytes: number;
    percentage: number;
  }>;
  filesPerResponseDistribution: Array<{
    fileCount: number;
    responseCount: number;
    percentage: number;
  }>;
  /** Daily uploads, oldest first, capped to the most recent 90 days with uploads. */
  uploadTrend: Array<{ date: string; files: number; bytes: number }>;
  recentFiles: UploadedFileSummary[];
  limits: {
    maxFileSizeMb: number;
    maxFiles: number;
    allowedMimeTypes: string[];
    maxFilesInSingleResponse: number;
    filesNearSizeLimit: number;
    responsesAtFileLimit: number;
    filesOutsideAllowedTypes: number;
  };
}

export interface FileUploadFieldConfig {
  maxFileSizeMb?: number;
  maxFiles?: number;
  allowedMimeTypes?: string[];
}

export interface EmailFieldAnalytics {
  totalResponses: number;
  validEmails: number;
  invalidEmails: number;
  validationRate: number;
  domains: Array<{
    domain: string;
    count: number;
    percentage: number;
  }>;
  topLevelDomains: Array<{
    tld: string;
    count: number;
    percentage: number;
  }>;
  corporateVsPersonal: {
    corporate: number;
    personal: number;
    unknown: number;
  };
  popularProviders: Array<{
    provider: string;
    count: number;
    percentage: number;
  }>;
}

/**
 * Bucket label for stored answers whose option no longer exists on the field (removed or renamed
 * after the answer was given). Selection / checkbox analytics lists the field's configured options
 * (including zero-count ones) and folds every other stored answer into this single entry. The label
 * is the display string itself so older clients keep working; a client may match this exact text
 * to translate it.
 */
export const REMOVED_OPTIONS_LABEL = 'Other (removed options)';

export interface FieldAnalyticsBase {
  fieldId: string;
  fieldType: FieldType;
  fieldLabel: string;
  totalResponses: number;
  responseRate: number; // percentage of the submissions that could see this question
  /** Submissions whose conditional logic hid this question; they are not "unanswered". */
  hiddenByLogic?: number;
  lastUpdated: Date;
}

export type FieldAnalytics = FieldAnalyticsBase &
  (
    | ({
        fieldType:
          | FieldType.TEXT_INPUT_FIELD
          | FieldType.TEXT_AREA_FIELD
          | FieldType.PHONE_NUMBER_FIELD
          | FieldType.URL_FIELD
          | FieldType.HIDDEN_FIELD;
      } & TextFieldAnalytics)
    | ({ fieldType: FieldType.NUMBER_FIELD | FieldType.SLIDER_FIELD } & NumberFieldAnalytics)
    | ({ fieldType: FieldType.RATING_FIELD } & RatingFieldAnalytics)
    | ({ fieldType: FieldType.MATRIX_FIELD } & MatrixFieldAnalytics)
    | ({
        fieldType:
          | FieldType.SELECT_FIELD
          | FieldType.RADIO_FIELD
          | FieldType.TIME_FIELD
          | FieldType.YES_NO_FIELD
          | FieldType.SIGNATURE_FIELD
          | FieldType.ADDRESS_FIELD;
      } & SelectionFieldAnalytics)
    | ({ fieldType: FieldType.RANKING_FIELD } & RankingFieldAnalytics)
    | ({ fieldType: FieldType.CHECKBOX_FIELD | FieldType.IMAGE_CHOICE_FIELD } & CheckboxFieldAnalytics)
    | ({ fieldType: FieldType.DATE_FIELD } & DateFieldAnalytics)
    | ({ fieldType: FieldType.EMAIL_FIELD } & EmailFieldAnalytics)
    | ({ fieldType: FieldType.FILE_UPLOAD_FIELD } & FileUploadFieldAnalytics)
  );
