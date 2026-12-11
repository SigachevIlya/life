import { canMarkDay, isValidDateKey, localDateKey } from './calendar.js?v=0.2.2-1dc506ef73ec8e7f';

export const STORAGE_KEY = 'life.days';
export const BACKUP_KEY = 'life.days.recovery';
export const STORAGE_VERSION = 1;

export function decodeDays(raw) {
  if (raw === null) return { days: new Set(), status: 'ok' };
  try {
    const data = JSON.parse(raw);
    if (data && Number.isInteger(data.version) && data.version !== STORAGE_VERSION) {
      return { days: new Set(), status: 'unsupported' };
    }
    if (!data || data.version !== STORAGE_VERSION || !Array.isArray(data.days)) {
      return { days: new Set(), status: 'corrupt' };
    }
    const valid = data.days.filter(isValidDateKey);
    return { days: new Set(valid), status: valid.length === data.days.length ? 'ok' : 'corrupt' };
  } catch {
    return { days: new Set(), status: 'corrupt' };
  }
}

export function createDayStore(storage) {
  let days = new Set();
  let status = 'ok';
  let damagedRaw = null;

  function reload() {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      const decoded = decodeDays(raw);
      days = decoded.days;
      status = decoded.status;
      damagedRaw = status === 'corrupt' ? raw : null;
    } catch {
      status = 'unavailable';
    }
    return status;
  }

  function toggle(key, today = localDateKey()) {
    if (!canMarkDay(key, today)) return false;
    // Merge the latest state before writing, including changes in other tabs.
    reload();
    if (status === 'unsupported' || status === 'unavailable') return false;
    const next = new Set(days);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    try {
      // Preserve the damaged original before the first repaired write.
      if (damagedRaw !== null && storage.getItem(BACKUP_KEY) === null) {
        storage.setItem(BACKUP_KEY, damagedRaw);
      }
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, days: [...next].sort() }));
      days = next;
      status = 'ok';
      damagedRaw = null;
      return true;
    } catch {
      status = 'unavailable';
      return false;
    }
  }

  reload();
  return { has: (key) => days.has(key), get status() { return status; }, reload, toggle };
}
