export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;
export const LIFE_START_DATE = '2026-12-10';

export function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year, month) {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR || !Number.isInteger(month) || month < 0 || month > 11) {
    throw new RangeError('Invalid calendar year or month');
  }
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
}

export function dateKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Use local components: toISOString() would shift the date near midnight.
export function localDateKey(date = new Date()) {
  return dateKey(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isValidDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month - 1);
}

export function canMarkDay(key, today = localDateKey()) {
  return isValidDateKey(key) && isValidDateKey(today) && key >= LIFE_START_DATE && key <= today;
}

// Civil dates are encoded in UTC, never elapsed local milliseconds (DST days can be 23/25 h).
export function calendarDayNumber(key) {
  if (!isValidDateKey(key)) throw new RangeError('Invalid calendar date');
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime() / 86400000;
}

const START_DAY_NUMBER = calendarDayNumber(LIFE_START_DATE);
const LAST_DAY_NUMBER = calendarDayNumber('9999-12-31');
const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function elapsedDays(today = localDateKey()) {
  return Math.max(0, calendarDayNumber(today) - START_DAY_NUMBER + 1);
}

export function dateAtDayIndex(index) {
  if (!Number.isInteger(index) || index < 0 || START_DAY_NUMBER + index > LAST_DAY_NUMBER) throw new RangeError('Invalid day index');
  const date = new Date((START_DAY_NUMBER + index) * 86400000);
  return dateKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function dayIndex(key) {
  return calendarDayNumber(key) - START_DAY_NUMBER;
}

export function formatDateLabel(key) {
  const date = new Date(calendarDayNumber(key) * 86400000);
  return dateFormatter.formatToParts(date).filter(({ type }) => ['day', 'month', 'year'].includes(type)).map(({ value }) => value).join(' ');
}
