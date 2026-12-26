import * as THREE from 'three';
import { extrude } from './shapes.js';
import { buildingMaterial } from './materials.js';
import { day, esc, link } from './format.js';

// Shells share their roof and walls with the building below; this settles which one is drawn on top.
const nearer = (mesh, n) => Object.assign(mesh.material, { polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -8 * n });

/** Large buildings with no company on the map: lit by reason when asked, and named when pointed at. */
export class Plain {
  constructor(city, reasons) {
    this.city = city; this.reasons = reasons; this.kind = Object.fromEntries(reasons.map(r => [r.id, r])); this.on = false; this.chosen = null; this.amt = 0; this.only = null; this.list = []; this.groups = [];
    this.lit = id => id === 'empty' ? .12 : id === 'garage' ? .3 : 1;
  }

  /** An area's buildings join when it arrives and leave with it. */
  add(area, list) {
    area.group.updateMatrixWorld(true);
    for (const p of list) { const probe = new THREE.Mesh(extrude(p.volumes)), q = { ...p, area, center: area.out(p.center), top: p.top * area.k, probe }; probe.matrixWorld.copy(area.group.matrixWorld); probe.userData = q; this.list.push(q); }
    for (const r of this.reasons) {
      const mine = list.filter(p => p.reason === r.id); if (!mine.length) continue;
      const mesh = this.city.add(new THREE.Mesh(extrude(mine.flatMap(p => p.volumes)), buildingMaterial(r.color, { busy: 0, lit: this.lit(r.id), own: area.uniforms })), 1, area.group); mesh.visible = false; nearer(mesh, 1);
      this.groups.push({ id: r.id, area, mesh, dim: 1, count: mine.length });
    }
  }
  remove(area) { for (const p of this.list) if (p.area === area) p.probe.geometry.dispose(); this.list = this.list.filter(p => p.area !== area); this.groups = this.groups.filter(g => g.area !== area); }
  /** How many buildings there are for each reason, over every area on the map now. */
  counts() { return this.reasons.map(r => ({ id: r.id, count: this.groups.reduce((n, g) => n + (g.id === r.id ? g.count : 0), 0) })).filter(r => r.count); }

  /** Bring one building forward. */
  choose(p) {
    if (this.shell) { this.shell.removeFromParent(); this.shell.material.dispose(); this.shell = null; }
    this.chosen = p; this.city.quiet = !!p;
    if (p) { this.shell = this.city.add(new THREE.Mesh(p.probe.geometry, buildingMaterial(this.kind[p.reason].color, { busy: 0, lit: this.lit(p.reason), own: p.area.uniforms })), 1, p.area.group); this.shell.scale.set(1.0002, 1.0002, 1); this.shell.material.uniforms.uOwnDim.value = 1.5; nearer(this.shell, 3); }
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
    return ray.intersectObjects(this.list.filter(p => p.area.group.visible && (!this.on || !this.only || p.reason === this.only)).map(p => p.probe), false)[0]?.object.userData ?? null;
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
