import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../../scripts/serve.mjs';

const day = (page, key) => page.locator(`.day[data-date="${key}"]`);
const indexedDay = (page, index) => page.locator(`.day[data-index="${index}"]`);
const endDate = (count) => new Date(Date.UTC(2026, 11, 10 + count - 1, 9));
const keyForCount = (count) => endDate(count).toISOString().slice(0, 10);
const errorsByContext = new WeakMap();
function observePage(target, errors) {
  target.on('pageerror', (error) => errors.push(error.message));
  target.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
}

test.beforeEach(async ({ page, context }) => {
  const errors = [];
  errorsByContext.set(context, errors);
  const observe = (target) => observePage(target, errors);
  observe(page);
  context.on('page', observe);
  await page.clock.install({ time: endDate(1) });
});
test.afterEach(async ({ context }) => { expect(errorsByContext.get(context)).toEqual([]); });

async function openHistory(page, count, url = './') {
  await page.clock.setSystemTime(endDate(count));
  await page.goto(url);
  await expect(page.locator('#timeline')).toHaveAttribute('data-ready', 'true');
}
async function scrollTo(page, left) {
  await page.locator('#timeline').evaluate((element, value) => { element.scrollLeft = value; }, left);
  await page.clock.runFor(50);
}
async function position(page) {
  return page.locator('#timeline').evaluate((element) => ({ left: element.scrollLeft, width: element.clientWidth, total: element.scrollWidth }));
}
async function waitForOfflineReady(page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
}

for (const count of [1, 5, 6, 30, 200, 365, 700, 3653, 10000, 10001]) {
  test(`history of ${count} days has only real cells, five rows and opens at its end`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openHistory(page, count);
    const last = day(page, keyForCount(count));
    await expect(last).toHaveAttribute('aria-current', 'date');
    await expect(last).toBeInViewport({ ratio: 1 });
    const state = await page.evaluate(() => {
      const viewport = document.querySelector('#timeline');
      const track = document.querySelector('#timeline-track');
      const bounds = viewport.getBoundingClientRect();
      const cells = [...track.children].map((element) => ({ index: Number(element.dataset.index), key: element.dataset.date, text: element.textContent, left: element.offsetLeft, top: element.offsetTop }));
      return { cells, left: viewport.scrollLeft, max: viewport.scrollWidth - viewport.clientWidth, trackWidth: track.offsetWidth, firstScreenLeft: track.firstElementChild.getBoundingClientRect().left - bounds.left };
    });
    expect(state.cells.length).toBe(count <= 200 ? count : 200 - ((5 - count % 5) % 5));
    expect(state.left).toBeCloseTo(Math.max(0, state.max), 0);
    expect(state.trackWidth).toBe(8 + Math.ceil(count / 5) * 49 - 7);
    for (const cell of state.cells) {
      expect(cell.index).toBeGreaterThanOrEqual(0);
      expect(cell.index).toBeLessThan(count);
      expect(cell.key >= '2026-12-10' && cell.key <= keyForCount(count)).toBe(true);
      expect(cell.text).toBe('');
      expect(cell.left).toBe(4 + Math.floor(cell.index / 5) * 49);
      expect(cell.top).toBe(4 + (cell.index % 5) * 49);
    }
    if (count <= 30) expect(state.firstScreenLeft).toBe(4);
    await expect(page.locator('nav, .month, .weekdays, #selected-year')).toHaveCount(0);
    await expect(page.locator('#selected-date')).not.toBeEmpty();
    expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
  });
}

test('a tap toggles immediately, selects a date, persists and reload selects today', async ({ page }) => {
  await openHistory(page, 30);
  await expect(page.locator('#selected-date')).toHaveText('8 января 2027');
  await day(page, '2026-12-10').click();
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#selected-date')).toHaveText('10 декабря 2026');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('life.days')))).toEqual({ version: 1, days: ['2026-12-10'] });
  await day(page, '2026-12-10').click();
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'false');
  await day(page, '2026-12-12').click();
  await page.reload();
  await expect(day(page, '2026-12-12')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#selected-date')).toHaveText('8 января 2027');
});

