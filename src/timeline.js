import { dateAtDayIndex, elapsedDays, formatDateLabel } from './calendar.js';

export const TIMELINE_ROWS = 5;
export const CELL_SIZE = 42;
export const CELL_GAP = 7;
export const COLUMN_STRIDE = CELL_SIZE + CELL_GAP;
const EDGE = 4;

export function createTapSequence() {
  let previous;
  return {
    reset() { previous = undefined; },
    tap(key, time) {
      const paired = previous?.key === key && time >= previous.time && time - previous.time <= 350;
      previous = paired ? undefined : { key, time };
      return paired;
    },
  };
}

export function timelineWindow(count, scrollLeft, viewportWidth) {
  const totalColumns = Math.ceil(count / TIMELINE_ROWS);
  const visibleColumns = Math.ceil(viewportWidth / COLUMN_STRIDE) + 1;
  const windowColumns = Math.max(40, visibleColumns + 16);
  const firstColumn = Math.min(Math.max(0, Math.floor(scrollLeft / COLUMN_STRIDE) - 8), Math.max(0, totalColumns - windowColumns));
  return { start: firstColumn * TIMELINE_ROWS, end: Math.min(count, (firstColumn + windowColumns) * TIMELINE_ROWS) };
}

export function createTimeline({ viewport, track, today: initialToday, hasMark, onSelect, onActivate }) {
  let today = initialToday;
  let count = elapsedDays(today);
  let focusIndex = count - 1;
  let pinnedToEnd = true;
  let frame = 0;
  let gesture = null;
  let suppressClick = false;
  let suppressionTimer;
  let touchScrollUntil = 0;
  let lastScrollLeft = viewport.scrollLeft;
  let highlightedDate = null;
  let highlightDeadline = 0;
  let highlightTimer;
  const taps = createTapSequence();
  const buttons = new Map();

  function updateHighlight(button) {
    const remaining = highlightDeadline - performance.now();
    if (button.dataset.date === highlightedDate && remaining > -200) {
      button.dataset.highlighted = remaining > 0 ? 'active' : 'fading';
    } else button.removeAttribute('data-highlighted');
  }

  function advanceHighlight() {
    const remaining = highlightDeadline - performance.now();
    if (remaining <= -200) highlightedDate = null;
    buttons.forEach(updateHighlight);
    if (highlightedDate !== null) {
      highlightTimer = setTimeout(advanceHighlight, remaining > 0 ? remaining : remaining + 200);
    }
  }

  function highlightDate(key) {
    clearTimeout(highlightTimer);
    highlightedDate = key;
    highlightDeadline = performance.now() + 3000;
    advanceHighlight();
  }

  function updateButton(button) {
    const key = button.dataset.date;
    button.setAttribute('aria-pressed', String(hasMark(key)));
    button.tabIndex = Number(button.dataset.index) === focusIndex ? 0 : -1;
    if (key === today) button.setAttribute('aria-current', 'date');
    else button.removeAttribute('aria-current');
    updateHighlight(button);
  }

  function render() {
    const { start, end } = timelineWindow(count, viewport.scrollLeft, viewport.clientWidth);
    const focused = viewport.contains(document.activeElement) && document.activeElement.matches('.day') ? Number(document.activeElement.dataset.index) : -1;
    if (focused < 0 && (focusIndex < start || focusIndex >= end)) {
      focusIndex = Math.min(count - 1, Math.max(start, Math.floor(viewport.scrollLeft / COLUMN_STRIDE) * TIMELINE_ROWS));
    }
    const indices = new Set(Array.from({ length: end - start }, (_, offset) => start + offset));
    // Keep at most one focused offscreen button so virtualization never drops focus.
    if (focused >= 0 && focused < count) indices.add(focused);
    for (const [index, button] of buttons) {
      if (!indices.has(index)) { button.remove(); buttons.delete(index); }
    }
    let cursor = track.firstElementChild;
    for (const index of [...indices].sort((a, b) => a - b)) {
      let button = buttons.get(index);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'day';
        button.dataset.index = index;
        button.dataset.date = dateAtDayIndex(index);
        button.setAttribute('aria-label', formatDateLabel(button.dataset.date));
        button.style.left = `${EDGE + Math.floor(index / TIMELINE_ROWS) * COLUMN_STRIDE}px`;
        button.style.top = `${EDGE + (index % TIMELINE_ROWS) * COLUMN_STRIDE}px`;
        buttons.set(index, button);
      }
      updateButton(button);
      if (button === cursor) cursor = cursor.nextElementSibling;
      else track.insertBefore(button, cursor);
    }
  }

  function sizeTrack() {
    const columns = Math.ceil(count / TIMELINE_ROWS);
    track.style.width = `${EDGE * 2 + (columns ? columns * COLUMN_STRIDE - CELL_GAP : 0)}px`;
  }

  function atEnd() { return viewport.scrollWidth - viewport.clientWidth - viewport.scrollLeft <= 2; }
  function scrollToEnd() { viewport.scrollLeft = viewport.scrollWidth; }
  function scheduleRender() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
  }
  viewport.addEventListener('scroll', () => {
    if (viewport.scrollLeft !== lastScrollLeft) {
      taps.reset();
      const now = performance.now();
      if (gesture?.type === 'touch' || touchScrollUntil > now) touchScrollUntil = now + 150;
      lastScrollLeft = viewport.scrollLeft;
    }
    if (gesture && Math.abs(viewport.scrollLeft - gesture.scrollLeft) > 3) gesture.moved = true;
    pinnedToEnd = atEnd();
    scheduleRender();
  }, { passive: true });

  function blockPointerClick() {
    taps.reset();
    suppressClick = true;
    clearTimeout(suppressionTimer);
    suppressionTimer = setTimeout(() => { suppressClick = false; }, 400);
  }
  viewport.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) { blockPointerClick(); if (gesture) gesture.moved = true; return; }
    if (event.button !== 0) return;
    clearTimeout(suppressionTimer);
    suppressClick = false;
    const stoppingInertia = event.pointerType === 'touch' && performance.now() < touchScrollUntil;
    if (stoppingInertia) taps.reset();
    gesture = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, scrollLeft: viewport.scrollLeft, moved: stoppingInertia };
  });
  viewport.addEventListener('pointermove', (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.hypot(dx, dy) > 7) {
      gesture.moved = true;
      taps.reset();
      if (gesture.type === 'touch') touchScrollUntil = performance.now() + 150;
    }
    if (gesture.type === 'mouse' && gesture.moved) {
      if (!viewport.hasPointerCapture(event.pointerId)) viewport.setPointerCapture(event.pointerId);
      event.preventDefault();
      viewport.dataset.dragging = 'true';
      viewport.scrollLeft = gesture.scrollLeft - dx;
      scheduleRender();
    }
  });
  function endGesture(event) {
    if (event.type === 'pointercancel') taps.reset();
    if (!gesture || gesture.id !== event.pointerId) return;
    if (gesture.moved || event.type === 'pointercancel' || event.type === 'lostpointercapture') {
      if (gesture.type === 'touch') touchScrollUntil = performance.now() + 150;
      blockPointerClick();
    }
    gesture = null;
    delete viewport.dataset.dragging;
  }
  window.addEventListener('pointerup', endGesture);
  window.addEventListener('pointercancel', endGesture);
  viewport.addEventListener('lostpointercapture', endGesture);
  viewport.addEventListener('click', (event) => {
    if (suppressClick && event.detail !== 0) { taps.reset(); event.preventDefault(); return; }
    const button = event.target.closest('.day');
    if (!button || !track.contains(button)) { taps.reset(); return; }
    const key = button.dataset.date;
    // Refresh the local date before deciding whether this is today or history.
    onSelect(key);
    highlightDate(key);
    if (key === today) { taps.reset(); onActivate(key); }
    else if (taps.tap(key, performance.now())) onActivate(key);
  });

  viewport.addEventListener('wheel', (event) => {
    if (event.deltaX || event.deltaY) taps.reset();
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    const before = viewport.scrollLeft;
    viewport.scrollLeft += event.deltaY * factor;
    if (viewport.scrollLeft !== before) event.preventDefault();
  }, { passive: false });

  viewport.addEventListener('focusin', (event) => {
    if (!event.target.matches('.day')) return;
    focusIndex = Number(event.target.dataset.index);
    buttons.forEach(updateButton);
  });
  viewport.addEventListener('keydown', (event) => {
    const button = event.target.closest('.day');
    if (!button || !count) return;
    const index = Number(button.dataset.index);
    const targets = { ArrowDown: index + 1, ArrowUp: index - 1, ArrowRight: index + TIMELINE_ROWS, ArrowLeft: index - TIMELINE_ROWS, Home: 0, End: count - 1 };
    if (!(event.key in targets)) return;
    event.preventDefault();
    focusIndex = Math.max(0, Math.min(count - 1, targets[event.key]));
    const left = EDGE + Math.floor(focusIndex / TIMELINE_ROWS) * COLUMN_STRIDE;
    if (left < viewport.scrollLeft + EDGE) viewport.scrollLeft = left - EDGE;
    else if (left + CELL_SIZE + EDGE > viewport.scrollLeft + viewport.clientWidth) viewport.scrollLeft = left + CELL_SIZE + EDGE - viewport.clientWidth;
    render();
    buttons.get(focusIndex).focus({ preventScroll: true });
  });

  new ResizeObserver(() => {
    if (pinnedToEnd) scrollToEnd();
    render();
  }).observe(viewport);

  sizeTrack();
  scrollToEnd();
  render();
  viewport.dataset.ready = 'true';

  return {
    updateMarks() { buttons.forEach(updateButton); },
    setToday(nextToday) {
      if (today === nextToday) return;
      taps.reset();
      const followEnd = atEnd();
      const position = viewport.scrollLeft;
      today = nextToday;
      count = elapsedDays(today);
      focusIndex = Math.min(focusIndex, count - 1);
      sizeTrack();
      if (followEnd) scrollToEnd();
      else viewport.scrollLeft = position;
      pinnedToEnd = atEnd();
      render();
    },
  };
}
