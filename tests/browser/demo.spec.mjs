import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { DEMO_MARKED_INDICES, DEMO_TODAY } from '../../demo/data.js';
import { dateAtDayIndex, formatDateLabel } from '../../src/calendar.js';

const DEMO_URL = 'http://127.0.0.1:4178/__life_demo__/';
const indexedDay = (page, index) => page.locator(`.day[data-index="${index}"]`);
const errorsByContext = new WeakMap();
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
  await page.goto(DEMO_URL);
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
}
async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function demoMarks(page) {
  return page.evaluate(async () => {
    const { demoStorage } = await import(new URL('./demo/runtime.js', location.href));
    return JSON.parse(demoStorage.getItem('life.days')).days;
  });
}

test('demo starts at day 700 with 35 deterministic marks and leaves the clock and PWA alone', async ({ page }) => {
  await openDemo(page);
  await expect(indexedDay(page, 699)).toBeInViewport({ ratio: 1 });
  await expect(indexedDay(page, 699)).toHaveAttribute('aria-current', 'date');
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(DEMO_TODAY));
  expect(await demoMarks(page)).toEqual(DEMO_MARKED_INDICES.map(dateAtDayIndex));
  expect(Math.abs(await page.evaluate(() => Date.now()) - Date.now())).toBeLessThan(10000);
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((items) => items.length))).toBe(0);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await expect(page.locator('link[rel="manifest"], nav, .month, .weekdays')).toHaveCount(0);
});

