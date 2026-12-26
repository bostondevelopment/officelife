import './overview.css';

/** Map zoom: fully shown at or below `in`, gone at or above `out`. */
export const FADE = { in: 11.3, out: 12.3 };

const HIT = 44, BELOW = 11, CLEAR = 8, SLOP = 5;
const n = x => x.toLocaleString('en-US'), said = x => `${n(x)} organization${x === 1 ? '' : 's'}`;
const hits = (a, b, gap) => a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;

/** Each covered city as a warm glow with its name, while the map is too far out for buildings. */
export class Overview {
  constructor({ map, areas, onPick }) {
    this.map = map; this.off = false; this.shown = 0; this.key = ''; this.dirty = true;
    const box = this.box = document.createElement('div'); box.id = 'overview'; document.getElementById('map').after(box);
    // Biggest first: they get their label first, sit on top, and come first for the keyboard.
    this.list = [...areas].sort((a, b) => b.organizations - a.organizations || a.name.localeCompare(b.name)).map((area, i, all) => {
      const el = document.createElement('button'), glow = document.createElement('i'), tag = document.createElement('span'), name = document.createElement('b'), note = document.createElement('small');
      el.type = 'button'; el.style.zIndex = all.length - i; name.textContent = area.name; tag.append(name, note); el.append(glow, tag); box.append(el);
      const spot = { area, el, glow, tag, name, note, label: 0, on: null };
      this.say(spot, null);
      let down = null;
      el.addEventListener('pointerdown', ev => { down = [ev.clientX, ev.clientY]; });
      el.addEventListener('click', ev => { const moved = ev.detail && down && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > SLOP; down = null; if (!moved) onPick(area.id); });
      return spot;
    });
    this.forward();
    document.fonts.addEventListener('loadingdone', () => this.redo()); document.fonts.ready.then(() => this.redo());
  }

  /** The buttons sit over the map, not in it, so wheels, drags and pinches that start on one are handed on. */
  forward() {
    const to = () => this.map.getCanvas(), box = this.box;
    box.addEventListener('wheel', ev => { ev.preventDefault(); to().dispatchEvent(new WheelEvent('wheel', ev)); }, { passive: false });
    // The release too: the button travels with the map under the pointer, and the map only ends a drag it hears the end of.
    for (const type of ['mousedown', 'mouseup']) box.addEventListener(type, ev => { ev.preventDefault(); to().dispatchEvent(new MouseEvent(type, ev)); });
    box.addEventListener('contextmenu', ev => ev.preventDefault());
    // MapLibre ignores touches whose target is outside the map, so each one is made again as the canvas's own.
    const touch = ev => {
      const target = to(), again = list => Array.from(list, t => new Touch({ identifier: t.identifier, target, clientX: t.clientX, clientY: t.clientY, pageX: t.pageX, pageY: t.pageY, screenX: t.screenX, screenY: t.screenY }));
      target.dispatchEvent(new TouchEvent(ev.type, { bubbles: true, cancelable: true, touches: again(ev.touches), targetTouches: again(ev.targetTouches), changedTouches: again(ev.changedTouches) }));
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) box.addEventListener(type, touch, { passive: true });
  }

  say(s, passing) {
    const { area } = s, some = passing ? passing.get(area.id) ?? 0 : null;
    s.note.textContent = passing ? `${n(some)} of ${n(area.organizations)}` : said(area.organizations);
    s.el.setAttribute('aria-label', `${area.name}, ${passing ? `${n(some)} of ${said(area.organizations)}` : said(area.organizations)}. Fly there`);
    s.el.classList.toggle('none', some === 0);
  }
  /** Map(areaId -> number) while filters are on, or null. */
  count(passing) { for (const s of this.list) this.say(s, passing); this.redo(); }
  hide(on) { this.off = on; this.redo(); }
  redo() { this.dirty = true; this.step(); }

  step() {
    const map = this.map, zoom = map.getZoom(), t = this.off ? 0 : Math.min(1, Math.max(0, (FADE.out - zoom) / (FADE.out - FADE.in)));
    if (t < .02) { if (this.shown) { this.shown = 0; this.key = ''; this.box.style.visibility = 'hidden'; this.box.style.opacity = 0; } return; }
    const W = this.box.clientWidth, H = this.box.clientHeight, c = map.getCenter(), pitch = map.getPitch();
    const key = `${zoom} ${c.lng} ${c.lat} ${pitch} ${map.getBearing()} ${W} ${H}`;
    if (key === this.key && !this.dirty) return;
    if (this.dirty || W !== this.width) { this.width = W; for (const s of this.list) s.size = [s.name.offsetWidth, s.name.offsetHeight, s.note.offsetWidth, s.note.offsetHeight]; }
    this.key = key; this.dirty = false;
    if (t !== this.shown) { this.shown = t; this.box.style.opacity = t.toFixed(3); this.box.style.visibility = 'visible'; }
    const grow = Math.min(1.45, Math.max(.6, .8 + (zoom - 9) * .17)) * (W <= 720 ? .72 : 1), flat = Math.max(.5, Math.cos(pitch * Math.PI / 180)), placed = [];
    for (const s of this.list) {
      const p = map.project(s.area.at);
      let on = p.x > -HIT / 2 && p.x < W + HIT / 2 && p.y > -HIT / 2 && p.y < H + HIT / 2;
      // A point behind the camera or past the horizon still gets screen coordinates; they do not lead back to it.
      if (on && pitch > 1) { const q = map.unproject(p); on = Math.abs(q.lng - s.area.at[0]) < .002 && Math.abs(q.lat - s.area.at[1]) < .002; }
      if (on !== s.on) { s.on = on; s.el.style.visibility = on ? '' : 'hidden'; }
      if (!on) { s.label = 0; continue; }
      const move = `translate3d(${(p.x - HIT / 2).toFixed(1)}px,${(p.y - HIT / 2).toFixed(1)}px,0)`, scale = (34 + 8.5 * Math.sqrt(s.area.organizations)) * grow / 100, shine = `scale(${scale.toFixed(3)},${(scale * flat).toFixed(3)})`;
      if (move !== s.move) s.el.style.transform = s.move = move;
      if (shine !== s.shine) s.glow.style.transform = s.shine = shine;
      // Name and count, else the name alone, else only the glow. A label already up stays until it truly touches another.
      const [nw, nh, cw, ch] = s.size, y = p.y + BELOW, rect = (w, h) => [p.x - w / 2, y, p.x + w / 2, y + h], free = (r, level) => !placed.some(o => hits(r, o, s.label >= level ? 0 : CLEAR));
      let level = 0, r = rect(Math.max(nw, cw), nh + ch);
      if (free(r, 2)) level = 2; else if (free(r = rect(nw, nh), 1)) level = 1;
      if (level) placed.push(r);
      s.label = level; if (level !== s.drawn) s.el.dataset.label = s.drawn = level;
    }
  }
}
