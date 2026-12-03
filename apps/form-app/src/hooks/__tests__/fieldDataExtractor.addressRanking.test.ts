import { AddressField, FillableFormFieldValidation, RankingField } from '@dculus/types';
import { extractFieldData } from '../fieldDataExtractor';

const validation = new FillableFormFieldValidation(true);

describe('settings-panel data for address and ranking fields', () => {
  it('address exposes its parts, required parts, default country and required flag', () => {
    const field = new AddressField('a', 'Home', '', '', '', '', validation, ['city', 'country'], ['country'], 'India');
    expect(extractFieldData(field)).toMatchObject({
      label: 'Home',
      required: true,
      shownParts: ['city', 'country'],
      requiredParts: ['country'],
      defaultCountry: 'India',
    });
  });

  it('address shows every part and an empty country for a field with no stored settings', () => {
    const data = extractFieldData(new AddressField('a', 'Home', '', '', '', '', validation));
    expect(data).toMatchObject({ requiredParts: [], defaultCountry: '' });
    expect((data as { shownParts: string[] }).shownParts).toHaveLength(6);
  });

  it('ranking exposes its options and no answer key', () => {
    const data = extractFieldData(new RankingField('r', 'Order', '', '', '', validation, ['A', 'B', 'C']));
    expect(data).toMatchObject({ label: 'Order', required: true, options: ['A', 'B', 'C'] });
    expect('grading' in data).toBe(false);
  });
});
