// AEGIS. A barrier of cells raised round the knight: a dome of six-sided panes in a lattice of light, built from the
// ground up a cell at a time, and for a few seconds nothing that strikes it gets through.
//
// The lattice is a honeycomb laid on the plane and carried up onto the dome by the one projection that keeps a
// hexagon a hexagon (stereographic): the cells are true everywhere, and only grow finer toward the foot. A cell is the
// unit of everything the barrier does. Each pane is a flat mirror tilted its own way, tinted by its own thickness of
// film (materials/06_thinfilm); a blow lights the panes it lands on and drives them in, a ring runs out from it cell
// to cell, and current crawls the lattice round the place. What struck it gets the current back.
// While it stands the blade wakes too: labradorite's lamellar flash (minerals/14_labradorite) runs over the steel.
import type { IUniform } from 'three';
import { Sound } from '../audio/sound';
import { R, RS, TAU } from '../core/math';
import type { Patch } from '../engine/materials';
import { FX } from '../engine/particles';
import { Foes } from '../foes/foes';
import type { Hero } from '../hero/hero';
import { arcBolt } from './arc';
import { FX_PARS, NOISE3 } from './shared-glsl';
import { VFX, type Fx } from './stage';
import { FILM, SCHILLER } from './thinfilm-glsl';

const RAD = 1.8, TALL = 2.15, LIFE = 5.2;

