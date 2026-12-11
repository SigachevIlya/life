import { test, expect } from '@playwright/test';
import { dateAtDayIndex, formatDateLabel } from '../../src/calendar.js';

const DEMO = 'http://127.0.0.1:4178/__life_demo__/';
const cell = (page, index) => page.locator(`.day[data-date="${dateAtDayIndex(index)}"]`);
const highlighted = (page) => page.locator('.day[data-highlighted]');
const errorsByContext = new WeakMap();
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
test.beforeEach(async ({ page, context }) => {
  const errors = [];
  errorsByContext.set(context, errors);
  const observe = (target) => {
    target.on('pageerror', (error) => errors.push(error.message));
    target.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  };
  observe(page);
  context.on('page', observe);
  await page.clock.install({ time: new Date('2026-12-11T12:00:00+03:00') });
  await page.clock.pauseAt(new Date('2026-12-11T12:00:01+03:00'));
});
test.afterEach(async ({ context }) => { expect(errorsByContext.get(context)).toEqual([]); });

async function openDemo(page) {
  await page.goto(DEMO);
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
}
async function marks(page) {
  return page.evaluate(async () => {
    const { demoStorage } = await import(new URL('./demo/runtime.js', location.href));
    return demoStorage.getItem('life.days');
  });
}
async function contour(target) {
  return target.evaluate((element) => {
    const style = getComputedStyle(element, '::after');
    return { opacity: Number(style.opacity), duration: style.transitionDuration, color: style.borderTopColor, width: style.borderTopWidth };
  });
}
async function scrollDemo(page, left) {
  await page.locator('#timeline').evaluate((element, value) => { element.scrollLeft = value; }, left);
  await page.clock.runFor(50);
}

test('launch has no visible contour, retains the current date and opens at the last day', async ({ page }) => {
  await openDemo(page);
  await expect(highlighted(page)).toHaveCount(0);
  await expect(cell(page, 699)).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(699)));
  expect(await page.locator('.day').evaluateAll((buttons) => buttons.every((button) => getComputedStyle(button).outlineStyle === 'none' && getComputedStyle(button, '::after').opacity === '0'))).toBe(true);
});

test('the contour holds for 3000 ms, fades for 200 ms, preserves date and never changes geometry or data', async ({ page }) => {
  await openDemo(page);
  const target = cell(page, 696);
  const original = await marks(page);
  const geometry = await target.boundingBox();
  const neighbour = await cell(page, 695).boundingBox();
  await target.click();
  await expect(target).toHaveAttribute('data-highlighted', 'active');
  expect(await contour(target)).toEqual({ opacity: 1, duration: '0s', color: 'rgb(232, 232, 232)', width: '1px' });
  await page.clock.runFor(2999);
  await expect(target).toHaveAttribute('data-highlighted', 'active');
  await page.clock.runFor(1);
  await expect(target).toHaveAttribute('data-highlighted', 'fading');
  expect((await contour(target)).duration).toBe('0.2s');
  await expect.poll(async () => (await contour(target)).opacity).toBe(0);
  await page.clock.runFor(200);
  await expect(highlighted(page)).toHaveCount(0);
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
  expect(await target.boundingBox()).toEqual(geometry);
  expect(await cell(page, 695).boundingBox()).toEqual(neighbour);
  expect(await marks(page)).toBe(original);
});

test('selecting another date removes the previous contour immediately and repeat taps restart the complete interval', async ({ page }) => {
  await openDemo(page);
  await cell(page, 696).click();
  await page.clock.runFor(2500);
  await cell(page, 695).click();
  await expect(cell(page, 696)).not.toHaveAttribute('data-highlighted');
  expect((await contour(cell(page, 696))).opacity).toBe(0);
  await expect(highlighted(page)).toHaveCount(1);
  await page.clock.runFor(1000); // The former date's old timeout must not clear the new one.
  await expect(cell(page, 695)).toHaveAttribute('data-highlighted', 'active');
  await page.clock.runFor(1999);
  await cell(page, 695).click(); // Restart just before fading.
  await page.clock.runFor(2999);
  await expect(cell(page, 695)).toHaveAttribute('data-highlighted', 'active');
  await page.clock.runFor(1);
  await expect(cell(page, 695)).toHaveAttribute('data-highlighted', 'fading');
  await cell(page, 696).click(); // Cancel an in-progress fade as well.
  await expect(cell(page, 695)).not.toHaveAttribute('data-highlighted');
  await expect(cell(page, 696)).toHaveAttribute('data-highlighted', 'active');
  expect((await contour(cell(page, 695))).opacity).toBe(0);
  await page.clock.runFor(200);
  await expect(cell(page, 696)).toHaveAttribute('data-highlighted', 'active');
  await page.clock.runFor(2800);
  await cell(page, 696).click(); // Restart the same date during its fade.
  expect((await contour(cell(page, 696))).opacity).toBe(1);
  await page.clock.runFor(2999);
  await expect(cell(page, 696)).toHaveAttribute('data-highlighted', 'active');
});

