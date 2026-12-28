import { FillableFormFieldValidation, NumberField } from '@dculus/types';
import type { Translate } from './types';

/** `__digestCount` as a number question, so rules can check "are there any new responses?". */
export const createDigestCountField = (t: Translate): NumberField =>
  new NumberField(
    '__digestCount',
    t('builder.panel.digest.countFieldLabel'),
    '',
    '',
    '',
    '',
    new FillableFormFieldValidation(false)
  );
