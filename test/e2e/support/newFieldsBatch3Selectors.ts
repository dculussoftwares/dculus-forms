/**
 * Selectors + widget helpers for the "new fields batch 3" E2E coverage (Address and Ranking).
 *
 * Entries marked VERIFIED were read from the component source at commit 68d4cdd2
 * (packages/ui/src/{address,ranking}-input.tsx, field-settings-v2/{Address,Ranking}FieldSettings.tsx,
 * FieldTypesPanel, FilterRow, RankingFieldAnalytics). Entries marked ASSUMED depend on markup that
 * could not be exercised against a running build; reconcile them here in one place.
 */

import type { Locator, Page } from 'playwright';

export type AddressPartKey = 'line1' | 'line2' | 'city' | 'state' | 'postalCode' | 'country';
export const ADDRESS_PART_KEYS: readonly AddressPartKey[] = ['line1', 'line2', 'city', 'state', 'postalCode', 'country'];

/** Settings testid slug for a part (`address-part-show-<slug>`): only postalCode differs. VERIFIED. */
export const addressSettingSlug = (part: string): string => (part === 'postalCode' ? 'postal-code' : part);

export const NF3_SELECTORS = {
  /** Field Library tiles (`field-type-<testIdSlug>`). VERIFIED in FieldTypesPanel. */
  palette: { address: 'field-type-address', ranking: 'field-type-ranking' },
  settings: {
    required: '#field-required', // VERIFIED (both settings panels)
    showPart: (slug: string) => `address-part-show-${slug}`, // VERIFIED (Radix checkbox, data-state)
    requirePart: (slug: string) => `address-part-required-${slug}`, // VERIFIED
    defaultCountryWrapper: 'address-default-country-setting', // VERIFIED (wraps a text <input>)
    rankingOptionsWrapper: 'ranking-options-setting', // VERIFIED
    // ASSUMED: option rows come from OptionsSettings (`[data-field-path^="options."]` rows with one <input>
    // each, plus a ghost "Add" button). Both are read from source, not exercised.
    rankingOptionRow: '[data-field-path^="options."]',
  },
  card: { card: (fieldId: string) => `draggable-field-${fieldId}` },
  viewer: {
    /** Both widgets render a root with `data-name=<field id>`. VERIFIED. */
    group: (fieldId: string) => `[data-name="${fieldId}"]`,
    /** Address boxes get `${useId()}-${part}` ids. VERIFIED. */
    addressInput: (part: string) => `input[id$="-${part}"]`,
    submitButton: 'viewer-submit-button',
    thankYou: 'thank-you-display',
    fieldError: '[role="alert"]',
    /** Ranking rows are `<ol><li>`; aria-labels default to English ("Move {option} up"). VERIFIED. */
    rankingRow: 'ol > li',
    rankingLiveRegion: '[role="status"]',
    rankingMove: (option: string, direction: 'up' | 'down') => `Move ${option} ${direction}`,
    rankingKeepOrder: 'Keep this order',
    rankingUnranked: /Not ranked yet/i,
  },
  responses: { table: 'responses-table' },
  filters: {
    // Same testids the existing response-filter steps use. VERIFIED.
    addButton: 'add-filter-button',
    fieldSelect: 'filter-field-select',
    operatorSelect: 'filter-operator-select',
    valueContainer: 'filter-value-container',
    rankedFirstOperator: 'Ranked first is', // en filterRow.json operators.rankedFirst. VERIFIED
  },
  analytics: {
    averageRanks: 'ranking-average-ranks', // VERIFIED
    // en rankingFieldAnalytics.json averageRank.value = "Average rank {{rank}}". VERIFIED
    averageRankText: (rank: string) => `Average rank ${rank}`,
  },
} as const;

/** The option names of a ranking widget in their current order (read from each row's "Move X down" label). */
export async function readRankingOrder(group: Locator): Promise<string[]> {
  return group.locator(NF3_SELECTORS.viewer.rankingRow).evaluateAll((rows) =>
    rows.map((row) => {
      const label = row.querySelectorAll('button')[1]?.getAttribute('aria-label') ?? '';
      return label.replace(/^Move /, '').replace(/ down$/, '');
    })
  );
}

/** Settings checkbox (Radix) addressed by testid. */
export function settingCheckbox(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}
