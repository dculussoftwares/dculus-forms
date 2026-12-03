import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { substituteMentions } from './mentionSubstitution';

const schema = {
  pages: [
    {
      fields: [
        {
          id: 'm',
          type: FieldType.MATRIX_FIELD,
          label: 'Rate',
          rows: [{ id: 'r1', label: 'Service' }, { id: 'r2', label: 'Price' }],
          columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Great' }],
        },
        { id: 's', type: FieldType.SIGNATURE_FIELD, label: 'Sign' },
      ],
    },
  ],
};

describe('substituteMentions by field type', () => {
  it('prints a matrix answer as Row: Column pairs', () => {
    const out = substituteMentions('{{m}}', { m: { r1: 'c2', r2: 'c1' } }, {}, schema);
    expect(out).toBe('Service: Great; Price: Poor');
  });

  it('prints a signature as "Signed", never its storage key', () => {
    const out = substituteMentions('Thanks {{s}}', { s: ['org/form/abc.png'] }, {}, schema);
    expect(out).toBe('Thanks Signed');
    expect(out).not.toContain('abc.png');
  });

  it('never prints [object Object] without a schema', () => {
    expect(substituteMentions('{{m}}', { m: { r1: 'c2' } }, { m: 'Rate' })).toBe('[Rate]');
  });

  it('keeps plain values unchanged', () => {
    expect(substituteMentions('Hi {{n}}', { n: 'Ann' })).toBe('Hi Ann');
  });
});
