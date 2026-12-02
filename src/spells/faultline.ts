// Faultline: the hero drives the blade into the ground with both hands, and the ground tears open away from it. The
// fissure runs out toward the spot aimed at, heaving the rock up on either side and throwing whatever stands on it
// aside; then it erupts along its length, from the hero's end outward, and is left burning.
// Once the blade is in, the fissure is its own thing: it tears, erupts and burns out whether or not the hero stays
// to watch. The shaders are in faultline-glsl.ts; the fire, dust and cinders it shares with Skybreak in skybreak-pyro.ts.
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, clamp, sat } from '../core/math';
import { FX } from '../engine/particles';
import { CAM } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX } from '../vfx/stage';
import { Land } from '../world/land';
import { CRACK, WALL } from './faultline-glsl';
import { BALL, TRAIL } from './skybreak-glsl';
import { clods, dustBurst, fireball, molten, sparks, standable } from './skybreak-pyro';

VFX.decal('faultcrack', CRACK, { pool: 3, order: 1 });
VFX.volume('faultwall', WALL, { steps: 20, pool: 2, order: 10 });
VFX.volume('faultvent', BALL, { steps: 22, pool: 7, order: 11 });
VFX.volume('faultjet', TRAIL, { steps: 16, pool: 7, order: 12 });

/** The beats of the cast (seconds): the blade starts up, the blade goes in. */
const T_RAISE = 0.08, T_SLAM = 0.37, DUR = 1.6;
/** How fast the fissure tears (m/s), how many vents erupt along it and how far apart in time, and how long its mark lies. */
const SPEED = 30, VENTS = 6, VENT_GAP = 0.09, MARK_S = 13;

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

/** One fissure: where the blade went in, the way it runs, and how far it has got. */
interface Rip {
  x: number; y: number; z: number;
  /** along it, and across it (the box's own z and x) */
  ux: number; uz: number; lx: number; lz: number;
  len: number;
  /** the wander's two phases; where each fork leaves, and how long it is (signed: the side it takes) */
  p1: number; p2: number; fs: [number, number]; fl: [number, number];
  /** metres torn, vents erupted (of how many), who has been thrown already, and whether each metre of it has ground under it */
  done: number; vent: number; vents: number; hit: Set<unknown>; ok: boolean[];
}
interface Spot { x: number; z: number }
const _a: Spot = { x: 0, z: 0 }, _b: Spot = { x: 0, z: 0 };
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

