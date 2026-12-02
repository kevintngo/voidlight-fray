// What the two ground-breaking spells (Skybreak, Faultline) have in common: how hot things glow, how smoke and dust
// are given lobes, the dirt a blow throws up, and the sparks and cinders that go with fire. The recipes are the
// realistic studies' (vfx_realistic: 01 fuel-air fireball, 05 smoke plume, 07 dirt geyser): an envelope, eaten into
// lobes by noise with a hard edge, and lit from two sides so the lobes have form.
import { R, RS, TAU, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';
import { VFX, type Fx } from '../vfx/stage';

/** Needs no noise: for volumes and ground marks alike. */
export const PYRO = /* glsl */ `
// what a body gives off at temperature t (0 cold, 0.5 orange, 1 yellow, 1.6 white): the studies' black-body ramp
vec3 heatGlow(float t){
  t = clamp(t, 0., 1.65);
  vec3 c = mix(vec3(.01, .002, .0005), vec3(.65, .065, .004), smoothstep(.06, .24, t));
  c = mix(c, vec3(2.1, .46, .025), smoothstep(.24, .48, t));
  c = mix(c, vec3(3.8, 1.58, .2), smoothstep(.48, .76, t));
  c = mix(c, vec3(5.6, 3.7, 1.25), smoothstep(.76, 1.06, t));
  c = mix(c, vec3(8.5, 7.6, 6.1), smoothstep(1.06, 1.48, t));
  return c*smoothstep(.05, .16, t);
}
float smin(float a, float b, float k){ float h = clamp(.5 + .5*(b - a)/k, 0., 1.); return mix(b, a, h) - k*h*(1. - h); }
`;

/** Lobed noise for volumes: round swellings with sharp creases between them (the studies' billow). */
export const PUFF = /* glsl */ `
float puff1(vec3 p){ return abs(2.*grain(p) - 1.); }
float puff(vec3 p){ return .56*abs(2.*grain(p) - 1.) + .29*abs(2.*grain(p*2.13 + vec3(-8.4, 6.2, 14.1)) - 1.) + .15*abs(2.*grain(p*4.31 + 3.7) - 1.); }
`;

/** The light the void leaves on smoke and dust: from above and a little toward the viewer's left. */
export const SKY_LIGHT = 'const vec3 SKY_DIR = vec3(-.14, .89, .42); const vec3 SKY_COL = vec3(.44, .5, .66);';

// Dirt thrown up by a blow (the geyser study): a roll of dust that runs out over the ground, and a cone of earth
// thrown up out of the middle, streaked the way it was thrown and ragged at the top. It gives no light of its own:
// the cold of the sky finds its top, and whatever burns under it warms its foot.
//   uK: the ring's radius now (m), its thickness (m), the column's height now (m), the column's radius at its foot (m)
//   uK2: half the box (m), how much dust.  uCa: the dust's own colour.  uCb: the light at its foot
const DUST = /* glsl */ `${PYRO}${PUFF}${SKY_LIGHT}
float dustAt(vec3 w, bool fine){
  float rxz = length(w.xz), d = 0.;
  vec2 dir = w.xz/max(rxz, .001);
  if (uK.y > 0. && w.y < uK.y*1.75){
    // the surge: its front is ragged (fingers run ahead, gaps open between them), tallest where it rolls, and what it
    // leaves behind it lies low and thins toward the middle
    float finger = grain(vec3(dir*1.7, uSeed)) + .5*grain(vec3(dir*4.6, uSeed + 9.));
    float x = (rxz - uK.x*(.6 + .42*finger))/uK.y;
    if (x < 1.2){
      vec3 a = vec3(w.x, w.y*1.6, w.z)*(1.15/uK.y) - vec3(dir.x, .35, dir.y)*uAge*.9 + uSeed;
      float n = fine ? puff(a) : puff1(a);
      float tall = uK.y*(.4 + .75*smoothstep(-2.6, -.2, x))*(.55 + .9*n);
      float body = smoothstep(1., -.1, x + (n - .4)*1.2)*mix(.12, 1., smoothstep(-4.5, -.4, x));
      d = body*smoothstep(tall, tall*.25, w.y)*smoothstep(-.05, .08, w.y)*(.5 + 1.1*n);
    }
  }
  if (uK.z > 0.){
    float y = w.y/uK.z;
    if (y < 1.25 && y > -.02){
      float rad = uK.w*(.75 + 1.9*pow(max(y, 0.), 1.15));
      if (rxz < rad*1.55){
        vec3 a = vec3(w.x, w.y*.45 - uAge*1.7, w.z)*(1.6/uK.w) + uSeed;
        float n = fine ? puff(a) : puff1(a);
        float streak = grain(vec3(dir*2.3*(1. + rxz/rad), y*1.5 - uAge*1.2) + uSeed);
        float body = smoothstep(1.1, .45, rxz/rad + (n - .4)*.7)*(1. - smoothstep(.5, 1.05, y + (n - .45)*.6 + .3*(streak - .5)));
        d += body*(.4 + 1.25*streak*streak)*smoothstep(0., .08, y);
      }
    }
  }
  return d*uK2.w;
}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 w = p*uK2.xyz; w.y += uK2.y;
  float d = dustAt(w, true);
  if (d <= .003) return;
  float above = dustAt(w + SKY_DIR*.55, false);
  vec3 light = SKY_COL*(.1 + .55*exp(-above*1.5)) + uCb*exp(-w.y*.8)/(1. + .16*dot(w, w));
  ex = vec3(d*1.9);
  sc = uCa*light*d*1.9;
}`;
VFX.volume('dustburst', DUST, { steps: 28, pool: 4, order: 9 });

export interface DustOpts {
  /** how far the ring of dust runs out (m), and how thick it rolls (m); 0: no ring */
  ring?: number; thick?: number;
  /** how high the earth is thrown (m), and how wide at its foot (m); 0: no column */
  column?: number; foot?: number;
  /** how much of it there is, and how long it hangs (s) */
  dust?: number; life?: number;
  /** the light at its foot (linear rgb): fire under it */
  warm?: readonly [number, number, number];
  /** the dust's own colour */
  tint?: readonly [number, number, number];
}

/** Earth and dust thrown up from a spot on the ground. */
export function dustBurst(x: number, y: number, z: number, o: DustOpts = {}): Fx {
  const ring = o.ring ?? 3, thick = o.thick ?? 0.6, column = o.column ?? 0, foot = o.foot ?? 0.5, dust = o.dust ?? 1, life = o.life ?? 1.6;
  const hx = Math.max(ring + thick * 1.6, foot * 3.4) + 0.3, hy = Math.max(thick * 1.5, column * 0.62) + 0.2;
  const f = VFX.spawn('dustburst', x, y + hy - 0.05, z, 0, hx, hy, hx, life);
  const tint = o.tint ?? [0.3, 0.265, 0.235], warm = o.warm ?? [0, 0, 0];
  f.u.uCa.value.set(tint[0], tint[1], tint[2]);
  f.tick = (q) => {
    const t = q.age, k = t / q.life, out = 1 - Math.exp(-t * 4.6);
    // the ring thins as it spreads; the column stands a moment, then falls back into itself
    q.u.uK.value.set(0.4 + (ring - 0.4) * out, ring > 0 ? thick * (0.45 + 0.55 * out) : 0, column * (1 - Math.exp(-t * 7)) * (1 - 0.35 * sat((k - 0.35) / 0.65)), foot * (1 + 0.5 * k));
    q.u.uK2.value.set(hx, hy, hx, dust * sat(t / 0.04) * (1 - k * k) / (1 + 0.22 * ring * out));
    const glow = Math.exp(-t * 3.2);
    q.u.uCb.value.set(warm[0] * glow, warm[1] * glow, warm[2] * glow);
  };
  f.tick(f, 0);
  return f;
}

/**
 * A fireball that rolls up into smoke, of a kind made from BALL (skybreak-glsl.ts). `size` 1 is the great one at the
 * end of Skybreak's fall (three metres across its cap within a breath), `pace` how quickly it lives (1: seven
 * seconds), (wx, wz) the way the air leans it, `rise` how eagerly it climbs (above 1: a column more than a ball),
 * `heat` how hot it starts (1: white).
 */
export function fireball(kind: string, x: number, y: number, z: number, size: number, pace: number, wx: number, wz: number, rise = 1, heat = 1): Fx {
  const io = (u: number): number => { u = sat(u); return u * u * (3 - 2 * u); };
  const ball = VFX.spawn(kind, x, y, z, 0, 1, 1, 1, 7 * pace);
  ball.tick = (q) => {
    const t = q.age / pace, grow = 1 - Math.exp(-t * 5), Rc = size * (0.85 + 2.05 * grow + 0.2 * t), yc = size * (0.75 + rise * (1.7 * (1 - Math.exp(-t * 3)) + 0.92 * t));
    const lean = size * (0.3 * t + 0.1 * t * t), skirt = 1.05 * (1 - io((t - 0.1) / 0.4));
    const hx = Rc * 1.5 + lean * 1.3 + 0.4 * size, hy = (yc + Rc * 0.86 + 0.5 * size) / 2;
    VFX.place(q, x, y + hy - 0.1 * size, z, 0, hx, hy, hx);
    q.u.uK.value.set(Rc, yc, 1.62 * heat * Math.exp(-t * 1.05), sat(q.age / 0.04) * (1 - io((t - 4.2) / 2.8)));
    q.u.uK2.value.set(hx, hy, hx, 2.5 * (1 - Math.exp(-t * 1.5)) + 0.22 * t);
    q.u.uCa.value.set(wx * lean, wz * lean, 0.55 * io((t - 1.3) / 5.5));
    // the crust of soot: none at the first instant; the lobes are dark within a breath, by two thirds of a second
    // only the creases are open, and by two they have closed
    q.u.uCb.value.set(skirt, 1 - 0.5 * io((t - 1.4) / 3), -0.4 + 0.78 * (1 - Math.exp(-t * 3.2)) + 0.05 * t);
  };
  ball.tick(ball, 0);
  return ball;
}

/** Sparks thrown from a spot: hot, quick, falling. `up` is how much of their speed is upward (0 flat .. 1 straight up). */
export function sparks(x: number, y: number, z: number, n: number, speed: number, up: number, spread = 0.2): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), v = speed * R(0.35, 1), u = sat(up + RS(0.35)), flat = Math.sqrt(1 - u * u);
    FX.add.spawn(x + RS(spread), y + R(0.3), z + RS(spread), Math.cos(a) * v * flat, v * u, Math.sin(a) * v * flat, R(0.35, 1.1), R(0.03, 0.075), 7.5, R(2.2, 4.2), 0.7, 10, 1.6, y, 1);
  }
}
/** Molten rock thrown high: heavy drops that climb, hang and come back down, cooling from yellow to red as they are spawned. */
export function molten(x: number, y: number, z: number, n: number, speed: number, lean = 0.3): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), vy = speed * R(0.45, 1), vr = speed * lean * R(0.1, 1), g = 13, life = Math.min(2.6, (2 * vy) / g * R(0.8, 1.05)), hot = R();
    FX.add.spawn(x + RS(0.25), y + R(0.4), z + RS(0.25), Math.cos(a) * vr, vy, Math.sin(a) * vr, life, R(0.05, 0.13), 6 + 4 * hot, 1.6 + 3.2 * hot, 0.25 + 0.9 * hot * hot, g, 0.25);
  }
}
/** Cinders that drift down over a patch of ground for a while (what went up coming back). */
export function cinders(x: number, y: number, z: number, n: number, r: number, height: number): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), d = Math.sqrt(R()) * r, fall = R(1.4, 3.2), h = height * R(0.35, 1);
    FX.add.spawn(x + Math.cos(a) * d, y + h, z + Math.sin(a) * d, RS(0.5), -fall, RS(0.5), Math.min(3.4, h / fall), R(0.03, 0.065), 5.5, R(1.2, 2.4), 0.35, 0.5, 0.15);
  }
}
/** Clods of earth thrown out of a spot: dark, heavy, gone when they land. */
export function clods(x: number, y: number, z: number, n: number, speed: number, up: number, dirX = 0, dirZ = 0, spread = Math.PI): void {
  n = FX.n(n);
  const a0 = Math.atan2(dirZ, dirX);
  for (let i = 0; i < n; i++) {
    const a = a0 + RS(spread), v = speed * R(0.3, 1), u = sat(up + RS(0.3)), flat = Math.sqrt(1 - u * u), g = 15, c = R(0.035, 0.075);
    FX.soft.spawn(x + RS(0.4), y + R(0.2), z + RS(0.4), Math.cos(a) * v * flat, v * u, Math.sin(a) * v * flat, Math.min(2.4, (2 * v * u) / g + 0.15), R(0.07, 0.19), c, c * 0.93, c * 0.86, g, 0.15);
  }
}
/** Dark smoke and dust as soft puffs: cheap body for what the volumes cannot afford to be everywhere. */
export function smokePuffs(x: number, y: number, z: number, n: number, spread: number, rise: number, size: number, shade = 0.03, life = 1.6): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) FX.soft.spawn(x + RS(spread), y + R(0.1, 0.6), z + RS(spread), RS(0.7), rise * R(0.5, 1.2), RS(0.7), life * R(0.7, 1.3), size * R(0.7, 1.3), shade, shade * 0.94, shade * 0.9, -0.2, 0.9);
}

/** Whether the hero could stand at a spot. (Asks by stepping there and back: the hero is the one who knows the ground.) */
export function standable(h: Hero, x: number, z: number): boolean {
  const ox = h.x, oz = h.z, oy = h.y, okX = h.okX, okZ = h.okZ, vx = h.vx, vz = h.vz;
  const ok = h.warp(x, z);
  h.x = ox; h.z = oz; h.y = oy; h.okX = okX; h.okZ = okZ; h.vx = vx; h.vz = vz;
  return ok;
}
