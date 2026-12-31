// Checks the built site: every page in every city, then the whole journey in a real browser. Run `npm run build` first.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { books } from '../vite.config.js';
import { chrome, wait } from './chrome.mjs';

const DIST = process.env.DIST ?? fileURLToPath(new URL('../dist', import.meta.url)), home = readFileSync(join(DIST, 'index.html'), 'utf8'), ROOT = home.match(/<base href="([^"]+)"/)[1], fails = [], seen = [];
const ok = (name, pass, note = '') => { seen.push(name); if (!pass) { fails.push(`${name}${note ? `: ${note}` : ''}`); console.log(`FAIL  ${name} ${note}`); } };
const file = path => join(DIST, decodeURIComponent(path.slice(ROOT.length)), path.endsWith('/') ? 'index.html' : ''), sound = s => !/undefined|NaN|\bnull\b|\[object/.test(s.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' '));

// ---- every page as a file
const all = books(ROOT); let pages = 0, links = 0; const titles = new Map();
for (const b of all) for (const r of b.routes.values()) {
  const url = b.url(r), at = file(url), name = url.slice(ROOT.length); pages++; if (!existsSync(at)) { ok(`${name} exists`, false); continue; }
  const html = readFileSync(at, 'utf8'), body = html.slice(html.indexOf('<div id="page"')), pic = html.match(/og:image" content="[^"]*?\/share\/([^"]+)"/)?.[1];
  ok(`${name} reads cleanly`, sound(body)); ok(`${name} has a heading`, /<h1 tabindex="-1">[^<]+<\/h1>/.test(body)); ok(`${name} has a description`, /name="description" content="[^"]{20,}"/.test(html));
  ok(`${name} has a share image`, pic && existsSync(join(DIST, 'share', pic)) && statSync(join(DIST, 'share', pic)).size > 9000, pic ?? 'none');
  // A shared building never passes a tenant's figures or connections off as its own.
  if (!r.org) ok(`${name} is only a directory`, !/class="(stats|links|who)"/.test(body)); else for (const l of b.links) if (body.includes(l.detail?.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)) && l.from !== r.org.id && l.to !== r.org.id) ok(`${name} shows only its own connections`, b.links.some(k => k.detail === l.detail && (k.from === r.org.id || k.to === r.org.id)), l.detail);
  for (const m of body.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) { links++; if (!existsSync(file(m[1]))) ok(`${name} link`, false, m[1]); }
  if (b.main(r) === r) { const t = html.match(/<title>([^<]+)/)[1], k = `${b.city.id} ${t}`; ok(`${name} has its own title`, !titles.has(k), `${t}, also ${titles.get(k)}`); titles.set(k, name); }
}
console.log(`${all.length} cities, ${pages} pages, ${links} links read`);

