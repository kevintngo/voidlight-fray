// Faultline: the hero drives the blade into the ground with both hands, and the ground comes open away from it. The
// rupture does not lie down. As it runs out toward the spot aimed at it turns the crust up and over on both sides,
// plate after plate, each pair a beat after the last and each taller and farther apart than the pair before, and
// between each pair it throws up a gout of what is molten underneath; under what it was aimed at it ends in a crown
// of rock and the largest gout of all. So from behind the hero it is a wedge that opens and climbs away from him, and
// from the side a fence going up post by post.
// What it leaves is light and not smoke: the undersides of the plates and the bed they were torn out of glow and
// cool, a low fire and its glare stand in the throat, and embers climb out of it.
// Once the blade is in, the rupture is its own thing: it runs and burns out whether or not the hero stays to watch.
// The shaders are in faultline-glsl.ts; the sparks, molten drops and clods it shares with Skybreak in skybreak-pyro.ts.
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, clamp, sat } from '../core/math';
import { FX } from '../engine/particles';
import { CAM, camera } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { Land } from '../world/land';
import { CRACK, GOUT, WALL } from './faultline-glsl';
import { clods, molten, sparks, standable } from './skybreak-pyro';

VFX.decal('faultcrack', CRACK, { pool: 3, order: 1 });
VFX.volume('faultwall', WALL, { steps: 16, pool: 2, order: 10 });
VFX.volume('faultgout', GOUT, { steps: 14, pool: 10, order: 11 });

/** The beats of the cast (seconds): the blade starts up, the blade goes in. */
const T_RAISE = 0.08, T_SLAM = 0.37, DUR = 1.6;
/** How far from the blade the first heave stands (m), the beat between one heave and the next and the breath held before the last (s), and how long the mark lies. */
const FIRST = 1.9, BEAT = 0.08, HOLD = 0.07, MARK_S = 13;

// The body: up on the toes with the blade overhead in both hands (the hop itself is driven in tick), down on one knee
// with it driven in, held there against the shaking while the ground goes, then wrenched free.
const KNEEL = legs(0.5, 0.36, -0.48, { sL: 0.1, sR: 0.05 });
const CLIP = clip([
  { t: T_RAISE, e: 'io', p: { torX: 0.2, headX: 0.1, aRx: -0.9, aRz: -0.1, fRx: -1.2, blX: 1.2, blY: 0, aLx: -0.9, aLz: -0.3, fLx: -1.2, ...legs(0.2, 0.16, -0.14) } },
  { t: 0.25, e: 'out', p: { torX: -0.36, torY: 0, headX: -0.3, aRx: -2.95, aRz: -0.12, fRx: -0.4, blX: HPI + 0.55, aLx: -2.9, aLz: -0.22, fLx: -0.45, ...legs(0, 0.1, -0.08), lLx: 0.2, sLx: 0.5, lRx: 0.1, sRx: 0.7 } },
  { t: 0.31, e: 'lin', p: { torX: -0.3, aRx: -2.7, blX: HPI + 0.3 } },
  { t: T_SLAM, e: 'in3', p: { torX: 0.72, torY: 0.06, headX: 0.38, aRx: -0.98, aRz: 0.08, fRx: -0.5, blX: 2.75, aLx: -1.0, aLz: -0.28, fLx: -0.5, ...KNEEL } },
  { t: 0.46, e: 'back', p: { torX: 0.62, ...legs(0.44, 0.36, -0.48, { sL: 0.1, sR: 0.05 }) } },
  // the ground fights the blade
  { t: 0.62, e: 'io', p: { torX: 0.7, torY: -0.05, headX: 0.3, aRx: -1.04, ...KNEEL } },
  { t: 0.78, e: 'io', p: { torX: 0.64, torY: 0.05, aRx: -0.95 } },
  { t: 0.94, e: 'io', p: { torX: 0.72, torY: -0.04, headX: 0.1, aRx: -1.05 } },
  { t: 1.1, e: 'io', p: { torX: 0.66, torY: 0.03, headX: -0.2, aRx: -0.96 } },
  // and lets it go
  { t: 1.32, e: 'io', p: { torX: 0.34, headX: -0.25, aRx: -0.75, fRx: -0.7, blX: 2.2, aLx: -0.3, aLz: 0.1, fLx: -0.4, ...legs(0.3, 0.3, -0.36) } },
  { t: DUR, e: 'io', p: { torX: 0.06, torY: 0, headX: 0, ...CARRY, aLx: 0.02, aLz: 0, fLx: -0.22, ...legs(0.05, 0.14, -0.12) } },
]);

