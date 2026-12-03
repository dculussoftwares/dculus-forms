import { FieldType, FormField } from '@dculus/types';
import { FieldTypeConfig } from '../FieldTypesPanel';

/**
 * Returns 3-4 smart field suggestions based on the current page's fields and quiz mode.
 */
export function getSmartFieldSuggestions(
  currentFields: FormField[] = [],
  allFieldConfigs: FieldTypeConfig[] = [],
  isQuizMode = false
): FieldTypeConfig[] {
  const existingTypes = new Set(currentFields.map((f) => f.type));

  let recommendedTypes: FieldType[] = [];

  if (isQuizMode) {
    recommendedTypes = [
      FieldType.RADIO_FIELD,
      FieldType.SELECT_FIELD,
      FieldType.CHECKBOX_FIELD,
      FieldType.NUMBER_FIELD,
    ];
  } else if (currentFields.length === 0) {
    recommendedTypes = [
      FieldType.TEXT_INPUT_FIELD,
      FieldType.EMAIL_FIELD,
      FieldType.RADIO_FIELD,
      FieldType.SELECT_FIELD,
    ];
  } else if (!existingTypes.has(FieldType.EMAIL_FIELD)) {
    recommendedTypes = [
      FieldType.EMAIL_FIELD,
      FieldType.PHONE_NUMBER_FIELD,
      FieldType.RADIO_FIELD,
      FieldType.TEXT_AREA_FIELD,
    ];
  } else if (!existingTypes.has(FieldType.PHONE_NUMBER_FIELD)) {
    recommendedTypes = [
      FieldType.PHONE_NUMBER_FIELD,
      FieldType.RADIO_FIELD,
      FieldType.SELECT_FIELD,
      FieldType.DATE_FIELD,
    ];
  } else if (currentFields.length >= 3 && !existingTypes.has(FieldType.MATRIX_FIELD) && !existingTypes.has(FieldType.SIGNATURE_FIELD)) {
    // A longer form often wants a rating grid or a signed declaration
    recommendedTypes = [
      FieldType.MATRIX_FIELD,
      FieldType.SIGNATURE_FIELD,
      FieldType.TEXT_AREA_FIELD,
      FieldType.RADIO_FIELD,
    ];
  } else if (!existingTypes.has(FieldType.ADDRESS_FIELD)) {
    // Contact basics are covered: offer a mailing address, a preference ranking and the lighter answers
    recommendedTypes = [
      FieldType.ADDRESS_FIELD,
      FieldType.RANKING_FIELD,
      FieldType.RADIO_FIELD,
      FieldType.TEXT_AREA_FIELD,
    ];
  } else {
    // Email and phone are covered: offer the lighter answers (yes/no, a slider, picture cards, a web address)
    recommendedTypes = [
      FieldType.YES_NO_FIELD,
      FieldType.SLIDER_FIELD,
      FieldType.IMAGE_CHOICE_FIELD,
      FieldType.URL_FIELD,
    ];
  }

  const configMap = new Map(allFieldConfigs.map((cfg) => [cfg.type, cfg]));
  return recommendedTypes
    .map((type) => configMap.get(type))
    .filter((cfg): cfg is FieldTypeConfig => Boolean(cfg));
}
