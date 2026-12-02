import { formatLocalizedYesNo, localizedYesNoLabels } from '../yesNoLabels';

jest.unmock('@dculus/types');

const tamil = { yes: 'ஆம்', no: 'இல்லை' };

describe('localizedYesNoLabels', () => {
  it('uses the translated defaults when the field has no labels', () => {
    expect(localizedYesNoLabels({}, tamil)).toEqual(tamil);
    expect(localizedYesNoLabels(undefined, tamil)).toEqual(tamil);
  });

  it('keeps the author labels, trimmed, and falls back only for a blank one', () => {
    expect(localizedYesNoLabels({ yesLabel: ' Agree ', noLabel: '   ' }, tamil)).toEqual({ yes: 'Agree', no: 'இல்லை' });
  });
});

describe('formatLocalizedYesNo', () => {
  it('labels a stored answer with the translated default', () => {
    expect(formatLocalizedYesNo('yes', {}, tamil)).toBe('ஆம்');
    expect(formatLocalizedYesNo('no', { noLabel: 'Disagree' }, tamil)).toBe('Disagree');
  });

  it('returns an empty string for anything that is not a stored answer', () => {
    expect(formatLocalizedYesNo('', {}, tamil)).toBe('');
    expect(formatLocalizedYesNo('Yes', {}, tamil)).toBe('');
    expect(formatLocalizedYesNo(true, {}, tamil)).toBe('');
  });
});
