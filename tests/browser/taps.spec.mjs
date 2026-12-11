import { test, expect } from '@playwright/test';
import { dateAtDayIndex, formatDateLabel } from '../../src/calendar.js';

const DEMO = 'http://127.0.0.1:4178/__life_demo__/';
const cell = (page, index) => page.locator(`.day[data-date="${dateAtDayIndex(index)}"]`);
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
});
test.afterEach(async ({ context }) => { expect(errorsByContext.get(context)).toEqual([]); });

async function openDemo(page) {
  await page.goto(DEMO);
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
}
async function pair(target) { await target.tap(); await target.tap(); }
async function demoMarks(page) {
  return page.evaluate(async () => {
    const { demoStorage } = await import(new URL('./demo/runtime.js', location.href));
    return demoStorage.getItem('life.days');
  });
}
async function scrollDemo(page, left) {
  await page.locator('#timeline').evaluate((element, value) => { element.scrollLeft = value; }, left);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('native touch selects past dates without writes and toggles only on pairs; today needs one tap', async ({ page }) => {
  await openDemo(page);
  await cell(page, 699).tap();
  await expect(cell(page, 699)).toHaveAttribute('aria-pressed', 'false');
  await cell(page, 699).tap();
  await expect(cell(page, 699)).toHaveAttribute('aria-pressed', 'true');
  const snapshot = await demoMarks(page);
  const left = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
  await cell(page, 696).tap();
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'false');
  expect(await demoMarks(page)).toBe(snapshot);
  await page.waitForTimeout(400);
  await pair(cell(page, 696));
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
  await pair(cell(page, 696));
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'false');
  expect(await demoMarks(page)).toBe(snapshot);
  expect(await page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBe(left);
  await expect(cell(page, 696)).toHaveCSS('touch-action', 'manipulation');
  expect(await page.locator('#timeline').evaluate((element) => getComputedStyle(element).touchAction)).toMatch(/^(manipulation|pan-x pan-y pinch-zoom)$/);
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
});

test('taps separated by more than 350 ms and taps on different dates never toggle history', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  await cell(page, 696).tap();
  await page.waitForTimeout(400);
  await cell(page, 696).tap();
  for (const index of [695, 696, 695, 696]) await cell(page, index).tap();
  expect(await demoMarks(page)).toBe(snapshot);
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
});

test('a mouse triple click toggles history once and a fresh double click reverses it', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  await cell(page, 696).click({ clickCount: 3, delay: 80 });
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(400);
  await cell(page, 696).dblclick({ delay: 80 });
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'false');
  expect(await demoMarks(page)).toBe(snapshot);
});

test('three native touchscreen taps toggle a past day only once', async ({ page }) => {
  await openDemo(page);
  await cell(page, 696).tap();
  await cell(page, 696).tap();
  await cell(page, 696).tap();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(400);
  await pair(cell(page, 696));
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'false');
});

test('a drag between two clicks cancels the pair even when the pointer returns to its origin', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  await cell(page, 696).click();
  const rect = await cell(page, 696).boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 25, y, { steps: 3 });
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.up();
  await cell(page, 696).click();
  expect(await demoMarks(page)).toBe(snapshot);
  await cell(page, 696).click();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
});

test('pointer cancellation, wheel input and scrolling each cancel a pending pair', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  // Dispatch synchronously so each attempted pair stays well inside 350 ms.
  await page.evaluate(() => {
    const viewport = document.querySelector('#timeline');
    const button = document.querySelector('.day[data-index="696"]');
    const click = () => button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    click();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: 1, bubbles: true }));
    click();
    viewport.scrollLeft -= 1;
    viewport.dispatchEvent(new Event('scroll'));
    click();
    viewport.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 99, pointerType: 'touch' }));
    click();
  });
  expect(await demoMarks(page)).toBe(snapshot);
});

test('touch movement and a tap that stops momentum cannot modify a cell or complete a pair', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  await cell(page, 696).tap();
  await page.evaluate(() => {
    const viewport = document.querySelector('#timeline');
    const button = document.querySelector('.day[data-index="696"]');
    const common = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientY: 200 };
    button.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: 100 }));
    button.dispatchEvent(new PointerEvent('pointermove', { ...common, clientX: 130 }));
    button.dispatchEvent(new PointerEvent('pointercancel', { ...common, clientX: 130 }));
    viewport.scrollLeft -= 2;
    viewport.dispatchEvent(new Event('scroll'));
    button.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerId: 8, clientX: 100 }));
    button.dispatchEvent(new PointerEvent('pointerup', { ...common, pointerId: 8, clientX: 100 }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  expect(await demoMarks(page)).toBe(snapshot);
  await page.waitForTimeout(450);
  await cell(page, 696).tap();
  expect(await demoMarks(page)).toBe(snapshot);
  await cell(page, 696).tap();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
});

test('700-day virtualization removes old nodes without joining taps across a scroll or changing position', async ({ page }) => {
  await openDemo(page);
  const snapshot = await demoMarks(page);
  const original = await cell(page, 696).elementHandle();
  await cell(page, 696).tap();
  // Focus the ribbon itself so the optional focused offscreen button is not retained.
  await cell(page, 696).evaluate((element) => element.blur());
  await scrollDemo(page, 0);
  await expect(cell(page, 0)).toBeInViewport({ ratio: 1 });
  expect(await original.evaluate((element) => element.isConnected)).toBe(false);
  await scrollDemo(page, 100000);
  await cell(page, 696).tap();
  expect(await demoMarks(page)).toBe(snapshot);
  const before = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
  await cell(page, 696).tap();
  await expect(cell(page, 696)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBe(before);
  expect(await page.locator('.day').count()).toBeLessThanOrEqual(201);
  await original.dispose();
});

test('midnight and background resume switch yesterday to protected mode and today to single-tap mode', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-11T23:59:59+03:00') });
  await page.clock.pauseAt(new Date('2026-12-11T23:59:59.900+03:00'));
  await page.goto('./');
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await cell(page, 0).click(); // A pending past-day tap must not survive midnight.
  await page.clock.runFor(200);
  await expect(cell(page, 2)).toHaveAttribute('aria-current', 'date');
  await cell(page, 0).click();
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAttribute('aria-pressed', 'false');
  await cell(page, 2).click();
  await expect(cell(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await page.clock.setSystemTime(new Date('2026-12-13T12:00:00+03:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await cell(page, 2).click();
  await expect(cell(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await cell(page, 3).click();
  await expect(cell(page, 3)).toHaveAttribute('aria-pressed', 'true');
});

test('the first tap after an unobserved midnight uses the current local date before classifying it', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-11T12:00:00+03:00') });
  await page.goto('./');
  await cell(page, 1).click();
  await page.clock.setSystemTime(new Date('2026-12-12T12:00:00+03:00'));
  await cell(page, 1).click();
  await expect(cell(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(cell(page, 2)).toHaveAttribute('aria-current', 'date');
  await cell(page, 2).click();
  await expect(cell(page, 2)).toHaveAttribute('aria-pressed', 'true');
});

test('past-day pairs work offline and preserve schema-v1 marks after reload', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-12-11T12:00:00+03:00') });
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
  await context.setOffline(true);
  await cell(page, 0).tap();
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
  await cell(page, 0).tap();
  await page.reload();
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('life.days')))).toEqual({ version: 1, days: ['2026-12-10'] });
  await cell(page, 0).tap();
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await cell(page, 0).tap();
  await page.reload();
  await expect(cell(page, 0)).toHaveAttribute('aria-pressed', 'false');
});
