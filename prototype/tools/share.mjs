// Makes the picture each page shows when its link is shared, photographed from the real map.
// Only new or changed places are redone. `npm run share -- --all` redoes everything; add a city id to do one city.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { books } from '../vite.config.js';
import { chrome } from './chrome.mjs';

const LOOK = 2, OUT = new URL('../public/share/', import.meta.url), LIST = new URL('made.json', OUT), args = process.argv.slice(2), all = args.includes('--all'), only = args.filter(a => !a.startsWith('--'));
const CSS = `html #page .bar,html #page .sheet,#hubPanel{display:none!important}html #page .hero{height:630px;cursor:default}html #page .say{width:640px;margin:0;padding:0 0 44px 52px;opacity:1;transform:none}html #page .say h1{font-size:72px;margin-bottom:14px}html #page .say h1.long{font-size:52px}html #page .say p{font-size:25px;line-height:1.35}html #page .in-b{font-size:25px;text-decoration:none!important}html #page .hero::after{height:90px}
html #page::before{content:"City of Boston Business";position:fixed;left:52px;top:40px;z-index:9;font-size:27px;font-weight:800;line-height:1}
.cover>:not(#map,#page){display:none!important}.cover .maplibregl-control-container{display:none}`;

const made = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {}, jobs = [], keep = new Set();
for (const b of books('/')) {
  mkdirSync(new URL(`${b.city.id}/`, OUT), { recursive: true });
  const add = (file, words) => { keep.add(file); const mark = createHash('sha1').update(JSON.stringify([LOOK, words])).digest('hex').slice(0, 12); if ((!only.length || only.includes(b.city.id)) && (all || made[file] !== mark || !existsSync(new URL(file, OUT)))) jobs.push({ city: b.city.id, name: b.city.name, file, mark, slug: words.slug }); };
  for (const r of b.routes.values()) if (b.main(r) === r) add(`${b.city.id}/${r.slug}.jpg`, { slug: r.slug, title: b.title(r), lines: b.lines(r), signs: r.spot.tenants.map(o => [o.id, o.logo]), shape: r.spot.volumes, lots: r.spot.lots });
  add(`${b.city.id}.jpg`, { city: b.city.name });
}
// Pictures of places that have left the map.
if (!only.length) for (const f of Object.keys(made)) if (!keep.has(f)) { rmSync(new URL(f, OUT), { force: true }); delete made[f]; }
if (!jobs.length) console.log('Every share image is up to date.');
else {
  const server = await createServer({ configFile: new URL('../vite.config.js', import.meta.url).pathname, root: new URL('..', import.meta.url).pathname, server: { port: 5191, hmr: false, watch: null }, logLevel: 'error', cacheDir: 'node_modules/.vite-share' }); await server.listen(); const site = server.resolvedUrls.local[0], t0 = Date.now(); let done = 0; const bad = [];
  const worker = async () => {
    const c = await chrome(1200, 630, { calm: true }); let city = null; await c.css(CSS);
    try {
      for (let j; (j = jobs.shift());) {
        if (city !== j.city) { city = j.city; await c.go(`${site}${city}/`); if (!await c.until('document.body.classList.contains("ready") && !!window.app?.pages')) throw new Error(`${city} did not load`); await c.run(`new Promise(r=>setTimeout(r,900)).then(()=>{const b=document.getElementById('trainBtn');if(b.getAttribute('aria-pressed')==='true')b.click()})`); }
        const ok = await c.run(`(async()=>{const {pages,map,city}=app,idle=async()=>{let at=performance.now();const t0=at,on=()=>{at=performance.now()};map.on('render',on);map.triggerRepaint();let ok=false;while(performance.now()-t0<6000&&!ok){await new Promise(r=>setTimeout(r,40));ok=performance.now()-at>200&&map.loaded()&&city.signs.every(q=>q.l.mesh.visible===false||q.l.mesh.material[0].map?.image)}map.off('render',on);return ok};
          ${j.slug ? `document.body.classList.remove('cover');pages.show(pages.book(${JSON.stringify(j.city)}).find(${JSON.stringify(j.slug)}),!pages.open);const h=document.querySelector('.say h1');h.classList.toggle('long',h.textContent.length>26);` : `if(pages.open)pages.leave(null);document.body.classList.add('cover');document.getElementById('page').hidden=true;await new Promise(r=>setTimeout(r,50));const p=document.getElementById('page');p.hidden=false;p.classList.add('in');p.querySelector('.say').innerHTML='<h1></h1><p>Who works where</p>';p.querySelector('h1').textContent=${JSON.stringify(j.name)};`}
          await document.fonts.ready;const a=await idle();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return a})()`);
        if (!ok) bad.push(j.file); writeFileSync(new URL(j.file, OUT), await c.shot(78)); made[j.file] = j.mark; if (!(++done % 50)) console.log(`${done} made, ${jobs.length} to go`);
      }
      if (c.errors.length) console.log([...new Set(c.errors)].slice(0, 5).join('\n'));
    } finally { await c.close(); }
  };
  try { await Promise.all([worker(), worker()]); } finally { writeFileSync(LIST, `${JSON.stringify(Object.fromEntries(Object.entries(made).sort()), null, 0).replaceAll('","', '",\n"')}\n`); await server.close(); }
  console.log(`${done} share images made in ${Math.round((Date.now() - t0) / 1000)} seconds${bad.length ? `. Slow to settle, worth a look: ${bad.join(', ')}` : ''}`);
}