test('demo never reads or writes real localStorage, and reload restores its original marks', async ({ page }) => {
  const sentinel = JSON.stringify({ version: 1, days: ['2026-12-10'] });
  await page.addInitScript((original) => {
    const realStorage = window.localStorage;
    realStorage.setItem('life.days', original);
    realStorage.setItem('life.days.recovery', 'preserve recovery');
    window.auditRealStorage = realStorage;
    window.auditStorageAccesses = 0;
    Object.defineProperty(window, 'localStorage', { get() { window.auditStorageAccesses++; throw new Error('Demo attempted to access real storage'); } });
  }, sentinel);
  await openDemo(page);
  await indexedDay(page, 699).click();
  await expect(indexedDay(page, 699)).toHaveAttribute('aria-pressed', 'false');
  await indexedDay(page, 696).dblclick();
  await expect(indexedDay(page, 696)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#selected-date')).toHaveText(formatDateLabel(dateAtDayIndex(696)));
  expect(await page.evaluate(() => window.auditStorageAccesses)).toBe(0);
  expect(await page.evaluate(() => window.auditRealStorage.getItem('life.days'))).toBe(sentinel);
  expect(await page.evaluate(() => window.auditRealStorage.getItem('life.days.recovery'))).toBe('preserve recovery');
  await page.reload();
  await expect(indexedDay(page, 699)).toHaveAttribute('aria-pressed', 'true');
  await expect(indexedDay(page, 696)).toHaveAttribute('aria-pressed', 'false');
  expect(await demoMarks(page)).toEqual(DEMO_MARKED_INDICES.map(dateAtDayIndex));
  expect(await page.evaluate(() => window.auditStorageAccesses)).toBe(0);
});

test('opening and using demo preserves the real application origin and recovery data', async ({ page }) => {
  const original = JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-10'] });
  await page.goto('http://127.0.0.1:4176/');
  await page.evaluate((data) => {
    localStorage.setItem('life.days', data);
    localStorage.setItem('life.days.recovery', 'original recovery');
  }, original);
  await openDemo(page);
  await indexedDay(page, 699).click();
  await indexedDay(page, 696).dblclick();
  await page.goto('http://127.0.0.1:4176/');
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(original);
  expect(await page.evaluate(() => localStorage.getItem('life.days.recovery'))).toBe('original recovery');
});

test.describe('demo desktop wheel input', () => {
  test.use({ isMobile: false, hasTouch: false });
  test('vertical wheel and horizontal trackpad input scroll 700 days without marks or layout movement', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDemo(page);
    const strip = await page.locator('#timeline').boundingBox();
    const brand = await page.locator('.brand').boundingBox();
    const label = await page.locator('#selected-date').boundingBox();
    await page.mouse.move(strip.x + strip.width / 2, strip.y + 20);
    const first = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
    await page.mouse.wheel(0, -196);
    await expect.poll(() => page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBeLessThan(first);
    const middle = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
    await page.mouse.wheel(-100, 0);
    await expect.poll(() => page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBeLessThan(middle);
    expect(await page.locator('.brand').boundingBox()).toEqual(brand);
    expect(await page.locator('#selected-date').boundingBox()).toEqual(label);
    expect(await demoMarks(page)).toEqual(DEMO_MARKED_INDICES.map(dateAtDayIndex));
  });
});

test('all 700 days are reachable in order without duplicate, missing or invented cells', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  const seen = new Map();
  const max = await page.locator('#timeline').evaluate((element) => element.scrollWidth - element.clientWidth);
  const positions = Array.from({ length: Math.ceil(max / 280) + 1 }, (_, step) => Math.min(step * 280, max));
  for (const left of positions) {
    await page.locator('#timeline').evaluate((element, value) => { element.scrollLeft = value; }, left);
    await settle(page);
    const sample = await page.locator('.day').evaluateAll((elements) => elements.map((element) => ({ index: Number(element.dataset.index), key: element.dataset.date, marked: element.getAttribute('aria-pressed') === 'true', top: element.offsetTop, left: element.offsetLeft })));
    expect(sample.length).toBeLessThanOrEqual(201);
    expect(new Set(sample.map(({ index }) => index)).size).toBe(sample.length);
    for (let offset = 0; offset < sample.length; offset++) {
      const cell = sample[offset];
      if (offset) expect(cell.index).toBe(sample[offset - 1].index + 1);
      expect(cell.key).toBe(dateAtDayIndex(cell.index));
      expect(cell.top).toBe(4 + cell.index % 5 * 49);
      expect(cell.left).toBe(4 + Math.floor(cell.index / 5) * 49);
      seen.set(cell.index, cell);
    }
  }
  expect([...seen.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 700 }, (_, index) => index));
  expect([...seen.values()].filter(({ marked }) => marked).map(({ index }) => index).sort((a, b) => a - b)).toEqual(DEMO_MARKED_INDICES);
  expect(await demoMarks(page)).toHaveLength(35);
});

