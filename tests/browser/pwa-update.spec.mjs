import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFile } from 'node:fs/promises';

const assets = ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src/app.js', 'src/calendar.js', 'src/storage.js', 'src/timeline.js', 'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png' };
const errorsByContext = new WeakMap();
test.beforeEach(async ({ context }) => {
  const errors = [];
  errorsByContext.set(context, errors);
  const observe = (page) => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  };
  context.pages().forEach(observe);
  context.on('page', observe);
});
test.afterEach(async ({ context }) => { expect(errorsByContext.get(context)).toEqual([]); });

async function mutableServer(legacy = false, fixture = 'v0.2.0') {
  const oldAssets = fixture === 'v0.2.0' ? assets : [...assets, 'src/pwa.js'];
  const old = new Map(await Promise.all(oldAssets.map(async (name) => [name, await readFile(new URL(`../fixtures/${fixture}/${name}`, import.meta.url))])));
  const current = new Map(await Promise.all([...assets, 'src/pwa.js'].map(async (name) => [name, await readFile(new URL(`../../dist/${name}`, import.meta.url))])));
  const state = { legacy, revision: 'release-a', failAsset: false, requests: [], failed: 0 };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (!url.pathname.startsWith('/life/')) { response.writeHead(404).end(); return; }
    const name = url.pathname.slice('/life/'.length) || 'index.html';
    state.requests.push({ name, revision: state.legacy ? 'legacy' : state.revision, cacheControl: request.headers['cache-control'] });
    if (!state.legacy && state.failAsset && name === 'src/pwa.js') { state.failed++; response.writeHead(503).end(); return; }
    let content = (state.legacy ? old : current).get(name);
    if (!content) { response.writeHead(404).end(); return; }
    if (!state.legacy && ['js', 'html', 'webmanifest'].includes(name.split('.').pop())) content = content.toString().replace(/\?v=\d+\.\d+\.\d+-[a-f0-9]+/g, `?v=${state.revision}`);
    if (!state.legacy && name === 'sw.js') content = content.toString().replace(/const REVISION = [^;]+;/, `const REVISION = '${state.revision}';`);
    if (!state.legacy && name === 'index.html') content = content.toString().replace('<head>', `<head><meta name="test-release" content="${state.revision}">`);
    response.writeHead(200, { 'Content-Type': types[name.split('.').pop()], 'Cache-Control': name === 'sw.js' ? 'no-store' : 'public, max-age=600', 'X-Test-Release': state.legacy ? 'legacy' : state.revision });
    response.end(content);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { state, url: `http://127.0.0.1:${server.address().port}/life/`, async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); } };
}
async function prepare(page, url) {
  await page.clock.install({ time: new Date('2026-12-11T12:00:00+03:00') });
  await page.goto(url);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
}
async function seedExistingMarks(page) {
  await page.evaluate(async () => {
    localStorage.setItem('life.days', JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-10'] }));
    localStorage.setItem('life.days.recovery', 'original recovery');
    localStorage.setItem('note:unrelated', 'keep');
    window.dispatchEvent(new Event('focus'));
    await caches.open('another-app:keep');
    await caches.open('life:/another-scope/:keep');
  });
  await page.locator('[data-date="2026-12-11"]').click();
  return page.evaluate(() => localStorage.getItem('life.days'));
}
async function assertPreserved(page, snapshot) {
  expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(snapshot);
  expect(await page.evaluate(() => localStorage.getItem('life.days.recovery'))).toBe('original recovery');
  expect(await page.evaluate(() => localStorage.getItem('note:unrelated'))).toBe('keep');
  await expect(page.locator('[data-date="2026-12-10"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-date="2026-12-11"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-date="2025-01-01"]')).toHaveCount(0);
  expect(await page.evaluate(() => caches.has('another-app:keep'))).toBe(true);
  expect(await page.evaluate(() => caches.has('life:/another-scope/:keep'))).toBe(true);
  expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(false);
}
async function stableReloadCount(page, count) {
  await page.evaluate(async () => {
    for (const type of ['focus', 'pageshow', 'online']) window.dispatchEvent(new Event(type));
    document.dispatchEvent(new Event('visibilitychange'));
    await (await navigator.serviceWorker.ready).update();
  });
  await page.waitForTimeout(1200);
  expect(count()).toBe(2);
}

test('installed 0.2.0 reopens offline, then upgrades automatically on online launch', async ({ page, context }) => {
  const server = await mutableServer(true);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepare(page, server.url);
    const snapshot = await seedExistingMarks(page);
    const oldSubtitle = await page.locator('.brand p').textContent();
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.brand p')).toHaveText(oldSubtitle);
    await expect(page.locator('[data-date="2026-12-11"]')).toHaveAttribute('aria-pressed', 'true');
    await page.close();
    server.state.legacy = false;
    server.state.revision = 'upgraded';
    await context.setOffline(false);
    const reopened = await context.newPage();
    await reopened.setViewportSize({ width: 390, height: 844 });
    let navigations = 0;
    reopened.on('framenavigated', (frame) => { if (frame === reopened.mainFrame()) navigations++; });
    // No registration.update(), manual refresh or waiting-worker message: only launch.
    await prepare(reopened, server.url);
    await expect(reopened.locator('meta[name="test-release"]')).toHaveAttribute('content', 'upgraded');
    await expect(reopened.locator('#timeline')).toHaveAttribute('data-ready', 'true');
    await expect(reopened.locator('.brand p')).toHaveText('Дни, которые я захотел отметить так');
    await expect.poll(() => reopened.locator('#selected-date').evaluate((element) => innerHeight - element.getBoundingClientRect().bottom)).toBeCloseTo(24, 0);
    await assertPreserved(reopened, snapshot);
    await stableReloadCount(reopened, () => navigations);
    const resources = await reopened.evaluate(async () => {
      const cache = await caches.open('life:/life/:upgraded');
      const requests = await cache.keys();
      return Promise.all(['index.html', 'styles.css', 'src/app.js', 'src/pwa.js'].map(async (name) => {
        const request = requests.find((entry) => new URL(entry.url).pathname.endsWith(`/${name}`));
        return (await cache.match(request)).headers.get('X-Test-Release');
      }));
    });
    expect(resources).toEqual(['upgraded', 'upgraded', 'upgraded', 'upgraded']);
    expect(await reopened.evaluate(async () => (await caches.keys()).includes('life:/life/:0.2.0-dev'))).toBe(false);
    await context.setOffline(true);
    await reopened.reload();
    await assertPreserved(reopened, snapshot);
  } finally { await server.close(); }
});

