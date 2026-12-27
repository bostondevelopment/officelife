// The one panel on the left: filters, figures and everything about connections. Also the dock under the map.
// The panel only ever changes who is on the map. The two switches in it, lights and lines, say so and are drawn differently.
import './filters.css';
import { esc } from '../format.js';
import { sheet } from '../sheets.js';
import { Skyline } from './skyline.js';

const LINKS = 'links', SPARK = 16;
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg>';
const TABS = [['type', 'Type'], ['figures', 'Figures'], ['ties', 'Connections'], ['views', 'Views']];
const $ = id => document.getElementById(id);
const make = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const flag = (el, name, on) => el.setAttribute(name, String(on));
const word = (act, g, label) => `<button type="button" class="word" data-act="${act}" data-group="${esc(g.id)}" aria-label="${label}: ${esc(g.name)}">${label}</button>`;
const toggleRow = (act, title) => `<button type="button" class="fswitch" role="switch" aria-checked="false" data-act="${act}"><i aria-hidden="true"></i><span><b>${title}</b><small></small></span></button>`;

export function mountFilters({ filters, views: every, lights, colors, swatch, setLights, setLines, show: showOrg, onOpen, calm }) {
  const el = $('filters'), chips = $('chips'), tags = $('tags'), dock = $('dock');
  const industry = filters.group('industry'), links = filters.group(LINKS), owners = filters.group('ownership');
  const views = every.map(v => ({ ...v, n: filters.matches(v.q) })).filter(v => v.n); // an area with few figures cannot answer every question
  const total = () => filters.orgs.length, colorOf = o => colors[o.industries[0]] ?? '#9fb0be';
  let tab = 'type', fig = filters.rangeOf('revenue') ?? filters.ranges[0], lit = null, byButton = false, before = null, fresh = true;

  // ---- built once; after this only attributes and text change, so focus and drags survive
  const row = (g, i) => `<button type="button" class="pick" data-act="pick" data-group="${esc(g.id)}" data-item="${esc(i.id)}" style="--c:${esc(i.color ?? '#c9d6e0')}">${g.id === LINKS ? swatch(i.id) : '<i aria-hidden="true"></i>'}<span>${esc(i.name)}</span><em></em></button>`;
  const group = (g, title, cls) => g ? `<section class="fgroup ${cls}" data-id="${esc(g.id)}"><div class="fhead"><h3 id="fg-${esc(g.id)}">${title}</h3>${word('all', g, 'All')}${word('none', g, 'None')}</div><div class="picks" role="group" aria-labelledby="fg-${esc(g.id)}">${g.items.map(i => row(g, i)).join('')}</div></section>` : '';
  const page = { };
  page.type = `${group(industry, 'Industry', 'two')}${group(owners, 'Owned as', 'two')}`;
  page.figures = `<div class="figs" role="group" aria-label="Figure">${filters.ranges.map(r => `<button type="button" data-act="fig" data-fig="${esc(r.id)}"><b>${esc(r.name)}</b><span></span><svg viewBox="0 0 ${SPARK} 10" preserveAspectRatio="none" aria-hidden="true"><path/></svg></button>`).join('')}</div>
    <div class="sky"><p class="read" aria-hidden="true"><b></b><span></span></p><canvas aria-hidden="true"></canvas><div class="slide"><input type="range" min="0" max="1000"><input type="range" min="0" max="1000"></div><div class="ticks" aria-hidden="true"></div></div>
    <label class="unknown"><input type="checkbox"><span></span></label><p class="fnote"></p>${toggleRow('lights', 'Show as lights on the map')}`;
  page.ties = `${toggleRow('lines', 'Draw the lines on the map')}${group(links, 'Kind of connection', 'one')}<div class="ends" role="group" aria-label="Which connections to draw"><p>Your other filters are on. Draw a connection when</p><div><button type="button" data-act="ends" data-ends="either">one end matches</button><button type="button" data-act="ends" data-ends="both">both ends match</button></div></div>`;
  page.views = `<p class="fnote lead">${views.length ? 'Each of these sets the filters for you. Press it again to go back to what you had.' : 'There are not enough published figures here yet.'}</p><div class="views">${views.map((v, i) => `${v.group === views[i - 1]?.group ? '' : `<h3>${esc(v.group)}</h3>`}<button type="button" data-act="view" data-i="${i}" aria-pressed="false"><span><b>${esc(v.name)}</b><small>${esc(v.how)}</small></span><em>${v.n}</em></button>`).join('')}</div>`;

  el.tabIndex = -1;
  el.append(...[
    `<div class="ftop"><h2 tabindex="-1" aria-label="Filters"><b></b> <span></span></h2><button type="button" class="reset" data-act="reset">Clear all</button><button type="button" class="shut" data-act="close" aria-label="Close filters">×</button><div class="mix" aria-hidden="true">${industry.items.map(i => `<i data-item="${esc(i.id)}" style="--c:${esc(i.color)}"></i>`).join('')}</div>
      <div class="ftabs" role="tablist" aria-label="Filter by">${TABS.map(([id, name]) => `<button type="button" role="tab" id="ft-${id}" aria-controls="fp-${id}" data-act="tab" data-tab="${id}">${name}<b hidden></b></button>`).join('')}</div></div>`,
    ...TABS.map(([id]) => `<div class="fpage ${id}" role="tabpanel" id="fp-${id}" aria-labelledby="ft-${id}" hidden>${page[id]}</div>`),
  ].map(make));
  // The path finder and the stories are run by the connections layer; they live here.
  $('fp-ties').append(...$('linkMore').children); $('linkMore').remove();
  sheet(el, ['half', 'full'], 'half', () => close());

  const filterBtn = make(`<button type="button" id="filterBtn" data-act="toggle" aria-expanded="false" aria-controls="filters">${ICON}<span>Filters</span><b hidden></b></button>`);
  chips.prepend(filterBtn, ...(industry ? [make(word('all', industry, 'All')), make(word('none', industry, 'None')), ...industry.items.map(i => make(`<button type="button" class="ind tint" data-act="pick" data-group="industry" data-item="${esc(i.id)}" style="--c:${esc(i.color)}">${esc(i.name)}</button>`))] : []));
  const openers = [filterBtn];

  // ---- clicks
  function act(ev) {
    const b = ev.target.closest('button[data-act]'); if (!b || !ev.currentTarget.contains(b)) return;
    const { act: what, group: id, item } = b.dataset;
    if (what === 'pick') filters.pick(id, item);
    else if (what === 'all') filters.all(id);
    else if (what === 'none') filters.none(id);
    else if (what === 'reset') filters.reset();
    else if (what === 'ends') filters.setEnds(b.dataset.ends);
    else if (what === 'tab') turn(b.dataset.tab);
    else if (what === 'fig') choose(filters.rangeOf(b.dataset.fig));
    else if (what === 'lights') setLights(lit ? null : fig.lights);
    else if (what === 'lines') setLines(!document.body.classList.contains('linking'));
    else if (what === 'view') view(views[+b.dataset.i]);
    else if (what === 'close') close();
    else if (what === 'toggle') toggle();
  }
  for (const host of [el, chips]) host.addEventListener('click', act);
  el.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
    const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!d || ev.target.getAttribute('role') !== 'tab') return;
    ev.preventDefault(); const i = TABS.findIndex(t => t[0] === tab); turn(TABS[(i + d + TABS.length) % TABS.length][0]); $(`ft-${tab}`).focus();
  });
  function turn(id) { tab = id; fresh = true; el.scrollTop = 0; panel(); }
  /** One figure is open at a time. If lights are on, they follow it, so the chart and the map always agree. */
  function choose(r) { if (r === fig) return; fig = r; fresh = true; if (lit) setLights(r.lights ?? null); panel(); }
  function view(v) {
    if (filters.same(v.q)) { filters.read(new URLSearchParams(before ?? '')); before = null; return; }
    if (!views.some(x => filters.same(x.q))) before = filters.write(new URLSearchParams()).toString();
    filters.read(new URLSearchParams(v.q));
  }

  // ---- the skyline and its two handles
  const sky = el.querySelector('.sky'), [lo, hi] = sky.querySelectorAll('input'), read = sky.querySelector('.read'), unknown = el.querySelector('.unknown'); let frame = 0, moved = [false, false], hovered = null;
  const at = j => filters.fromSlider(fig, [lo, hi][j].value / 1000);
  const chart = new Skyline(sky.querySelector('canvas'), { color: colorOf, calm, onPick: showOrg, onHover: o => { hovered = o; readout(); } });
  function readout() { text(read.querySelector('b'), hovered ? hovered.name : fig.name); text(read.querySelector('span'), hovered ? filters.short(fig, fig.values.get(hovered.id)) : filters.say(fig)); read.classList.toggle('on', !!fig.range && !hovered); }
  function drag(j) {
    // Handles cannot cross, and neither can reach the far end, which would read as "no limit".
    if (j === 0) lo.value = Math.min(+lo.value, +hi.value, 999); else hi.value = Math.max(+hi.value, +lo.value, 1);
    moved[j] = true; const r = fig;
    frame ||= requestAnimationFrame(() => { frame = 0; if (r !== fig) return; const next = [0, 1].map(k => moved[k] ? at(k) : r.range?.[k] ?? null); moved = [false, false]; filters.setRange(r.id, ...next); });
  }
  [lo, hi].forEach((input, j) => {
    input.addEventListener('input', () => drag(j));
    // Tidy numbers make many positions read the same, so an arrow key goes on to the next different one.
    input.addEventListener('keydown', ev => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key]; if (!d) return;
      ev.preventDefault(); const from = at(j); let v = +input.value;
      do v += d; while (v > 0 && v < 1000 && filters.fromSlider(fig, v / 1000) === from);
      input.value = v; drag(j);
    });
  });
  unknown.querySelector('input').addEventListener('change', ev => filters.setUnknown(fig.id, ev.target.checked));

  function figures() {
    for (const b of el.querySelectorAll('[data-fig]')) {
      const r = filters.rangeOf(b.dataset.fig), n = filters.columns(r.id, SPARK).cols.map(c => c.length), top = Math.max(1, ...n);
      flag(b, 'aria-pressed', r === fig); b.classList.toggle('on', !!r.range); text(b.querySelector('span'), filters.say(r));
      b.querySelector('path').setAttribute('d', n.map((k, i) => k ? `M${i + .08} 10V${(10 - Math.max(1, k / top * 10)).toFixed(1)}h.84V10z` : '').join(''));
    }
    const r = fig, { cols, known, unknown: missing } = filters.columns(r.id, r.values.size < 160 ? 19 : 26), order = new Map(industry.items.map((i, k) => [i.id, k]));
    for (const c of cols) c.sort((a, b) => order.get(a.industries[0]) - order.get(b.industries[0]));
    if (!frame) [lo, hi].forEach((input, j) => { const v = r.range?.[j] ?? null; if (fresh || filters.fromSlider(r, input.value / 1000) !== v) input.value = v == null ? j * 1000 : Math.min(999, Math.max(1, Math.round(filters.toSlider(r, v) * 1000))); });
    const [a, b] = [lo.value / 1000, hi.value / 1000]; lo.style.zIndex = a > .5 ? 2 : 1; hi.style.zIndex = a > .5 ? 1 : 2;
    [lo, hi].forEach((input, j) => { const v = r.range?.[j] ?? null; input.setAttribute('aria-label', `${r.name}, ${j ? 'highest' : 'lowest'}`); input.setAttribute('aria-valuetext', v != null ? filters.short(r, v) : 'No limit'); });
    chart.set({ cols, from: a, to: b, on: !!r.range, fresh, inside: o => filters.passes(o) }); readout();
    if (fresh) sky.querySelector('.ticks').innerHTML = filters.ticks(r).map(t => `<span style="left:${(t.at * 100).toFixed(1)}%">${esc(t.text)}</span>`).join('');
    unknown.classList.toggle('still', !r.range); unknown.hidden = !missing; unknown.querySelector('input').disabled = !r.range; unknown.querySelector('input').checked = !r.range || r.unknown;
    text(unknown.querySelector('span'), r.range ? `Keep the ${missing} with no published figure` : `${known} have a published figure, ${missing} do not`);
    const note = el.querySelector('.figures .fnote'); text(note, r.note ?? ''); note.hidden = !r.note;
    const s = el.querySelector('[data-act=lights]'); s.hidden = !r.lights; flag(s, 'aria-checked', !!lit && lit === r.lights); text(s.querySelector('small'), lights[r.lights]?.split('. ')[0].replace(/\.$/, '') ?? '');
  }

  // ---- redrawing
  function choices(host, g, counts) {
    const top = Math.max(1, ...counts.values());
    for (const b of host.querySelectorAll('[data-act=pick]')) {
      if (b.dataset.group !== g.id) continue; const n = counts.get(b.dataset.item);
      flag(b, 'aria-pressed', filters.isOn(g.id, b.dataset.item)); b.classList.toggle('zero', !n); b.style.setProperty('--n', (n / top).toFixed(3));
      const em = b.querySelector('em'); if (em) text(em, String(n));
    }
  }
  function panel() {
    const reset = el.querySelector('.reset'), held = document.activeElement === reset, n = filters.passing.size;
    text(el.querySelector('h2 b'), String(n)); text(el.querySelector('h2 span'), n === total() ? 'organizations, all of them' : `of ${total()} organizations`);
    reset.hidden = !filters.active; if (held && reset.hidden) el.querySelector('h2').focus({ preventScroll: true });
    const mix = new Map(); for (const o of filters.orgs) if (filters.passes(o)) mix.set(o.industries[0], (mix.get(o.industries[0]) ?? 0) + 1);
    for (const i of el.querySelectorAll('.mix i')) i.style.flexGrow = mix.get(i.dataset.item) ?? 0;
    const used = { type: [industry, owners].reduce((s, g) => s + (g?.set ? Math.max(1, g.set.size) : 0), 0), figures: filters.ranges.filter(r => r.range).length, ties: links?.set ? Math.max(1, links.set.size) : 0, views: 0 };
    for (const [id, name] of TABS) {
      const b = $(`ft-${id}`), badge = b.querySelector('b'), on = id === tab; flag(b, 'aria-selected', on); b.tabIndex = on ? 0 : -1; badge.hidden = !used[id]; text(badge, String(used[id])); $(`fp-${id}`).hidden = !on;
      if (used[id]) b.setAttribute('aria-label', `${name}, ${used[id]} on`); else b.removeAttribute('aria-label');
    }
    if (tab === 'type' || tab === 'ties') for (const box of $(`fp-${tab}`).querySelectorAll('.fgroup')) { const g = filters.group(box.dataset.id); box.toggleAttribute('data-set', !!g.set); choices(box, g, filters.counts(g.id)); }
    if (tab === 'ties') {
      el.querySelector('.ends').hidden = !filters.narrowed; for (const b of el.querySelectorAll('[data-ends]')) flag(b, 'aria-pressed', filters.ends === b.dataset.ends);
      const s = el.querySelector('[data-act=lines]'); flag(s, 'aria-checked', document.body.classList.contains('linking')); text(s.querySelector('small'), `${filters.links.length} known so far, each with a source`);
    }
    if (tab === 'figures') figures();
    if (tab === 'views') for (const b of el.querySelectorAll('[data-act=view]')) flag(b, 'aria-pressed', filters.same(views[+b.dataset.i].q));
    if (fresh && tab === 'figures') { const b = el.querySelector('[data-fig][aria-pressed=true]'), box = b.parentElement; box.scrollLeft = b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2; }
    fresh = false;
  }

  let shownTags = '', list = [];
  function tagRow() {
    list = filters.tags();
    const html = filters.active ? `<span>${filters.passing.size} of ${total()}</span>${list.map((t, i) => `<button type="button" data-i="${i}"${t.color ? ` class="tint" style="--c:${esc(t.color)}"` : ''} aria-label="Remove filter: ${esc(t.text)}">${esc(t.text)}<b aria-hidden="true">×</b></button>`).join('')}<button type="button" class="word" data-reset>Clear all</button>` : '';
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
    const n = filters.tags().length;
    for (const b of openers) { const badge = b.querySelector('b'); badge.hidden = !n; text(badge, String(n)); b.setAttribute('aria-label', n ? `Filters, ${n} active` : 'Filters'); }
    tagRow();
    if (!el.hidden) panel();
  }

  // ---- opening
  const visibleOpener = () => openers.find(b => b?.getClientRects().length);
  function show(on) {
    if (el.hidden !== on) return;
    const held = el.contains(document.activeElement);
    el.hidden = !on; document.body.classList.toggle('filtering', on);
    for (const b of openers) flag(b, 'aria-expanded', on);
    onOpen?.(on);
    // The button that was pressed is usually hidden now, so focus moves with the panel.
    if (on) { fresh = true; panel(); el.scrollTop = 0; el.querySelector('h2').focus({ preventScroll: true }); }
    else if (held || document.activeElement === document.body) visibleOpener()?.focus({ preventScroll: true });
  }
  /** Opens on a tab if one is named. `auto` means the Connections button did it, so switching the lines off there may close it again. */
  const open = (id, auto = false) => { if (id && id !== tab) { tab = id; fresh = true; el.scrollTop = 0; } if (el.hidden) { byButton = auto; show(true); } else panel(); };
  const close = () => show(false), toggle = () => { if (el.hidden) open(); else close(); };
  const leave = () => { if (byButton && tab === 'ties') close(); };
  // Lines can be switched from several places (the button above the map, the tour, the lights), so the switch follows the map itself.
  let lines = false;
  new MutationObserver(() => { const on = document.body.classList.contains('linking'); if (on === lines) return; lines = on; if (!el.hidden) panel(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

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
  return {
    /** Brings part of the open tab into view by moving the panel alone; scrollIntoView would also push the page up on phones. */
    reveal(part) { const top = part.getBoundingClientRect().top - el.querySelector('.ftop').getBoundingClientRect().bottom - 10, low = part.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom + 14; if (top < 0 || low > 0) el.scrollTop += Math.min(top, Math.max(low, top < 0 ? top : 0)); },
    open, close, toggle, leave, lines: setLines, isOpen: () => !el.hidden, sync,
    /** Lights can also be switched from the buttons above the map, so the panel opens on the same figure. */
    setLights(id) { lit = id; const r = id && filters.ranges.find(x => x.lights === id); if (r && r !== fig) { fig = r; fresh = true; } if (!el.hidden) panel(); },
  };
}
