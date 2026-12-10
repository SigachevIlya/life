import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isLeapYear, daysInMonth, dateKey, isValidDateKey, canMarkDay, LIFE_START_DATE, calendarDayNumber, elapsedDays, dateAtDayIndex, dayIndex, formatDateLabel } from '../src/calendar.js';

test('Gregorian leap years include the century and 400-year rules', () => {
  for (const year of [2000, 2024, 2400]) { assert.equal(isLeapYear(year), true); assert.equal(daysInMonth(year, 1), 29); }
  for (const year of [1900, 2023, 2100]) { assert.equal(isLeapYear(year), false); assert.equal(daysInMonth(year, 1), 28); }
  assert.deepEqual(Array.from({ length: 12 }, (_, month) => daysInMonth(2027, month)), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
});

test('dates are canonical and impossible dates cannot be marked', () => {
  assert.equal(dateKey(7, 0, 2), '0007-01-02');
  assert.equal(isValidDateKey('2024-02-29'), true);
  for (const key of ['2026-02-29', '1900-02-29', '2026-04-31', '2026-00-01', '0000-01-01', '10000-01-01', '2026-1-01', '2026-12-00', null, 2026]) assert.equal(isValidDateKey(key), false);
  assert.equal(canMarkDay('2026-12-09', '2026-12-10'), false);
  assert.equal(canMarkDay('2026-12-10', '2026-12-10'), true);
  assert.equal(canMarkDay('2026-12-11', '2026-12-10'), false);
  assert.equal(canMarkDay('2027-01-01', '2026-12-10'), false);
});

test('LIFE. starts on a fixed inclusive date and missed days stay available', () => {
  assert.equal(LIFE_START_DATE, '2026-12-10');
  assert.equal(canMarkDay(LIFE_START_DATE, '2026-12-09'), false);
  for (const today of ['2026-12-10', '2026-12-31', '2027-01-01', '2028-03-01']) {
    assert.equal(canMarkDay('2026-12-09', today), false);
    assert.equal(canMarkDay(LIFE_START_DATE, today), true);
    assert.equal(canMarkDay(today, today), true);
  }
  assert.equal(canMarkDay('2027-01-01', '2027-02-01'), true);
  assert.equal(canMarkDay('2028-02-29', '2028-03-01'), true);
});

test('histories of 1, 5, 6, 30, 200, 365 and over 10000 days are exact', () => {
  assert.equal(elapsedDays('2026-12-09'), 0);
  for (const [count, end] of [[1, '2026-12-10'], [5, '2026-12-14'], [6, '2026-12-15'], [30, '2027-01-08'], [200, '2027-06-27'], [365, '2027-12-09']]) {
    assert.equal(elapsedDays(end), count);
    assert.equal(dateAtDayIndex(count - 1), end);
    assert.equal(dayIndex(end), count - 1);
  }
  const end = new Date(Date.UTC(2026, 11, 10010)).toISOString().slice(0, 10);
  assert.equal(elapsedDays(end), 10001);
  assert.equal(dateAtDayIndex(10000), end);
  for (const count of [700, 3653, 10000]) {
    const expected = new Date(Date.UTC(2026, 11, 10 + count - 1)).toISOString().slice(0, 10);
    assert.equal(elapsedDays(expected), count);
    assert.equal(dateAtDayIndex(count - 1), expected);
  }
});

test('day indices remain contiguous across years and leap days', () => {
  assert.equal(dateAtDayIndex(21), '2026-12-31');
  assert.equal(dateAtDayIndex(22), '2027-01-01');
  const leap = dayIndex('2028-02-29');
  assert.equal(dateAtDayIndex(leap - 1), '2028-02-28');
  assert.equal(dateAtDayIndex(leap + 1), '2028-03-01');
  for (let index = 0; index < 10001; index++) assert.equal(dayIndex(dateAtDayIndex(index)), index);
});

test('local dates are correct on both sides of UTC midnight', () => {
  const url = new URL('../src/calendar.js', import.meta.url).href;
  const script = `import {localDateKey,elapsedDays} from ${JSON.stringify(url)}; const key=localDateKey(new Date('2026-12-10T00:30:00Z')); console.log(JSON.stringify([key,elapsedDays(key)]))`;
  for (const [zone, expected] of [['America/Los_Angeles', ['2026-12-09', 0]], ['Europe/Moscow', ['2026-12-10', 1]], ['Asia/Tokyo', ['2026-12-10', 1]]]) {
    const actual = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: zone }, encoding: 'utf8' }).trim();
    assert.deepEqual(JSON.parse(actual), expected);
  }
});

test('23-hour and 25-hour local days both add exactly one calendar day', () => {
  const url = new URL('../src/calendar.js', import.meta.url).href;
  const script = `import {localDateKey,elapsedDays} from ${JSON.stringify(url)}; const dates=['2027-03-13T12:00:00','2027-03-14T12:00:00','2027-11-06T12:00:00','2027-11-07T12:00:00'].map(s=>new Date(s)); console.log(JSON.stringify([dates[1]-dates[0],dates[3]-dates[2],elapsedDays(localDateKey(dates[1]))-elapsedDays(localDateKey(dates[0])),elapsedDays(localDateKey(dates[3]))-elapsedDays(localDateKey(dates[2]))]))`;
  const actual = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(actual), [23 * 3600000, 25 * 3600000, 1, 1]);
});

test('selected date labels contain only day, month and year', () => {
  assert.equal(formatDateLabel('2026-12-10'), '10 декабря 2026');
  assert.equal(formatDateLabel('2027-01-01'), '1 января 2027');
  assert.equal(formatDateLabel('2028-02-29'), '29 февраля 2028');
});

test('invalid years, dates and day indices are rejected', () => {
  for (const [year, month] of [[0, 0], [10000, 0], [2026, -1], [2026, 12], [2026.5, 0], [2026, 1.5]]) assert.throws(() => daysInMonth(year, month), RangeError);
  for (const value of [-1, 1.5, Infinity, NaN, 999999999]) assert.throws(() => dateAtDayIndex(value), RangeError);
  assert.throws(() => elapsedDays('2027-02-29'), RangeError);
  assert.equal(calendarDayNumber('0001-01-02') - calendarDayNumber('0001-01-01'), 1);
});
