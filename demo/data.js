import { dateAtDayIndex } from '../src/calendar.js';

export const DEMO_DAY_COUNT = 700;
export const DEMO_TODAY = dateAtDayIndex(DEMO_DAY_COUNT - 1);
export const DEMO_MARKED_INDICES = Object.freeze([
  0, 1, 2, 17, 44, 45, 98, 137, 138, 139, 140, 218, 251, 252, 303,
  377, 378, 379, 466, 509, 510, 511, 573, 574, 612, 651, 652, 653,
  681, 682, 690, 691, 697, 698, 699,
]);

// Every page gets a fresh in-memory store. No access to browser storage or Date overrides.
export function createDemoStorage() {
  const entries = new Map([['life.days', JSON.stringify({ version: 1, days: DEMO_MARKED_INDICES.map(dateAtDayIndex) })]]);
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, String(value)); },
    removeItem: (key) => { entries.delete(key); },
    clear: () => { entries.clear(); },
  };
}
