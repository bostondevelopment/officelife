import * as THREE from 'three';

/** Shared by every building, so one change moves the whole city. */
export const city = {
  uFlat: { value: 1 }, uDim: { value: 1 }, uFocus: { value: new THREE.Vector3(0, 0, 1) }, uFocusAmt: { value: 0 }, uFar: { value: 0 }, uTime: { value: 0 }, uFrame: { value: new THREE.Vector4(0, 0, 9e3, 9e3) },
};
const INFO = `attribute vec4 info; vec4 unpackInfo(){ return vec4(info.xyz * vec3(.1, 1./65535., .1), mod(info.w, 2.)); }`;
export const SCENES = { office: 0, hospital: 1, classroom: 2, lab: 3, crowd: 4, gallery: 5, robots: 6, studio: 7, hotel: 8 };

export function buildingMaterial(tint, { scene = 'office', busy = .5, lit = 1 } = {}) {
  return new THREE.ShaderMaterial({
    defines: tint ? { PEOPLE: 1, SCENE: SCENES[scene] } : {},
    uniforms: { ...city, uOwn: { value: tint ? 1 : -1 }, uTint: { value: new THREE.Color(tint || '#000') }, uGlow: { value: tint ? 1 : 0 }, uOwnDim: { value: 1 }, uBusy: { value: busy }, uLit: { value: lit } },
    vertexShader: `
      attribute vec4 nor; attribute vec2 mid; ${INFO}
      uniform float uFlat, uFocusAmt, uOwn; uniform vec3 uFocus; uniform vec4 uFrame;
      varying vec4 vInfo; varying float vZ, vLight, vEdge, vNear, vHome;
      void main(){
        float d = distance(mid, uFocus.xy);
        vNear = uFocusAmt * (1. - smoothstep(uFocus.z*.55, uFocus.z, d));
        float s = uOwn >= 0. ? uOwn : uFlat * mix(1., .1, vNear);
        vec2 e = smoothstep(uFrame.zw - 60., uFrame.zw - 950., abs(mid - uFrame.xy));
        vEdge = uOwn >= 0. ? 1. : e.x * e.y;
        vInfo = unpackInfo(); vHome = step(1.5, info.w); vZ = position.z;
        vLight = vInfo.w > .5 ? 1. : .5 + .5 * dot(nor.xy, normalize(vec2(-.55,-.85)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, position.z * s * mix(.25,1.,vEdge), 1.);
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform float uGlow, uDim, uOwn, uOwnDim, uFar, uBusy, uLit;
      varying vec4 vInfo; varying float vZ, vLight, vEdge, vNear, vHome;
      float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      #ifdef PEOPLE
      uniform float uTime;
      float cap(vec2 p, vec2 a, vec2 b, float r){ vec2 q=p-a, d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r; }
      float blend(float a, float b, float k){ float x=max(k-abs(a-b),0.)/k; return min(a,b)-x*x*k*.25; }
      // A person in metres, feet at y=0. "way" is which side they face; a and b swing the arms, bend folds the elbows.
      float person(vec2 p, float way, float a, float b, float bend, float s){
        p.x *= way; p /= .93 + .13*s;
        float d = length((p-vec2(.025,1.60))*vec2(1.2,1.)) - .135;
        if (s > .55) d = blend(d, cap(p, vec2(-.06,1.62), vec2(-.10,1.43), .07), .05);
        else if (s < .15) d = min(d, length(p-vec2(-.13,1.70)) - .06);
        d = blend(d, cap(p, vec2(0.,1.36), vec2(.01,1.5), .05), .04);
        float t = blend(cap(p, vec2(-.07,1.29), vec2(.07,1.29), .085), cap(p, vec2(0.,.55), vec2(0.,1.15), .135), .12);
        d = blend(d, t, .05);
        for (int i=0;i<2;i++){ float q = i==0 ? a : b; vec2 sh=vec2(0.,1.30), el=sh+.28*vec2(sin(q),-cos(q)), ha=el+.26*vec2(sin(q+bend),-cos(q+bend)); d=min(d, min(cap(p,sh,el,.05), cap(p,el,ha,.042))); }
        return d;
      }
      float shade(float d, float soft){ return smoothstep(soft, -soft, d); }
      /** How much of the window light people and things block at wall position m (metres). */
      float crowd(vec2 m, float seed, float px){
        float lvl = floor(m.y/3.8), t = uTime, dark = 0.; 
        // Drawn half again as large as life, so people fill their windows.
        const float BIG = 1.5; vec2 p = vec2(m.x, m.y - lvl*3.8) / BIG; px /= BIG;
        float key = lvl*7.13 + seed*53.7;
        // Whoever is walking past: three lanes at different depths, crossing from window to window.
        for (int j=0;j<3;j++){
          float f=float(j), way = h(vec2(key,f+2.1))>.5 ? 1. : -1., pace=.75+.45*h(vec2(key,f+9.4)), len=11.+f*5.;
          float x = p.x - way*pace*t + 90.*h(vec2(key,f+4.7)), id=floor(x/len), s=h(vec2(id+f*31.,key));
          if (s > mix(.45, .85, uBusy)) continue;
          float at=(id+.5+(s-.36)*.8)*len, ph=t*5.2*pace+s*30., sw=sin(ph)*.55;
          float d=person(vec2(x-at, p.y-.02*abs(cos(ph))+f*.05), way, sw, -sw, .35, fract(s*17.));
          #if SCENE == 1
            // Now and then someone pushes a bed along the corridor.
            if (fract(s*23.) < .45) { vec2 b=vec2((x-at)*way-1.05, p.y); d=min(d, max(abs(b.x)-.72, abs(b.y-.82)-.07)); d=min(d, cap(b, vec2(-.25,.97), vec2(.55,.97), .11)); d=min(d, length(b-vec2(.62,1.04))-.12); d=min(d, max(abs(abs(b.x)-.6)-.03, abs(b.y-.45)-.36)); }
          #endif
          dark=max(dark, shade(d, px+.012+f*.02)*(.94-f*.17));
        }
        // Whoever belongs to this window: at a desk, chatting, on the phone, or just a plant.
        float col=floor(m.x/3.4), r=h(vec2(col+.5,key+1.3)), s=h(vec2(col*3.1,key+8.8)), way = s>.5?1.:-1.;
        vec2 q=vec2((m.x-(col+.5)*3.4)/BIG-(s-.5)*.3, p.y); float d=9., v=sin(t*.6+s*20.);
        #if SCENE == 4
          // Fans and visitors: a row of people, arms going up in waves.
          for (int i=0;i<3;i++){ float a=float(i)-1., k=fract(s*(7.+a*3.)), up=smoothstep(.2,.9,sin(t*2.1+m.x*.35+k*2.)); d=min(d, person(q-vec2(a*.62+(k-.5)*.1,-.12+up*.07), 1., mix(.15,2.75,up), mix(-.15,-2.75,up), .2, k)); }
        #elif SCENE == 1
        if (r < .24) {
          // A clinician beside a patient sitting up in bed, with a drip stand.
          d=person(q-vec2(-.42*way,0.), way, .7+.25*max(0.,v), .3, .7, fract(s*13.));
          vec2 b=vec2((q.x)*way-.38, q.y); d=min(d, max(abs(b.x)-.55, abs(b.y-.86)-.08)); d=min(d, cap(b, vec2(.32,1.0), vec2(.42,1.28), .13)); d=min(d, length(b-vec2(.45,1.52))-.12); d=min(d, max(abs(b.x-.72)-.016, abs(b.y-1.2)-.6)); d=min(d, max(abs(b.x-.66)-.06, abs(b.y-1.72)-.09));
        } else
        #elif SCENE == 6
        if (r < .20) {
          // A robot arm on its stand, reaching and turning, with someone watching.
          vec2 b=vec2(q.x*way,q.y); float a=.7+.5*sin(t*.9+s*20.), e=-.9+.6*sin(t*1.3+s*9.); vec2 j=vec2(.1,.55), k=j+.62*vec2(sin(a),cos(a)), m2=k+.5*vec2(sin(a-e+1.),cos(a-e+1.));
          d=min(max(abs(b.x-.1)-.24, abs(b.y-.25)-.27), min(cap(b,j,k,.085), cap(b,k,m2,.06))); d=min(d, length(b-k)-.11); d=min(d, min(cap(b,m2,m2+vec2(.10,-.13),.026), cap(b,m2,m2+vec2(-.05,-.15),.026))); d=min(d, person(q-vec2(-.62*way,0.), way, .7, .5, 1.1, fract(s*13.)));
        } else if (r < .32) {
          // A four-legged robot trotting on the spot.
          vec2 b=vec2(q.x*way,q.y-.02*abs(sin(t*6.))); d=max(abs(b.x)-.42, abs(b.y-.62)-.11); d=min(d, max(abs(b.x-.5)-.1, abs(b.y-.66)-.07));
          for (int i=0;i<4;i++){ float f=float(i), x=f<2.?-.32:.32, w=sin(t*6.+(f==0.||f==3.?0.:3.14))*.28; vec2 h2=vec2(x,.56), n2=h2+vec2(-.13+w*.4,-.27), z=n2+vec2(.12+w*.4,-.25); d=min(d, min(cap(b,h2,n2,.045), cap(b,n2,z,.035))); }
        } else
        #elif SCENE == 7
        if (r < .20) {
          // A camera on its tripod and its operator.
          vec2 b=vec2(q.x*way,q.y); d=max(abs(b.x-.2)-.2, abs(b.y-1.4)-.13); d=min(d, max(abs(b.x-.46)-.09, abs(b.y-1.4)-.08)); for (int i=0;i<3;i++) d=min(d, cap(b, vec2(.2,1.25), vec2(.2+(float(i)-1.)*.32,0.), .025)); d=min(d, person(q-vec2(-.36*way,0.), way, 1.35, 1.2, .5, fract(s*13.)));
        } else if (r < .34) {
          // On the air: at a desk with headphones and a microphone on an arm.
          vec2 b=vec2(q.x*way,q.y); d=person(q-vec2(-.25*way+v*.02,-.30), way, .9+.2*v, .5, 1.1, .3); d=min(d, abs(length(b-vec2(-.24,1.32))-.175)-.03); d=min(d, cap(b, vec2(.75,.8), vec2(.55,1.45), .022)); d=min(d, cap(b, vec2(.55,1.45), vec2(.12,1.25), .022)); d=min(d, cap(b, vec2(.12,1.25), vec2(.06,1.2), .055)); d=min(d, max(abs(b.x-.3)-.6, abs(b.y-.78)-.045));
        } else
        #elif SCENE == 8
        if (r < .20) {
          // A guest arriving with a rolling suitcase.
          vec2 b=vec2(q.x*way,q.y); d=person(q-vec2(.15*way,0.), way, .25+.5*max(0.,v), -.45, .1, fract(s*13.)); d=min(d, max(abs(b.x+.42)-.17, abs(b.y-.40)-.30)); d=min(d, cap(b, vec2(-.42,.68), vec2(-.14,.92), .022));
        } else if (r < .34) {
          // Two people at dinner, glasses going up now and then.
          float up=.9+.7*smoothstep(.6,.95,v); d=min(person(q-vec2(-.55,-.32),1.,up,.4,.9,s), person(q-vec2(.55,-.32),-1.,up,.4,.9,fract(s*9.))); d=min(d, max(abs(q.x)-.34, abs(q.y-.76)-.04)); d=min(d, max(abs(q.x)-.035, abs(q.y-.38)-.38));
        } else
        #elif SCENE == 5
        if (r < .34) {
          // Someone in front of a framed picture, now and then pointing at it.
          vec2 b=vec2(q.x*way,q.y); d=person(q-vec2(-.42*way,0.), way, .1+1.5*smoothstep(.7,.95,v), .1, .2, fract(s*13.));
          d=min(d, max(max(abs(b.x-.42)-.46, abs(b.y-1.55)-.36), -max(abs(b.x-.42)-.41, abs(b.y-1.55)-.31))); d=min(d, cap(b, vec2(.18,1.36), vec2(.42,1.68), .035)); d=min(d, cap(b, vec2(.42,1.68), vec2(.68,1.36), .035)); d=min(d, length(b-vec2(.68,1.74))-.05);
        } else if (r < .44) {
          // A statue on its stand.
          d=max(abs(q.x)-.24, abs(q.y-.35)-.35); d=min(d, person((q-vec2(0.,.7))/.72, way, 2.6, .9, .5, .9)*.72);
        } else
        #elif SCENE == 2
        if (vHome > .5 && r < .34) {
          // Dorm rooms: a small party, or someone on the bed with a guitar.
          if (s > .45) { for (int i=0;i<2;i++){ float k=float(i)-.5, beat=t*(3.6+k); d=min(d, person(q-vec2(k*.95+.05*sin(beat),.05*abs(sin(beat))), k>0.?-1.:1., 2.1+.5*sin(beat), .9+.6*cos(beat), .5, fract(s*(9.+k)))); } }
          else { vec2 b=vec2(q.x*way,q.y); d=max(abs(b.x)-.85, abs(b.y-.55)-.09); d=min(d, max(abs(b.x+.82)-.05, abs(b.y-.6)-.42)); d=min(d, length(b-vec2(-.25,1.46))-.13); d=min(d, cap(b, vec2(-.27,.75), vec2(-.25,1.2), .15)); d=min(d, cap(b, vec2(-.2,.72), vec2(.35,.78), .08)); d=min(d, length(b-vec2(-.02,.95))-.15); d=min(d, cap(b, vec2(0.,.97), vec2(.52,1.2), .03)); d=min(d, cap(b, vec2(-.22,1.18), vec2(.02+.03*sin(t*9.),.98), .045)); }
        } else if (vHome < .5 && r < .22) {
          // Someone teaching: arm up at the board, two heads watching.
          d=person(q-vec2(-.45*way,.04), way, 1.75+.35*v, .2, .35, fract(s*13.)); vec2 b=vec2(q.x*way,q.y);
          d=min(d, max(max(abs(b.x-.42)-.44, abs(b.y-1.72)-.27), -max(abs(b.x-.42)-.41, abs(b.y-1.72)-.24)));
          for (int i=0;i<2;i++){ vec2 e=b-vec2(.18+float(i)*.46,.92+.02*v); d=min(d, length(e)-.125); d=min(d, cap(e, vec2(-.02,-.32), vec2(.02,-.32), .17)); }
        } else
        #elif SCENE == 3
        if (r < .26) {
          // At the bench: bent to a microscope, or swirling a flask.
          vec2 b=vec2(q.x*way,q.y); d=person(q-vec2(-.3*way,-.05), way, .8, .55, 1.1, fract(s*13.));
          if (s > .5) { d=min(d, cap(b, vec2(.34,1.0), vec2(.22,1.42), .05)); d=min(d, cap(b, vec2(.42,.98), vec2(.38,1.22), .035)); d=min(d, max(abs(b.x-.36)-.16, abs(b.y-.96)-.03)); }
          else { vec2 e=b-vec2(.36+.03*sin(t*3.),1.3); d=min(d, max(abs(e.x)-.035, abs(e.y-.12)-.1)); d=min(d, max(abs(e.x)-.14+max(0.,e.y)*.9, abs(e.y+.04)-.11)); }
          d=min(d, max(abs(b.x-.3)-.62, abs(b.y-.88)-.045));
        } else
        #endif
        #if SCENE != 4
        if (r < .40) {
          float up=smoothstep(.80,.93,sin(t*.11+s*44.)), ty=sin(t*13.+s*9.)*.05*step(0.,sin(t*.9+s*7.));
          d=person(q-vec2(-.22*way+v*.015,-.30*(1.-up)), way, mix(.55+ty,.1,up), mix(.62-ty,.25+.2*v,up), mix(1.0,.5,up), fract(s*13.));
          vec2 o=q-vec2(.44*way,1.14); o.x+=o.y*.12*way; d=min(d, max(abs(o.x)-.028,abs(o.y)-.20)); d=min(d, max(abs(q.x-.47*way)-.03, abs(q.y-.85)-.12));
        } else if (r < .57) {
          float g=max(0.,sin(t*1.7+s*11.)), k=max(0.,-sin(t*1.7+s*11.));
          d=min(person(q-vec2(-.36,0.),1.,.25+g*.7,.1,.5+g*.9,s), person(q-vec2(.36,0.),-1.,.2+k*.6,.05,.4+k*1.,fract(s*9.)));
        } else if (r < .67) {
          d=person(q-vec2(sin(t*.23+s*30.)*.4,0.), sign(cos(t*.23+s*30.)+.001), .75, .1+.1*v, 2.35, fract(s*5.));
        } else if (r < .76) {
          for (int i=0;i<5;i++){ float a=(float(i)-2.)*.42+.03*v; vec2 e=vec2(sin(a),cos(a)); d=min(d, cap(q, vec2(0.,.75), vec2(0.,.8)+e*(.62-.07*abs(float(i)-2.)), .045)); }
        }
        #endif
        return max(dark, shade(d, px+.012)*.95);
      }
      #endif
      void main(){
        float roof = vInfo.w, seed = vInfo.y, top = vInfo.z;
        vec3 wall = mix(vec3(.050,.078,.105), vec3(.125,.175,.220), vLight);
        wall *= .72 + .5 * smoothstep(0., 90., vZ);
        vec3 c = mix(wall, vec3(.120,.165,.205) * (.85 + .4*seed), roof);
        // Lit windows; up close they are panes, far away they average to a glow.
        vec2 g = vec2(vInfo.x / 3.4, vZ / 3.8), f = fract(g), w = fwidth(g) + 1e-4;
        float pane = smoothstep(.16-w.x,.16+w.x,f.x)*smoothstep(.84+w.x,.84-w.x,f.x)*smoothstep(.24-w.y,.24+w.y,f.y)*smoothstep(.80+w.y,.80-w.y,f.y);
        float tall = smoothstep(10., 45., top), share = mix(.10, .34, tall) + uGlow*mix(.06, .24, uBusy); share *= uLit;
        float rnd = h(floor(g) + seed*91.7);
        float lit = step(1.-share, rnd) * (.45 + .55*h(floor(g)+7.3));
        float far = smoothstep(.35, 1.1, max(w.x, w.y));
        #ifdef PEOPLE
          vec2 m = vec2(vInfo.x, vZ), mw = fwidth(m); float px = max(mw.x, mw.y)*.7, see = smoothstep(.26, .10, max(mw.x, mw.y));
          if (see > 0. && pane*lit > .01 && roof < .5) pane *= 1. - see*.93*crowd(m, seed, px);
        #endif
        float glow = mix(pane*lit, share*.30, far) * (1.-roof);
        vec3 lamp = mix(vec3(1.,.80,.52), vec3(.66,.83,.95), step(.62, h(floor(g)*1.7+seed)) * (1.-far));
        lamp = mix(lamp, uTint, uGlow*.55);
        c += lamp * glow * .85;
        // Company buildings carry a lit crown and a tinted roof.
        c += uTint * uGlow * (smoothstep(5., 0., top - vZ)*(1.-roof)*.75 + roof*.16 + .05);
        c *= 1. + uFar * mix(.35, 1.15, smoothstep(12., 80., top));
        c *= uOwn >= 0. ? uOwnDim : uDim * mix(1., .75, vNear);
        gl_FragColor = vec4(mix(vec3(.043,.071,.098), c, vEdge), 1.);
      }`,
  });
}

