// Void Star: a star gathered in the free hand, thrown, and what it does where it lands. It is watched from behind the
// knight and from eight metres off, so every stage of it is a shape that reads at that distance and from any side:
// a pointed star in the hand, a comet on a high arc, an eclipse hanging where it lands (a black body in a ring of its
// own light, drinking streaks of light in), then the star again, enormous, and a wall of light running out from it.
// The star and the wall are not marched: each is a few lines and a sphere or a cylinder, met by the eye's ray exactly,
// which costs one sample a pixel however much of the screen they cover. Three studies carry the rest.
//   volumes/38 nebula pair             -> what is left in the air: dust lit by the star, and a shell of glowing gas round it
//   liquids/02 capillary wave packet   -> the ground under it rings like water: a packet of ripples running outward
//   wear/12 rust spread                -> the blight it leaves: a crust that creeps out from the spot, edge first
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { Foes } from '../foes/foes';
import { Vector3 } from 'three';
import { R, RS, clamp, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';
import { FX_PARS } from './shared-glsl';
import { VFX, type Flash, type Fx } from './stage';

const NB = 2.9, NH = 2;           // the cloud's box: half its width, half its height
const RB = 5.2;                   // the ripple's box: half its side
const BB = 3.4;                   // the blight's box: half its side

// The star, in all its states. Its box is a cube that only says where to draw; the picture is made by asking how near
// this pixel's ray passes to the star's middle and to each line of light that belongs to it.
//   the body: a white-hot heart in a ball of violet, with a dark rim; or, eclipsed, a black disc in a hard ring of light
//             with a bead on it that runs round, and a corona of streamers
//   its points: three axes through it, turning with it (six points; seen along one, that one is a glare)
//   its tail: one line lying back along the way it came
//   what falls in: lines from all round, with dashes of light sliding down them toward the middle
//   uK: radius of the body (m), its heart, length of its points (m), its ring and corona
//   uK2: how far it has turned, how much falls in, length of its tail (m), half the side of its box (m)
//   uCa: the way its tail lies.  uCb: how far it is eclipsed (0 a star, 1 a black body), brightness of its points, of its tail
const STARFS = /* glsl */ `${FX_PARS}
float p2(float x){ return x*x; }
float hs(float n){ return fract(sin(n*127.1 + 3.7)*43758.5453); }
// A line through the star's middle along a: how near this ray passes it, as exp(-(metres)^2).
// t: how far along the ray that is.  s: how far along the line.  more: seen nearly along its length there is more of it behind every pixel
float spoke(vec3 ro, vec3 rd, vec3 a, out float t, out float s, out float more){
  float c = dot(a, rd), k = 1. - c*c, rr = dot(ro, rd); t = -1.; s = 0.; more = 1.;
  if (k < 1e-4) return 0.;
  s = (dot(ro, a) - c*rr)/k; t = s*c - rr; more = 1./sqrt(max(k, .1));
  vec3 d = ro + rd*t - a*s;
  return exp(-dot(d, d));
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; float S = uK2.w, zs = viewZ(uv);
  vec3 rd = uCamFwd, ro = (uInv*vec4(planeAt(uv), 1.)).xyz*S;
  float rr = dot(ro, rd), tc = -rr, bb = max(dot(ro, ro) - rr*rr, 0.), b = sqrt(bb);
  if (tc < .2 || b > S*1.8) discard;
  float Rd = max(uK.x, 1e-3), x = b/Rd, dark = uCb.x;
  // what stands in front of the star hides it, softly (it is light, not a thing); and it thins close to the eye
  float vis = sat((zs - tc)*1.5 + .6)*smoothstep(.5, 2.5, tc), disc = 1. - smoothstep(.9, 1.03, x);
  vec3 violet = vec3(.62, .2, 1.6), hot = vec3(1.55, 1.3, 1.9), col = vec3(0.);
  // the star: its heart, the violet of its body, a thin glow far out
  col += (hot*(3.4*exp(-bb/(.1*Rd*Rd)) + .5*exp(-x*2.2)) + violet*(1.5*exp(-x*x*1.4) + .22/(1. + x*x*1.6)))*uK.y;
  // the eclipse: a hard ring on the limb, a bead running round it, streamers standing off it
  if (uK.w > 0.){
    vec3 q = ro + rd*tc; float ang = atan(dot(q, uCamUp), dot(q, uCamRight)), o = max(x - 1., 0.);
    float ring = exp(-p2((x - 1.04)/.055)), bead = ring*pow(.5 + .5*cos(ang - uK2.x*1.3), 24.);
    float stream = (.35 + .65*pow(.5 + .5*sin(ang*7. + uK2.x*.8 + 2.*sin(ang*3.)), 2.))*exp(-o*2.4)*step(1., x);
    col += ((hot*1.5 + violet*1.3)*ring + hot*5.*bead + violet*1.1*stream)*uK.w;
  }
  col *= vis;
  float T = 1. - vis*(dark*disc + (1. - dark)*.55*smoothstep(.7, 1., x)*(1. - smoothstep(1., 1.5, x)));
  float t, s, more;
  // its points
  if (uCb.y > 0.){
    float c0 = cos(uK2.x), s0 = sin(uK2.x), L = uK.z, w = .03 + .07*Rd + .014*L, acc = 0.;
    vec3 a1 = vec3(c0, 0., s0), a2 = vec3(-s0*.8, .6, c0*.8), a3 = cross(a1, a2);
    for (int i = 0; i < 3; i++){
      vec3 a = i == 0 ? a1 : i == 1 ? a2 : a3; float g = spoke(ro, rd, a, t, s, more), u = abs(s)/L;
      // (each thins to nothing at its tip)
      if (u < 1. && t > 0.) acc += pow(g, (1. + 5.*u)/(w*w))*more*(1. - u)*(1. - u)*sat((zs - t)*2. + .5)*(b < Rd && t > tc ? 1. - dark : 1.);
    }
    col += (hot*.85 + violet*.7)*acc*uCb.y;
  }
  // its tail
  if (uK2.z > 0.){
    float g = spoke(ro, rd, uCa, t, s, more), u = s/uK2.z, w = .1 + .55*Rd;
    if (u > 0. && u < 1. && t > 0.) col += (violet*2.6 + hot*1.1*(1. - u))*pow(g, (1. + 3.*u)/(w*w))*more*p2(1. - u)*sat((zs - t)*2. + .5)*uCb.z;
  }
  // what falls in
  if (uK2.y > 0.){
    float acc = 0.;
    for (int i = 0; i < 9; i++){
      float fi = float(i) + floor(uSeed);
      vec3 a = normalize(vec3(hs(fi*3.1) - .5, (hs(fi*5.7) - .28)*.9, hs(fi*9.3) - .5));
      float g = spoke(ro, rd, a, t, s, more);
      if (s < Rd*.9 || s > S || t < 0. || t > zs) continue;
      // dashes sliding in along it, each with its head toward the star, quicker and closer together the nearer they come
      float w = .016 + .014*s, ph = fract(sqrt(s)*1.25 + uAge*(2.4 + 1.2*hs(fi)) + hs(fi*1.7));
      acc += pow(g, 1./(w*w))*more*exp(-ph*4.5)*smoothstep(0., .05, ph)*(1. - smoothstep(.5*S, .95*S, s));
    }
    col += (violet*1.9 + hot*.7)*acc*uK2.y*smoothstep(.5, 2.5, tc);
  }
  if (col.r + col.g + col.b < .003 && T > .997) discard;
  gl_FragColor = vec4(col, T);
}`;

// The wall of light that runs out from the burst: a ring standing on the ground to about the height of a man, met by
// the eye's ray as the cylinder it is. A hem of hard light at the waist, a curtain of rays standing up from it, ragged
// at the top; where the ray only grazes the wall (its two sides, as the eye sees it) there is more of it to look through.
//   uCa: the ground under the star.  uK: its radius now (m), its height (m), brightness
const NOVAFS = /* glsl */ `${FX_PARS}
float p2(float x){ return x*x; }
float nh(float n){ return fract(sin(n*91.7)*43758.5453); }
float wob(float x){ float i = floor(x), f = fract(x); f = f*f*(3. - 2.*f); return mix(nh(i), nh(i + 1.), f); }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec3 rd = uCamFwd, ro = planeAt(uv) - uCa; float zs = viewZ(uv);
  float A = dot(rd.xz, rd.xz), B = dot(ro.xz, rd.xz), C = dot(ro.xz, ro.xz) - uK.x*uK.x, D = B*B - A*C;
  if (D <= 0. || A < 1e-6) discard;
  float sD = sqrt(D); vec3 col = vec3(0.);
  for (int i = 0; i < 2; i++){
    float t = (-B + (i == 0 ? -sD : sD))/A; if (t < .3 || t > zs + .25) continue;
    vec3 p = ro + rd*t; float y = p.y/uK.y; if (y < -.04 || y > 1.) continue;
    float th = atan(p.z, p.x), graze = 1./max(abs(dot(p.xz, rd.xz))/uK.x, .34);
    float n1 = wob(th*9. + uSeed), n2 = wob(th*33. - uSeed*3.), top = .42 + .58*n1;
    float hem = exp(-p2((y - .3)/.04))*(.5 + .5*n2), curtain = smoothstep(-.02, .12, y)*(1. - smoothstep(.2*top, top, y))*(.25 + .75*n2*n2);
    col += (vec3(1.5, 1.3, 2.)*hem + vec3(.6, .2, 1.6)*curtain*1.5)*graze*sat((zs - t)*3. + .75)*smoothstep(.3, 2.5, t);
  }
  col *= uK.z;
  if (col.r + col.g + col.b < .003) discard;
  gl_FragColor = vec4(col, 1.);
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
  vec3 s = (p*vec3(${NB.toFixed(2)}, ${NH.toFixed(2)}, ${NB.toFixed(2)}) + vec3(0., ${(NH - 1.45).toFixed(2)}, 0.))/uK.x; float r = length(s);
  if (r > 1.25) return;
  float d = dust(s)*uK.z, clump = .2 + 2.*sq(billow(4.6*s + uSeed));
  float ion = clump*bell(r - .51, .16);
  float column = dust(s*.25) + dust(s*.75);
  vec3 k = vec3(1.3, 1.6, .7);                                    // (it takes the green out of what is seen through it: the cloud is violet both ways)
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

VFX.make('voidstar', STARFS, 3, 12);
VFX.make('nova', NOVAFS, 2, 13);
VFX.volume('nebula', NEBULA, { steps: 22, pool: 2, order: 11 });
VFX.decal('ripple', 'float sq2(float x){ return x*x; }' + RIPPLE, { pool: 4, order: 2 });
VFX.decal('blight', 'float sq2(float x){ return x*x; }' + BLIGHT, { pool: 3, order: 1 });

/** A ring of ripples running out over the ground from a spot. `size` scales the whole packet, `amp` its height. */
export function ripple(x: number, y: number, z: number, size = 1, amp = 1, r = 0.1, g = 1.2, b = 1): Fx {
  const f = VFX.spawn('ripple', x, y, z, 0, RB, 1, RB, 1);
  f.u.uK.value.set(5.6, amp, 2.1 * size, 1.5); f.u.uCa.value.set(r, g, b);
  return f;
}

const HANG = 0.36, HIGH = 1.5;       // seconds the star hangs before it bursts, and how far off the ground
const SH = 1.3, SF = 2, SG = 4.4;    // half the side of the star's box: in the hand, in flight, hanging
const _hand = new Vector3();
let star: Fx | null = null, held = false;

/** A light that stays with the star until something else takes its place. */
function starLight(f: Fx): Flash {
  const l = VFX.flash(0, -50, 0, 0.56, 0.3, 1, 11, 6.5, 6, { rise: 0.35, pow: 0.01, glow: 1.8 });
  l.tick = (q) => { if (!f.live || star !== f) { q.age = q.life; return; } q.src.x = f.mesh.matrix.elements[12]; q.src.y = f.mesh.matrix.elements[13]; q.src.z = f.mesh.matrix.elements[14]; };
  return l;
}

/** The cast begins: the star kindles over the knight's left palm, puts out its points, and stays there until it is thrown. */
export function starGather(h: Hero): void {
  Sound.at('star_gather', h.x, h.z);
  h.at('handL', _hand);
  const f = VFX.spawn('voidstar', _hand.x, _hand.y + 0.2, _hand.z, 0, SH, SH, SH, 5);
  star = f; held = true;
  f.tick = (o) => {
    const t = o.age, g = sat(t / 0.42), e = g * g * (3 - 2 * g);
    h.at('handL', _hand); VFX.place(o, _hand.x, _hand.y + 0.16 + 0.22 * e, _hand.z, 0, SH, SH, SH);
    o.u.uK.value.set(0.07 + 0.25 * e, (0.3 + 0.75 * e) * (1 + 0.1 * Math.sin(t * 33)), 0.2 + 0.95 * e, 0);
    o.u.uK2.value.set(t * 2.8, 0, 0, SH); o.u.uCb.value.set(0, 0.5 + 0.5 * e, 0);
    // motes drawn in to it
    for (let i = 0; i < 2; i++) {
      const a = R(6.283), b = R(-0.6, 0.9), rr = R(0.6, 1.3), cx = Math.cos(a) * Math.cos(b) * rr, cy = Math.sin(b) * rr, cz = Math.sin(a) * Math.cos(b) * rr;
      FX.add.spawn(_hand.x + cx, _hand.y + 0.3 + cy, _hand.z + cz, -cx * 4, -cy * 4, -cz * 4, 0.24, R(0.03, 0.06), i ? 1.6 : 3, i ? 0.5 : 2.4, 4.2, 0, 0);
    }
    if (h.state !== 'cast') VFX.kill(o);                  // the cast was broken off before the throw
  };
  f.tick(f, 0);
  starLight(f);
}

/** The throw: the star leaves the hand on a high arc for the spot aimed at, hangs there drinking the light in, and bursts. */
export function starThrow(h: Hero): void {
  const f = star;
  if (!f || !f.live || !held) return;
  held = false;
  Sound.at('star_throw', h.x, h.z);
  const e = f.mesh.matrix.elements, x0 = e[12], y0 = e[13], z0 = e[14], t0 = f.age;
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d0 = Math.hypot(dx, dz) || 1, d = clamp(d0, 2.6, 9.5);
  dx /= d0; dz /= d0;
  // (it flies a little quicker than it used to and a good deal higher: over the knight's head, where the eye behind him can follow it)
  const x1 = h.x + dx * d, z1 = h.z + dz * d, gy = h.groundAt(x1, z1), y1 = gy + HIGH, T = 0.2 + 0.028 * d, H = 1 + 0.2 * d;
  let drawn = false, rung = false, px = x0, py = y0, pz = z0, dusted = 0;
  f.tick = (o) => {
    const t = o.age - t0, u = t / T, left = T + HANG - t;
    // what stands where it will land feels it coming: drawn in under it from the last of its flight until it bursts
    if (!drawn && u > 0.75) { drawn = true; Foes.pull(x1, gy + 0.4, z1, 4.6, left + 0.1); }
    // the sound of the burst begins with the air going in: it is started that much before
    if (!rung && left <= 0.385) { rung = true; Sound.at('star_burst', x1, z1); }
    if (u < 1) {
      const x = lerp(x0, x1, u), y = lerp(y0, y1, u) + 4 * H * u * (1 - u), z = lerp(z0, z1, u);
      const vx = x1 - x0, vy = y1 - y0 + 4 * H * (1 - 2 * u), vz = z1 - z0, vl = Math.hypot(vx, vy, vz) || 1;
      VFX.place(o, x, y, z, 0, SF, SF, SF);
      o.u.uK.value.set(0.3, 1.2 + 0.15 * Math.sin(t * 44), 0.95, 0); o.u.uK2.value.set(o.age * 9, 0, 1.9 * sat(u * 5), SF);
      o.u.uCa.value.set(-vx / vl, -vy / vl, -vz / vl); o.u.uCb.value.set(0, 1, 1);
      // what it sheds: a string of motes along the way it came, that hang a moment and go out
      for (let i = 0; i < 4; i++) {
        const k = R(), w = i & 1;
        FX.add.spawn(lerp(px, x, k) + RS(0.1), lerp(py, y, k) + RS(0.1), lerp(pz, z, k) + RS(0.1), RS(0.5), R(-0.3, 0.5), RS(0.5), R(0.3, 0.75), R(0.05, 0.11), w ? 2.6 : 1.3, w ? 2 : 0.42, w ? 3.4 : 3.6, 0.5, 1.5);
      }
      px = x; py = y; pz = z;
      return;
    }
    const k = (t - T) / HANG;
    if (k >= 1) { VFX.kill(o); starBurst(x1, gy, z1, dx, dz, clamp(d / 6, 0.45, 1)); return; }
    // It hangs, and goes out: the heart dies, the points draw in, and what is left is a black body in a ring of its own
    // light, swelling, with everything round it sliding in. At the last it shrinks to nothing, and the ring blazes.
    const go = sat(k / 0.22), end = sat((k - 0.82) / 0.18), sw = 1 - Math.exp(-k * 7);
    VFX.place(o, x1, y1, z1, 0, SG, SG, SG);
    o.u.uK.value.set((0.3 + 0.62 * sw) * (1 - 0.8 * end * end), 1.2 * (1 - go), 0.95 * (1 - go), (0.5 + 1.1 * k) * go + 2.5 * end);
    o.u.uK2.value.set(o.age * 3, go, 0, SG); o.u.uCb.value.set(go, 1 - go, 0);
    // light and dust falling in to it from all round
    for (let i = 0; i < 5; i++) {
      const a = R(6.283), b = R(-0.25, 1.1), rr = R(2.4, 4.2), cx = Math.cos(a) * Math.cos(b) * rr, cy = Math.sin(b) * rr, cz = Math.sin(a) * Math.cos(b) * rr, v = R(8, 12) / rr, w = i & 1;
      if (y1 + cy > gy + 0.1) FX.add.spawn(x1 + cx, y1 + cy, z1 + cz, -cx * v, -cy * v, -cz * v, 0.9 / v, R(0.04, 0.08), w ? 2.4 : 1.2, w ? 1.8 : 0.4, w ? 3.4 : 3.4, 0, 0);
    }
    if (k > dusted) { dusted += 0.34; for (let i = 0; i < 4; i++) { const a = R(6.283), c = Math.cos(a), sn = Math.sin(a); FX.dust(x1 + c * 2.6, gy, z1 + sn * 2.6, 0.45, -c * 3, -sn * 3); } }
  };
}

/**
 * The star bursts over the ground at (x, y, z); (dx, dz) is the way it was travelling. `glare` scales the card of light
 * at its middle, which is drawn over everything: thrown short, it would hide the knight who threw it.
 */
export function starBurst(x: number, y: number, z: number, dx: number, dz: number, glare = 1): void {
  if (Foes.circle(x, y, z, 3.6, { dmg: 85, harm: 'void', push: 7 }, 0.35)) Clock.hitstop(0.08);
  const cy = y + HIGH;
  // the star again, for an instant, and enormous: its heart, and its points thrown out as far as the blow reaches
  const SB = 6.2, glint = VFX.spawn('voidstar', x, cy, z, 0, SB, SB, SB, 0.34);
  glint.tick = (f) => {
    const k = f.age / f.life, out = 1 - Math.exp(-k * 9);
    f.u.uK.value.set(0.55 + 0.5 * out, 2 * (1 - k) * (1 - k), 1.6 + 4.4 * out, 0); f.u.uK2.value.set(f.u.uSeed.value, 0, 0, SB); f.u.uCb.value.set(0, 3.6 * (1 - k) * (1 - k), 0);
  };
  glint.tick(glint, 0);
  VFX.flare(x, cy, z, 6 * glare, 0.72, 0.5, 1, 0.18, dx, dz, 1.2);
  // the wall of light running out from it at standing height, to a little past where the blow reached
  const wall = VFX.spawn('nova', x, y + 1.2, z, 0, 5.3, 1.5, 5.3, 0.6);
  wall.u.uCa.value.set(x, y, z);
  wall.tick = (f) => { const k = f.age / f.life, r = 0.5 + 4.6 * (1 - Math.exp(-k * 3.4)); f.u.uK.value.set(r, 1.3 + 1.2 * sat(k * 5) - 0.6 * k, 2.4 * sat((r - 0.6) / 1.1) * Math.pow(1 - k, 2.2), 0); };
  wall.tick(wall, 0);
  // what is left in the air: a cloud of dust the star lit, thinning for a second or two
  const neb = VFX.spawn('nebula', x, y + NH - 0.2, z, R(6.283), NB, NH, NB, 1.9);
  neb.u.uCa.value.set(0.3, 0.18, 1.3); neb.u.uCb.value.set(0.48, 0.13, 1.9);
  neb.tick = (f) => {
    const t = f.age, k = 1 - t / f.life;
    f.u.uK.value.set(0.8 + 1.7 * (1 - Math.exp(-3.6 * t)), 0.3 * Math.exp(-3 * t) + 0.12 * k, (0.5 + 1.5 * Math.exp(-5 * t)) * k, 1.5 * sat(t / 0.05) * k * k);
    f.u.uK2.value.x = 18 * Math.exp(-9 * t);
  };
  neb.tick(neb, 0);
  ripple(x, y, z, 1, 0.6, 0.35, 0.14, 0.9);
  const bl = VFX.spawn('blight', x, y, z, 0, BB, 1, BB, 9.5);
  bl.u.uCa.value.set(0.028, 0.016, 0.05); bl.u.uCb.value.set(0.15, 0.065, 0.23); bl.u.uK2.value.set(0.5, 0.25, 1.5, 0);
  bl.tick = (f) => {
    const t = f.age, out = sat((t - 6.5) / 3);
    f.u.uK.value.set(0.25 + 2.35 * (1 - Math.exp(-2.1 * t)) - 0.5 * out, 3.2 * Math.exp(-1.3 * t) + 0.12, 1.6 * Math.exp(-0.9 * t) * (0.75 + 0.25 * Math.sin(t * 5)) + 0.05, sat(t / 0.08) * (1 - out));
  };
  bl.tick(bl, 0);
  VFX.flash(x, cy, z, 0.74, 0.6, 1, 64, 13, 0.6, { pow: 2.6, glow: 4 });
  VFX.flash(x, y + 0.8, z, 0.55, 0.26, 1, 13, 8, 1.8, { pow: 1.2, glow: 2 });
  VFX.haze(x, y + 0.8, z, 3, 1.1, 0.9);
  VFX.punch(dx, dz, 5.5);
  // sparks thrown out with the wall, and motes that hang where it was
  const n = FX.n(70);
  for (let i = 0; i < n; i++) {
    const a = R(6.283), b = R(-0.1, 1.2), c = Math.cos(b), v = R(3.5, 11), w = i % 3 === 0;
    FX.add.spawn(x + Math.cos(a) * c * 0.4, cy + Math.sin(b) * 0.4, z + Math.sin(a) * c * 0.4, Math.cos(a) * c * v, Math.sin(b) * v * 0.7, Math.sin(a) * c * v, R(0.5, 1.4), R(0.035, 0.08), w ? 2.8 : 1.3, w ? 2.2 : 0.4, w ? 3.6 : 3.4, 1.4, 3.2);
  }
  for (let i = 0; i < n * 0.5; i++) {
    const a = R(6.283), rr = R(0.3, 2.8);
    FX.add.spawn(x + Math.cos(a) * rr, y + R(0.2, 2.2), z + Math.sin(a) * rr, RS(0.25), R(0.2, 0.9), RS(0.25), R(1.4, 3), R(0.03, 0.06), 1, 0.35, 2.8, -0.25, 0.5);
  }
}
