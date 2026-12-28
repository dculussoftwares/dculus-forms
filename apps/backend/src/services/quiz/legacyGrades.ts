const LEGACY_QUIZ_METADATA_KEY = 'quiz-grading';

/**
 * The removed quiz-grading plugin stored grades in `Response.metadata` under `quiz-grading` or
 * `quiz-grading:<pluginId>`. Old responses still carry them, so their scores stay readable.
 */
export const isLegacyQuizMetadataKey = (key: string): boolean =>
  key === LEGACY_QUIZ_METADATA_KEY || key.startsWith(`${LEGACY_QUIZ_METADATA_KEY}:`);
