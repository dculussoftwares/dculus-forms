import type { Locator } from '@playwright/test';

export async function clearFormBuilderText(locator: Locator): Promise<void> {
  if ((await locator.getAttribute('contenteditable')) === 'true') {
    await locator.click();
    await locator.press('ControlOrMeta+A');
    await locator.press('Backspace');
    return;
  }

  await locator.fill('');
}
