import { localDateKey, canMarkDay, formatDateLabel } from './calendar.js?v=0.2.2-1dc506ef73ec8e7f';
import { createDayStore, STORAGE_KEY } from './storage.js?v=0.2.2-1dc506ef73ec8e7f';
import { createTimeline } from './timeline.js?v=0.2.2-1dc506ef73ec8e7f';
import { registerPwa } from './pwa.js?v=0.2.2-1dc506ef73ec8e7f';

let browserStorage;
try { browserStorage = window.localStorage; } catch { /* Handled by the store. */ }
const store = createDayStore(browserStorage);
const dateLabel = document.querySelector('#selected-date');
const notice = document.querySelector('#notice');
let today = localDateKey();
let selectedDate = today;
let midnightTimer;
let offlineUnavailable = false;

function showNotice() {
  const messages = {
    corrupt: 'Не удалось прочитать часть сохранённых данных. Доступные отметки восстановлены; исходные данные будут сохранены отдельно при следующем изменении.',
    unsupported: 'Данные созданы более новой версией LIFE. Обновите приложение, чтобы продолжить.',
    unavailable: 'Не удалось сохранить отметки. Разрешите браузеру хранить данные на устройстве и попробуйте снова.',
  };
  notice.textContent = messages[store.status] || (offlineUnavailable ? 'Автономная версия пока не сохранена. Откройте приложение ещё раз при подключении к интернету.' : '');
  notice.hidden = !notice.textContent;
}

function updateDateLabel() { dateLabel.textContent = formatDateLabel(selectedDate); }
const timeline = createTimeline({
  viewport: document.querySelector('#timeline'),
  track: document.querySelector('#timeline-track'),
  today,
  hasMark: (key) => store.has(key),
  onActivate(key) {
    refreshDate();
    if (!canMarkDay(key, today)) return;
    selectedDate = key;
    updateDateLabel();
    store.toggle(key, today);
    timeline.updateMarks();
    showNotice();
  },
});

function refreshDate() {
  const current = localDateKey();
  if (current !== today) {
    if (selectedDate === today || selectedDate > current) selectedDate = current;
    today = current;
    timeline.setToday(today);
    updateDateLabel();
  }
  clearTimeout(midnightTimer);
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // The periodic check also catches timezone/clock changes while the page stays open.
  midnightTimer = setTimeout(refreshDate, Math.min(60000, midnight.getTime() - now.getTime() + 50));
}

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY || event.key === null) { store.reload(); timeline.updateMarks(); showNotice(); }
});
function resume() { refreshDate(); store.reload(); timeline.updateMarks(); showNotice(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
window.addEventListener('pageshow', resume);
window.addEventListener('focus', resume);

updateDateLabel();
showNotice();
refreshDate();

if ('serviceWorker' in navigator && window.isSecureContext) {
  registerPwa({
    workerURL: new URL('../sw.js', import.meta.url),
    scope: new URL('../', import.meta.url).pathname,
    onOfflineUnavailable() { offlineUnavailable = true; showNotice(); },
  });
}
