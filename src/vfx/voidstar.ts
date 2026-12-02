// Void Star: a caged star gathered in the free hand, thrown, and what it does where it lands. Four studies carry it.
//   volumes/17 embedded lantern        -> the orb: a ribbed, fibrous hollow shell with a light shut inside it
//   volumes/38 nebula pair             -> the burst: dust lit blue by the star, and a shell of glowing gas round it
//   liquids/02 capillary wave packet   -> the ground under it rings like water: a packet of ripples running outward
//   wear/12 rust spread                -> the blight it leaves: a crust that creeps out from the spot, edge first
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { Foes } from '../foes/foes';
import { Vector3 } from 'three';
import { R, RS, clamp, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';
import { VFX, type Flash, type Fx } from './stage';

const OB = 0.5;                   // the orb's box: half its side
const NB = 3.4, NH = 2.3;         // the burst's box: half its width, half its height
const RB = 5.2;                   // the ripple's box: half its side
const BB = 3.4;                   // the blight's box: half its side

// The study's lantern is a hollow shell (twelve ribs, fibres between them) round a small warm lamp, and what one sees
// is the lamp's light after the shell has thinned and coloured it. Here the shell is a ball in the knight's palm, it
// turns, and the lamp is the cold star; light reaching each point is found by a short walk in from the star.
//   uK: radius (m), brightness of the star, how much shell there is, how far it has turned.  uCa: the star's colour
const ORB = /* glsl */ `
float shell(vec3 s){
  float r = length(s), polar = atan(s.z, s.x + 1e-5) + uK.w, rib = .5 + .5*cos(12.*polar + .22*sin(4.*s.y));
  r += .037*rib;
  float wall = smoothstep(.61, .73, r)*(1. - smoothstep(.9, 1.04, r));
  if (wall <= 0.) return 0.;
  float c = cos(uK.w), sn = sin(uK.w); vec3 t = vec3(s.x*c - s.z*sn, s.y, s.x*sn + s.z*c);
  float fibres = billow(t*8. + uSeed);
  return wall*(.38 + 4.3*fibres*fibres + 2.4*pow(rib, 6.));
}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 s = p*${OB.toFixed(2)}/uK.x; float r = length(s);
  if (r > 1.12) return;
  float n = shell(s)*uK.z;
  // the star itself, small and hard at the middle
  em = (uCa + .5)*uK.y*gauss(r/.15)*10./uK.x;
  if (n <= 0.) return;
  float col = 0.; for (int i = 0; i < 4; i++) col += shell(s*(float(i) + .5)*.25);
  vec3 absorb = vec3(1.9, .95, 1.15);
  vec3 lamp = uCa*uK.y*8./(.075 + r*r)*exp(-absorb*col*uK.z*r*.25);
  ex = (absorb + vec3(.82, .87, .88))*n/uK.x;
  sc = vec3(.82, .87, .88)*n*lamp*.022/uK.x;
}`;

// The study's nebula: clumped dust thickest near one point and crossed by a dark lane, lit by a star (the light
// reddened and dimmed on its way through the dust), and round the star a shell of thin gas that glows by itself.
// Here it is a blast: the whole of it swells with time, thinning as it goes, and the star at its heart goes out.
//   uK: metres to one unit of the study now, brightness of the star, how much dust, brightness of the shell
//   uCa: colour of the dust in the star's light, uCb: colour of the glowing shell
const NEBULA = /* glsl */ `
float dust(vec3 p){
  vec3 q = p - vec3(-.12, -.05, .06);
  float fall = exp(-3.4*dot(q, q));
  if (fall < .012) return 0.;
  float lane = bell(q.y + .14*sin(5.*q.x + 2.*q.z + uSeed), .095);
  return (.2 + 2.*sq(billow(4.6*p + uSeed)) + .85*lane)*fall;
}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 s = (p*vec3(${NB.toFixed(2)}, ${NH.toFixed(2)}, ${NB.toFixed(2)}) + vec3(0., ${(NH - 0.65).toFixed(2)}, 0.))/uK.x; float r = length(s);
  if (r > 1.25) return;
  float d = dust(s)*uK.z, clump = .2 + 2.*sq(billow(4.6*s + uSeed));
  float ion = clump*bell(r - .51, .16);
  float column = dust(s*.25) + dust(s*.75);
  vec3 k = vec3(.85, 1.25, 1.9);
  vec3 direct = exp(-k*column*uK.z*r*.5);
  ex = k*d/uK.x*1.5;
  sc = direct*d*uCa*uK.y/(.13 + r*r)/uK.x;
  em = (ion*uCb*uK.w + uCa*uK2.x*gauss(r/.08))/uK.x;
}`;

// The study's packet: fifteen wave trains of neighbouring lengths set off together from one point; each travels at
// the speed its own length gives it (short capillary ripples outrun the longer ones), so the bundle spreads into a
// ring of fine ripples as it runs. The study looks through them at a stream bed; here they bend the picture of the
// ground itself, and their crests catch the spell's light.
//   uK: study seconds to one of ours, height of the waves, metres to one unit of the study, how far they get (study units).  uCa: the light they catch
const RIPPLE = /* glsl */ `
vec2 waves(float radius, float time){
  vec2 sum = vec2(0.);
  for (int i = 0; i < 15; i++){
    float k = 31. + 2.7*float(i), omega = sqrt(1.8*k + .0014*k*k*k), phase = k*radius - omega*time;
    sum += exp(-sq2((k - 50.)/13.4))*vec2(cos(phase), -k*sin(phase));
  }
  return sum*(.0027/sqrt(max(radius, .12)))*smoothstep(.015, .14, radius);
}
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*${RB.toFixed(1)}; float rm = length(d), rho = rm/uK.z, time = .17 + uAge*uK.x;
  float env = exp(-sq2((rho - .36*time)/(.18 + .09*time)));
  if (env < .01) return vec4(0., 0., 0., 1.);
  float amp = uK.y*smoothstep(0., .06, uAge)*(1. - smoothstep(.45*uLife, uLife, uAge))*(1. - smoothstep(.55, 1.05, rho/uK.w));
  vec2 w = waves(rho, time)*amp*env, dir = d/max(rm, .001);
  // the ground seen through the slope of the water: the picture is pulled along the slope
  vec3 pull = vec3(dir.x, 0., dir.y)*w.y*.1;
  vec2 uv = gl_FragCoord.xy/uRes, off = vec2(dot(pull, uCamRight)/uFrustum.x, dot(pull, uCamUp)/uFrustum.y);
  vec3 bent = texture2D(tScene, uv + off).rgb;
  float glint = max(0., -w.y), band = .5 + .5*cos(rho*39. - 9.*time + .8);
  bent += uCa*(glint*glint*.11 + band*min(1., abs(w.y))*.03)*env;
  float wgt = sat(abs(w.y)*2.5);
  return vec4(bent*wgt, 1. - wgt);
}`;

// The study's rust creeps over a painted hinge: a front, ragged at three scales, moving out from where the damage
// began; behind it mottled oxide cut by fissures, pitted; ahead of it blisters where the paint is about to go; and
// along the front itself a thin bright line with a dark one beside it. Here the oxide is the colour of the void, the
// bright line and the fissures hold its light for a while, and the crust takes its shading from the ground's own.
//   uK: how far it has crept (m), light in the front, light in the fissures, how much of it is left
//   uCa, uCb: dark and pale crust.  uK2.xyz: the colour of its light
const BLIGHT = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*${BB.toFixed(1)}, g = P.xz; float rm = length(d);
  if (rm > uK.x + 1.3) return vec4(0., 0., 0., 1.);
  float grit = fbm(g*26.), weather = fbm(g*2.9 + uSeed);
  float rough = .95*(fbm(g*1.5 + uSeed) - .49) + .21*(fbm(g*9.4) - .5) + .04*(grit - .5);
  float field = rm - uK.x + rough;
  float rust = 1. - smoothstep(-.025, .025, field);
  float fissure = abs(sin(4.6*g.x + 2.5*g.y + 9.*fbm(g*2.3 + uSeed)));
  float vein = exp(-fissure*22.)*smoothstep(.05, .35, -field);
  float pit = pow(clamp((.47 - grit)*4.7, 0., 1.), 2.);
  vec3 oxide = mix(uCa, uCb, smoothstep(.27, .68, weather + .28*(grit - .5)));
  oxide *= (.74 + .3*grit - .25*pit)*(1. - .5*vein);
  float blister = smoothstep(.58, .75, grit)*exp(-sq2((field - .09)/.1));
  float cover = max(rust, .69*blister)*uK.w;
  float lum = dot(scn, vec3(.3, .5, .2));
  vec3 add = oxide*(lum*2.2 + .012)*cover;
  // its light: the line of the front, and what runs in the fissures behind it
  add += uK2.xyz*(exp(-sq2((field - .03)/.022))*(.52 + .48*weather)*uK.y + vein*rust*(.35 + .65*weather)*uK.z)*uK.w;
  cover = max(cover, .34*exp(-abs(field)*42.)*uK.w);
  return vec4(add, 1. - .9*cover);
}`;

VFX.volume('orb', ORB, { steps: 26, pool: 2, order: 12 });
VFX.volume('nebula', NEBULA, { steps: 34, pool: 2, order: 11 });
VFX.decal('ripple', 'float sq2(float x){ return x*x; }' + RIPPLE, { pool: 4, order: 2 });
VFX.decal('blight', 'float sq2(float x){ return x*x; }' + BLIGHT, { pool: 3, order: 1 });

/** A ring of ripples running out over the ground from a spot. `size` scales the whole packet, `amp` its height. */
export function ripple(x: number, y: number, z: number, size = 1, amp = 1, r = 0.1, g = 1.2, b = 1): Fx {
  const f = VFX.spawn('ripple', x, y, z, 0, RB, 1, RB, 1);
  f.u.uK.value.set(5.6, amp, 2.1 * size, 1.5); f.u.uCa.value.set(r, g, b);
  return f;
}

const STAR = [0.36, 2.5, 2.15] as const;
const _hand = new Vector3();
let orb: Fx | null = null, orbLight: Flash | null = null, held = false;

/** The cast begins: the orb forms over the knight's left palm and stays there until it is thrown. */
export function starGather(h: Hero): void {
  Sound.at('star_gather', h.x, h.z);
  h.at('handL', _hand);
  const f = VFX.spawn('orb', _hand.x, _hand.y + 0.18, _hand.z, 0, OB, OB, OB, 3);
  f.u.uCa.value.set(STAR[0], STAR[1], STAR[2]);
  orb = f; held = true;
  f.tick = (o) => {
    const t = o.age, grow = sat(t / 0.4), e = grow * grow * (3 - 2 * grow);
    if (held) { h.at('handL', _hand); VFX.place(o, _hand.x, _hand.y + 0.1 + 0.12 * e, _hand.z, 0, OB, OB, OB); }
    o.u.uK.value.set(0.05 + 0.27 * e, (0.3 + 0.7 * e) * (1 + 0.12 * Math.sin(t * 31)), 0.5 + 0.5 * e, t * 3.2);
    if (held && Math.random() < 0.6) {
      // motes drawn in to it
      const a = R(6.283), b = R(-0.6, 0.9), rr = R(0.5, 1), cx = Math.cos(a) * Math.cos(b) * rr, cy = Math.sin(b) * rr, cz = Math.sin(a) * Math.cos(b) * rr;
      FX.add.spawn(_hand.x + cx, _hand.y + 0.2 + cy, _hand.z + cz, -cx * 3.2, -cy * 3.2, -cz * 3.2, 0.28, R(0.025, 0.05), 0.4, 3, 2.6, 0, 0);
    }
    if (h.state !== 'cast' && held) VFX.kill(o);          // the cast was broken off before the throw
  };
  orbLight = VFX.flash(_hand.x, _hand.y + 0.2, _hand.z, 0.3, 1, 0.88, 9, 5.5, 3, { rise: 0.4, pow: 0.01, glow: 1.2 });
  orbLight.tick = (l) => { if (!f.live || orb !== f) { l.age = l.life; return; } l.src.x = f.mesh.matrix.elements[12]; l.src.y = f.mesh.matrix.elements[13]; l.src.z = f.mesh.matrix.elements[14]; };
}

/** The throw: the orb leaves the hand for the spot aimed at, and bursts there. */
export function starThrow(h: Hero): void {
  const f = orb;
  if (!f || !f.live) return;
  held = false;
  Sound.at('star_throw', h.x, h.z);
  const e = f.mesh.matrix.elements, x0 = e[12], y0 = e[13], z0 = e[14], t0 = f.age;
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d0 = Math.hypot(dx, dz) || 1, d = clamp(d0, 2.6, 9.5);
  dx /= d0; dz /= d0;
  const x1 = h.x + dx * d, z1 = h.z + dz * d, y1 = h.groundAt(x1, z1) + 0.4, T = 0.3 + 0.035 * d, H = 0.5 + 0.13 * d;
  const grow = f.tick!;
  let drawn = false, rung = false;
  f.tick = (o, dt) => {
    grow(o, dt);
    const u = (o.age - t0) / T;
    // what stands where it will land feels it coming: drawn in under it for the last of its flight
    if (!drawn && u > 0.35) { drawn = true; Foes.pull(x1, y1, z1, 4.6, (1 - u) * T + 0.1); }
    // the sound of the burst begins with the air going in: it is started that much before the star lands
    if (!rung && (1 - u) * T <= 0.385) { rung = true; Sound.at('star_burst', x1, z1); }
    if (u >= 1) { VFX.kill(o); starBurst(x1, y1 - 0.4, z1, dx, dz); return; }
    const x = lerp(x0, x1, u), y = lerp(y0, y1, u) + 4 * H * u * (1 - u), z = lerp(z0, z1, u);
    VFX.place(o, x, y, z, 0, OB, OB, OB);
    for (let i = 0; i < 2; i++) FX.add.spawn(x + RS(0.12), y + RS(0.12), z + RS(0.12), RS(0.5), R(-0.2, 0.6), RS(0.5), R(0.35, 0.8), R(0.03, 0.06), 0.35, 2.8, i ? 2.4 : 3.4, 0.6, 1.5);
  };
}

/** The star bursts on the ground at (x, y, z); (dx, dz) is the way it was travelling. */
export function starBurst(x: number, y: number, z: number, dx: number, dz: number): void {
  if (Foes.circle(x, y, z, 3.6, { dmg: 85, harm: 'void', push: 7 }, 0.35)) Clock.hitstop(0.08);
  const neb = VFX.spawn('nebula', x, y + NH - 0.2, z, R(6.283), NB, NH, NB, 1.5);
  neb.u.uCa.value.set(0.1, 0.72, 0.95); neb.u.uCb.value.set(0.95, 0.12, 1.9);
  neb.tick = (f) => {
    const t = f.age, k = 1 - t / f.life;
    f.u.uK.value.set(0.95 + 2.5 * (1 - Math.exp(-3.6 * t)), 0.22 * Math.exp(-3 * t) + 0.035 * k, (0.5 + 1.6 * Math.exp(-5 * t)) * k, 0.55 * sat(t / 0.05) * k * k);
    f.u.uK2.value.x = 30 * Math.exp(-9 * t);
  };
  neb.tick(neb, 0);
  ripple(x, y, z, 1, 0.6, STAR[0] * 0.5, STAR[1] * 0.5, STAR[2] * 0.5);
  const bl = VFX.spawn('blight', x, y, z, 0, BB, 1, BB, 9.5);
  bl.u.uCa.value.set(0.028, 0.016, 0.05); bl.u.uCb.value.set(0.15, 0.065, 0.23); bl.u.uK2.value.set(0.16, 1.5, 1.3, 0);
  bl.tick = (f) => {
    const t = f.age, out = sat((t - 6.5) / 3);
    f.u.uK.value.set(0.25 + 2.35 * (1 - Math.exp(-2.1 * t)) - 0.5 * out, 3.2 * Math.exp(-1.3 * t) + 0.12, 1.6 * Math.exp(-0.9 * t) * (0.75 + 0.25 * Math.sin(t * 5)) + 0.05, sat(t / 0.08) * (1 - out));
  };
  bl.tick(bl, 0);
  VFX.flash(x, y + 1, z, 0.42, 1, 0.9, 62, 13, 0.7, { pow: 2.6, glow: 4 });
  VFX.flash(x, y + 0.7, z, 0.75, 0.3, 1, 11, 8, 1.7, { pow: 1.2, glow: 2 });
  VFX.haze(x, y + 0.8, z, 3, 1.1, 0.9);
  VFX.punch(dx, dz, 5.5);
  const n = FX.n(70);
  for (let i = 0; i < n; i++) {
    const a = R(6.283), b = R(0.05, 1.45), c = Math.cos(b), v = R(2.5, 9.5), violet = i % 3 === 0;
    FX.add.spawn(x + Math.cos(a) * c * 0.3, y + 0.5 + Math.sin(b) * 0.3, z + Math.sin(a) * c * 0.3, Math.cos(a) * c * v, Math.sin(b) * v * 0.8, Math.sin(a) * c * v, R(0.5, 1.5), R(0.03, 0.07), violet ? 2.2 : 0.4, violet ? 0.35 : 3, violet ? 3.2 : 2.6, 1.2, 3.2);
  }
  for (let i = 0; i < n * 0.5; i++) {
    const a = R(6.283), rr = R(0.3, 2.4);
    FX.add.spawn(x + Math.cos(a) * rr, y + R(0.1, 0.5), z + Math.sin(a) * rr, RS(0.2), R(0.3, 1), RS(0.2), R(1.4, 3.2), R(0.025, 0.05), 0.5, 1.6, 2.4, -0.3, 0.5);
  }
}
