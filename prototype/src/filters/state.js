// What is switched on, in one place. The map, the list, the connection lines and every filter control read from here.
import { best } from '../format.js';

const LINKS = 'links', NEAR = 1e-9;
// Rough rates, only for placing foreign figures on the same scale. Cards always show the published amount.
const USD = { USD: 1, EUR: 1.1, GBP: 1.3, CHF: 1.15, JPY: .0068, DKK: .15 };
const dollars = f => f && USD[f.currency || 'USD'] ? f.value * USD[f.currency || 'USD'] : null;
/** The same fact with its size in dollars, so yen and euros compare fairly. */
export const inDollars = f => f && { ...f, size: dollars(f) ?? 0 };
// Part-year figures would look far too small beside yearly ones.
const yearly = f => f && !/quarter|months|half/i.test(`${f.scope} ${f.asOf}`) ? f : null;
export const money = o => yearly(best(o, 'revenue')) ?? yearly(best(o, 'operating-revenue'));

/** The connections that can be drawn: both ends on this map, or a shared owner or investor with at least two of them here. */
export function drawable(data, ids) {
  const hubs = new Set(data.hubs.map(h => h.id)), near = new Map(), ls = data.links.filter(l => l.current !== false && l.from !== l.to && [l.from, l.to].every(id => ids.has(id) || hubs.has(id)));
  for (const l of ls) for (const [a, b] of [[l.from, l.to], [l.to, l.from]]) if (!ids.has(a) && ids.has(b)) near.set(a, (near.get(a) ?? 0) + 1);
  return ls.filter(l => [l.from, l.to].every(id => ids.has(id) || near.get(id) > 1));
}

const ring = r => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
/** Square feet of floor in a site's buildings, estimated from their outlines and heights. */
export function floorArea(site) {
  let total = 0;
  for (const [top, base, rings] of site.volumes) {
    const flat = ring(rings[0]) - rings.slice(1).reduce((s, h) => s + ring(h), 0);
    // Very wide blocks are podiums or halls whose recorded height is that of the tower on top.
    total += flat * Math.min(Math.max(1, (top - base) / 3.9), flat > 20000 ? 6 : Infinity);
  }
  return Math.round(total * 10.764);
}

const RANGES = [
  { id: 'employees', lights: 'people', name: 'Employees', unit: 'count', log: true, of: o => best(o, 'employees')?.value, note: 'Most counts cover the whole organization, not just this city.' },
  { id: 'founded', name: 'Founded', unit: 'year', of: o => o.founded },
  { id: 'revenue', lights: 'revenue', name: 'Revenue', unit: 'money', log: true, of: o => dollars(money(o)), note: 'Yearly, for the whole organization. Hospitals report operating revenue.' },
  { id: 'market', lights: 'market', name: 'Market value', unit: 'money', log: true, of: o => dollars(best(o, 'market-value')), note: 'Companies listed on a stock exchange only.' },
  { id: 'raised', lights: 'raised', name: 'Money raised', unit: 'money', log: true, of: o => dollars(best(o, 'raised')), note: 'For investors, this is usually their latest fund.' },
  { id: 'openings', lights: 'jobs', name: 'Open jobs', unit: 'count', log: true, of: o => best(o, 'openings')?.value, note: 'Some employers list all their locations together.' },
  { id: 'connections', lights: 'connections', name: 'Connection count', unit: 'count', log: true, of: (o, x) => x.degree.get(o.id) ?? 0 },
  { id: 'building', lights: 'building', name: 'Building size', unit: 'area', log: true, of: (o, x) => Math.max(...o.presences.map(p => x.area.get(p.site) ?? 0)) || null, note: 'Estimated for the whole building or campus, not the space one tenant uses.' },
];

const OWNERSHIP = [['public', 'Public'], ['private', 'Private'], ['subsidiary', 'Subsidiary'], ['nonprofit', 'Nonprofit'], ['government', 'Government']];

