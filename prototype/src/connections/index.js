import * as THREE from 'three';
import { city as shared } from '../materials.js';
import { esc, link as safe } from '../format.js';
import { heights, sheet } from '../sheets.js';
import { Arcs, TYPES, height } from './arcs.js';
import './connections.css';
import data from './data.json';

const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, small = () => innerWidth <= 720;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), HUB_HEIGHT = 780;

const at0 = e => e.spot ? e.spot.roof : e.at;

/** A layer of lines between organizations, over the whole map. It reads the city and restores everything it borrows.
    An organization whose area is not on the map yet still has its place, so its lines reach there; the sign and building join when the area does. */
export class Connections {
  /** orgs and sites: the light list of the whole map. color: organization -> its color. go(org, site): how the app opens an organization anywhere. */
  constructor(city, filters, { orgs, sites, color, go, closeSearch, areaName }) {
    Object.assign(this, { go, closeSearch, areaName });
    this.city = city; this.filters = filters; this.on = false; this.focus = null; this.hover = -1; this.wasSelected = null; this.held = {}; this.time = 0; this.fade = 0; this.quiet = 0; this.peek = null;
    this.nodes = new Map(); this.bySite = new Map();
    for (const o of orgs) this.nodes.set(o.id, { id: o.id, name: o.name, org: o, color: color(o), homes: o.presences.map(p => {
      const s = sites[p.site], [x, y] = city.toLocal({ lng: s.at[0], lat: s.at[1] }), home = { org: o.id, site: p.site, area: s.area, at: [x, y, s.top], rank: p.rank ?? 99 };
      this.bySite.set(p.site, [...(this.bySite.get(p.site) ?? []), home]); return home;
    }).sort((a, b) => a.rank - b.rank) });
    this.links = data.links.filter(l => l.current !== false && l.from !== l.to && [l.from, l.to].every(id => this.nodes.has(id) || data.hubs.some(h => h.id === id)));
    for (const h of data.hubs) {
      const near = this.links.filter(l => l.from === h.id || l.to === h.id).map(l => this.nodes.get(l.from === h.id ? l.to : l.from)).filter(n => n?.homes);
      if (near.length > 1) this.nodes.set(h.id, this.makeHub(h, near)); 
    }
    this.links = this.links.filter(l => this.nodes.has(l.from) && this.nodes.has(l.to)).map((l, i) => ({ ...l, i, amt: 0, seed: (i * .618) % 1, ends: this.ends(l) }));
    for (const l of this.links) l.roofless = l.ends.every(e => e.site) && l.ends[0].site === l.ends[1].site;
    const pairs = {}; for (const l of this.links) { const k = [l.from, l.to].sort().join(); l.nth = pairs[k] = (pairs[k] ?? -1) + 1; } // two links between the same pair get separate arcs
    this.arcs = new Arcs(this.links); this.arcs.mesh.visible = false; city.scene.add(this.arcs.mesh);
    this.byLogo = new Map(); this.order = []; for (const a of city.areas) this.join(a);
    this.ownPick(); this.tray(); this.watchPanel();
  }

  /** Give the organizations of an area their buildings and signs, or take them back. */
  join(area) { for (const s of area.spots) for (const h of this.bySite.get(s.id) ?? []) { h.spot = s; h.logo = s.logos.find(l => l.company.id === h.org); } this.rank(); }
  leave(area) { for (const s of area.spots) for (const h of this.bySite.get(s.id) ?? []) h.spot = h.logo = null; this.rank(); }
  /** Which signs belong to which links; the best connected are placed first. */
  rank() {
    this.byLogo = new Map(); for (const l of this.links) if (!l.roofless) for (const x of l.ends) if (x.logo) this.byLogo.set(x.logo, [...(this.byLogo.get(x.logo) ?? []), l]);
    this.order = [...this.city.signs].sort((a, b) => (this.byLogo.get(b.l)?.length ?? 0) - (this.byLogo.get(a.l)?.length ?? 0));
  }

  /** Signs the layer has put away must not catch the pointer. */
  ownPick() {
    const city = this.city, pick = city.pick;
    city.pick = (...a) => { if (!this.on || this.resting || city.measure) return pick.apply(city, a); const all = city.signs; city.signs = all.filter(q => q.s === city.selected || q.l.lit > .5).map(q => ({ ...q, l: { ...q.l, show: 1 } })); try { return pick.apply(city, a); } finally { city.signs = all; } };
  }

