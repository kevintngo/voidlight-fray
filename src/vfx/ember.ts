// Ember: the fire the knight's blade throws. Three studies carry it.
//   volumes/14 soot flame    -> the sheet of fire a great swing leaves standing in the air (and the soot it turns to)
//   volumes/19 shock cells   -> the lance: a jet from the point of the blade, strung with shock diamonds
//   wear/15 charring front   -> the burn either leaves on the ground: cracked char, embers in the cracks, a glowing edge
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { Foes } from '../foes/foes';
import { Vector3 } from 'three';
import { R, RS, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';
import { blast } from './blast';
import { VFX } from './stage';

/** Half the side of the square of ground an arc of fire may cover, and half the height of the air above it. */
const HALF = 4.6, HH = 1.5;

// The study's plume stands on a straight axis; here that axis is bent into the arc the blade swept, so the same
// noise-eaten column becomes a curved sheet: narrow at the foot, bellying out, its lower part flame (brightest along
// the edges, where the study puts its filaments) and its top the cooler soot that hides the fire behind it. Each part
// of the arc keeps its own clock, started when the blade passed it: the sheet stands up behind the blade, burns down
// from the end that was lit first, and rolls outward as it goes.
//   uK: angle the sweep begins at, angle it ends at, radius it is lit at, height of the flames (m)
//   uK2: how much soot, seconds the sweep takes, how thick the sheet is, how far it rolls out (m)
const FLAME = /* glsl */ `
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec2 w = p.xz*${HALF.toFixed(1)}; float r = length(w), y = (p.y + 1.)*${HH.toFixed(1)};
  if (abs(r - uK.z - .5*uK2.w - .3) > 1.25 + .5*uK2.w) return;
  float th = atan(w.x, w.y), u = (th - uK.x)/(uK.y - uK.x);
  if (u < -.08 || u > 1.08) return;
  float a = uAge - uK2.y*clamp(u, 0., 1.);                          // how long ago the blade passed this part
  if (a <= 0.) return;
  float end = uLife - uK2.y, L = end*.6;
  float burn = smoothstep(0., .03, a)*(1. - smoothstep(.16, L, a));
  float s = th*uK.z, rise = 3.3*a + 1.2*a*a;
  // tongues: the top of the sheet is ragged, and what is left of it late is a few separate flames
  float lick = grain(vec3(s*2.2 + uSeed, a*1.5, 3.7));
  float top = uK.w*smoothstep(0., .07, a)*(1. - .45*smoothstep(.2, L, a))*(.42 + 1.1*lick);
  float h = 1.25*y/max(top, .02);
  if (h > 2.1) return;
  float noise = billow(vec3(s*2.3, y*1.6 - rise, r*2.4 + uSeed)*1.5);
  float axis = uK.z + uK2.w*(1. - exp(-a*4.2)) + .16*h*h + .07*sin(2.6*s + 4.*h - 2.2*rise);
  float width = uK2.z*(.075 + .17*sin(1.55*min(h, 1.9)));
  float q = abs(r - axis)/width;
  float ends = smoothstep(-.08, .03, u)*(1. - smoothstep(.97, 1.08, u));
  float plume = smoothstep(-.35, .36, 1. - q + 1.7*(noise - .5))*ends;
  float flame = plume*(1. - smoothstep(.28, 1.44, h + .42*(.5 - noise)));
  float soot = plume*smoothstep(.45, 1.15, h)*(1. - smoothstep(1.55, 2., h))*smoothstep(.06, .3, a)*(1. - smoothstep(L*.8, end, a))*uK2.x;
  float edge = gauss((q - .72 - .36*(noise - .5))/.24);
  flame *= (.32 + 1.4*edge)*burn;
  vec3 fire = mix(vec3(5.4, 1.9, .25), vec3(2.5, .33, .035), smoothstep(.1, .93, h));
  ex = vec3(2.4*soot + .7*flame);
  // soot has no light of its own: the fire under it warms its belly, the cold of the void finds the rest
  sc = .82*soot*(vec3(2.2, .7, .16)*exp(-1.5*h)*burn + vec3(.03, .04, .065));
  em = fire*flame*(.35 + 1.65*noise)*2.5;
}`;

// The study chars a billet from one end: a noisy front crosses the wood, behind it the surface breaks into cells of
// charcoal with light in the gaps, and the front itself is a thin bright line. Here the front is wherever the fire
// reached, and the ground is whatever the scene has there. The cells are broken up more than the study's (two sizes,
// warped, and the light left in them is patchy): its even grid suits a plank, not a floor seen from afar.
const CHAR = /* glsl */ `
vec3 charCells(vec2 p){ vec2 k = floor(p); float first = 9., second = 9., seed = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 id = k + vec2(x, y), v = id + .08 + .84*hash2(id) - p; float d = dot(v, v);
    if (d < first){ second = first; first = d; seed = hash(id + 3.9); } else second = min(second, d); }
  return vec3(sqrt(second) - sqrt(first), sqrt(first), seed); }
float roughness(vec2 g){ return .5*(fbm(g*1.7 + uSeed) - .5) + .2*(fbm(g*6.) - .5) + .04*(fbm(g*31.) - .5); }
// g: the ground; burnt: how charred this spot is; f: metres to the front (negative behind it); edge: where the front
// may glow; a: seconds since the fire came; heat: what is left of it; fade: what is left of the mark; scn: the scene
vec4 charred(vec2 g, float burnt, float f, float edge, float a, float heat, float fade, vec3 scn){
  float grit = fbm(g*61.), ash = fbm(g*5.3 + 3.1);
  vec2 warp = vec2(fbm(g*2.1 + 11.), fbm(g*2.1 + 37.)) - .5;
  vec3 big = charCells(g*4.6 + 1.7*warp), small = charCells(g*12.5 + 2.6*warp.yx + 5.);
  float crack = exp(-big.x*13.) + .4*exp(-small.x*19.)*smoothstep(.3, .65, ash);
  vec3 coal = mix(vec3(.085, .08, .078), vec3(.3, .285, .26), smoothstep(.38, .78, ash + .16*(big.z - .5)));
  coal *= (.6 + .55*grit)*(1. - .7*min(crack, 1.));
  // the char is lit by whatever lights the ground under it
  float lum = dot(scn, vec3(.3, .5, .2));
  float cover = burnt*fade*(.74 + .16*smoothstep(.01, .2, big.x));
  vec3 add = coal*lum*1.5*cover;
  // heat: strongest just behind the front, and what is left of it later lies in patches
  float patchy = mix(smoothstep(.36, .7, fbm(g*1.5 + uSeed*.7)), 1., exp(-a*3.));
  float ember = (exp(-abs(f + .12)*5.5) + .16)*(.25 + .75*patchy)*heat;
  add += (vec3(1.03, .257, .038)*pow(min(crack, 1.), .9) + vec3(.64, .107, .011)*exp(-big.x*4.5)*.3)*ember*burnt*4.2;
  add += vec3(.61, .167, .034)*exp(-abs(f)*30.)*(.2 + .8*grit)*edge*heat*heat*5.;
  return vec4(add, 1. - cover);
}
float heatLeft(float a){ return (exp(-a*2.1) + .5*(1. - smoothstep(0., .4, a)))*(1. - smoothstep(2.4, 4., a)); }
float markLeft(float a){ return smoothstep(0., .08, a)*(1. - smoothstep(uLife - 4.5, uLife - .2, uAge)); }`;

// The burn a sweep of fire leaves: the ring it rolled out along.
//   uK: begin angle, end angle, radius the fire was lit at, how far it rolled.  uK2: heat, seconds the sweep took
const SCORCH = /* glsl */ `${CHAR}
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 w = q.xz*${HALF.toFixed(1)}; float r = length(w), th = atan(w.x, w.y), u = (th - uK.x)/(uK.y - uK.x);
  if (u < -.2 || u > 1.2 || r > uK.z + uK.w + .8) return vec4(0., 0., 0., 1.);
  float a = uAge - uK2.y*clamp(u, 0., 1.);
  if (a <= 0.) return vec4(0., 0., 0., 1.);
  vec2 g = P.xz; float rough = roughness(g);                        // the grain of the burn belongs to the ground, not to the swing
  float ends = smoothstep(-.02, .14, min(u, 1. - u)*abs(uK.y - uK.x)*max(r, .6) + rough*.9);
  float f = r - (uK.z + .12 + uK.w*(1. - exp(-a*4.2))) + rough;     // the front: negative is burnt
  float inner = uK.z - .55 - r + rough*.7;
  float burnt = (1. - smoothstep(-.04, .05, f))*(1. - smoothstep(-.1, .12, inner))*ends;
  if (burnt <= .001 && abs(f) > .25) return vec4(0., 0., 0., 1.);
  return charred(g, burnt, f, ends, a, uK2.x*heatLeft(a), markLeft(a), scn);
}`;

// The study's jet: a core whose width breathes along its length, and inside it the crossing cones of the shock
// cells, each crossing a bright diamond, the train of them dying away downstream. The study's is a blue exhaust
// with pale diamonds; this one burns the blade's colour, keeps the blue as a thin skin, and is torn up by noise
// toward its far end. It is fired: its head runs out from the blade, and it dies from the blade outward.
//   uK: length of its box (m), how far its head has got (m), where it now begins (m), brightness.  uK2.x: how far the cells have streamed
//   uCa, uCb: colour of the core, colour of the diamonds
const JW = 0.75;
const JET = /* glsl */ `
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float xm = (p.z*.5 + .5)*uK.x;
  if (xm > uK.y + .1 || xm < uK.z - .3) return;
  vec2 c = p.xy*${JW.toFixed(2)}; float x = xm*.3475;                // the study's jet is 2.78 long: here 8 m
  c.y -= .016*x*x;                                                   // it lifts a little as it goes
  float far = smoothstep(.25, 1., xm/uK.x), n = billow(vec3(c*4.5, xm*1.5 - 11.*uAge) + uSeed);
  float support = smoothstep(uK.z - .05, uK.z + .12, xm)*(1. - smoothstep(uK.y - .9, uK.y, xm))*(1. - smoothstep(uK.x*.72, uK.x, xm + 1.6*(n - .5)));
  float phase = 15.*x - uK2.x;
  float radius = .8*(.11 + .045*x + .075*(.5 + .5*cos(phase))*exp(-.4*x));
  float r = length(c)*(1. + 2.2*far*(n - .5));
  if (r > radius*2.6) return;
  float core = gauss(r/max(.024, radius))*support;
  float cone = .8*(.023 + .145*abs(fract(phase/6.2831853) - .5)*2.);
  float diamonds = gauss((r - cone)/.03)*exp(-.8*x);
  float skin = gauss((r - 1.2*radius)/(.45*radius))*support*(1. - .7*far);
  em = (core*(uCa*(.5 + 1.1*n) + diamonds*uCb*(1. + 1.5*far)) + skin*vec3(.34, .1, .62)*.22)*uK.w;
  ex = vec3(.5*core);
}`;

// The burn under the lance. The jet passed over the ground, it was not ruled on it: what it leaves wanders, swells,
// breaks off in places and is never quite black (a straight dark bar across the floor reads as a fault in the picture).
//   uK: length (m), speed of the jet's head (m/s), half the width of the burn (m).  uK2.x: heat
const SEAR = /* glsl */ `${CHAR}
vec4 mark(vec3 q, vec3 P, vec3 scn){
  float x = (q.z*.5 + .5)*uK.x, z = q.x*.9, a = uAge - x/uK.y;
  if (a <= 0.) return vec4(0., 0., 0., 1.);
  vec2 g = P.xz; float rough = roughness(g), along = x/uK.x;
  float wander = .42*(fbm(g*.55 + uSeed) - .5) + .3*rough;
  float broken = smoothstep(.3, .6, fbm(g*.85 + uSeed*1.7 + 4.) + .3*(1. - along));
  float wide = uK.z*(.5 + 1.7*fbm(g*.7 + 9. + uSeed))*(.6 + .4*smoothstep(0., 2.5, x));
  float ends = smoothstep(0., .6, x + rough)*(1. - smoothstep(uK.x*.5, uK.x - .2, x + 2.*rough));
  float f = abs(z + wander) - wide + .3*rough;
  float burnt = (1. - smoothstep(-.2, .12, f))*ends*broken;
  if (burnt <= .001 && abs(f) > .25) return vec4(0., 0., 0., 1.);
  return charred(g, burnt*.6, f, ends*broken, a, uK2.x*heatLeft(a), markLeft(a), scn);
}`;

VFX.volume('flame', FLAME, { steps: 30, unit: 0.9, pool: 3, order: 10 });
VFX.decal('scorch', SCORCH, { pool: 5 });
VFX.volume('jet', JET, { steps: 44, pool: 2, order: 11 });
VFX.decal('sear', SEAR, { pool: 4 });

/**
 * A swing that throws fire: a sheet of flame along the arc from angle `from` to `to` (about `yaw`, the way the knight
 * faces), lit as the blade passes over `sweep` seconds, rolling outward from `reach`, and the burn it leaves.
 * `power` 0..1 scales its height, how far it rolls and how long it lasts.
 */
export function emberWave(x: number, y: number, z: number, yaw: number, from: number, to: number, reach: number, sweep: number, power = 1): void {
  Sound.at('cleave', x, z, 0.6 + 0.4 * power);
  const roll = 1.25 * power, life = 0.72 + 0.62 * power;
  const head = (t: number): number => lerp(from, to, sat(t / sweep));
  const fl = VFX.spawn('flame', x, y + HH, z, yaw, HALF, HH, HALF, life);
  fl.u.uK.value.set(from, to, reach + 0.1, 0.5 + 0.55 * power); fl.u.uK2.value.set(0.35 + 0.65 * power, sweep, 0.75 + 0.5 * power, roll);
  if (power > 0.5) {
    const sc = VFX.spawn('scorch', x, y, z, yaw, HALF, 0.9, HALF, 9 + 4 * power);
    sc.u.uK.value.set(from, to, reach + 0.1, roll); sc.u.uK2.value.set(power, sweep, 0, 0);
  }
  // the light of it: a hard flare that rides the blade, then the glow of the sheet
  const mid = (from + to) / 2, mx = x + Math.sin(yaw + mid) * reach * 0.8, mz = z + Math.cos(yaw + mid) * reach * 0.8;
  const fa = VFX.flash(mx, y + 1.1, mz, 1, 0.5, 0.17, 12 + 26 * power, 6 + 5 * power, 0.45 + 0.5 * power, { pow: 2.2, glow: 1 + 2.5 * power });
  fa.tick = (f) => { const a = head(f.age), rr = (reach + roll * (1 - Math.exp(-f.age * 4.2))) * 0.75; f.src.x = x + Math.sin(yaw + a) * rr; f.src.z = z + Math.cos(yaw + a) * rr; };
  fa.tick(fa, 0);
  if (power > 0.5) VFX.haze(mx, y + 0.6, mz, 2.2, 0.9 * power, 1.4);
  // sparks torn off the arc, and cinders that hang in the air after
  const n = FX.n(8 + 48 * power);
  for (let i = 0; i < n; i++) {
    const a = yaw + lerp(from, to, R()), c = Math.cos(a), s = Math.sin(a), rr = reach + RS(0.25), v = R(2.5, 8) * (0.6 + 0.4 * power);
    FX.add.spawn(x + s * rr, y + R(0.15, 1.1), z + c * rr, s * v + RS(0.8), R(0.6, 3.6), c * v + RS(0.8), R(0.35, 1.05), R(0.035, 0.08), 7.5, R(2.2, 4), 0.7, 7, 2.2, y, 1);
  }
  for (let i = 0; i < n * 0.5; i++) {
    const a = yaw + lerp(from, to, R()), rr = reach + R(1.6) * power;
    FX.add.spawn(x + Math.sin(a) * rr, y + R(0.2, 1.4), z + Math.cos(a) * rr, RS(0.3), R(0.4, 1.3), RS(0.3), R(1.2, 2.8), R(0.03, 0.06), 6, 2.1, 0.5, -0.4, 0.6);
  }
}

const LANCE = 8, HEAD = 90, HOLD = 0.3, BLADE = 1.3;
const _tip = new Vector3();

/** The lance: a jet of fire from the point of the knight's blade along the way it is aimed. */
export function emberLance(h: Hero): void {
  const yaw = h.aimYaw, dx = Math.sin(yaw), dz = Math.cos(yaw), life = HOLD + 0.24;
  h.at('blade', _tip, 0, 0, BLADE);
  const jet = VFX.spawn('jet', _tip.x + dx * LANCE / 2, _tip.y, _tip.z + dz * LANCE / 2, yaw, JW, JW, LANCE / 2, life);
  jet.u.uCa.value.set(1.9, 0.3, 0.03); jet.u.uCb.value.set(9, 4.3, 1.3);
  jet.tick = (f) => {
    const t = f.age;
    // it stays on the point of the blade while the knight holds the thrust
    if (h.state === 'cast') { h.at('blade', _tip, 0, 0, BLADE); VFX.place(f, _tip.x + dx * LANCE / 2, Math.max(_tip.y, h.y + 0.5), _tip.z + dz * LANCE / 2, yaw, JW, JW, LANCE / 2); }
    f.u.uK.value.set(LANCE, Math.min(LANCE, 0.4 + HEAD * t), Math.max(0, t - HOLD) * 38, 1.15 * (0.85 + 0.15 * Math.sin(t * 90)) * (1 - 0.5 * sat((t - HOLD) / 0.2)));
    f.u.uK2.value.x = 26 * t;
    // the fire bursts on each thing it reaches, in the order it reaches them
    while (struck < inWay.length && inWay[struck].d <= 0.4 + HEAD * t) {
      const e = inWay[struck++].f;
      if (!e.alive) continue;
      const ex = e.x - dx * e.r * 0.6, ez = e.z - dz * e.r * 0.6, ey = e.y + e.def.height * 0.55;
      const died = e.take({ dmg: 70, harm: 'fire', push: 11, burn: 2.6 }, hx, hz, dx, dz) && !e.alive;
      // what it kills goes up with its own boiler; what stands takes the burst on its plate
      if (!died) blast(ex, ey, ez, e.r > 0.6 ? 1.25 : 0.9, dx, dz);
      Sound.at('blast', ex, ez, struck === 1 ? 1 : 0.6, R(0.9, 1.12));
      if (struck === 1) Clock.hitstop(0.07);
    }
  };
  const hx = h.x, hz = h.z, inWay = Foes.along(h.x, h.y, h.z, yaw, LANCE + 1.2, 0.8);
  let struck = 0;
  jet.tick(jet, 0);
  const x0 = _tip.x, z0 = _tip.z, y0 = _tip.y;
  Sound.at('lance', h.x, h.z);
  const sear = VFX.spawn('sear', x0 + dx * LANCE / 2, h.y, z0 + dz * LANCE / 2, yaw, 0.9, 0.4, LANCE / 2, 7.5);
  sear.u.uK.value.set(LANCE, HEAD * 0.5, 0.15, 0); sear.u.uK2.value.x = 0.7;
  // light: a hard flare at the blade, and the glow of the jet running out along it
  VFX.flash(x0 + dx * 0.4, y0 + 0.2, z0 + dz * 0.4, 1, 0.55, 0.2, 44, 8, 0.5, { pow: 2, glow: 3 });
  const run = VFX.flash(x0, y0 + 0.3, z0, 1, 0.5, 0.17, 30, 9, life + 0.15, { pow: 1.3, glow: 2.4 });
  run.tick = (f) => { const d = Math.min(LANCE * 0.62, 2 + 40 * f.age); f.src.x = x0 + dx * d; f.src.z = z0 + dz * d; };
  VFX.haze(x0 + dx * 2, y0, z0 + dz * 2, 1.6, 0.8, 1); VFX.haze(x0 + dx * 5, y0, z0 + dz * 5, 1.8, 0.7, 1.1);
  VFX.punch(-dx, -dz, 6.5);
  h.flare = 9;
  const n = FX.n(46);
  for (let i = 0; i < n; i++) {
    const d = R(LANCE * 0.85), v = R(5, 17), a = R(6.283), o = R(0.05, 0.22);
    FX.add.spawn(x0 + dx * d + dz * Math.cos(a) * o, y0 + Math.sin(a) * o, z0 + dz * d - dx * Math.cos(a) * o, dx * v + RS(1.6), R(-0.6, 2.4), dz * v + RS(1.6), R(0.3, 0.8), R(0.03, 0.075), 7.5, R(2.2, 4), 0.7, 5, 2.4, -1000, 1);
  }
}