test('native today and past taps keep their mark rules and share the same visible contour on both colors', async ({ page }, testInfo) => {
  await openDemo(page);
  await cell(page, 699).tap();
  await expect(cell(page, 699)).toHaveAttribute('aria-pressed', 'false');
  await expect(cell(page, 699)).toHaveAttribute('data-highlighted', 'active');
  const original = await marks(page);
  await cell(page, 696).tap();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'false');
  expect(await marks(page)).toBe(original);
  const gray = await contour(cell(page, 696));
  await page.screenshot({ path: testInfo.outputPath('gray-contour.png'), animations: 'disabled' });
  await cell(page, 696).tap();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
  expect(await contour(cell(page, 696))).toEqual(gray);
  await expect(highlighted(page)).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('burgundy-contour.png'), animations: 'disabled' });
});

test('mouse drags and cancelled touch swipes leave the selected date, contour and marks unchanged', async ({ page }) => {
  await openDemo(page);
  await cell(page, 696).click();
  const original = await marks(page);
  const label = await page.locator('#selected-date').textContent();
  const rect = await cell(page, 696).boundingBox();
  const x = rect.x + 21;
  const y = rect.y + 21;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
  await page.evaluate(() => {
    const button = document.querySelector('.day[data-index="695"]');
    const common = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientY: 200 };
    button.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: 100 }));
    button.dispatchEvent(new PointerEvent('pointermove', { ...common, clientX: 180 }));
    button.dispatchEvent(new PointerEvent('pointercancel', { ...common, clientX: 180 }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  await expect(cell(page, 696)).toHaveAttribute('data-highlighted', 'active');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(page.locator('#selected-date')).toHaveText(label);
  expect(await marks(page)).toBe(original);
});

test('virtualization restores a still-active date on its new node and never highlights other dates or revives an expired contour', async ({ page }) => {
  await openDemo(page);
  const original = await marks(page);
  await cell(page, 696).click();
  const removed = await cell(page, 696).elementHandle();
  await cell(page, 696).evaluate((element) => element.blur());
  await scrollDemo(page, 0);
  expect(await removed.evaluate((element) => element.isConnected)).toBe(false);
  await expect(highlighted(page)).toHaveCount(0);
  await scrollDemo(page, 100000);
  await expect(cell(page, 696)).toHaveAttribute('data-highlighted', 'active');
  expect((await contour(cell(page, 696))).opacity).toBe(1);
  await expect(highlighted(page)).toHaveCount(1);
  await scrollDemo(page, 0);
  await page.clock.runFor(3200);
  await scrollDemo(page, 100000);
  await expect(highlighted(page)).toHaveCount(0);
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
  expect(await marks(page)).toBe(original);
  expect(await page.locator('.day').count()).toBeLessThanOrEqual(201);
  await removed.dispose();
});

test('reduced motion retains the three-second hold and disables the fade animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDemo(page);
  await cell(page, 696).click();
  await page.clock.runFor(2999);
  expect((await contour(cell(page, 696))).opacity).toBe(1);
  await page.clock.runFor(1);
  expect((await contour(cell(page, 696))).duration).toBe('0s');
  expect((await contour(cell(page, 696))).opacity).toBe(0);
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
});

test('keyboard focus stays separate, visible and accessible after the temporary contour expires', async ({ page }) => {
  await openDemo(page);
  await page.keyboard.press('Tab');
  await expect(cell(page, 699)).toBeFocused();
  await expect(cell(page, 699)).toHaveCSS('outline-width', '2px');
  await expect(highlighted(page)).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 698)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cell(page, 698)).toHaveAttribute('data-highlighted', 'active');
  await page.clock.runFor(3200);
  await expect(highlighted(page)).toHaveCount(0);
  await expect(cell(page, 698)).toBeFocused();
  await expect(cell(page, 698)).toHaveCSS('outline-width', '2px');
  await expect(cell(page, 698)).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(698)));
});

test('temporary selection never enters storage, reload starts unselected, and saved marks and contours work offline', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
  const snapshot = JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-10', '2026-12-11'] });
  await page.evaluate((value) => {
    localStorage.setItem('life.days', value);
    window.dispatchEvent(new Event('focus'));
  }, snapshot);
  await cell(page, 0).click();
  await page.clock.runFor(3200);
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(snapshot);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['life.days']);
  await page.reload();
  await expect(highlighted(page)).toHaveCount(0);
  await expect(page.locator('#selected-date')).toHaveText('11 декабря 2026');
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await context.setOffline(true);
  await cell(page, 0).dblclick();
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await expect(cell(page, 0)).toHaveAttribute('data-highlighted', 'active');
  await page.reload();
  await expect(highlighted(page)).toHaveCount(0);
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await cell(page, 0).dblclick();
  await page.clock.runFor(3200);
  await expect(highlighted(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(snapshot);
});