/** Ready-made filters, each answering a question. `q` is the same text that goes in the address bar. They only ever set filters. */
export const VIEWS = [
  { group: "Money", name: "Who are the giants?", how: "Yearly revenue of $10B or more", q: "revenue=10000000000-" },
  { group: "Money", name: "Who is in the billion-dollar club?", how: "Yearly revenue of $1B or more", q: "revenue=1000000000-" },
  { group: "Money", name: "Who is worth the most?", how: "Market value of $10B or more", q: "market=10000000000-" },
  { group: "Money", name: "Who has raised a fortune?", how: "$1B or more raised", q: "raised=1000000000-" },
  { group: "Money", name: "Which nonprofits are heavyweights?", how: "Nonprofits with $1B or more in yearly revenue", q: "ownership=nonprofit&revenue=1000000000-" },
  { group: "History", name: "Who was here before the light bulb?", how: "Founded in 1879 or earlier", q: "founded=-1879" },
  { group: "History", name: "Who has been here a century?", how: "Founded in 1926 or earlier", q: "founded=-1926" },
  { group: "History", name: "Where does the old money sit?", how: "Banks, insurers and investors from 1900 or earlier", q: "industry=bank,insurer,investing&founded=-1900" },
  { group: "History", name: "Who is brand new?", how: "Founded since 2021", q: "founded=2021-" },
  { group: "Growth and jobs", name: "Who is young and well funded?", how: "Founded since 2015, raised $100M or more", q: "founded=2015-&raised=100000000-" },
  { group: "Growth and jobs", name: "Who is hiring the most?", how: "20 or more open jobs", q: "openings=20-" },
  { group: "Growth and jobs", name: "Who employs the most?", how: "10,000 or more employees", q: "employees=10000-" },
  { group: "Growth and jobs", name: "Who has the most room?", how: "Buildings of a million square feet or more", q: "building=1000000-" },
  { group: "Ties", name: "Who is tied to everyone?", how: "8 or more known connections", q: "connections=8-" },
  { group: "Ties", name: "Who funds biotech?", how: "Biotech and venture capital with money between them", q: "industry=biotech,venture&links=money&ends=both" },
  { group: "Ties", name: "Which families run deep?", how: "Parents, spin-offs and the companies they started", q: "links=family" },
  { group: "Ties", name: "Who is building AI together?", how: "AI companies and the partners they work with", q: "industry=ai,software&links=partner&ends=both" },
];

/**
 * Choice groups: `set` is null when everything is on, else the ids that are on (an empty set means none).
 * Ranges: `range` is null when untouched, else [low, high] in real units, either end null when open.
 */
export class Filters {
  constructor({ orgs, floors, industries, types, links }) {
    this.orgs = orgs; this.links = links; this.ends = 'either'; this.listeners = new Set();
    const ids = new Set(orgs.map(o => o.id)), kinds = new Map(), degree = new Map(), area = floors; // site id -> square feet
    for (const l of links) for (const id of [l.from, l.to]) if (ids.has(id)) { degree.set(id, (degree.get(id) ?? 0) + 1); if (!kinds.has(id)) kinds.set(id, new Set()); kinds.get(id).add(l.type); }
    this.ids = ids; this.area = area; this.degree = degree;
    const has = (id, items, of) => ({ id, items: items.filter(i => orgs.some(o => of(o).includes(i.id))), of, set: null });
    this.groups = [
      { name: 'Industry', ...has('industry', industries.map(({ id, name, color }) => ({ id, name, color })), o => o.industries) },
      { name: 'Connections', ...has(LINKS, Object.entries(types).map(([id, t]) => ({ id, name: t.name, color: t.color })), o => [...(kinds.get(o.id) ?? [])]) },
      { name: 'Ownership', ...has('ownership', OWNERSHIP.map(([id, name]) => ({ id, name })), o => o.ownership ? [o.ownership] : []) },
    ].filter(g => g.items.length > 1);
    this.ranges = RANGES.map(r => {
      const values = new Map(); for (const o of orgs) { const v = r.of(o, this); if (Number.isFinite(v)) values.set(o.id, v); }
      const all = [...values.values()].filter(v => !r.log || v > 0).sort((a, b) => a - b), min = all[0], max = all.at(-1);
      // Founding years bunch up at the recent end, so the slider spends its length on them: early years share the first bar.
      const low = r.unit === 'year' && all.length ? Math.max(min, all[Math.floor(all.length * .08)]) : min;
      return { ...r, values, min, max, low, range: null, unknown: false };
    }).filter(r => r.values.size > 4 && r.max > r.min);
    this.refresh();
  }

  group(id) { return this.groups.find(g => g.id === id); }
  rangeOf(id) { return this.ranges.find(r => r.id === id); }