/** One rupture: where the blade went in, the way it runs, and how far it has got. */
interface Rip {
  x: number; y: number; z: number;
  /** along it, and across it (the box's own z and x) */
  ux: number; uz: number; lx: number; lz: number;
  len: number;
  /** the wander's two phases; where each fork leaves, and how long it is (signed: the side it takes) */
  p1: number; p2: number; fs: [number, number]; fl: [number, number];
  /** how many heaves it makes and how many it has made, how fast its point runs (m/s), which forks have left, who has been thrown already, and whether each metre of it has ground under it */
  n: number; done: number; v: number; forked: [boolean, boolean]; hit: Set<unknown>; ok: boolean[];
}
interface Spot { x: number; z: number }
const _a: Spot = { x: 0, z: 0 }, _b: Spot = { x: 0, z: 0 }, _cam: Spot = { x: 0, z: 0 };
const smooth = (a: number, b: number, v: number): number => { const u = sat((v - a) / (b - a)); return u * u * (3 - 2 * u); };

// (these two are faultWander and faultFork in faultline-glsl.ts: the shaders draw the fissure where these say it is)
function wander(r: Rip, s: number): number { return smooth(0, 2.5, s) * (0.55 * Math.sin(0.55 * s + r.p1) + 0.2 * Math.sin(1.7 * s + r.p2)); }
function at(r: Rip, s: number, out: Spot, fork = -1, a = 0): Spot {
  const w = fork < 0 ? wander(r, s) : wander(r, r.fs[fork]) + Math.sign(r.fl[fork]) * (0.6 * a + 0.05 * a * a), d = fork < 0 ? s : r.fs[fork] + a;
  out.x = r.x + r.ux * d + r.lx * w; out.z = r.z + r.uz * d + r.lz * w;
  return out;
}
/** The height of the ground at a spot on the fissure (its own where the ground there is another floor's). */
function floor(h: Hero, r: Rip, p: Spot): number { const y = h.groundAt(p.x, p.z); return Math.abs(y - r.y) < 2.5 ? y : r.y; }
/** How far along it the heaves stand: evenly, the first a stride from the blade and the last at its end. */
function station(r: Rip, i: number): number { const first = Math.min(FIRST, r.len * 0.4); return first + (r.len - first) * i / (r.n - 1); }

/**
 * A plate of crust turned up and over, away from the line: hinged at (x, z), `wide` along the hinge and `tall` when it
 * stands, thrown `lean` radians past upright toward `yaw`. Its old surface is left facing outward and down, and its
 * broken underside, still lit from below, back the way it came: toward the throat, and toward whoever opened it.
 * With `spike` it is a fang: it narrows to a point.
 */
function plate(h: Hero, x: number, z: number, yaw: number, wide: number, tall: number, thick: number, lean: number, delay = 0, heat = 0.46, spike = false): void {
  if (!standable(h, x, z)) return;
  Rubble.slab(x, z, yaw, wide, tall, thick, HPI + lean, { rise: 0.15, delay, life: R(3.8, 5), heat, spike });
}

