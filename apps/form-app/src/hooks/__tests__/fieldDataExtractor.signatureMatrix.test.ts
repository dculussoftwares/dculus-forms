import { FillableFormFieldValidation, MatrixField, SignatureField } from '@dculus/types';
import { extractFieldData } from '../fieldDataExtractor';

const validation = new FillableFormFieldValidation(true);

describe('settings-panel data for signature and matrix fields', () => {
  it('matrix exposes rows and columns with their ids, requireAllRows and required', () => {
    const field = new MatrixField(
      'm',
      'Rate',
      '',
      '',
      validation,
      [{ id: 'r1', label: 'Service' }],
      [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Good' }],
      false
    );
    expect(extractFieldData(field)).toMatchObject({
      label: 'Rate',
      required: true,
      rows: [{ id: 'r1', label: 'Service' }],
      columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Good' }],
      requireAllRows: false,
    });
  });

  it('signature exposes allowTyped and required, and no answer key slot', () => {
    const data = extractFieldData(new SignatureField('s', 'Sign', '', '', validation, false));
    expect(data).toMatchObject({ label: 'Sign', required: true, allowTyped: false });
    expect('grading' in data).toBe(false);
  });
});