test('loading earlier days, marking, and keyboard navigation preserve the intended position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  await page.locator('#timeline').evaluate((element) => { element.scrollLeft = 3000; });
  await settle(page);
  const before = await indexedDay(page, 310).boundingBox();
  await page.locator('#timeline').evaluate((element) => { element.scrollLeft = 2940; });
  await settle(page);
  const after = await indexedDay(page, 310).boundingBox();
  expect(after.x - before.x).toBeCloseTo(60, 0);
  await indexedDay(page, 305).dblclick();
  expect(await page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBe(2940);
  await expect(indexedDay(page, 305)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Home');
  await expect(indexedDay(page, 0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(indexedDay(page, 699)).toBeFocused();
  await expect(indexedDay(page, 699)).toBeInViewport({ ratio: 1 });
});

test('mouse dragging and touch movement in demo do not produce accidental marks', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  const label = await page.locator('#selected-date').textContent();
  const strip = await page.locator('#timeline').boundingBox();
  const before = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
  await page.mouse.move(strip.x + 70, strip.y + 70);
  await page.mouse.down();
  await page.mouse.move(strip.x + 230, strip.y + 70, { steps: 10 });
  await page.mouse.up();
  expect(await page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBeLessThan(before - 100);
  expect(await demoMarks(page)).toEqual(DEMO_MARKED_INDICES.map(dateAtDayIndex));
  await expect(page.locator('.day[data-highlighted]')).toHaveCount(0);
  await expect(page.locator('#selected-date')).toHaveText(label);
  if (browserName === 'chromium') {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const start = await page.locator('#timeline').evaluate((element) => element.scrollLeft);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: strip.x + 70, y: strip.y + 70 }] });
    for (let step = 1; step <= 10; step++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: strip.x + 70 + step * 17, y: strip.y + 70 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => page.locator('#timeline').evaluate((element) => element.scrollLeft)).toBeLessThan(start - 50);
    await session.detach();
  } else {
    await page.evaluate(() => {
      const viewport = document.querySelector('#timeline');
      const button = document.querySelector(`[data-index="${Math.ceil(viewport.scrollLeft / 49) * 5}"]`);
      const common = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientY: 200 };
      button.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: 100 }));
      button.dispatchEvent(new PointerEvent('pointermove', { ...common, clientX: 180 }));
      viewport.scrollLeft -= 80;
      button.dispatchEvent(new PointerEvent('pointercancel', { ...common, clientX: 180 }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
  }
  expect(await demoMarks(page)).toEqual(DEMO_MARKED_INDICES.map(dateAtDayIndex));
  await expect(page.locator('.day[data-highlighted]')).toHaveCount(0);
  await expect(page.locator('#selected-date')).toHaveText(label);
});

test('demo layout matches production geometry at every audit viewport', async ({ page }) => {
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await openDemo(page);
    await expect(indexedDay(page, 699)).toBeInViewport({ ratio: 1 });
    const capture = () => page.evaluate(() => {
      const properties = (selector) => {
        const element = document.querySelector(selector);
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, font: style.fontSize, radius: style.borderRadius };
      };
      return { brand: properties('.brand'), title: properties('h1'), subtitle: properties('.brand p'), strip: properties('#timeline'), label: properties('#selected-date'), cell: { width: document.querySelector('.day').offsetWidth, height: document.querySelector('.day').offsetHeight, radius: getComputedStyle(document.querySelector('.day')).borderRadius }, pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight };
    });
    const demo = await capture();
    expect(demo.pageWidth).toBeLessThanOrEqual(width);
    expect(demo.pageHeight).toBeLessThanOrEqual(height);
    expect(demo.cell).toEqual({ width: 42, height: 42, radius: '8px' });
    await page.clock.install({ time: new Date(Date.UTC(2026, 11, 709, 9)) });
    await page.goto('http://127.0.0.1:4176/');
    await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
    const production = await capture();
    expect(production).toEqual(demo);
  }
});

test('production excludes demo entry points and ignores demo URL parameters', async ({ page, request }) => {
  for (const path of ['demo/data.js', 'demo/runtime.js', 'demo/server.mjs', '__life_demo__/', 'scripts/demo.mjs']) expect((await request.get(`http://127.0.0.1:4176/${path}`)).status()).toBe(404);
  const directories = await readdir(new URL('../../dist/', import.meta.url));
  expect(directories).not.toContain('demo');
  expect(directories).not.toContain('audit');
  expect(directories).not.toContain('scripts');
  const source = await readFile(new URL('../../src/app.js', import.meta.url), 'utf8');
  const production = await readFile(new URL('../../dist/src/app.js', import.meta.url), 'utf8');
  expect(production.replace(/\?v=\d+\.\d+\.\d+-[a-f0-9]+(?=['"])/g, '')).toBe(source);
  expect(production).not.toContain('demoStorage');
  expect(production).not.toContain('demoToday');
  await page.clock.install({ time: new Date('2026-12-10T12:00:00+03:00') });
  await page.goto('http://127.0.0.1:4176/?demo=1&days=700');
  await expect(page.locator('.day')).toHaveCount(1);
  await expect(indexedDay(page, 0)).toHaveAttribute('aria-pressed', 'false');
});