/**
 * A gout of what is molten thrown up out of (x, y, z): `tall` metres, opening to `across` either side of the line and
 * `along` it (yaw is the way the line runs). Close to the eye it is thinned, so that a rupture run toward the camera
 * does not end in a screen of fire.
 */
function gout(x: number, y: number, z: number, yaw: number, across: number, tall: number, along: number, pace = 1): Fx {
  const near = 0.25 + 0.75 * sat((Math.hypot(camera.position.x - x, camera.position.z - z) - 3) / 6);
  const f = VFX.spawn('faultgout', x, y + tall / 2 - 0.05, z, yaw, across, tall / 2, along, 0.52 * pace);
  f.tick = (q) => {
    const t = q.age / pace;
    q.u.uK.value.set(tall, 1 - Math.exp(-t * 17), 1.1 * sat((t - 0.14) / 0.36), 1.1 - 0.28 * sat(t / 0.5));
    q.u.uK2.value.set(across, tall / 2, along, 0.9 * near * (1 - sat((t - 0.3) / 0.22)));
  };
  f.tick(f, 0);
  return f;
}

/** The blade goes in, and the rupture is let go. */
function slam(h: Hero): void {
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.6) { dx = Math.sin(h.yaw); dz = Math.cos(h.yaw); } else { dx /= d; dz /= d; }
  const x = h.x + dx * 0.95, z = h.z + dz * 0.95, y = h.y, side = R() < 0.5 ? -1 : 1;
  // it ends under the spot aimed at: no nearer than eight metres, no farther than fifteen
  let len = clamp(d - 0.95, 8, 15);
  const r: Rip = { x, y, z, ux: dx, uz: dz, lx: dz, lz: -dx, len, p1: R(TAU), p2: R(TAU), fs: [0, 0], fl: [0, 0], n: 2, done: 0, v: 1, forked: [false, false], hit: new Set(), ok: [] };
  // it runs as far as there is ground to tear: two metres of none (a wall, the edge of the deck) and it stops there
  for (let i = 0, gap = 0; i < len; i++) {
    const ok = standable(h, at(r, i + 0.5, _a).x, _a.z);
    r.ok.push(ok); gap = ok ? 0 : gap + 1;
    if (gap >= 2 && i >= 3) { len = i - 1; break; }
  }
  // (a short one heaves in fewer places and forks less far)
  r.len = len; r.n = clamp(Math.round(len / 1.9), 2, 8); r.v = (len - station(r, 0)) / ((r.n - 1) * BEAT);
  r.fs = [len * R(0.4, 0.48), len * R(0.64, 0.72)]; r.fl = [side * Math.min(R(3, 4.2), len * 0.3), -side * Math.min(R(2.4, 3.4), len * 0.24)];

  Sound.at('faultline_slam', x, z); Sound.at('faultline_rip', x + dx * 4, z + dz * 4);
  Clock.hitstop(0.07); VFX.punch(dx, dz, 10);
  h.flare = 10;
  Land.shatter(x, z, 1.7, 0.8); Land.push(x, z, 5, 1);
  Rubble.burst(x, y, z, 8, { speed: 7, up: 0.7, size: 0.18, heat: 0.5, dirX: dx, dirZ: dz, spread: 1.2 });
  Foes.circle(x, y, z, 2.2, { dmg: 60, harm: 'force', push: 6 }, 0.4);
  VFX.flash(x, y + 0.5, z, 1, 0.6, 0.25, 60, 12, 0.4, { pow: 2.2, glow: 3 });
  sparks(x, y + 0.1, z, 60, 12, 0.6); clods(x, y, z, 30, 9, 0.6, dx, dz, 1.4);
  FX.dustRing(x, y, z, 1.3, 5, 0.9);

  // the mark, the light that stands in it, and the light that runs with the tear
  const cx = x + dx * len / 2, cz = z + dz * len / 2, yaw = Math.atan2(dx, dz), HW = 4.4, HZ = len / 2 + 1.6, WH = 1.5, WX = 2.7;
  const flat = Math.hypot(CAM.fwd.x, CAM.fwd.z) || 1, across = (CAM.fwd.x * r.lx + CAM.fwd.z * r.lz) / flat;
  const tOut = len / r.v + HOLD;
  const crack = VFX.spawn('faultcrack', cx, y, cz, yaw, HW, 2.6, HZ, MARK_S);
  const wall = VFX.spawn('faultwall', cx, y + WH - 0.05, cz, yaw, WX, WH, len / 2 + 0.3, tOut + 5.6);
  for (const f of [crack, wall]) { f.u.uCa.value.set(r.p1, r.p2, r.fs[0]); f.u.uCb.value.set(r.fl[0], r.fs[1], r.fl[1]); }
  const run = VFX.flash(x, y + 1.5, z, 1, 0.5, 0.15, 30, 11, tOut + 0.3, { pow: 0.6, glow: 2.5 });
  run.tick = (f) => { at(r, Math.min(len, r.v * f.age), _a); f.src.x = _a.x; f.src.z = _a.z; };

  let glowed = false, pop = 0;
  crack.tick = (q, dt) => {
    const t = q.age, head = Math.min(len, r.v * t), after = t - tOut;
    while (r.done < r.n && t >= station(r, r.done) / r.v + (r.done === r.n - 1 ? HOLD : 0)) heave(h, r, r.done++);
    for (let j = 0; j < 2; j++) if (!r.forked[j] && head >= r.fs[j]) { r.forked[j] = true; fork(h, r, j); }
    // white while it runs and at the crown, then the long cooling
    const heat = after > 0 ? 1.5 * (0.3 * Math.exp(-after * 2.2) + 0.7 * Math.exp(-after * 0.27)) : 1.3;
    q.u.uK.value.set(len, head, heat, 1 - sat((t - MARK_S + 3) / 3));
    q.u.uK2.value.set(HW, HZ, across, t);
    if (after > 0 && !glowed) {
      glowed = true;
      at(r, len * 0.55, _a);
      VFX.flash(_a.x, floor(h, r, _a) + 0.8, _a.z, 1, 0.4, 0.1, 17, 14, 5.5, { rise: 0.2, pow: 1.3, glow: 2 });
      VFX.haze(_a.x, r.y + 0.8, _a.z, Math.min(len * 0.4, 5), 0.5, 5);
    }
    // while it cools the throat gives up embers, a spit of sparks now and then, and a thin smoke lit from below
    if (after > 0 && after < 5 && (pop -= dt) <= 0) {
      pop = R(0.04, 0.12) * (1 + after * 0.5);
      const s = R(0.5, len), w = 0.3 + 0.9 * s / len;
      at(r, s, _a);
      const fy = floor(h, r, _a);
      FX.add.spawn(_a.x + r.lx * RS(w), fy + R(0.1, 0.6), _a.z + r.lz * RS(w), RS(0.35), R(0.7, 2.1), RS(0.35), R(1.1, 2.4), R(0.03, 0.06), 6, 1.9, 0.32, -0.7, 0.5, -1000, 0.6);
      if (R() < 0.3) sparks(_a.x, fy + 0.1, _a.z, 5, 5.5, 0.85, 0.1);
      if (R() < 0.4 && after < 3.2) FX.soft.spawn(_a.x + r.lx * RS(w), fy + R(0.3, 0.9), _a.z + r.lz * RS(w), RS(0.3), R(0.6, 1.2), RS(0.3), R(1.5, 2.6), R(0.8, 1.5), 0.22, 0.09, 0.035, -0.1, 0.5, -1000, 0.62);
    }
  };
  wall.tick = (q) => {
    const t = q.age, after = t - tOut;
    // a flicker of fire follows the tear and comes up as it goes; after the crown it gutters, and its glare goes with it
    const fire = after > 0 ? Math.exp(-after * 0.55) * (1 - sat((after - 4) / 1.5)) : 0.35 + 0.65 * sat(t / tOut);
    q.u.uK.value.set(len, Math.min(len, r.v * t), fire, after > 0 ? (0.3 + 0.7 * Math.exp(-after * 1.3)) * (1 - sat((after - 3.6) / 1.9)) : 1);
    q.u.uK2.value.set(WX, WH, len / 2 + 0.3, t);
  };
  crack.tick(crack, 0); wall.tick(wall, 0);
}

