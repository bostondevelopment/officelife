import 'maplibre-gl/dist/maplibre-gl.css';
import { track, filtered } from './analytics.js'; // first, so it sees the address the visitor arrived on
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
import { mountStory } from './story/index.js';
import { Areas, apart } from './areas/index.js';
import { mountSearch } from './search/index.js';
import { Overview, FADE } from './overview/index.js';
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
  people: { name: 'Employees', per: 25, spread: 9.5, dot: 8, of: o => best(o, 'employees'), legend: 'Each light is 25 employees. Most counts cover the whole organization, not just this city.' },
  jobs: { name: 'Open jobs', per: 1, spread: 15, dot: 10, of: o => best(o, 'openings'), legend: 'Each light is one open job, as listed by the employer. Some lists cover all locations.' },
  revenue: { name: 'Revenue', unit: 'money', per: 1e8, spread: 11, dot: 9, of: o => inDollars(money(o)), legend: 'Each light is $100 million of yearly revenue, for the whole organization.' },
  market: { name: 'Market value', unit: 'money', per: 1e8, spread: 10, dot: 8, of: o => inDollars(best(o, 'market-value')), legend: 'Each light is $100 million of market value. Only companies listed on a stock exchange have one.' },
  raised: { name: 'Money raised', unit: 'money', per: 2e6, spread: 9.5, dot: 8, of: o => inDollars(best(o, 'raised')), legend: 'Each light is $2 million raised. For investors, this is usually their latest fund.' },
  connections: { name: 'Connections', per: 1, spread: 42, dot: 26, of: (o, s, x) => ({ value: x.degree.get(o.id) ?? 0 }), legend: 'Each light is one known connection to another organization on the map.' },
  building: { name: 'Building size', unit: 'area', per: 1000, spread: 11, dot: 9, perSite: true, of: area, legend: 'Each light is about 1,000 square feet, estimated from the shape and height of the whole building.' },
};

async function baseStyle(mapped) {
  try {
    const style = await load('https://tiles.openfreemap.org/styles/dark');
    style.layers = style.layers.filter(l => !/^building|oneway|highway_name|boundary|aeroway|ne2|railway/.test(l.id));
    const paint = (test, prop, value) => style.layers.filter(l => test.test(l.id)).forEach(l => { l.paint = { ...l.paint, [prop]: value }; delete l.paint['fill-pattern']; });
    paint(/^background/, 'background-color', GROUND);
    paint(/^water$/, 'fill-color', '#050a10');
    paint(/^landuse_residential/, 'fill-color', GROUND);
    paint(/wood|park/, 'fill-color', '#0f1f1c');
    paint(/^highway_(path|minor)/, 'line-color', '#16212b');
    paint(/^highway_(major|motorway)/, 'line-color', '#1f2e3a');
    // Town names help you find your way between cities. Up close, and wherever we have a city of our own, they step aside.
    style.layers = style.layers.filter(l => !/^place/.test(l.id) || /city|town|village/.test(l.id)).map(l => /^place/.test(l.id) ? { ...l, maxzoom: 12.8, filter: ['all', l.filter, ['!', ['in', ['get', 'name'], ['literal', mapped]]]], paint: { ...l.paint, 'text-color': '#6f8394', 'text-halo-color': GROUND, 'text-halo-width': 1.2 } } : l);
    return style;
  } catch {
    return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': GROUND } }] };
  }
}

