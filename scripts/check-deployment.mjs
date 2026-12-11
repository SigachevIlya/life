import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit, devices } from '@playwright/test';
import { elapsedDays } from '../src/calendar.js';

const base = new URL(process.argv[2] || 'http://127.0.0.1:4177/life/');
assert.ok(['http:', 'https:'].includes(base.protocol));
assert.ok(base.pathname.endsWith('/'), 'Use the application URL with a trailing slash');
const results = [];
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
for (const [engine, options] of [[chromium, { viewport: { width: 1440, height: 900 } }], [webkit, devices['iPhone 13']]]) {
  const browser = await engine.launch();
  try {
    // Non-persistent contexts isolate every test mark from user data.
    const context = await browser.newContext({ ...options, timezoneId: 'Europe/Moscow', locale: 'ru-RU' });
    const errors = [];
    const observe = (target) => {
      target.on('pageerror', (error) => errors.push(error.message));
      target.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    };
    context.on('page', observe);
    const page = await context.newPage();
    const response = await page.goto(new URL('?demo=1&days=700', base).href);
    assert.equal(response.status(), 200);
    await page.locator('#timeline[data-ready="true"]').waitFor();
    assert.equal(await page.locator('h1').textContent(), 'LIFE.');
    assert.equal((await page.locator('.brand p').textContent()).trim(), 'Дни, которые я захотел отметить так');
    const initial = await page.evaluate(async () => {
      const { localDateKey, LIFE_START_DATE } = await import(new URL('./src/calendar.js', location.href));
      const viewport = document.querySelector('#timeline');
      const today = localDateKey();
      const last = document.querySelector(`[data-date="${today}"]`);
      const bounds = viewport.getBoundingClientRect();
      const rect = last?.getBoundingClientRect();
      return {
        today, start: LIFE_START_DATE, storage: localStorage.getItem('life.days'),
        marked: document.querySelectorAll('.day[aria-pressed="true"]').length,
        cells: [...document.querySelectorAll('.day')].map((element) => element.dataset.date),
        lastVisible: Boolean(rect && rect.left >= bounds.left && rect.right <= bounds.right),
        secure: isSecureContext,
        highlighted: document.querySelectorAll('.day[data-highlighted]').length,
        visibleContours: [...document.querySelectorAll('.day')].filter((element) => getComputedStyle(element).outlineStyle !== 'none' || getComputedStyle(element, '::after').opacity !== '0').length,
      };
    });
    assert.equal(initial.start, '2026-12-10');
    assert.equal(initial.storage, null, 'Fresh browser must not receive any seeded marks');
    assert.equal(initial.marked, 0);
    assert.equal(initial.highlighted, 0);
    assert.equal(initial.visibleContours, 0);
    assert.ok(initial.secure);
    assert.ok(initial.cells.every((key) => key >= initial.start && key <= initial.today));
    const days = elapsedDays(initial.today);
    if (days) assert.ok(initial.lastVisible, 'Current day must be fully visible');
    if (days <= 200) assert.equal(initial.cells.length, days);
    assert.ok(initial.cells.length <= 236);

    const pwa = await page.evaluate(async () => {
      const manifestURL = document.querySelector('link[rel="manifest"]').href;
      const response = await fetch(manifestURL);
      const manifest = await response.json();
      const icons = await Promise.all([...manifest.icons.map((icon) => new URL(icon.src, manifestURL).href), document.querySelector('link[rel="apple-touch-icon"]').href].map(async (url) => {
        const result = await fetch(url);
        return { url, status: result.status, bytes: (await result.arrayBuffer()).byteLength };
      }));
      await Promise.race([
        (async () => {
          await navigator.serviceWorker.ready;
          if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker readiness timeout')), 25000)),
      ]);
      const registration = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((key) => key.startsWith(`life:${new URL(registration.scope).pathname}:`)));
      return { manifest, manifestURL, icons, scope: registration.scope, files: (await cache.keys()).map((request) => request.url) };
    });
    assert.equal(pwa.manifest.display, 'standalone');
    assert.equal(new URL(pwa.manifest.start_url, pwa.manifestURL).href, base.href);
    assert.equal(new URL(pwa.manifest.scope, pwa.manifestURL).href, base.href);
    assert.equal(pwa.scope, base.href);
    assert.equal(pwa.files.length, 14);
    assert.ok(pwa.files.every((url) => url.startsWith(base.href)));
    for (const icon of pwa.icons) { assert.equal(icon.status, 200); assert.ok(icon.bytes > 100); }
    const worker = await context.request.get(new URL('sw.js', base).href);
    assert.equal(worker.status(), 200);
    const revision = (await worker.text()).match(/const REVISION = ["']([^"']+)["']/)?.[1];
    assert.ok(revision?.startsWith(`${version}-`));
    assert.match(revision.slice(version.length + 1), /^[a-f0-9]+$/);
    for (const path of ['demo/data.js', 'demo/runtime.js', '__life_demo__/', 'scripts/demo.mjs', 'package.json']) {
      assert.equal((await context.request.get(new URL(path, base).href)).status(), 404, `Development file is publicly available: ${path}`);
    }
    for (const width of [320, 375, 390, 430, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok(await page.locator('h1').isVisible());
      assert.ok(await page.locator('#selected-date').isVisible());
      const bottomGap = await page.evaluate(() => {
        const date = document.querySelector('#selected-date').getBoundingClientRect();
        const padding = parseFloat(getComputedStyle(document.querySelector('.life')).paddingBottom);
        return innerHeight - date.bottom - padding;
      });
      assert.ok(Math.abs(bottomGap) < 1, 'Selected date must stay at the bottom safe-area offset');
    }
    if (days) {
      const selector = `.day[data-date="${initial.today}"]`;
      await page.locator(selector).click();
      assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator(selector).getAttribute('data-highlighted'), 'active');
      await page.reload();
      await page.locator('#timeline[data-ready="true"]').waitFor();
      assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.day[data-highlighted]').count(), 0);
      await page.locator(selector).click();
      assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'false');
      await context.setOffline(true);
      await page.reload();
      await page.locator('#timeline[data-ready="true"]').waitFor();
      assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'false');
      await page.locator(selector).click();
      await page.reload();
      await page.locator('#timeline[data-ready="true"]').waitFor();
      assert.equal(await page.locator(selector).getAttribute('aria-pressed'), 'true');
      const reopened = await context.newPage();
      await reopened.goto(base.href);
      await reopened.locator('#timeline[data-ready="true"]').waitFor();
      assert.equal(await reopened.locator(selector).getAttribute('aria-pressed'), 'true');
    } else {
      await context.setOffline(true);
      await page.reload();
      await page.locator('#timeline[data-ready="true"]').waitFor();
      assert.equal(await page.locator('.day').count(), 0);
    }
    assert.deepEqual(errors, [], 'Browser page or console error');
    results.push({ engine: engine.name(), url: base.href, today: initial.today, totalDays: days, seededMarks: initial.marked, scope: pwa.scope, cachedResources: pwa.files.length, layout: 'PASS', persistence: days ? 'PASS' : 'no available day', offline: 'PASS', errors });
    await context.close();
  } finally { await browser.close(); }
}
console.log(JSON.stringify({ version, checks: results }, null, 2));
