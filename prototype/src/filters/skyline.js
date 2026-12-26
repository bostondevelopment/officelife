// A chart drawn as a night skyline: every organization is one window, lit while it is in range.
const LAND = 10, DARK = '#26333f', WALL = '#0a1016';

const noise = i => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };

export class Skyline {
  /** `color(org)` gives a window its light, `onHover(org or null)` and `onPick(org)` report the pointer. */
  constructor(canvas, { color, onHover, onPick, calm }) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.color = color; this.calm = calm; this.cells = []; this.over = null; this.lit = 1; this.cols = [];
    const at = ev => { const b = canvas.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top; return this.cells.find(c => x >= c.x - 1 && x <= c.x + c.w + 1 && y >= c.y - 1 && y <= c.y + c.h + 1)?.o ?? null; };
    const hover = o => { if (o === this.over) return; this.over = o; canvas.style.cursor = o ? 'pointer' : ''; onHover(o); this.draw(); };
    canvas.addEventListener('pointermove', ev => hover(at(ev))); canvas.addEventListener('pointerleave', () => hover(null));
    canvas.addEventListener('click', ev => { const o = at(ev); if (o) onPick(o); });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }
  /** `inside(org)` says whether a window is lit; `from` and `to` are the handles, 0 to 1; `fresh` turns the lights on one by one. */
  set({ cols, inside, from, to, on, fresh }) {
    Object.assign(this, { cols, inside, from, to, on });
    if (fresh && !this.calm) { const start = performance.now(); cancelAnimationFrame(this.frame); const step = now => { this.lit = Math.min(1, (now - start) / 620); this.draw(); if (this.lit < 1) this.frame = requestAnimationFrame(step); }; this.lit = 0; this.frame = requestAnimationFrame(step); }
    else this.draw();
  }
  draw() {
    const { canvas, g } = this, W = canvas.clientWidth, H = canvas.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const land = W - LAND * 2, step = land / this.cols.length, wide = step - 2, most = Math.max(1, ...this.cols.map(c => c.length)), room = H - 16;
    // Wider floors when one tower would otherwise be too tall for the sky.
    let across = 2; while (across < 4 && room / Math.ceil(most / across) < 5.5) across++;
    const tall = Math.min(15, room / Math.ceil(most / across)), pane = (wide - 2) / across; this.cells = [];
    this.cols.forEach((col, i) => {
      if (!col.length) return; const x = LAND + i * step + 1, floors = Math.ceil(col.length / across), top = H - floors * tall - 3;
      g.fillStyle = WALL; g.fillRect(x, top, wide, H - top); g.fillStyle = '#34465a'; g.fillRect(x, top - 1, wide, 1);
      if (floors > 5 && i % 3 === 1) g.fillRect(x + wide / 2 - .5, top - 7, 1, 6); // a mast here and there
      col.forEach((o, k) => {
        const c = { o, x: x + 1 + (k % across) * pane + .5, y: H - (Math.floor(k / across) + 1) * tall - .5, w: pane - 1, h: tall - Math.min(2.5, 1 + tall * .1) }, lit = this.inside(o) && noise(i * 97 + k) < this.lit * 1.02;
        g.fillStyle = lit ? this.color(o) : DARK; g.fillRect(c.x, c.y, c.w, c.h); this.cells.push(c);
      });
    });
    if (this.on) for (const [t, side] of [[this.from, -1], [this.to, 1]]) {
      const x = LAND + t * land; if (side < 0 ? t <= 0 : t >= 1) continue;
      const beam = g.createLinearGradient(0, 0, 0, H); beam.addColorStop(0, 'rgba(233,239,244,0)'); beam.addColorStop(1, 'rgba(233,239,244,.85)'); g.fillStyle = beam; g.fillRect(x - .75, 0, 1.5, H);
    }
    const c = this.over && this.cells.find(c => c.o === this.over); if (c) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(c.x - 1.5, c.y - 1.5, c.w + 3, c.h + 3); }
  }
}