/** The blade goes in, and the fissure is let go. */
function slam(h: Hero): void {
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.6) { dx = Math.sin(h.yaw); dz = Math.cos(h.yaw); } else { dx /= d; dz /= d; }
  const x = h.x + dx * 0.95, z = h.z + dz * 0.95, y = h.y, side = R() < 0.5 ? -1 : 1;
  let len = clamp(d + 5, 10, 16);
  const r: Rip = { x, y, z, ux: dx, uz: dz, lx: dz, lz: -dx, len, p1: R(TAU), p2: R(TAU), fs: [0, 0], fl: [0, 0], done: 0, vent: 0, vents: VENTS, hit: new Set(), ok: [] };
  // it runs as far as there is ground to tear: two metres of none (a wall, the edge of the deck) and it stops there
  for (let i = 0, gap = 0; i < len; i++) {
    const ok = standable(h, at(r, i + 0.5, _a).x, _a.z);
    r.ok.push(ok); gap = ok ? 0 : gap + 1;
    if (gap >= 2 && i >= 3) { len = i - 1; break; }
  }
  // (a short one forks less far and vents in fewer places)
  r.len = len; r.vents = clamp(Math.round(len / 2.6), 2, VENTS);
  r.fs = [len * R(0.5, 0.6), len * R(0.74, 0.82)]; r.fl = [side * Math.min(R(3, 4.2), len * 0.28), -side * Math.min(R(2.4, 3.4), len * 0.22)];

  Sound.at('faultline_slam', x, z); Sound.at('faultline_rip', x + dx * 4, z + dz * 4);
  Clock.hitstop(0.07); VFX.punch(dx, dz, 10);
  h.flare = 10;
  dustBurst(x, y, z, { ring: 3.4, thick: 0.55, column: 2.6, foot: 0.45, dust: 1.1, life: 1.5, warm: [7, 2.4, 0.5] });
  Land.shatter(x, z, 1.7, 0.8); Land.push(x, z, 5, 1);
  Rubble.burst(x, y, z, 8, { speed: 7, up: 0.7, size: 0.18, heat: 0.5, dirX: dx, dirZ: dz, spread: 1.2 });
  Foes.circle(x, y, z, 2.2, { dmg: 60, harm: 'force', push: 6 }, 0.4);
  VFX.flash(x, y + 0.5, z, 1, 0.6, 0.25, 60, 12, 0.45, { pow: 2.2, glow: 3 });
  sparks(x, y + 0.1, z, 60, 12, 0.6); clods(x, y, z, 30, 9, 0.6, dx, dz, 1.4);

  // the mark, the fire that will stand in it, and the light that runs with the tear
  const cx = x + dx * len / 2, cz = z + dz * len / 2, yaw = Math.atan2(dx, dz), HW = 4.4, HZ = len / 2 + 1.6, WH = 1.75, WX = 2.7;
  const flat = Math.hypot(CAM.fwd.x, CAM.fwd.z) || 1, across = (CAM.fwd.x * r.lx + CAM.fwd.z * r.lz) / flat;
  const tRip = len / SPEED, tVent = tRip + 0.1, tOut = tVent + r.vents * VENT_GAP;
  const crack = VFX.spawn('faultcrack', cx, y, cz, yaw, HW, 2.6, HZ, MARK_S);
  const wall = VFX.spawn('faultwall', cx, y + WH - 0.05, cz, yaw, WX, WH, len / 2 + 0.3, tOut + 7.5);
  for (const f of [crack, wall]) { f.u.uCa.value.set(r.p1, r.p2, r.fs[0]); f.u.uCb.value.set(r.fl[0], r.fs[1], r.fl[1]); }
  const run = VFX.flash(x, y + 1.7, z, 1, 0.5, 0.15, 24, 10, tRip + 0.25, { pow: 0.7, glow: 2 });
  run.tick = (f) => { at(r, Math.min(len, SPEED * f.age), _a); f.src.x = _a.x; f.src.z = _a.z; };

  let hissed = false, pop = 0;
  crack.tick = (q, dt) => {
    const t = q.age, head = Math.min(len, SPEED * t), after = t - tOut;
    while (r.done < len && r.done + 1 <= head + 1e-3) { tear(h, r, r.done); r.done++; }
    while (r.vent < r.vents && t >= tVent + r.vent * VENT_GAP) erupt(h, r, r.vent++);
    // white while it tears, hotter still as it erupts, then the long cooling
    const heat = after > 0 ? 1.5 * (0.3 * Math.exp(-after * 2.2) + 0.7 * Math.exp(-after * 0.27)) : t < tVent ? 1.15 : 1.5;
    q.u.uK.value.set(len, head, heat, 1 - sat((t - MARK_S + 3) / 3));
    q.u.uK2.value.set(HW, HZ, across, t);
    if (after > 0 && !hissed) {
      hissed = true;
      at(r, len * 0.5, _a);
      VFX.flash(_a.x, floor(h, r, _a) + 0.8, _a.z, 1, 0.4, 0.1, 15, 13, 5.5, { rise: 0.2, pow: 1.3, glow: 2 });
      VFX.haze(_a.x, r.y + 0.8, _a.z, Math.min(len * 0.4, 5), 0.5, 6);
    }
    // while it burns out, the fissure spits
    if (after > 0 && after < 6 && (pop -= dt) <= 0) {
      pop = R(0.08, 0.3);
      at(r, R(0.5, len - 0.5), _a);
      sparks(_a.x, floor(h, r, _a) + 0.1, _a.z, 5, 5.5, 0.85, 0.1);
    }
  };
  wall.tick = (q) => {
    const t = q.age, after = t - tOut;
    // a flicker of fire follows the tear; the eruption lights it properly; then it gutters
    const fire = after > 0 ? Math.exp(-after * 0.38) * (1 - sat((after - 6) / 1.5)) : 0.28 + 0.72 * sat((t - tVent) / (r.vents * VENT_GAP)), smoke = sat((t - tVent) / 0.6) * (1 - sat((after - 3.5) / 3.8));
    q.u.uK.value.set(len, Math.min(len, SPEED * t), fire, smoke);
    q.u.uK2.value.set(WX, WH, len / 2 + 0.3, t);
  };
  crack.tick(crack, 0); wall.tick(wall, 0);
}

