// The filter controls: the panel, the dock under the map and the short row in the connections tray.
import './filters.css';
import { esc } from '../format.js';
import { sheet } from '../sheets.js';

const BARS = 24, OPEN = 3, LINKS = 'links';
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg>';
const $ = id => document.getElementById(id);
const make = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const flag = (el, name, on) => el.setAttribute(name, String(on));
const chip = (g, i, cls) => `<button type="button" class="${cls}${i.color ? ' tint' : ''}" data-act="pick" data-group="${esc(g.id)}" data-item="${esc(i.id)}"${i.color ? ` style="--c:${esc(i.color)}"` : ''}>`;
const word = (act, g, label) => `<button type="button" class="word" data-act="${act}" data-group="${esc(g.id)}" aria-label="${label}: ${esc(g.name)}">${label}</button>`;

export function mountFilters({ filters, presets, sizes, setSize, usePreset, onOpen, calm }) {
  const el = $('filters'), chips = $('chips'), tags = $('tags'), tools = $('linkTools'), dock = $('dock');
  const industry = filters.group('industry'), links = filters.group(LINKS);
  const total = () => filters.orgs.length;
  let sizeId = null, opener = null;

  // ---- built once; after this only attributes and text change, so focus and drags survive
  const groupHtml = g => `<section class="fgroup" data-id="${esc(g.id)}">
    <div class="fhead"><h3 id="fg-${esc(g.id)}">${esc(g.name)}</h3>${word('all', g, 'All')}${word('none', g, 'None')}</div>
    ${g.id === LINKS ? '<div class="ends" role="group" aria-label="Which ends must match"><button type="button" data-act="ends" data-ends="either">Either end matches</button><button type="button" data-act="ends" data-ends="both">Both ends match</button></div>' : ''}
    <div class="wrap" role="group" aria-labelledby="fg-${esc(g.id)}">${g.items.map(i => `${chip(g, i, 'chip')}<span>${esc(i.name)}</span><em></em></button>`).join('')}</div>
  </section>`;
  const rangeHtml = r => `<div class="frange" data-id="${esc(r.id)}">
    <p class="fsay"><b>${esc(r.name)}</b> <span></span></p>
    <div class="slide">
      <div class="hist" aria-hidden="true">${'<i></i>'.repeat(BARS)}</div>
      <input type="range" min="0" max="1000" value="0" aria-label="${esc(r.name)}, lowest">
      <input type="range" min="0" max="1000" value="1000" aria-label="${esc(r.name)}, highest">
    </div>
    <p class="fends"><span>${esc(r.low > r.min ? `Before ${filters.short(r, r.low)}` : filters.short(r, r.min))}</span><span>${esc(filters.short(r, r.max))}</span></p>
    <label class="unknown" hidden><input type="checkbox"><span></span></label>
    <p class="known"></p>
    ${r.note ? `<p class="fnote">${esc(r.note)}</p>` : ''}
  </div>`;

  el.tabIndex = -1;
  el.append(...[
    `<div class="ftop"><h2 tabindex="-1">Filters</h2><p aria-live="polite"></p><button type="button" class="reset" data-act="reset">Reset</button><button type="button" class="shut" data-act="close" aria-label="Close filters">×</button></div>`,
    `<div class="wrap presets" role="group" aria-label="Quick views">${presets.map((p, i) => `<button type="button" data-act="preset" data-i="${i}">${esc(p.name)}</button>`).join('')}</div>`,
    `<section class="sizing"><h3 id="fsize">Size by</h3><div class="wrap" role="group" aria-labelledby="fsize">${[{ id: '', name: 'Off' }, ...sizes].map(s => `<button type="button" data-act="size" data-size-id="${esc(s.id)}">${esc(s.name)}</button>`).join('')}</div></section>`,
    `<div>${filters.groups.map(groupHtml).join('')}</div>`,
    `<div>${filters.ranges.slice(0, OPEN).map(rangeHtml).join('')}${filters.ranges.length > OPEN ? `<details><summary>More filters</summary>${filters.ranges.slice(OPEN).map(rangeHtml).join('')}</details>` : ''}</div>`,
  ].map(make));
  sheet(el, ['half', 'full'], 'half', () => close());

  const filterBtn = make(`<button type="button" id="filterBtn" data-act="toggle" aria-expanded="false" aria-controls="filters">${ICON}<span>Filters</span><b hidden></b></button>`);
  chips.prepend(filterBtn, ...(industry ? [make(word('all', industry, 'All')), make(word('none', industry, 'None')), ...industry.items.map(i => make(`${chip(industry, i, 'ind')}${esc(i.name)}</button>`))] : []));
  if (tools) tools.innerHTML = `${links ? word('all', links, 'All') + word('none', links, 'None') : ''}<button type="button" class="more" data-act="toggle" aria-expanded="false" aria-controls="filters">${ICON}Filters<b hidden></b></button>`;
  const openers = [filterBtn, tools?.querySelector('.more')].filter(Boolean);

  // ---- clicks
  function act(ev) {
    const b = ev.target.closest('button[data-act]'); if (!b || !ev.currentTarget.contains(b)) return;
    const { act: what, group, item } = b.dataset;
    if (what === 'pick') filters.pick(group, item);
    else if (what === 'all') filters.all(group);
    else if (what === 'none') filters.none(group);
    else if (what === 'reset') filters.reset();
    else if (what === 'ends') filters.setEnds(b.dataset.ends);
    else if (what === 'preset') usePreset(presets[+b.dataset.i]);
    else if (what === 'size') { setSize(b.dataset.sizeId || null); sizing(); }
    else if (what === 'close') close();
    else if (what === 'toggle') { if (el.hidden) opener = b; toggle(); }
  }
  for (const host of [el, chips, tools]) host?.addEventListener('click', act);
  el.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } });

  // ---- sliders
  const sliders = filters.ranges.map(r => {
    const box = [...el.querySelectorAll('.frange')].find(x => x.dataset.id === r.id);
    const s = { r, box, inputs: [...box.querySelectorAll('input[type=range]')], bars: [...box.querySelectorAll('.hist i')], frame: 0, moved: [false, false], was: false };
    const value = j => filters.fromSlider(r, s.inputs[j].value / 1000);
    const moved = j => {
      const [lo, hi] = s.inputs;
      // Handles cannot cross, and neither can reach the far end, which would read as "no limit".
      if (j === 0) lo.value = Math.min(+lo.value, +hi.value, 999); else hi.value = Math.max(+hi.value, +lo.value, 1);
      s.moved[j] = true;
      s.frame ||= requestAnimationFrame(() => {
        const next = [0, 1].map(k => s.moved[k] ? value(k) : r.range?.[k] ?? null);
        s.frame = 0; s.moved = [false, false]; filters.setRange(r.id, ...next);
      });
    };
    s.inputs.forEach((input, j) => {
      input.addEventListener('input', () => moved(j));
      // Tidy numbers make many positions read the same, so an arrow key goes on to the next different one.
      input.addEventListener('keydown', ev => {
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key]; if (!d) return;
        ev.preventDefault(); const from = value(j); let v = +input.value;
        do v += d; while (v > 0 && v < 1000 && filters.fromSlider(r, v / 1000) === from);
        input.value = v; moved(j);
      });
    });
    box.querySelector('input[type=checkbox]').addEventListener('change', ev => filters.setUnknown(r.id, ev.target.checked));
    return s;
  });

  function range(s) {
    const { r, box, inputs, bars } = s, on = !!r.range, h = filters.histogram(r.id, BARS), top = Math.max(1, ...h.bars);
    if (!s.frame) inputs.forEach((input, j) => {
      const v = r.range?.[j] ?? null;
      if (filters.fromSlider(r, input.value / 1000) !== v) input.value = v == null ? j * 1000 : Math.min(999, Math.max(1, Math.round(filters.toSlider(r, v) * 1000)));
      input.setAttribute('aria-valuetext', v != null ? filters.short(r, v) : j ? filters.short(r, r.max) : box.querySelector('.fends span').textContent);
    });
    const [a, b] = inputs.map(i => i.value / 1000);
    inputs[0].style.zIndex = a > .5 ? 2 : 1; inputs[1].style.zIndex = a > .5 ? 1 : 2;
    bars.forEach((bar, i) => { bar.style.height = h.bars[i] ? `${Math.max(8, h.bars[i] / top * 100)}%` : '0'; bar.classList.toggle('out', on && ((i + 1) / BARS <= a || i / BARS >= b)); });
    box.classList.toggle('on', on);
    text(box.querySelector('.fsay span'), filters.say(r));
    const label = box.querySelector('.unknown'); label.hidden = !on || !h.unknown;
    text(label.querySelector('span'), `Include ${h.unknown} with no figure`); label.querySelector('input').checked = r.unknown;
    const known = box.querySelector('.known'); known.hidden = on; text(known, `Known for ${h.known} of ${h.known + h.unknown}`);
    // Open the hidden ones when one of them becomes active, but let it be closed again afterwards.
    const more = box.closest('details'); if (more && on && !s.was) more.open = true; s.was = on;
  }

  // ---- redrawing
  function sizing() { for (const b of el.querySelectorAll('[data-act=size]')) flag(b, 'aria-pressed', (b.dataset.sizeId || null) === (sizeId == null ? null : String(sizeId))); }

  function choices(host, g, counts) {
    for (const b of host.querySelectorAll('[data-act=pick]')) {
      if (b.dataset.group !== g.id) continue;
      const n = counts.get(b.dataset.item);
      flag(b, 'aria-pressed', filters.isOn(g.id, b.dataset.item)); b.classList.toggle('zero', !n);
      const em = b.querySelector('em'); if (em) text(em, String(n));
    }
  }

  function panel() {
    const reset = el.querySelector('.reset'), held = document.activeElement === reset;
    text(el.querySelector('.ftop p'), `${filters.passing.size} of ${total()} organizations`);
    reset.disabled = !filters.active; if (held && reset.disabled) el.querySelector('h2').focus({ preventScroll: true });
    sizing();
    for (const g of filters.groups) {
      const box = [...el.querySelectorAll('.fgroup')].find(x => x.dataset.id === g.id);
      box.toggleAttribute('data-set', !!g.set); choices(box, g, filters.counts(g.id));
      if (g.id === LINKS) { box.querySelector('.ends').hidden = !filters.narrowed; for (const b of box.querySelectorAll('[data-ends]')) flag(b, 'aria-pressed', filters.ends === b.dataset.ends); }
    }
    sliders.forEach(range);
  }

  let shownTags = '', list = [];
  function tagRow() {
    list = filters.tags();
    const html = filters.active ? `<span>${filters.passing.size} of ${total()}</span>${list.map((t, i) => `<button type="button" data-i="${i}"${t.color ? ` class="tint" style="--c:${esc(t.color)}"` : ''} aria-label="Remove filter: ${esc(t.text)}">${esc(t.text)}<b aria-hidden="true">×</b></button>`).join('')}<button type="button" class="word" data-reset>Reset</button>` : '';
    tags.hidden = !filters.active;
    if (html === shownTags) return;
    const at = [...tags.querySelectorAll('button')].indexOf(document.activeElement), left = tags.scrollLeft;
    tags.innerHTML = shownTags = html; tags.scrollLeft = left;
    if (at < 0) return;
    const rest = tags.querySelectorAll('button');
    if (rest.length) rest[Math.min(at, rest.length - 1)].focus(); else visibleOpener()?.focus();
  }
  tags.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-reset')) filters.reset(); else list[+b.dataset.i]?.clear();
  });

  function sync() {
    if (industry) { chips.toggleAttribute('data-set', !!industry.set); choices(chips, industry, filters.counts(industry.id)); }
    if (links && tools) tools.querySelector('[data-act=none]').disabled = !!links.set && !links.set.size;
    const n = filters.tags().length;
    for (const b of openers) { const badge = b.querySelector('b'); badge.hidden = !n; text(badge, String(n)); b.setAttribute('aria-label', n ? `Filters, ${n} active` : 'Filters'); }
    tagRow();
    if (!el.hidden) panel();
  }

  // ---- opening
  const visibleOpener = () => [opener, ...openers].find(b => b?.getClientRects().length);
  function show(on) {
    if (el.hidden !== on) return;
    const held = el.contains(document.activeElement);
    el.hidden = !on; document.body.classList.toggle('filtering', on);
    for (const b of openers) flag(b, 'aria-expanded', on);
    onOpen?.(on);
    // The button that was pressed is usually hidden now, so focus moves with the panel.
    if (on) { panel(); el.scrollTop = 0; el.querySelector('h2').focus({ preventScroll: true }); }
    else if (held || document.activeElement === document.body) visibleOpener()?.focus({ preventScroll: true });
  }
  const open = () => show(true), close = () => show(false), toggle = () => show(el.hidden);

  // ---- the one-line row of industries
  const edges = () => {
    const pad = parseFloat(getComputedStyle(chips).paddingLeft), solid = pad + filterBtn.offsetWidth + 4, over = chips.scrollWidth - chips.clientWidth;
    chips.style.setProperty('--pad', `${pad - 1}px`); chips.style.setProperty('--solid', `${solid}px`); chips.style.scrollPaddingLeft = `${solid + 8}px`;
    chips.style.setProperty('--fade-l', chips.scrollLeft > 1 ? '28px' : '0px'); chips.style.setProperty('--fade-r', over - chips.scrollLeft > 1 ? '28px' : '0px');
  };
  chips.addEventListener('scroll', edges, { passive: true });
  chips.addEventListener('wheel', ev => {
    if (ev.ctrlKey || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX) || chips.scrollWidth <= chips.clientWidth) return;
    ev.preventDefault(); chips.scrollLeft += ev.deltaY * (ev.deltaMode ? 16 : 1);
  }, { passive: false });
  const sized = new ResizeObserver(edges); sized.observe(chips); sized.observe(filterBtn);
  new MutationObserver(edges).observe(chips, { childList: true });
  // Legends, the tour card and the side panels keep clear of the whole dock by this height.
  new ResizeObserver(() => document.body.style.setProperty('--chips', `${dock.offsetHeight}px`)).observe(dock);

  if (calm) el.classList.add('calm');
  filters.onChange(sync); sync();
  return { open, close, toggle, isOpen: () => !el.hidden, setSizeId(id) { sizeId = id; sizing(); }, sync };
}
