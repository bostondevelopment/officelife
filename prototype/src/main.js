import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource-variable/overpass';
import './style.css';
import maplibregl from 'maplibre-gl';
import { CityScene } from './scene.js';
import { heights, sheet } from './sheets.js';
import { Connections, swatch } from './connections/index.js';
import './phone.css'; // after the rest, so the phone layout wins
import './filters/filters.css';
import { Filters, VIEWS, drawable, floorArea, inDollars, money } from './filters/state.js';
import { mountFilters } from './filters/panel.js';
import { TYPES } from './connections/arcs.js';
import linkData from './connections/data.json';
import profiles from './filters/profiles.json';
import { unpack } from './shapes.js';
import { Trains } from './trains.js';
import { card } from './panel.js';
import { Plain } from './plain.js';
import { amount, best, esc } from './format.js';
import { Book, enrich } from './pages/render.js';
import { Pages } from './pages/index.js';

const $ = id => document.getElementById(id);
const load = (url, as = 'json') => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r[as](); });
// Pages live in folders (boston/ey/), so everything the app loads is found from the site's root.
const ROOT = import.meta.env.DEV ? '/' : new URL('.', document.baseURI).pathname;
if (!document.querySelector('base')) document.head.prepend(Object.assign(document.createElement('base'), { href: ROOT }));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GROUND = '#0b1219';
// Each light stands for `per` people or jobs; `spread` and `dot` are sizes in metres.
const area = (o, s) => ({ value: floorArea(s) });
const MEASURES = {
  people: { name: 'Employees', per: 25, spread: 9.5, dot: 8, of: o => best(o, 'employees'), legend: 'Each light is 25 employees. Most counts cover the whole organization, not just {place}.' },
  jobs: { name: 'Open jobs', per: 1, spread: 15, dot: 10, of: o => best(o, 'openings'), legend: 'Each light is one open job, as listed by the employer. Some lists cover all locations.' },
  revenue: { name: 'Revenue', unit: 'money', per: 1e8, spread: 11, dot: 9, of: o => inDollars(money(o)), legend: 'Each light is $100 million of yearly revenue, for the whole organization.' },
  market: { name: 'Market value', unit: 'money', per: 1e8, spread: 10, dot: 8, of: o => inDollars(best(o, 'market-value')), legend: 'Each light is $100 million of market value. Only companies listed on a stock exchange have one.' },
  raised: { name: 'Money raised', unit: 'money', per: 2e6, spread: 9.5, dot: 8, of: o => inDollars(best(o, 'raised')), legend: 'Each light is $2 million raised. For investors, this is usually their latest fund.' },
  connections: { name: 'Connections', per: 1, spread: 42, dot: 26, of: (o, s, x) => ({ value: x.degree.get(o.id) ?? 0 }), legend: 'Each light is one known connection to another organization on the map.' },
  building: { name: 'Building size', unit: 'area', per: 1000, spread: 11, dot: 9, perSite: true, of: area, legend: 'Each light is about 1,000 square feet, estimated from the shape and height of the whole building.' },
};

async function baseStyle() {
  try {
    const style = await load('https://tiles.openfreemap.org/styles/dark');
    style.layers = style.layers.filter(l => !/^building|oneway|highway_name|boundary|aeroway|place|ne2|railway/.test(l.id));
    const paint = (test, prop, value) => style.layers.filter(l => test.test(l.id)).forEach(l => { l.paint = { ...l.paint, [prop]: value }; delete l.paint['fill-pattern']; });
    paint(/^background/, 'background-color', GROUND);
    paint(/^water$/, 'fill-color', '#050a10');
    paint(/^landuse_residential/, 'fill-color', GROUND);
    paint(/wood|park/, 'fill-color', '#0f1f1c');
    paint(/^highway_(path|minor)/, 'line-color', '#16212b');
    paint(/^highway_(major|motorway)/, 'line-color', '#1f2e3a');
    return style;
  } catch {
    return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': GROUND } }] };
  }
}