//   uK.x: radius (m).  uK2, uCa, uCb: the last three blows (x, z of where each landed, from the centre; its age then)
const AEGIS = /* glsl */ `${FX_PARS}${NOISE3}${FILM}
const float CELLS = 5.6;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed)*43758.5453); }
vec4 hexc(vec2 p){
  const vec2 s = vec2(1., 1.7320508);
  vec4 hC = floor(vec4(p, p - vec2(.5, 1.))/s.xyxy) + .5;
  vec4 h = vec4(p - hC.xy*s, p - (hC.zw + .5)*s);
  return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hC.xy) : vec4(h.zw, hC.zw + .5);
}
float hexd(vec2 p){ p = abs(p); return max(dot(p, vec2(.5, .8660254)), p.x); }
vec3 mirrored(vec3 r){
  float up = r.y*.5 + .5;
  vec3 dome = mix(vec3(.035, .07, .17), vec3(.2, .36, .78), up*up);
  float lamps = pow(max(0., 1. - abs(r.y - .1)*3.2), 3.)*smoothstep(.35, .7, grain(r*4.2 + 3.));
  return dome + vec3(1.25, .6, .2)*lamps*.9;
}
// one blow, on the cell centred at nc, seen at n: x the cell's own flash, y the thin ring as it crosses, z current in its edges
vec3 blow(vec3 n, vec3 nc, vec3 k, float tick, vec2 id){
  float th = uAge - k.z;
  if (th < 0. || th > 1.7) return vec3(0.);
  vec3 hd = normalize(vec3(k.x*.8, .6, k.y*.8));
  float ac = acos(clamp(dot(nc, hd), -1., 1.)), ap = acos(clamp(dot(n, hd), -1., 1.));
  float thud = exp(-ac*ac*9.)*exp(-th*5.5);
  float wave = exp(-sq((ac - 2.9*th)*3.4))*exp(-th*2.3);
  float ring = exp(-sq((ap - 2.9*th)*15.))*exp(-th*2.8);
  float zap = step(.52, h21(id + tick))*exp(-ac*ac*1.3)*exp(-th*3.2);
  return vec3(thud + wave*.3, ring, zap);
}
// the barrier where the ray crosses the sphere at p (unit): the light it sends to the eye, and how much of what is behind it it keeps
vec4 film(vec3 p, float face){
  vec3 n = normalize(p);
  if (n.y < 0.) return vec4(0.);
  vec4 hx = hexc(n.xz/(1. + n.y)*CELLS); vec2 id = hx.zw, c = id*vec2(1., 1.7320508)/CELLS;
  float r2 = dot(c, c); vec3 nc = vec3(2.*c.x, 1. - r2, 2.*c.y)/(1. + r2);
  float rnd = h21(id), rnd2 = h21(id + 17.3);
  // built from the ground up, each cell opening from its centre; it goes out a cell at a time, in no order
  float born = uAge*2.7 - max(nc.y, 0.)*.95 - rnd*.24;
  if (born < 0.) return vec4(0.);
  float pop = smoothstep(uLife - .75, uLife - .05, uAge);
  if (rnd2 < pop*1.05) return vec4(0.);
  float grow = smoothstep(0., .3, born), lit = exp(-born*5.5)*.55 + pop*step(rnd2, pop*1.05 + .16)*.6;
  float e = .5*grow - hexd(hx.xy);
  if (e < 0.) return vec4(0.);
  float tick = floor(uAge*26.);
  vec3 B = blow(n, nc, uK2.xyz, tick, id) + blow(n, nc, uCa, tick, id) + blow(n, nc, uCb, tick, id);
  float cosi = abs(dot(n, uCamFwd)), cosc = abs(dot(nc, uCamFwd)), fres = pow(1. - cosi, 2.4), fresc = pow(1. - cosc, 2.);
  float scan = .5 + .5*sin(nc.y*6. - uAge*2.6 + rnd*1.3), flick = .86 + .14*sin(uAge*(5. + rnd*9.) + rnd*40.);
  vec3 teal = vec3(.1, .78, 1.), white = vec3(.72, .96, 1.);
  // the pane: a flat mirror, its own tint, a little light under its rim; struck, it is driven in and its gap opens
  vec3 rf = reflect(uCamFwd, nc);
  vec3 Rf = soapFilmReflectance(170. + 360.*rnd + 70.*scan, cosc, 1.33);
  vec3 pane = Rf*mirrored(rf)*.5 + teal*(.008 + .11*fresc)*(.55 + .45*scan)*flick;
  pane += white*pow(max(0., dot(rf, normalize(vec3(.35, .8, .45)))), 30.)*.5;
  pane += teal*exp(-e*12.)*.09 + mix(teal, white, .6)*(B.x*.9 + lit*.8);
  float gap = .035 + .13*min(1., B.x), paneM = smoothstep(gap*.45, gap, e);
  // the lattice: a hard line of light between the cells, a soft one beside it
  float core = exp(-sq(e/.021)), halo = exp(-e*15.);
  vec3 line = mix(teal, white, .2 + .8*min(1., B.x + B.z + lit))*(.3 + .8*fres + .35*scan*scan)*flick*(1. + 3.*B.x + 7.*B.z + 2.*lit);
  vec3 L = pane*paneM + line*(core*1.1 + halo*.2) + white*B.y*.8;
  float a = (.02 + .07*fresc + .2*min(1., B.x) + .12*lit)*paneM + core*.12;
  return vec4(L*face, min(a, .6)*face);
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 ro = (uInv*vec4(planeAt(uv), 1.)).xyz, rd = (uInv*vec4(uCamFwd, 0.)).xyz;
  float zs = viewZ(uv), a = dot(rd, rd), b = dot(ro, rd), c = dot(ro, ro) - 1., disc = b*b - a*c;
  vec3 L = vec3(0.); float T = 1.;
  if (disc > 0.){
    float sd = sqrt(disc), t0 = (-b - sd)/a, t1 = (-b + sd)/a;
    if (t0 < zs){ vec4 f = film(ro + rd*t0, 1.); L += f.rgb; T *= 1. - f.a; }
    if (t1 < zs){ vec4 f = film(ro + rd*t1, .4); L += T*f.rgb; T *= 1. - f.a; }
  }
  // where it stands on the ground: a line of light, beaded where the cells come down to it
  vec3 P = planeAt(uv) + uCamFwd*zs, pl = (uInv*vec4(P, 1.)).xyz;
  float foot = exp(-sq((length(pl.xz) - 1.)*uK.x/.035))*smoothstep(.2, .05, abs(pl.y))*smoothstep(.02, .22, uAge)*(1. - smoothstep(uLife - .5, uLife, uAge));
  float bead = .5 + .5*cos(atan(pl.z, pl.x)*CELLS*6.);
  L += vec3(.2, .85, 1.)*foot*(.3 + .5*bead*bead);
  if (dot(L, vec3(1.)) <= 0. && T >= 1.) discard;
  gl_FragColor = vec4(L, T);
}`;
VFX.make('aegis', AEGIS, 1, 12);

