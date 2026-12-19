import { columnIdToSortBy, sortByToColumnId } from '../../lib/responseSort';

describe('responses sort column mapping', () => {
  it('maps form-field columns to the backend data.<fieldId> sort and back', () => {
    expect(columnIdToSortBy('field-abc123')).toBe('data.abc123');
    expect(sortByToColumnId('data.abc123')).toBe('field-abc123');
  });

  it('keeps the quiz score mapping and passes other columns through', () => {
    expect(columnIdToSortBy('score')).toBe('grade.percentage');
    expect(sortByToColumnId('grade.percentage')).toBe('score');
    expect(columnIdToSortBy('submittedAt')).toBe('submittedAt');
    expect(sortByToColumnId('submittedAt')).toBe('submittedAt');
  });
});
