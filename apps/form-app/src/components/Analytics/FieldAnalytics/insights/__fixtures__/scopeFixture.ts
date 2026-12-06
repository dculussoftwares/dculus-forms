/** A no-op InsightsScope for tests that feed hand-made `data` to the board. */
export const makeScope = (over: Record<string, unknown> = {}) => ({
  filters: [],
  range: { preset: 'all' },
  compare: false,
  canCompare: false,
  active: false,
  isSelected: jest.fn(() => false),
  toggleFilter: jest.fn(),
  removeFilter: jest.fn(),
  clearFilters: jest.fn(),
  setRange: jest.fn(),
  setCompare: jest.fn(),
  ...over,
});