/** Ground slab, pit and light shaft: walls cut from the lot outline. */
export function earthMaterial(kind, tint) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTint: { value: new THREE.Color(tint) }, uAmt: { value: 0 }, uDepth: { value: 1 } },
    vertexShader: `${INFO} varying vec4 vI; varying vec3 vP; void main(){ vI=unpackInfo(); vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 uTint; uniform float uAmt; varying vec4 vI; varying vec3 vP;
      void main(){ float z=vP.z; ${{
        slab: `vec3 c;
          if(vI.w>.5) c=vec3(.085,.125,.155)+uTint*.10;
          else { float wob=sin(vI.x*.13)*.7+sin(vI.x*.37)*.35, d=-z+wob;
            c = d<3.5 ? vec3(.20,.17,.15) : d<8. ? vec3(.145,.115,.10) : d<13. ? vec3(.105,.095,.10) : vec3(.07,.075,.09);
            c *= .85+.3*step(.5,fract(d*.55)); c += uTint*smoothstep(1.3,.4,-z)*1.2 + uTint*.35*smoothstep(-14.,-20.,z); }
          gl_FragColor=vec4(c,1.);`,
        pit: `vec3 c;
          if(vI.w>.5){ vec2 g=abs(fract(vP.xy/9.)-.5); float l=smoothstep(.44,.49,max(g.x,g.y)); c=uTint*(.28+.55*l); }
          else c=uTint*(.10+.75*pow(clamp(-z/22.,0.,1.),1.6))+vec3(.03,.035,.04);
          gl_FragColor=vec4(c*uAmt,1.);`,
        shaft: `float k=pow(1.-clamp(z,0.,1.),1.5); gl_FragColor=vec4(uTint, k*.34*uAmt);`,
        beam: ``,
      }[kind]} }`,
  });
  if (kind === 'shaft') Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  if (kind === 'pit') Object.assign(m, { side: THREE.BackSide, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 });
  return m;
}

