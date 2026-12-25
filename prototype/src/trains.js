import * as THREE from 'three';

const CARS = 4;

/** Live subway trains. Positions come straight from the transit agency to the browser every 12 seconds. */
export class Trains {
  constructor(scene, lines, transit) {
    this.transit = transit; this.toLocal = p => scene.toLocal(p); this.trains = new Map(); this.count = 0; this.on = false;
    this.lines = Object.fromEntries(lines.map(l => [l.route, { color: new THREE.Color(l.color), paths: l.paths.map(p => measured(p.map(([lng, lat]) => scene.toLocal({ lng, lat })))) }]));
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0, .5);
    this.mesh = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true }), 1200);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.scene.add(this.mesh);
  }

  async load() {
    const q = new URLSearchParams({ 'filter[route]': Object.keys(this.lines).join(','), 'fields[vehicle]': 'latitude,longitude' });
    const r = await fetch(`${this.transit.url}/vehicles?${q}`, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error(`Trains: ${r.status}`);
    const seen = new Set();
    for (const v of (await r.json()).data) {
      const line = this.lines[v.relationships.route.data.id], { latitude: lat, longitude: lng } = v.attributes;
      if (!line || lat == null || lng == null) continue;
      const at = this.toLocal({ lng, lat }); let hit = null;
      for (const path of line.paths) { const h = nearest(path, at); if (!hit || h.gap < hit.gap) hit = { ...h, path }; }
      if (hit.gap > 180) continue;
      seen.add(v.id); const t = this.trains.get(v.id);
      // A jump to another branch or a long gap starts fresh instead of sliding across the city.
      if (t && t.path === hit.path && Math.abs(t.goal - hit.s) < 2500) t.goal = hit.s; else this.trains.set(v.id, { path: hit.path, color: line.color, s: hit.s, goal: hit.s, way: 1, show: 0 });
    }
    for (const id of this.trains.keys()) if (!seen.has(id)) this.trains.delete(id);
    this.count = seen.size;
  }

  /** Returns true while trains are moving. */
  step(dt, px, dim) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), P = new THREE.Vector3(), S = new THREE.Vector3(), c = new THREE.Color(); let n = 0, moving = false;
    if (this.on) for (const t of this.trains.values()) {
      const d = t.goal - t.s; if (Math.abs(d) > .5) { t.way = Math.sign(d); t.s += d * Math.min(1, dt * .22); moving = true; }
      if (t.show < 1) { t.show = Math.min(1, t.show + dt); moving = true; }
      const long = Math.max(19, 7.5 / px), wide = Math.max(3.4, 3.6 / px);
      for (let i = 0; i < CARS && n < 1200; i++) {
        const at = along(t.path, t.s - t.way * i * long * 1.12); q.setFromAxisAngle(Z, at.a);
        m.compose(P.set(at.x, at.y, .8), q, S.set(long * t.show, wide, wide * .9)); this.mesh.setMatrixAt(n, m);
        this.mesh.setColorAt(n++, c.copy(t.color).lerp(WHITE, i ? .12 : .75).multiplyScalar(dim));
      }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return moving;
  }
}
const WHITE = new THREE.Color('#fff');

function measured(p) { const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, s }; }
function nearest({ p, s }, [x, y]) {
  let best = { gap: Infinity, s: 0 };
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, l = dx * dx + dy * dy || 1, k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)), gap = Math.hypot(ax + dx * k - x, ay + dy * k - y);
    if (gap < best.gap) best = { gap, s: s[i - 1] + k * Math.sqrt(l) };
  }
  return best;
}
function along({ p, s }, d) {
  d = Math.min(s.at(-1), Math.max(0, d)); let lo = 1, hi = s.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (s[mid] < d) lo = mid + 1; else hi = mid; }
  const [ax, ay] = p[lo - 1], [bx, by] = p[lo], k = (d - s[lo - 1]) / (s[lo] - s[lo - 1] || 1);
  return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, a: Math.atan2(by - ay, bx - ax) };
}
