/**
 * Signature Field Analytics Processor
 *
 * A signature answer is a stored image key, so the useful question is "signed or not". It is
 * reported in the selection shape with two options: Signed (a valid answer) and Not signed
 * (every other response to the form).
 *
 * Eligibility (conditional logic, skipped pages) is not tracked server-side, so "Not signed" is
 * simply form responses minus signatures: it can include respondents who never saw the field.
 * Consistency rules: totalResponses is the signed count and responseRate is signed / form
 * responses (like every other field); the option counts add up to the form's response count and
 * their percentages are shares of it.
 */

import { FieldType, isSignatureAnswerKeys } from '@dculus/types';
import { processSelectionFieldAnalytics } from './selectionFieldAnalytics.js';
import { FieldResponse, FieldAnalyticsBase, SelectionFieldAnalytics } from './types.js';

export const SIGNED_LABEL = 'Signed';
export const NOT_SIGNED_LABEL = 'Not signed';

export const processSignatureFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number
): FieldAnalyticsBase & SelectionFieldAnalytics => {
  const signed = fieldResponses
    .filter((response) => isSignatureAnswerKeys(response.value))
    .map((response) => ({ ...response, value: SIGNED_LABEL }));
  const base = processSelectionFieldAnalytics(signed, fieldId, fieldLabel, totalFormResponses);

  const notSigned = Math.max(0, totalFormResponses - signed.length);
  const total = signed.length + notSigned;
  const options = [
    { option: SIGNED_LABEL, count: signed.length },
    { option: NOT_SIGNED_LABEL, count: notSigned },
  ]
    .filter((entry) => entry.count > 0)
    .map((entry) => ({ ...entry, percentage: total > 0 ? (entry.count / total) * 100 : 0 }));

  return {
    ...base,
    fieldType: FieldType.SIGNATURE_FIELD,
    options,
    topOption: options.length > 0 ? options[0].option : '',
    responseDistribution: options.length <= 1 ? 'concentrated' : base.responseDistribution,
  };
};
