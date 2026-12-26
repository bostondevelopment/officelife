// What the search box finds and in what order. No DOM here, so it can be tested in node.

export const CAPS = { cities: 6, orgs: 12, streets: 6, industries: 6 };
const LABELS = { cities: 'Cities', orgs: 'Organizations', streets: 'Streets', industries: 'Industries' };

/** Case, accents, apostrophes and punctuation do not count; "&" reads as "and". */
export const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** 0 starts the whole text, 1 starts a word, 2 is inside one, -1 is not there. One letter only matches the start of a word. */
export function tier(hay, q) {
  const at = hay.indexOf(q);
  return at < 0 ? -1 : at === 0 ? 0 : hay.includes(` ${q}`) ? 1 : q.length > 1 ? 2 : -1;
}

/** Where `q` (already normalized) sits in the original `text`, as [start, end], or null. */
export function span(text, q) {
  if (!q) return null;
  let t = '', i = 0; const from = [];
  for (const ch of text) {
    const bit = ch === '&' ? ' and ' : ch.normalize('NFD').replace(/\p{M}|['’‘`]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
    for (const c of bit) if (c !== ' ' || (t && t[t.length - 1] !== ' ')) { t += c; from.push([i, i + ch.length]); }
    i += ch.length;
  }
  const level = tier(t, q); if (level < 0) return null;
  const at = level === 1 ? t.indexOf(` ${q}`) + 1 : t.indexOf(q);
  return [from[at][0], from[at + q.length - 1][1]];
}

const NUMBER = /^(\d+[a-z]?(-\d+[a-z]?)?( 1\/2)?|one|two|three|four|five|six|seven|eight|nine|ten)\s+/i;
const SHORT = { st: 'Street', ave: 'Avenue', av: 'Avenue', rd: 'Road', dr: 'Drive', blvd: 'Boulevard', pl: 'Place', sq: 'Square', pkwy: 'Parkway', ct: 'Court', ln: 'Lane', hwy: 'Highway' };
const SIDES = { w: 'West', e: 'East', n: 'North', s: 'South' };
const ENDING = /\s(street|avenue|road|way|drive|square|boulevard|place|lane|court|park|wharf|circle|parkway|plaza|row|terrace|highway|turnpike|yard|market|landing|walk|alley)$/i;
const ALONE = /^(broadway|(the )?fenway|jamaicaway)$|^avenue \S/i;

/** "10 Post Office Square, Suite 800" -> "Post Office Square". Null when the address names no street. */
export function streetOf(address) {
  const parts = String(address ?? '').replace(/\([^)]*\)/g, '').split(',').map(s => s.trim()).filter(Boolean);
  const read = part => {
    const w = part.replace(NUMBER, '').split(/\s+/), bare = x => x.replace(/\.$/, '').toLowerCase(), last = w.length - 1;
    if (last > 0 && SHORT[bare(w[last])]) w[last] = SHORT[bare(w[last])];
    if (last > 0 && SIDES[bare(w[0])]) w[0] = SIDES[bare(w[0])];
    if (last > 0 && bare(w[0]) === 'ave') w[0] = 'Avenue';
    const name = w.join(' ');
    return ENDING.test(name) || ALONE.test(name) ? name : null;
  };
  // A numbered part is the street; anything else may be the name of a building.
  for (const p of [...parts.filter(p => NUMBER.test(p)), ...parts.filter(p => !NUMBER.test(p))]) { const s = read(p); if (s) return s; }
  return null;
}

/** Everything searchable, normalized once. */
export function buildIndex({ data, areas, industries }) {
  const areaName = new Map(areas.map(a => [a.id, a.name]));
  const cities = areas.map(a => ({ kind: 'area', id: a.id, name: a.name, n: norm(a.name), organizations: a.organizations, people: Infinity }));
  const taken = new Set(cities.map(c => c.n));
  for (const t of data.towns ?? []) if (!taken.has(norm(t.name))) cities.push({ kind: 'town', id: `${t.name}|${t.state}`, name: t.name, n: norm(t.name), town: t, mapped: !!t.area, people: t.people ?? 0 });

  const orgs = data.orgs.map(org => {
    const places = org.presences.map(p => ({ site: p.site, address: data.sites[p.site]?.address ?? '', area: data.sites[p.site]?.area }));
    for (const p of places) p.n = norm(p.address);
    return { org, id: org.id, name: org.name, n: norm(org.name), places, spread: new Set(places.map(p => p.area)).size > 1,
      leaders: (org.leaders ?? []).map(name => ({ name, n: norm(name) })) };
  });

  const byStreet = new Map(), seen = new Set();
  for (const o of orgs) for (const p of o.places) {
    if (seen.has(p.site)) continue; seen.add(p.site);
    const name = streetOf(p.address); if (!name) continue;
    const n = norm(name), key = `${n.replace(/ /g, '')} ${p.area}`; // two cities can each have a Main Street
    const s = byStreet.get(key) ?? byStreet.set(key, { id: key, name, n, area: p.area, also: [], sites: [] }).get(key);
    if (n !== s.n && !s.also.includes(n)) s.also.push(n);
    s.sites.push(p.site);
  }

  return { cities, orgs, areaName, streets: [...byStreet.values()],
    industries: [...industries].sort((a, b) => a.order - b.order).map(i => ({ ...i, n: norm(i.name) })) };
}

const byName = (a, b) => a.name.localeCompare(b.name);

function orgHit(o, q) {
  let t = tier(o.n, q);
  if (t >= 0) return { o, score: t, exact: o.n === q, why: 'name' };
  let found = null;
  for (const l of o.leaders) if ((t = tier(l.n, q)) >= 0 && (!found || 3 + t < found.score)) found = { o, score: 3 + t, why: 'leader', leader: l.name };
  if (found || q.length < 3) return found;
  for (const p of o.places) if ((t = tier(p.n, q)) >= 0 && (!found || 6 + t < found.score)) found = { o, score: 6 + t, why: 'address', place: p };
  return found;
}

/** Groups of results for a typed query, the group with the closest match first. `passes` marks what the filters hide. */
export function find(index, query, passes = null) {
  const q = norm(query); if (!q) return { q, groups: [], fuzzy: false };
  const named = (list, names = x => [x.n]) => list.flatMap(x => {
    let best = -1; for (const n of names(x)) { const t = tier(n, q); if (t >= 0 && (best < 0 || t < best)) best = t; }
    return best < 0 ? [] : [{ ...x, score: best, exact: x.n === q }];
  });
  const cities = named(index.cities).sort((a, b) => a.score - b.score || b.exact - a.exact || b.people - a.people || byName(a, b));
  const hits = []; for (const o of index.orgs) { const h = orgHit(o, q); if (h) hits.push(h); }
  if (passes) for (const h of hits) h.hidden = !passes(h.o.org);
  hits.sort((a, b) => a.score - b.score || !!b.exact - !!a.exact || !!a.hidden - !!b.hidden || byName(a.o, b.o));
  const streets = named(index.streets, s => [s.n, ...s.also]).sort((a, b) => a.score - b.score || b.sites.length - a.sites.length || byName(a, b));
  const kinds = named(index.industries);
  let found = { cities, orgs: hits, streets, industries: kinds }, fuzzy = false;
  if (!cities.length && !hits.length && !streets.length && !kinds.length) { found = near(index, q, passes); fuzzy = true; }
  const groups = Object.keys(CAPS).filter(id => found[id]?.length)
    .map(id => ({ id, label: LABELS[id], best: Math.min(...found[id].map(x => x.score)), items: found[id].slice(0, CAPS[id]) }))
    .sort((a, b) => a.best - b.best); // a stable sort, so equals keep the order above
  return { q, groups, fuzzy };
}

// ---- small typos
let rows = [new Uint8Array(64), new Uint8Array(64), new Uint8Array(64)];
/** Edits between a and b (a swap of two neighbours is one), or max + 1 when there are more. */
export function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max || a.length > 62 || b.length > 62) return max + 1;
  let [two, one, row] = rows;
  for (let j = 0; j <= b.length; j++) one[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let low = row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2] + 1);
      row[j] = d; if (d < low) low = d;
    }
    if (low > max) return max + 1;
    [two, one, row] = [one, row, two];
  }
  return one[b.length];
}

function near(index, q, passes) {
  const max = q.length < 4 ? 0 : q.length < 6 ? 1 : 2;
  if (!max) return {};
  const off = n => {
    let d = edits(q, n, max);
    if (d > 1 && n.includes(' ')) for (const w of n.split(' ')) if (w.length > 3) d = Math.min(d, edits(q, w, max));
    if (d > 1 && n.length > q.length) d = Math.min(d, edits(q, n.slice(0, q.length), 1) <= 1 ? 1 : d); // still typing
    return d;
  };
  const close = (list, make) => list.flatMap(x => { const d = off(x.n); return d > max ? [] : [make(x, d)]; });
  const cities = close(index.cities, (c, d) => ({ ...c, score: d })).sort((a, b) => a.score - b.score || b.people - a.people);
  const orgs = close(index.orgs, (o, d) => ({ o, score: d, why: 'name', hidden: passes ? !passes(o.org) : false })).sort((a, b) => a.score - b.score || byName(a.o, b.o));
  // Only the closest ones: one edit beats two.
  const least = Math.min(...[...cities, ...orgs].map(x => x.score));
  return { cities: cities.filter(x => x.score === least), orgs: orgs.filter(x => x.score === least) };
}
