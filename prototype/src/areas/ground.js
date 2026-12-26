// Which area draws a building, and where the mapped land ends. Plain numbers only: this runs in a background worker.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const FADE = 950, KEEP = 60, SEAM = 120, STEPS = [KEEP, 200, 350, 500, 650, 800, FADE];
const WAYS = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
export const inside = ([x0, y0, x1, y1], x, y, grow = 0) => x > x0 - grow && x < x1 + grow && y > y0 - grow && y < y1 + grow;
const gap = ([x0, y0, x1, y1], x, y) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));

/** 1 well inside the mapped land, falling to 0 where it ends. Neighbouring areas count as land, so there is no seam between them. */
export function edge(rects, me, x, y) {
  const [x0, y0, x1, y1] = rects[me]; if (Math.min(x - x0, x1 - x, y - y0, y1 - y) >= FADE) return 1;
  let far = FADE;
  for (const [dx, dy] of WAYS) for (const d of STEPS) { if (d >= far) break; if (!rects.some((r, i) => inside(r, x + dx * d, y + dy * d, i === me ? 0 : SEAM))) { far = d; break; } }
  return smooth(KEEP, FADE, far);
}

/** Two areas can both hold a building near their border. The first area that contains it draws it, or the nearest when none does. */
export function owner(rects, x, y) {
  let best = 0, near = Infinity;
  for (let i = 0; i < rects.length; i++) { const d = gap(rects[i], x, y); if (d === 0) return i; if (d < near) { near = d; best = i; } }
  return best;
}

export function holds(ring, x, y) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, ay] = ring[i], [bx, by] = ring[j]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit; }
  return hit;
}

/** An area's background: its own buildings, faded where the land ends, without any that a neighbour shows as an organization's place. */
export function background(volumes, { rects, me, taken = [] }) {
  const out = [];
  for (const v of volumes) {
    const r = v[2][0]; if (!r?.length) continue; let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } x /= r.length; y /= r.length;
    if (rects.length > 1 && owner(rects, x, y) !== me || taken.some(p => Math.abs(p[0] - x) < 400 && Math.abs(p[1] - y) < 400 && holds(r, ...p))) continue;
    v[3] ??= 0; v[4] = edge(rects, me, x, y); out.push(v);
  }
  return out;
}
