/**
 * Selectors + widget helpers for the "new fields batch 4" E2E coverage (Signature and Matrix).
 *
 * VERIFIED entries were read from commit 86833957 (packages/ui signature-input / matrix-input,
 * form-app settings, FilterRow, FieldAnalytics). ASSUMED entries are marked and should be
 * reconciled here once the feature runs against a build that contains it.
 */

import type { Locator, Page } from 'playwright';

export const NF4_SELECTORS = {
  /** Field Library tiles (`field-type-<testIdSlug>`) — VERIFIED in FieldTypesPanel. */
  palette: {
    signature: 'field-type-signature',
    matrix: 'field-type-matrix',
  },
  settings: {
    label: '#field-label',
    required: '#field-required',
    // VERIFIED: wrappers carrying data-testid; the checkbox is a Radix Checkbox (button role=checkbox)
    signatureAllowTyped: 'signature-allow-typed-setting',
    signatureAllowTypedCheckbox: '#signature-allow-typed',
    matrixRequireAllRows: 'matrix-require-all-rows-setting',
    matrixRequireAllRowsCheckbox: '#matrix-require-all-rows',
    matrixRowsSection: 'matrix-rows-setting',
    matrixColumnsSection: 'matrix-columns-setting',
    matrixList: (kind: 'row' | 'column') => `matrix-${kind}s-list`,
    matrixInput: (kind: 'row' | 'column', index: number) => `matrix-${kind}-input-${index}`,
    matrixRemove: (kind: 'row' | 'column', index: number) => `matrix-${kind}-remove-${index}`,
    matrixAdd: (kind: 'row' | 'column') => `matrix-add-${kind}`,
  },
  /** Builder field card (VERIFIED, same as batch 1). */
  card: {
    card: (fieldId: string) => `draggable-field-${fieldId}`,
    settingsButtonPrefix: '[data-testid^="field-settings-button-"]',
  },
  viewer: {
    group: (fieldId: string) => `[data-name="${fieldId}"]`,
    submitButton: 'viewer-submit-button',
    thankYou: 'thank-you-display',
    fieldError: '[role="alert"]',
    signature: {
      canvas: 'signature-canvas',
      tabDraw: 'signature-tab-draw',
      tabType: 'signature-tab-type',
      typedInput: 'signature-typed-input',
      undo: 'signature-undo',
      clear: 'signature-clear',
      onFile: 'signature-on-file',
      replace: 'signature-replace',
    },
    matrix: {
      table: 'matrix-table',
      compact: 'matrix-compact',
      clear: 'matrix-clear',
      radio: (rowId: string, colId: string) => `matrix-radio-${rowId}-${colId}`,
    },
  },
  responses: {
    table: 'responses-table',
  },
  filters: {
    // VERIFIED: matrix-filter-input wraps two Radix Selects (row, column)
    input: 'matrix-filter-input',
    row: 'matrix-filter-row',
    column: 'matrix-filter-column',
    // Reused from the existing @filter steps (VERIFIED in response-filters.steps.ts)
    addButton: 'add-filter-button',
    fieldSelect: 'filter-field-select',
    operatorSelect: 'filter-operator-select',
  },
  analytics: {
    matrix: 'matrix-analytics',
    row: (rowId: string) => `matrix-analytics-row-${rowId}`,
  },
} as const;

/** Operator labels of the filter dropdown (apps/form-app/src/locales/en/filterRow.json, English locale). */
export const NF4_FILTER_OPERATOR_LABELS: Record<string, string> = {
  MATRIX_IS: 'Row is',
  MATRIX_IS_NOT: 'Row is not',
};

/** Drag a stroke across a canvas with the real mouse (the pad listens to Pointer Events). */
export async function drawStroke(page: Page, canvas: Locator, strokeIndex: number): Promise<void> {
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Signature canvas has no bounding box (not visible?)');
  // Each stroke sits on its own horizontal band so undo-by-stroke is visible
  const y = box.y + box.height * (0.3 + 0.2 * (strokeIndex % 3));
  const x0 = box.x + box.width * 0.15;
  const x1 = box.x + box.width * 0.85;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) {
    const x = x0 + ((x1 - x0) * i) / 12;
    const wobble = Math.sin(i) * box.height * 0.08;
    await page.mouse.move(x, y + wobble);
  }
  await page.mouse.up();
}

/** True when any pixel of the on-screen signature canvas is non-transparent. */
export async function canvasHasInk(canvas: Locator): Promise<boolean> {
  return canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx || c.width === 0 || c.height === 0) return false;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return true;
    }
    return false;
  });
}
