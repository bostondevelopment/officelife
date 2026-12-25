import * as THREE from 'three';
import { city } from './materials.js';

/** People outdoors. Everyone is a low-poly figure animated on the graphics card; routes live in a texture. */
const STEPS = 48;                                   // points kept per route
const POSE = { walk: 0, stand: 1, sit: 2, cheer: 3, throwing: 4, play: 5, push: 6, ride: 7 };
const PART = { body: 0, head: 1, legL: 2, legR: 3, armL: 4, armR: 5, backpack: 6, bag: 7, cap: 8, helmet: 9, coat: 10, chair: 11, bat: 12, hair: 13, suitcase: 14 };
const WEAR = { backpack: 1, bag: 2, cap: 4, helmet: 8, coat: 16, jacket: 0, wheelchair: 32, bat: 64, glove: 128, suitcase: 256 };
const SKIN = ['#f2cdb0', '#dba67f', '#b97a56', '#8a5636', '#5f3a26'], HAIR = ['#1d1712', '#3a2618', '#6b4425', '#b98d4f', '#8d8d8d'];

const random = seed => () => { seed = (seed * 16807) % 2147483647; return (seed & 0xfffffff) / 0xfffffff; };
const hashId = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 2147483646; return h + 1; };
const pack = hex => { const c = new THREE.Color(hex).convertLinearToSRGB(); return Math.round(c.r * 255) * 65536 + Math.round(c.g * 255) * 256 + Math.round(c.b * 255); };