/** One metre of it tears open: the rock heaves up on one side, dust goes out on both, and whoever stands there is thrown aside. */
function tear(h: Hero, r: Rip, i: number): void {
  if (!r.ok[i]) return;
  at(r, i, _a); at(r, Math.min(r.len, i + 1), _b);
  const mx = (_a.x + _b.x) / 2, mz = (_a.z + _b.z) / 2, y = floor(h, r, { x: mx, z: mz }), side = i % 2 ? 1 : -1;
  Land.rend(_a.x, _a.z, _b.x, _b.z, 1.2, 1, 1); Land.push(mx, mz, 3.2, 1);
  Rubble.slab(mx + r.lx * side * 0.8, mz + r.lz * side * 0.8, Math.atan2(r.lx * side, r.lz * side) + RS(0.3), R(1.2, 2), R(0.8, 1.3), R(0.25, 0.4), R(0.35, 0.8), { rise: 0.12, life: R(8, 12), heat: 0.7 });
  Rubble.burst(mx, y, mz, 3, { speed: 6, up: 0.75, size: 0.16, heat: 0.6 });
  FX.dust(mx, y, mz, 0.7);
  const n = FX.n(8);
  for (let k = 0; k < n; k++) {
    const sd = k % 2 ? 1 : -1, v = R(3, 7.5), f = R(3);
    FX.soft.spawn(mx + RS(0.3), y + R(0.1, 0.4), mz + RS(0.3), r.lx * sd * v + r.ux * f, R(0.6, 2.6), r.lz * sd * v + r.uz * f, R(0.6, 1.2), R(0.6, 1.2), 0.13, 0.12, 0.11, 0, 2.4);
  }
  sparks(mx, y + 0.1, mz, 14, 9, 0.75); clods(mx, y, mz, 8, 7, 0.65);
  for (const f of Foes.list) {
    if (!f.alive || !f.awake || r.hit.has(f) || Math.abs(f.y - y) > 2) continue;
    const fx = f.x - r.x, fz = f.z - r.z, al = fx * r.ux + fz * r.uz, off = fx * r.lx + fz * r.lz - wander(r, al);
    if (al < i - 0.6 || al > i + 1.6 || Math.abs(off) > 1.25 + f.r) continue;
    r.hit.add(f);
    const way = off >= 0 ? 1 : -1;
    if (f.take({ dmg: 95, harm: 'force', push: 10 }, mx, mz, r.lx * way + r.ux * 0.35, r.lz * way + r.uz * 0.35)) Sound.at('mech_hit_heavy', f.x, f.z, 0.8, R(0.9, 1.1));
  }
  if (i % 3 === 0) VFX.punch(r.ux, r.uz, 2.6);
  // a fork leaves here: it is shorter, and tears in the same breath
  for (let j = 0; j < 2; j++) {
    if (r.fs[j] < i || r.fs[j] >= i + 1) continue;
    const run = Math.abs(r.fl[j]);
    for (let a = 0; a < run; a++) {
      at(r, 0, _a, j, a); at(r, 0, _b, j, Math.min(run, a + 1));
      if (!standable(h, _b.x, _b.z)) break;
      Land.rend(_a.x, _a.z, _b.x, _b.z, 0.8 * (1 - 0.5 * a / run), 0.8, 1);
      sparks(_b.x, y + 0.1, _b.z, 8, 7, 0.75); clods(_b.x, y, _b.z, 5, 6, 0.65);
      if (a === 1) Rubble.slab(_b.x, _b.z, Math.atan2(r.lx * Math.sign(r.fl[j]), r.lz * Math.sign(r.fl[j])), R(1, 1.5), R(0.7, 1), R(0.2, 0.32), R(0.3, 0.7), { rise: 0.12, delay: 0.05, life: R(8, 12), heat: 0.7 });
    }
  }
}

