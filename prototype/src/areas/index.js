// One map, many areas. Works out which are in view, brings them in, and lets the far ones go.
import maplibregl from 'maplibre-gl';
import { inside } from './ground.js';

const KM = 111.32, rad = Math.PI / 180;
/** Kilometres between two [lng, lat] points, close enough at city scale. */
export const apart = (a, b) => Math.hypot((a[0] - b[0]) * KM * Math.cos((a[1] + b[1]) / 2 * rad), (a[1] - b[1]) * KM);
/** Kilometres from a point to an area's box, 0 inside it. */
const away = ([w, s, e, n], [x, y]) => apart([x, y], [Math.min(e, Math.max(w, x)), Math.min(n, Math.max(s, y))]);
const load = (url, as = 'json') => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r[as](); });

export class Areas {
  /** list: the areas in index.json. sites: every place on the map. most: how many to hold at once. joined and left run as areas come and go; held says which must stay. */
  constructor({ city, list, sites, most, from, joined, left, held }) {
    Object.assign(this, { city, list, most, from, joined, left, held }); this.live = new Map(); this.asked = new Map(); this.jobs = new Map(); this.failed = new Map();
    this.sites = Object.entries(sites); this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => { const j = this.jobs.get(data.id); this.jobs.delete(data.id); data.error ? j?.no(new Error(data.error)) : j?.ok(data.mesh); };
    this.worker.onerror = ev => { for (const j of this.jobs.values()) j.no(new Error(ev.message || 'The builder stopped')); this.jobs.clear(); };
  }
  record(id) { return this.list.find(a => a.id === id); }
  /** The area a point is in, or the nearest one within `reach` km. */
  at(p, reach = 0) { let best = null; for (const a of this.list) { const d = away(a.bbox, p); if (d <= reach && (!best || d < best.d)) best = { a, d }; } return best?.a ?? null; }

  /** An area ready to use. Asking twice waits for the same work. */
  ensure(id) {
    if (!this.asked.has(id)) this.asked.set(id, this.bring(this.record(id)).catch(e => { this.asked.delete(id); this.failed.set(id, performance.now()); throw e; }));
    return this.asked.get(id);
  }
  async bring(rec) {
    const dir = `atlas/${rec.id}`, first = !this.live.size, T = load(`${dir}/territory.json`);
    const [info, sites, orgs, plain, mesh] = await Promise.all([T, load(`${dir}/sites.json`), load(`${dir}/orgs.json`), load(`${dir}/plain.json`).catch(() => []), T.then(t => this.build(rec, t))]);
    // The first area may take the whole page; later ones leave room for the map to keep moving.
    let from = performance.now(); const rest = first ? null : async () => { if (performance.now() - from < 5) return; await new Promise(r => setTimeout(r, 8)); from = performance.now(); };
    const area = await this.city.addArea({ id: rec.id, name: rec.name, mercator: maplibregl.MercatorCoordinate.fromLngLat(rec.origin), mesh, sites, orgs: this.from(orgs), rest });
    Object.assign(area, { record: rec, info, sites, orgs, plain, used: performance.now() }); this.live.set(rec.id, area); this.joined(area); return area;
  }
  build(rec, info) {
    const o = maplibregl.MercatorCoordinate.fromLngLat(rec.origin), u = o.meterInMercatorCoordinateUnits(), local = (lng, lat) => { const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]); return [(m.x - o.x) / u, (o.y - m.y) / u]; };
    // Every area measures from the same boxes in the same order, so two neighbours always agree on who draws a building between them.
    const near = this.list.filter(a => a === rec || this.touch(a.bbox, rec.bbox)), rects = near.map(({ bbox: b }) => [...local(b[0], b[1]), ...local(b[2], b[3])]), own = rects[near.indexOf(rec)];
    const taken = near.length > 1 ? this.sites.filter(([, s]) => s.area !== rec.id).map(([, s]) => local(...s.at)).filter(p => inside(own, ...p, 200)) : [];
    return new Promise((ok, no) => { this.jobs.set(rec.id, { ok, no }); this.worker.postMessage({ id: rec.id, url: new URL(`atlas/${rec.id}/city.bin`, document.baseURI).href, frame: info.frame, land: { rects, me: near.indexOf(rec), taken } }); });
  }
  /** Whether two boxes meet or nearly do: within about 1.5 km, the width of the fade at the edge of the land. */
  touch(a, b) { const x = .018, y = .014; return a[0] - x < b[2] && a[2] + x > b[0] && a[1] - y < b[3] && a[3] + y > b[1]; }

  /** Bring in what the camera is near. `reach` is how far it sees, in km. Nearest first, one at a time. */
  follow(center, reach) {
    const now = performance.now(), near = this.list.map(a => ({ a, d: away(a.bbox, center) })).filter(x => x.d < reach).sort((p, q) => p.d - q.d || apart(p.a.home.center, center) - apart(q.a.home.center, center)).slice(0, this.most);
    for (const { a } of near) { const l = this.live.get(a.id); if (l) l.used = now; }
    const busy = [...this.asked.keys()].some(id => !this.live.has(id)), next = busy ? null : near.find(({ a }) => !this.asked.has(a.id) && now - (this.failed.get(a.id) ?? -1e9) > 15000);
    if (next) this.ensure(next.a.id).catch(e => console.error(e));
    this.trim(new Set(near.map(x => x.a.id)));
  }
  /** Let go of the areas left longest ago, once there are more than the device should hold. */
  trim(near = new Set()) {
    const spare = [...this.live.values()].filter(a => !near.has(a.id) && !this.held(a)).sort((a, b) => a.used - b.used);
    while (this.live.size > this.most && spare.length) { const a = spare.shift(); this.live.delete(a.id); this.asked.delete(a.id); this.left(a); this.city.removeArea(a); }
  }
}
