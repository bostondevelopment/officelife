import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { esc } from './src/format.js';
import { Book, enrich, placesOf } from './src/pages/render.js';

// The public address. Change it here (or set SITE_URL) if the site moves; links people share are built from it.
const SITE = (process.env.SITE_URL ?? 'https://cityofboston.business/').replace(/\/*$/, '/');
const at = p => fileURLToPath(new URL(p, import.meta.url)), json = p => JSON.parse(readFileSync(at(p), 'utf8'));

/** Every city's pages, from the same data and words the app uses. */
export function books(root) {
  const index = json('public/atlas/index.json'), links = json('src/connections/data.json').links, profiles = json('src/filters/profiles.json'), whole = json('public/atlas/map.json');
  const cities = index.territories.map(city => ({ city, orgs: enrich(json(`public/atlas/${city.id}/orgs.json`), profiles), sites: json(`public/atlas/${city.id}/sites.json`) }));
  return cities.map(({ city, orgs, sites }) => {
    const mine = new Set(orgs.map(o => o.id)), away = new Map(whole.orgs.filter(o => !mine.has(o.id)).map(o => { const id = whole.sites[o.presences[0].site].area; return [o.id, { ...o, territory: id, area: index.territories.find(t => t.id === id).name }]; }));
    return new Book({ city, places: placesOf(sites, orgs, index.industries), index, links, away, root });
  });
}

/** Writes a real file for every organization and shared building, so links open anywhere, show a picture when shared, and can be found by search. */
function pages() {
  return {
    name: 'officelife-pages', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const root = new URL(SITE).pathname, shell = bundle['index.html'].source, all = books(root), shared = new Set(readdirSync(at('public/share'), { recursive: true }).map(f => String(f).replaceAll('\\', '/'))), urls = [], put = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
      const make = ({ title, about, url, canonical = url, image, body = '', more = '' }) => {
        const pic = shared.has(image) ? `<meta property="og:image" content="${SITE}share/${image}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n` : '', short = about.length > 200 ? `${about.slice(0, 197).replace(/\s+\S*$/, '')}…` : about;
        const head = `<title>${esc(title)}</title>\n<meta name="description" content="${esc(short)}">\n<link rel="canonical" href="${SITE}${canonical}">\n<meta property="og:type" content="website">\n<meta property="og:site_name" content="City of Boston Business">\n<meta property="og:title" content="${esc(title)}">\n<meta property="og:description" content="${esc(short)}">\n<meta property="og:url" content="${SITE}${canonical}">\n${pic}`;
        return shell.replace(/<meta name="description"[^>]*>\n/, '').replace(/<title>[^<]*<\/title>\n?/, () => head).replace('<head>', `<head>\n<base href="${root}">`).replace('<body>', () => `<body${body ? ' class="paging"' : ''}>`).replace('</body>', () => `${body}${more}</body>`);
      };
      const list = b => `<noscript><h2>${esc(b.city.name)}</h2><ul>${[...b.routes.values()].map(r => `<li><a href="${b.url(r)}">${esc(b.title(r))}</a></li>`).join('')}</ul></noscript>`;
      for (const b of all) {
        const city = b.city, back = `${root}${city === all[0].city ? '' : `?territory=${city.id}`}`;
        for (const r of b.routes.values()) {
          const file = `${city.id}/${r.slug}/`, main = b.main(r), canonical = `${city.id}/${main.slug}/`; if (main === r) urls.push(file);
          const html = make({ title: `${b.title(r)} | City of Boston Business`, about: b.about(r), url: file, canonical, image: `${city.id}/${main.slug}.jpg`, body: `<div id="page" class="in" style="--c:${b.color(r)}">${b.frame(r, `${back}#${r.spot.id}`)}</div>\n` });
          put(`${file}index.html`, html); for (const [old, slug] of b.alias) if (slug === r.slug) put(`${city.id}/${old}/index.html`, html);
        }
        urls.push(`${city.id}/`); put(`${city.id}/index.html`, make({ title: `City of Boston Business: ${city.name}`, about: `A 3D night map of ${city.name}: who works where, and how they are connected.`, url: `${city.id}/`, image: `${city.id}.jpg`, more: list(b) }));
      }
      const home = all[0].city; bundle['index.html'].source = make({ title: `City of Boston Business: ${home.name}`, about: 'A 3D night map of who works where, and how they are connected.', url: '', image: `${home.id}.jpg`, more: `<noscript>${all.map(b => `<p><a href="${root}${b.city.id}/">${esc(b.city.name)}</a></p>`).join('')}</noscript>` });
      put('404.html', make({ title: 'City of Boston Business', about: 'A 3D night map of who works where.', url: '' }).replace('</title>', '</title>\n<meta name="robots" content="noindex">'));
      put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...urls].map(u => `<url><loc>${SITE}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
      const none = all.flatMap(b => [...b.routes.values()].filter(r => b.main(r) === r && !shared.has(`${b.city.id}/${r.slug}.jpg`))).length;
      this.info?.(`${urls.length} pages${none ? `, ${none} without a share image: run npm run share` : ''}`); console.log(`pages: ${urls.length} in the sitemap${none ? `, ${none} without a share image (npm run share)` : ''}`);
    },
  };
}

export default ({ command }) => ({ base: command === 'build' ? new URL(SITE).pathname : '/', plugins: [pages()] });