/**
 * One heave: the stretch of ground up to it tears, a plate turns up and over on each side with a splinter beside one
 * of them, a gout goes up between, and whoever stands there is thrown aside and burnt. `i` counts from the blade; the
 * last is the crown.
 */
function heave(h: Hero, r: Rip, i: number): void {
  const last = i === r.n - 1, k = i / (r.n - 1), s = station(r, i), s0 = i ? station(r, i - 1) : 0;
  if (!r.ok[clamp(Math.floor(s - 0.01), 0, r.ok.length - 1)]) return;
  at(r, s0, _b); at(r, s, _a);
  const x = _a.x, z = _a.z, y = floor(h, r, _a), yaw = Math.atan2(r.ux, r.uz), gap = 0.7 + 2.1 * k, tall = 1.2 + 3.6 * Math.pow(k, 1.3);
  Land.rend(_b.x, _b.z, x, z, 1.1 + 0.9 * k, 1, 1); Land.push(x, z, 3.2 + 2.4 * k, 1); Land.burn(x, z, 1.6 + 1.1 * k, 1, 1);
  Sound.at('faultline_erupt', x, z, 0.75 + 0.25 * k, 0.84 + 0.32 * k);
  VFX.punch(r.ux + RS(0.6), r.uz + RS(0.6), last ? 12 : 3.4 + 3.6 * k);

  // thrown aside by the ground coming open under them: once each, however many heaves reach them
  for (const f of Foes.list) {
    if (!f.alive || !f.awake || r.hit.has(f) || Math.abs(f.y - y) > 2) continue;
    const fx = f.x - r.x, fz = f.z - r.z, al = fx * r.ux + fz * r.uz, off = fx * r.lx + fz * r.lz - wander(r, al);
    if (al < s0 - 0.6 || al > s + 0.6 || Math.abs(off) > Math.max(1.25, gap + 0.3) + f.r) continue;
    r.hit.add(f);
    const way = off >= 0 ? 1 : -1;
    if (f.take({ dmg: 95, harm: 'force', push: 10 }, x, z, r.lx * way + r.ux * 0.35, r.lz * way + r.uz * 0.35)) Sound.at('mech_hit_heavy', f.x, f.z, 0.8, R(0.9, 1.1));
  }
  // (the heaves stand closer than the old vents did, so each burns a little less: what stands on the line takes the same in all)
  Foes.circle(x, y, z, last ? 3.2 : 2.3, { dmg: last ? 85 : 85 * clamp((s - s0) / 2.6, 0.6, 1), harm: 'fire', push: 6, burn: 3 }, 0.3);

  if (last) crown(h, r, x, y, z);
  else {
    // the pair: each turned out from the line and a little down it, as a ploughshare turns a furrow
    for (const sd of [-1, 1]) {
      const along = RS(0.35);
      plate(h, x + r.lx * sd * gap + r.ux * along, z + r.lz * sd * gap + r.uz * along, yaw + sd * R(0.8, 1.15), R(1.2, 1.7) * (0.8 + 0.6 * k), tall * R(0.85, 1.15), 0.36 + 0.34 * k + R(0.12), R(0.2, 0.6), R(0.03), 0.46, R() < 0.4);
    }
    // and beside every other pair a splinter, narrower and taller and nearer upright, on one side and then the other
    const sd = i % 4 ? 1 : -1;
    if (i % 2 === 0) plate(h, x + r.lx * sd * (gap + 0.7) + r.ux * 0.9, z + r.lz * sd * (gap + 0.7) + r.uz * 0.9, yaw + sd * R(0.4, 0.7), tall * R(0.36, 0.46), tall * R(1.3, 1.6), 0.4 + R(0.16), R(0.08, 0.25), 0.04, 0.55, true);
    gout(x, y, z, yaw, 1 + 1.5 * k, 2.8 + 3.4 * k, 0.7 + 0.2 * k);
    VFX.flash(x, y + 1.2, z, 1, 0.5, 0.14, 46 + 26 * k, 12, 0.24, { pow: 1.6, glow: 1.6 });
    molten(x, y + 0.2, z, 26 + 30 * k, 10 + 5 * k, 0.4); sparks(x, y + 0.2, z, 40, 14, 0.8); clods(x, y, z, 14, 10, 0.75);
    Rubble.burst(x, y, z, 4, { speed: 8 + 3 * k, up: 0.85, size: 0.2 + 0.08 * k, heat: 1 });
  }
  FX.dust(x, y, z, 1.1);
  // dust thrown out to both sides, low; and over the gout a breath of smoke thin enough to be lit through
  const n = FX.n(8);
  for (let j = 0; j < n; j++) {
    const sd = j % 2 ? 1 : -1, v = R(3, 7.5), f = R(3);
    FX.soft.spawn(x + RS(0.3), y + R(0.1, 0.4), z + RS(0.3), r.lx * sd * v + r.ux * f, R(0.6, 2.2), r.lz * sd * v + r.uz * f, R(0.6, 1.2), R(0.6, 1.2), 0.13, 0.12, 0.11, 0, 2.4);
  }
  for (let j = FX.n(3); j > 0; j--) FX.soft.spawn(x + RS(gap), y + R(0.8, 2), z + RS(gap), RS(0.5), R(1, 2.2), RS(0.5), R(1.3, 2.2), R(0.9, 1.6), 0.24, 0.1, 0.035, -0.1, 0.6, -1000, 0.6);
}