/** One figure, 1.75 m tall, facing +x, feet at z=0. `simple` leaves out what cannot be seen in a packed stand. */
function figure(simple) {
  const pos = [], nor = [], part = [];
  const put = (g, id, x, y, z, sx, sy, sz) => {
    const q = g.index ? g.toNonIndexed() : g; q.scale(sx, sy, sz); q.translate(x, y, z); q.computeVertexNormals();
    pos.push(...q.attributes.position.array); nor.push(...q.attributes.normal.array); for (let i = 0; i < q.attributes.position.count; i++) part.push(id);
  };
  const box = () => new THREE.BoxGeometry(1, 1, 1), ball = () => new THREE.IcosahedronGeometry(1, simple ? 0 : 1), lump = () => new THREE.IcosahedronGeometry(1, 0);
  const tube = (top, low, n = 5) => new THREE.CylinderGeometry(top, low, 1, n).rotateX(Math.PI / 2);
  put(tube(1, .78, simple ? 5 : 8), PART.body, 0, 0, 1.13, .15, .22, .62);
  put(ball(), PART.head, .01, 0, 1.6, .125, .115, .145);
  if (!simple) put(lump(), PART.hair, -.025, 0, 1.655, .13, .125, .125);
  for (const s of [-1, 1]) {
    put(tube(1, .72, simple ? 3 : 5), s < 0 ? PART.legL : PART.legR, 0, s * .1, .43, .092, .092, .86);
    put(tube(.85, .7, simple ? 4 : 6), s < 0 ? PART.armL : PART.armR, 0, s * .27, 1.1, .066, .066, .62);
  }
  put(tube(1, 1, 5), PART.cap, .02, 0, 1.7, .135, .13, .08); put(box(), PART.cap, .16, 0, 1.675, .13, .18, .025);
  if (simple) put(box(), PART.backpack, -.22, 0, 1.17, .17, .31, .44);
  else {
    put(lump(), PART.helmet, 0, 0, 1.67, .165, .155, .12);
    put(box(), PART.backpack, -.22, 0, 1.17, .17, .31, .44); put(box(), PART.backpack, -.32, 0, 1.08, .06, .22, .2);
    put(box(), PART.bag, .02, .35, .62, .34, .09, .25);
    put(tube(1, 1.18, 6), PART.coat, 0, 0, .74, .165, .225, .5);
    put(box(), PART.chair, 0, 0, .52, .5, .5, .07); put(box(), PART.chair, -.26, 0, .82, .06, .5, .62); put(box(), PART.chair, .42, 0, .14, .24, .36, .05);
    for (const s of [-1, 1]) put(new THREE.CylinderGeometry(1, 1, 1, 8), PART.chair, -.05, s * .31, .32, .32, .05, .32);
    put(box(), PART.suitcase, -.5, .2, .4, .26, .42, .6); put(box(), PART.suitcase, -.42, .2, .86, .03, .2, .36);
    put(tube(1.3, .6, 6), PART.bat, 0, .27, .4, .035, .035, .85);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

const ROUTE = `uniform sampler2D uRoutes; uniform float uRows;
  vec3 spot(float row, float s){ float x=clamp(s,0.,1.)*${STEPS - 1}.; int i=int(min(floor(x), ${STEPS - 2}.)); int r=int(row+.5); vec2 a=texelFetch(uRoutes, ivec2(i,r), 0).xy, b=texelFetch(uRoutes, ivec2(i+1,r), 0).xy; vec2 d=b-a; return vec3(mix(a,b,x-float(i)), atan(d.y,d.x)); }`;
const TINT = `vec3 rgb(float c){ return vec3(floor(c/65536.), floor(mod(c,65536.)/256.), mod(c,256.))/255.; }`;
const LIGHT = `float light(vec3 n){ return .62 + .30*n.z + .22*dot(n.xy, vec2(-.48,-.74)); }`;

const VERTEX = `
  attribute float part; attribute vec4 aAt, aMove, aLook, aBody;
  uniform float uTime, uGrow, uShow, uSeated; varying vec3 vC; ${ROUTE} ${TINT} ${LIGHT}
  // aAt: x, y, z, heading. aMove: pose, seed, speed, route row (-1 = none). aLook: top, legs, skin, hair. aBody: worn items, start on route, side step, metres of route.
  mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
  bool wears(float bit){ return mod(floor(aBody.x/bit),2.) > .5; }
  void main(){
    vec3 p=position, n=normal; int id=int(part+.5), pose=int(aMove.x+.5); float s=aMove.y, t=uTime, size=uGrow*(.94+.12*fract(s*7.3)), gone=1.;
    vec3 at=aAt.xyz; float face=aAt.w;
    bool walks = aMove.w > -.5;
    if (walks) {
      float len=aBody.w, go=fract(aBody.y + t*abs(aMove.z)/len), k = aMove.z<0. ? 1.-go : go; vec3 r=spot(aMove.w, k);
      face = r.z + (aMove.z<0. ? 3.14159 : 0.); at.xy=r.xy+vec2(-sin(face),cos(face))*aBody.z*uGrow*smoothstep(0.,.12,go)*smoothstep(1.,.88,go);
      // Shrink away in doorways and at the edge of the lot.
      gone = smoothstep(0., 1.6, go*len)*smoothstep(0., 1.6, (1.-go)*len);
    }
    bool hide = (id==${PART.backpack}&&!wears(1.))||(id==${PART.bag}&&!wears(2.))||(id==${PART.cap}&&!wears(4.))||(id==${PART.helmet}&&!wears(8.))||(id==${PART.coat}&&!wears(16.))||(id==${PART.chair}&&!wears(32.))||(id==${PART.bat}&&!wears(64.))||(id==${PART.suitcase}&&!wears(256.));
    float swing=0., arms=0., bend=0., bob=0., stride=5.4;
    bool sits = pose==${POSE.sit}||pose==${POSE.ride};
    if (walks||pose==${POSE.play}) { float ph = t*stride*(.8+abs(aMove.z)*.22)+s*40.; if(pose==${POSE.play}) ph=t*9.*aMove.z+s*40.; float amp=pose==${POSE.play} ? .75*clamp(aMove.z,0.,1.) : .55; swing=sin(ph)*amp; arms=-swing; bob=abs(cos(ph))*.05*amp; }
    if (id==${PART.legL}||id==${PART.legR}) {
      float a = id==${PART.legL} ? swing : -swing;
      if (pose==${POSE.ride}) a=1.35; else if (pose==${POSE.sit}) a=1.5;
      p.z-=.86; p.xz=rot(a)*p.xz; n.xz=rot(a)*n.xz; p.z+=.86;
    }
    bool left = id==${PART.armL}, right = id==${PART.armR}||id==${PART.bat};
    if (left||right) {
      float a = left ? arms : -arms, wide=0.;
      if (pose==${POSE.stand}) a = right ? .5+.55*max(0.,sin(t*1.7+s*31.)) : .15;
      if (pose==${POSE.cheer}) { float wave=smoothstep(.75,.98,sin(t*.55-aAt.x*.02-aAt.y*.013)), clap=step(.55,fract(s*3.7)); a = mix(mix(.35,.9+.25*sin(t*11.+s*50.),clap), 2.9, wave); }
      if (pose==${POSE.throwing}) { float w=fract(t*.32+s); a = right ? mix(.3,2.7,smoothstep(.0,.25,w))*(1.-smoothstep(.3,.42,w)) : .3; }
      if (pose==${POSE.push}) a=1.05;
      if (pose==${POSE.ride}||pose==${POSE.sit}) a=.75+.2*sin(t*.9+s*20.)*(right?1.:0.);
      if (pose==${POSE.play}) a = right ? aBody.y : (aBody.z > 0. ? aBody.z : arms);
      p.z-=1.38; p.xz=rot(a)*p.xz; n.xz=rot(a)*n.xz; p.z+=1.38;
    }
    if (sits) p.z -= pose==${POSE.sit} ? .76 : (id==${PART.chair} ? 0. : .32);
    if (pose==${POSE.cheer}) { float wave=smoothstep(.75,.98,sin(t*.55-aAt.x*.02-aAt.y*.013)); p.z += wave*.3 - uSeated*(1.-wave)*.42; }
    if (pose==${POSE.stand}) p.x += .02*sin(t*.8+s*30.);
    p.z += bob; if (hide) p=vec3(0.);
    mat2 h=rot(face); p.xy=h*p.xy; n.xy=h*n.xy;
    vec3 top=rgb(aLook.x), skin=rgb(aLook.z), c=top;
    if (id==${PART.head}) c=skin; else if (id==${PART.hair}) c=rgb(aLook.w); else if (id==${PART.legL}||id==${PART.legR}) c=rgb(aLook.y);
    else if (id==${PART.backpack}) c=mix(rgb(aLook.y)*1.5, vec3(.95,.55,.2), step(.6,fract(s*11.)));
    else if (id==${PART.bag}) c=vec3(.34,.24,.17); else if (id==${PART.cap}) c = wears(128.) ? rgb(aLook.w) : mix(vec3(.10,.17,.32), top*.8, step(.6,fract(s*9.)));
    else if (id==${PART.helmet}) c=vec3(1.,.82,.2); else if (id==${PART.chair}) c=vec3(.42,.5,.58); else if (id==${PART.suitcase}) c=mix(rgb(aLook.y)*1.3, vec3(.62,.22,.2), step(.55,fract(s*13.))); else if (id==${PART.bat}) c=vec3(.85,.66,.42);
    if ((left||right) && id!=${PART.bat} && position.z<.88) c=skin;
    vC = c*light(n);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(at+p*size*gone*uShow, 1.);
  }`;
const FRAGMENT = `uniform float uDim; varying vec3 vC; void main(){ gl_FragColor=vec4(vC*uDim,1.); }`;

const shared = () => ({ uTime: city.uTime, uGrow: { value: 1.6 }, uShow: { value: 0 }, uDim: { value: 1 }, uSeated: { value: 0 }, uRoutes: { value: null }, uRows: { value: 1 } });
let full, light;

class Crowd {
  constructor(list, uniforms, { simple = false } = {}) {
    const base = simple ? (light ??= figure(true)) : (full ??= figure(false)), g = new THREE.InstancedBufferGeometry(), n = list.length;
    for (const k of ['position', 'normal', 'part']) g.setAttribute(k, base.attributes[k]);
    this.at = new Float32Array(n * 4); this.move = new Float32Array(n * 4); this.body = new Float32Array(n * 4); const look = new Float32Array(n * 4);
    list.forEach((p, i) => { this.at.set(p.at, i * 4); this.move.set(p.move, i * 4); this.body.set(p.body, i * 4); look.set(p.look, i * 4); });
    const add = (k, a) => { const b = new THREE.InstancedBufferAttribute(a, 4); g.setAttribute(k, b); return b; };
    this.buffers = [add('aAt', this.at), add('aMove', this.move), add('aBody', this.body)]; add('aLook', look);
    g.instanceCount = n; this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  touch() { for (const b of this.buffers) b.needsUpdate = true; }
}

/** Every person, ball and ambulance at one site, chosen by the site's activity record. */
export class SiteLife {
  constructor(site, tenants, activity, casts, ground) {
    this.uniforms = shared(); this.group = new THREE.Group(); this.group.position.z = ground; this.group.visible = false; this.show = 0; this.dynamic = [];
    const rnd = random(hashId(site.id)), any = a => a[Math.floor(rnd() * a.length) % a.length], people = [];
    const colors = tenants.flatMap(t => t.colors ?? []), kinds = Object.entries(activity.cast), whole = kinds.reduce((s, k) => s + k[1], 0);
    const castFor = () => { let r = rnd() * whole; for (const [id, w] of kinds) if ((r -= w) <= 0) return casts[id]; return casts[kinds[0][0]]; };
    const dress = (cast, extra = 0) => {
      const worn = rnd() < cast.chance ? cast.wears.filter(w => w !== 'wheelchair').reduce((s, w) => s | WEAR[w], 0) : 0, tops = cast.id === 'fan' && colors.length ? colors : cast.tops;
      return { look: [pack(any(tops)), pack(any(cast.legs)), pack(any(SKIN)), pack(any(HAIR))], worn: worn | extra };
    };
    const person = (cast, { at = [0, 0, 0, 0], pose = POSE.stand, speed = 0, row = -1, start = 0, side = 0, len = 1, extra = 0 } = {}) => {
      const d = dress(cast, extra); people.push({ at, move: [pose, rnd(), speed, row], look: d.look, body: [d.worn, start, side, len] });
    };

    // ---- walkers
    const routes = site.life.routes.map(([, , ...xy]) => sample(xy)).filter(r => r.len > 4), rows = routes.map(r => r.points);
    const metres = routes.reduce((s, r) => s + r.len, 0), want = Math.min(1500, activity.busy * (metres / 24 + site.life.routes.length * .6 + 10));
    for (let i = 0; routes.length && people.length < want && i < 4000; i++) {
      const row = Math.floor(rnd() * routes.length) % routes.length, r = routes[row], way = rnd() < .5 ? -1 : 1, start = rnd(), speed = way * (1.15 + rnd() * .55), cast = castFor();
      const opt = { row, len: r.len, start, speed, pose: POSE.walk };
      if (cast.wears.includes('wheelchair') && rnd() < cast.chance && casts.nurse) {
        const slow = way * .95; person(cast, { ...opt, speed: slow, pose: POSE.ride, extra: WEAR.wheelchair }); person(casts.nurse, { ...opt, speed: slow, pose: POSE.push, start: start - 1.35 / r.len });
      } else if (rnd() < activity.groups) {
        const n = 2 + Math.floor(rnd() * 3); for (let k = 0; k < n; k++) person(k ? castFor2(cast) : cast, { ...opt, side: (k % 2 ? 1 : -1) * (.42 + .1 * rnd()), start: start - Math.floor(k / 2) * 2.2 / r.len - rnd() * .3 / r.len });
      } else person(cast, { ...opt, side: (rnd() - .5) * 1.8 });
    }
    function castFor2(first) { const c = castFor(); return c.wears.includes('wheelchair') ? first : c; }

    // ---- people who stay put: friends talking, circles on the grass, frisbee, a class outdoors
    const balls = [], around = (x, y, r, n, pose, cast, gap = 0) => { const turn = rnd() * 6.28; for (let k = 0; k < n; k++) { const a = turn + (k + gap) / (n + gap) * Math.PI * 2; person(cast ?? castFor2(casts[kinds[0][0]]), { at: [x + Math.cos(a) * r, y + Math.sin(a) * r, 0, a + Math.PI], pose }); } };
    const spots = activity.game ? [] : site.life.spots.filter((s, i) => i < 46 * Math.min(1, activity.busy + .2));
    for (const [x, y, room, home] of spots) {
      const options = activity.gather.filter(g => (g !== 'frisbee' || room > 9) && (g !== 'class' || room > 7) && (g !== 'robots' || room > 3.5)); let kind = any(options);
      if (home && activity.gather.includes('circle')) kind = rnd() < .5 ? 'circle' : room > 9 ? 'frisbee' : 'chat';
      const more = home ? 2 : 0;
      if (kind === 'chat') around(x, y, 1.5, 2 + more + Math.floor(rnd() * 3), POSE.stand);
      else if (kind === 'circle') { around(x, y, 2.6, 4 + more + Math.floor(rnd() * 4), POSE.sit); if (home) around(x + 6, y + 2, 1.5, 3, POSE.stand); }
      else if (kind === 'robots') { this.robots ??= []; for (let k = 0; k < 2; k++) this.robots.push([x, y, 2.4 + k * 1.3, rnd() * 6.28]); around(x, y, 5.4, 3, POSE.stand); }
      else if (kind === 'class') { const a = rnd() * 6.28, c = Math.cos(a), s = Math.sin(a); person(casts.teacher, { at: [x, y, 0, a], pose: POSE.stand }); for (let k = 0; k < 11; k++) { const b = (k % 4 - 1.5) * .34, d = 4.2 + Math.floor(k / 4) * 2.1; person(casts.student, { at: [x + Math.cos(a + b) * d, y + Math.sin(a + b) * d, 0, a + b + Math.PI], pose: POSE.sit }); } }
      else { const a = rnd() * 6.28, d = Math.min(room - 1.5, 11), seed = rnd(); for (const k of [-1, 1]) { person(casts.student, { at: [x + Math.cos(a) * d * k, y + Math.sin(a) * d * k, 0, a + (k > 0 ? Math.PI : 0)], pose: POSE.throwing }); people.at(-1).move[1] = k < 0 ? seed : seed + 1.5; } balls.push({ a: [x - Math.cos(a) * d, y - Math.sin(a) * d], b: [x + Math.cos(a) * d, y + Math.sin(a) * d], seed, disc: 1 }); }
    }

    this.rows = rows; if (rows.length) this.routeTexture(rows);
    // Two versions of the crowd: detailed figures up close, simple ones from farther away.
    if (people.length) this.crowds = [new Crowd(people, this.uniforms), new Crowd(people, this.uniforms, { simple: true })].map(c => this.add(c));
    this.grounds(site, activity);
    if (balls.length) this.discs(balls);
    if (this.robots) this.walkingRobots(this.robots);
    if (activity.pitches === 'soccer') for (const p of site.life.pitches) this.dynamic.push(new Kickabout(this, p, casts.student, dress, rnd));
    if (activity.game === 'baseball' && site.home) { this.dynamic.push(new Baseball(this, site, dress, casts, colors)); this.stands(site, dress, casts.fan, casts.steward, rnd); }
    if (activity.vehicles) this.vehicles(site, activity.vehicles);
    this.count = people.length;
  }

  add(crowd) { this.group.add(crowd.mesh); return crowd; }

  routeTexture(rows) {
    const d = new Float32Array(rows.length * STEPS * 4); rows.forEach((r, j) => r.forEach((p, i) => { d[(j * STEPS + i) * 4] = p[0]; d[(j * STEPS + i) * 4 + 1] = p[1]; }));
    const t = new THREE.DataTexture(d, STEPS, rows.length, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; this.uniforms.uRoutes.value = t;
  }

  /** Footpaths, marked pitches and trees, so open ground reads as a place. */
  grounds(site, activity) {
    const { paths = [], pitches, trees = [] } = site.life, pos = [];
    for (const xy of paths) for (let i = 0; i + 3 < xy.length; i += 2) {
      const [ax, ay, bx, by] = xy.slice(i, i + 4), l = Math.hypot(bx - ax, by - ay) || 1, dx = (bx - ax) / l * 1.3, dy = (by - ay) / l * 1.3;
      const a = [ax - dy - dx, ay + dx - dy], b = [ax + dy - dx, ay - dx - dy], c = [bx + dy + dx, by - dx + dy], d = [bx - dy + dx, by + dx + dy];
      pos.push(...a, .05, ...b, .05, ...c, .05, ...a, .05, ...c, .05, ...d, .05);
    }
    const flat = (g, vertex, fragment) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = 4.5; this.group.add(m); };
    if (pos.length) flat(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), 'uniform float uShow; void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy, position.z-.4*(1.-uShow), 1.); }', 'uniform float uDim; void main(){ gl_FragColor=vec4(vec3(.235,.235,.255)*uDim,1.); }');
    if (activity.pitches && pitches.length) {
      const g = new THREE.BufferGeometry(), p = [], q = [];
      for (const [x, y, a, long, wide] of pitches) { const c = Math.cos(a), s = Math.sin(a), at = (u, v) => { p.push(x + u * c - v * s, y + u * s + v * c, .1); q.push(u, v, long / 2, wide / 2); }; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) at(u * long / 2, v * wide / 2); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('q', new THREE.Float32BufferAttribute(q, 4));
      flat(g, 'attribute vec4 q; varying vec4 vQ; void main(){ vQ=q; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', `uniform float uDim, uShow; varying vec4 vQ; void main(){ if(uShow<.5) discard; vec2 e=vQ.zw-3.-abs(vQ.xy); float w=fwidth(vQ.x)+fwidth(vQ.y)+.05, inside=step(0.,min(e.x,e.y)), l=min(abs(min(e.x,e.y)), min(abs(vQ.x), abs(length(vQ.xy)-7.))); vec2 g=vec2(vQ.z-3.-abs(vQ.x)-12., abs(vQ.y)-14.); l=min(l, abs(max(g.x,g.y)));
        vec3 c=mix(vec3(.09,.27,.13), vec3(.12,.33,.16), step(.5,fract(vQ.x/12.))); c=mix(c, vec3(.8,.9,.82), smoothstep(.12+w,.12,l)*max(inside, smoothstep(.12+w,.12,abs(min(e.x,e.y))))*.7); gl_FragColor=vec4(c*uDim,1.); }`);
    }
    if (trees.length) {
      const trunk = new THREE.CylinderGeometry(.18, .28, 2.4, 5).rotateX(Math.PI / 2).toNonIndexed(), crown = new THREE.IcosahedronGeometry(2.3, 0), top = new THREE.IcosahedronGeometry(1.5, 0); trunk.translate(0, 0, 1.2); crown.scale(1, 1, 1.1); crown.translate(0, 0, 4); top.translate(.4, .3, 6.1);
      for (const g of [trunk, crown, top]) g.computeVertexNormals();
      const join = k => new Float32Array([trunk, crown, top].flatMap(g => [...g.attributes[k].array])), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(join('position'), 3)); g.setAttribute('normal', new THREE.BufferAttribute(join('normal'), 3));
      g.setAttribute('aTree', new THREE.InstancedBufferAttribute(new Float32Array(trees.flatMap(([x, y], i) => [x, y, (i * .618) % 1])), 3)); g.instanceCount = trees.length;
      flat(g, `attribute vec3 aTree; uniform float uTime, uShow; varying vec3 vC; ${LIGHT} void main(){ float s=.75+.6*aTree.z, a=aTree.z*40., c=cos(a), n=sin(a); vec3 p=position*s*uShow, m=normal; p.xy=mat2(c,n,-n,c)*p.xy; m.xy=mat2(c,n,-n,c)*m.xy; p.xy+=sin(uTime*.9+aTree.x)*.03*max(0.,p.z-2.); vC=(position.z<2.2 ? vec3(.24,.18,.14) : mix(vec3(.13,.32,.22), vec3(.24,.40,.20), aTree.z))*light(m); gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(aTree.xy,0.)+p,1.); }`, FRAGMENT);
    }
  }

  /** Fans in rows around the field, the odd steward among them, one wave rolling around the park. */
  stands(site, dress, fan, steward, rnd) {
    const list = [], [hx, hy] = site.home, a = site.toward * Math.PI / 180, look = [hx + Math.sin(a) * 25, hy + Math.cos(a) * 25];
    for (const [z, xy] of site.seats ?? []) {
      let left = rnd() * 1.4;
      for (let i = 0; i + 3 < xy.length; i += 2) {
        const dx = xy[i + 2] - xy[i], dy = xy[i + 3] - xy[i + 1], len = Math.hypot(dx, dy);
        for (; left < len; left += 1.25) { if (rnd() < .07) continue; const x = xy[i] + dx * left / len, y = xy[i + 1] + dy * left / len, d = dress(rnd() < .012 ? steward : fan); list.push({ at: [x, y, z, Math.atan2(look[1] - y, look[0] - x)], move: [POSE.cheer, rnd(), 0, -1], look: d.look, body: [d.worn, 0, 0, 1] }); }
        left -= len;
      }
    }
    if (!list.length) return;
    const own = { ...this.uniforms, uSeated: { value: 1 }, uGrow: { value: 1.6 } }; this.seated = own; this.add(new Crowd(list, own, { simple: true })); this.fans = list.length;
  }

  /** Frisbees: thrown back and forth without any work per frame. */
  discs(list) {
    const g = new THREE.InstancedBufferGeometry(), b = new THREE.CylinderGeometry(.2, .2, .05, 10).rotateX(Math.PI / 2); g.index = b.index; g.setAttribute('position', b.attributes.position);
    g.setAttribute('aPath', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(l => [...l.a, ...l.b])), 4)); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(list.map(l => l.seed)), 1)); g.instanceCount = list.length;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: `attribute vec4 aPath; attribute float aSeed; uniform float uTime, uGrow, uShow;
      void main(){ float w=uTime*.32+aSeed-.3, k=fract(w), odd=mod(floor(w*2.),2.); float u=smoothstep(0.,.8,fract(w*2.)); vec2 a=odd<.5?aPath.xy:aPath.zw, b=odd<.5?aPath.zw:aPath.xy; vec3 p=vec3(mix(a,b,u), (1.3+1.6*sin(u*3.1416))*uGrow); gl_Position=projectionMatrix*modelViewMatrix*vec4(p+position*uGrow*1.4*uShow,1.); }`, fragmentShader: `uniform float uDim; void main(){ gl_FragColor=vec4(vec3(1.,.95,.6)*uDim,1.); }` }));
    m.frustumCulled = false; m.renderOrder = 5; this.group.add(m);
  }

  /** Four-legged robots trotting in circles while their makers watch. */
  walkingRobots(list) {
    const pos = [], nor = [], leg = [], part = (x, y, z, sx, sy, sz, l) => { const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed(); g.translate(x, y, z); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) leg.push(l); };
    part(0, 0, .62, .95, .3, .2, 0); part(.55, 0, .68, .2, .22, .15, 5); [[.36, .2, 1], [.36, -.2, 2], [-.36, .2, 2], [-.36, -.2, 1]].forEach(([x, y, l]) => part(x, y, .28, .1, .08, .56, l));
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('leg', new THREE.Float32BufferAttribute(leg, 1)); g.setAttribute('aRobot', new THREE.InstancedBufferAttribute(new Float32Array(list.flat()), 4)); g.instanceCount = list.length;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: `attribute float leg; attribute vec4 aRobot; uniform float uTime, uGrow, uShow; varying vec3 vC; ${LIGHT} void main(){ vec3 p=position, n=normal; float w=uTime*7.+aRobot.w*9.; if(leg>.5&&leg<4.5){ float a=sin(w+(leg>1.5?3.14:0.))*.5, c=cos(a), s=sin(a); p.z-=.56; p.xz=mat2(c,s,-s,c)*p.xz; if(abs(position.x)>0.) p.x+=position.x*(1.-c); p.z+=.56; } p.z+=.03*abs(sin(w)); float a=aRobot.w+uTime*1.3/aRobot.z, f=a+1.5708; mat2 h=mat2(cos(f),sin(f),-sin(f),cos(f)); p.xy=h*p.xy; n.xy=h*n.xy; vC=(leg>4.5?vec3(.15,.17,.2):leg>.5?vec3(.2,.22,.26):vec3(1.,.8,.2))*light(n); gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(aRobot.xy+aRobot.z*vec2(cos(a),sin(a)),0.)+p*uGrow*uShow,1.); }`, fragmentShader: FRAGMENT }));
    m.frustumCulled = false; m.renderOrder = 5; this.group.add(m);
  }

  /** Ambulances (lights flashing) or taxis roll in from the street, stop at a door, and leave again. */
  vehicles(site, kind) {
    const ways = site.life.routes.filter(r => r[0] === 1).map(r => sample(r.slice(2))).filter(r => r.len > 24).sort((a, b) => b.len - a.len); if (!ways.length) return;
    const chosen = ways.slice(0, Math.min(3, ways.length)), box = [], tint = [], part = (x, y, z, sx, sy, sz, c) => { const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed(); g.translate(x, y, z); box.push([g.attributes.position.array, g.attributes.normal.array]); for (let i = 0; i < g.attributes.position.count; i++) tint.push(...c); };
    if (kind === 'ambulance') {
      part(-.6, 0, 1.55, 4, 2.1, 2.1, [.95, .97, 1, 0]); part(2, 0, 1.2, 1.5, 2, 1.4, [.95, .97, 1, 0]); part(-.6, 0, 1.25, 4.04, 2.14, .3, [.9, .16, .14, 0]); part(2.35, 0, 1.6, .85, 1.8, .5, [.12, .2, .28, 0]);
      part(1.3, .55, 2.75, .35, .6, .22, [1, .1, .1, 1]); part(1.3, -.55, 2.75, .35, .6, .22, [.2, .4, 1, 2]);
    } else { part(0, 0, .75, 4.4, 1.85, .7, [1, .78, .15, 0]); part(-.2, 0, 1.35, 2.3, 1.6, .6, [.13, .17, .22, 0]); part(-.2, 0, 1.68, 2, 1.55, .1, [1, .78, .15, 0]); part(-.2, 0, 1.85, .5, .9, .22, [1, .95, .7, 3]); }
    for (const x of [-1.8, 1.9]) for (const y of [-1, 1]) part(x, y, .4, .8, .25, .8, [.05, .06, .07, 0]);
    const g = new THREE.InstancedBufferGeometry(), join = i => new THREE.Float32BufferAttribute(box.flatMap(b => [...b[i]]), 3); g.setAttribute('position', join(0)); g.setAttribute('normal', join(1)); g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 4));
    g.setAttribute('aRide', new THREE.InstancedBufferAttribute(new Float32Array(chosen.flatMap((r, i) => [i, r.len, i * .37, 0])), 4)); g.instanceCount = chosen.length;
    const d = new Float32Array(chosen.length * STEPS * 4); chosen.forEach((r, j) => r.points.forEach((p, i) => { d[(j * STEPS + STEPS - 1 - i) * 4] = p[0]; d[(j * STEPS + STEPS - 1 - i) * 4 + 1] = p[1]; }));
    // Route points run door to street or street to door depending on how they were traced; start from the end nearer the edge of the lot.
    const t = new THREE.DataTexture(d, STEPS, chosen.length, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, uRoutes: { value: t } }, vertexShader: `attribute vec4 tint, aRide; uniform float uTime, uGrow, uShow; varying vec3 vC; ${ROUTE} ${LIGHT}
      void main(){ float len=aRide.y, T=len/7.*2.+14., w=mod(uTime+aRide.z*T,T), drive=len/7.; float k = w<drive ? smoothstep(0.,1.,w/drive) : w<drive+10. ? 1. : 1.-smoothstep(0.,1.,(w-drive-10.)/drive); k=1.-k*.86; vec3 r=spot(aRide.x,k); float a=r.z+3.14159, c=cos(a), s=sin(a), z=min(uGrow,1.45), on=smoothstep(0.,2.,w)*smoothstep(0.,2.,T-3.-w);
        vec3 p=position*z*uShow*on, n=normal; p.xy=mat2(c,s,-s,c)*p.xy; n.xy=mat2(c,s,-s,c)*n.xy; float f=step(.5,fract(uTime*2.2)); vC = tint.a<.5 ? tint.rgb*light(n) : tint.a>2.5 ? tint.rgb*1.3 : tint.rgb*(tint.a<1.5 ? .3+2.*f : .3+2.*(1.-f)); gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(r.xy,0.)+p,1.); }`, fragmentShader: FRAGMENT }));
    m.frustumCulled = false; m.renderOrder = 5; this.group.add(m); this.rides = chosen.length;
  }

  /** `px` is pixels per metre here. Figures grow a little when far away so you can still see them. */
  step(dt, on, px, dim, calm) {
    this.show = calm ? +on : Math.min(1, Math.max(0, this.show + (on ? 1.4 : -2.5) * dt)); this.group.visible = this.show > 0;
    if (!this.group.visible) return on;
    const u = this.uniforms; u.uShow.value = this.show * this.show * (3 - 2 * this.show); u.uGrow.value = Math.min(2.5, Math.max(1.25, 8.5 / (1.75 * px))); u.uDim.value = Math.min(1.1, dim);
    if (this.crowds) { const close = px * u.uGrow.value > 11; this.crowds[0].mesh.visible = close; this.crowds[1].mesh.visible = !close; }
    if (this.seated) this.seated.uGrow.value = Math.min(1.7, u.uGrow.value);
    for (const d of this.dynamic) d.step(calm ? 0 : dt, u.uGrow.value);
    return true;
  }
}