export function beamMaterial(tint) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTint: { value: new THREE.Color(tint) }, uAmt: { value: 0 }, uRight: { value: new THREE.Vector3(1, 0, 0) }, uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() } },
    vertexShader: `uniform vec3 uRight, uA, uB; varying vec2 v; void main(){ v=position.xz; gl_Position=projectionMatrix*viewMatrix*vec4(mix(uA,uB,position.z)+uRight*position.x,1.); }`,
    fragmentShader: `uniform vec3 uTint; uniform float uAmt; varying vec2 v; void main(){ float x=abs(v.x); float a=exp(-x*x*7.)*.38+smoothstep(.22,.08,x)*.75; gl_FragColor=vec4(uTint,a*uAmt*(.45+.55*v.y)); }`,
  });
}

/** Shared points in a unit ball. Any first N of them fill the ball evenly, so every swarm reuses one buffer. */
export function swarmPoints(max) {
  const p = new Float32Array(max * 4); let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < max; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.cbrt(rnd()), q = Math.sqrt(1 - z * z) * r;
    p.set([q * Math.cos(a), q * Math.sin(a), z * r, rnd()], i * 4);
  }
  return p;
}

/** One organization's people (or open jobs) as a ball of lights. Up close each light is a little figure. */
export function swarmMaterial(tint) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: city.uTime, uTint: { value: new THREE.Color(tint) }, uHome: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uRadius: { value: 1 }, uAmt: { value: 0 }, uPx: { value: 1 }, uSize: { value: 5 }, uDim: { value: 1 } },
    vertexShader: `attribute vec4 dot4; uniform vec3 uHome, uCenter; uniform float uTime, uRadius, uAmt, uPx, uSize, uDim; varying float vA, vS;
      void main(){ vec3 p=dot4.xyz; float s=dot4.w, a=uTime*(.10+.10*s)*(s>.5?1.:-1.), c=cos(a), n=sin(a);
        p=vec3(p.x*c-p.y*n, p.x*n+p.y*c, p.z+.03*sin(uTime*.8+s*40.));
        float k=smoothstep(s*.55, s*.55+.45, uAmt); vec3 w=mix(uHome+vec3(p.xy*7.,0.), uCenter+p*uRadius, k); w.xy+=vec2(sin(k*3.1416+s*9.),cos(k*3.1416+s*7.))*sin(k*3.1416)*uRadius*.35;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(w,1.);
        float px=uSize*uPx; vS=px; gl_PointSize=clamp(px, 1.6, 40.); vA=(.35+.65*s)*smoothstep(0.,.08,uAmt)*uDim*min(1.,.35+px*.35); }`,
    fragmentShader: `uniform vec3 uTint; varying float vA, vS; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p);
        float glow=smoothstep(.5,.0,d); float head=length(p-vec2(0.,-.27))-.12, body=max(abs(p.x)-.13+.1*max(0.,p.y), abs(p.y-.12)-.26);
        float man=smoothstep(.05,-.02,min(head,body)); float a=mix(glow, man+glow*.12, smoothstep(9.,16.,vS));
        gl_FragColor=vec4(mix(uTint, vec3(1.), .25*glow), a*vA); }`,
  });
}