/**
 * Where it ends: a ring of plates thrown up and outward round the spot, those on the far side the tallest and those
 * toward the blade the lowest (so that from where it was let go the fire stands inside a crown and is not hidden by
 * it), and the largest gout out of the middle.
 */
function crown(h: Hero, r: Rip, x: number, y: number, z: number): void {
  Clock.hitstop(0.06);
  Land.shatter(x, z, 3, 1); Land.heat(x, z, 2.8, 0.9);
  const a0 = R(TAU);
  for (let i = 0; i < 7; i++) {
    const a = a0 + (i / 7) * TAU + RS(0.2), c = Math.cos(a), sn = Math.sin(a), rr = R(1.9, 2.4), far = c * r.ux + sn * r.uz;
    plate(h, x + c * rr, z + sn * rr, Math.atan2(c, sn) + RS(0.2), R(1.4, 2.1), R(3.4, 4.8) * (1 + 0.24 * far), R(0.55, 0.85), R(0.25, 0.6), R(0.06), 0.55, i % 2 === 0);
  }
  gout(x, y, z, Math.atan2(r.ux, r.uz), 3.6, 9.5, 2.3, 1.3);
  VFX.flash(x, y + 2, z, 1, 0.52, 0.16, 120, 20, 0.6, { pow: 2, glow: 3 });
  VFX.flare(x, y + 0.8, z, 5, 1, 0.55, 0.2, 0.2, r.lx, r.lz, 1.3);
  VFX.haze(x, y + 1.5, z, 3, 0.7, 2);
  molten(x, y + 0.3, z, 80, 17, 0.4); sparks(x, y + 0.2, z, 110, 18, 0.7, 0.5); clods(x, y, z, 40, 13, 0.7);
  Rubble.burst(x, y, z, 14, { speed: 11, up: 0.75, size: 0.3, heat: 1, life: 6 });
  FX.dustRing(x, y, z, 2.4, 6, 1.2);
}