/** A flat list of x, y numbers, smoothed and resampled to evenly spaced points. */
function sample(xy) {
  let p = []; for (let i = 0; i < xy.length; i += 2) p.push([xy[i], xy[i + 1]]);
  if (p.length > 2) { const q = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; if (i) q.push([a[0] * .8 + b[0] * .2, a[1] * .8 + b[1] * .2]); if (i < p.length - 2) q.push([a[0] * .2 + b[0] * .8, a[1] * .2 + b[1] * .8]); } q.push(p.at(-1)); p = q; }
  const at = [0]; for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const len = at.at(-1), points = []; let j = 0;
  for (let i = 0; i < STEPS; i++) { const d = len * i / (STEPS - 1); while (j < p.length - 2 && at[j + 1] < d) j++; const k = (d - at[j]) / Math.max(1e-6, at[j + 1] - at[j]); points.push([p[j][0] + (p[j + 1][0] - p[j][0]) * k, p[j][1] + (p[j + 1][1] - p[j][1]) * k]); }
  return { len, points };
}

const ball = (group, r, color) => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), new THREE.MeshBasicMaterial({ color })); m.frustumCulled = false; m.renderOrder = 5; group.add(m); return m; };
const toward = (p, x, y, speed, dt) => { const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy), s = Math.min(d, speed * dt); if (d > .05) { p.x += dx / d * s; p.y += dy / d * s; p.face = Math.atan2(dy, dx); } p.run = d > .3 ? Math.min(1, speed / 6) : 0; return d; };

