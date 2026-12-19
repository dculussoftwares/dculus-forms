import { matchesFieldSearch } from '../fieldSearch';

describe('matchesFieldSearch', () => {
  const layout = { label: '2 Columns', category: 'layout' } as const;
  const input = { label: 'Short Text', category: 'input' } as const;

  it('finds layout blocks by their common names', () => {
    expect(matchesFieldSearch(layout, 'grid')).toBe(true);
    expect(matchesFieldSearch(layout, 'column')).toBe(true);
    expect(matchesFieldSearch(layout, 'side')).toBe(true);
  });

  it('keeps matching labels and does not leak aliases to other categories', () => {
    expect(matchesFieldSearch(input, 'short')).toBe(true);
    expect(matchesFieldSearch(input, 'grid')).toBe(false);
  });
});
