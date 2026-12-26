// One search box for cities, organizations, streets and industries. Idle, it says where the map is.
import './search.css';
import { best, esc } from '../format.js';
import { buildIndex, find, norm, span } from './match.js';

const PROMPT = 'Search a city, company or street', NOTHING = 'Nothing matches. Try a name, a street or an industry.';
const PAGE = 150, LISTBOX = 'find-results';
const make = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const mark = (text, q) => { const s = span(text, q); return s ? `${esc(text.slice(0, s[0]))}<b>${esc(text.slice(...s))}</b>${esc(text.slice(s[1]))}` : esc(text); };
const count = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

export function mountSearch({ host, list, data, areas, industries, filters, actions }) {
  const index = buildIndex({ data, areas, industries });
  const colors = new Map(index.industries.map(i => [i.id, i.color]));
  let open = false, place = '', entries = [], drawn = 0, active = -1, groupEl = null;

  host.classList.add('find');
  const icon = make('<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>');
  const input = make(`<input type="text" role="combobox" aria-label="${PROMPT}" aria-autocomplete="list" aria-expanded="false" aria-controls="${LISTBOX}" placeholder="${PROMPT}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">`);
  const clear = make('<button type="button" class="find-clear" aria-label="Close search" hidden>×</button>');
  const said = make('<span class="find-said" aria-live="polite"></span>');
  host.replaceChildren(icon, input, clear, said);
  list.classList.add('find-list'); list.setAttribute('aria-label', 'Search results'); list.hidden = true;
  const scroll = make('<div class="find-scroll"></div>');
  const box = make(`<div id="${LISTBOX}" role="listbox" aria-label="Search results"></div>`);
  const foot = make('<div class="find-foot" hidden><p></p><button type="button">Clear filters</button></div>');
  scroll.append(box, foot); list.replaceChildren(scroll);

  // ---- rows: plain descriptions first, turned into elements only as far as they are needed
  const passes = () => filters.active ? o => filters.passes(o) : null;
  const orgRow = (o, q = '', hit = null) => {
    const at = hit?.place ?? o.places[0], size = best(o.org, 'employees');
    let sub = !at ? '' : mark(at.address, hit?.why === 'address' ? q : '');
    const city = at && o.spread ? index.areaName.get(at.area) ?? at.area : '';
    if (city && !at.address.includes(city)) sub += `, ${esc(city)}`; // unless the address already says it
    if (hit?.why === 'leader') sub = `Led by ${mark(hit.leader, q)}`;
    if (hit?.hidden) sub += '<span class="find-off">Hidden by your filters</span>';
    return { kind: 'org', color: colors.get(o.org.industries[0]) ?? '#9fb0be', name: mark(o.name, q), sub, side: size ? size.value.toLocaleString('en-US') : '', pick: () => actions.org(o.id, at?.site) };
  };
  const cityRow = (c, q = '') => ({ kind: 'city', name: mark(c.name, q),
    sub: c.kind === 'area' ? count(c.organizations, 'organization') : c.mapped ? 'On the map' : 'Not mapped yet',
    pick: () => c.kind === 'area' ? actions.area(c.id) : actions.town(c.town) });
  const rowOf = {
    cities: (x, q) => cityRow(x, q),
    orgs: (x, q) => orgRow(x.o, q, x),
    streets: (x, q) => ({ kind: 'street', name: mark(x.name, q), sub: `${count(x.sites.length, 'place')}${index.areaName.has(x.area) ? `, ${esc(index.areaName.get(x.area))}` : ''}`, pick: () => actions.street(x.name, [...x.sites]) }),
    industries: (x, q) => ({ kind: 'industry', color: x.color, name: mark(x.name, q), sub: 'Show only these', pick: () => actions.industry(x.id) }),
  };

  // The browse view: cities, then every organization by industry. Sorted once.
  const sorted = [...index.orgs].sort((a, b) => a.name.localeCompare(b.name));
  const browseGroups = [...index.industries, { id: null, name: 'Other' }]
    .map(i => ({ name: i.name, orgs: sorted.filter(o => i.id ? o.org.industries[0] === i.id : !colors.has(o.org.industries[0])) }));
  function browse() {
    const out = index.cities.filter(c => c.kind === 'area').map(c => ({ group: 'Cities', row: () => cityRow(c) }));
    const ok = passes(); let shown = 0;
    for (const g of browseGroups) for (const o of g.orgs) if (!ok || ok(o.org)) { out.push({ group: g.name, row: () => orgRow(o) }); shown++; }
    return { out, note: ok && !shown ? 'No organizations match your filters.' : '', offer: !!ok && !shown };
  }
  function typed(value) {
    const { q, groups } = find(index, value, passes());
    const out = groups.flatMap(g => g.items.map(x => ({ group: g.label, row: () => rowOf[g.id](x, q) })));
    return { out, note: out.length ? '' : NOTHING, offer: false };
  }

  function more(upto) {
    for (; drawn < Math.min(upto, entries.length); drawn++) {
      const e = entries[drawn], r = e.row();
      if (!drawn || e.group !== entries[drawn - 1].group) {
        groupEl = make(`<div role="group" aria-labelledby="find-g${drawn}"><div class="find-head" role="presentation" id="find-g${drawn}">${esc(e.group)}</div></div>`);
        box.append(groupEl);
      }
      const el = make(`<div class="find-row ${r.kind}" role="option" id="find-o${drawn}" data-i="${drawn}" aria-selected="false"${r.color ? ` style="--c:${esc(r.color)}"` : ''}><i aria-hidden="true"></i><span>${r.name}<small>${r.sub}</small></span>${r.side ? `<em aria-label="${r.side} employees">${r.side}</em>` : ''}</div>`);
      e.pick = r.pick; groupEl.append(el);
    }
  }

  function draw() {
    const value = input.value, asking = !!norm(value), { out, note, offer } = asking ? typed(value) : browse();
    entries = out; drawn = 0; active = -1; box.textContent = ''; input.removeAttribute('aria-activedescendant');
    foot.hidden = !note; foot.firstChild.textContent = note; foot.lastChild.hidden = !offer;
    more(PAGE); scroll.scrollTop = 0;
    if (asking && out.length) light(0, false);
    said.textContent = asking ? (out.length ? count(out.length, 'result') : NOTHING) : note;
    clear.setAttribute('aria-label', value ? 'Clear search' : 'Close search');
  }

  function light(i, follow = true) {
    box.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    active = i; if (i >= drawn) more(i + PAGE);
    const el = document.getElementById(`find-o${i}`); if (!el) return;
    el.setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', el.id);
    if (!follow) return;
    if (i === 0) scroll.scrollTop = 0;
    else { // only the list scrolls, never the page behind it
      const a = el.getBoundingClientRect(), b = scroll.getBoundingClientRect();
      if (a.top < b.top + 30) scroll.scrollTop -= b.top + 30 - a.top; else if (a.bottom > b.bottom - covered()) scroll.scrollTop += a.bottom - b.bottom + covered();
    }
  }

  // ---- open, close, pick
  function show(keep = false) {
    if (open) return;
    open = true; if (!keep) input.value = '';
    list.hidden = false; clear.hidden = false; host.classList.add('on'); input.setAttribute('aria-expanded', 'true');
    keyboard(); draw(); actions.opened?.();
  }
  function hide(blur = true) {
    if (!open) return;
    open = false; list.hidden = true; clear.hidden = true; host.classList.remove('on'); input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
    box.textContent = ''; entries = []; drawn = 0; said.textContent = '';
    input.value = place;
    if (blur && list.contains(document.activeElement)) document.activeElement.blur();
    if (blur && document.activeElement === input) input.blur(); else if (document.activeElement === input) input.select();
    actions.closed?.();
  }
  function pick(i) {
    const e = entries[i]; if (!open || !e?.pick) return;
    e.pick(); hide(); input.blur();
  }

  // ---- a phone's on-screen keyboard covers the foot of the list; leave room to scroll past it
  const view = window.visualViewport;
  const covered = () => view ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
  const keyboard = () => list.style.setProperty('--covered', `${covered()}px`);
  view?.addEventListener('resize', () => { if (open) keyboard(); });

  // ---- events
  input.addEventListener('focus', () => show());
  input.addEventListener('click', () => show());
  input.addEventListener('input', () => { if (open) draw(); else show(true); });
  clear.addEventListener('click', () => { if (input.value) { input.value = ''; draw(); input.focus(); } else hide(); });
  host.addEventListener('mousedown', ev => { if (ev.target !== input) { ev.preventDefault(); if (!ev.target.closest('button')) input.focus(); } });
  list.addEventListener('mousedown', ev => ev.preventDefault()); // the input keeps focus while a row is pressed
  list.addEventListener('click', ev => { const row = ev.target.closest('.find-row'); if (row) pick(+row.dataset.i); });
  list.addEventListener('mousemove', ev => { const row = ev.target.closest('.find-row'); if (row && +row.dataset.i !== active) light(+row.dataset.i, false); });
  scroll.addEventListener('scroll', () => { if (drawn < entries.length && scroll.scrollTop + scroll.clientHeight > scroll.scrollHeight - 600) more(drawn + PAGE); }, { passive: true });
  scroll.addEventListener('touchmove', () => input.blur(), { passive: true }); // scrolling puts the keyboard away
  foot.lastChild.addEventListener('click', () => { filters.reset(); draw(); input.focus(); });

  function keys(ev) {
    if (ev.isComposing) return;
    if (ev.key === 'Escape') { if (!open) return; ev.preventDefault(); ev.stopPropagation(); if (ev.currentTarget === list) input.focus(); hide(false); return; }
    if (ev.target !== input) return;
    const to = { ArrowDown: () => active + 1, ArrowUp: () => active - 1, Home: () => 0, End: () => entries.length - 1 }[ev.key];
    if (to) {
      if (!open) { if (ev.key.startsWith('Arrow')) { ev.preventDefault(); show(); } return; }
      ev.preventDefault(); if (!entries.length) return;
      const i = to(); light(i < 0 ? entries.length - 1 : i >= entries.length ? 0 : i);
    } else if (ev.key === 'Enter') { ev.preventDefault(); if (open) pick(Math.max(active, 0)); }
    else if (ev.key === 'Tab' && !ev.shiftKey && open && !foot.hidden && !foot.lastChild.hidden) { ev.preventDefault(); foot.lastChild.focus(); }
  }
  input.addEventListener('keydown', keys); list.addEventListener('keydown', keys);
  const inside = el => host.contains(el) || list.contains(el);
  for (const el of [host, list]) el.addEventListener('focusout', ev => { if (ev.relatedTarget && !inside(ev.relatedTarget)) hide(false); });
  // A button that says it controls the list opens and shuts it itself.
  document.addEventListener('pointerdown', ev => { if (open && !inside(ev.target) && !ev.target.closest?.('[aria-controls="list"]')) hide(); }, true);
  document.addEventListener('keydown', ev => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    if (!host.getClientRects().length || host.closest('[inert]') || document.querySelector('dialog[open]')) return;
    ev.preventDefault(); input.focus(); show();
  });

  const api = {
    where(text) {
      text = text ?? ''; if (text === place) return;
      place = text; if (!open) input.value = place;
    },
    open: () => show(),
    close: () => hide(),
    isOpen: () => open,
    focus() { input.focus(); show(); },
    refresh() {
      if (!open) return;
      const top = scroll.scrollTop, was = drawn; draw(); more(was); scroll.scrollTop = top;
    },
  };
  filters.onChange(() => api.refresh());
  return api;
}
