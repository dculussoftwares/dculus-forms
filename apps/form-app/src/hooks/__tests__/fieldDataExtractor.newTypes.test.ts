import { FieldType, FillableFormFieldValidation, TimeField, UrlField, YesNoField } from '@dculus/types';
import { extractFieldData } from '../fieldDataExtractor';

const validation = new FillableFormFieldValidation(true);

describe('settings-panel data for url, time and yes/no fields', () => {
  it('time exposes its window, format and required flag', () => {
    const field = new TimeField('t', 'Open', '', '', '', '', validation, '09:00', '17:00', '24h');
    expect(extractFieldData(field)).toMatchObject({
      label: 'Open',
      required: true,
      minTime: '09:00',
      maxTime: '17:00',
      timeFormat: '24h',
    });
  });

  it('yes/no exposes its labels (empty string when unset) and the answer key slot', () => {
    const custom = new YesNoField('y', 'Agree', '', '', '', '', validation, 'Agreed', 'Declined');
    expect(extractFieldData(custom)).toMatchObject({ yesLabel: 'Agreed', noLabel: 'Declined' });
    const plain = new YesNoField('y2', 'Agree', '', '', '', '', validation);
    expect(extractFieldData(plain)).toMatchObject({ yesLabel: '', noLabel: '' });
    expect('grading' in extractFieldData(plain)).toBe(true);
  });

  it('url exposes the base settings and the answer key slot', () => {
    const data = extractFieldData(new UrlField('u', 'Site', '', '', '', '', validation));
    expect(data).toMatchObject({ label: 'Site', required: true });
    expect('grading' in data).toBe(true);
    expect(FieldType.URL_FIELD).toBe('url_field');
  });
});