test('an open legacy page without controllerchange listeners is updated exactly once', async ({ page }) => {
  const server = await mutableServer(true);
  try {
    let navigations = 0;
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
    await prepare(page, server.url);
    const snapshot = await seedExistingMarks(page);
    server.state.legacy = false;
    server.state.revision = 'legacy-open-upgrade';
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'legacy-open-upgrade');
    await assertPreserved(page, snapshot);
    await stableReloadCount(page, () => navigations);
  } finally { await server.close(); }
});

test('foreground and online events update a current installation without a user refresh', async ({ page, context }) => {
  const server = await mutableServer();
  try {
    let navigations = 0;
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
    await prepare(page, server.url);
    const snapshot = await seedExistingMarks(page);
    await context.setOffline(true);
    server.state.revision = 'release-b';
    await context.setOffline(false);
    await page.evaluate(() => { window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('online')); });
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'release-b');
    await assertPreserved(page, snapshot);
    await stableReloadCount(page, () => navigations);
  } finally { await server.close(); }
});

test('published 0.2.2 automatically upgrades on foreground and gains protected past-day taps without losing marks', async ({ page, context }) => {
  const server = await mutableServer(true, 'v0.2.2');
  try {
    let navigations = 0;
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations++; });
    await prepare(page, server.url);
    const snapshot = await seedExistingMarks(page);
    server.state.legacy = false;
    server.state.revision = 'protected-taps';
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'protected-taps');
    await expect(page.locator('.day[data-highlighted]')).toHaveCount(0);
    expect(await page.locator('[aria-current="date"]').evaluate((button) => getComputedStyle(button).outlineStyle)).toBe('none');
    await assertPreserved(page, snapshot);
    await stableReloadCount(page, () => navigations);
    await context.setOffline(true);
    await page.reload();
    await assertPreserved(page, snapshot);
    const past = page.locator('[data-date="2026-12-10"]');
    await past.click();
    await expect(past).toHaveAttribute('aria-pressed', 'true');
    await expect(past).toHaveAttribute('data-highlighted', 'active');
    expect(await page.evaluate(() => localStorage.getItem('life.days'))).toBe(snapshot);
    await past.click();
    await expect(past).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(past).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.day[data-highlighted]')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('life.days')).days)).toEqual(['2025-01-01', '2026-12-11']);
  } finally { await server.close(); }
});

test('an incomplete update keeps the working offline shell and succeeds when the network recovers', async ({ page, context }) => {
  const server = await mutableServer();
  try {
    await prepare(page, server.url);
    const snapshot = await seedExistingMarks(page);
    server.state.revision = 'release-b';
    server.state.failAsset = true;
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect.poll(() => server.state.failed).toBeGreaterThan(0);
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'release-a');
    await assertPreserved(page, snapshot);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'release-a');
    await assertPreserved(page, snapshot);
    server.state.failAsset = false;
    await context.setOffline(false);
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'release-b');
    await assertPreserved(page, snapshot);
  } finally { await server.close(); }
});