  // ---- changing things
  /** The one click rule: from everything on, a click shows only that item; after that, clicks add and remove. */
  pick(groupId, item) {
    const g = this.group(groupId); if (!g) return;
    if (!g.set) g.set = new Set([item]);
    else { g.set.has(item) ? g.set.delete(item) : g.set.add(item); if (!g.set.size || g.items.every(i => g.set.has(i.id))) g.set = null; }
    this.changed();
  }
  all(groupId) { this.group(groupId).set = null; this.changed(); }
  none(groupId) { this.group(groupId).set = new Set(); this.changed(); }
  isOn(groupId, item) { const s = this.group(groupId)?.set; return !s || s.has(item); }
  /** Pass null for an open end. Both ends open clears the filter. */
  setRange(id, low, high) { const r = this.rangeOf(id); r.range = low == null && high == null ? null : [low ?? null, high ?? null]; if (!r.range) r.unknown = false; this.changed(); }
  setUnknown(id, on) { this.rangeOf(id).unknown = on; this.changed(); }
  setEnds(ends) { this.ends = ends; this.changed(); }
  clear() { for (const g of this.groups) g.set = null; for (const r of this.ranges) { r.range = null; r.unknown = false; } this.ends = 'either'; }
  reset() { this.clear(); this.changed(); }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { this.refresh(); for (const fn of this.listeners) fn(this); }

  // ---- what passes
  /** Whether an organization passes every filter, leaving out the one named (so its own counts do not collapse). */
  test(o, skip) {
    if (this.held?.has(o.id)) return false; // the tour leaves some out while it shows
    for (const g of this.groups) if (g.id !== skip && g.set && !g.of(o).some(i => g.set.has(i))) return false;
    for (const r of this.ranges) if (r.id !== skip && r.range) {
      const v = r.values.get(o.id), [a, b] = r.range;
      if (v === undefined ? !r.unknown : (a != null && v < a * (1 - NEAR)) || (b != null && v > b * (1 + NEAR))) return false;
    }
    return true;
  }
  refresh() {
    this.passing = new Set(this.orgs.filter(o => this.test(o)).map(o => o.id));
    this.nodes = new Set(this.orgs.filter(o => this.test(o, LINKS)).map(o => o.id));
    this.narrowed = this.groups.some(g => g.id !== LINKS && g.set) || this.ranges.some(r => r.range); // anything besides kinds of connection
    this.active = this.narrowed || !!this.group(LINKS)?.set;
  }
  passes(o) { return this.passing.has(o.id); }
  joins(l) { if (!this.narrowed) return true; const a = this.nodes.has(l.from), b = this.nodes.has(l.to); if (this.ends !== 'both') return a || b; return (a || !this.ids.has(l.from)) && (b || !this.ids.has(l.to)); /* a shared owner off the map has nothing to match */ }
  linkPasses(l) { return this.isOn(LINKS, l.type) && this.joins(l); }