/** A fork leaves the line: shorter, torn in the same breath, and where it gives out one splinter of crust goes up over a small gout. */
function fork(h: Hero, r: Rip, j: number): void {
  const run = Math.abs(r.fl[j]), sd = Math.sign(r.fl[j]), y = floor(h, r, at(r, r.fs[j], _a));
  let ex = 0, ez = 0, got = 0;
  for (let a = 0; a < run; a++) {
    at(r, 0, _a, j, a); at(r, 0, _b, j, Math.min(run, a + 1));
    if (!standable(h, _b.x, _b.z)) break;
    Land.rend(_a.x, _a.z, _b.x, _b.z, 0.8 * (1 - 0.5 * a / run), 0.8, 1);
    sparks(_b.x, y + 0.1, _b.z, 8, 7, 0.75); clods(_b.x, y, _b.z, 5, 6, 0.65);
    ex = _b.x; ez = _b.z; got = a + 1;
  }
  if (got < 2) return;
  const yaw = Math.atan2(r.ux, r.uz);
  plate(h, ex + r.lx * sd * 0.5, ez + r.lz * sd * 0.5, yaw + sd * R(0.9, 1.3), R(0.9, 1.2), R(2.4, 3.2), 0.4, R(0.1, 0.35), 0.05, 0.5, true);
  gout(ex, y, ez, yaw, 0.9, 2.8, 0.6);
  Rubble.burst(ex, y, ez, 3, { speed: 6, up: 0.8, size: 0.16, heat: 0.8 });
}

