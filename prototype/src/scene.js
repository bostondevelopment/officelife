import * as THREE from 'three';
import { extrude, geometry, signGeometry } from './shapes.js';
import { buildingMaterial, earthMaterial, beamMaterial, fieldMaterial, lampMaterial, swarmMaterial, swarmPoints, city } from './materials.js';
import { SiteLife } from './life.js';
import { best } from './format.js';

const SLAB = 20, PIT = 22, RISE = 62;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const FRUSTUM = new THREE.Frustum(), BALL = new THREE.Sphere();
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A plain sign with the name on it, for organizations without a logo file. */
function nameSign({ name, color, logo }) {
  const c = document.createElement('canvas'); c.height = 256; c.width = Math.round(256 * logo.aspect); const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, 256); g.fillStyle = '#10161c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 110; do g.font = `800 ${size -= 4}px "Overpass Variable", sans-serif`; while (g.measureText(name).width > c.width * .86 && size > 24);
  g.fillText(name, c.width / 2, 136); g.fillStyle = color; g.fillRect(0, 238, c.width, 18);
  return new THREE.CanvasTexture(c);
}

const free = root => root.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); } });

/** Everything drawn in 3D, in metres from one fixed point. Areas come and go; each keeps its own metres inside a group. */
export class CityScene {
  constructor({ industries, activities, casts, mercator }) {
    this.unit = mercator.meterInMercatorCoordinateUnits();
    this.local = new THREE.Matrix4().makeTranslation(mercator.x, mercator.y, 0).scale(new THREE.Vector3(this.unit, -this.unit, this.unit));
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.camera.matrixAutoUpdate = false;
    this.only = null; this.all = false; this.few = true; this.selected = null; this.measure = null; this.focus = null; // focus: the organization singled out in the selected building
    this.view = new THREE.Matrix4(); this.inverse = new THREE.Matrix4(); this.eye = new THREE.Vector3(); this.near = new THREE.Vector4(0, 0, 0, 1);
    this.kinds = Object.fromEntries(industries.map(i => [i.id, i])); this.acts = Object.fromEntries(activities.map(a => [a.id, a])); this.casts = Object.fromEntries(casts.map(c => [c.id, c]));
    this.plates = {}; this.areas = []; this.spots = []; this.signs = []; this.swarms = []; this.fade = [0, 1]; // fade: map zooms between which the buildings appear
  }

  /** Puts an area on the map. `mesh` is its background, prepared by the worker. `rest` is awaited now and then so the page can draw a frame. */
  async addArea({ id, name, mercator, mesh, sites, orgs, rest }) {
    const m = this.local.elements, u = mercator.meterInMercatorCoordinateUnits(), k = u / this.unit, x = (mercator.x - m[12]) / this.unit, y = (m[13] - mercator.y) / this.unit;
    const area = { id, name, k, x, y, group: new THREE.Group(), uniforms: { uFocus: { value: new THREE.Vector3(0, 0, 1) }, uVeil: { value: 0 } }, risen: 0, spots: [], out: p => [p[0] * k + x, p[1] * k + y, ...p.slice(2).map(v => v * k)] };
    area.group.position.set(x, y, 0); area.group.scale.setScalar(k); area.group.visible = false;
    const ground = this.add(new THREE.Mesh(geometry(mesh), buildingMaterial(null, { own: area.uniforms })), 0, area.group); ground.geometry.computeBoundingSphere(); area.ball = ground.geometry.boundingSphere;
    for (const s of sites) { if (rest) await rest(); area.spots.push(this.makeSpot(s, orgs, area)); }
    this.scene.add(area.group); this.areas.push(area); this.listSpots(); return area;
  }

  removeArea(area) {
    this.scene.remove(area.group); free(area.group);
    for (const s of area.spots) { this.scene.remove(s.beam); free(s.beam); for (const l of s.logos) { this.scene.remove(l.mesh); for (const m of l.mesh.material) { m.map?.dispose(); m.dispose(); } } }
    for (const w of this.swarms) if (w.s.area === area) { this.scene.remove(w.mesh); w.mesh.material.dispose(); w.mesh.geometry.dispose(); }
    this.swarms = this.swarms.filter(w => w.s.area !== area); this.areas = this.areas.filter(a => a !== area); this.listSpots();
  }

  listSpots() {
    this.spots = this.areas.flatMap(a => a.spots); this.signs = this.spots.flatMap(s => s.logos.map((l, i) => ({ s, l, i }))).sort((a, b) => a.l.company.rank - b.l.company.rank);
    this.setOnly(this.only); if (this.measure) this.setMeasure(this.measure);
  }

