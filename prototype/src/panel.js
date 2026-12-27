import { amount, day, esc, isLocal, link } from './format.js';

const GROUPS = { people: 0, jobs: 1, money: 2, scale: 3 };
const OWNED = { public: o => `Public company${o.ticker ? ` (${o.ticker})` : ''}`, private: () => 'Private company', subsidiary: o => o.owner ? `Part of ${o.owner}` : 'Part of a larger company', nonprofit: () => 'Nonprofit', government: () => 'Government' };
const origin = o => { const n = o.founders.names, who = n.length > 3 ? `${n.slice(0, 2).join(', ')} and others` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; return `Founded ${o.founded ? `${o.founded} ` : ''}by ${who}`; };
const scope = f => { const s = f.scope.replace(/^worldwide$/i, 'worldwide'); return s.length > 62 ? s.slice(0, 60).replace(/[\s,;(]+\S*$/, '') + '…' : s; };

const detail = (f, m) => m.unit === 'year' ? '' : [/^whole organization$/i.test(f.scope) ? '' : scope(f), /undated|current/i.test(f.asOf) ? '' : f.asOf].filter(Boolean).join(', ');

/** Everything about one organization, headline first; people and sources stay folded until asked for. */
export function card(o, site, { industries, metrics }) {
  const kind = id => industries.find(i => i.id === id), metric = id => metrics.find(m => m.id === id);
  const facts = [...o.facts].sort((a, b) => GROUPS[metric(a.metric).group] - GROUPS[metric(b.metric).group] || isLocal(a) - isLocal(b));
  const tiles = facts.map(f => `<div class="${GROUPS[metric(f.metric).group] === 2 ? 'wide' : ''}"><dt>${esc(f.label || metric(f.metric).label)}${f.metric === 'employees' && isLocal(f) && facts.some(g => g.metric === 'employees' && !isLocal(g)) ? ' here' : ''}</dt><dd>${esc(amount(f, metric(f.metric).unit))}</dd><small>${esc(detail(f, metric(f.metric)))}</small></div>`).join('');
  const by = g => o.people.filter(p => p.group === g), who = p => `<li><b>${esc(p.name)}</b> <span>${esc(p.title)}</span></li>`;
  const lead = by('leader').map(p => `<p class="lead"><b>${esc(p.name)}</b><span>${esc(p.title)}</span></p>`).join('');
  const news = o.stories.filter(s => s.kind === 'news').map(s => `<p class="news">${esc(s.text)}</p>`).join('');
  const story = o.stories.filter(s => s.kind === 'fact').map(s => `<p class="story">${esc(s.text)}</p>`).join('');
  const people = by('executive').length + by('board').length ? `<details><summary>Executives and board</summary>${by('executive').length ? `<h4>Executives</h4><ul>${by('executive').map(who).join('')}</ul>` : ''}${by('board').length ? `<h4>Board</h4><ul>${by('board').map(who).join('')}</ul>` : ''}</details>` : '';
  const src = [...facts.map(f => [(f.label || metric(f.metric).label) + (isLocal(f) ? ', local' : ''), f.source, f.status === 'single-source' ? 'not double-checked' : '']), ...(o.founders ? [['Founders', o.founders.source]] : []), ...by('leader').map(p => ['Leader', p.source]), ...o.stories.filter(s => s.source).map(s => [s.kind === 'news' ? 'News' : 'Story', s.source]), ['Address', o.here.source]].filter(s => link(s[1]));
  const sources = `<details><summary>Sources</summary><ul class="src">${src.map(([t, u, n]) => `<li><a href="${link(u)}" target="_blank" rel="noopener">${esc(t)}</a> <span>${esc(new URL(u).hostname.replace(/^www\./, ''))}${n ? `, ${n}` : ''}</span></li>`).join('')}</ul></details>`;
  const checked = o.facts.map(f => f.checked).sort().at(-1);
  return `<article style="--c:${o.color}">${o.logo?.file ? `<img src="logos/${esc(o.logo.file)}" alt="">` : ''}<h3>${esc(o.name)}</h3><p class="kind">${esc(o.industries.map(i => kind(i).name).join(', '))}<br>${esc(o.here.role)}${o.founders ? `<br>${esc(origin(o))}` : o.founded ? `, founded ${o.founded}` : ''}${OWNED[o.ownership] ? `<br>${esc(OWNED[o.ownership](o))}` : ''}</p><dl>${tiles}</dl>${news}${lead}${story}${people}${sources}${checked ? `<p class="date">Checked ${day(checked)}</p>` : ''}</article>`;
}