/** Ballpark grass with mowing stripes. */
export function fieldMaterial(home, toward) {
  const a = Math.PI / 2 - (toward ?? 0) * Math.PI / 180;
  return new THREE.ShaderMaterial({ defines: home ? { DIAMOND: 1 } : {}, uniforms: { uHome: { value: new THREE.Vector4(...(home ?? [0, 0]), Math.cos(a), Math.sin(a)) }, uCenter: { value: new THREE.Vector2() }, uDim: { value: 1 } },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec4 uHome; uniform vec2 uCenter; uniform float uDim; varying vec3 vP; void main(){ vec2 p=vP.xy-uCenter; float s=step(.5,fract((p.x+p.y)*.06)); vec3 c=mix(vec3(.10,.36,.13),vec3(.15,.46,.17),s); c*=1.25-.5*smoothstep(10.,80.,length(p));
      #ifdef DIAMOND
        // q runs from home plate (0,0) through second base; edges soften with distance.
        vec2 d=vP.xy-uHome.xy, q=vec2(d.x*uHome.z+d.y*uHome.w, -d.x*uHome.w+d.y*uHome.z); float w=max(fwidth(q.x),fwidth(q.y))+.02, r=length(q), fair=q.x-abs(q.y);
        vec2 b=vec2(q.x+q.y, q.x-q.y)*.70711; float sq=max(abs(b.x-13.7),abs(b.y-13.7));
        float dirt=smoothstep(w,-w,length(q-vec2(18.4,0.))-28.9)*smoothstep(-2.4-w,-2.4+w,fair); dirt*=smoothstep(12.2-w,12.2+w,sq); dirt=max(dirt,smoothstep(w,-w,r-4.)); dirt=max(dirt,smoothstep(w,-w,length(q-vec2(18.4,0.))-2.7));
        c=mix(c, vec3(.50,.30,.18), dirt);
        float line=smoothstep(.16+w,.16,min(abs(b.x),abs(b.y)))*step(1.4,q.x)*smoothstep(0.,.3,max(b.x,b.y)); vec2 g=abs(b-27.4*step(13.7,b)); float bag=smoothstep(.5+w,.5,max(g.x,g.y))*step(sq,15.);
        c=mix(c, vec3(.95), max(line*.85, bag));
      #endif
      gl_FragColor=vec4(c*uDim,1.); }` });
}

/** Light cones: `sweep` turns them into searchlights. */
export function lampMaterial(tint) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTint: { value: new THREE.Color(tint) }, uAmt: { value: 1 } },
    vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 uTint; uniform float uAmt; varying vec2 v; void main(){ gl_FragColor=vec4(uTint, pow(v.y,2.2)*.15*uAmt); }` });
}