/** A vent: the fissure throws fire and molten rock out of one spot, and a column of black smoke climbs from it. */
function erupt(h: Hero, r: Rip, i: number): void {
  const k = i / (r.vents - 1), s = r.len * clamp(0.1 + 0.82 * k + RS(0.04), 0.06, 0.96);
  if (!r.ok[Math.min(r.ok.length - 1, Math.floor(s))]) return;
  at(r, s, _a);
  const x = _a.x, z = _a.z, y = floor(h, r, _a);
  Sound.at('faultline_erupt', x, z, 0.8 + 0.2 * k, 0.84 + 0.32 * k);
  VFX.punch(r.ux + RS(0.6), r.uz + RS(0.6), 4.2 + 5.5 * k);
  if (i === r.vents - 1) { Clock.hitstop(0.05); }
  // it leans away from the eye, as Skybreak's does, so that what is in front of it can be seen
  fireball('faultvent', x, y, z, 0.42 + 0.14 * k + R(0.06), 0.56 + 0.1 * k, CAM.fwd.x + RS(0.5), CAM.fwd.z + RS(0.5), 2.3, 0.58);
  // the jet under it: fire driven straight up out of the vent, white at the ground, and the smoke it leaves standing.
  // (The box hangs from its top, so that the fire's hot end is the one in the ground.)
  const tall = 4.2 + 2.6 * k + R(1), W = 1.1, jet = VFX.spawn('faultjet', x, y, z, 0, W, W, 1, 1.7);
  VFX.span(jet, x, y + tall, z, x, y, z, W, W);
  jet.tick = (q) => {
    const t = q.age;
    q.u.uK.value.set(tall, tall, tall * (1 - sat(t / 0.11)), 1.7 * (1 - sat((t - 0.16) / 0.4)));
    q.u.uK2.value.set(W, 0.24 + 0.1 * k, sat(t / 0.3) * (1 - sat((t - 0.7) / 1)), t * 36);
  };
  jet.tick(jet, 0);
  if (i % 2 === 1) dustBurst(x, y, z, { ring: 2.4, thick: 0.5, column: 3.4 + 1.5 * k, foot: 0.45, dust: 0.9, life: 1.5, warm: [9, 3, 0.6] });
  molten(x, y + 0.2, z, 46, 12.5 + 4 * k, 0.3); sparks(x, y + 0.2, z, 60, 15, 0.8); clods(x, y, z, 22, 11, 0.75);
  Foes.circle(x, y, z, 2.4, { dmg: 85, harm: 'fire', push: 6, burn: 3 }, 0.3);
  Land.burn(x, z, 1.9, 1, 1);
  Rubble.burst(x, y, z, 5, { speed: 9, up: 0.85, size: 0.2, heat: 1 });
  FX.dust(x, y, z, 1.3);
  VFX.flash(x, y + 1.1, z, 1, 0.5, 0.14, 58 + 30 * k, 13, 0.55, { pow: 2, glow: 4 });
  VFX.haze(x, y + 1, z, 1.9, 0.6, 1.8);
}

export const faultline: Ability = {
  id: 'faultline', name: 'Faultline', blurb: 'Split the ground ahead: the fissure heaves the rock up and then erupts.', hue: '#ff6a2a',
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
    // the camera gives the fissure room while it runs
    h.zoom = t > T_SLAM - 0.1 ? 1.35 : 1;
  },
  beats: [{ t: T_SLAM, fn: slam }],
};