  /** The closest pair of buildings, for organizations with several. */
  ends(l) {
    const [a, b] = [this.nodes.get(l.from), this.nodes.get(l.to)], A = a.homes ?? [a], B = b.homes ?? [b]; let best = null;
    const at = at0;
    for (const x of A) for (const y of B) { const d = Math.hypot(at(x)[0] - at(y)[0], at(x)[1] - at(y)[1]) + ((x.rank ?? 0) + (y.rank ?? 0)) * 4; if (!best || d < best.d) best = { d, e: [x, y] }; }
    return best.e;
  }

  makeHub(h, near) {
    const m = [0, 1].map(k => near.reduce((s, n) => s + at0(n.homes[0])[k], 0) / near.length);
    // Keep floating hubs apart so their names stay readable.
    for (let tries = 0; tries < 40; tries++) { const clash = [...this.nodes.values()].find(o => o.at && Math.hypot(o.at[0] - m[0], o.at[1] - m[1]) < 420); if (!clash) break; const a = Math.atan2(m[1] - clash.at[1], m[0] - clash.at[0]) + .7; m[0] = clash.at[0] + Math.cos(a) * 440; m[1] = clash.at[1] + Math.sin(a) * 440; }
    const c = document.createElement('canvas'), x = c.getContext('2d'), font = '700 84px "Overpass Variable", sans-serif'; x.font = font; const wide = Math.ceil(x.measureText(h.name).width) + 96; c.width = wide; c.height = 168;
    x.fillStyle = '#121c26'; x.fillRect(0, 0, wide, 168); x.strokeStyle = TYPES[h.kind === 'parent' ? 'family' : 'money'].color; x.lineWidth = 8; x.setLineDash([26, 16]); x.strokeRect(6, 6, wide - 12, 156); x.fillStyle = '#e9eff4'; x.font = font; x.textBaseline = 'middle'; x.fillText(h.name, 48, 90);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide / 168, 1), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false })); mesh.renderOrder = 12; mesh.visible = false; mesh.frustumCulled = false; this.city.scene.add(mesh);
    return { ...h, hub: true, at: [m[0], m[1], HUB_HEIGHT], mesh, aspect: wide / 168, show: 0, color: '#e9eff4' };
  }

  // ---- what is lit
  of(id) { return this.links.filter(l => this.filters.isOn('links', l.type) && (l.from === id || l.to === id)); }
  other(l, id) { return this.nodes.get(l.from === id ? l.to : l.from); }
  route(a, b) {
    const seen = new Map([[a, null]]), queue = [a];
    while (queue.length) { const id = queue.shift(); if (id === b) break; for (const l of this.of(id)) { const n = this.other(l, id).id; if (!seen.has(n)) { seen.set(n, { l, id }); queue.push(n); } } }
    if (!seen.has(b)) return null; const steps = []; for (let id = b; seen.get(id); id = seen.get(id).id) steps.unshift({ ...seen.get(id), to: id }); return steps;
  }
  setFocus(ids, links, frame = true) { this.focus = ids ? { ids: new Set(ids), links: new Set(links.map(l => l.i)) } : null; if (frame && ids?.length > 1) this.frame(); this.wake(); }
  focusOn(id, frame = true) { const ls = this.of(id); this.setFocus([id, ...ls.map(l => this.other(l, id).id)], ls, frame); }

  /** Go to an organization the way the site does, so its own building and panel behave as always. */
  open(id) {
    const n = this.nodes.get(id), near = this.city.selected?.area.id; $('hubPanel').hidden = true; if (n.hub) return this.openHub(n);
    const home = n.homes.find(h => h.area === near) ?? n.homes[0]; this.wanted = id;
    if (this.city.selected?.id === home.site) this.tab(id); else this.go(id, home.site);
  }
  tab(id) { const sel = this.city.selected, i = sel?.tenants.findIndex(t => t.id === id) ?? -1; if (i >= 0 && document.querySelector('#panel article h3')?.textContent !== sel.tenants[i].name) this.pick(sel, i); else this.panelChanged(); }
  /** Step aside while a page is open, and come back the same. `still` keeps the camera where the page put it. */
  rest(on, still = false) { if (!this.on) { this.resting = false; return; } this.resting = on; this.city.linking = !on; clearTimeout(this.later2); if (!on) { this.wasSelected = this.city.selected; this.still = still; if (this.wasSelected) this.panelChanged(); else this.setFocus(null); this.still = false; } this.wake(); }
  openHub(n) {
    if (this.city.selected) { this.wasSelected = null; $('close')?.click(); } if (small()) this.menu?.close();
    clearTimeout(this.later); this.later = setTimeout(() => { this.focusOn(n.id); this.hubOpen = n.id; const el = $('hubPanel'); el.innerHTML = `<button class="shut" aria-label="Close">×</button><h2>${esc(n.name)}</h2><p>${n.kind === 'parent' ? 'Parent organization' : n.kind === 'investor' ? 'Investor' : 'Organization'}, not based at a building on the map</p>${this.rows(n.id)}`; el.hidden = false; this.wire(el); el.querySelector('.shut').onclick = () => this.clear(); }, 30);
  }
  clear() { this.hubOpen = null; $('hubPanel').hidden = true; $('linkSteps').hidden = true; $('linkFrom').value = $('linkTo').value = ''; this.setFocus(null); }

  // ---- camera
  /** The part of a chosen organization's lines worth framing: its own city when most of them stay there, or every end when they mostly lead away. */
  close(ends) { const c = this.city.selected?.center; if (!c) return ends; const near = ends.filter(p => Math.hypot(p[0] - c[0], p[1] - c[1]) < 8000); return near.length < ends.length && near.length > ends.length * .7 && near.length > 6 ? near : ends; }
  frame() {
    const f = this.focus, map = this.map; if (!map || this.resting || this.still) return;
    // With nothing chosen, frame the well-connected core rather than every far corner, or every link where there are only a few.
    const linked = n => this.order.filter(q => (this.byLogo.get(q.l)?.length ?? 0) > n), mine = this.here ? linked(0).filter(q => q.s.area.id === this.here) : [], core = mine.length ? mine.filter(q => this.byLogo.get(q.l).length > 2) : linked(2);
    const pts = f ? this.close([...f.links].flatMap(i => this.links[i].ends.map(at0))) : (core.length > 3 ? core : mine.length ? mine : linked(0)).map(q => q.s.roof); if (!pts.length) return;
    clearTimeout(this.later2); this.later2 = setTimeout(() => {
      map.fire('mousedown'); map.setCenterClampedToGround(true);
      const tray = !$('filters').hidden, side = !!this.city.selected || !!this.hubOpen, wide = !small(), M = this.city.local.elements, lngLat = q => { const X = M[12] + q[0] * M[0], Y = M[13] + q[1] * M[5]; return [X * 360 - 180, 360 / Math.PI * Math.atan(Math.exp((1 - 2 * Y) * Math.PI)) - 90]; };
      const pad = wide ? { left: tray ? 440 : 20, right: side ? 350 : 20, top: 60, bottom: 110 } : { left: 0, right: 0, top: side ? 10 : 50, bottom: 58 + (side ? heights.half() : tray ? heights.half() : 50) + 14 };
      // Try the view on a copy of the camera, and correct it until every rooftop falls inside the free part of the screen, with room above for signs.
      const box = [pad.left + (side && wide ? 105 : 45), pad.top + (wide ? 150 : 120), innerWidth - pad.right - (side && wide ? 85 : 45), innerHeight - pad.bottom - 20], tr = map.transform.clone(), at = pts.map(q => lngLat(q)), mean = k => at.reduce((t, q) => t + q[k], 0) / at.length;
      tr.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); tr.setElevation(0); tr.setPitch(56); let zoom = map.getZoom() < 11 ? 11 : 13, center = { lng: mean(0), lat: mean(1) }; const LL = map.getCenter().constructor;
      for (let i = 0; i < 14; i++) {
        tr.setZoom(zoom); tr.setCenter(new LL(center.lng, center.lat)); const px = at.map(q => tr.locationToScreenPoint(new LL(...q))), x0 = Math.min(...px.map(q => q.x)), x1 = Math.max(...px.map(q => q.x)), y0 = Math.min(...px.map(q => q.y)), y1 = Math.max(...px.map(q => q.y));
        const P = tr, mid = new (px[0].constructor)(P.width / 2 + (x0 + x1) / 2 - (box[0] + box[2]) / 2, P.height / 2 + (y0 + y1) / 2 - (box[1] + box[3]) / 2), c = tr.screenPointToLocation(mid);
        center = { lng: c.lng, lat: c.lat }; zoom = clamp(zoom + Math.log2(Math.min(Math.max(80, box[2] - box[0]) / Math.max(60, x1 - x0), Math.max(80, box[3] - box[1]) / Math.max(60, y1 - y0))) * .6, map.getMinZoom(), 15.6);
      }
      map.easeTo({ center: [center.lng, center.lat], zoom, pitch: 56, padding: { left: 0, right: 0, bottom: 0, top: 0 }, duration: calm ? 0 : 1900, essential: true });
    }, 20);
  }
  wake() { this.map?.triggerRepaint(); }

  // ---- every frame
  before() { for (const [k, v] of Object.entries(this.held)) shared[k].value = v; }
  after(dt, map) {
    const c = this.city, sel = c.selected; if (!this.map) { this.map = map; this.pointer(); }
    this.held = { uDim: shared.uDim.value, uFlat: shared.uFlat.value };
    const on = this.on && !this.resting;
    if (on && c.measure) this.toggle(false);
    if (on && sel !== this.wasSelected) { this.wasSelected = sel; queueMicrotask(() => { if (sel) { this.hubOpen = null; $('hubPanel').hidden = true; $('linkSteps').hidden = true; if (this.wanted) this.tab(this.wanted); else this.panelChanged(true); this.wanted = null; } else if (!this.hubOpen && !this.keep) this.setFocus(null); this.keep = false; }); }
    const overview = on && !this.focus && !sel && !c.measure; if (!overview) this.peek = null; const f = on ? this.focus ?? this.peek : null; let moving = false;
    const ease = (a, b, rate) => { const n = a + (b - a) * (calm ? 1 : 1 - Math.exp(-dt * rate)); if (Math.abs(b - n) < .004) return b; moving = true; return n; };
    this.fade = ease(this.fade, f && !sel ? 1 : 0, 4); this.quiet = ease(this.quiet, overview ? 1 : 0, 4);
    shared.uDim.value *= 1 - Math.max(this.fade * .45, this.quiet * .5); shared.uFlat.value *= 1 - this.quiet * .6;
    const any = on || this.links.some(l => l.amt > 0); this.arcs.mesh.visible = any; if (!any && !this.lit) return moving;

    const e = c.view.elements, W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, b = map.getBearing() * Math.PI / 180, p = map.getPitch() * Math.PI / 180;
    const right = new THREE.Vector3(Math.cos(b), -Math.sin(b), 0), toward = new THREE.Vector3(-Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), Math.cos(p)), up = new THREE.Vector3().crossVectors(toward, right), facing = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, toward));
    const mc = c.toLocal(map.getCenter()), w = (x, y, z) => e[3] * x + e[7] * y + e[11] * z + e[15], pxm = 512 * 2 ** map.getZoom() * c.unit, scale = pxm * w(mc[0], mc[1], map.getCenterElevation());
    const project = q => { const k = w(...q); return k > 0 ? [((e[0] * q[0] + e[4] * q[1] + e[8] * q[2] + e[12]) / k * .5 + .5) * W, (.5 - (e[1] * q[0] + e[5] * q[1] + e[9] * q[2] + e[13]) / k * .5) * H] : null; };
    this.project = project;
    const at = n => n.spot ? [n.spot.roof[0], n.spot.roof[1], n.spot.roof[2] * n.spot.scale + Math.max(0, n.spot.lift)] : n.at;

    // The more lines are out at once, the fainter each one is, so the full view stays calm.
    const thin = clamp(165 / Math.max(1, this.links.filter(l => l.live).length), .62, 1);
    for (const l of this.links) {
      const passes = this.filters.linkPasses(l);
      const hub = l.ends.some(x => x.hub); l.live = on && !l.roofless && !c.measure && passes;
      const goal = !on || l.roofless || c.measure ? 0 : f ? (f.links.has(l.i) ? 1 : this.peek && passes && !hub ? .06 : 0) : !passes ? 0 : this.hover === l.i ? 1 : this.hover >= 0 ? .08 : hub ? 0 : (small() ? .24 : .46) * thin;
      l.amt = ease(l.amt, goal, 5); const A = at(l.ends[0]), B = at(l.ends[1]); l.h = hub ? 40 : height(A, B) * (1 + l.nth * .45);
      l.A = A; l.B = B; this.arcs.set(l.i, A, B, l.h, l.amt, l.seed, l.type === 'money' || l.type === 'client' || l.type === 'family');
    }
    this.arcs.flush(); const u = this.arcs.uniforms; u.uSize.value.set(W, H); u.uPxm.value = pxm; u.uWide.value = small() ? 1 - .4 * this.quiet : 1; u.uDash.value = 2 ** Math.round(Math.log2(30 / pxm)); if (on && !calm) { this.time += dt; moving = true; } u.uTime.value = this.time;

    // Signs: the lit organizations keep theirs, the rest step back.
    const front = sel?.logos[0]?.mesh, placed = [...this.nodes.values()].filter(n => n.hub && n.show > .3).flatMap(n => { const s = project(n.at), h = small() ? 21 : 26; return s ? [[s[0], s[1], h * n.aspect / 2 + 4, h / 2 + 4]] : []; }), lit = f && f.ids.size > 0; this.lit = false;
    for (const l of front ? sel.logos : []) { const s = project(l.mesh.position.toArray()), h = l.mesh.scale.x * pxm * w(mc[0], mc[1], map.getCenterElevation()) / Math.max(1e-6, w(...l.mesh.position.toArray())) / 2; if (s) placed.push([s[0], s[1], h * l.company.logo.aspect + 6, h + 6]); }
    if (lit || overview || this.wasLit) for (const q of this.order) {
      const own = this.byLogo.get(q.l) ?? [], live = own.filter(l => l.live).length, inFocus = lit && own.some(l => f.links.has(l.i)), chosen = q.s === sel, roomy = overview && !inFocus;
      const mine = inFocus || (overview && !lit && live > 0), clear = lit || overview;
      q.l.lit = ease(q.l.lit ?? 0, mine && !chosen && !(roomy && q.l.crowded) ? 1 : 0, 6); q.l.away = ease(q.l.away ?? 0, clear && !(mine && !q.l.crowded) && !chosen ? 1 : 0, 6); if (!mine) q.l.crowded = false; if (q.l.lit > 0 || q.l.away > 0) this.lit = true;
      const m = q.l.mesh; for (const x of m.material) x.depthTest = !(q.l.lit > 0); // a lit sign is never hidden behind a tower
      if (chosen || !q.s.area.group.visible) continue;
      if (q.l.lit > 0 || (mine && q.l.crowded)) {
        const a = q.l.company.logo.aspect, roof = at({ spot: q.s }), k = scale / Math.max(1e-6, w(...roof)), big = small() ? 36 : 46, plain = Math.min(big, (small() ? 17 : 21) + live * (small() ? 1.6 : 2.4)); q.l.px = ease(q.l.px ?? plain, overview ? plain : big, 6);
        const size = q.l.px / Math.sqrt(a) * (a > 1 ? 1.1 : 1) / k, hw = size * a * k / 2 + 4, hh = size * k / 2 + 4;
        let climb = 0; const s = project([roof[0], roof[1], roof[2]]); if (s) { const y = n => s[1] - (size * k * (.95 + n)), most = roomy ? 2.5 : 14; while (climb < most && placed.some(r => Math.abs(r[0] - s[0]) < r[2] + hw && Math.abs(r[1] - y(climb)) < r[3] + hh)) climb += .5; q.l.crowded = roomy && climb >= most; if (!q.l.crowded) placed.push([s[0], y(climb), hw, hh]); }
        if (q.l.crowded && !(q.l.lit > 0)) { m.visible = false; if (!q.s.logos.some(x => x.lit > 0)) q.s.beam.material.uniforms.uAmt.value = 0; this.lit = true; continue; }
        q.l.rise = ease(q.l.rise ?? climb, climb, 7);
        const P = new THREE.Vector3(...roof).addScaledVector(up, size * (.95 + q.l.rise)); m.position.copy(P); m.quaternion.copy(facing); m.scale.setScalar(size * (.6 + .4 * q.l.lit)); m.visible = true; for (const x of m.material) x.opacity = Math.max(q.l.lit, q.l.show * (1 - q.l.lit));
        const v = q.s.beam.material.uniforms; q.s.beam.visible = true; v.uA.value.set(...roof); v.uB.value.copy(P).addScaledVector(up, -size * .5); v.uAmt.value = .7 * q.l.lit; v.uRight.value.copy(right).multiplyScalar(7 / k);
        q.s.building.material.uniforms.uOwnDim.value = Math.max(q.s.building.material.uniforms.uOwnDim.value, 1.15 * q.l.lit);
      } else if (q.l.away > 0) { for (const x of m.material) x.opacity *= 1 - q.l.away; if (q.l.away === 1) m.visible = false; if (!q.s.logos.some(x => x.lit > 0)) q.s.beam.material.uniforms.uAmt.value *= 1 - q.l.away; }
    }
    // Places with nothing to show sink into the background, the way an industry filter does it.
    for (const s of c.shown) {
      const linked = s.logos.some(x => this.byLogo.get(x)?.some(l => l.live)); s.hush = ease(s.hush ?? 0, overview && !linked ? 1 : 0, 4); if (!s.hush) continue;
      const u = s.building.material.uniforms; u.uOwn.value *= 1 - .7 * s.hush; u.uOwnDim.value *= 1 - .65 * s.hush; u.uGlow.value *= 1 - .85 * s.hush; this.lit = true;
      if (s.fieldMesh) s.fieldMesh.material.uniforms.uDim.value *= 1 - .6 * s.hush; for (const m of s.lamps ?? []) m.material.uniforms.uAmt.value *= 1 - s.hush;
    }
    this.wasLit = this.lit;
    for (const n of this.nodes.values()) if (n.hub) {
      const used = this.links.some(l => (l.from === n.id || l.to === n.id) && l.amt > .1); n.show = ease(n.show, on && used ? (f || this.hover >= 0 ? 1 : .8) : 0, 5); n.mesh.visible = n.show > .01; if (n.show > 0) this.lit = true;
      if (n.mesh.visible) { const k = scale / Math.max(1e-6, w(...n.at)); n.mesh.position.set(...n.at); n.mesh.quaternion.copy(facing); n.mesh.scale.setScalar((small() ? 21 : 26) / k); n.mesh.material.opacity = n.show; }
    }
    return moving;
  }

  // ---- pointing at a line
  nearest(x, y) {
    if (!this.on || !this.project) return -1; let best = [9, -1];
    for (const l of this.links) { if (l.amt < .05) continue; let last = null; for (let i = 0; i <= 24; i++) { const t = i / 24, s = this.project([l.A[0] + (l.B[0] - l.A[0]) * t, l.A[1] + (l.B[1] - l.A[1]) * t, l.A[2] + (l.B[2] - l.A[2]) * t + 4 * l.h * t * (1 - t)]); if (s && last) { const dx = s[0] - last[0], dy = s[1] - last[1], k = clamp(((x - last[0]) * dx + (y - last[1]) * dy) / (dx * dx + dy * dy || 1)), d = Math.hypot(last[0] + dx * k - x, last[1] + dy * k - y); if (d < best[0]) best = [d, l.i]; } last = s; } }
    return best[1];
  }
  hubAt(x, y) { return [...this.nodes.values()].find(n => { if (!n.hub || n.show < .5) return false; const s = this.project(n.at), h = small() ? 21 : 26; return s && Math.abs(s[0] - x) < h * n.aspect / 2 + 4 && Math.abs(s[1] - y) < h / 2 + 5; }); }
  pointer() {
    const map = this.map, tip = $('linkTip'), box = () => { const c = map.getContainer(); return [c.clientWidth, c.clientHeight]; };
    map.on('mousemove', ev => {
      if (!this.on) return; const { x, y } = ev.point, hub = this.hubAt(x, y), at = hub ? null : this.city.pick(x, y, ...box()), o = at?.company ?? at?.spot.tenants.find(t => this.of(t.id).some(l => l.live));
      // Pointing at a place previews its links and hushes the rest.
      const id = !this.focus && !this.city.selected && o && this.of(o.id).some(l => l.live) ? o.id : null; if (id !== (this.peek?.id ?? null)) { const ls = id ? this.of(id).filter(l => l.live) : []; this.peek = id ? { id, ids: new Set([id, ...ls.map(l => this.other(l, id).id)]), links: new Set(ls.map(l => l.i)) } : null; this.wake(); }
      const i = hub || o ? -1 : this.nearest(x, y); if (i !== this.hover) { this.hover = i; this.wake(); }
      tip.hidden = i < 0 || map.isMoving(); if (i >= 0) { tip.innerHTML = this.say(this.links[i]); tip.style.transform = `translate(${Math.min(x + 14, innerWidth - 330)}px,${Math.min(y + 18, innerHeight - 90)}px)`; $('tip').hidden = true; }
      if (i >= 0 || hub) requestAnimationFrame(() => { map.getCanvas().style.cursor = 'pointer'; });
    });
    map.on('mouseout', () => { this.hover = -1; this.peek = null; tip.hidden = true; this.wake(); });
    // The site's own click handler runs first; this adds floating hubs and lines, which it knows nothing about.
    map.on('click', ev => {
      if (!this.on) return; const { x, y } = ev.point, hub = this.hubAt(x, y); if (hub) { this.keep = true; return this.openHub(hub); }
      if (this.city.pick(x, y, ...box())) return; const i = this.nearest(x, y);
      if (i >= 0) { const l = this.links[i]; this.keep = !!this.wasSelected; this.setFocus([l.from, l.to], [l]); } else if (this.focus && !this.wasSelected) this.clear();
    });
  }
  say(l) { return `<b>${esc(this.nodes.get(l.from).name)} and ${esc(this.nodes.get(l.to).name)}</b><span>${esc(l.detail)}</span>`; }

  // ---- panel
  rows(id) {
    const ls = this.of(id).sort((a, b) => Object.keys(TYPES).indexOf(a.type) - Object.keys(TYPES).indexOf(b.type)); if (!ls.length) return '<p class="none">No published connections found yet.</p>';
    const mine = this.nodes.get(id).homes?.map(h => h.area) ?? [], far = l => { const h = this.other(l, id).homes; return h && mine.length && !h.some(x => mine.includes(x.area)) ? `<i>In ${esc(this.areaName(h[0].area))}</i>` : ''; };
    return `<ul class="links">${ls.map(l => `<li><button data-id="${esc(this.other(l, id).id)}">${swatch(l.type)}<span><b>${esc(this.other(l, id).name)}</b>${esc(l.detail)}${l.roofless ? ' Same building.' : ''}${far(l)}${l.how === 'opened page' ? '' : '<i>Seen in search results only, not double-checked</i>'}</span></button>${safe(l.source) ? `<a href="${safe(l.source)}" target="_blank" rel="noopener" aria-label="Source: ${esc(this.nodes.get(l.from).name)} and ${esc(this.nodes.get(l.to).name)}">Source</a>` : ''}</li>`).join('')}</ul>`;
  }
  wire(el) { el.querySelectorAll('.links button').forEach(b => { b.onclick = () => { this.open(b.dataset.id); }; }); }
  watchPanel() { new MutationObserver(() => { if (this.on && !$('panel').querySelector('.linkCard')) this.panelChanged(); }).observe($('panel'), { childList: true }); }
  panelChanged(first) {
    const el = $('panel'), sel = this.city.selected; el.querySelector('.linkCard')?.remove(); if (!this.on || this.resting || !sel) return;
    // A shared building with nobody chosen: show everyone's lines, but name none of them as the building's own.
    if (!el.querySelector('article')) { const ids = new Set(sel.tenants.map(t => t.id)), ls = this.links.filter(l => this.filters.isOn('links', l.type) && (ids.has(l.from) || ids.has(l.to))); this.setFocus([...ids, ...ls.flatMap(l => [l.from, l.to])], ls, ls.some(l => !l.roofless)); return; }
    const name = el.querySelector('article h3')?.textContent, o = sel.tenants.find(t => t.name === name) ?? sel.tenants[0], card = document.createElement('section'); card.className = 'linkCard'; card.innerHTML = `<h4>Connections</h4>${this.rows(o.id)}`; this.wire(card);
    const before = small() ? el.querySelector('article dl, article > .lead, article > .story') : el.querySelector('article > .lead, article > .story, article > details'); before ? before.before(card) : el.querySelector('article')?.append(card);
    this.focusOn(o.id, this.of(o.id).some(l => !l.roofless));
  }

  // ---- switching on and off, and the parts of the panel's Connections tab that need the lines
  toggle(on) {
    this.on = this.city.linking = on; $('linkBtn').setAttribute('aria-pressed', String(on)); $('hubPanel').hidden = true; $('linkTip').hidden = true; document.body.classList.toggle('linking', on); this.hover = -1; this.hubOpen = null; this.wasSelected = this.city.selected;
    const trains = $('trainBtn'); // live trains use similar colors, so they rest while the layer is on
    if (on) { this.hadTrains = trains.getAttribute('aria-pressed') === 'true'; if (this.hadTrains) trains.click(); } else if (this.hadTrains) { if (trains.getAttribute('aria-pressed') !== 'true') trains.click(); this.hadTrains = false; }
    if (on) { this.closeSearch(); if (this.city.measure) document.querySelector('#modes [data-mode=city]').click(); if (this.city.selected) this.panelChanged(); else { this.setFocus(null); this.frame(); } }
    else { clearTimeout(this.later2); this.clear(); $('panel').querySelector('.linkCard')?.remove(); } this.wake();
  }
  tray() {
    // One button, one panel: it draws the lines and opens the Connections tab, then puts both away.
    $('linkBtn').onclick = () => {
      if (small() && this.on && (this.city.selected || this.hubOpen || !this.menu?.isOpen())) { if (this.city.selected) $('close').click(); else if (this.hubOpen) this.clear(); this.menu?.open('ties'); this.frame(); return; }
      this.toggle(!this.on); if (!this.on) this.menu?.leave(); else if (!(small() && this.city.selected)) this.menu?.open('ties', true);
    };
    // On a phone the tabs are one row, so City also leaves this layer.
    document.querySelector('#modes [data-mode=city]').addEventListener('click', () => { if (small() && this.on) { this.toggle(false); this.menu?.close(); } });
    sheet($('hubPanel'), ['half', 'full'], 'half', () => { this.clear(); this.frame(); });
    $('tourBtn').addEventListener('click', () => { if (this.on) this.toggle(false); }, true);
    this.filters.onChange(() => {
      if (this.on) { if (this.city.selected) this.panelChanged(); else if (this.hubOpen) this.openHub(this.nodes.get(this.hubOpen)); else if ($('linkTo').value) this.find(); else if (this.focus) this.setFocus(null); } this.wake();
    });
    const linked = [...this.nodes.values()].filter(n => this.links.some(l => l.from === n.id || l.to === n.id)).sort((a, b) => a.name.localeCompare(b.name));
    for (const s of [$('linkFrom'), $('linkTo')]) { s.append(new Option('Choose', ''), ...linked.map(n => new Option(n.name, n.id))); s.onchange = () => { if ($('linkFrom').value && $('linkTo').value) this.menu?.lines(true); this.find(); }; }
    $('linkPath').onsubmit = ev => ev.preventDefault();
    for (const t of data.threads) if (this.nodes.has(t.start)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t.name; b.onclick = () => { this.menu?.lines(true); $('linkFrom').value = $('linkTo').value = ''; $('linkSteps').hidden = true; if (t.end) { $('linkFrom').value = t.start; $('linkTo').value = t.end; this.find(); } else this.open(t.start); }; $('linkThreads').querySelector('div').append(b); }
  }
  find() {
    const a = $('linkFrom').value, b = $('linkTo').value, out = $('linkSteps'); if (!a || !b) { out.hidden = true; return; }
    const go = () => {
      $('hubPanel').hidden = true; this.hubOpen = null; out.hidden = false;
      if (a === b) { out.innerHTML = '<li>Pick two different organizations.</li>'; return; }
      const steps = this.route(a, b); if (!steps) { out.innerHTML = '<li>No published chain between them, with the kinds switched on.</li>'; this.setFocus(null); return; }
      out.innerHTML = steps.map(s => `<li>${swatch(s.l.type)}<span><b>${esc(this.nodes.get(s.id).name)} to ${esc(this.nodes.get(s.to).name)}</b>${esc(s.l.detail)}</span></li>`).join('');
      this.menu?.reveal($('linkPath'));
      this.setFocus([a, ...steps.map(s => s.to)], steps.map(s => s.l));
    };
    if (this.city.selected) { this.keep = true; $('close').click(); setTimeout(go, 40); } else go();
  }
}

const LINES = ['<path d="M1 6H33"/>', '<path d="M1 6H33" stroke-dasharray="8 4"/>', '<path d="M1 3.5H33M1 8.5H33" stroke-width="1.6"/>', '<path d="M1 6H33" stroke-dasharray="9 4 2 4"/>', '<path d="M2 6H33" stroke-dasharray="0.1 6" stroke-linecap="round" stroke-width="4"/>'];
export function swatch(type) { return `<svg class="kindline" viewBox="0 0 34 12" aria-hidden="true" stroke="${TYPES[type].color}" stroke-width="2.6" fill="none">${LINES[TYPES[type].pattern]}</svg>`; }
