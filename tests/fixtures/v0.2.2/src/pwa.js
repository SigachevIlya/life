export function registerPwa({ workerURL, scope, onOfflineUnavailable }) {
  let registration;
  let checking;

  function activateWaiting() {
    registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
  }
  function observe(worker) {
    if (!worker) return;
    function stateChanged() {
      if (worker.state === 'installed') activateWaiting();
      if (worker.state === 'redundant' && !navigator.serviceWorker.controller) onOfflineUnavailable();
    }
    worker.addEventListener('statechange', stateChanged);
    stateChanged();
  }

  function checkForUpdate() {
    if (document.hidden || navigator.onLine === false) return;
    if (checking) return checking;
    checking = (async () => {
      if (!registration) {
        registration = await navigator.serviceWorker.register(workerURL, { scope, updateViaCache: 'none' });
        observe(registration.installing);
        registration.addEventListener('updatefound', () => observe(registration.installing));
      }
      activateWaiting();
      await registration.update();
      activateWaiting();
    })().catch(() => {
      // Offline/failed update must leave an existing installation fully usable.
      if (!navigator.serviceWorker.controller) onOfflineUnavailable();
    }).finally(() => { checking = null; });
    return checking;
  }

  // Reload is owned by sw.js activation, including legacy pages with no update listener.
  // A second controllerchange reload here would cause duplicate navigations.
  if (document.readyState === 'complete') checkForUpdate();
  else window.addEventListener('load', checkForUpdate, { once: true });
  window.addEventListener('pageshow', checkForUpdate);
  window.addEventListener('focus', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  document.addEventListener('visibilitychange', checkForUpdate);
}
