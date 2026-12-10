import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, BACKUP_KEY, createDayStore, decodeDays } from '../src/storage.js';

function memoryStorage(initial) {
  const map = new Map(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) };
}
const today = '2026-12-10';

test('empty storage, toggling, reloading and independent years', () => {
  const storage = memoryStorage();
  const store = createDayStore(storage);
  assert.equal(store.status, 'ok');
  const later = '2027-01-02';
  assert.equal(store.toggle('2026-12-10', later), true);
  assert.equal(store.toggle('2027-01-01', later), true);
  const reopened = createDayStore(storage);
  assert.equal(reopened.has('2026-12-10'), true);
  assert.equal(reopened.has('2027-01-01'), true);
  assert.equal(reopened.toggle('2026-12-10', later), true);
  assert.equal(reopened.has('2026-12-10'), false);
  assert.equal(reopened.has('2027-01-01'), true);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), { version: 1, days: ['2027-01-01'] });
});

test('future and invalid days never change persisted data', () => {
  const storage = memoryStorage();
  const store = createDayStore(storage);
  assert.equal(store.toggle('2026-12-11', today), false);
  assert.equal(store.toggle('2026-12-09', today), false);
  assert.equal(store.toggle('2025-01-01', today), false);
  assert.equal(store.toggle('2026-02-29', today), false);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(store.toggle(today, today), true);
});

test('corrupt data is recoverable and its original is backed up', () => {
  for (const original of ['{broken', 'null', '[]', '{"version":1,"days":null}', '{"version":1,"days":["2024-02-29","2026-02-29",12]}']) {
    const storage = memoryStorage(original);
    const store = createDayStore(storage);
    assert.equal(store.status, 'corrupt');
    assert.equal(store.toggle(today, today), true);
    assert.equal(storage.getItem(BACKUP_KEY), original);
    assert.equal(store.status, 'ok');
    if (original.includes('2024-02-29')) assert.equal(store.has('2024-02-29'), true);
  }
});

test('an earlier recovery copy is retained', () => {
  const storage = memoryStorage('{broken');
  storage.setItem(BACKUP_KEY, 'earlier original');
  createDayStore(storage).toggle(today, today);
  assert.equal(storage.getItem(BACKUP_KEY), 'earlier original');
});

test('unknown schema versions are preserved without overwriting', () => {
  const original = '{"version":2,"days":["2026-01-01"],"extra":"keep"}';
  const storage = memoryStorage(original);
  const store = createDayStore(storage);
  assert.equal(store.status, 'unsupported');
  assert.equal(store.toggle(today, today), false);
  assert.equal(storage.getItem(STORAGE_KEY), original);
});

test('unavailable storage and quota failures do not pretend to save', () => {
  assert.equal(createDayStore(undefined).status, 'unavailable');
  const storage = memoryStorage('{"version":1,"days":["2026-01-01"]}');
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const store = createDayStore(storage);
  assert.equal(store.toggle(today, today), false);
  assert.equal(store.status, 'unavailable');
  assert.equal(store.has(today), false);
  assert.equal(store.has('2026-01-01'), true);
});

test('multiple stores merge the latest saved state', () => {
  const storage = memoryStorage();
  const first = createDayStore(storage);
  const second = createDayStore(storage);
  first.toggle('2026-12-10', '2026-12-12');
  second.toggle('2026-12-11', '2026-12-12');
  first.reload();
  assert.equal(first.has('2026-12-10'), true);
  assert.equal(first.has('2026-12-11'), true);
});

test('legacy marks are kept unchanged and cannot be toggled before LIFE.', () => {
  const original = JSON.stringify({ version: 1, days: ['2025-01-01', '2026-12-09', '2026-12-10'] });
  const storage = memoryStorage(original);
  const store = createDayStore(storage);
  assert.equal(store.status, 'ok');
  for (const key of ['2025-01-01', '2026-12-09']) {
    assert.equal(store.toggle(key, '2027-01-02'), false);
    assert.equal(storage.getItem(STORAGE_KEY), original);
    assert.equal(store.has(key), true);
  }
  assert.equal(store.toggle('2027-01-01', '2027-01-02'), true);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)), { version: 1, days: ['2025-01-01', '2026-12-09', '2026-12-10', '2027-01-01'] });
  storage.removeItem(STORAGE_KEY);
  const cleared = createDayStore(storage);
  assert.equal(cleared.toggle('2026-12-09', '2027-01-02'), false);
  assert.equal(cleared.toggle('2026-12-10', '2027-01-02'), true);
});

test('duplicates normalize and invalid entries are filtered', () => {
  assert.deepEqual([...decodeDays('{"version":1,"days":["2026-01-01","2026-01-01"]}').days], ['2026-01-01']);
  assert.equal(decodeDays('{"version":1,"days":[{},"2026-01-01"]}').status, 'corrupt');
});