async function start() {
  const [index, data] = await Promise.all([load('atlas/index.json'), load('atlas/map.json')]), list = index.territories, small = () => innerWidth <= 720;
  // data is a light list of every organization and place on the whole map. An area's buildings and full records arrive when you come near it.
  enrich(data.orgs, profiles); const byId = new Map(data.orgs.map(o => [o.id, o])), siteOf = o => data.sites[o.presences[0].site];
  const industries = index.industries.filter(i => data.orgs.some(o => o.industries.includes(i.id))).sort((a, b) => a.order - b.order), tints = Object.fromEntries(industries.map(i => [i.id, i.color]));

  // ---- where to begin: a page's folder, an open building, a saved view, an older link to a city, or the first city
  const asked = new URLSearchParams(location.search), folder = location.pathname.startsWith(ROOT) ? location.pathname.slice(ROOT.length).split('/')[0] : '', known = id => list.find(t => t.id === id), wanted = decodeURIComponent(location.hash.slice(1));
  const [lat, lng, ...rest] = (asked.get('at') ?? '').split(',').map(Number), saved = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) < 85 && Math.abs(lng) <= 180 ? { center: [lng, lat], zoom: rest[0] || 13, pitch: rest[1] || 0, bearing: rest[2] || 0 } : null;
  const near = saved && !data.sites[wanted] && !known(folder) ? list.map(a => ({ a, d: apart(a.home.center, saved.center) })).sort((p, q) => p.d - q.d)[0].a : null;
  const first = known(folder) ?? known(data.sites[wanted]?.area) ?? near ?? known(asked.get('territory')) ?? list[0], view = near ? saved : null, home = first.home;

  const style = await baseStyle(list.map(a => a.name)), points = [...list.flatMap(a => [a.bbox.slice(0, 2), a.bbox.slice(2)]), ...data.towns.map(t => t.at)], span = k => { const v = points.map(p => p[k]); return [Math.min(...v), Math.max(...v)]; }, [[w, e], [s, n]] = [span(0), span(1)];
  const map = new maplibregl.Map({
    container: 'map', style, ...(view ?? { ...home, ...(calm ? {} : { center: [home.center[0] + .028, home.center[1] - .004], zoom: home.zoom - 1.6, pitch: 35, bearing: home.bearing - 42 }) }),
    minZoom: 7, maxZoom: 20.6, maxPitch: 78, maxBounds: [[w - 1.5, s - 1], [e + 1.5, n + 1]],
    canvasContextAttributes: { antialias: true }, attributionControl: false,
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Buildings: Overture Maps, OpenStreetMap, MassGIS. Trains: MBTA. Logos belong to their owners; not affiliated. Not affiliated with the City of Boston. Visits are measured with Google Analytics.' }));
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const city = new CityScene({ industries, activities: index.activities, casts: index.casts, mercator: maplibregl.MercatorCoordinate.fromLngLat(first.origin) });
  const filters = new Filters({ orgs: data.orgs, floors: new Map(Object.entries(data.sites).map(([id, x]) => [id, x.floor])), industries, types: TYPES, links: drawable(linkData, new Set(byId.keys())) });
  const plain = new Plain(city, index['plain-reasons'] ?? []), overview = new Overview({ map, areas: list.map(a => ({ ...a, at: a.home.center })), onPick: id => { endTour(); toArea(id); } });
  let trains = null, pages = null, here = null; // here: the area the camera is in or next to, if any
  /** The map's own address: any filters, then the open building or the view. */
  let query = location.search;
  const mapUrl = spot => {
    const q = new URLSearchParams(query); q.delete('territory'); q.delete('at'); q.delete('tour');
    if (!spot && roamed) { const c = map.getCenter(); q.set('at', [c.lat.toFixed(5), c.lng.toFixed(5), map.getZoom().toFixed(2), Math.round(map.getPitch()), Math.round(map.getBearing())].join(',')); }
    const t = q.toString().replaceAll('%2C', ','); return `${ROOT}${t ? `?${t}` : ''}${spot ? `#${spot.id}` : ''}`;
  };
  let roamed = !!view, links = null; // links: lines between organizations, a layer over the finished map

  const books = new Map(), areas = new Areas({
    city, list, sites: data.sites, most: small() ? 2 : 4, from: orgs => enrich(orgs, profiles),
    held: a => a === here || a.id === here?.id || [city.selected, plain.chosen, pages?.open?.spot].some(x => x?.area.id === a.id) || a.id === heading,
    joined: a => {
      const mine = new Set(a.orgs.map(o => o.id)), away = new Map(data.orgs.filter(o => !mine.has(o.id)).map(o => [o.id, { ...o, territory: siteOf(o).area, area: known(siteOf(o).area).name }]));
      books.set(a.id, new Book({ city: a.record, places: a.spots, index, links: linkData.links, away, root: ROOT }));
      plain.add(a, a.plain); links?.join(a); whyKey(); wake(); if (a.info.transit) startTrains(a);
    },
    left: a => { books.delete(a.id); links?.leave(a); plain.remove(a); whyKey(); },
  });
  const ready = view && !areas.at(view.center, 8) ? null : areas.ensure(first.id);
  if (import.meta.env.DEV) window.app = { map, city, plain, filters, areas, overview, data, get trains() { return trains; }, get pages() { return pages; }, get links() { return links; } };

  const pool = [];
  let last = 0, spin = false, flight = 0, flying = null, arrived = true, opened = false, heading = null; // heading: the area a flight is going to
  const wake = () => map.triggerRepaint();
  city.onChange = wake;
  const layer = {
    id: 'city', type: 'custom', renderingMode: '3d',
    onAdd: (_, gl) => { city.attach(gl, map.getCanvas()); links ??= new Connections(city, filters, { orgs: data.orgs, sites: data.sites, color: o => tints[o.industries[0]], go: (org, site) => visit(org, site), closeSearch: () => search.close(), areaName: id => known(id).name }); links.menu = ui; links.pick = (spot, i) => drawPanel(spot, i); links.here = here?.id; },
    render: (_, args) => {
      const now = performance.now(), dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
      city.fade = links.on ? [9.4, 10] : [FADE.in, FADE.out]; links.before(); let moving = city.step(dt, map, args.defaultProjectionData.mainMatrix); moving = links.after(dt, map) || moving; moving = plain.step(dt, calm) || moving;
      if (trains?.step(calm ? 9 : dt, 512 * 2 ** map.getZoom() * city.unit, (city.selected || city.measure ? .45 : 1) * city.veil)) moving = true;
      city.render(); drawCounts(); overview.hide(!!pages?.open || links.on && map.getZoom() > 9.7); overview.step();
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
    map.addLayer(layer); arrive();
  });
  async function arrive() {
    if (ready) await ready; $('status').hidden = true; document.body.classList.add('ready'); map.resize(); look(); // the window may have changed size while the city was loading
    if (await pages.start()) return;
    const spot = city.spots.find(x => x.id === wanted); if (spot) { select(spot); return; }
    // A visit to the plain map opens on the story; a link to a building, a view or a filter goes where it says.
    if ((asked.has('tour') || [...asked.keys()].every(k => /^(utm_\w+|fbclid|gclid|msclkid)$/.test(k)) && !location.hash)) {
      const area = story.areaOf(asked.get('tour')) ?? first.id;
      if (area !== first.id) await areas.ensure(area).catch(e => console.error(e));
      if (story.start(area, asked.get('tour'))) return;
    }
    if (!view && !calm && !flying) map.flyTo({ ...home, duration: 5200, essential: true });
  }

  // ---- one map: which city you are in, and what to bring in next
  const KM = () => { const z = map.getZoom(), p = map.getPitch() * Math.PI / 180, high = innerHeight / (512 * 2 ** z * city.unit) / 1000; return Math.min(9, high * (.75 + 1.6 * Math.sin(p) ** 2)); };
  let looked = 0, seen = 0, saver = 0;
  function look() {
    looked = performance.now(); const c = map.getCenter().toArray(), z = map.getZoom(), now = z > 10.5 ? areas.at(c, 5) : null;
    if (now !== here || !seen) {
      here = now; seen = 1; if (links) links.here = here?.id; if (!pages?.open) document.title = titled(); $('map').setAttribute('aria-label', `3D map of ${here?.name ?? 'the region'}`);
      $('tourBtn').hidden = !here || !(story.has(here.id) || areas.live.get(here.id)?.info.tour?.length);
    }
    trainsHere();
    // Far out, the box names the state; between cities, the closest town.
    if (!pages?.open) search.where(z < 9.5 ? nearestArea(c).parent ?? '' : areas.at(c, .6)?.name ?? near2(c));
    if (z > (links?.on ? 9.4 : FADE.in) - .2 && !(flying && heading && !areas.live.has(heading))) areas.follow(c, heading && flying ? .1 : Math.max(1.5, KM()));
  }
  const titled = () => here ? `City of Boston Business: ${here.name}` : 'City of Boston Business', nearestArea = c => list.reduce((a, b) => apart(b.home.center, c) < apart(a.home.center, c) ? b : a);
  const near2 = c => { let best = null; for (const t of data.towns) { const d = apart(t.at, c); if (d < 12 && (!best || d < best.d)) best = { t, d }; } return best ? `Near ${best.t.name}` : nearestArea(c).parent ?? ''; };
  map.on('move', () => { if (performance.now() - looked > 160) look(); });
  map.on('moveend', () => { clearTimeout(saver); saver = setTimeout(() => { look(); if (roamed && !story?.isOpen() && !pages?.open && !city.selected && !spin && !flying) history.replaceState(null, '', mapUrl(null)); }, 300); });
  for (const type of ['mousedown', 'touchstart', 'wheel', 'keydown']) map.on(type, () => { roamed = true; }); map.getCanvas().addEventListener('keydown', () => { roamed = true; });
  setInterval(() => { if (!document.hidden && !flying) look(); }, 1500); // a new area can also be due while the camera rests

  /** Fly to a city as you would first see it. */
  function toArea(id) { const a = known(id); leaveAll(); roamed = true; heading = id; areas.ensure(id).then(look, () => note(`${a.name} could not load. Check your connection and try again.`)); glide({ ...a.home, zoom: a.home.zoom - (small() ? .5 : 0), elevation: 0, padding: FLAT }, 2400, settle); }
  /** Fly to a point: a town, or the middle of a street. */
  function toPoint(at, zoom, id) { leaveAll(); roamed = true; heading = id ?? null; if (id) areas.ensure(id).catch(() => {}); glide({ center: at, zoom, pitch: zoom > 12.5 ? 58 : 30, bearing: map.getBearing(), elevation: 0, padding: FLAT }, 2400, settle); }
  /** Open an organization or a building anywhere on the map. The camera leaves at once, and its city is ready by the time it gets there. */
  async function visit(org, site) {
    const s = data.sites[site]; if (!s) return; endTour(); const turn = ++visits, spotNow = () => city.spots.find(x => x.id === site);
    if (!spotNow()) {
      leaveAll(); heading = s.area; glide({ center: s.at, zoom: 15.4, pitch: 62, bearing: map.getBearing(), elevation: 0, padding: FLAT }, 3000);
      try { await areas.ensure(s.area); } catch { heading = null; note(`${known(s.area).name} could not load. Check your connection and try again.`); return; }
      if (turn !== visits || !flying && heading !== s.area) return; // you went somewhere else meanwhile
    }
    heading = null; const spot = spotNow(); select(spot); if (org && city.selected === spot) { const i = spot.tenants.findIndex(t => t.id === org); if (i >= 0) drawPanel(spot, i); } $('close')?.focus({ preventScroll: true });
  }
  let visits = 0; const FLAT = { left: 0, right: 0, bottom: 0 }, settle = () => { heading = null; map.setCenterClampedToGround(true); look(); };
  const leaveAll = () => { visits++; if (city.selected || plain.chosen) select(null); if (city.measure && !small()) setMode('city'); };
  let noted = 0; function note(text) { const el = $('note'); el.textContent = text; el.hidden = false; clearTimeout(noted); noted = setTimeout(() => { el.hidden = true; }, 6000); }

  const search = mountSearch({
    host: $('find'), list: $('list'), data, areas: list, industries, filters,
    actions: {
      area: id => { endTour(); toArea(id); },
      town: t => { endTour(); toPoint(t.at, t.area ? 14.4 : 12.2, t.area); if (!t.area) { const a = nearestArea(t.at); note(`${t.name} is not mapped yet. The nearest city on the map is ${a.name}.`); } },
      org: (org, site) => visit(org, site),
      street: (_, ids) => {
        endTour(); const at = ids.map(i => data.sites[i].at), box = [0, 1].map(k => [Math.min(...at.map(p => p[k])), Math.max(...at.map(p => p[k]))]), size = Math.max(.25, apart([box[0][0], box[1][0]], [box[0][1], box[1][1]]));
        if (ids.length === 1) visit(null, ids[0]); else toPoint([(box[0][0] + box[0][1]) / 2, (box[1][0] + box[1][1]) / 2], Math.min(16.2, Math.log2(Math.min(innerWidth, innerHeight) * .6 / (size * 1000) / 512 / city.unit)), data.sites[ids[0]].area);
      },
      industry: id => { filters.none('industry'); filters.pick('industry', id); },
      opened: () => { ui.close(); if (small() && (city.selected || plain.chosen)) select(null); }, closed: () => look(),
    },
  });
  const closeList = () => search.close();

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
    closeList(); if (small()) ui.close(); const el = $('panel'); el.innerHTML = plain.card(p); el.scrollTop = 0; $('close').onclick = () => { selectPlain(null); map.getCanvas().focus({ preventScroll: true }); };
    glide({ center: place(p.center), zoom: Math.min(16.3, fit({ ...p, radius: Math.max(p.radius, 60) })), pitch: 60, bearing: map.getBearing() + 12, elevation: p.top * .5, padding: small() ? { left: 0, right: 0, bottom: 58 + heights.half() } : { left: ui.isOpen() ? 400 : 0, right: 300, bottom: 0 } }, 1800);
  }
  function select(spot, { orbit = true } = {}) {
    if (plain.chosen) { if (spot) plain.choose(null); else { selectPlain(null); return; } }
    if (city.selected === spot) { if (spot) { closeList(); if (!arrived) approach(spot, orbit); } return; }
    city.selected = spot; spin = false; $('tip').hidden = true;
    if (spot) track('open_place', { place: spot.id });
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
    spin = false; flight++; visits++; heading = null; const f = flying; flying = null;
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
    const far = Math.hypot(a[0] - b[0], a[1] - b[1]), hop = Math.min(1.5, Math.max(0, Math.log2(far / 700)) * .55);
    // Between cities it climbs until both are in view, crosses, and comes down: the smooth path of van Wijk and Nuij.
    const arc = far > 5000 && !calm ? journey(from.zoom, to.zoom, far) : null; if (arc) ms = Math.max(ms, Math.min(6500, 1500 + arc.length * 620));
    const frame = now => {
      if (id !== flight) return;
      const t = calm ? 1 : Math.min(1, Math.max(0, (now - t0) / ms)), k = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, m = (x, y) => x + (y - x) * k, q = t * t * (3 - 2 * t);
      map.jumpTo({ center: [c.lng + (goal.lng - c.lng) * (arc ? arc.along(q) : k), c.lat + (goal.lat - c.lat) * (arc ? arc.along(q) : k)], zoom: arc ? arc.zoom(q) : m(from.zoom, to.zoom) - Math.sin(Math.PI * k) * hop, pitch: m(from.pitch, to.pitch), bearing: from.bearing + turn * k, elevation: m(from.elevation, to.elevation), padding: { top: m(from.pad.top ?? 0, to.padding.top ?? 0), left: m(from.pad.left ?? 0, to.padding.left ?? 0), right: m(from.pad.right, to.padding.right), bottom: m(from.pad.bottom, to.padding.bottom) } });
      if (t < 1) requestAnimationFrame(frame); else { flying = null; done?.(); }
    };
    requestAnimationFrame(frame);
  }
  function journey(z0, z1, u1) {
    const R = 1.42, wide = z => innerWidth / (512 * 2 ** z * city.unit), w0 = wide(z0), w1 = wide(z1), r = i => { const b = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * R ** 4 * u1 * u1) / (2 * (i ? w1 : w0) * R * R * u1); return Math.log(Math.sqrt(b * b + 1) - b); };
    const r0 = r(0), length = (r(1) - r0) / R, at = t => { const s = t * length; return { u: w0 / (R * R) * (Math.cosh(r0) * Math.tanh(R * s + r0) - Math.sinh(r0)), w: w0 * Math.cosh(r0) / Math.cosh(R * s + r0) }; };
    return { length, along: t => Math.min(1, at(t).u / u1), zoom: t => t >= 1 ? z1 : Math.max(map.getMinZoom(), Math.log2(innerWidth / (at(t).w * 512 * city.unit))) };
  }
  const place = ([x, y]) => { const m = city.local.elements; return new maplibregl.MercatorCoordinate(m[12] + x * m[0], m[13] + y * m[5], 0).toLngLat(); };

  // ---- panel
  /** One organization's card. A shared building first asks which one you want: open is -1 for that list. */
  function drawPanel(spot, open = spot.tenants.length > 1 ? -1 : 0) {
    const el = $('panel'), book = books.get(spot.area.id), many = spot.tenants.length > 1, org = spot.tenants[open]; city.focus = org && many ? org.id : null;
    const lead = spot.tenants.some(o => o.name === spot.name) ? spot.address : spot.name || spot.address;
    el.innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(lead)}</h2>${lead !== spot.address ? `<p class="where">${esc(spot.address)}</p>` : ''}${org ? `${many ? `<button class="up">All ${spot.tenants.length} here</button>` : ''}${card(org, spot, index)}` : book.directory(spot)}`;
    el.querySelector('.kind')?.insertAdjacentHTML('afterend', `<a class="full" href="${book.href(org, spot)}">Open full page</a>`);
    el.scrollTop = 0; $('close').onclick = () => { endTour(); select(null); map.getCanvas().focus({ preventScroll: true }); };
    el.querySelector('.up')?.addEventListener('click', () => { drawPanel(spot); el.querySelector('.rows a').focus(); });
    pages.light(el.querySelectorAll('.rows a'), () => !pages.open && city.selected === spot); wake();
  }

  // ---- filters
  let was = false;
  const tally = () => { const n = new Map(list.map(a => [a.id, 0])); for (const o of data.orgs) if (filters.passes(o)) for (const id of new Set(o.presences.map(p => data.sites[p.site].area))) n.set(id, n.get(id) + 1); return n; };
  /** Bring the map in line with the filters. Showing buildings without a company sets every organization aside. */
  function applyFilters() {
    const on = filters.active;
    city.setOnly(plain.on ? () => false : on ? o => filters.passes(o) : null); $('tip').hidden = true;
    if (city.selected && on && !city.selected.tenants.some(o => filters.passes(o))) select(null);
    else if (on && !was && !city.selected && !city.measure && !links?.on && map.getZoom() > 15.4) map.easeTo({ zoom: 14.5, duration: calm ? 0 : 1600 });
    was = on; overview.count(on ? tally() : null); search.refresh(); wake();
  }
  function setPlain(on) {
    if (plain.on === on) return; plain.on = on; plain.only = null; $('plainKey').hidden = !on; for (const b of $('plainKey').querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
    $('plainBtn')?.setAttribute('aria-pressed', String(on)); if (plain.chosen) selectPlain(null);
    if (on && filters.active) filters.reset(); else applyFilters();
  }
  const lights = Object.fromEntries(Object.entries(MEASURES).map(([id, m]) => [id, m.legend]));
  const ui = mountFilters({
    filters, views: VIEWS, lights, swatch, calm, colors: tints,
    setLights: id => { endTour(); if (id) links?.on && links.toggle(false); setMode(id ?? 'city'); },
    setLines: on => { if (!links || links.on === on) return; endTour(); if (on) { if (plain.chosen) selectPlain(null); setPlain(false); } links.toggle(on); },
    show: o => visit(o.id, o.presences[0].site),
    onOpen: open => { if (open) { closeList(); if (small() && (city.selected || plain.chosen)) select(null); } },
  });
  filters.onChange(() => {
    if (filters.active && plain.on) { plain.on = false; plain.only = null; $('plainKey').hidden = true; $('plainBtn')?.setAttribute('aria-pressed', 'false'); if (plain.chosen) selectPlain(null); }
    if (stopAt >= 0) endTour(); story.changed(); applyFilters(); address(); filtered(filters.write(new URLSearchParams()), () => !!story?.isOpen());
  });
  /** Keep filters in the address bar, so a link brings back the same view. */
  let later = 0;
  const address = () => { clearTimeout(later); later = setTimeout(() => { const q = filters.write(new URLSearchParams(query)).toString().replaceAll('%2C', ','); query = q ? `?${q}` : ''; if (!pages?.open && !story?.isOpen()) history.replaceState(null, '', mapUrl(city.selected)); }, 250); };

  const why = document.createElement('button'); why.dataset.id = 'plain'; why.id = 'plainBtn'; why.textContent = 'Why no company?'; why.hidden = true; why.style.setProperty('--c', '#dfe7ec'); why.setAttribute('aria-pressed', 'false');
  why.onclick = () => { endTour(); if (city.measure) setMode('city'); if (document.body.classList.contains('linking')) $('linkBtn').click(); if (city.selected) select(null); setPlain(!plain.on); why.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); };
  $('chips').append(why); $('linkBtn').addEventListener('click', () => { if (plain.chosen) selectPlain(null); setPlain(false); }, true);
  /** The reasons and how many buildings each has, for the areas on the map now. */
  function whyKey() {
    why.hidden = !plain.list.length; if (!plain.list.length && plain.on) setPlain(false);
    $('plainKey').innerHTML = `<p>${plain.list.length} large buildings with no company on the map. Pick one to see why.</p><div>${plain.counts().map(g => `<button data-id="${g.id}" aria-pressed="${plain.only === g.id}" style="--c:${plain.kind[g.id].color}">${esc(plain.kind[g.id].name)} <b>${g.count}</b></button>`).join('')}</div>`;
    for (const b of $('plainKey').querySelectorAll('button')) b.onclick = () => { plain.only = plain.only === b.dataset.id ? null : b.dataset.id; for (const x of $('plainKey').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.id === plain.only)); wake(); };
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
    city.setMeasure(m && { ...m, id: mode, of: (o, s) => m.of(o, s, filters) }); $('legend').hidden = !m; $('legend').textContent = m?.legend ?? '';
    const at = (here ?? nearestArea(map.getCenter().toArray())).home; if (m) glide({ center: [at.center[0] + .006, at.center[1]], zoom: at.zoom - (small() ? 1 : .05), pitch: 64, bearing: at.bearing, elevation: 230, padding: { left: 0, right: 0, bottom: 0 } }, 2200);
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

  sheet($('panel'), ['half', 'full'], 'half', () => $('close')?.click());

  // ---- story
  const story = mountStory({
    city, filters, data, esc,
    ready: () => { closeList(); leaveAll(); roamed = true; if (city.measure) setMode('city'); if (links?.on) links.toggle(false); setPlain(false); ui.close(); },
    // Frame the industry clear of the card: beside it on a computer, above it on a phone. The farthest few do not set the view.
    frame: (sites, view) => {
      for (const id of new Set(sites.map(s => s.area))) areas.ensure(id).catch(e => console.error(e));
      // A chapter with its own view is a close-up of one cluster, fitted to whatever room the card leaves on this screen.
      if (view) {
        const card = $('tour').getBoundingClientRect(), beside = !small() && innerWidth > innerHeight;
        const pad = { left: beside ? Math.round(card.right) + 20 : 20, right: beside ? 40 : 20, top: small() ? 150 : 190, bottom: beside ? 110 : Math.round(innerHeight - card.top) + 20 };
        // With the filters open there are two things to keep clear of: the panel as well as the card.
        if (document.body.classList.contains('filtering')) {
          const tray = $('filters').getBoundingClientRect();
          Object.assign(pad, small() ? { top: Math.round(card.bottom) + 30, bottom: Math.round(innerHeight * .52) } : { left: Math.round(tray.right) + 20, right: beside ? Math.round(innerWidth - card.left) + 10 : 20 });
        }
        const center = [(view[0][0] + view[1][0]) / 2, (view[0][1] + view[1][1]) / 2], turn = home.bearing * Math.PI / 180, pitch = 45;
        // How wide and tall the box looks once the map is turned and tilted, in kilometres.
        const east = apart([view[0][0], center[1]], [view[1][0], center[1]]), north = apart([center[0], view[0][1]], [center[0], view[1][1]]);
        const wide = east * Math.abs(Math.cos(turn)) + north * Math.abs(Math.sin(turn)), tall = (east * Math.abs(Math.sin(turn)) + north * Math.abs(Math.cos(turn))) * Math.cos(pitch * Math.PI / 180);
        const room = Math.min((innerWidth - pad.left - pad.right) / wide, Math.max(160, innerHeight - pad.top - pad.bottom) / tall) / 1000;
        glide({ center, zoom: Math.max(12.4, Math.min(15.6, Math.log2(room / 512 / city.unit))), pitch, bearing: home.bearing, elevation: 0, padding: pad }, 2600, settle);
        return;
      }
      const box = [0, 1].map(k => { const v = sites.map(s => s.at[k]).sort((a, b) => a - b), cut = Math.floor(v.length * .08); return [v[cut], v[v.length - 1 - cut]]; }), wide = !small();
      const size = Math.max(500, apart([box[0][0], box[1][0]], [box[0][1], box[1][1]]) * 1000), room = Math.min(wide ? innerWidth - 480 : innerWidth, innerHeight * (wide ? 1.1 : .6));
      const zoom = Math.max(12.8, Math.min(14.6, Math.log2(room / size / 512 / city.unit)));
      // Lean towards where most of them are, so the crowd downtown is not pushed to the edge.
      const mid = k => { const v = sites.map(s => s.at[k]).sort((a, b) => a - b); return ((box[k][0] + box[k][1]) / 2 + v[v.length >> 1]) / 2; };
      glide({ center: [mid(0), mid(1)], zoom, pitch: 45, bearing: home.bearing, elevation: 0, padding: wide ? { left: 420, right: document.body.classList.contains('filtering') ? 390 : 20, top: 80, bottom: 80 } : { left: 0, right: 0, top: 60, bottom: Math.round(innerHeight * (document.body.classList.contains('filtering') ? .52 : .36)) } }, 2600, settle);
    },
    address: stop => { if (!pages?.open) history.replaceState(null, '', location.pathname + (stop ? `?tour=${stop}` : '')); },
    wires: id => {
      if (!links) return; const still = links.still; links.still = true; // the story frames this itself
      if (links.on !== !!id) links.toggle(!!id); if (id) links.focusOn(id, false); links.still = still;
    },
    panel: tab => {
      if (!tab) return ui.close();
      ui.open(tab);
      // The view in use may sit below the fold: bring it up, so it can be seen switched on.
      if (tab === 'views') setTimeout(() => { const tray = $('filters'), on = tray.querySelector('[data-act=view][aria-pressed=true]'); if (on) tray.scrollTop += on.getBoundingClientRect().top - tray.getBoundingClientRect().top - tray.clientHeight * .4; }, 250);
    },
    finish: area => { glide({ ...(known(area)?.home ?? home), elevation: 0, padding: FLAT }, 2200, settle); ui.open(); },
  });

  // ---- tour
  let stopAt = -1, timer = 0;
  let stops = []; // the tour of the city you are in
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
  function endTour() { story?.end(); if (stopAt < 0) return; clearTimeout(timer); stopAt = -1; $('tour').hidden = true; document.body.classList.remove('touring'); }
  $('tourBtn').onclick = () => { if (story.has(here?.id)) { endTour(); story.start(here.id); $('tourNext').focus(); return; } const a = areas.live.get(here?.id); stops = (a?.info.tour ?? []).map(id => a.spots.find(x => x.id === id)).filter(Boolean); if (!stops.length) return; closeList(); tour(0); $('tourNext').focus(); };
  $('tourNext').onclick = () => { if (story.isOpen()) { story.next(); return; } if (stopAt >= stops.length) { endTour(); setMode('city'); $('tourBtn').focus(); } else tour(stopAt + 1); };
  $('tourBack').onclick = () => { if (story.isOpen()) { story.back(); return; } tour(Math.max(0, stopAt - 1)); if (!stopAt) $('tourNext').focus(); };
  $('tourEnd').onclick = () => { const toured = story.end(); if (toured) { glide({ ...(known(toured)?.home ?? home), elevation: 0, padding: FLAT }, 2200, settle); $('tourBtn').focus(); return; } endTour(); (city.selected ? $('close') : $('tourBtn')).focus(); };
  // Taking the wheel pauses the tour; Next picks it up again.
  for (const type of ['mousedown', 'touchstart', 'wheel']) map.on(type, () => clearTimeout(timer));

  // ---- live trains
  let trainsHere = () => {}, railed = false; // the lines cover the whole region, so they load once, with the first city that has them
  async function startTrains(a) {
    if (railed) return; railed = true; let lines; try { lines = await load(`atlas/${a.id}/transit.json`); } catch { railed = false; return; }
    if (!map.getLayer('city')) await new Promise(ok => map.once('idle', ok));
    trains = new Trains(city, lines, a.info.transit);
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
    // Away from the lines the button goes, and the trains stop asking for positions; near them again they pick up as you left them.
    let want = true, close = null; btn.onclick = () => { want = !trains.on; show(want); };
    trainsHere = () => { const c = map.getCenter().toArray(), is = apart(c, a.record.home.center) < 16; if (is === close) return; close = is; btn.hidden = !is; show(is && want); }; trainsHere();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  if (location.search && !asked.has('tour')) filters.read(asked);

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
  pages = new Pages({
    root: ROOT, knows: id => !!known(id), book: id => books.get(id), bring: async id => { const a = known(id); if (!pages.open) { leaveAll(); heading = id; glide({ ...a.home, elevation: 0, padding: FLAT }, 2600); } await areas.ensure(id); heading = null; return books.get(id); },
    city, calm, wake, pose, mapUrl, select: spot => select(spot, { orbit: false }),
    box: () => { const c = map.getContainer(); return [c.clientWidth, c.clientHeight]; },
    view: () => ({ center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.getCenterElevation(), padding: { ...map.getPadding() } }),
    // A page shows one place, so filters and connection lines step aside while it is open, then come back as they were.
    enter: () => { endTour(); closeList(); setPlain(false); city.setOnly(null); links?.rest(true); },
    exited: (spot, org, view) => {
      spin = false; document.title = titled(); look(); city.setOnly(filters.active ? o => filters.passes(o) : null);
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
  addEventListener('hashchange', () => { if (pages.open || performance.now() - pages.left < 200) return; visit(null, decodeURIComponent(location.hash.slice(1))); });
  addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    if (story.end()) return; if (stopAt >= 0) endTour(); else if (city.selected || plain.chosen) { const held = $('panel').contains(document.activeElement); select(null); if (held) map.getCanvas().focus({ preventScroll: true }); } else if (city.measure) setMode('city'); else if (ui.isOpen()) ui.close(); else if (plain.on) setPlain(false); else if (filters.active) filters.reset();
  });
}

start().catch(err => { console.error(err); $('status').textContent = 'The city could not load. Refresh to try again.'; });
