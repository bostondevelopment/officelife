import { esc } from '../format.js';
import { Book } from './render.js';
import './pages.css';

const $ = id => document.getElementById(id);
const BEHIND = 'body>:not(#page,script,style)';

/** Opens a page over the live map and puts the map back afterwards. The map itself is the picture at the top. */
export class Pages {
  constructor(ctx) {
    Object.assign(this, ctx); this.open = null; this.covered = false; this.left = 0;
    // A page opened from a link arrives with its words already in place; the app takes it over.
    const el = this.el = $('page') ?? document.createElement('div'); if (!el.id) { el.id = 'page'; el.hidden = true; el.innerHTML = Book.prototype.frame(); document.body.append(el); }
    const q = s => el.querySelector(s); this.hero = q('.hero'); this.say = q('.say'); this.strip = q('.strip'); this.main = q('main'); this.card = q('#card'); this.back = q('.back');
    el.addEventListener('scroll', () => { const h = this.hero.offsetHeight, was = this.covered; el.classList.toggle('past', el.scrollTop > h - 130); this.covered = !!this.open && el.scrollTop > h; if (was && !this.covered) this.wake(); }, { passive: true });
    // A sign in the picture opens that organization; anything else goes back to the map.
    const at = ev => { const hit = this.city.pick(ev.clientX, ev.clientY, ...this.box()), s = this.open?.spot; return hit?.company && hit.spot === s && s.tenants.length > 1 ? hit.company : null; };
    this.hero.addEventListener('click', ev => { if (!this.open || ev.target.closest('a,button,.say')) return; const org = at(ev); if (org) this.go(this.open.book.of(org, this.open.spot)); else this.exit(); });
    this.hero.addEventListener('mousemove', ev => { if (this.open) this.hero.title = ev.target.closest('.say') ? '' : at(ev)?.name ?? 'Back to the map'; });
    q('.share').onclick = () => this.share();
    // Page links work as plain links too, so a new tab, a copied address and a page without the app all behave.
    document.addEventListener('click', ev => {
      const a = ev.target.closest?.('a[href]'); if (!a || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target) return;
      if (a === this.back) { if (this.open) { ev.preventDefault(); this.exit(); } return; }
      const to = this.match(a.href); if (to) { ev.preventDefault(); this.follow(to).then(ok => { if (!ok) location.href = a.href; }); }
    });
    addEventListener('popstate', () => this.route());
    addEventListener('keydown', ev => { if (ev.key === 'Escape' && this.open && !this.card.open) { ev.stopImmediatePropagation(); this.exit(); } }, true);
  }

  /** The city and page an address names. The city may not be on the map yet, so the page itself comes later. */
  match(href) { const u = new URL(href, location.href), m = u.origin === location.origin && u.pathname.startsWith(this.root) && /^([^/]+)\/([^/]+)\/?$/.exec(u.pathname.slice(this.root.length)); return m && this.knows(m[1]) ? { id: m[1], slug: decodeURIComponent(m[2]) } : null; }
  /** The page at an address, once its city has arrived. If something else was asked for meanwhile, that wins. */
  async find(to) { const turn = this.turn = (this.turn ?? 0) + 1, book = this.book(to.id) ?? await this.bring(to.id).catch(() => null); return turn === this.turn ? book?.find(to.slug) ?? null : undefined; }
  async follow(to) { const r = await this.find(to); if (r) this.go(r); return r !== null; }
  go(r) { if (r === this.open) return; if (r.book.url(r) !== location.pathname) history.pushState(null, '', r.book.url(r)); this.show(r); }
  exit() { const { spot } = this.open; history.pushState(null, '', this.mapUrl(spot)); this.leave(spot); }
  async start() { const to = this.match(location.href), r = to && await this.find(to); if (r) { history.replaceState(null, '', r.book.url(r)); this.show(r, true); } else if (!this.el.hidden) { this.el.hidden = true; document.body.classList.remove('paging'); } return !!r; }
  async route() { const to = this.match(location.href), r = to && await this.find(to); if (r) this.show(r); else if (!to) { this.turn = (this.turn ?? 0) + 1; if (this.open) this.leave(this.city.spots.find(s => s.id === decodeURIComponent(location.hash.slice(1))) ?? null); } }

