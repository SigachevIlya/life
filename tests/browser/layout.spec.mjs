import { test, expect } from '@playwright/test';

for (const count of [1, 700]) {
  test(`bottom date stays clear of the unchanged ribbon with ${count} days`, async ({ page }) => {
    await page.clock.install({ time: new Date(Date.UTC(2026, 11, 10 + count - 1, 9)) });
    await page.goto('./');
    await expect(page.locator('.brand p')).toHaveText('Дни, которые я захотел отметить так');
    await expect(page).toHaveTitle('LIFE. — Дни, которые я захотел отметить так');
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [390, 500], [390, 440], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => { window.scrollTo(0, 0); });
      const state = await page.evaluate(() => {
        const bounds = (selector) => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
        };
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('#selected-date'));
        return {
          title: bounds('h1'), strip: bounds('#timeline'), label: bounds('#selected-date'), textTop: range.getBoundingClientRect().top,
          height: innerHeight, pageHeight: document.documentElement.scrollHeight, pageWidth: document.documentElement.scrollWidth,
          padding: parseFloat(getComputedStyle(document.querySelector('.life')).paddingBottom),
        };
      });
      const headerTop = height <= 650 ? 24 : width <= 739 ? 40 : 56;
      const ribbonGap = height <= 650 ? 40 : width <= 739 ? 64 : 88;
      expect(state.title.top).toBe(headerTop);
      expect(state.strip.top).toBe(headerTop + 85 + ribbonGap);
      expect(state.strip.bottom - state.strip.top).toBe(246);
      expect(state.padding).toBe(24);
      expect(state.pageWidth).toBeLessThanOrEqual(width);
      expect((state.label.left + state.label.right) / 2).toBeCloseTo(width / 2, 0);
      expect(state.textTop - state.strip.bottom).toBeGreaterThanOrEqual(24);
      expect(state.pageHeight - state.label.bottom).toBeCloseTo(24, 0);
      if (state.pageHeight === height) expect(height - state.label.bottom).toBeCloseTo(24, 0);
      else {
        await page.locator('#selected-date').scrollIntoViewIfNeeded();
        await expect(page.locator('#selected-date')).toBeInViewport();
      }
    }
    await expect(page.locator('.brand p')).toHaveCSS('font-size', '14px');
    await expect(page.locator('.brand p')).toHaveCSS('color', 'rgb(133, 133, 133)');
    await expect(page.locator('#selected-date')).toHaveCSS('font-size', '14px');
    await expect(page.locator('#selected-date')).toHaveCSS('color', 'rgb(133, 133, 133)');
  });
}

test('bottom safe-area offset moves only the date and reserves room on short screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
  const header = await page.locator('.brand').boundingBox();
  const strip = await page.locator('#timeline').boundingBox();
  // Model an iPhone's resolved bottom inset without changing production CSS or device settings.
  await page.locator('.life').evaluate((element) => { element.style.setProperty('--safe-area-bottom', '34px'); });
  await expect(page.locator('.life')).toHaveCSS('padding-bottom', '58px');
  let date = await page.locator('#selected-date').boundingBox();
  expect(844 - date.y - date.height).toBeCloseTo(58, 0);
  expect(await page.locator('.brand').boundingBox()).toEqual(header);
  expect(await page.locator('#timeline').boundingBox()).toEqual(strip);
  await page.setViewportSize({ width: 390, height: 320 });
  const space = await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#selected-date'));
    return range.getBoundingClientRect().top - document.querySelector('#timeline').getBoundingClientRect().bottom;
  });
  expect(space).toBeGreaterThanOrEqual(24);
  await page.locator('#selected-date').scrollIntoViewIfNeeded();
  await expect(page.locator('#selected-date')).toBeInViewport();
});

test('a wrapped subtitle stays visible without moving the ribbon', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('./');
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
  const before = await page.locator('#timeline').boundingBox();
  // Exercise wrapping even when the host platform's fallback font fits on one line.
  await page.locator('.brand p').evaluate((element) => { element.style.width = '180px'; });
  const subtitle = await page.locator('.brand p').boundingBox();
  const after = await page.locator('#timeline').boundingBox();
  expect(subtitle.height).toBe(42);
  expect(subtitle.y + subtitle.height).toBeLessThan(after.y);
  expect(after).toEqual(before);
  await expect(page.locator('.brand p')).toHaveCSS('font-size', '14px');
  expect(await page.locator('#selected-date').evaluate((element) => innerHeight - element.getBoundingClientRect().bottom)).toBeCloseTo(24, 0);
});