/** Unit vector from the hero toward what the cast is aimed at (the way he faces, if it is under his feet). */
function aim(h: Hero, out: Spot): Spot {
  const dx = h.tx - h.x, dz = h.tz - h.z, d = Math.hypot(dx, dz);
  if (d < 0.6) { out.x = Math.sin(h.yaw); out.z = Math.cos(h.yaw); } else { out.x = dx / d; out.z = dz / d; }
  return out;
}

export const faultline: Ability = {
  id: 'faultline', name: 'Faultline', blurb: 'Split the ground ahead: it turns up plate by plate with fire between, and ends in a crown of rock under what you aimed at.', hue: '#ff6a2a',
  clip: CLIP, dur: DUR, cd: 6, cancel: 1.05,
  // the blow is a captured leaping overhead cut, wound up fast and held where it lands; the keys bring him up again
  mocap: [
    { move: 'powerslash', at: (t) => (t < T_SLAM ? 0.8 + 0.7 * (t / T_SLAM) ** 1.25 : 1.5 + 0.28 * sat((t - T_SLAM) / 0.5)), blade: (t) => 0.3 + 0.35 * sat((t - T_SLAM + 0.06) / 0.1), two: true },
    { move: '', from: 1.12 },
  ],
  tick: (h, t) => {
    // off the ground as the blade goes up, and down with it
    h.lift = t > T_RAISE && t < T_SLAM ? 0.85 * Math.sin(PI * (t - T_RAISE) / (T_SLAM - T_RAISE)) : 0;
    if (t < T_SLAM) h.flare = Math.max(h.flare, 6 * t / T_SLAM);
    // the camera gives the rupture room while it runs, and looks a little way down it: the hero sits lower in the
    // picture, and what he let go has the rest
    h.zoom = t > T_SLAM - 0.25 && t < 1.3 ? 1.4 : 1;
    const k = smooth(T_SLAM - 0.15, T_SLAM + 0.25, t) * (1 - smooth(0.95, 1.5, t));
    if (k > 0.002) { aim(h, _cam); _cam.x = h.x + _cam.x * 2.6 * k; _cam.z = h.z + _cam.z * 2.6 * k; h.camAt = _cam; } else h.camAt = null;
  },
  beats: [{ t: T_SLAM, fn: slam }],
};
