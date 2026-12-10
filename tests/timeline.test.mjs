import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineWindow, TIMELINE_ROWS, COLUMN_STRIDE } from '../src/timeline.js';

test('timeline uses five rows and a 49 px column stride', () => {
  assert.equal(TIMELINE_ROWS, 5);
  assert.equal(COLUMN_STRIDE, 49);
  for (const count of [0, 1, 5, 6, 30, 200]) assert.deepEqual(timelineWindow(count, 0, 390), { start: 0, end: count });
});

test('virtual windows cover every visible column without limiting history depth', () => {
  for (const count of [365, 700, 3653, 10000, 10001, 100000]) {
    for (const width of [320, 390, 1440]) {
      const maxLeft = Math.max(0, Math.ceil(count / 5) * 49 - 7 + 8 - width);
      for (const left of [0, 49, 400, maxLeft / 2, maxLeft]) {
        const { start, end } = timelineWindow(count, left, width);
        const firstVisible = Math.floor(left / 49) * 5;
        const lastVisible = Math.min(count, Math.ceil((left + width) / 49) * 5);
        assert.ok(start <= firstVisible);
        assert.ok(end >= lastVisible);
        assert.ok(start >= 0 && end <= count);
        assert.equal(start % 5, 0);
        assert.ok(end - start <= 235);
      }
    }
  }
});

test('the last partial column contains only real days', () => {
  const result = timelineWindow(10001, 10000000, 390);
  assert.equal(result.end, 10001);
  assert.equal(result.start % 5, 0);
  assert.ok(result.end - result.start <= 200);
});
