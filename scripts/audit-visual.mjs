import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from '@playwright/test';
import { createDemoServer, DEMO_BASE_PATH } from '../demo/server.mjs';
import { createStaticServer } from './serve.mjs';
import { DEMO_TODAY } from '../demo/data.js';
import { dateAtDayIndex } from '../src/calendar.js';

const root = new URL('../', import.meta.url);
const output = new URL('audit/', root);
await mkdir(new URL('screenshots/', output), { recursive: true });
const demoServer = createDemoServer();
const productionServer = createStaticServer({ directory: fileURLToPath(new URL('dist/', root)) });
async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return `http://127.0.0.1:${server.address().port}/`;
}
const browsers = [];
const errors = [];
function observe(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
}
const report = {
  generatedAtUTC: new Date().toISOString(), node: process.version, platform: process.platform,
  playwright: JSON.parse(await readFile(new URL('node_modules/@playwright/test/package.json', root), 'utf8')).version,
  demo: { days: 700, initialMarks: 35, today: DEMO_TODAY, storage: 'in-memory; fresh on reload' },
  visual: [], performance: [],
  scope: 'DOM bounds, sampled scroll stability, chronology and screenshots. Physical-device FPS, memory usage and iOS inertia are not measured.',
};
try {
  const demoURL = `${await listen(demoServer)}${DEMO_BASE_PATH.slice(1)}`;
  const productionURL = await listen(productionServer);
  const chrome = await chromium.launch(); browsers.push(chrome);
  const safari = await webkit.launch(); browsers.push(safari);
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [1440, 900]]) {
    const mobile = width < 739;
    const browser = mobile ? safari : chrome;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, timezoneId: 'Europe/Moscow', locale: 'ru-RU' });
    const page = await context.newPage(); observe(page);
    await page.goto(demoURL);
    await page.locator('#timeline[data-ready="true"]').waitFor();
    const geometry = await page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        const bounds = element.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
      };
      const viewport = document.querySelector('#timeline');
      const cell = document.querySelector('[data-index="699"]');
      const bounds = cell.getBoundingClientRect();
      const strip = viewport.getBoundingClientRect();
      return {
        title: rect('h1'), subtitle: rect('.brand p'), timeline: rect('#timeline'), label: rect('#selected-date'),
        cell: { width: cell.offsetWidth, height: cell.offsetHeight, radius: getComputedStyle(cell).borderRadius },
        rows: new Set([...document.querySelectorAll('.day')].map((element) => element.offsetTop)).size,
        pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight,
        renderedCells: document.querySelectorAll('.day').length,
        endVisible: bounds.left >= strip.left && bounds.right <= strip.right && bounds.top >= strip.top && bounds.bottom <= strip.bottom,
        scrollLeft: viewport.scrollLeft, scrollMax: viewport.scrollWidth - viewport.clientWidth,
      };
    });
    assert.ok(geometry.endVisible, 'Last day must be fully visible');
    assert.ok(geometry.pageWidth <= width && geometry.pageHeight <= height, 'Page must fit audit viewport');
    assert.deepEqual(geometry.cell, { width: 42, height: 42, radius: '8px' });
    assert.equal(geometry.rows, 5);
    const screenshot = `screenshots/demo-${width}x${height}.png`;
    await page.screenshot({ path: fileURLToPath(new URL(screenshot, output)), fullPage: true, animations: 'disabled' });
    report.visual.push({ width, height, browser: mobile ? 'WebKit' : 'Chromium', browserVersion: browser.version(), screenshot, ...geometry });
    await context.close();
  }
  for (const [engine, browser, width] of [['WebKit', safari, 390], ['Chromium', chrome, 1440]]) {
    for (const count of [1, 5, 6, 30, 200, 700, 3653, 10000]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Moscow', locale: 'ru-RU' });
      const page = await context.newPage(); observe(page);
      await page.clock.install({ time: new Date(Date.UTC(2026, 11, 10 + count - 1, 9)) });
      await page.goto(productionURL);
      await page.locator('#timeline[data-ready="true"]').waitFor();
      const max = await page.locator('#timeline').evaluate((element) => element.scrollWidth - element.clientWidth);
      const positions = [...new Set(Array.from({ length: 17 }, (_, index) => Math.round(max * index / 16)))];
      const samples = [];
      for (const requested of positions) {
        await page.locator('#timeline').evaluate((element, value) => { element.scrollLeft = value; }, requested);
        await page.clock.runFor(50);
        const state = await page.evaluate(() => ({
          left: document.querySelector('#timeline').scrollLeft,
          domElements: document.querySelectorAll('*').length,
          cells: [...document.querySelectorAll('.day')].map((element) => ({ index: Number(element.dataset.index), key: element.dataset.date, x: element.offsetLeft, y: element.offsetTop })),
        }));
        assert.ok(Math.abs(state.left - requested) <= 1, 'Scroll position changed while rendering');
        assert.ok(state.cells.length <= 235, 'Virtualization must bound DOM size');
        assert.equal(new Set(state.cells.map(({ index }) => index)).size, state.cells.length);
        for (let index = 0; index < state.cells.length; index++) {
          const cell = state.cells[index];
          assert.ok(cell.index >= 0 && cell.index < count);
          assert.equal(cell.key, dateAtDayIndex(cell.index));
          assert.equal(cell.x, 4 + Math.floor(cell.index / 5) * 49);
          assert.equal(cell.y, 4 + cell.index % 5 * 49);
          if (index) assert.equal(cell.index, state.cells[index - 1].index + 1);
        }
        samples.push({ requested, actual: state.left, renderedCells: state.cells.length, totalDomElements: state.domElements });
      }
      report.performance.push({ engine, width, days: count, maxRenderedCells: Math.max(...samples.map((sample) => sample.renderedCells)), maxDomElements: Math.max(...samples.map((sample) => sample.totalDomElements)), sampledPositions: samples.length, scrollAndChronology: 'PASS', samples });
      await context.close();
    }
  }
  assert.deepEqual(errors, [], 'Browser page or console errors');
  report.browserErrors = errors;
  await writeFile(new URL('measurements.json', output), `${JSON.stringify(report, null, 2)}\n`);
  console.log('Audit: five screenshots and 16 history/engine measurements verified.');
  console.log(JSON.stringify(report.performance.map(({ engine, days, maxRenderedCells, maxDomElements }) => ({ engine, days, maxRenderedCells, maxDomElements }))));
} finally {
  for (const browser of browsers) await browser.close();
  for (const server of [demoServer, productionServer]) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
