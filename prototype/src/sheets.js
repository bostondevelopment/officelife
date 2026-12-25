// On phones the side panels become bottom sheets with a grip: drag it, tap it, or pull it down to close.
const small = () => innerWidth <= 720;

/** Snap heights in pixels for each size a sheet can take. */
export const heights = { peek: () => 122, half: () => Math.round(innerHeight * .44), full: () => innerHeight - 58 - 56 };

export function setSize(el, size) { el.dataset.size = size; el.style.removeProperty('height'); const g = el.querySelector(':scope > .grip'); if (g) g.setAttribute('aria-label', size === 'full' ? 'Make panel smaller' : 'Make panel taller'); }

/** sizes run from smallest to largest; close runs when the sheet is pulled below the smallest. */
export function sheet(el, sizes, start, close) {
  const grip = document.createElement('button'); grip.type = 'button'; grip.className = 'grip';
  const put = () => { if (el.firstElementChild !== grip) el.prepend(grip); }; put(); setSize(el, start);
  // Panels redraw themselves, so put the grip back, and start each newly opened one at its usual size.
  new MutationObserver(put).observe(el, { childList: true });
  let shown = !el.hidden; new MutationObserver(() => { if (!el.hidden && !shown) setSize(el, start); shown = !el.hidden; }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  let from = null;
  grip.addEventListener('pointerdown', ev => { if (!small()) return; from = { y: ev.clientY, h: el.offsetHeight, t: performance.now(), last: ev.clientY, v: 0, moved: false }; grip.setPointerCapture(ev.pointerId); el.classList.add('dragging'); });
  grip.addEventListener('pointermove', ev => {
    if (!from) return; const now = performance.now(), dy = ev.clientY - from.y; if (Math.abs(dy) > 5) from.moved = true;
    from.v = (ev.clientY - from.last) / Math.max(1, now - from.t); from.last = ev.clientY; from.t = now; if (from.moved) el.style.height = `${Math.max(40, Math.min(heights.full(), from.h - dy))}px`;
  });
  const end = () => {
    if (!from) return; const { moved, v } = from; from = null; el.classList.remove('dragging'); if (!moved) return;
    grip.dataset.dragged = '1'; setTimeout(() => { delete grip.dataset.dragged; }, 60);
    const h = el.offsetHeight - v * 180, low = heights[sizes[0]](); // a flick counts for more than where it stopped
    if (h < low * .62) { setSize(el, start); close(); return; }
    setSize(el, sizes.reduce((a, b) => Math.abs(heights[b]() - h) < Math.abs(heights[a]() - h) ? b : a));
  };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  grip.addEventListener('click', () => { if (grip.dataset.dragged) return; const i = sizes.indexOf(el.dataset.size); setSize(el, i === sizes.length - 1 ? sizes[0] : sizes[i + 1]); });
}
