import type { Locator, Page } from '@playwright/test';

// Browser input can only land on whole CSS pixels in some engines. At a
// reduced zoom, two adjacent pixels can be several Stage units apart.
export async function stageMouse(page: Page, stage: Locator, width: number, height: number) {
  const box = await stage
    .locator('[data-stage-frame]')
    .evaluate((el) => el.getBoundingClientRect().toJSON());
  return async (x: number, y: number) => {
    const clientX = Math.round(box.x + (x * box.width) / width);
    const clientY = Math.round(box.y + (y * box.height) / height);
    await page.mouse.move(clientX, clientY);
    return {
      x: Math.round(((clientX - box.x) * width) / box.width),
      y: Math.round(((clientY - box.y) * height) / box.height),
    };
  };
}