test('keyboard reaches the complete virtual history and Enter/Space toggle dates', async ({ page }) => {
  await openHistory(page, 10001);
  await page.keyboard.press('Tab');
  await expect(indexedDay(page, 10000)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(indexedDay(page, 0)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(indexedDay(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(indexedDay(page, 0)).toHaveAccessibleName('10 декабря 2026');
  await page.keyboard.press('ArrowDown');
  await expect(indexedDay(page, 1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(indexedDay(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(indexedDay(page, 6)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(indexedDay(page, 0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(indexedDay(page, 10000)).toBeFocused();
  await expect(indexedDay(page, 10000)).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.day').count()).toBeLessThanOrEqual(236);
});

test('virtualization exposes every range and retains anchor position during loading and marking', async ({ page }) => {
  await openHistory(page, 10001);
  for (const left of [0, 500, 5000, 30000, 70000]) {
    await scrollTo(page, left);
    const current = await position(page);
    const firstVisible = Math.ceil(current.left / 49) * 5;
    await expect(indexedDay(page, firstVisible)).toBeAttached();
    expect(await page.locator('.day').count()).toBeLessThanOrEqual(236);
    const indices = await page.locator('.day').evaluateAll((elements) => elements.map((element) => Number(element.dataset.index)));
    expect(indices.every((value, index) => index === 0 || value === indices[index - 1] + 1)).toBe(true);
  }
  await scrollTo(page, 30000);
  const index = Math.ceil(30000 / 49) * 5;
  const before = await indexedDay(page, index).boundingBox();
  await scrollTo(page, 29940);
  const after = await indexedDay(page, index).boundingBox();
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect((await position(page)).left).toBeCloseTo(29940, 0);
  const visible = Math.ceil(29940 / 49) * 5;
  await indexedDay(page, visible).click();
  expect((await position(page)).left).toBeCloseTo(29940, 0);
  await expect(indexedDay(page, visible)).toHaveAttribute('aria-pressed', 'true');
});

test.describe('desktop scrolling', () => {
test.use({ isMobile: false, hasTouch: false });
test('mouse wheel and trackpad scroll only the strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page, 365);
  const brandBefore = await page.locator('.brand').boundingBox();
  const labelBefore = await page.locator('#selected-date').boundingBox();
  const bounds = await page.locator('#timeline').boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 20);
  const initial = (await position(page)).left;
  await page.mouse.wheel(0, -196);
  await expect.poll(async () => (await position(page)).left).toBeLessThan(initial);
  const middle = (await position(page)).left;
  await page.mouse.wheel(-100, 0);
  await expect.poll(async () => (await position(page)).left).toBeLessThan(middle);
  expect(await page.locator('.brand').boundingBox()).toEqual(brandBefore);
  expect(await page.locator('#selected-date').boundingBox()).toEqual(labelBefore);
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
});
});

test('mouse dragging scrolls without marking and the next intentional tap works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page, 365);
  const bounds = await page.locator('#timeline').boundingBox();
  const initial = (await position(page)).left;
  await page.mouse.move(bounds.x + 80, bounds.y + 20);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 240, bounds.y + 20, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await position(page)).left).toBeLessThan(initial - 100);
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
  const index = Math.ceil((await position(page)).left / 49) * 5;
  await indexedDay(page, index).click();
  await expect(indexedDay(page, index)).toHaveAttribute('aria-pressed', 'true');
});

test('touch movement and cancellation suppress clicks, with a native swipe in Chromium', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page, 365);
  await page.evaluate(() => {
    const viewport = document.querySelector('#timeline');
    const index = Math.ceil(viewport.scrollLeft / 49) * 5;
    const button = document.querySelector(`[data-index="${index}"]`);
    const common = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientY: 200 };
    button.dispatchEvent(new PointerEvent('pointerdown', { ...common, clientX: 100 }));
    button.dispatchEvent(new PointerEvent('pointermove', { ...common, clientX: 180 }));
    viewport.scrollLeft -= 80;
    viewport.dispatchEvent(new Event('scroll'));
    button.dispatchEvent(new PointerEvent('pointercancel', { ...common, clientX: 180 }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
  if (browserName === 'chromium') {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const bounds = await page.locator('#timeline').boundingBox();
    const before = (await position(page)).left;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + 70, y: bounds.y + 70 }] });
    for (let step = 1; step <= 10; step++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bounds.x + 70 + step * 17, y: bounds.y + 70 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await position(page)).left).toBeLessThan(before - 50);
    expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBeNull();
    await session.detach();
  }
});

test('responsive five-row layout has square cells and no page overflow or clipped content', async ({ page }) => {
  await openHistory(page, 365);
  for (const [width, height] of [[320, 568], [375, 667], [390, 664], [430, 740], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#timeline')).toBeVisible();
    const state = await page.evaluate(() => {
      const cell = document.querySelector('.day');
      return { pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight, width: innerWidth, height: innerHeight, size: [cell.offsetWidth, cell.offsetHeight], radius: getComputedStyle(cell).borderRadius, rows: new Set([...document.querySelectorAll('.day')].map((element) => element.offsetTop)).size };
    });
    expect(state.pageWidth).toBeLessThanOrEqual(state.width);
    expect(state.size).toEqual([42, 42]);
    expect(state.radius).toBe('8px');
    expect(state.rows).toBe(5);
    if (height >= 568) expect(state.pageHeight).toBeLessThanOrEqual(state.height);
  }
  await scrollTo(page, 1000);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await position(page)).left).toBeCloseTo(1000, 0);
  await page.setViewportSize({ width: 390, height: 240 });
  await page.locator('#selected-date').scrollIntoViewIfNeeded();
  await expect(page.locator('#selected-date')).toBeInViewport();
  await page.locator('h1').scrollIntoViewIfNeeded();
  await expect(page.locator('h1')).toBeInViewport();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.day').first()).toHaveCSS('transition-duration', '0s');
});

test('local midnight adds exactly one day and a new column without dummy cells', async ({ page }) => {
  await page.clock.pauseAt(new Date('2026-12-14T23:59:59+03:00'));
  await page.goto('./');
  await expect(page.locator('.day')).toHaveCount(5);
  await page.clock.runFor(1500);
  await expect(page.locator('.day')).toHaveCount(6);
  await expect(day(page, '2026-12-15')).toHaveAttribute('aria-current', 'date');
  await expect(page.locator('#selected-date')).toHaveText('15 декабря 2026');
  await day(page, '2026-12-10').click();
  await page.clock.setSystemTime(new Date('2027-01-01T12:00:00+03:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(page.locator('.day')).toHaveCount(23);
  await expect(day(page, '2027-01-01')).toHaveAttribute('aria-current', 'date');
  await expect(page.locator('#selected-date')).toHaveText('10 декабря 2026');
});

test('new days do not move a user browsing the past', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.pauseAt(new Date('2027-12-09T23:59:59+03:00'));
  await page.goto('./');
  await scrollTo(page, 1000);
  const width = await page.locator('#timeline-track').evaluate((element) => element.offsetWidth);
  await page.clock.runFor(1500);
  await expect(page.locator('#timeline-track')).toHaveCSS('width', `${width + 49}px`);
  expect((await position(page)).left).toBeCloseTo(1000, 0);
});

test('leap days, clock rollback and background resume keep stored marks', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2028-02-28T12:00:00+03:00'));
  await page.goto('./');
  await page.clock.setSystemTime(new Date('2028-02-29T12:00:00+03:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(day(page, '2028-02-29')).toHaveAttribute('aria-current', 'date');
  await day(page, '2028-02-29').click();
  await page.clock.setSystemTime(new Date('2028-02-28T12:00:00+03:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(day(page, '2028-02-29')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('life.days')).days)).toContain('2028-02-29');
  await page.clock.setSystemTime(new Date('2028-03-01T12:00:00+03:00'));
  await page.clock.runFor(60050);
  await expect(day(page, '2028-03-01')).toHaveAttribute('aria-current', 'date');
  await expect(day(page, '2028-02-29')).toHaveAttribute('aria-pressed', 'true');
});

test('time zones change the current civil date, including an empty pre-LIFE. history', async ({ browser, page, context, browserName }) => {
  for (const [zone, count, label] of [['America/Los_Angeles', 0, '9 декабря 2026'], ['Europe/Moscow', 1, '10 декабря 2026'], ['Asia/Tokyo', 1, '10 декабря 2026']]) {
    const isolated = await browser.newContext({ timezoneId: zone });
    const target = await isolated.newPage();
    observePage(target, errorsByContext.get(context));
    await target.clock.install({ time: new Date('2026-12-10T00:30:00Z') });
    await target.goto('http://127.0.0.1:4175/LifeApp/');
    await expect(target.locator('.day')).toHaveCount(count);
    await expect(target.locator('#selected-date')).toHaveText(label);
    await isolated.close();
  }
  if (browserName === 'chromium') {
    // Own the timezone override in one CDP session, separate from Playwright's fixture override.
    const liveContext = await browser.newContext({ timezoneId: '' });
    const target = await liveContext.newPage();
    observePage(target, errorsByContext.get(context));
    await target.clock.install({ time: new Date('2026-12-10T00:30:00Z') });
    const session = await liveContext.newCDPSession(target);
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Moscow' });
    await target.goto('http://127.0.0.1:4175/LifeApp/');
    await expect(target.locator('.day')).toHaveCount(1);
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' });
    await target.clock.runFor(60050);
    await expect(target.locator('.day')).toHaveCount(0);
    await session.detach();
    await liveContext.close();
  }
});

test('legacy pre-start and future marks stay stored but never appear in the strip', async ({ page }) => {
  const original = JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-09', '2026-12-10', '2027-01-01'] });
  await page.addInitScript((data) => {
    if (!localStorage.getItem('test-seeded')) { localStorage.setItem('life.days', data); localStorage.setItem('test-seeded', 'true'); }
  }, original);
  await openHistory(page, 1);
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(original);
  await expect(page.locator('.day')).toHaveCount(1);
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
  await day(page, '2026-12-10').click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('life.days')).days)).toEqual(['2025-01-01', '2026-12-09', '2027-01-01']);
  await page.reload();
  await expect(page.locator('.day')).toHaveCount(1);
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'false');
});

test('damaged data recovers without crashing or losing its original', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('test-seeded')) { localStorage.setItem('life.days', '{broken'); localStorage.setItem('test-seeded', 'true'); }
  });
  await openHistory(page, 1);
  await expect(page.locator('#notice')).toBeVisible();
  await day(page, '2026-12-10').click();
  await expect(page.locator('#notice')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('life.days.recovery'))).toBe('{broken');
  await page.reload();
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
});