  makeSpot(s, orgs, area) {
    const kinds = this.kinds, color = o => kinds[o.industries[0]].color, acts = this.acts, signs = this.plates, own = area.uniforms, home = area.group;
    const loader = new THREE.TextureLoader();
    const tenants = orgs.flatMap(o => o.presences.filter(p => p.site === s.id).map(p => ({ ...o, here: p, color: color(o), rank: p.rank ?? 99 }))).sort((a, b) => a.rank - b.rank);
    const lead = kinds[tenants[0].industries[0]], tint = lead.color;
    const crowd = Math.max(...tenants.map(o => best(o, 'employees', true)?.value ?? 0));
    const group = new THREE.Group();
    const building = new THREE.Mesh(extrude(s.volumes), buildingMaterial(tint, { scene: acts[s.activity].windows, busy: clamp(Math.log10(Math.max(crowd, 100)) / 2.6 - .75), own }));
    const layer = (top, base, opt) => extrude(s.lots.map(r => [top, base, r]), opt);
    const slab = new THREE.Mesh(layer(.25, -SLAB), earthMaterial('slab', tint));
    home.add(group); group.add(building, slab);
    building.renderOrder = 1; slab.renderOrder = 4;
    if (s.field) {
      const f = new THREE.Mesh(extrude([[.6, .3, s.field]]), fieldMaterial(s.home, s.toward)); f.renderOrder = 4; f.frustumCulled = false; group.add(f); s.fieldMesh = f;
      const n = s.field[0].length; f.material.uniforms.uCenter.value.set(s.field[0].reduce((a, p) => a + p[0], 0) / n, s.field[0].reduce((a, p) => a + p[1], 0) / n);
    }
    const lamps = (s.features || []).includes('floodlights') ? this.lamps(s, group, tint) : null;
    // The mask limits the pit to what is visible through the hole in the ground.
    const lid = this.add(new THREE.Mesh(layer(.05, 0), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp })), 2, home);
    const pitWalls = this.add(new THREE.Mesh(layer(0, -PIT), earthMaterial('pit', tint)), 3, home);
    const floor = this.add(new THREE.Mesh(layer(-PIT + .1, -PIT), pitWalls.material.clone()), 3, home);
    floor.material.side = THREE.FrontSide;
    const shaft = this.add(new THREE.Mesh(layer(1, 0, { roofs: false }), earthMaterial('shaft', tint)), 7, home);
    const beamGeo = new THREE.BufferGeometry(); beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 0, 1, -1, 0, 1]), 3)); beamGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const beam = this.add(new THREE.Mesh(beamGeo, beamMaterial(tint)), 8); beam.visible = false;
    const logos = tenants.map(c => {
      c.logo ??= { aspect: Math.min(4, Math.max(1.6, c.name.length * .3)) };
      const map = c.logo.file ? loader.load(`logos/${c.logo.file}`, () => this.onChange?.()) : nameSign(c);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      const face = new THREE.MeshBasicMaterial({ map, transparent: true });
      const edge = new THREE.MeshBasicMaterial({ color: c.color, transparent: true });
      const mesh = this.add(new THREE.Mesh(signs[c.logo.aspect] ??= signGeometry(c.logo.aspect), [face, edge]), 11); mesh.visible = false; // until the area is on the map
      return { mesh, company: c, show: 0, climb: 0 };
    });
    const spot = { ...s, raw: s, area, roof: area.out(s.roof), center: area.out(s.center), radius: s.radius * area.k, top: s.top * area.k, act: acts[s.activity], tenants, tint, group, building, slab, lid, pitWalls, floor, shaft, beam, lamps, logos, lift: 0, fan: 0, speed: 0, scale: 1, dim: 1, sel: 0, turn: s.angle, rank: tenants[0].rank };
    building.userData = { spot }; logos.forEach(l => { l.mesh.userData = { spot, company: l.company }; });
    return spot;
  }

  /** Decide which sites show people, and build a site's crowd the first time it is needed (one per frame). */
  stepLife(dt, map, W, H, pxCenter, wAt, mc) {
    const e = this.view.elements; let any = false, built = false;
    for (const s of this.shown) {
      const here = Math.hypot(mc[0] - s.center[0], mc[1] - s.center[1]) < s.radius, px = Math.max(0, here ? Math.max(pxCenter, s.px) : s.px);
      const w = wAt(s.center[0], s.center[1], 0), sx = (e[0] * s.center[0] + e[4] * s.center[1] + e[12]) / w, sy = (e[1] * s.center[0] + e[5] * s.center[1] + e[13]) / w, reach = 1 + s.radius * px * 2 / Math.min(W, H);
      const seen = here || w > 0 && Math.abs(sx) < reach && Math.abs(sy) < reach, chosen = s === this.selected;
      const on = seen && !this.measure && (chosen || !this.selected && px > (s.life.wide ?? (s.radius > 130 ? .75 : 1.5)) && (!this.only || s.tenants.some(this.only)));
      if (on && !s.people && !built) { s.people = new SiteLife({ ...s, ...s.raw }, s.tenants, s.act, this.casts, .3); s.group.add(s.people.group); built = true; }
      if (on && !s.people) any = true;
      if (s.people?.step(dt, on, px, s.dim, calm)) any = true;
    }
    return any;
  }

  /** Light towers for ballparks, slow searchlights for arenas. */
  lamps(s, group, tint) {
    const all = [], outdoor = !!s.field, n = outdoor ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const a = s.angle + i / n * Math.PI * 2, geo = new THREE.CylinderGeometry(.3, outdoor ? 34 : 26, 1, 24, 1, true);
      geo.translate(0, -.5, 0); if (!outdoor) geo.rotateX(Math.PI);
      const uv = geo.attributes.uv; if (!outdoor) for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k));
      const m = new THREE.Mesh(geo, lampMaterial(outdoor ? '#fff6dc' : tint)); m.renderOrder = 6; m.frustumCulled = false; m.userData = { a, outdoor };
      const r = outdoor ? 95 : 45, c = outdoor ? s.center : s.roof;
      m.position.set(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, outdoor ? 46 : s.top); group.add(m); all.push(m);
      if (outdoor) { const d = new THREE.Vector3(-Math.cos(a) * r * .8, -Math.sin(a) * r * .8, -46), len = d.length(); m.scale.set(1, len, 1); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize()); }
      else m.scale.set(1, 230, 1);
    }
    return all;
  }

  /** Show only the organizations a test lets through, or pass null for all. */
  setOnly(test) {
    this.only = test;
    // Matching buildings rise out of the ground, which only reads as a highlight while there are not too many of them.
    this.few = !!test && this.spots.filter(s => s.tenants.some(test)).length <= 140;
    if (this.measure) this.placeSwarms();
  }

  /** Show every organization as a ball of lights sized by a metric, or pass null to go back. */
  setMeasure(m) {
    const same = m && this.measure?.id === m.id; this.measure = m;
    if (!same) for (const w of this.swarms) w.on = false;
    if (!m) return;
    this.shared ??= new THREE.BufferAttribute(swarmPoints(65000), 4);
    const seen = new Set(same ? this.swarms.filter(w => w.on).map(w => w.key) : []);
    for (const { s, l } of this.signs) {
      const key = m.perSite ? s.id : l.company.id, f = seen.has(key) ? null : m.of(l.company, s); if (!f?.value) continue; seen.add(key);
      const n = Math.min(65000, Math.max(1, Math.round((f.size ?? f.value) / m.per)));
      const geo = new THREE.BufferGeometry(); geo.setAttribute('dot4', this.shared); geo.setAttribute('position', this.shared); geo.setDrawRange(0, n);
      const mesh = this.add(new THREE.Points(geo, swarmMaterial(l.company.color)), 9);
      this.swarms.push({ key, s, l, m, mesh, fact: f, radius: Math.max(9, m.spread * Math.cbrt(n)), z: null, amt: 0, on: true, dim: 1 });
    }
    this.placeSwarms();
  }

  /** Stack the balls so none overlap: small ones hang low, big ones float above. */
  placeSwarms() {
    // A building's ball carries the sign of its first tenant that passes the filters.
    for (const w of this.swarms) if (w.on && w.m.perSite) w.l = w.s.logos.find(l => !this.only || this.only(l.company)) ?? w.s.logos[0];
    const placed = [], ok = w => w.on && (!this.only || this.only(w.l.company));
    for (const w of this.swarms.filter(ok).sort((a, b) => a.radius - b.radius)) {
      const [x, y, top] = w.s.roof; let z = top * .5 + w.radius + 45;
      for (let hit = true; hit;) { hit = false; for (const p of placed) { const gap = w.radius + p.r + 14, flat = Math.hypot(x - p.x, y - p.y); if (flat < gap && Math.abs(z - p.z) < Math.sqrt(gap * gap - flat * flat) - .01) { z = p.z + Math.sqrt(gap * gap - flat * flat); hit = true; } } }
      placed.push({ x, y, z, r: w.radius }); w.goal = z; w.z ??= z;
    }
  }

  add(mesh, order, home = this.scene) { mesh.renderOrder = order; mesh.frustumCulled = false; home.add(mesh); return mesh; }

  attach(gl, canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, stencil: true });
    this.renderer.autoClear = false;
  }

  /** Advance animation. Returns true while anything is still moving. */
  step(dt, map, matrix) {
    this.view.fromArray(matrix).multiply(this.local);
    // Pull depth in slightly so the pits below street level are not clipped.
    const e = this.view.elements; for (const i of [2, 6, 10, 14]) e[i] *= .95;
    this.inverse.copy(this.view).invert();
    const v = new THREE.Vector4(0, 0, 1, 0).applyMatrix4(this.inverse); this.eye.set(v.x / v.w, v.y / v.w, v.z / v.w);

    const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    const zoom = map.getZoom(), b = map.getBearing() * Math.PI / 180, p = map.getPitch() * Math.PI / 180;
    const c = map.project(map.getCenter()), mc = this.toLocal(map.getCenter());
    const wAt = (x, y, z) => e[3] * x + e[7] * y + e[11] * z + e[15];
    const pxCenter = 512 * 2 ** zoom * this.unit * wAt(mc[0], mc[1], map.getCenterElevation());
    const right = new THREE.Vector3(Math.cos(b), -Math.sin(b), 0);
    const toward = new THREE.Vector3(-Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), Math.cos(p));
    const up = new THREE.Vector3().crossVectors(toward, right);
    const facing = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, toward));

    this.near.set(mc[0], mc[1], 0, 1);
    let moving = false;
    const ease = (from, to, rate) => { const n = from + (to - from) * (calm ? 1 : 1 - Math.exp(-dt * rate)); if (Math.abs(to - n) < .002 * Math.max(1, Math.abs(to))) return to; moving = true; return n; };
    const sel = this.selected, ind = this.only;
    city.uFlat.value = ease(city.uFlat.value, this.measure && !sel ? .22 : ind && !sel ? .38 : 1, 3.5);
    city.uFar.value = smooth(16.2, 13.6, zoom);
    city.uDim.value = ease(city.uDim.value, sel || this.quiet ? .6 : this.measure ? .34 : ind ? .58 : 1, 4);
    city.uFocusAmt.value = ease(city.uFocusAmt.value, sel ? 1 : 0, 3.2);
    if (sel) this.focusBall = [...sel.center.slice(0, 2), 160 + sel.top * 1.6 + sel.radius];
    // Each area rises out of the ground when it arrives, and sinks again as you zoom out and the cities become points of light.
    const veil = smooth(...this.fade, zoom); this.veil = veil; this.shown = []; FRUSTUM.setFromProjectionMatrix(this.view);
    for (const a of this.areas) {
      a.risen = calm ? 1 : Math.min(1, a.risen + dt / 1.6); if (a.risen < 1) moving = true; a.uniforms.uVeil.value = veil * smooth(0, 1, a.risen);
      const f = this.focusBall; if (f) a.uniforms.uFocus.value.set((f[0] - a.x) / a.k, (f[1] - a.y) / a.k, f[2] / a.k);
      BALL.center.set(...a.out(a.ball.center.toArray())); BALL.radius = a.ball.radius * a.k + 400; const on = veil > 0 && FRUSTUM.intersectsSphere(BALL);
      if (on) this.shown.push(...a.spots); else if (a.group.visible) for (const s of a.spots) { s.beam.visible = false; for (const l of s.logos) { l.mesh.visible = false; l.show = 0; l.at = null; } }
      a.group.visible = on;
    }

    let close = 512 * 2 ** zoom * this.unit > 1.6;
    for (const s of this.shown) {
      const match = !ind || s.tenants.some(ind), chosen = s === sel;
      s.px = pxCenter / Math.max(1e-6, wAt(s.roof[0], s.roof[1], s.roof[2]));
      const mid = wAt(s.roof[0], s.roof[1], s.top / 2 + s.lift);
      if (mid > 0 && pxCenter / mid > 1.6) close = true;
      const goal = chosen ? RISE : ind && this.few && match && !sel && !this.measure ? clamp(36 / s.px, 30, 90) : 0;
      if (calm) { s.lift = goal; s.speed = 0; }
      else {
        for (let i = 0, h = Math.min(dt, .05) / 4; i < 4; i++) { s.speed += ((goal - s.lift) * 26 - s.speed * 7.4) * h; s.lift += s.speed * h; }
        if (Math.abs(goal - s.lift) + Math.abs(s.speed) < .04) { s.lift = goal; s.speed = 0; } else moving = true;
      }
      const near = sel && !chosen ? 1 - smooth(this.focusBall[2] * .55, this.focusBall[2], Math.hypot(s.center[0] - sel.center[0], s.center[1] - sel.center[1])) : 0;
      s.scale = ease(s.scale, chosen ? 1 : mix(this.measure && !sel ? .3 : match || sel ? 1 : .38, .1, near), 3.5);
      s.dim = ease(s.dim, sel ? (chosen ? 1.12 : .5) : this.measure ? .34 : match ? 1 : .3, 4);
      s.sel = ease(s.sel, chosen ? 1 : 0, 4);
      s.group.position.z = Math.max(0, s.lift);
      const u = s.building.material.uniforms; u.uOwn.value = s.scale; u.uOwnDim.value = s.dim; u.uGlow.value = match ? 1 : .15;
      const open = s.lift > .15, amt = clamp(s.lift / 18);
      s.slab.visible = s.lid.visible = s.pitWalls.visible = s.floor.visible = s.shaft.visible = open;
      if (open) { s.pitWalls.material.uniforms.uAmt.value = s.floor.material.uniforms.uAmt.value = .35 + .65 * amt; s.shaft.scale.z = Math.max(.1, s.lift - SLAB * .2); s.shaft.material.uniforms.uAmt.value = amt; }

      if (s.fieldMesh) { s.fieldMesh.material.uniforms.uDim.value = s.dim * mix(1, 1.5, s.sel); s.fieldMesh.scale.z = 1; }
      if (s.lamps) for (const m of s.lamps) {
        m.material.uniforms.uAmt.value = (m.userData.outdoor ? 1.1 : .8) * s.dim * (this.measure ? .2 : 1);
        if (!m.userData.outdoor) { const q = m.userData.a + city.uTime.value * .12, tilt = .34 + .1 * Math.sin(city.uTime.value * .3 + m.userData.a); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(q) * tilt, Math.sin(q) * tilt, 1).normalize()); }
        m.position.z = (m.userData.outdoor ? 46 : s.raw.top) * s.scale;
      }

      // Walls set the sign's angle; it turns to whichever side you view it from.
      const want = s.angle + Math.round((-b - s.angle) / (Math.PI / 2)) * Math.PI / 2;
      let diff = (want - s.turn) % (2 * Math.PI); if (diff > Math.PI) diff -= 2 * Math.PI; if (diff < -Math.PI) diff += 2 * Math.PI;
      s.turn = ease(s.turn, s.turn + diff, 6);
    }

    if (this.stepLife(dt, map, W, H, pxCenter, wAt, mc)) close = true;
    // Keep the window silhouettes moving, but only while some are close enough to see.
    if ((close || this.swarms.length) && !calm) { city.uTime.value += dt; moving = true; }
    this.swarms = this.swarms.filter(w => {
      const show = w.on && (!ind || ind(w.l.company));
      w.amt = calm ? +show : clamp(w.amt + (show ? 1 : -1.6) * dt / 2.6); if (w.amt > 0 && w.amt < 1) moving = true;
      if (w.goal != null) w.z = ease(w.z, w.goal, 3);
      const u = w.mesh.material.uniforms; u.uHome.value.set(w.s.roof[0], w.s.roof[1], w.s.roof[2] * w.s.scale + w.s.lift); u.uCenter.value.set(w.s.roof[0], w.s.roof[1], w.z); u.uRadius.value = w.radius; u.uAmt.value = w.amt;
      w.dim = ease(w.dim, sel && w.s !== sel ? .12 : 1, 4); u.uDim.value = w.dim * veil;
      u.uPx.value = pxCenter / Math.max(1e-6, wAt(w.s.roof[0], w.s.roof[1], w.z)) * devicePixelRatio; u.uSize.value = w.m.dot;
      w.mesh.visible = w.amt > 0 && veil > 0; if (!w.on && w.amt === 0) { this.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); return false; }
      return true;
    });
    const balls = new Map(this.swarms.filter(w => w.on).map(w => [w.l, w]));
    this.labels = [];
    const placed = [], flatQ = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), P = new THREE.Vector3(), V = new THREE.Vector3();
    const far = smooth(15.2, 13.2, zoom), small = W < 720 ? .78 : 1;
    // From afar a shared tower shows its three main tenants and a count of the rest. Up close, or when selected, it fans out to show every one.
    for (const s of this.shown) {
      const all = s === sel ? s.logos : s.logos.filter(l => (!ind || ind(l.company)) && (!this.all || s.area.id === this.all));
      s.wide = !sel && !this.measure && all.length > 3 && s.px > (s.wide ? .62 : .72); s.fan = ease(s.fan, s.wide ? 1 : 0, 5); s.match = all.length;
      if (s.wide) s.gap = .22 + Math.max(...all.map(l => Math.sqrt(l.company.logo.aspect) * (l.company.logo.aspect > 1 ? 1.1 : 1)));
      const list = s === sel || s.wide || this.all ? all : all.slice(0, 3);
      s.cols = s === sel || s.wide ? list.length > 6 ? 3 : list.length > 3 ? 2 : 1 : 1; s.rows = Math.max(1, Math.ceil(list.length / s.cols)); s.base = list.at(-1) ?? s.logos.at(-1);
      for (const l of s.logos) { const k = list.indexOf(l); l.in = k >= 0; if (l.in) { l.row = k % s.rows; l.col = Math.floor(k / s.rows); } else { l.row ??= 0; l.col ??= 0; } }
    }
    // A fanned tower is placed as a group before its neighbours, so its signs keep their rows and the others climb around them.
    const signs = this.shown.length === this.spots.length ? this.signs : this.signs.filter(q => q.s.area.group.visible);
    // In the tour the signs take the room there is: large where few buildings are on screen, small where they crowd.
    // Counted from the buildings, not from where signs have ended up, so the size cannot chase itself.
    let boost = 1;
    if (this.all) {
      const onScreen = signs.filter(({ s, l }) => { if (!l.in || (ind && !ind(l.company))) return false; const [x, y, z] = [s.roof[0], s.roof[1], s.roof[2]], w = wAt(x, y, z); return w > 0 && Math.abs((e[0] * x + e[4] * y + e[8] * z + e[12]) / w) < 1 && Math.abs((e[1] * x + e[5] * y + e[9] * z + e[13]) / w) < 1; }).length;
      boost = clamp(Math.sqrt(W * H / Math.max(1, onScreen)) / 170, .68, W < 720 ? 1 : 1.3);
    }
    for (const { s, l } of [...signs.filter(q => q.s.wide), ...signs.filter(q => !q.s.wide)]) {
      const lay = Math.max(s.sel, s.fan), n = s.rows, a = l.company.logo.aspect, chosen = s === sel, match = !ind || ind(l.company);
      const tight = this.all && !chosen ? boost : 1;
      const flatH = Math.max(11, s.roof[3] * 2.15 / Math.hypot(1, a) / (s.logos.length > 1 ? 1.25 : 1));
      const raised = Math.max(lay, 1 - smooth(44, 82, flatH * s.px), sel ? 0 : clamp(s.lift / 30));
      const px = mix((l.company.rank < 14 ? 58 : 45) * mix(1, 1.12, far), s.cols > 1 ? 62 : s.logos.length > 1 ? 78 : 96, s.sel) * small / Math.sqrt(a) * (a > 1 ? 1.1 : 1);
      const alone = mix(flatH, Math.max(flatH * mix(1, .8, s.sel), px / s.px), raised) * (chosen ? Math.min(1, 150 * small / (Math.max(flatH * .8, px / s.px) * s.px)) : 1);
      const size = mix(alone, 54 * clamp(s.px / 1.4, 1, 1.5) * small / Math.sqrt(a) * (a > 1 ? 1.1 : 1) / s.px, s.fan * (1 - s.sel));
      const roofZ = s.roof[2] * s.scale + s.lift;
      const anchor = mix(roofZ, Math.max(roofZ, 170 + s.lift), far * (1 - s.sel));
      const slot = Math.min(l.row, n - 1) - (n - 1) / 2;
      P.set(s.roof[0], s.roof[1], roofZ + .4);
      const fx = Math.cos(s.turn), fy = Math.sin(s.turn), gap = slot * flatH * 1.12;
      P.x += fy * gap * (1 - raised); P.y -= fx * gap * (1 - raised);
      P.z = mix(P.z, anchor + size * .85, raised);
      const even = size * Math.sqrt(a) / (a > 1 ? 1.1 : 1), step1 = mix(size * 1.16, even * 1.16, lay), side = (l.col - (s.cols - 1) / 2) * even * mix(2.05, s.gap ?? 2.05, s.fan) * raised;
      l.up = ease(l.up ?? n - 1 - l.row, Math.max(0, n - 1 - l.row), 7); l.side = ease(l.side ?? 0, side, 7);
      P.addScaledVector(up, l.up * step1 * tight * raised).addScaledVector(right, l.side * tight);
      // Where the sign would sit without climbing. Crowding is judged from here, so a sign's own movement never changes the answer.
      const w0 = wAt(P.x, P.y, P.z), sy0 = (.5 - (e[1] * P.x + e[5] * P.y + e[9] * P.z + e[13]) / w0 * .5) * H, sx0 = ((e[0] * P.x + e[4] * P.y + e[8] * P.z + e[12]) / w0 * .5 + .5) * W;
      P.addScaledVector(up, l.climb * size * tight * raised).addScaledVector(right, (l.shift ?? 0) / s.px * raised); // the beam ends at the sign, so it leans with it
      const ball = balls.get(l), up1 = this.measure && !sel ? ease(l.ball || 0, ball ? 1 : 0, 3) : ease(l.ball || 0, 0, 5); l.ball = up1;
      let size2 = size;
      if (up1 > 0 && ball) { const reach = pxCenter / Math.max(1e-6, wAt(s.roof[0], s.roof[1], ball.z)); size2 = mix(size, clamp(ball.radius * reach * .55, 20, 74) * small / Math.sqrt(a) / reach, up1); P.lerp(V.set(s.roof[0], s.roof[1], ball.z).addScaledVector(toward, ball.radius), up1); }
      l.mesh.position.copy(P);
      l.mesh.quaternion.copy(flatQ.setFromAxisAngle(Z, s.turn)).slerp(facing, Math.max(raised, up1));

      // The more important sign wins when two would overlap on screen.
      const w = wAt(P.x, P.y, P.z), sx = ((e[0] * P.x + e[4] * P.y + e[8] * P.z + e[12]) / w * .5 + .5) * W, sy = (.5 - (e[1] * P.x + e[5] * P.y + e[9] * P.z + e[13]) / w * .5) * H;
      const hw = size * tight * a * s.px / 2 + 3, hh = size * tight * s.px / 2 + 3;
      let ok = w > 0 && veil > .6 && (l.in || !!ball) && (match || chosen) && (!sel || chosen) && (!this.measure || !!sel || !!ball) && !this.quiet;
      let climb = 0, nudge = 0;
      if (ok && raised > .35 && !chosen && up1 < .5) {
        const held = l.goal ?? 0, lean0 = l.lean ?? 0, most = this.all ? 30 : s.px > .72 ? 8.8 : 4.4;
        // Crowded signs climb a taller post, but never past the bar at the top of the screen: then they lean out to one side instead.
        // Every place is judged from where the sign started (sx0, base), never from where it has moved to, or it would chase itself.
        const step = size * tight * s.px, base = sy0, roof = W < 720 ? 66 : 76, cap = clamp((base - hh - roof) / step, 0, most);
        const hit = (c, dx, slack = 0) => placed.some(q => Math.abs(q.x - sx0 - dx) < q.w + hw - slack && Math.abs(q.y - (base - c * step)) < q.h + hh - slack);
        // Stay put while the current place still works, so signs do not hop about.
        if (l.at && held <= cap + .6 && !hit(held, lean0, 7)) { climb = held; nudge = lean0; }
        else {
          let best = Infinity;
          for (const k of this.all ? [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5] : [0, 1, -1, 2, -2, 3, -3]) {
            const dx = k * hw * 1.35, lean = Math.abs(dx) * 1.6; if (lean >= best) continue;
            let c = 0; while (c <= cap && hit(c, dx)) c += .55;
            if (c <= cap && lean + c * step < best) { best = lean + c * step; climb = c; nudge = dx; }
          }
          ok = best < Infinity;
          // In the tour every organization is shown, so with no free place left it goes straight up as far as it may.
          if (!ok && this.all) { ok = true; climb = cap; nudge = 0; } // rare: nothing free anywhere
        }
        if (ok) placed.push({ x: sx0 + nudge, y: base - climb * step, w: hw, h: hh }); else { climb = 0; nudge = 0; }
      } else if (ok && raised > .35 && up1 < .5) placed.push({ x: sx, y: sy, w: hw, h: hh });
      const was = l.climb, seen = l.show; l.goal = climb; l.lean = nudge;
      l.climb = ease(l.climb, climb, 7); l.shift = ease(l.shift ?? 0, nudge, 7);
      l.show = ease(l.show, ok ? 1 : 0, 9); l.at = ok && raised > .6 ? [sx + hw - 3, sy - hh + 3] : null; l.box = ok ? [sx, sy, hw - 3, hh - 3] : null; // box: where it is drawn, for tests
      if (calm && (was !== l.climb || seen !== l.show)) moving = true;
      l.mesh.visible = l.show > .01;
      // In a shared building, the chosen organization's sign stands out and the others step back.
      const only = chosen && s.logos.length > 1 ? this.focus : null; l.tone = ease(l.tone ?? 1, only && l.company.id !== only ? .3 : 1, 7); l.pop = ease(l.pop ?? 0, only === l.company.id ? 1 : 0, 7);
      l.mesh.scale.setScalar(size2 * tight * (.6 + .4 * l.show) * (1 + .24 * l.pop));
      if (ball && ok && up1 > .8) this.labels.push({ x: sx, y: sy + size2 * s.px / 2, fact: ball.fact, unit: ball.m.unit, id: l.company.id, big: ball.radius * s.px });
      for (const m of l.mesh.material) m.opacity = l.show * l.tone;
      if (l === s.base) {
        const on = raised * (match ? 1 : 0) * (sel && !chosen ? 0 : 1) * (this.measure && !sel || this.quiet ? 0 : 1) * (this.all && !l.in ? 0 : 1); // no light without a sign to hold up
        s.beam.visible = on > .02;
        const u = s.beam.material.uniforms; u.uA.value.set(s.roof[0], s.roof[1], roofZ); u.uB.value.copy(P).addScaledVector(up, -size * tight * .5 * l.show).addScaledVector(right, -l.side * tight);
        u.uAmt.value = on * mix(.62, 1, far); u.uRight.value.copy(right).multiplyScalar(mix(7, 11, far) / s.px);
      }
    }
    // Bigger employers keep their number when two would overlap.
    const kept = [];
    this.labels = this.labels.filter(q => q.big > 17 && veil > .5).sort((p1, p2) => p2.big - p1.big).filter(q => !kept.some(k => Math.abs(k.x - q.x) < 74 && Math.abs(k.y - q.y) < 17) && kept.push(q));
    // A count on the corner of the top sign says how many more are in the building.
    if (!sel && !this.measure && !this.quiet && !this.linking) for (const s of this.shown) {
      if (s.match < 4) continue; const shown = s.logos.filter(l => l.at && l.show > .5), top = shown.sort((p1, p2) => p1.at[1] - p2.at[1])[0];
      if (top && shown.length < s.match) this.labels.push({ x: top.at[0], y: top.at[1], more: s.match - shown.length });
    }
    return moving;
  }

  render() {
    const r = this.renderer, gl = r.getContext();
    r.resetState();
    gl.depthMask(true); gl.stencilMask(255); gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    // Work from the middle of the view, not from the fixed point: far from it, the graphics card's short numbers would make buildings shake.
    const { x, y } = this.near; this.camera.matrix.makeTranslation(x, y, 0); this.camera.matrixWorldNeedsUpdate = true; this.camera.projectionMatrix.copy(this.view).multiply(this.camera.matrix); this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    r.render(this.scene, this.camera);
    r.resetState();
  }

  toLocal(lngLat) {
    const x = (lngLat.lng + 180) / 360, y = (1 - Math.log(Math.tan(Math.PI / 4 + lngLat.lat * Math.PI / 360)) / Math.PI) / 2;
    const m = this.local.elements; return [(x - m[12]) / m[0], (y - m[13]) / m[5]];
  }

  pick(x, y, W, H) {
    const at = z => { const q = new THREE.Vector4(x / W * 2 - 1, 1 - y / H * 2, z, 1).applyMatrix4(this.inverse); return new THREE.Vector3(q.x / q.w, q.y / q.w, q.z / q.w); };
    const target = at(.5), ray = new THREE.Raycaster(this.eye, target.sub(this.eye).normalize());
    const signs = this.signs.filter(q => q.l.show > .5 && q.s.area.group.visible).map(q => q.l.mesh);
    const hit = ray.intersectObjects(signs, false)[0] || ray.intersectObjects(this.spots.filter(s => s.scale > .8 && s.area.group.visible).map(s => s.building), false)[0];
    return hit?.object.userData;
  }
}
