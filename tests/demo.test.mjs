import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEMO_DAY_COUNT, DEMO_TODAY, DEMO_MARKED_INDICES, createDemoStorage } from '../demo/data.js';
import { adaptDemoApp } from '../demo/server.mjs';
import { LIFE_START_DATE, elapsedDays, dateAtDayIndex } from '../src/calendar.js';
import { createDayStore } from '../src/storage.js';

test('demo has exactly 700 real days and 35 deterministic, irregular marks', () => {
  assert.equal(LIFE_START_DATE, '2026-12-10');
  assert.equal(DEMO_DAY_COUNT, 700);
  assert.equal(elapsedDays(DEMO_TODAY), 700);
  assert.equal(DEMO_MARKED_INDICES.length, 35);
  assert.equal(new Set(DEMO_MARKED_INDICES).size, 35);
  assert.ok(DEMO_MARKED_INDICES.every((index) => index >= 0 && index < 700));
  const gaps = DEMO_MARKED_INDICES.slice(1).map((value, index) => value - DEMO_MARKED_INDICES[index]);
  assert.ok(gaps.filter((gap) => gap === 1).length >= 10);
  assert.ok(gaps.filter((gap) => gap >= 60).length >= 3);
  assert.ok(DEMO_MARKED_INDICES.filter((index) => index >= 690).length >= 5);
  for (let quarter = 0; quarter < 4; quarter++) assert.ok(DEMO_MARKED_INDICES.some((index) => index >= quarter * 175 && index < (quarter + 1) * 175));
});

test('demo store is memory-only, editable and reset identically on each new launch', () => {
  const first = createDemoStorage();
  const original = first.getItem('life.days');
  const store = createDayStore(first);
  assert.equal(store.has(dateAtDayIndex(699)), true);
  assert.equal(store.toggle(dateAtDayIndex(699), DEMO_TODAY), true);
  assert.equal(store.has(dateAtDayIndex(699)), false);
  assert.equal(store.toggle(dateAtDayIndex(698), DEMO_TODAY), true);
  assert.equal(store.toggle(dateAtDayIndex(696), DEMO_TODAY), true);
  store.reload();
  assert.equal(store.has(dateAtDayIndex(696)), true);
  assert.equal(createDemoStorage().getItem('life.days'), original);
  assert.equal(store.toggle('2026-12-09', DEMO_TODAY), false);
});

test('demo response replaces only providers and disables real storage events and PWA', async () => {
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  const adapted = adaptDemoApp(source);
  assert.ok(adapted.includes('browserStorage = demoStorage'));
  assert.ok(!adapted.includes('window.localStorage'));
  assert.ok(!adapted.includes('localDateKey()'));
  assert.ok(adapted.includes("window.addEventListener('life-demo-storage',"));
  assert.ok(adapted.includes('if (false)'));
  assert.throws(() => adaptDemoApp(source.replace('window.localStorage', 'otherStorage')), /Demo adapter mismatch/);
  assert.throws(() => adaptDemoApp(source + '\nlocalDateKey()'), /Demo adapter mismatch/);
});