test('write failure keeps the visible state honest', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  await openHistory(page, 1);
  await day(page, '2026-12-10').click();
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#notice')).toContainText('Не удалось сохранить');
});

test('marks synchronize between tabs without changing the historical scroll position', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page, 365);
  await scrollTo(page, 0);
  const second = await context.newPage();
  await second.clock.install({ time: endDate(365) });
  await second.goto('http://127.0.0.1:4175/LifeApp/');
  await scrollTo(second, 0);
  await day(page, '2026-12-10').click();
  await expect(day(second, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
  await day(second, '2026-12-11').click();
  await expect(day(page, '2026-12-11')).toHaveAttribute('aria-pressed', 'true');
  expect((await position(page)).left).toBe(0);
  await second.close();
});

test('manifest, icons and full offline app work in a repository subdirectory', async ({ page, context }) => {
  await openHistory(page, 30);
  await waitForOfflineReady(page);
  const pwa = await page.evaluate(async () => {
    const url = document.querySelector('link[rel="manifest"]').href;
    const manifest = await (await fetch(url)).json();
    const icons = await Promise.all(manifest.icons.map(async (icon) => {
      const response = await fetch(new URL(icon.src, url));
      return { status: response.status, type: response.headers.get('content-type'), bytes: (await response.arrayBuffer()).byteLength };
    }));
    const keys = await caches.keys();
    const cache = await caches.open(keys.find((key) => key.startsWith('life:/LifeApp/:')));
    return { manifest, icons, files: (await cache.keys()).map((request) => new URL(request.url).pathname), scope: (await navigator.serviceWorker.ready).scope };
  });
  expect(pwa.manifest.display).toBe('standalone');
  expect(pwa.manifest.start_url).toBe('./');
  expect(pwa.scope).toBe('http://127.0.0.1:4175/LifeApp/');
  expect(pwa.files).toHaveLength(13);
  expect(pwa.files).toContain('/LifeApp/src/timeline.js');
  expect(pwa.files.every((path) => path.startsWith('/LifeApp/'))).toBe(true);
  for (const icon of pwa.icons) { expect(icon.status).toBe(200); expect(icon.type).toBe('image/png'); expect(icon.bytes).toBeGreaterThan(100); }
  await day(page, '2026-12-10').click();
  await context.setOffline(true);
  await page.reload();
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
  await day(page, '2027-01-01').click();
  await page.goto('./index.html?standalone=1');
  await expect(day(page, '2027-01-01')).toHaveAttribute('aria-pressed', 'true');
});