/** People whose moves depend on each other, so they are worked out one by one. */
class Squad {
  constructor(life, players) {
    // Players stand a little taller than the crowd so the play is easy to follow.
    this.uniforms = { ...life.uniforms, uGrow: { value: 2 } }; this.players = players; this.crowd = life.add(new Crowd(players.map(p => ({ at: [p.x, p.y, 0, 0], move: [POSE.play, Math.random(), 0, -1], look: p.look, body: [p.worn, 0, 0, 1] })), this.uniforms));
  }
  draw(grow) {
    this.uniforms.uGrow.value = grow;
    this.players.forEach((p, i) => { this.crowd.at.set([p.x, p.y, p.z ?? 0, p.face ?? 0], i * 4); this.crowd.move[i * 4 + 2] = p.run ?? 0; this.crowd.body[i * 4] = p.worn; this.crowd.body[i * 4 + 1] = p.arm ?? .15; this.crowd.body[i * 4 + 2] = p.arm2 ?? 0; });
    this.crowd.touch();
  }
}

/** Five a side on a sports pitch. */
class Kickabout {
  constructor(life, [x, y, a, long, wide], cast, dress, rnd) {
    this.f = { x, y, c: Math.cos(a), s: Math.sin(a), L: Math.min(long, 95) / 2 - 4, W: Math.min(wide, 60) / 2 - 3 }; this.rnd = rnd;
    const kit = ['#ff5a4d', '#4da3ff'].map(pack); this.men = [...Array(10)].map((_, i) => { const d = dress(cast); return { ...d, worn: 0, look: [kit[i % 2], pack('#f2f4f6'), d.look[2], d.look[3]], team: i % 2, u: (rnd() - .5) * 2 * this.f.L, v: (rnd() - .5) * 2 * this.f.W, x: 0, y: 0 }; });
    this.squad = new Squad(life, this.men); this.ball = ball(life.group, .16, '#ffffff'); this.b = { u: 0, v: 0, z: 0 }; this.owner = 0; this.kick();
  }
  kick() { const { L, W } = this.f, mates = this.men.map((m, i) => i).filter(i => this.men[i].team === this.men[this.owner].team ? i !== this.owner : this.rnd() < .25), to = mates[Math.floor(this.rnd() * mates.length)] ?? 0; this.to = to; this.t = 0; this.from = { ...this.b }; const m = this.men[to]; this.goal = { u: Math.max(-L, Math.min(L, m.u + (this.rnd() - .5) * 10)), v: Math.max(-W, Math.min(W, m.v + (this.rnd() - .5) * 8)) }; this.time = Math.max(.7, Math.hypot(this.goal.u - this.b.u, this.goal.v - this.b.v) / 13); }
  step(dt, small) {
    const grow = small * 1.2, { f, b } = this; this.t += dt; const k = Math.min(1, this.t / this.time);
    b.u = this.from.u + (this.goal.u - this.from.u) * k; b.v = this.from.v + (this.goal.v - this.from.v) * k; b.z = Math.sin(k * Math.PI) * this.time * .9;
    this.men.forEach((m, i) => {
      const lane = (i >> 1) / 4 - .5, gu = i === this.to ? this.goal.u : b.u * .55 + (m.team ? 1 : -1) * 7 + Math.sin(i * 2.4) * f.L * .4, gv = i === this.to ? this.goal.v : lane * 1.7 * f.W + Math.sin(this.t + i) * 2;
      const p = { x: m.u, y: m.v }; toward(p, Math.max(-f.L, Math.min(f.L, gu)), Math.max(-f.W, Math.min(f.W, gv)), i === this.to ? 6.5 : 3.4, dt); m.u = p.x; m.v = p.y; m.run = p.run; if (p.face !== undefined) m.turn = p.face;
      if (!p.run) m.turn = Math.atan2(b.v - m.v, b.u - m.u);
      m.x = f.x + m.u * f.c - m.v * f.s; m.y = f.y + m.u * f.s + m.v * f.c; m.face = (m.turn ?? 0) + Math.atan2(f.s, f.c);
    });
    if (k >= 1 && this.t > this.time + .35) { this.owner = this.to; this.kick(); }
    this.ball.position.set(f.x + b.u * f.c - b.v * f.s, f.y + b.u * f.s + b.v * f.c, (.2 + b.z) * grow); this.ball.scale.setScalar(grow * 1.3); this.squad.draw(grow);
  }
}