  // ---- numbers for the controls
  /** Map of item id to how many organizations it would show, given every other filter. Kinds of connection count lines instead. */
  counts(groupId) {
    const g = this.group(groupId), out = new Map(g.items.map(i => [i.id, 0]));
    if (groupId === LINKS) { for (const l of this.links) if (out.has(l.type) && this.joins(l)) out.set(l.type, out.get(l.type) + 1); return out; }
    for (const o of this.orgs) if (this.test(o, groupId)) for (const i of g.of(o)) if (out.has(i)) out.set(i, out.get(i) + 1);
    return out;
  }
  /** Position 0 to 1 along a slider, and back. */
  toSlider(r, v) { const f = r.log ? Math.log : x => x, a = f(r.low), b = f(r.max); return Math.min(1, Math.max(0, (f(Math.max(v, r.log ? r.low : -Infinity)) - a) / (b - a))); }
  /** A tidy number for a slider position. The two ends mean "no limit" and return null. */
  fromSlider(r, t) {
    if (t <= 0 || t >= 1) return null; if (!r.log) return Math.round(r.low + (r.max - r.low) * t);
    const v = Math.exp(Math.log(r.low) + (Math.log(r.max) - Math.log(r.low)) * t), p = 10 ** Math.floor(Math.log10(v)), k = v / p;
    return Math.max(1, Math.round((k < 2 ? Math.round(k * 10) / 10 : k < 5 ? Math.round(k * 5) / 5 : Math.round(k * 2) / 2) * p));
  }
  /** The organizations in each column of a chart, counting only what the other filters let through. */
  columns(id, n) {
    const r = this.rangeOf(id), cols = Array.from({ length: n }, () => []); let known = 0, unknown = 0;
    for (const o of this.orgs) if (this.test(o, id)) { const v = r.values.get(o.id); if (v === undefined) { unknown++; continue; } known++; cols[Math.min(n - 1, Math.floor(this.toSlider(r, v) * n))].push(o); }
    return { cols, known, unknown };
  }
  /** Round values to label along a slider: powers of ten, or even steps of years. */
  ticks(r) {
    const out = [];
    if (r.log) { const a = Math.ceil(Math.log10(r.low)), b = Math.floor(Math.log10(r.max)), step = Math.max(1, Math.ceil((b - a + 1) / 5)); for (let e = a; e <= b; e += step) out.push(10 ** e); }
    else { const step = [5, 10, 20, 25, 50, 100].find(s => (r.max - r.low) / s <= 5) ?? 100; for (let v = Math.ceil(r.low / step) * step; v <= r.max; v += step) out.push(v); }
    const all = out.map(v => ({ text: this.short(r, v).replace(' sq ft', ''), at: this.toSlider(r, v) }));
    // The first column can hold everything earlier, so it says so.
    return r.low > r.min ? [{ text: `Before ${r.low}`, at: 0 }, ...all.filter(t => t.at > .24)] : all;
  }
  /** Whether the filters now are exactly those written in `q`. */
  same(q) { const flat = x => [...x].map(([k, v]) => `${k}=${v.split(',').sort()}`).sort().join('&'); return flat(this.write(new URLSearchParams())) === flat(new URLSearchParams(q)); }
  /** How many organizations `q` would leave, without changing anything. Zero when this area lacks a figure or choice it needs. */
  matches(q) {
    for (const [k, v] of new URLSearchParams(q)) if (k !== 'ends' && !this.rangeOf(k) && !v.split(',').every(i => this.group(k)?.items.some(x => x.id === i))) return 0;
    const now = this.write(new URLSearchParams()); this.read(new URLSearchParams(q), true); const n = this.passing.size; this.read(now, true); return n; }
  /** 1500000000 -> "$1.5B", for tags and slider ends. */
  short(r, v) {
    if (r.unit === 'year') return String(v);
    const [n, w] = v >= 1e12 ? [v / 1e12, 'T'] : v >= 1e9 ? [v / 1e9, 'B'] : v >= 1e6 ? [v / 1e6, 'M'] : v >= 1e4 ? [v / 1e3, 'K'] : [v, ''];
    return `${r.unit === 'money' ? '$' : ''}${n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 1 })}${w}${r.unit === 'area' ? ' sq ft' : ''}`;
  }
  say(r) {
    if (!r.range) return 'Any'; const [a, b] = r.range, s = v => this.short(r, v);
    if (r.unit === 'year') return a != null && b != null ? `${a} to ${b}` : a != null ? `${a} or later` : `${b} or earlier`;
    return a != null && b != null ? `${s(a)} to ${s(b)}` : a != null ? `${s(a)} or more` : `${s(b)} or less`;
  }
  /** What is narrowing the view, as short removable labels. */
  tags() {
    const out = [];
    for (const g of this.groups) if (g.set) {
      if (!g.set.size) out.push({ text: `${g.name}: none`, clear: () => this.all(g.id) });
      else for (const i of g.items) if (g.set.has(i.id)) out.push({ text: i.name, color: i.color, clear: () => this.pick(g.id, i.id) });
    }
    if (this.ends === 'both' && this.narrowed) out.push({ text: 'Both ends match', clear: () => this.setEnds('either') });
    for (const r of this.ranges) if (r.range) out.push({ text: `${r.name}: ${this.say(r)}`, clear: () => this.setRange(r.id, null, null) });
    return out;
  }

  // ---- the address bar
  /** Writes the filters into a URLSearchParams, leaving other keys alone. */
  write(q) {
    for (const k of [...this.groups.map(g => g.id), ...this.ranges.map(r => r.id), 'ends', 'unknown']) q.delete(k);
    for (const g of this.groups) if (g.set) q.set(g.id, [...g.set].join(',') || 'none');
    for (const r of this.ranges) if (r.range) q.set(r.id, r.range.map(v => v ?? '').join('-'));
    const loose = this.ranges.filter(r => r.range && r.unknown).map(r => r.id); if (loose.length) q.set('unknown', loose.join(','));
    if (this.ends !== 'either') q.set('ends', this.ends);
    return q;
  }
  /** Reads them back. Anything it does not recognize is ignored. */
  read(q, quiet) {
    this.clear();
    for (const g of this.groups) { const v = q.get(g.id); if (v === 'none') g.set = new Set(); else if (v) { const ok = v.split(',').filter(i => g.items.some(x => x.id === i)); if (ok.length && ok.length < g.items.length) g.set = new Set(ok); } }
    for (const r of this.ranges) { const m = /^(\d*)-(\d*)$/.exec(q.get(r.id) ?? ''); if (m && (m[1] || m[2])) r.range = [m[1] ? +m[1] : null, m[2] ? +m[2] : null]; }
    for (const id of (q.get('unknown') ?? '').split(',')) { const r = this.rangeOf(id); if (r?.range) r.unknown = true; }
    if (q.get('ends') === 'both') this.ends = 'both';
    if (quiet) this.refresh(); else this.changed();
  }
}