async function start() {
  const index = await load('atlas/index.json'), folder = location.pathname.startsWith(ROOT) ? location.pathname.slice(ROOT.length).split('/')[0] : '', asked = index.territories.some(t => t.id === folder) ? folder : new URLSearchParams(location.search).get('territory');
  const here = index.territories.find(t => t.id === asked) ?? index.territories[0], dir = `atlas/${here.id}`;
  const [style, T, sites, orgs, bin, plainList] = await Promise.all([baseStyle(), load(`${dir}/territory.json`), load(`${dir}/sites.json`), load(`${dir}/orgs.json`), load(`${dir}/city.bin`, 'arrayBuffer'), load(`${dir}/plain.json`).catch(() => [])]);
  enrich(orgs, profiles);
  const industries = index.industries.filter(i => orgs.some(o => o.industries.includes(i.id))).sort((a, b) => a.order - b.order);
  document.title = `Office Life: ${T.name}`; $('map').setAttribute('aria-label', `3D map of ${T.name}`);
  // Organizations in the other areas we cover, for search and for connections that leave this one.
  const mine = new Set(orgs.map(o => o.id)), away = new Map();
  if (index.territories.length > 1) {
    for (const x of await load('atlas/everywhere.json').catch(() => [])) if (x.territory !== here.id && !mine.has(x.id) && !away.has(x.id)) away.set(x.id, { ...x, area: index.territories.find(t => t.id === x.territory)?.name ?? x.territory, href: `${ROOT}?territory=${x.territory}#${x.site}` });
    const pick = $('city'); pick.hidden = false; pick.replaceChildren(...index.territories.map(t => new Option(t.name, t.id, false, t.id === here.id)));
    pick.onchange = () => { location.href = `${ROOT}?territory=${pick.value}`; };
  }
  const [w, s, e, n] = T.bbox, home = T.home, small = () => innerWidth <= 720;
  const map = new maplibregl.Map({
    container: 'map', style, ...home, ...(calm ? {} : { center: [home.center[0] + .028, home.center[1] - .004], zoom: home.zoom - 1.6, pitch: 35, bearing: home.bearing - 42 }),
    minZoom: 12, maxZoom: 20.6, maxPitch: 78, maxBounds: [[w - .025, s - .012], [e + .025, n + .012]],
    canvasContextAttributes: { antialias: true }, attributionControl: false,
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: `Buildings: ${['Overture Maps', 'OpenStreetMap', ...T.credits].join(', ')}. Logos belong to their owners; not affiliated.` }));
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const city = new CityScene({ background: unpack(bin, T.frame.mid, T.frame.step), sites, orgs, industries, activities: index.activities, casts: index.casts, frame: T.frame, mercator: maplibregl.MercatorCoordinate.fromLngLat(T.origin) });
  const filters = new Filters({ orgs, sites, industries, types: TYPES, links: drawable(linkData, new Set(orgs.map(o => o.id))) });
  const plain = new Plain(city, plainList, index['plain-reasons'] ?? []);
  let trains = null, pages = null;
  /** The map's own address: the city if it is not the first, any filters, and the open building. */
  let query = location.search;
  const mapUrl = spot => { const q = new URLSearchParams(query); if (here !== index.territories[0]) q.set('territory', here.id); const t = q.toString().replaceAll('%2C', ','); return `${ROOT}${t ? `?${t}` : ''}${spot ? `#${spot.id}` : ''}`; };
  let links = null; // lines between organizations, a layer over the finished city
  if (import.meta.env.DEV) window.app = { map, city, plain, filters, get trains() { return trains; }, get pages() { return pages; }, get links() { return links; } };

  const pool = [];
  let last = 0, spin = false, flight = 0, flying = null, arrived = true, opened = false;
  const wake = () => map.triggerRepaint();
  city.onChange = wake;
  const layer = {
    id: 'city', type: 'custom', renderingMode: '3d',
    onAdd: (_, gl) => { city.attach(gl, map.getCanvas()); links ??= new Connections(city, filters, away); links.menu = ui; links.pick = (spot, i) => drawPanel(spot, i); },
    render: (_, args) => {
      const now = performance.now(), dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
      links.before(); let moving = city.step(dt, map, args.defaultProjectionData.mainMatrix); moving = links.after(dt, map) || moving; moving = plain.step(dt, calm) || moving;
      if (trains?.step(calm ? 9 : dt, 512 * 2 ** map.getZoom() * city.unit, city.selected || city.measure ? .45 : 1)) moving = true;
      city.render(); drawCounts();
      if (spin && !map.isMoving()) map.setBearing(map.getBearing() + dt * (pages?.open ? 1.1 : 2.4));
      if ((moving || spin) && !pages?.covered) map.triggerRepaint(); // a page scrolled over the picture needs no new frames
    },
  };
  map.on('style.load', () => {
    // The style loads again if the browser drops the graphics context; only the layer needs putting back then.
    if (opened) { if (!map.getLayer('city')) map.addLayer(layer); return; } opened = true;
    // On phones the open credits would cover the filters; the info button still shows them.
    if (small()) { const a = document.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); }
    map.setSky({ 'sky-color': '#070c12', 'horizon-color': '#16242f', 'fog-color': GROUND, 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 });
    map.addLayer(layer); $('status').hidden = true; document.body.classList.add('ready'); map.resize(); // the window may have changed size while the city was loading
    if (pages.start()) { if (T.transit) startTrains(); return; }
    const first = city.spots.find(x => x.id === decodeURIComponent(location.hash.slice(1)));
    if (first) select(first); else if (!calm) map.flyTo({ ...home, duration: 5200, essential: true });
    if (T.transit) startTrains();
  });

  // ---- moving around
  const fit = spot => {
    const wide = !small(), tall = 62 + spot.top + 50, room = Math.min(wide ? innerWidth - 360 : innerWidth, innerHeight * 1.15) * .74;
    return Math.min(17.3 - (wide ? 0 : .7), 16.95 - Math.log2(tall / 150) * .8 - (wide ? 0 : .7), Math.log2(room / (1.7 * spot.radius) / 512 / city.unit));
  };
  /** Open a building that has no company on it, and say why. */
  function selectPlain(p) {
    if (plain.chosen === p) return;
    if (p && city.selected) select(null);
    plain.choose(p); $('tip').hidden = true; $('panel').hidden = !p; document.body.classList.toggle('chosen', !!p); wake();
    if (!p) { glide({ center: map.getCenter(), zoom: Math.min(map.getZoom(), 15.2), pitch: map.getPitch(), bearing: map.getBearing(), elevation: 0, padding: { left: 0, right: 0, bottom: 0 } }, 900, () => map.setCenterClampedToGround(true)); return; }
    closeList(); if (small()) ui.close(); const el = $('panel'); el.innerHTML = plain.card(p); el.scrollTop = 0; $('close').onclick = () => { selectPlain(null); $('listBtn').focus(); };
    glide({ center: place(p.center), zoom: Math.min(16.3, fit({ ...p, radius: Math.max(p.radius, 60) })), pitch: 60, bearing: map.getBearing() + 12, elevation: p.top * .5, padding: small() ? { left: 0, right: 0, bottom: 58 + heights.half() } : { left: ui.isOpen() ? 400 : 0, right: 300, bottom: 0 } }, 1800);
  }
  function select(spot, { orbit = true } = {}) {
    if (plain.chosen) { if (spot) plain.choose(null); else { selectPlain(null); return; } }
    if (city.selected === spot) { if (spot) { closeList(); if (!arrived) approach(spot, orbit); } return; }
    city.selected = spot; spin = false; $('tip').hidden = true;
    if (spot && small()) ui.close();
    $('panel').hidden = !spot; document.body.classList.toggle('chosen', !!spot);
    if (!spot) city.focus = null;
    if (!pages?.open) history.replaceState(null, '', mapUrl(spot));
    if (spot) {
      if (city.measure) setMode('city');
      drawPanel(spot); closeList();
      approach(spot, orbit);
    } else glide({ center: map.getCenter(), zoom: Math.min(map.getZoom(), 15.2), pitch: Math.min(map.getPitch(), 62), bearing: map.getBearing(), elevation: 0, padding: { left: 0, right: 0, bottom: 0 } }, 1200, () => map.setCenterClampedToGround(true));
    wake();
  }
  function approach(spot, orbit) {
    // Aim at the middle of the lifted building, so scrolling in leads to its windows; look down into a ballpark.
    const campus = spot.radius > 130, park = !!spot.home; arrived = false;
    const signs = spot.tenants.length, back = campus ? 0 : signs > 4 ? (small() ? .45 : .15) : signs > 2 && small() ? .2 : 0; // leave room for a tall group of signs
    glide({ center: place(campus ? spot.center : spot.roof), zoom: fit(spot) - back + (park ? .35 : 0), pitch: park ? 50 : campus ? 58 : 66, bearing: park ? spot.toward - 4 : map.getBearing() + 35, elevation: 62 + (campus ? 0 : spot.top * .55 + back * 130), padding: small() ? { left: 0, right: 0, bottom: 58 + heights.half() } : { left: ui.isOpen() ? 400 : 0, right: 300, bottom: 0 } }, 2600, () => { arrived = true; if (city.selected === spot && !calm && orbit && !park) { spin = true; wake(); } });
  }
  /** Let go of the camera. If it was on its way down to street level, put it there without a jump. */
  function stop() {
    spin = false; flight++; const f = flying; flying = null;
    const up = map.getCenterElevation(); if (!f || f.elevation || !up) { if (f && !f.elevation) map.setCenterClampedToGround(true); return; }
    // Slide the target along the line of sight until it meets the street: same camera, same picture.
    const p = map.getPitch() * Math.PI / 180, b = map.getBearing() * Math.PI / 180, [x, y] = city.toLocal(map.getCenter()), d = up * Math.tan(p), eye = map.transform.getCameraAltitude();
    map.jumpTo({ center: place([x + Math.sin(b) * d, y + Math.cos(b) * d]), zoom: map.getZoom() - Math.log2(eye / (eye - up)), elevation: 0 }); map.setCenterClampedToGround(true);
  }
  for (const type of ['mousedown', 'touchstart', 'wheel']) map.on(type, stop);

  /** Fly with the camera's target above street level, which MapLibre's own flights cannot do. */
  function glide(to, ms, done) {
    const goal = maplibregl.LngLat.convert(to.center), id = ++flight, from = { zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation(), pad: map.getPadding() }, c = map.getCenter(), t0 = performance.now();
    map.stop(); map.setCenterClampedToGround(false); flying = to;
    const turn = ((to.bearing - from.bearing) % 360 + 540) % 360 - 180, a = city.toLocal(c), b = city.toLocal(goal);
    // Long trips pull back first so you see where you are going.
    const hop = Math.min(1.5, Math.max(0, Math.log2(Math.hypot(a[0] - b[0], a[1] - b[1]) / 700)) * .55);
    const frame = now => {
      if (id !== flight) return;
      const t = calm ? 1 : Math.min(1, Math.max(0, (now - t0) / ms)), k = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, m = (x, y) => x + (y - x) * k;
      map.jumpTo({ center: [m(c.lng, goal.lng), m(c.lat, goal.lat)], zoom: m(from.zoom, to.zoom) - Math.sin(Math.PI * k) * hop, pitch: m(from.pitch, to.pitch), bearing: from.bearing + turn * k, elevation: m(from.elevation, to.elevation), padding: { top: m(from.pad.top ?? 0, to.padding.top ?? 0), left: m(from.pad.left ?? 0, to.padding.left ?? 0), right: m(from.pad.right, to.padding.right), bottom: m(from.pad.bottom, to.padding.bottom) } });
      if (t < 1) requestAnimationFrame(frame); else { flying = null; done?.(); }
    };
    requestAnimationFrame(frame);
  }
  const place = ([x, y]) => { const m = city.local.elements; return new maplibregl.MercatorCoordinate(m[12] + x * m[0], m[13] + y * m[5], 0).toLngLat(); };

  // ---- panel
  /** One organization's card. A shared building first asks which one you want: open is -1 for that list. */
  function drawPanel(spot, open = spot.tenants.length > 1 ? -1 : 0) {
    const el = $('panel'), many = spot.tenants.length > 1, org = spot.tenants[open]; city.focus = org && many ? org.id : null;
    const lead = spot.tenants.some(o => o.name === spot.name) ? spot.address : spot.name || spot.address;
    el.innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(lead)}</h2>${lead !== spot.address ? `<p class="where">${esc(spot.address)}</p>` : ''}${org ? `${many ? `<button class="up">All ${spot.tenants.length} here</button>` : ''}${card(org, spot, index)}` : book.directory(spot)}`;
    el.querySelector('.kind')?.insertAdjacentHTML('afterend', `<a class="full" href="${book.href(org, spot)}">Open full page</a>`);
    el.scrollTop = 0; $('close').onclick = () => { endTour(); select(null); $('listBtn').focus(); };
    el.querySelector('.up')?.addEventListener('click', () => { drawPanel(spot); el.querySelector('.rows a').focus(); });
    pages.light(el.querySelectorAll('.rows a'), () => !pages.open && city.selected === spot); wake();
  }

  // ---- filters
  let was = false;
  /** Bring the map in line with the filters. Showing buildings without a company sets every organization aside. */
  function applyFilters() {
    const on = filters.active;
    city.setOnly(plain.on ? () => false : on ? o => filters.passes(o) : null); $('tip').hidden = true;
    if (city.selected && on && !city.selected.tenants.some(o => filters.passes(o))) select(null);
    else if (on && !was && !city.selected && !city.measure && !links?.on && map.getZoom() > 15.4) map.easeTo({ zoom: 14.5, duration: calm ? 0 : 1600 });
    was = on; drawList(); wake();
  }
  function setPlain(on) {
    if (plain.on === on) return; plain.on = on; plain.only = null; $('plainKey').hidden = !on; for (const b of $('plainKey').querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
    $('plainBtn')?.setAttribute('aria-pressed', String(on)); if (plain.chosen) selectPlain(null);
    if (on && filters.active) filters.reset(); else applyFilters();
  }
  const lights = Object.fromEntries(Object.entries(MEASURES).map(([id, m]) => [id, m.legend.replace('{place}', T.name)]));
  const ui = mountFilters({
    filters, views: VIEWS, lights, swatch, calm, colors: Object.fromEntries(industries.map(i => [i.id, i.color])),
    setLights: id => { endTour(); if (id) links?.on && links.toggle(false); setMode(id ?? 'city'); },
    setLines: on => { if (!links || links.on === on) return; endTour(); if (on) { if (plain.chosen) selectPlain(null); setPlain(false); } links.toggle(on); },
    show: o => { const spot = city.spots.find(s => s.id === o.presences[0].site); endTour(); select(spot); if (city.selected === spot) drawPanel(spot, spot.tenants.findIndex(t => t.id === o.id)); },
    onOpen: open => { if (open) { closeList(); if (small() && (city.selected || plain.chosen)) select(null); } },
  });
  filters.onChange(() => {
    if (filters.active && plain.on) { plain.on = false; plain.only = null; $('plainKey').hidden = true; $('plainBtn')?.setAttribute('aria-pressed', 'false'); if (plain.chosen) selectPlain(null); }
    if (stopAt >= 0) endTour(); applyFilters(); address();
  });
  /** Keep filters in the address bar, so a link brings back the same view. */
  let later = 0;
  const address = () => { clearTimeout(later); later = setTimeout(() => { const q = filters.write(new URLSearchParams(query)).toString().replaceAll('%2C', ','); query = q ? `?${q}` : ''; if (!pages?.open) history.replaceState(null, '', mapUrl(city.selected)); }, 250); };

  if (plainList.length) {
    const btn = document.createElement('button'); btn.dataset.id = 'plain'; btn.id = 'plainBtn'; btn.textContent = 'Why no company?'; btn.style.setProperty('--c', '#dfe7ec'); btn.setAttribute('aria-pressed', 'false');
    btn.onclick = () => { endTour(); if (city.measure) setMode('city'); if (document.body.classList.contains('linking')) $('linkBtn').click(); if (city.selected) select(null); setPlain(!plain.on); btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); };
    $('chips').append(btn);
    $('plainKey').innerHTML = `<p>${plainList.length} large buildings with no company on the map. Pick one to see why.</p><div>${plain.groups.map(g => `<button data-id="${g.id}" aria-pressed="false" style="--c:${plain.kind[g.id].color}">${esc(plain.kind[g.id].name)} <b>${g.count}</b></button>`).join('')}</div>`;
    for (const b of $('plainKey').querySelectorAll('button')) b.onclick = () => { plain.only = plain.only === b.dataset.id ? null : b.dataset.id; for (const x of $('plainKey').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.id === plain.only)); wake(); };
    $('linkBtn').addEventListener('click', () => { if (plain.chosen) selectPlain(null); setPlain(false); }, true);
  }

  // ---- compare by size
  let sized = 'city';
  function setMode(mode) {
    const m = MEASURES[mode] ?? null;
    for (const b of $('modes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); ui.setLights(m ? mode : null);
    // People and Open jobs have their own buttons; any other figure gets one for as long as it is lit.
    $('modes').querySelector('.extra')?.remove();
    if (m && ![...$('modes').children].some(b => b.dataset.mode === mode)) { const b = document.createElement('button'); b.className = 'extra'; b.dataset.mode = mode; b.textContent = m.name; b.setAttribute('aria-pressed', 'true'); $('modes').append(b); }
    if (sized === mode) return; sized = mode;
    if (m && (city.selected || plain.chosen)) select(null);
    if (m) setPlain(false);
    city.setMeasure(m && { ...m, of: (o, s) => m.of(o, s, filters) }); $('legend').hidden = !m; $('legend').textContent = m?.legend.replace('{place}', T.name) ?? '';
    if (m) glide({ center: [home.center[0] + .006, home.center[1]], zoom: home.zoom - (small() ? 1 : .05), pitch: 64, bearing: home.bearing, elevation: 230, padding: { left: 0, right: 0, bottom: 0 } }, 2200);
    else if (!city.selected) glide({ center: map.getCenter(), zoom: map.getZoom(), pitch: 60, bearing: map.getBearing(), elevation: 0, padding: { left: 0, right: 0, bottom: 0 } }, 900, () => map.setCenterClampedToGround(true));
    wake();
  }
  for (const b of $('modes').children) b.onclick = () => { endTour(); if (small()) { closeList(); if (city.selected || plain.chosen) select(null); } setMode(b.dataset.mode); };
  function drawCounts() {
    const list = city.labels ?? [];
    while (pool.length < list.length) { const p = document.createElement('span'); $('counts').append(p); pool.push(p); }
    pool.forEach((p, i) => {
      const l = list[i]; if (!l) { p.hidden = true; return; }
      p.hidden = false;
      p.classList.toggle('more', !!l.more);
      const text = l.more ? `+${l.more}` : l.unit === 'area' ? `${amount(l.fact, 'count')} sq ft` : amount(l.fact, l.unit ?? 'count'); if (p.textContent !== text) p.textContent = text;
      p.style.transform = `translate(-50%,${l.more ? '-50%' : 0}) translate(${l.x.toFixed(1)}px,${(l.y + (l.more ? 0 : 3)).toFixed(1)}px)`;
    });
  }

  // ---- browse list
  const closeList = () => { $('list').hidden = true; $('listBtn').setAttribute('aria-expanded', 'false'); };
  $('listBtn').onclick = () => { const open = $('list').hidden; if (open) ui.close(); $('list').hidden = !open; $('listBtn').setAttribute('aria-expanded', String(open)); if (open && !small()) $('search').focus(); };
  function drawList() {
    const q = $('search').value.trim().toLowerCase(), box = $('results'); box.textContent = '';
    for (const i of industries) {
      const rows = orgs.filter(o => o.industries[0] === i.id && (!filters.active || filters.passes(o)) && [o.name, i.name, ...o.people.filter(p => p.group === 'leader').map(p => p.name), ...o.presences.map(p => sites.find(x => x.id === p.site)?.address)].join(' ').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
      if (!rows.length) continue;
      const h = document.createElement('h2'); h.textContent = i.name; box.append(h);
      for (const o of rows) {
        const spot = city.spots.find(x => x.id === o.presences[0].site), btn = document.createElement('button'), size = best(o, 'employees');
        btn.style.setProperty('--c', i.color); btn.innerHTML = `<i></i><span>${esc(o.name)}<small>${esc(spot.address)}</small></span>${size ? `<em>${size.value.toLocaleString('en-US')}</em>` : ''}`;
        btn.onclick = () => { endTour(); select(spot); if (city.selected === spot) drawPanel(spot, spot.tenants.findIndex(t => t.id === o.id)); $('close').focus(); };
        box.append(btn);
      }
    }
    const far = q ? [...away.values()].filter(x => `${x.name} ${index.industries.find(i => i.id === x.industry)?.name ?? ''}`.toLowerCase().includes(q)).slice(0, 12) : [];
    if (far.length) {
      const h = document.createElement('h2'); h.textContent = 'In other areas'; box.append(h);
      for (const x of far) { const btn = document.createElement('button'); btn.style.setProperty('--c', index.industries.find(i => i.id === x.industry)?.color ?? '#888'); btn.innerHTML = `<i></i><span>${esc(x.name)}<small>Opens the ${esc(x.area)} map</small></span>`; btn.onclick = () => { location.href = x.href; }; box.append(btn); }
    }
    if (!box.children.length) { const p = document.createElement('p'); p.textContent = filters.active ? 'Nothing matches with these filters on.' : 'Nothing matches. Try a name, a street or an industry.'; box.append(p); if (filters.active) { const b = document.createElement('button'); b.textContent = 'Clear filters'; b.onclick = () => filters.reset(); box.append(b); } }
  }
  $('search').oninput = drawList; drawList();
  sheet($('list'), ['half', 'full'], 'full', closeList); sheet($('panel'), ['half', 'full'], 'half', () => $('close')?.click());

  // ---- tour
  let stopAt = -1, timer = 0;
  const stops = (T.tour ?? []).map(id => city.spots.find(x => x.id === id)).filter(Boolean);
  function tour(i) {
    clearTimeout(timer); stopAt = i;
    if (i >= stops.length) { select(null); filters.reset(); setMode('people'); stopAt = i; caption('Everyone at once', 'Every ball of lights is one employer, sized by how many people work there.', i); return; }
    const spot = stops[i], o = spot.tenants[0]; if (city.measure) setMode('city'); if (filters.active) { filters.reset(); stopAt = i; } setPlain(false);
    select(spot); if (spot.tenants.length > 1) drawPanel(spot, 0); caption(o.name, o.stories.find(x => x.kind === 'fact')?.text ?? `${o.here.role} at ${spot.address}.`, i);
    if (!calm) timer = setTimeout(() => tour(i + 1), 11000);
  }
  function caption(title, text, i) {
    $('tour').hidden = false; document.body.classList.add('touring');
    $('tourText').innerHTML = `<b>${esc(title)}</b> ${esc(text)}`; $('tourStep').textContent = `${i + 1} of ${stops.length + 1}`;
    $('tourBack').disabled = i === 0; $('tourNext').textContent = i >= stops.length ? 'Finish' : 'Next';
  }
  function endTour() { if (stopAt < 0) return; clearTimeout(timer); stopAt = -1; $('tour').hidden = true; document.body.classList.remove('touring'); }
  $('tourBtn').onclick = () => { closeList(); tour(0); $('tourNext').focus(); }; $('tourBtn').hidden = !stops.length;
  $('tourNext').onclick = () => { if (stopAt >= stops.length) { endTour(); setMode('city'); $('tourBtn').focus(); } else tour(stopAt + 1); };
  $('tourBack').onclick = () => { tour(Math.max(0, stopAt - 1)); if (!stopAt) $('tourNext').focus(); };
  $('tourEnd').onclick = () => { endTour(); (city.selected ? $('close') : $('tourBtn')).focus(); };
  // Taking the wheel pauses the tour; Next picks it up again.
  for (const type of ['mousedown', 'touchstart', 'wheel']) map.on(type, () => clearTimeout(timer));

  // ---- live trains
  async function startTrains() {
    let lines; try { lines = await load(`${dir}/transit.json`); } catch { return; }
    if (map.getSource('rails')) return;
    trains = new Trains(city, lines, T.transit);
    map.addSource('rails', { type: 'geojson', data: { type: 'FeatureCollection', features: lines.flatMap(l => l.paths.map(p => ({ type: 'Feature', properties: { color: l.color }, geometry: { type: 'LineString', coordinates: p } }))) } });
    const at = (id, width, blur, opacity) => map.addLayer({ id, type: 'line', source: 'rails', layout: { 'line-join': 'round', 'line-cap': 'round', visibility: 'none' }, paint: { 'line-color': ['get', 'color'], 'line-width': width, 'line-blur': blur, 'line-opacity': opacity } }, 'city');
    at('rails-glow', 12, 11, .32); at('rails', 1.6, 0, .55);
    let wait = 0;
    const btn = $('trainBtn'), tick = async () => {
      clearTimeout(wait); if (!trains.on) return;
      if (!document.hidden) try { await trains.load(); btn.title = `${trains.count} trains running now`; btn.classList.remove('off'); wake(); } catch { btn.title = 'Live trains are not answering. Trying again.'; btn.classList.add('off'); }
      clearTimeout(wait); wait = setTimeout(tick, 12000);
    };
    const show = on => { trains.on = on; btn.setAttribute('aria-pressed', String(on)); for (const id of ['rails-glow', 'rails']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); tick(); wake(); };
    btn.hidden = false; btn.onclick = () => show(!trains.on); show(true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  if (location.search) filters.read(new URLSearchParams(location.search));

  // ---- pages
  /** Frame a building beside its page's title, turning slowly. */
  function pose(spot, ms) {
    const campus = spot.radius > 130, park = !!spot.home, wide = !small(), n = spot.tenants.length, W = innerWidth, H = innerHeight; spin = false; arrived = false;
    // Room for the stack of signs above the roof, then as close as still shows the roof, the signs and the full width.
    const rows = n > 6 ? Math.ceil(n / 3) : n > 3 ? Math.ceil(n / 2) : n, sign = (n > 3 ? 62 : n > 1 ? 78 : 96) * (wide ? 1 : .78), signs = sign * (rows * 1.16 + .5);
    const pad = wide ? { left: Math.round(W * .44), right: 0, top: n > 1 ? Math.min(signs, H * .4) : 40, bottom: Math.round(H * (n > 1 ? .1 : .14)) } : { left: 0, right: 0, top: n > 1 ? Math.min(signs, H * .25) + 20 : 40, bottom: Math.round(H * .4) };
    const pitch = park ? 52 : campus ? 58 : 63, elevation = 62 + (campus ? 0 : spot.top * .5), middle = pad.top + (H - pad.top - pad.bottom) / 2, rise = Math.max(8, 62 + spot.top - elevation) * Math.sin(pitch * Math.PI / 180) * 1.12;
    const near = Math.log2(Math.max(24, middle - signs - (wide ? 14 : 62)) / rise / 512 / city.unit), broad = wide ? Math.log2(W * .54 / (1.7 * spot.radius) / 512 / city.unit) : 99;
    glide({ center: place(campus && n < 2 ? spot.center : spot.roof), zoom: Math.min(fit(spot) + (n > 3 ? wide ? .06 : -.2 : spot.top > 160 ? .3 : 0), near, broad), pitch, bearing: park ? spot.toward - 8 : map.getBearing() + 14, elevation, padding: pad }, ms, () => { arrived = true; if (!calm && city.selected === spot && pages.open) { spin = true; wake(); } });
  }
  const book = new Book({ city: here, places: city.spots, index, links: linkData.links, away, root: ROOT });
  pages = new Pages({
    book, city, calm, wake, pose, mapUrl, mapTitle: document.title, select: spot => select(spot, { orbit: false }),
    box: () => { const c = map.getContainer(); return [c.clientWidth, c.clientHeight]; },
    view: () => ({ center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation(), padding: { ...map.getPadding() } }),
    // A page shows one place, so filters and connection lines step aside while it is open, then come back as they were.
    enter: () => { endTour(); closeList(); setPlain(false); city.setOnly(null); links?.rest(true); },
    exited: (spot, org, view) => {
      spin = false; city.setOnly(filters.active ? o => filters.passes(o) : null);
      if (!spot) { links?.rest(false); select(null); return; }
      if (city.selected !== spot) select(spot); else { arrived = true; drawPanel(spot, org ? spot.tenants.findIndex(t => t.id === org.id) : undefined); if (view) glide(view, 1300); else approach(spot, false); }
      links?.rest(false, !!view);
    },
  });

  // ---- pointer and keys
  const box = () => { const c = map.getContainer(); return [c.clientWidth, c.clientHeight]; };
  map.on('click', ev => { const hit = city.pick(ev.point.x, ev.point.y, ...box()); const p = plain.on || !hit ? plainAt(ev.point) : null; if (stopAt >= 0 && (hit || p)) endTour(); if (p) { selectPlain(p); return; } select(hit?.spot ?? null); if (hit?.company && hit.spot === city.selected) { const i = hit.spot.tenants.findIndex(o => o.id === hit.company.id); if (i >= 0) drawPanel(hit.spot, i); } });
  const plainAt = q => document.body.classList.contains('linking') || city.measure || filters.active || city.selected ? null : plain.pick(q.x, q.y, ...box());
  let hover = 0;
  map.on('mousemove', ev => {
    if (map.isMoving() && !spin) { $('tip').hidden = true; map.getCanvas().style.cursor = ''; return; }
    cancelAnimationFrame(hover); hover = requestAnimationFrame(() => {
      const first = plain.on ? plainAt(ev.point) : null, hit = first ? null : city.pick(ev.point.x, ev.point.y, ...box()), p = first ?? (hit ? null : plainAt(ev.point)), tip = $('tip');
      map.getCanvas().style.cursor = hit || p ? 'pointer' : ''; tip.hidden = p ? p === plain.chosen : !hit || hit.spot === city.selected;
      if (hit || p) { tip.textContent = p ? plain.label(p) : hit.company?.name ?? hit.spot.tenants.map(t => t.name).join(' and '); tip.style.transform = `translate(${Math.min(ev.point.x + 14, innerWidth - 260)}px,${ev.point.y + 16}px)`; }
    });
  });
  map.on('mouseout', () => { cancelAnimationFrame(hover); $('tip').hidden = true; });
  addEventListener('hashchange', () => { if (pages.open || performance.now() - pages.left < 200) return; const spot = city.spots.find(x => x.id === decodeURIComponent(location.hash.slice(1))); if (spot) { endTour(); select(spot); } });
  addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    if (!$('list').hidden) { closeList(); $('listBtn').focus(); } else if (stopAt >= 0) endTour(); else if (city.selected || plain.chosen) { const held = $('panel').contains(document.activeElement); select(null); if (held) $('listBtn').focus(); } else if (city.measure) setMode('city'); else if (ui.isOpen()) ui.close(); else if (plain.on) setPlain(false); else if (filters.active) filters.reset();
  });
}

start().catch(err => { console.error(err); $('status').textContent = 'The city could not load. Refresh to try again.'; });