/** A ball game that never ends: pitches, swings, hits, fielding, throws to first and runners on the bases. */
class Baseball {
  constructor(life, site, dress, casts, colors) {
    const [hx, hy] = site.home, a = Math.PI / 2 - site.toward * Math.PI / 180; this.c = Math.cos(a); this.s = Math.sin(a); this.h = [hx, hy];
    // Local field: u runs from home plate to second base, v to the left (third base side).
    const B = 27.4, q = B / Math.SQRT2; this.bases = [[0, 0], [q, -q], [2 * q, 0], [q, q]]; this.mound = [18.4, 0];
    const home = { shirt: '#f7f7f4', legs: '#f1f1ec', cap: '#17294d' }, away = { shirt: '#8c97a3', legs: '#8c97a3', cap: '#7a1f2b' }, ump = { shirt: '#20262d', legs: '#5b646e', cap: '#14181d' };
    const make = (kit, u, v, worn = WEAR.cap | WEAR.glove) => { const d = dress(casts.fan); return { u, v, base: [u, v], x: 0, y: 0, worn, look: [pack(kit.shirt), pack(kit.legs), d.look[2], pack(kit.cap)] }; };
    this.field = [[18.4, 0], [-1.6, 0], [21, -17], [31, -9.5], [33, 9.5], [21, 17], [64, 34], [78, 0], [60, -36]].map(p => make(home, ...p));
    this.batter = make(away, 0, .95); this.batter.worn |= WEAR.bat; this.runners = [make(away, 0, 0), make(away, 0, 0), make(away, 0, 0)];
    this.umps = [make(ump, -3, .3), make(ump, 28, -24), make(ump, 28, 24), make(ump, 44, 4)]; this.next = make(away, -9, 13); this.next.worn |= WEAR.bat;
    this.coaches = [make(away, 16, -26), make(away, 16, 26)]; this.dugout = [...Array(7)].map((_, i) => make(i < 4 ? home : away, 4 + i * 1.6, i < 4 ? -23 - i * 1.6 : 0)); this.dugout.slice(4).forEach((p, i) => { p.u = 6 + i * 1.6; p.v = 25 + i * 1.6; });
    this.all = [...this.field, this.batter, ...this.runners, ...this.umps, this.next, ...this.coaches, ...this.dugout]; this.on = [null, null, null];
    this.squad = new Squad(life, this.all); this.ball = ball(life.group, .13, '#ffffff'); this.b = { u: 18.4, v: 0, z: 1.6 }; this.runners.forEach(r => { r.at = -1; }); this.state = 'set'; this.t = 0; this.outs = 0;
  }
  /** Move a runner along the bases to `goal` (4 = home). */
  run(r, dt) {
    if (r.at < 0) return; if (r.at >= r.goal) { r.run = 0; const p = this.bases[Math.round(r.at) % 4]; r.u = p[0] + (r.goal === 1 ? 0 : 0); r.v = p[1]; r.face = Math.atan2(-r.v, 10 - r.u); if (r.goal >= 4) r.at = -1; return; }
    r.at = Math.min(r.goal, r.at + 7.4 * dt / 27.4); const i = Math.min(3, Math.floor(r.at)), k = r.at - i, a = this.bases[i], b = this.bases[(i + 1) % 4]; r.u = a[0] + (b[0] - a[0]) * k; r.v = a[1] + (b[1] - a[1]) * k; r.face = Math.atan2(b[1] - a[1], b[0] - a[0]); r.run = 1;
  }
  fly(from, to, time, high) { this.path = { from: { ...from }, to, time, high, t: 0 }; }
  step(dt, small) {
    const grow = small * 1.45; this.t += dt; const { b, field, batter } = this, P = field[0], C = field[1]; let k = 1;
    if (this.path) { const p = this.path; p.t += dt; k = Math.min(1, p.t / p.time); b.u = p.from.u + (p.to.u - p.from.u) * k; b.v = p.from.v + (p.to.v - p.from.v) * k; b.z = p.from.z + (p.to.z - p.from.z) * k + Math.sin(k * Math.PI) * p.high; }
    const face = (p, u, v) => { p.face = Math.atan2(v - p.v, u - p.u); };
    const back = fast => field.forEach((p, i) => { const q = { x: p.u, y: p.v }; if (p !== this.chaser && !(p === this.cover)) { toward(q, ...p.base, fast, dt); p.u = q.x; p.v = q.y; p.run = q.run; if (q.run) p.face = q.face; else face(p, i ? b.u : 0, i ? b.v : 0); p.arm = .5; } });
    back(4.5); batter.run = 0; face(batter, 0, 0); batter.face = Math.atan2(-1, 0) ; C.arm = 1.1;
    if (this.state === 'set') {
      b.u = P.u; b.v = P.v; b.z = 1.35; P.arm = .9; P.arm2 = .9; batter.arm = 2.3 + .12 * Math.sin(this.t * 5); batter.arm2 = 2.1;
      if (this.t > 2.6) { this.state = 'wind'; this.t = 0; }
    } else if (this.state === 'wind') {
      const w = this.t / .8; P.arm = .9 + 2.6 * Math.min(1, w); P.arm2 = 1.3; b.u = P.u; b.v = P.v; b.z = 2.0; batter.arm = 2.5; batter.arm2 = 2.3;
      if (w >= 1) { this.state = 'pitch'; this.t = 0; this.hit = Math.random() < .46; this.fly({ u: 17.6, v: 0, z: 1.9 }, this.hit ? { u: .5, v: .1, z: 1 } : { u: -1.3, v: 0, z: .8 }, .55, .25); }
    } else if (this.state === 'pitch') {
      P.arm = Math.max(.2, 3.5 - this.t * 9); P.arm2 = .4; const sw = Math.min(1, Math.max(0, (this.t - .34) / .26)); if (this.hit || this.swing) { batter.arm = 2.5 - sw * 3.1; batter.arm2 = batter.arm; batter.face -= sw * -1.6; }
      if (k >= 1) { this.t = 0; this.swing = Math.random() < .4; if (this.hit) this.struck(); else { this.state = 'return'; this.fly({ u: -1.2, v: 0, z: 1 }, { u: 18, v: 0, z: 1.4 }, 1.1, 1.2); } }
    } else if (this.state === 'return') { batter.arm = 1; batter.arm2 = .9; if (k >= 1 && this.t > 1.5) { this.state = 'set'; this.t = 0; } }
    else if (this.state === 'live') {
      const c = this.chaser, d = this.path.to, q = { x: c.u, y: c.v }, left = toward(q, d.u, d.v, 7.6, dt); c.u = q.x; c.v = q.y; c.run = q.run; if (q.run) c.face = q.face; else face(c, b.u, b.v); c.arm = k > .75 ? 1.6 : .4;
      const f = this.cover; if (f && f !== c) { const g = { x: f.u, y: f.v }; toward(g, this.bases[1][0] - .4, this.bases[1][1] + .6, 6, dt); f.u = g.x; f.v = g.y; f.run = g.run; face(f, b.u, b.v); f.arm = 1.4; }
      if (k >= 1 && left < 1.2) { this.t = 0; if (this.caught) { this.batterOut(); } this.state = 'throw'; const to = this.caught || c === this.cover ? { u: 18, v: 0, z: 1.4 } : { u: this.bases[1][0], v: this.bases[1][1], z: 1.4 }; this.fly({ u: c.u, v: c.v, z: 1.7 }, to, Math.max(.5, Math.hypot(to.u - c.u, to.v - c.v) / 32), 2.4); }
    } else if (this.state === 'throw') {
      const c = this.chaser; c.run = 0; c.arm = Math.max(.3, 3 - this.t * 7); face(c, this.path.to.u, this.path.to.v);
      if (k >= 1 && this.t > 1) { const r = this.lead; if (r && r.goal === 1 && r.at < 1 && r.at >= 0 && !this.caught) r.at = -1; if (Math.hypot(b.u - 18, b.v) > 2) { this.fly({ ...b }, { u: 18, v: 0, z: 1.4 }, .9, 1.6); this.t = .2; } else { this.state = 'reset'; this.t = 0; } }
    } else if (this.state === 'reset') { this.chaser = this.cover = null; b.u = P.u; b.v = P.v; b.z = 1.3; if (this.t > 2.4) { batter.gone = false; this.state = 'set'; this.t = 0; } }
    for (const r of this.runners) this.run(r, dt); if (this.state !== 'live' && this.state !== 'throw') for (const p of this.umps) { p.run = 0; } for (const p of [...this.umps, ...this.coaches, ...this.dugout, this.next]) { face(p, b.u, b.v); p.arm = .2; } this.next.arm = 1.2 + .9 * Math.sin(this.t * 2.2);
    for (const p of this.all) { const off = p.at === -1 || p.gone; p.x = this.h[0] + p.u * this.c - p.v * this.s; p.y = this.h[1] + p.u * this.s + p.v * this.c; p.z = off ? -60 : .5; if (p.keep !== p.face) p.keep = p.face; }
    for (const p of this.all) { const f = p.face ?? 0; p.save = f; p.face = f + Math.atan2(this.s, this.c); }
    this.squad.draw(grow); for (const p of this.all) p.face = p.save;
    this.ball.position.set(this.h[0] + b.u * this.c - b.v * this.s, this.h[1] + b.u * this.s + b.v * this.c, .5 + b.z * grow); this.ball.scale.setScalar(grow * 1.25);
  }
  /** Bat meets ball: pick where it goes and who chases it. */
  struck() {
    const deep = Math.random() < .5, a = (Math.random() - .5) * 1.35, d = deep ? 52 + Math.random() * 30 : 20 + Math.random() * 16, to = { u: Math.cos(a) * d, v: Math.sin(a) * d, z: .4 };
    this.caught = deep && Math.random() < .4; if (this.caught) to.z = 2; this.fly({ u: .6, v: .2, z: 1 }, to, deep ? 3.1 : 1.3, deep ? 17 : 1.2);
    this.chaser = this.field.slice(2).reduce((m, p) => Math.hypot(p.u - to.u, p.v - to.v) < Math.hypot(m.u - to.u, m.v - to.v) ? p : m); this.cover = this.field[2];
    const step = deep && !this.caught ? 2 : 1; for (const r of this.runners) if (r.at >= 0) r.goal = this.caught ? r.goal : Math.min(4, Math.round(r.at) + step);
    const r = this.runners.find(x => x.at < 0); this.lead = r; if (r) { r.at = 0; r.goal = step; } this.batter.gone = true; this.state = 'live'; this.t = 0;
  }
  batterOut() { if (this.lead) this.lead.at = -1; }
}