test('a fresh window reopens the cached application offline', async ({ page, context }) => {
  await openHistory(page, 1);
  await waitForOfflineReady(page);
  await day(page, '2026-12-10').click();
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await reopened.clock.install({ time: endDate(1) });
  await reopened.goto('http://127.0.0.1:4175/LifeApp/');
  await expect(day(reopened, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
});

test('root deployment also supports offline reload', async ({ page, context }) => {
  await openHistory(page, 6, 'http://127.0.0.1:4176/');
  await waitForOfflineReady(page);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe('http://127.0.0.1:4176/');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.day')).toHaveCount(6);
});

test('a PWA update waits for closing and keeps schema-v1 marks and unrelated caches', async ({ page, context }) => {
  let release = 'first';
  const directory = fileURLToPath(new URL('../../dist/', import.meta.url));
  const staticHandler = createStaticServer({ directory }).listeners('request')[0];
  const worker = await readFile(new URL('../../dist/sw.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../../dist/index.html', import.meta.url), 'utf8');
  const server = http.createServer((request, response) => {
    if (request.url === '/sw.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      response.end(worker.replace(/const REVISION = [^;]+;/, `const REVISION = '${release}';`));
    } else if (request.url === '/' || request.url === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      response.end(html.replace('<head>', `<head><meta name="test-release" content="${release}">`));
    } else staticHandler(request, response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  try {
    await openHistory(page, 1, origin);
    await waitForOfflineReady(page);
    await page.evaluate(() => { localStorage.setItem('life.days', JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-09'] })); window.dispatchEvent(new Event('focus')); });
    await day(page, '2026-12-10').click();
    await page.evaluate(() => caches.open('another-app:keep'));
    release = 'second';
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
      if (!registration.waiting) await new Promise((resolve) => {
        const worker = registration.installing;
        if (!worker) { resolve(); return; }
        worker.addEventListener('statechange', () => { if (worker.state === 'installed') resolve(); });
      });
    });
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
    await page.close();
    const reopened = await context.newPage();
    await reopened.clock.install({ time: endDate(1) });
    await reopened.goto(origin);
    await expect.poll(() => reopened.evaluate(async () => {
      const keys = await caches.keys();
      return keys.includes('life:/:second') && !keys.includes('life:/:first');
    })).toBe(true);
    await reopened.reload();
    await expect(reopened.locator('meta[name="test-release"]')).toHaveAttribute('content', 'second');
    await expect(day(reopened, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
    await expect(reopened.locator('.day')).toHaveCount(1);
    expect(await reopened.evaluate(() => JSON.parse(localStorage.getItem('life.days')))).toEqual({ version: 1, days: ['2025-01-01', '2026-12-09', '2026-12-10'] });
    expect(await reopened.evaluate(() => caches.has('another-app:keep'))).toBe(true);
    await context.setOffline(true);
    await reopened.reload();
    await expect(day(reopened, '2026-12-10')).toHaveAttribute('aria-pressed', 'true');
    await reopened.close();
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
});