  show(r, now = false) {
    if (r === this.open) return; const from = this.open, same = from?.spot === r.spot, el = this.el; this.open = r;
    if (!from) {
      this.kept = now || this.city.selected !== r.spot ? null : { spot: r.spot, view: this.view() }; this.enter();
      document.body.classList.add('paging'); for (const x of document.querySelectorAll(BEHIND)) x.inert = true;
      clearTimeout(this.closing); el.hidden = false; if (!now) { el.scrollTop = 0; el.classList.remove('past'); } this.covered = false;
      if (now) el.classList.add('in'); else requestAnimationFrame(() => requestAnimationFrame(() => { if (this.open) el.classList.add('in'); }));
    }
    if (this.city.selected !== r.spot) this.select(r.spot);
    this.back.href = this.mapUrl(r.spot); document.title = `${r.book.title(r)} | City of Boston Business`;
    this.city.focus = r.org && r.spot.tenants.length > 1 ? r.org.id : null; this.wake();
    if (!same) this.pose(r.spot, now ? 0 : from ? 2300 : 1500);
    const fill = () => {
      this.draw(r);
      if (from && same) { const top = this.hero.offsetHeight - 56; if (el.scrollTop > top) el.scrollTop = top; } else if (!now) el.scrollTop = 0;
      el.classList.remove('swap'); if (!now) this.say.querySelector('h1').focus({ preventScroll: true });
    };
    clearTimeout(this.swapping); if (from && !this.calm) { el.classList.add('swap'); this.swapping = setTimeout(fill, 170); } else fill();
  }

  /** Back to the map, at `spot`. In the same building the camera returns to exactly where it was. */
  leave(spot) {
    const { spot: was, org } = this.open, kept = this.kept; this.open = null; this.covered = false; this.left = performance.now(); clearTimeout(this.swapping); this.card.close();
    document.body.classList.remove('paging'); for (const x of document.querySelectorAll('[inert]')) x.inert = false;
    this.el.classList.remove('in', 'swap'); this.closing = setTimeout(() => { this.el.hidden = true; this.el.scrollTop = 0; this.say.textContent = this.strip.textContent = this.main.textContent = ''; this.strip.dataset.site = ''; }, this.calm ? 0 : 520);
    this.exited(spot, spot === was ? org : null, kept?.spot === spot ? kept.view : null);
    $('panel').querySelector('.full,.rows a')?.focus({ preventScroll: true }); this.wake();
  }

  draw(r) {
    const { org, spot } = r, many = spot.tenants.length > 1, b = r.book; this.el.style.setProperty('--c', b.color(r)); this.say.innerHTML = b.say(r); this.strip.hidden = !many;
    if (many) {
      // Built once for each building, so the row keeps its place and the marker moves.
      if (this.strip.dataset.site !== spot.id) { this.strip.dataset.site = spot.id; this.strip.innerHTML = b.strip(r); }
      for (const a of this.strip.querySelectorAll('a')) { if (a.dataset.id !== (org?.id ?? '')) { a.removeAttribute('aria-current'); continue; } a.setAttribute('aria-current', 'page'); const n = a.parentElement; n.scrollTo({ left: a.offsetLeft - n.clientWidth / 2 + a.offsetWidth / 2, behavior: this.calm ? 'auto' : 'smooth' }); }
    } else { this.strip.dataset.site = ''; this.strip.textContent = ''; }
    this.main.innerHTML = b.body(r);
    if (!org) this.light(this.main.querySelectorAll('.lobby a'), () => this.open === r);
  }
  /** Pointing at a name lights that sign above the building. */
  light(links, still) { for (const a of links) { const set = id => () => { if (!still()) return; this.city.focus = id; this.wake(); }; a.onmouseenter = a.onfocus = set(a.dataset.id); a.onmouseleave = a.onblur = set(null); } }

  share() {
    const r = this.open, b = r?.book; if (!r) return; const url = new URL(b.url(b.main(r)), location.origin).href, title = b.title(r), text = b.lines(r).join('. ');
    this.card.innerHTML = `<h2>Share ${esc(title)}</h2><figure><img alt="" width="1200" height="630" src="${esc(b.root)}share/${esc(b.city.id)}/${esc(b.main(r).slug)}.jpg"><figcaption><b>${esc(title)} | City of Boston Business</b><span>${esc(text)}</span></figcaption></figure><div class="do"><button class="go">Copy link</button>${navigator.share ? '<button class="send">Send</button>' : ''}<button class="shut">Close</button></div>`;
    const on = (s, f) => { const x = this.card.querySelector(s); if (x) x.onclick = f; };
    this.card.querySelector('img').onerror = ev => ev.target.remove();
    on('.go', async ev => { const t = ev.target; try { await navigator.clipboard.writeText(url); t.textContent = 'Link copied'; } catch { t.outerHTML = `<input readonly aria-label="Link" value="${esc(url)}">`; this.card.querySelector('input').select(); } });
    on('.send', () => navigator.share({ title, url }).catch(() => {})); on('.shut', () => this.card.close());
    this.card.showModal();
  }
}