/** The blade's flash while the Aegis stands: 0..1, driven by the knight. */
export const uSheen = { value: 0 };
export const sheenPatch: Patch = {
  key: 'sheen',
  uniforms: { uSheen } as Record<string, IUniform>,
  vsPars: 'varying vec3 vBl;',
  vsMove: 'vBl = position;',
  fsPars: 'uniform float uSheen; varying vec3 vBl;\n' + SCHILLER,
  fsEmissive: /* glsl */ `if (uSheen > 0.){
    vec3 lh = normalize(normal + normalize(vViewPosition));
    vec2 lu = vec2(dot(vBl, vec3(1., 0., .7)), dot(vBl, vec3(0., 1., .7)))*1.7 + vec2(uTime*.05, 0.);
    totalEmissiveRadiance += labDomain(lu, lh, 0.)*uSheen*7.; }`,
};

/** The barrier goes up round the knight, and throws back whatever stood too near. */
export function aegisRaise(h: Hero): void {
  const f = VFX.spawn('aegis', h.x, h.y, h.z, 0, RAD, TALL, RAD, LIFE);
  f.u.uK.value.set(RAD, 0, 0, 0); f.u.uK2.value.set(0, 1, -9, 0); f.u.uCa.value.set(0, 1, -9); f.u.uCb.value.set(0, 1, -9);
  f.tick = (o) => { VFX.place(o, h.x, h.y - 0.02, h.z, 0, RAD, TALL, RAD); };
  h.aegis = LIFE - 0.25; h.aegisFx = f; h.flare = 3; blows = 0;
  const l = VFX.flash(h.x, h.y + 1.3, h.z, 0.3, 0.85, 1, 4.5, 7, LIFE, { rise: 0.25, pow: 0.8, glow: 0.7 });
  l.tick = (q) => { q.src.x = h.x; q.src.z = h.z; };
  VFX.flash(h.x, h.y + 1, h.z, 0.4, 0.9, 1, 20, 9, 0.5, { pow: 2.2, glow: 1.6 });
  Foes.circle(h.x, h.y, h.z, 3.6, { dmg: 8, harm: 'force', push: 14 }, 0.3);
  Sound.at('aegis', h.x, h.z);
  VFX.punch(0.7, 0.7, 3);
  for (let i = 0; i < FX.n(40); i++) { const a = R(TAU), c = Math.cos(a), s = Math.sin(a); FX.add.spawn(h.x + c * RAD, h.y + R(0.02, 0.3), h.z + s * RAD, c * R(0.2, 1.4) + RS(0.2), R(0.6, 2.6), s * R(0.2, 1.4) + RS(0.2), R(0.5, 1.3), R(0.025, 0.055), 0.6, 2.6, 3.2, -0.4, 0.8); }
}
let blows = 0;
/** Something struck the barrier, travelling along (dx, dz): the cells it landed on flash and give, and the current runs. */
export function aegisStruck(h: Hero, dx: number, dz: number): void {
  const f = h.aegisFx as Fx | null;
  if (f && f.live) {
    const slot = blows++ % 3;
    if (slot === 0) f.u.uK2.value.set(-dx, -dz, f.age, 1); else (slot === 1 ? f.u.uCa : f.u.uCb).value.set(-dx, -dz, f.age);
  }
  // where on the dome it landed, and the current that crawls the lattice out from there
  const l = Math.hypot(0.8, 0.6), ux = -dx * 0.8 / l, uy = 0.6 / l, uz = -dz * 0.8 / l, px = h.x + ux * RAD, py = h.y + uy * TALL, pz = h.z + uz * RAD;
  for (let i = 0; i < 4; i++) {
    let ax = ux + RS(0.85), ay = Math.max(0.08, uy + RS(0.7)), az = uz + RS(0.85); const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    arcBolt(px, py, pz, h.x + ax * RAD * 1.02, h.y + ay * TALL * 1.02, h.z + az * RAD * 1.02, R(0.16, 0.34), R(0.45, 0.8));
  }
  VFX.flash(px, py, pz, 0.45, 0.9, 1, 13, 6, 0.3, { pow: 2, glow: 1 });
  Sound.at('aegis_hit', h.x, h.z);
  VFX.punch(dx, dz, 3);
  for (let i = 0; i < FX.n(22); i++) FX.add.spawn(px + RS(0.3), py + RS(0.35), pz + RS(0.3), -dx * R(1, 5) + RS(2.2), R(0.2, 3.4), -dz * R(1, 5) + RS(2.2), R(0.2, 0.55), R(0.025, 0.055), 0.8, 2.8, 3.4, 5, 1.2);
}