// ---- page styles stay on the pages, never on the map's own menus
const css = readFileSync(fileURLToPath(new URL('../src/pages/pages.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const loose = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(x => !x.startsWith('@')).flatMap(x => x.split(/,(?![^(]*\))/)).filter(x => !/^\s*(#page|#panel|#card|\.paging|\.chosen #page)/.test(x));
ok('page styles stay on the pages', !loose.length, loose.slice(0, 5).join(' | '));

// ---- the journey, in every city, on a computer and a phone
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer((q, s) => { const p = new URL(q.url, 'http://x').pathname, f = p.startsWith(ROOT) ? file(p) : ''; const good = f.startsWith(DIST) && existsSync(f) && statSync(f).isFile(), out = good ? f : join(DIST, '404.html'); s.writeHead(good ? 200 : 404, { 'content-type': TYPES[extname(out)] ?? 'application/octet-stream' }); s.end(readFileSync(out)); }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
const SITE = `http://127.0.0.1:${server.address().port}`;
const text = s => `document.querySelector(${JSON.stringify(s)})?.textContent`, press = s => `document.querySelector(${JSON.stringify(s)}).click()`, ready = 'document.body.classList.contains("ready")', gone = 'document.querySelector("#page").hidden';

async function journey(b, phone) {
  const who = `${b.city.name}, ${phone ? 'phone' : 'computer'}`, c = await chrome(phone ? 390 : 1280, phone ? 844 : 800, { phone }), t = (n, pass, note) => ok(`${who}: ${n}`, pass, note), map = `${SITE}${ROOT}?territory=${b.city.id}`;
  const fits = () => c.run('document.documentElement.scrollWidth<=innerWidth&&document.querySelector("#page").scrollWidth<=innerWidth'), heading = async (n, h) => t(n, await c.until(`${text('#page h1')}===${JSON.stringify(h)}`, 4000), await c.run(text('#page h1')));
  try {
    const shared = [...b.routes.values()].filter(r => !r.org).sort((x, y) => y.spot.tenants.length - x.spot.tenants.length)[0], solo = [...b.routes.values()].find(r => r.org && r.spot.tenants.length === 1 && b.main(r) === r), other = [...b.routes.values()].findLast(r => r.org && r.spot.tenants.length === 1 && r.spot !== solo.spot && b.main(r) === r && b.homes.get(r.org.id).length === 1); // one place only, so Nearby always leads to another name
    // Map to page and back.
    await c.go(`${map}#${solo.spot.id}`); t('map opens', await c.until(ready)); await wait(3000);
    t('panel offers the page', await c.run(`document.querySelector('#panel .full').getAttribute('href')`) === b.url(solo)); const view = await c.run('document.querySelector("#map canvas").width');
    await c.run(press('#panel .full')); await heading('page opens', b.title(solo)); t('page has its own address', await c.run('location.pathname') === b.url(solo)); t('no sideways scroll', await fits()); await wait(1700);
    await c.run('history.back()'); t('browser Back returns to the map', await c.until(gone, 3000)); t('panel is still open', await c.run('!document.querySelector("#panel").hidden')); t('address returns', (await c.run('location.hash')) === `#${solo.spot.id}`); t('map is whole', view === await c.run('document.querySelector("#map canvas").width') && await c.run('!document.querySelector("[inert]")'));
    // A shared building asks first, then each organization has its own page.
    if (shared) {
      const [one, two] = shared.spot.tenants; await c.run(`location.hash=${JSON.stringify(shared.spot.id)}`); t('shared building lists everyone', await c.until(`document.querySelectorAll('#panel .rows a').length===${shared.spot.tenants.length}`, 3000)); t('and picks nobody', await c.run('!document.querySelector("#panel article")')); await wait(2800);
      await c.run(press(`#panel .rows a[data-id="${two.id}"]`)); await heading('choosing one opens its page', two.name); await wait(1700); await c.run(press(`.strip a[data-id="${one.id}"]`)); await heading('switching stays in the building', one.name); t('one name is marked', await c.run(`[...document.querySelectorAll('.strip [aria-current]')].map(a=>a.dataset.id).join()`) === one.id);
      await c.run(press('.in-b')); await heading('building page opens', b.title(shared)); await c.run('history.back()'); await heading('Back steps through', one.name); t('no sideways scroll in a shared building', await fits());
      await c.run(press('.back')); t('back to the map', await c.until(gone, 3000)); t('its card is open', await c.run(text('#panel article h3')) === one.name);
    }
    // Straight from a shared link, then on to a neighbour and home.
    await c.go(`${SITE}${b.url(other)}`); t('a shared link shows its words at once', await c.until(`${text('#page h1')}===${JSON.stringify(b.title(other))}`, 4000)); t('and the map arrives behind it', await c.until(ready)); await wait(400);
    await c.run(press('#page .near a')); t('Nearby moves on', await c.until(`!!${text('#page h1')}&&${text('#page h1')}!==${JSON.stringify(b.title(other))}`, 3000)); await wait(300);
    await c.run(press('.share')); t('Share opens with its picture', await c.until('document.querySelector("#card").open&&document.querySelector("#card img")?.naturalWidth===1200', 4000)); await c.run(press('#card .shut')); await c.run(press('.back')); t('home from a shared link', await c.until(gone, 3000));
    t('city is right', await c.run('document.title') === `City of Boston Business: ${b.city.name}`); t('no errors', !c.errors.length, [...new Set(c.errors)].slice(0, 3).join(' | '));
  } catch (e) { t('finished', false, e.message); } finally { await c.close(); }
}

// ---- one map: search, the way from city to city, saved views and the view from far out
async function whole(phone) {
  const who = `One map, ${phone ? 'phone' : 'computer'}`, c = await chrome(phone ? 390 : 1280, phone ? 844 : 800, { phone }), t = (n, pass, note) => ok(`${who}: ${n}`, pass, note), box = 'document.querySelector("#find input").value';
  const search = (words, name) => c.run(`(()=>{const i=document.querySelector('#find input');i.focus();i.value=${JSON.stringify(words)};i.dispatchEvent(new Event('input',{bubbles:true}));const r=[...document.querySelectorAll('.find-row')].find(r=>r.querySelector('span').textContent.startsWith(${JSON.stringify(name)}));r?.click();return !!r})()`);
  try {
    const [a, b] = all.map(x => x.city), org = [...all[1].routes.values()].find(r => r.org && r.spot.tenants.length === 1);
    await c.go(SITE + ROOT); t('opens', await c.until(ready)); t('on the story', await c.until("!document.getElementById('tour').hidden", 4000)); await c.run("document.getElementById('tourEnd').click()"); await c.run('window.stayed=true');
    t('the first city is named', await c.until(`${box}===${JSON.stringify(a.name)}`, 4000)); t('search finds a city', await search(b.name, b.name)); t('and flies there', await c.until(`${box}===${JSON.stringify(b.name)}&&document.title===${JSON.stringify(`City of Boston Business: ${b.name}`)}`, 12000));
    t('search finds an organization', await search(org.org.name, org.org.name)); t('and opens its card', await c.until(`${text('#panel article h3')}===${JSON.stringify(org.org.name)}`, 9000)); t('without loading a new page', await c.run('window.stayed===true')); t('no sideways scroll', await c.run('document.documentElement.scrollWidth<=innerWidth'));
    await c.go('about:blank'); await c.go(`${SITE}${ROOT}?at=42.36000,-71.09000,10.50,0,0`); t('a saved view opens', await c.until(ready)); await wait(800);
    t('far out, every city is a light', await c.run('document.querySelectorAll("#overview button").length') === all.length && await c.run('getComputedStyle(document.querySelector("#overview")).visibility') === 'visible');
    await c.run(`[...document.querySelectorAll('#overview button')].find(x=>x.textContent.startsWith(${JSON.stringify(b.name)})).click()`); t('and a light leads in', await c.until(`document.title===${JSON.stringify(`City of Boston Business: ${b.name}`)}&&getComputedStyle(document.querySelector("#overview")).visibility==='hidden'`, 12000));
    t('no errors', !c.errors.length, [...new Set(c.errors)].slice(0, 3).join(' | '));
  } catch (e) { t('finished', false, e.message); } finally { await c.close(); }
}
if (all.length > 1) await Promise.all([whole(false), whole(true)]);
for (const phone of [false, true]) for (let i = 0; i < all.length; i += 2) await Promise.all(all.slice(i, i + 2).map(b => journey(b, phone)));
server.close();
console.log(`${seen.length} checks, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
