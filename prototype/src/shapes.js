import * as THREE from 'three';

const area = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
const wind = (r, ccw) => (area(r) > 0) === ccw ? r : [...r].reverse();
const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Turn [top, base, rings] volumes into one mesh. `info` = wall distance (0.1 m), seed, top (0.1 m), is-roof (plus 2 where people live), packed small; INFO in materials.js unpacks it. */
export const extrude = (volumes, options) => geometry(arrays(volumes, options));

/** The numbers behind a mesh, so a background worker can prepare them. A volume's fifth value fades it into the ground at the edge of the mapped land. */
export function arrays(volumes, { roofs = true } = {}) {
  let nv = 0, ni = 0;
  const prepared = volumes.map(([top, base, rings, use = 0, edge = 1]) => {
    const rs = rings.map((r, i) => wind(r, i === 0)).filter(r => r.length > 2);
    const v = rs.map(r => r.map(p => new THREE.Vector2(p[0], p[1])));
    const tris = v.length && roofs ? THREE.ShapeUtils.triangulateShape(v[0], v.slice(1)) : [];
    const n = rs.reduce((s, r) => s + r.length, 0);
    nv += n * (roofs ? 5 : 4); ni += n * 6 + tris.length * 3;
    return { top, base, rs, tris, use, edge };
  });
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), info = new Uint16Array(nv * 4), mid = new Int16Array(nv * 2);
  const idx = new Uint32Array(ni);
  let v = 0, k = 0;
  for (const { top, base, rs, tris, use, edge } of prepared) {
    if (!rs.length) continue;
    const [cx, cy] = rs[0].reduce((a, p) => [a[0] + p[0] / rs[0].length, a[1] + p[1] / rs[0].length], [0, 0]);
    const seed = hash(cx, cy);
    const put = (x, y, z, nx, ny, u, roof) => {
      const a = v * 3, b = v * 4, c = v * 2;
      pos[a] = x; pos[a + 1] = y; pos[a + 2] = z; nor[b] = nx * 127; nor[b + 1] = ny * 127; nor[b + 2] = edge * 127;
      info[b] = Math.min(65535, u * 10); info[b + 1] = seed * 65535; info[b + 2] = Math.max(0, top * 10); info[b + 3] = roof + 2 * use;
      mid[c] = cx; mid[c + 1] = cy; return v++;
    };
    for (const r of rs) {
      let u = 0;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const nx = dy / len, ny = -dx / len;
        const p = put(a[0], a[1], base, nx, ny, u, 0); put(b[0], b[1], base, nx, ny, u + len, 0);
        put(b[0], b[1], top, nx, ny, u + len, 0); put(a[0], a[1], top, nx, ny, u, 0);
        idx.set([p, p + 1, p + 2, p, p + 2, p + 3], k); k += 6; u += len;
      }
    }
    const s = v;
    if (roofs) for (const r of rs) for (const p of r) put(p[0], p[1], top, 0, 0, 0, 1);
    for (const t of tris) { idx.set([s + t[0], s + t[1], s + t[2]], k); k += 3; }
  }
  return { pos, nor, info, mid, idx: idx.slice(0, k) };
}

export function geometry({ pos, nor, info, mid, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('nor', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('info', new THREE.BufferAttribute(info, 4));
  g.setAttribute('mid', new THREE.BufferAttribute(mid, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Rounded sign with thickness; height 1, width = aspect, face towards +z. */
export function signGeometry(a) {
  const w = a / 2, h = .5, r = .17, s = new THREE.Shape();
  s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.absarc(w - r, -h + r, r, -Math.PI / 2, 0); s.lineTo(w, h - r); s.absarc(w - r, h - r, r, 0, Math.PI / 2);
  s.lineTo(-w + r, h); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -h + r); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: .1, bevelEnabled: false, curveSegments: 8 });
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / a + .5, p.getY(i) + .5);
  return g;
}

/** Unpack city.bin: whole numbers in small steps from the middle of the territory. */
export function unpack(buffer, [mx, my], step = 1 / 6) {
  const d = new Int16Array(buffer), out = [];
  for (let i = 0; i < d.length;) {
    const n = d[i++], top = d[i++] / 10, base = d[i++] / 10, rings = [];
    for (let r = 0; r < n; r++) { const ring = []; for (let k = d[i++]; k > 0; k--) ring.push([d[i++] * step + mx, d[i++] * step + my]); rings.push(ring); }
    out.push([top, base, rings]);
  }
  return out;
}
