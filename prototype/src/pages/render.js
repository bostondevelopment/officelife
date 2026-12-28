// What each page says and where it lives. No browser code here: the app and the build both use it.
import { amount, best, day, esc, isLocal, link } from '../format.js';

export const slugify = t => t.replace(/&/g, ' and ').normalize('NFD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_-]+/g, '-');
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const up = t => t ? t[0].toUpperCase() + t.slice(1) : '';
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const OWNED = { public: o => `public${o.ticker ? ` (${o.ticker})` : ''}`, private: () => 'private', subsidiary: o => o.owner ? `part of ${o.owner}` : '', nonprofit: () => 'nonprofit', government: () => 'government' };
const ORDER = { people: 0, jobs: 1, money: 2, scale: 3 }, CIVIC = ['education', 'health', 'venue', 'government'];
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.500 8 12l6.500 6.500"/></svg>';
const TOWER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V3h12v18M3 21h18M10 7h.01M14 7h.01M10 11h.01M14 11h.01M10 15h.01M14 15h.01"/></svg>';

/** Add ownership, parent and extra figures to the organizations. */
export function enrich(orgs, profiles) { for (const o of orgs) { const p = profiles.orgs[o.id]; if (!p) continue; o.ownership = p.ownership; o.ticker = p.ticker; o.owner = p.parent; for (const f of p.facts ?? []) if (!best(o, f.metric)) o.facts.push(f); } return orgs; }

/** Places with their organizations, in the order the map shows them. */
export function placesOf(sites, orgs, industries) {
  const color = o => industries.find(i => i.id === o.industries[0]).color;
  return sites.map(s => { const tenants = orgs.flatMap(o => o.presences.filter(p => p.site === s.id).map(p => ({ ...o, here: p, color: color(o), rank: p.rank ?? 99 }))).sort((a, b) => a.rank - b.rank); return { ...s, tenants, tint: tenants[0].color }; });
}

const many = spot => spot.tenants.length > 1;
/** A building's own name or street address, without one tenant's floor or suite. */
const called = spot => many(spot) ? (spot.name || spot.address).replace(/,?\s+(suite|unit|floor|fl\.?|#|\d+(st|nd|rd|th) (floor|fl))\b.*$/i, '') : spot.name || spot.address;
/** A stadium with one team goes by its own name, the way people say it. */
const byPlace = (org, spot) => !!spot.name && !many(spot) && /^home (stadium|arena|field)$/i.test(org.here.role);

export class Book {
  /** links: every known connection. away: organizations in other cities, id -> {name, territory, area}. root: address of the site. */
  constructor({ city, places, index, links = [], away = new Map(), root = '/' }) {
    Object.assign(this, { city, places, index, links, away, root }); this.routes = new Map(); this.names = new Map(); this.alias = new Map(); this.homes = new Map();
    const put = (key, slug, r) => { this.routes.set(slug, { ...r, slug, book: this }); this.names.set(key, slug); };
    const all = places.flatMap(spot => spot.tenants.map(org => ({ org, spot }))), first = ({ org, spot }) => org.presences[0].site === spot.id;
    for (const r of all) this.homes.set(r.org.id, [...(this.homes.get(r.org.id) ?? []), r]);
    // Main offices take the plain name, then buildings, then an organization's other addresses.
    for (const r of all.filter(first)) {
      const own = slugify(r.org.name), s = byPlace(r.org, r.spot) ? slugify(r.spot.name) : own, free = this.routes.has(s) ? `${s}-${slugify(r.org.id)}` : s;
      put(`${r.org.id}@${r.spot.id}`, free, r); this.names.set(r.org.id, free); if (own !== free) this.alias.set(own, free);
    }
    for (const spot of places) if (many(spot)) { const s = slugify(called(spot)); put(`site:${spot.id}`, this.routes.has(s) ? this.routes.has(`${s}-building`) ? `${s}-${slugify(spot.id)}` : `${s}-building` : s, { spot }); }
    for (const r of all.filter(r => !first(r))) { const s = `${slugify(r.org.name)}-${slugify(called(r.spot))}`; put(`${r.org.id}@${r.spot.id}`, this.routes.has(s) ? `${s}-${slugify(r.spot.id)}` : s, r); }
    for (const a of [...this.alias.keys()]) if (this.routes.has(a)) this.alias.delete(a);
  }
  find(slug) { return this.routes.get(this.alias.get(slug) ?? slug); }
  of(org, spot) { return this.routes.get(this.names.get(org ? `${org.id}@${spot.id}` : `site:${spot.id}`)); }
  /** The page for a place: its one organization, or the building when it is shared. */
  at(spot) { return this.of(many(spot) ? null : spot.tenants[0], spot); }
  url(r) { return `${this.root}${this.city.id}/${r.slug}/`; }
  /** One organization has one main page; its other addresses point search engines there. */
  main(r) { return r.org ? this.routes.get(this.names.get(r.org.id)) : r; }
  href(org, spot) { return esc(this.url(this.of(org, spot))); }

  // ---- words
  title({ org, spot }) { const t = org && !byPlace(org, spot) ? org.name : called(spot); return !org && spot.tenants.some(o => o.name === t) ? `${t} building` : t; }
  place(spot) { return called(spot); }
  count(spot) { const n = spot.tenants.length, civic = spot.tenants.some(o => ['nonprofit', 'government'].includes(o.ownership) || CIVIC.includes(o.industries[0])); return `${COUNT[n] ?? n} ${civic ? 'organization' : 'compan'}${civic ? n === 1 ? '' : 's' : n === 1 ? 'y' : 'ies'}`; }
  kind(o) { return o.industries.map(i => this.index.industries.find(x => x.id === i)?.name).filter(Boolean).join(', '); }
  lines({ org, spot }) {
    if (!org) return [this.count(spot), !spot.name || spot.address === this.place(spot) ? `On the ${this.city.name} map` : spot.address];
    if (byPlace(org, spot)) return [`Home of the ${org.name}`, spot.address];
    return [[this.kind(org), org.ownership === 'government' && org.industries.includes('government') ? '' : OWNED[org.ownership]?.(org)].filter(Boolean).join(', '), `${org.here.role} at ${many(spot) ? this.place(spot) : spot.address}`];
  }
  /** One plain sentence for search results and link previews. */
  about(r) {
    const { org, spot } = r, [a, b] = this.lines(r); if (!org) return `${a} at ${this.place(spot)}: ${spot.tenants.map(o => o.name).join(', ')}.`;
    const story = org.stories.find(s => s.kind === 'fact') ?? org.stories[0]; return `${a}. ${b}. ${story?.text ?? ''}`.trim();
  }
  metric(id) { return this.index.metrics.find(m => m.id === id); }
  line(o) {
    const here = o.facts.find(f => f.metric === 'employees' && f.scopeLevel === 'site'); if (here) return `${up(amount(here))} people here`;
    const f = ['managed-assets', 'raised', 'revenue', 'market-value', 'employees'].map(id => best(o, id)).find(Boolean);
    if (!f) return `${this.kind(o)}${o.founded ? `, since ${o.founded}` : ''}`;
    if (f.metric === 'employees') return `${up(amount(f))} employees`;
    return `${up(amount(f, 'money'))} ${f.metric === 'managed-assets' ? 'managed' : f.metric === 'raised' ? /fund/i.test(f.label || '') ? 'latest fund' : 'raised' : this.metric(f.metric).label.toLowerCase()}`;
  }

  // ---- parts
  icon(o) { return o.logo?.file ? `<img src="${esc(this.root)}logos/${esc(o.logo.file)}" alt="">` : `<i aria-hidden="true">${esc(o.name[0])}</i>`; }
  directory(spot) { return `<p class="count">${this.count(spot)} here</p><div class="rows">${spot.tenants.map(o => `<a href="${this.href(o, spot)}" data-id="${esc(o.id)}">${this.icon(o)}<span><b>${esc(o.name)}</b><small>${esc(this.line(o))}</small></span></a>`).join('')}</div>`; }
  figures(o) {
    const tidy = t => up(String(t).replace(/\s*\([^)]*\)/g, '').trim());
    const facts = [...o.facts].sort((a, b) => ORDER[this.metric(a.metric).group] - ORDER[this.metric(b.metric).group] || isLocal(a) - isLocal(b));
    const rows = facts.map(f => {
      const m = this.metric(f.metric), local = f.metric === 'employees' && isLocal(f), place = local && f.scopeLevel !== 'site' && f.scope.length < 22;
      const note = [/^whole organization$/i.test(f.scope) || place ? '' : tidy(f.scope), /undated|current/i.test(f.asOf) ? '' : tidy(f.asOf), f.status === 'single-source' ? 'one source' : ''].filter(Boolean).join(', ');
      return [f.label || (local ? place ? `Employees in ${f.scope}` : 'Employees here' : m.label), up(amount(f, m.unit)), m.unit === 'year' ? '' : note];
    });
    if (o.founded && !rows.some(r => r[1] === String(o.founded))) rows.push([/^home /i.test(o.here.role) ? `${o.name} founded` : 'Founded', String(o.founded), '']);
    return rows.length ? `<dl class="stats">${rows.map(([l, v, n]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd><small>${esc(n)}</small></div>`).join('')}</dl>` : '';
  }
  near(spot) {
    const list = this.places.filter(s => s !== spot).map(s => [Math.hypot(s.center[0] - spot.center[0], s.center[1] - spot.center[1]) * 3.281, s]).sort((a, b) => a[0] - b[0]).slice(0, 6);
    const far = ft => ft < 2600 ? `${(Math.max(1, Math.round(ft / 50)) * 50).toLocaleString('en-US')} ft` : `${(ft / 5280).toFixed(1)} mi`;
    return `<section><h2>Nearby</h2><ul class="near">${list.map(([d, s]) => { const r = this.at(s); return `<li><a href="${esc(this.url(r))}"><span><b>${esc(this.title(r))}</b><small>${esc(many(s) ? this.count(s) : s.address)}</small></span><em>${far(d)}</em></a></li>`; }).join('')}</ul></section>`;
  }
  ties(o) {
    const list = this.links.filter(l => (l.from === o.id || l.to === o.id) && l.from !== l.to && l.current !== false && l.detail && link(l.source)); if (!list.length) return '';
    const row = l => {
      const id = l.from === o.id ? l.to : l.from, here = this.homes.get(id)?.[0], far = !here && this.away.get(id);
      const to = here ? { href: this.url(this.routes.get(this.names.get(id))), name: here.org.name, org: here.org } : far ? { href: `${this.root}${far.territory}/${slugify(far.name)}/`, name: `${far.name} in ${far.area}`, org: far } : null;
      // The logo repeats the "See …" link beside it, so keyboards and screen readers get only the worded one.
      return `<li>${to ? `<a class="mark" href="${esc(to.href)}" title="${esc(to.name)}" tabindex="-1" aria-hidden="true">${this.icon(to.org)}</a>` : ''}<p>${esc(l.detail)}</p><a class="from" href="${link(l.source)}" target="_blank" rel="noopener">${esc(host(l.source))}</a>${to ? `<a class="hop" href="${esc(to.href)}">See ${esc(to.name)}</a>` : ''}${l.how === 'opened page' ? '' : '<small>Seen in search results only, not double-checked</small>'}</li>`;
    };
    return `<section><h2>Connections</h2><ul class="links">${list.slice(0, 5).map(row).join('')}</ul>${list.length > 5 ? `<details><summary>${list.length - 5} more</summary><ul class="links">${list.slice(5).map(row).join('')}</ul></details>` : ''}</section>`;
  }
  company(o, spot) {
    const news = o.stories.filter(s => s.kind === 'news'), told = o.stories.filter(s => s.kind === 'fact'), by = g => o.people.filter(p => p.group === g), li = p => `<li><b>${esc(p.name)}</b><span>${esc(p.title)}</span></li>`;
    const first = news[0] ?? told[0], rest = [...news, ...told].filter(s => s !== first), board = by('board'), lead = [...by('leader'), ...by('executive')];
    const know = first ? `<section><h2>What to know</h2><p class="big">${esc(first.text)}</p>${rest.map(s => `<p>${esc(s.text)}</p>`).join('')}</section>` : '';
    const who = lead.length + board.length ? `<section><h2>Who runs it</h2>${lead.length ? `<ul class="who">${lead.map(li).join('')}</ul>` : ''}${board.length ? `<details><summary>Board, ${board.length} ${board.length === 1 ? 'person' : 'people'}</summary><ul class="who">${board.map(li).join('')}</ul></details>` : ''}</section>` : '';
    const others = this.homes.get(o.id).filter(r => r.spot.id !== spot.id), also = others.length ? `<section><h2>Other places</h2><ul class="near">${others.map(r => `<li><a href="${this.href(r.org, r.spot)}"><span><b>${esc(this.place(r.spot))}</b><small>${esc(r.org.here.role)}</small></span></a></li>`).join('')}</ul></section>` : '';
    const src = [...o.facts.map(f => [f.label || this.metric(f.metric).label, f.source]), ...by('leader').map(p => ['Leader', p.source]), ...o.stories.map(s => [s.kind === 'news' ? 'News' : 'Story', s.source]), ['Address', o.here.source]].filter(s => link(s[1]));
    const checked = [...o.facts, ...o.people].map(f => f.checked).filter(Boolean).sort().at(-1), next = many(spot) && spot.tenants[(spot.tenants.findIndex(t => t.id === o.id) + 1) % spot.tenants.length];
    return `${this.figures(o)}<div class="two">${know}${who}${this.ties(o)}${also}${this.near(spot)}</div>${src.length ? `<details class="src"><summary>Sources</summary><ul>${src.map(([t, u]) => `<li><a href="${link(u)}" target="_blank" rel="noopener">${esc(t)}</a> <span>${esc(host(u))}</span></li>`).join('')}</ul></details>` : ''}<p class="foot">${checked ? `Checked ${day(checked)}. ` : ''}Map data: Overture Maps, OpenStreetMap. Logos belong to their owners; not affiliated. Not affiliated with the City of Boston.</p>${next ? `<a class="next" href="${this.href(next, spot)}">${this.icon(next)}<span>Next in this building<b>${esc(next.name)}</b></span></a>` : ''}`;
  }
  building(spot) { return `<section><h2>Who is here</h2><div class="lobby">${spot.tenants.map(o => `<a href="${this.href(o, spot)}" data-id="${esc(o.id)}">${this.icon(o)}<span><b>${esc(o.name)}</b>${esc(this.line(o))}<small>${esc(o.here.role)}</small></span></a>`).join('')}</div></section>${this.near(spot)}<p class="foot">Map data: Overture Maps, OpenStreetMap. Logos belong to their owners; not affiliated. Not affiliated with the City of Boston.</p>`; }

  color({ org, spot }) { return org?.color ?? spot.tint; }
  say(r) { const { org, spot } = r, [a, b] = this.lines(r); return `${org && many(spot) ? `<a class="in-b" href="${this.href(null, spot)}">${esc(this.place(spot))}</a>` : ''}<h1 tabindex="-1">${esc(this.title(r))}</h1><p class="kind">${esc(a)}</p><p>${esc(b)}</p>`; }
  /** Everyone in a shared building, so moving between them is one click. */
  strip({ org, spot }) {
    if (!many(spot)) return ''; const on = id => id === (org?.id ?? '') ? ' aria-current="page"' : '';
    return `<nav aria-label="Organizations at ${esc(this.place(spot))}"><a href="${this.href(null, spot)}" data-id=""${on('')}>${TOWER}Everyone</a>${spot.tenants.map(o => `<a href="${this.href(o, spot)}" data-id="${esc(o.id)}" style="--c:${o.color}"${on(o.id)}>${this.icon(o)}${esc(o.name)}</a>`).join('')}</nav>`;
  }
  body(r) { return r.org ? this.company(r.org, r.spot) : this.building(r.spot); }
  /** The page around it. `r` is filled in for the files made at build time, and left out in the app. */
  frame(r, back = '') {
    return `<div class="bar"><a href="${esc(back)}" class="back">${ARROW}Back to the map</a><button class="share">Share</button></div><section class="hero"><div class="say">${r ? this.say(r) : ''}</div></section><div class="sheet"><div class="strip"${r && many(r.spot) ? '' : ' hidden'}>${r ? this.strip(r) : ''}</div><main class="in">${r ? this.body(r) : ''}</main></div><dialog id="card" aria-label="Link preview"></dialog>`;
  }
}
