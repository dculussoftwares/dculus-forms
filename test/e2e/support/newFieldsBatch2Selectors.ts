/**
 * Selectors + widget helpers for the "new fields batch 2" E2E coverage (Slider and Image choice).
 *
 * VERIFIED entries were read from the worktree source (commit 482bd7bf):
 *  - Slider settings: wrappers `slider-{min,max,step,default}-setting` hold a type=number <input>;
 *    `slider-low-label-setting` / `slider-high-label-setting` hold a text <input>;
 *    `slider-show-value-setting` holds a Radix Switch (role=switch).
 *  - Image choice settings: `image-choice-option-label-{i}` is the <input>, `image-choice-upload-{i}`
 *    opens a hidden `image-choice-file-input`, `image-choice-multiple-setting` holds a Switch.
 *  - Slider widget: native <input type=range id=fieldId data-answered aria-valuetext>;
 *    `slider-value` <output> is a sibling; Clear is a <button> in the same wrapper.
 *  - Image choice widget: <div id=fieldId data-name=fieldId role=radiogroup|group> of
 *    <button data-tile data-selected role=radio|checkbox aria-label=option>, placeholder testid
 *    `image-choice-placeholder`.
 * ASSUMED: palette tile testid `field-type-<slug>` (slug from FieldTypesPanel, VERIFIED slugs
 * `slider` / `image-choice`), the upload endpoint being reachable (R2 configured) in the target env.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export const NF2_SELECTORS = {
  palette: {
    slider: 'field-type-slider',
    imageChoice: 'field-type-image-choice',
  },
  settings: {
    slider: {
      min: 'slider-min-setting',
      max: 'slider-max-setting',
      step: 'slider-step-setting',
      default: 'slider-default-setting',
      lowLabel: 'slider-low-label-setting',
      highLabel: 'slider-high-label-setting',
      showValue: 'slider-show-value-setting',
    },
    imageChoice: {
      options: 'image-choice-options',
      fileInput: 'image-choice-file-input',
      addOption: 'image-choice-add-option',
      multiple: 'image-choice-multiple-setting',
      option: (i: number) => `image-choice-option-${i}`,
      optionLabel: (i: number) => `image-choice-option-label-${i}`,
      upload: (i: number) => `image-choice-upload-${i}`,
      removeImage: (i: number) => `image-choice-remove-image-${i}`,
      removeOption: (i: number) => `image-choice-remove-option-${i}`,
    },
  },
  viewer: {
    sliderInput: (fieldId: string) => `input[type="range"][id="${fieldId}"]`,
    sliderValue: 'slider-value',
    group: (fieldId: string) => `[data-name="${fieldId}"]`,
    tile: (label: string) => `button[data-tile][aria-label="${label}"]`,
    placeholder: 'image-choice-placeholder',
  },
} as const;

export type SliderSettingKey = keyof typeof NF2_SELECTORS.settings.slider;

/** A valid 8x8 PNG, written to the OS temp dir on demand so no binary lives in the repo (*.png is gitignored). */
const OPTION_IMAGE_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP8z8DwnwEPYMKneRArAHx9Av8dSqS1AAAAAElFTkSuQmCC';

export function ensureOptionImageFixture(): string {
  const dir = path.join(os.tmpdir(), 'dculus-e2e-fixtures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'option-image.png');
  fs.writeFileSync(file, Buffer.from(OPTION_IMAGE_BASE64, 'base64'));
  return file;
}
