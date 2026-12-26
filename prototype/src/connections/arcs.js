import * as THREE from 'three';

// Each kind has its own color and its own line pattern, so color is never the only clue.
export const TYPES = {
  money: { name: 'Money', color: '#ffd166', pattern: 0 },
  people: { name: 'Shared people', color: '#7fd4ff', pattern: 1 },
  family: { name: 'Family tree', color: '#ff8fc0', pattern: 2 },
  partner: { name: 'Partners', color: '#7cf0a8', pattern: 3 },
  client: { name: 'Clients and tools', color: '#c3a6ff', pattern: 4 },
};
const STEPS = 56;

/** Arcs of light between rooftops, drawn in one call. Ends move with the buildings. */
export class Arcs {
  constructor(links) {
    const n = links.length, t = [], idx = [];
    for (let i = 0; i <= STEPS; i++) { t.push(i / STEPS, -1, 0, i / STEPS, 1, 0); if (i < STEPS) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    const g = this.geometry = new THREE.InstancedBufferGeometry(), inst = (name, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3)); g.setIndex(idx); g.instanceCount = n;
    this.a = inst('aA', 3); this.b = inst('aB', 3); this.tint = inst('aTint', 4); this.look = inst('aLook', 4);
    links.forEach((l, i) => { const c = new THREE.Color(TYPES[l.type].color).convertLinearToSRGB(); this.tint.setXYZW(i, c.r, c.g, c.b, TYPES[l.type].pattern); });
    this.uniforms = { uTime: { value: 0 }, uSize: { value: new THREE.Vector2(1, 1) }, uDash: { value: 60 }, uPxm: { value: 1 }, uWide: { value: 1 } };
    const arc = 'vec3 arc(float t){ vec3 p=mix(aA,aB,t); p.z+=4.*aLook.x*t*(1.-t); return p; }';
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aA, aB; attribute vec4 aTint, aLook; uniform vec2 uSize; uniform float uWide; varying vec4 vTint; varying vec3 vAt; varying vec3 vLook; ${arc}
        void main(){ float t=position.x, e=.004; mat4 m=projectionMatrix*modelViewMatrix; vec4 p=m*vec4(arc(t),1.), q0=m*vec4(arc(t-e),1.), q1=m*vec4(arc(t+e),1.);
          vec2 d=(q1.xy/max(q1.w,1e-6)-q0.xy/max(q0.w,1e-6))*uSize; d=length(d)>1e-5?normalize(d):vec2(1.,0.);
          float wide=mix(5.,9.,aLook.y)*uWide; p.xy+=vec2(-d.y,d.x)*position.y*wide/uSize*2.*p.w; gl_Position=p;
          float len=length(aB-aA)+aLook.x*1.2; vAt=vec3(t,position.y,t*len); vLook=vec3(p.w>0.?aLook.y:0.,aLook.z,aLook.w); vTint=aTint; }`,
      fragmentShader: `uniform float uTime, uDash, uPxm; varying vec4 vTint; varying vec3 vAt, vLook;
        void main(){ float s=abs(vAt.y), k=vTint.w, u=fract(vAt.z/uDash), on=1.;
          if(k>.5&&k<1.5) on=smoothstep(.66,.60,u)*smoothstep(0.,.06,u);
          else if(k>2.5&&k<3.5) on=max(smoothstep(.56,.50,u)*smoothstep(0.,.06,u), smoothstep(.12,.06,abs(u-.78)));
          else if(k>3.5) on=smoothstep(.17,.10,abs(fract(vAt.z/uDash*2.)-.5));
          float core=k>1.5&&k<2.5 ? smoothstep(.17,.08,abs(s-.34)) : smoothstep(.30,.14,s), glow=exp(-s*s*5.)*.26;
          float len=vAt.z/max(vAt.x,1e-4), p1=fract(uTime*140./max(len,500.)+vLook.y), p2=1.-fract(uTime*140./max(len,500.)+vLook.y+.5);
          float beat=exp(-pow((vAt.x-p1)*len*uPxm/7.,2.)); if(vLook.z<.5) beat=max(beat,exp(-pow((vAt.x-p2)*len*uPxm/7.,2.)));
          float ends=smoothstep(0.,.02,vAt.x)*smoothstep(1.,.98,vAt.x);
          float a=(core*on*.85+glow*(.35+.65*on))*ends*vLook.x+beat*exp(-s*s*4.)*vLook.x*vLook.x*1.1;
          if(a<.004) discard; gl_FragColor=vec4(mix(vTint.rgb,vec3(1.),beat*.75),a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
  }

  set(i, a, b, height, amount, seed, oneWay) { this.a.setXYZ(i, ...a); this.b.setXYZ(i, ...b); this.look.setXYZW(i, height, amount, seed, oneWay ? 1 : 0); }

  flush() { for (const a of [this.a, this.b, this.look]) a.needsUpdate = true; this.tint.needsUpdate = this.tint.version < 1; }
}

/** Lines between cities rise higher, so they still read as arcs from far out. */
export const height = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); return Math.min(620, Math.max(70, d * .27)) + Math.min(9000, Math.max(0, d - 4000) * .16); };
