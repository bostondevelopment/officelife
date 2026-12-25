import * as THREE from 'three';
import { extrude } from './shapes.js';
import { buildingMaterial } from './materials.js';
import { day, esc, link } from './format.js';

// Shells share their roof and walls with the building below; this settles which one is drawn on top.
const nearer = (mesh, n) => Object.assign(mesh.material, { polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -8 * n });

/** Large buildings with no company on the map: lit by reason when asked, and named when pointed at. */
export class Plain {
  constructor(city, list, reasons) {
    this.city = city; this.reasons = reasons; this.kind = Object.fromEntries(reasons.map(r => [r.id, r])); this.on = false; this.chosen = null; this.amt = 0; this.only = null;
    const lit = id => id === 'empty' ? .12 : id === 'garage' ? .3 : 1;
    this.list = list.map(p => { const probe = new THREE.Mesh(extrude(p.volumes)); probe.userData = p; return { ...p, probe }; });
    this.list.forEach(p => { p.probe.userData = p; });
    this.groups = reasons.map(r => {
      const mine = list.filter(p => p.reason === r.id); if (!mine.length) return null;
      const mesh = city.add(new THREE.Mesh(extrude(mine.flatMap(p => p.volumes)), buildingMaterial(r.color, { busy: 0, lit: lit(r.id) })), 1); mesh.visible = false; nearer(mesh, 1);
      return { id: r.id, mesh, dim: 1, count: mine.length };
    }).filter(Boolean);
    this.lit = lit;
  }

  /** Bring one building forward. */
  choose(p) {
    if (this.shell) { this.city.scene.remove(this.shell); this.shell.material.dispose(); this.shell = null; }
    this.chosen = p; this.city.quiet = !!p;
    if (p) { this.shell = this.city.add(new THREE.Mesh(p.probe.geometry, buildingMaterial(this.kind[p.reason].color, { busy: 0, lit: this.lit(p.reason) })), 1); this.shell.scale.set(1.0002, 1.0002, 1); this.shell.material.uniforms.uOwnDim.value = 1.5; nearer(this.shell, 3); }
  }

  step(dt, calm) {
    const goal = this.on ? 1 : 0; let moving = false;
    this.amt = calm ? goal : this.amt + (goal - this.amt) * (1 - Math.exp(-dt * 4)); if (Math.abs(goal - this.amt) < .003) this.amt = goal; else moving = true;
    for (const g of this.groups) {
      const want = (this.only && this.only !== g.id ? .25 : 1) * (this.chosen || this.city.selected ? .55 : 1.1); g.dim = calm || Math.abs(want - g.dim) < .003 ? want : g.dim + (want - g.dim) * (1 - Math.exp(-dt * 5)); if (g.dim !== want && this.on) moving = true;
      g.mesh.visible = this.amt > .01; const u = g.mesh.material.uniforms; u.uOwn.value = .38 + .62 * this.amt; u.uOwnDim.value = g.dim * this.amt; u.uGlow.value = 1.7 * this.amt; // stronger than a company building, so the reason reads from afar
    }
    return moving;
  }

  /** The nearest plain building under the pointer. */
  pick(x, y, W, H) {
    const c = this.city, at = z => { const q = new THREE.Vector4(x / W * 2 - 1, 1 - y / H * 2, z, 1).applyMatrix4(c.inverse); return new THREE.Vector3(q.x / q.w, q.y / q.w, q.z / q.w); };
    const target = at(.5), ray = new THREE.Raycaster(c.eye, target.sub(c.eye).normalize());
    return ray.intersectObjects(this.list.filter(p => !this.on || !this.only || p.reason === this.only).map(p => p.probe), false)[0]?.object.userData ?? null;
  }

  label(p) { return `${p.name || p.address || 'Building'}: ${this.kind[p.reason].name.toLowerCase()}`; }

  card(p) {
    const r = this.kind[p.reason], url = link(p.source), feet = Math.round(p.top * 3.281 / 5) * 5, title = p.name || p.address || 'No name on record';
    return `<button id="close" aria-label="Close">×</button><h2>${esc(title)}</h2>${p.address && p.address !== title ? `<p class="where">${esc(p.address)}</p>` : ''}
      <article class="plain" style="--c:${r.color}"><p class="reason">${esc(r.name)}</p><p class="story">${esc(p.why)}</p>
      <dl>${p.built ? `<div><dt>Built</dt><dd>${p.built}</dd></div>` : ''}<div><dt>Height</dt><dd>${feet} ft</dd></div></dl>
      ${p.tenants?.length ? `<p class="story"><b>Who is here</b><br>${esc(p.tenants.slice(0, 8).join(', '))}</p>` : ''}
      <p class="date">${url ? `<a href="${url}" target="_blank" rel="noopener">${p.basis === 'tax-record' ? 'Public tax record' : 'Source'}</a>` : ''}${p.basis === 'tax-record' ? '. Not looked at by hand.' : p.asOf ? `, ${esc(day(String(p.asOf)))}` : ''}</p></article>`;
  }
}
