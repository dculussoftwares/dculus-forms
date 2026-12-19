/** Words people type for the layout blocks, whatever the interface language ("grid", "column"...). */
const LAYOUT_SEARCH_ALIASES = 'grid layout column columns row side by side';

/** Whether a palette tile answers a search query: its label, or (layout blocks) their common names. */
export const matchesFieldSearch = (
  field: { label: string; category: string },
  query: string
): boolean =>
  field.label.toLowerCase().includes(query) ||
  (field.category === 'layout' && LAYOUT_SEARCH_ALIASES.includes(query));
