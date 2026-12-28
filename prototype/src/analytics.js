// Google Analytics. It only loads on the live site, so local work never shows up in the numbers;
// everywhere else events still queue in window.dataLayer, where they can be read while testing.
const ID = 'G-7KYWRMTN17', LIVE = ['cityofboston.business', 'www.cityofboston.business', 'bostondevelopment.github.io'].includes(location.hostname);

window.dataLayer = window.dataLayer || [];
function gtag() { window.dataLayer.push(arguments); }

/** Nothing that looks like an email address or a long number is ever sent. */
const clean = (s, max = 100) => String(s ?? '').replace(/\S+@\S+/g, '(removed)').replace(/\d[\d\s().-]{6,}\d/g, '(removed)').replace(/\s+/g, ' ').trim().slice(0, max);

export function track(name, params = {}) {
  gtag('event', name, Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'string' ? clean(v) : v])));
}

gtag('js', new Date());
gtag('config', ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
if (LIVE) document.head.append(Object.assign(document.createElement('script'), { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${ID}` }));

// ---- pages. The app rewrites its own address as you pan and filter, so only a new page or tour stop counts.
const stopOf = () => new URLSearchParams(location.search).get('tour');
const keyOf = () => `${location.pathname}|${stopOf() ?? ''}`;
let last = null, from = document.referrer, timer = 0;
function view() {
  const key = keyOf(); if (last?.key === key) return;
  const stop = stopOf(), url = last ? location.origin + location.pathname + (stop ? `?tour=${encodeURIComponent(stop)}` : '') : location.href; // the first keeps its campaign tags
  if (last) from = last.url;
  last = { key, url };
  gtag('set', { page_location: url, page_referrer: from, page_title: stop ? `${document.title} | Tour: ${stop}` : document.title });
  track('page_view');
}
view();
for (const name of ['pushState', 'replaceState']) {
  const real = history[name].bind(history);
  history[name] = (...a) => { real(...a); clearTimeout(timer); timer = setTimeout(view, 500); }; // after the title has caught up
}
addEventListener('popstate', () => { clearTimeout(timer); timer = setTimeout(view, 500); });

// ---- every button and link, shares included
const AREAS = '#tour,#filters,#find,#chips,#tags,#modes,#panel,#hubPanel,#list,#linkMore,#page,#dock,#top,dialog';
const nameOf = el => el.getAttribute('aria-label') || el.querySelector('b,h3,strong')?.textContent || el.textContent || el.title || el.id;
const areaOf = el => { const a = el.closest(AREAS); return a ? a.id || a.tagName.toLowerCase() : 'page'; };
document.addEventListener('click', ev => {
  const el = ev.target.closest?.('button,a[href],summary,[role=option],[role=tab],[role=switch]'); if (!el) return;
  const button = el.matches('[role=option]') ? el.querySelector('b')?.textContent ?? el.textContent : nameOf(el);
  track('ui_click', { button: clean(button), area: areaOf(el) });
  if (el.matches('.share')) track('share', { method: 'opened', item_id: location.pathname });
  else if (el.closest('dialog') && el.matches('.go,.send,a[href]')) track('share', { method: el.matches('.go') ? 'copy_link' : el.matches('.send') ? 'device_share' : nameOf(el), item_id: location.pathname });
}, true);
document.addEventListener('change', ev => {
  const el = ev.target; if (el.tagName !== 'SELECT') return;
  track('ui_choose', { button: el.id, area: areaOf(el), choice: el.selectedOptions[0]?.textContent });
}, true);

// ---- what people search for, once they stop typing
let typing = 0, searched = '';
document.addEventListener('input', ev => {
  const el = ev.target; if (!el.closest?.('#find')) return;
  clearTimeout(typing);
  typing = setTimeout(() => {
    const term = clean(el.value).toLowerCase(); if (term.length < 2 || term === searched) return;
    searched = term;
    track('search', { search_term: term, results: document.querySelector('.find-row') ? 'some' : 'none' });
  }, 1200);
}, true);

// ---- what people filter for
let chosen = new Map(), settling = 0;
/** `params` is the filters as the address bar writes them; `quiet` is asked once they settle, so the tour's own settings are not counted. */
export function filtered(params, quiet) {
  clearTimeout(settling);
  settling = setTimeout(() => {
    const now = new Map(params);
    if (!quiet()) {
      for (const [k, v] of now) if (chosen.get(k) !== v) track('filter', { filter_name: k, filter_value: v });
      if (!now.size && chosen.size) track('filter', { filter_name: 'clear', filter_value: 'all' });
    }
    chosen = now;
  }, 1000);
}
