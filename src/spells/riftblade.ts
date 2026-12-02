// Riftblade: the hero steps out of the world and back into it beside one mark after another, a single cut at each,
// faster than the eye; then stands where they began with their back to all of it and puts the blade away. Only then
// do the cuts land.
//
// The cast is a short film in five beats. The draw: low, the blade back at the hip, its light drawn out to a line,
// and the world going dim. The flurry: six steps, slow enough that each cut is seen being made: a tear in the air from
// where the hero was to where they are with their light left lying along it a moment, a figure of that light standing
// an instant where they cut, the cut itself left hanging as a crescent, a line opened in the ground under it. The
// return, and the slow turning of the blade to rest: a long held breath in which nothing is in the air but the six
// cuts, while everything darkens and a rift opens, humming, through every mark. The click: the dark goes white, every
// crescent with it, the rifts are torn the length of the fight, two more cross over all of it, and what they were
// drawn across comes apart. And what is left after: motes, embers rising out of cuts in the stone that glow and cool.
import { Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, clamp, damp, lerp, sat } from '../core/math';
import { Lights, type LightSrc } from '../engine/lights';
import { FX } from '../engine/particles';
import { CAM } from '../engine/view';
import { Foes, type Foe } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs, type Key, type PoseSpec } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { ripple } from '../vfx/voidstar';
import { Land } from '../world/land';
import { CUT, DIM, GHOST, GLINT, SCAR, TEAR } from './riftblade-glsl';

// (the dark is drawn before everything else on the stage: it dims the scene, and nothing that is drawn over it)
VFX.make('riftdim', DIM, 1, -1);
VFX.make('riftcut', CUT, 12, 12);
VFX.make('rifttear', TEAR, 12, 9);
VFX.volume('riftghost', GHOST, { steps: 20, pool: 10, order: 10 });
VFX.decal('riftscar', SCAR, { pool: 10, order: 1 });
VFX.make('riftglint', GLINT, 3, 13);

/** How many marks, and the cast's clock: the draw ends, each step takes this long (the first of it unseen), the hero is back, the held breath, the blade clicks home, the cast lets go. */
const MARKS = 6, DRAW = 0.22, STEP = 0.135, OUT = 0.03, BACK = DRAW + MARKS * STEP, HOLD = 0.65, CLICK = BACK + HOLD, DUR = CLICK + 0.5;
/** How far round the hero looks for marks, how far round the aim counts as one fight, how far off the aim may be, and how much higher or lower a mark may stand. */
const REACH = 11, KNOT = 6.2, AIM_NEAR = 2.6, AIM_FAR = 8.5, RISE = 1.5;
/** The crescent's box: half its side in its own plane (the rift through the mark runs the whole of it), half its depth; and how high the cut is made from. */
const SIDE = 4.3, DEEP = 0.28, SHOULDER = 1.22;

// ------------------------------------------------------------------ the body
// One clip carries the whole cast. A clip cannot be changed part-way, so the six cuts are keyed into it on the same
// clock the steps run on: at each step the body is set (unseen) to the start of a cut, and at the instant the hero is
// seen again it is thrown to the cut's end, so what the eye gets is the last of the swing and the follow-through.
const LEVEL: PoseSpec = { aRx: -1.42, aRz: 0, fRx: -0.12, blX: HPI - 0.1, blY: 0 };
const FREE: PoseSpec = { aLx: 0.02, aLy: 0, aLz: 0, fLx: -0.22, hLx: 0 };
/** Each cut: where the body is as it begins, where it ends, and what it drifts on into while it is held. */
const CUTS: Array<{ from: PoseSpec; to: PoseSpec; on: PoseSpec }> = [
  // a flat cut from the right, the whole body unwinding to the left behind it
  {
    from: { ...LEVEL, aRy: -1.35, hipsY: -0.4, torY: -0.5, torX: 0.2, torZ: -0.1, headX: 0, aLx: -0.9, aLz: -0.3, fLx: -0.9, ...legs(0.2, 0.18, -0.3) },
    to: { ...LEVEL, aRy: 1.3, hipsY: 0.5, torY: 0.55, torX: 0.34, torZ: 0.14, aLx: 0.8, aLz: 0.5, fLx: -0.4, ...legs(0.3, 0.6, -0.56) },
    on: { aRy: 1.45, torY: 0.64, ...legs(0.33, 0.62, -0.58) },
  },
  // the backhand return, low, the right foot through
  {
    from: { ...LEVEL, aRy: 1.3, hipsY: 0.4, torY: 0.5, torX: 0.22, torZ: 0.1, aLx: 0.4, aLz: 0.4, fLx: -0.8, ...legs(0.2, -0.2, 0.25) },
    to: { ...LEVEL, aRx: -1.3, aRy: -1.4, hipsY: -0.5, torY: -0.6, torX: 0.36, torZ: -0.16, aLx: -0.5, aLz: 0.7, fLx: -0.5, ...legs(0.32, -0.56, 0.6) },
    on: { aRy: -1.55, torY: -0.68, ...legs(0.35, -0.58, 0.62) },
  },
  // a rising cut: from the ground by the back foot up past the head, the body opened upward after it
  {
    from: { aRx: -0.2, aRy: -0.5, aRz: 0.1, fRx: -0.2, blX: 1.95, blY: 0, hipsY: -0.3, torY: -0.3, torX: 0.55, torZ: 0, headX: 0.2, ...FREE, ...legs(0.36, 0.34, -0.3) },
    to: { aRx: -2.8, aRy: 0.25, aRz: 0, fRx: -0.08, blX: HPI - 0.25, hipsY: 0.3, torY: 0.34, torX: -0.2, headX: -0.3, aLx: 0.75, aLz: 0.45, fLx: -0.3, ...legs(0.04, 0.34, -0.4) },
    on: { aRx: -2.95, torX: -0.26, ...legs(0.02, 0.34, -0.42) },
  },
  // and down again: the blade brought over the head and driven through to the ground, everything behind it
  {
    from: { aRx: -2.9, aRy: 0, aRz: 0, fRx: -0.7, blX: 0.7, blY: 0, hipsY: 0, torY: 0, torX: -0.22, headX: -0.2, aLx: -2.4, aLz: -0.2, fLx: -0.8, ...legs(0.03, 0.12, -0.1) },
    to: { aRx: -0.8, fRx: -0.1, blX: 1.8, torX: 0.66, headX: -0.34, aLx: -0.4, aLz: 0.3, fLx: -0.9, ...legs(0.4, 0.62, -0.52) },
    on: { aRx: -0.72, torX: 0.72, ...legs(0.43, 0.64, -0.54) },
  },
  // a falling diagonal from the right shoulder to the left knee
  {
    from: { aRx: -2.4, aRy: -0.9, aRz: 0, fRx: -0.5, blX: 1.0, blY: 0, hipsY: -0.35, torY: -0.5, torX: 0, torZ: -0.12, headX: 0, aLx: -0.8, aLz: -0.2, fLx: -0.9, ...legs(0.1, 0.16, -0.24) },
    to: { aRx: -0.95, aRy: 1.2, fRx: -0.12, blX: 1.72, hipsY: 0.5, torY: 0.6, torX: 0.5, torZ: 0.2, headX: -0.2, aLx: 0.9, aLz: 0.5, fLx: -0.4, ...legs(0.36, 0.62, -0.58) },
    on: { aRy: 1.34, torY: 0.68, ...legs(0.39, 0.64, -0.6) },
  },
  // the last: the widest, a level backhand with the body laid out along it
  {
    from: { ...LEVEL, aRy: 1.45, hipsY: 0.5, torY: 0.6, torX: 0.2, torZ: 0.12, headX: 0, aLx: 0.3, aLz: 0.4, fLx: -0.9, ...legs(0.22, -0.2, 0.3) },
    to: { ...LEVEL, aRx: -1.5, aRy: -1.5, hipsY: -0.6, torY: -0.7, torX: 0.42, torZ: -0.2, aLx: -0.9, aLz: 0.9, fLx: -0.25, ...legs(0.38, -0.62, 0.66) },
    on: { aRy: -1.66, torY: -0.78, ...legs(0.41, -0.64, 0.68) },
  },
];
const keys: Key[] = [
  // the draw: sunk low over the leading knee, the blade carried back past the left hip, the head down
  { t: 0.15, e: 'out', p: { hipsY: 0.5, torY: 0.6, torX: 0.5, torZ: 0.08, headX: 0.1, headY: -0.5, aRx: -0.55, aRy: 1.35, aRz: 0, fRx: -1.2, blX: -0.5, blY: 0.5, aLx: 0.5, aLy: 0, aLz: 0.25, fLx: -1.1, ...legs(0.36, 0.5, -0.46) } },
  { t: DRAW - 0.005, e: 'lin', p: { torX: 0.54, ...legs(0.39, 0.52, -0.48) } },
];
for (let k = 0; k < MARKS; k++) {
  const t = DRAW + k * STEP, c = CUTS[k];
  keys.push({ t, e: 'hold', p: c.from }, { t: t + OUT, e: 'hold', p: c.to }, { t: t + STEP - 0.002, e: 'out', p: c.on });
}
keys.push(
  // back where it began, the hero's back to all of it: the blade flicked out and down to the right, clear of the body
  { t: BACK, e: 'hold', p: { hipsY: 0, torY: -0.3, torX: 0.16, torZ: -0.06, headX: 0.1, headY: 0, aRx: -0.5, aRy: -0.9, aRz: 0.3, fRx: -0.3, blX: 1.3, blY: 0, ...FREE, ...legs(0.12, 0.16, -0.14, { sL: 0.1, sR: 0.12 }) } },
  { t: BACK + OUT, e: 'hold', p: { torY: -0.12, torX: 0.08, aRx: 0.1, aRy: -0.3, aRz: 0.7, fRx: -0.08, blX: 1.42, ...legs(0.08, 0.14, -0.1, { sL: 0.1, sR: 0.14 }) } },
  // ...and turned over, slowly, until it lies back along the arm with its point to the ground behind; the free
  // hand comes across to it and the head goes down
  { t: BACK + 0.12, e: 'out', p: { aRz: 0.78, blX: 1.5, torX: 0.05, ...legs(0.05, 0.12, -0.08, { sL: 0.1, sR: 0.14 }) } },
  { t: CLICK - 0.02, e: 'io', p: { torY: 0.1, torX: 0.03, headX: 0.34, aRx: 0.34, aRy: 0, aRz: 0.14, fRx: -0.2, blX: 2.25, blY: 0, aLx: -0.2, aLy: 0, aLz: 0.05, fLx: -0.8, ...legs(0.03, 0.08, -0.06, { sL: 0.1, sR: 0.12 }) } },
  // the click: the whole body drops a finger's width onto it
  { t: CLICK + 0.035, e: 'snap', p: { torX: 0.08, headX: 0.42, aRx: 0.4, blX: 2.38, ...legs(0.075, 0.08, -0.06, { sL: 0.1, sR: 0.12 }) } },
  { t: CLICK + 0.2, e: 'io', p: { torX: 0.04, headX: 0.36, aRx: 0.36, blX: 2.3, ...legs(0.035, 0.08, -0.06, { sL: 0.1, sR: 0.12 }) } },
  { t: DUR - 0.2, e: 'lin', p: { headX: 0.3 } },
  { t: DUR, e: 'io', p: { torY: 0, torX: 0.04, headX: 0, ...CARRY, aRy: 0, ...FREE, ...legs(0.03, 0.1, -0.08) } },
);
const FLURRY = clip(keys, DUR);

// ------------------------------------------------------------------ the cuts
/** How each cut's plane lies: its roll off level about the line to the mark (radians), whether the blade rises through it, and half the angle swept. */
const PLANES = [
  { roll: 0.2, rise: 0, half: 1.32 }, { roll: 0.42, rise: 0, half: 1.27 }, { roll: 1.12, rise: 1, half: 1.22 },
  { roll: 1.38, rise: -1, half: 1.17 }, { roll: 0.72, rise: -1, half: 1.32 }, { roll: 0.1, rise: 0, half: 1.5 },
];
/** A place the flurry will cut: a machine, or a point on the ground. `side` is where round it the hero means to stand. */
interface Spot { x: number; z: number; r: number; foe: Foe | null; side: number | null; off: number }
interface Mark {
  /** the point cut through, the way the hero faced it, the radius of the cut */
  x: number; y: number; z: number; dx: number; dz: number; rad: number;
  /** where the cut pivots (the hero's shoulder), and its plane: tangent, normal, the line out to the mark */
  px: number; py: number; pz: number; X: Vector3; N: Vector3; Z: Vector3;
  /** the line it opened in the ground */
  gx: number; gz: number;
  half: number; scar: Fx | null;
}
interface Run {
  h: Hero; x0: number; y0: number; z0: number; yaw0: number;
  spots: Spot[]; marks: Mark[];
  /** the step the hero has left for, and the last one they have been seen at */
  k: number; seen: number; back: boolean;
  /** the cuts have landed; or the cast was broken off and they never will */
  landed: boolean; lost: boolean;
  /** how near the landing is, 0..1, once the hero is back: the rifts open and the edges hum by it */
  ten: number;
  /** once they have landed: how white it all still is, 1 falling to 0 in a few frames of the eye's own time (the world is held) */
  white: number;
  /** where each tear closed */
  tears: Array<[number, number, number]>;
}
let run: Run | null = null;
/** The glow each hanging crescent throws on what is under it. They are kept and used again: a light has no way to be taken back. */
const GLOWS: LightSrc[] = [];
for (let i = 0; i < MARKS; i++) { const s = Lights.add(0, -50, 0, 1, 1, 1, 0, 5.5, 0.12); s.on = 0; s.glow = 0.6; s.prio = 6; GLOWS.push(s); }

const _a = new Vector3(), _b = new Vector3(), _s = new Vector3();
/** Put an effect's box on axes of its own. */
function lay(fx: Fx, x: number, y: number, z: number, X: Vector3, Y: Vector3, Z: Vector3, hx: number, hy: number, hz: number): void {
  const m = fx.mesh.matrix.makeBasis(X, Y, Z).scale(_s.set(hx, hy, hz)).setPosition(x, y, z);
  fx.mesh.matrixWorld.copy(m); fx.u.uInv.value.copy(m).invert();
}
/** The colour a blade's wake cools to: its own, deepened (ember goes to blood, cold cyan to a deep blue). */
const deep = (g: readonly [number, number, number]): [number, number, number] => [g[0] * g[0] * 0.95 + 0.04, g[1] * g[1] * 0.3, g[2] * g[2] * 1.05 + 0.02];

/** Who and what the flurry will visit, in order. */
function plan(h: Hero): Spot[] {
  let ax = h.tx - h.x, az = h.tz - h.z;
  const d0 = Math.hypot(ax, az) || 1, d = clamp(d0, AIM_NEAR, AIM_FAR);
  ax = h.x + (ax / d0) * d; az = h.z + (az / d0) * d;
  // the machines within reach on the hero's own level; of too many, the ones nearest the aim
  let near = Foes.list.filter((f) => f.alive && f.awake && Math.hypot(f.x - h.x, f.z - h.z) < REACH && Math.abs(f.y - h.y) < RISE);
  near.sort((p, q) => Math.hypot(p.x - ax, p.z - az) - Math.hypot(q.x - ax, q.z - az));
  near.length = Math.min(near.length, MARKS);
  // a knot of them about the aim is the whole of it: the flurry does not leave a fight to go and find a straggler
  const knot = near.filter((f) => Math.hypot(f.x - ax, f.z - az) < KNOT);
  if (knot.length >= 3) near = knot;
  // taken nearest first from wherever the hero then is: the path doubles back on itself
  const spots: Spot[] = [];
  let px = h.x, pz = h.z;
  while (near.length) {
    let best = 0;
    for (let i = 1; i < near.length; i++) if (Math.hypot(near[i].x - px, near[i].z - pz) < Math.hypot(near[best].x - px, near[best].z - pz)) best = i;
    const f = near.splice(best, 1)[0];
    spots.push({ x: f.x, z: f.z, r: f.r, foe: f, side: null, off: 0 });
    px = f.x; pz = f.z;
  }
  if (spots.length >= 3) {
    // fewer than six: round again, each taken a second time from its other side
    for (let i = 0; spots.length < MARKS; i++) spots.push({ ...spots[i] });
  } else {
    // too few to make a flurry of: the rest is cut out of the air about the aim, on the points of a star, so that
    // the tears between them cross at its heart and the cuts close round it
    const n = MARKS - spots.length, turn = Math.atan2(ax - h.x, az - h.z) + PI, skip = n % 2 ? (n - 1) / 2 : n / 2 - 1;
    for (let j = 0; j < n; j++) {
      const i = n === 6 ? [0, 3, 1, 4, 2, 5][j] : (j * skip) % n, a = turn + (i / n) * TAU + 0.3;
      spots.push({ x: ax + Math.sin(a) * 0.6, z: az + Math.cos(a) * 0.6, r: 0, foe: null, side: a, off: 2 });
    }
  }
  return spots;
}

/** The hero steps out of the world toward mark `k`: a figure of light left standing, and a tear to wherever they come out. */
function leave(r: Run, k: number): void {
  const h = r.h, fx = h.x, fy = h.y, fz = h.z, fyaw = h.yaw, s = r.spots[k];
  if (s.foe?.alive) { s.x = s.foe.x; s.z = s.foe.z; }
  // on through the mark from where they were and a little round it, one way then the other; failing that, any side
  const D = s.foe ? clamp(s.r + 1.25, 1.75, 2.7) : s.off, a0 = s.side ?? Math.atan2(s.x - fx, s.z - fz) + (k % 2 ? -0.6 : 0.6);
  let ok = false;
  for (const o of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, PI]) {
    if (!h.warp(s.x + Math.sin(a0 + o) * D, s.z + Math.cos(a0 + o) * D)) continue;
    if (Math.abs(h.y - r.y0) <= RISE) { ok = true; break; }
  }
  if (!ok) { h.warp(fx, fz); return; }
  h.yaw = Math.atan2(s.x - h.x, s.z - h.z);
  ghost(h, fx, fy, fz, fyaw, h.x - fx, h.z - fz);
  tear(r, fx, fy + 1.05, fz, h.x, h.y + 1.05, h.z, h.kind.glow);
  const m = mark(h, s, k, D);
  r.marks[k] = m;
}

/** Work out the plane of cut `k` from where the hero now stands. */
function mark(h: Hero, s: Spot, k: number, D: number): Mark {
  const P = PLANES[k], dx = Math.sin(h.yaw), dz = Math.cos(h.yaw);
  // rolled about the line to the mark, to whichever side shows the camera more of its face; never edge on to it
  const lean = CAM.fwd.x * -dz + CAM.fwd.z * dx, sign = lean * CAM.fwd.y >= 0 ? 1 : -1;
  let roll = P.roll;
  const face = (q: number): number => Math.abs(Math.cos(q) * CAM.fwd.y + sign * Math.sin(q) * lean);
  while (roll > 0.15 && face(roll) < 0.36) roll -= 0.12;
  const sn = Math.sin(roll) * sign, N = new Vector3(-dz * sn, Math.cos(roll), dx * sn), Z = new Vector3(dx, 0, dz), X = new Vector3().crossVectors(N, Z);
  // the ground takes a line along the plane where the plane is steep, and under the arc where it is flat
  let gx = N.z, gz = -N.x;
  if (Math.hypot(gx, gz) < 0.4) { gx = X.x; gz = X.z; }
  const gl = Math.hypot(gx, gz) || 1;
  return {
    x: s.x, y: h.groundAt(s.x, s.z), z: s.z, dx, dz, rad: D + 0.08, px: h.x, py: h.y + SHOULDER, pz: h.z, X, N, Z, gx: gx / gl, gz: gz / gl,
    // a rising cut sweeps toward the plane's upper side, a falling one away from it
    half: P.half * (P.rise ? (P.rise * X.y >= 0 ? 1 : -1) : k % 2 ? -1 : 1), scar: null,
  };
}

/** A point on a cut's arc, `a` radians round from its middle, `out` metres beyond it. */
function onArc(m: Mark, a: number, out: number, v: Vector3): Vector3 {
  const c = Math.cos(a) * (m.rad + out), s = Math.sin(a) * (m.rad + out);
  return v.set(m.px + m.Z.x * c + m.X.x * s, m.py + m.Z.y * c + m.X.y * s, m.pz + m.Z.z * c + m.X.z * s);
}

/** How far each way along the ground a cut's line runs. */
const scarLen = (m: Mark): number => 1.7 + 0.3 * m.rad;

/** The hero is seen again, at the end of the cut: the crescent it leaves, the line in the ground, the first small hurt. */
function arrive(r: Run, k: number): void {
  const h = r.h, m = r.marks[k];
  if (!m) return;
  const g = h.kind.glow, dp = deep(g), A = Math.abs(m.half), dir = m.half > 0 ? 1 : -1, light = GLOWS[k];
  const f = VFX.spawn('riftcut', m.px, m.py, m.pz, 0, SIDE, DEEP, SIDE, 4.4);
  f.u.uK.value.set(m.rad, A, dir, SIDE); f.u.uK2.value.set(-1, 0, 1, 0);
  f.u.uCa.value.set(g[0] * 2.6, g[1] * 2.6, g[2] * 2.6); f.u.uCb.value.set(dp[0] * 1.6, dp[1] * 1.6, dp[2] * 1.6);
  let landAt = -1, lostAt = -1;
  f.tick = (c) => {
    const t = c.age;
    // it opens a little and lifts while it hangs, as smoke would
    const drift = 0.1 * (1 - Math.exp(-t * 1.4));
    lay(c, m.px + m.N.x * drift * 0.4, m.py + drift * 0.7, m.pz + m.N.z * drift * 0.4, m.X, m.N, m.Z, SIDE, DEEP, SIDE);
    c.u.uK2.value.w = drift * 0.7; c.u.uK2.value.y = r.landed ? r.white : r.ten;
    if (!r.landed && !r.lost && (h.ab !== riftblade || h.state !== 'cast')) r.lost = true;      // the cast went away under it
    if (r.landed && landAt < 0) landAt = t;
    if (r.lost && lostAt < 0) lostAt = t;
    if (landAt >= 0) { c.u.uK2.value.x = t - landAt; if (t - landAt > 1.15) VFX.kill(c); }
    else if (lostAt >= 0) { c.u.uK2.value.z = Math.max(0, 1 - (t - lostAt) / 0.4); if (t - lostAt > 0.4) VFX.kill(c); }
    // what it lights: hard as it is drawn, a steady glow while it waits that shakes as the landing nears, and white
    // for an instant when it lands
    const left = landAt >= 0 ? Math.max(0, 1 - (t - landAt) * 1.6) : lostAt >= 0 ? c.u.uK2.value.z : 1;
    const more = landAt >= 0 ? (12 + 30 * r.white) * Math.exp(-(t - landAt) * 8) : 5 * r.ten * (0.7 + 0.3 * Math.sin(t * 64));
    light.i = (3.2 + 15 * Math.exp(-t * 9) + 0.5 * Math.sin(t * 31) + more) * left; light.on = left > 0.01 && c.age < c.life - 0.05 ? 1 : 0;
  };
  lay(f, m.px, m.py, m.pz, m.X, m.N, m.Z, SIDE, DEEP, SIDE);
  onArc(m, 0, -0.3, _a);
  light.x = _a.x; light.y = Math.max(_a.y, m.y + 0.5); light.z = _a.z; light.r = 0.35 + 0.65 * g[0]; light.g = 0.35 + 0.65 * g[1]; light.b = 0.35 + 0.65 * g[2]; light.i = 18; light.on = 1;
  // the glint of the edge as it stops, streaked the way it was going
  onArc(m, A * 0.75 * dir, 0, _a); onArc(m, A * 0.75 * dir + 0.1 * dir, 0, _b).sub(_a);
  VFX.flare(_a.x, _a.y, _a.z, 3.2, 0.6 + 0.4 * g[0], 0.6 + 0.4 * g[1], 0.6 + 0.4 * g[2], 0.16, _b.x, _b.z, 1.25);
  // the ground under it
  const len = scarLen(m);
  Land.rend(m.x - m.gx * len, m.z - m.gz * len, m.x + m.gx * len, m.z + m.gz * len, 0.16, 0.5, 0);
  const sc = m.scar = VFX.spawn('riftscar', m.x, m.y, m.z, Math.atan2(m.gx, m.gz), 0.7, 0.5, len, 8.5);
  sc.u.uCa.value.set(g[0], g[1], g[2]); sc.u.uK.value.set(0.3, len, 1, 1);
  let hotAt = -1;
  sc.tick = (c, dt) => {
    if (r.landed && hotAt < 0) { hotAt = c.age; c.u.uK.value.w = 0; }
    const a = c.age - hotAt;
    c.u.uK.value.x = hotAt < 0 ? 0.05 + 0.3 * Math.exp(-c.age * 6) + 0.3 * r.ten : 2.2 * Math.exp(-a * 1.7) + 0.42 * Math.exp(-a * 0.5);
    // embers out of it while it cools
    if (hotAt >= 0 && a < 3 && R() < dt * 18 * (1 - a / 3)) {
      const u = RS(len * 0.9);
      FX.add.spawn(m.x + m.gx * u + RS(0.05), m.y + 0.05, m.z + m.gz * u + RS(0.05), RS(0.25), R(0.5, 1.8), RS(0.25), R(0.5, 1.3), R(0.02, 0.045), 0.8 + g[0] * 4.5, 0.3 + g[1] * 4, 0.3 + g[2] * 4, -0.5, 1);
    }
  };
  FX.dust(m.x, m.y, m.z, 0.4);
  // the touch of the blade itself: light, and it holds nothing up
  Foes.circle(m.x, m.y, m.z, 1.1, { dmg: 17, harm: 'steel', push: 0.6 });
  Sound.at('riftblade_slash', m.x, m.z, 0.9, 0.9 + 0.04 * k + R(0.08));
  h.flare = 8;
  // sparks off the edge, thrown the way the blade went
  const n = FX.n(14);
  for (let i = 0; i < n; i++) {
    const a = RS(A * 0.9), v = R(2, 9) * dir;
    onArc(m, a, RS(0.05), _a); onArc(m, a + 0.1, 0, _b).sub(_a).normalize();
    FX.add.spawn(_a.x, _a.y, _a.z, _b.x * v + RS(0.8), _b.y * v + R(0, 1.4), _b.z * v + RS(0.8), R(0.18, 0.5), R(0.025, 0.055), 1.5 + g[0] * 6, 1.5 + g[1] * 5, 1.5 + g[2] * 5, 6, 2.4);
  }
}

/**
 * A level crescent of the blade's light left hanging where a cut went, for another spell's cut to borrow: `up` metres
 * off the ground, facing `yaw`, `rad` metres out (3.6 at most), swept through `half` radians either side toward
 * `dir` (1 or -1). It opens and thins over `life` seconds.
 */
export function crescent(h: Hero, up: number, yaw: number, rad: number, half: number, dir: number, life: number, bright = 1): void {
  const g = h.kind.glow, dp = deep(g), k = 2.3 * bright;
  const f = VFX.spawn('riftcut', h.x, h.y + up, h.z, yaw, SIDE, DEEP, SIDE, life);
  f.u.uK.value.set(rad, half, dir, SIDE); f.u.uK2.value.set(-2, 0, 1, 0);      // (-2: a cut with no rift through it)
  f.u.uCa.value.set(g[0] * k, g[1] * k, g[2] * k); f.u.uCb.value.set(dp[0] * 1.5, dp[1] * 1.5, dp[2] * 1.5);
  f.tick = (c) => { const u = c.age / life; c.u.uK2.value.z = 1 - sat((u - 0.3) / 0.7); c.u.uK2.value.w = 0.3 * u; };
}

/** What stands where the hero just was, the blade still out. (wx, wz): the way they went. */
function ghost(h: Hero, x: number, y: number, z: number, yaw: number, wx: number, wz: number): void {
  const l = Math.hypot(wx, wz) || 1, c = Math.cos(yaw), s = Math.sin(yaw), g = h.kind.glow;
  const f = VFX.spawn('riftghost', x, y + 1.0, z, yaw, 0.95, 1.0, 0.95, 0.5);
  f.u.uK.value.set((wx * c - wz * s) / l, (wx * s + wz * c) / l, 1.1, 1.35); f.u.uCa.value.set(g[0] * 1.9 + 0.08, g[1] * 1.9 + 0.08, g[2] * 1.9 + 0.08);
  // the dark it stepped into, closing on itself at the feet
  for (let i = 0; i < FX.n(3); i++) FX.soft.spawn(x + RS(0.2), y + R(0.1, 0.9), z + RS(0.2), (wx / l) * R(0.5, 2) + RS(0.4), R(0.2, 0.9), (wz / l) * R(0.5, 2) + RS(0.4), R(0.4, 0.8), R(0.5, 0.9), 0.02, 0.008, 0.035, -0.2, 2.2);
}

/**
 * The tear from a to b, and the light (colour `g`) left lying along it. `wide`, if given, is half its width in metres
 * (else it is as wide as a step is long); it heals in `heal` seconds and the light is gone in `life`. It is drawn from
 * a to b in `draw` seconds, or from its middle outward if that is negative.
 */
function tear(r: Run, ax: number, ay: number, az: number, bx: number, by: number, bz: number, g: readonly [number, number, number], wide = 0, heal = 0.36, life = 0.6, bright = 1, draw = 0.05): void {
  const pad = 1.6 + wide * 3.5, mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
  const f = VFX.spawn('rifttear', mx, my, mz, 0, Math.abs(bx - ax) / 2 + pad, Math.abs(by - ay) / 2 + pad, Math.abs(bz - az) / 2 + pad, life);
  f.u.uCa.value.set(ax, ay, az); f.u.uCb.value.set(bx, by, bz);
  f.u.uK.value.set(wide || 0.3 + 0.016 * Math.hypot(bx - ax, bz - az), draw, R(100), heal);
  f.u.uK2.value.set(g[0] * (wide ? 1.4 : 1) + 0.1, g[1] * (wide ? 1.4 : 1) + 0.1, g[2] * (wide ? 1.4 : 1) + 0.1, bright);
  r.tears.push([mx, my, mz]);
  // motes pulled along it after the hero: the blade's light, and a few the colour of the tear
  const n = FX.n(wide ? 22 : 8), dx = bx - ax, dz = bz - az;
  for (let i = 0; i < n; i++) {
    const u = R(), red = i % 3 === 0;
    FX.add.spawn(ax + dx * u + RS(0.12), ay + RS(0.3), az + dz * u + RS(0.12), dx * R(0.6, 1.8), R(-0.3, 0.5), dz * R(0.6, 1.8), R(0.16, 0.36), R(0.025, 0.05), red ? 2.4 : 0.6 + g[0] * 3, red ? 0.18 : 0.6 + g[1] * 3, red ? 0.5 : 0.6 + g[2] * 3, 0, 3);
  }
}

/** A line of light along the steel, with a star on it if `star` (its size in metres). */
function glint(h: Hero, life: number, from: number, to: number, bright: (t: number) => number, width: (t: number) => number, star = 0): void {
  const f = VFX.spawn('riftglint', h.x, h.y + 1, h.z, 0, 2.6, 2.6, 2.6, life), g = h.kind.glow;
  f.u.uK2.value.set(0.55 + 0.45 * g[0], 0.55 + 0.45 * g[1], 0.55 + 0.45 * g[2], 0);
  f.tick = (c) => {
    h.at('blade', _a, 0, 0, from); h.at('blade', _b, 0, 0, to);
    c.u.uCa.value.copy(_a); c.u.uCb.value.copy(_b);
    VFX.place(c, (_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2, 0, 2.6, 2.6, 2.6);
    c.u.uK.value.set(h.hide ? 0 : bright(c.age), width(c.age), 0.08, star * (0.6 + 0.4 * Math.sin(Math.min(1, c.age / life) * PI)));
  };
  f.tick(f, 0);
}

/** The blade clicks home: every cut lands at once. */
function land(r: Run): void {
  if (r.landed || r.lost) return;
  r.landed = true;
  const h = r.h, g = h.kind.glow, wr = 0.55 + 0.45 * g[0], wg = 0.55 + 0.45 * g[1], wb = 0.55 + 0.45 * g[2];
  const hot: [number, number, number] = [1.2 + g[0] * 5, 1.2 + g[1] * 4, 1.2 + g[2] * 4];
  let hits = 0, cx = 0, cz = 0, n = 0;
  for (const m of r.marks) {
    if (!m) continue;
    const A = Math.abs(m.half), dir = m.half > 0 ? 1 : -1;
    cx += m.x; cz += m.z; n++;
    // thrown off the side the hero cut it from
    hits += Foes.circle(m.x - m.dx * 0.5, m.y, m.z - m.dz * 0.5, 1.8, { dmg: 88, harm: 'steel', push: 9.5 }, 0.15);
    // a cross of light through the mark, its long arm along the cut
    VFX.flare(m.x, m.y + 1, m.z, 6, wr, wg, wb, 0.45, m.gx, m.gz, 1);
    // a fan of sparks both ways along the cut, in its plane
    const sp = FX.n(38);
    for (let i = 0; i < sp; i++) {
      const a = RS(A), way = (i & 1 ? 1 : -1) * dir, v = R(4, 17);
      onArc(m, a, RS(0.08), _a); onArc(m, a + 0.1, 0.05 * v * 0.1, _b).sub(_a).normalize();
      const w = i % 3 === 0 ? 5 : 0;
      FX.add.spawn(_a.x, _a.y, _a.z, _b.x * v * way + m.N.x * RS(1.6), _b.y * v * way + R(0, 2.2) + m.N.y * RS(1.6), _b.z * v * way + m.N.z * RS(1.6), R(0.25, 0.8), R(0.03, 0.07), 2 + g[0] * 7 + w, 2 + g[1] * 6 + w, 2 + g[2] * 6 + w, 8, 1.8);
    }
    // what is left of the crescent: motes that hang where it was and drift up, and a few the colour of blood
    const mo = FX.n(22);
    for (let i = 0; i < mo; i++) {
      onArc(m, RS(A), R(-0.5, 0.35), _a);
      const red = i % 4 === 0;
      FX.add.spawn(_a.x, _a.y, _a.z, RS(0.35) + m.N.x * RS(0.6), R(0.1, 0.7), RS(0.35) + m.N.z * RS(0.6), R(0.9, 2.3), R(0.025, 0.05), red ? 2.6 : g[0] * 3.2, red ? 0.07 : g[1] * 3.2, red ? 0.12 : g[2] * 3.2, -0.25, 0.9);
    }
    // the ground along the cut: driven deeper and lit from inside, and what breaks out of it thrown both ways along it
    const len = scarLen(m);
    Land.rend(m.x - m.gx * len, m.z - m.gz * len, m.x + m.gx * len, m.z + m.gz * len, 0.2, 0.9, 0.8);
    for (const way of [1, -1]) {
      const wx = m.gx * way, wz = m.gz * way;
      FX.sparks(m.x, m.y + 0.5, m.z, wx, 0.25, wz, 14, 15, 0.45, m.y, 1.4, hot);
      Rubble.burst(m.x + wx * 0.5, m.y + 0.05, m.z + wz * 0.5, 3, { speed: 5.6, up: 0.6, size: 0.14, heat: 0.45, dirX: wx, dirZ: wz, spread: 0.5, life: 5 });
      FX.dust(m.x + wx * 0.6, m.y, m.z + wz * 0.6, 1, wx, wz);
    }
  }
  if (!n) return;
  cx /= n; cz /= n;
  let spread = 0;
  for (const m of r.marks) if (m) spread = Math.max(spread, Math.hypot(m.x - cx, m.z - cz));
  const y0 = r.y0;
  // one light for all of it, hard and white, and the blade's own colour after it, a long while going
  r.white = 1;
  VFX.flash(cx, y0 + 2.4, cz, 0.92, 0.84, 1, 50, 17, 0.55, { pow: 2.2, glow: 2 }).tick = (f) => { f.src.i *= 0.24 + 0.76 * r.white; };
  VFX.flash(cx, y0 + 1.2, cz, wr, wg, wb, 9, 9, 2.8, { pow: 1.4, glow: 1.6 });
  // two last rifts across the whole of it, crossed as the eye sees them
  const L = clamp(spread + 4.2, 5.5, 9), ul = Math.hypot(CAM.fwd.x, CAM.fwd.z) || 1;
  for (const sgn of [1, -1]) {
    let ex = CAM.right.x * sgn + (CAM.fwd.x / ul) * 1.2, ez = CAM.right.z * sgn + (CAM.fwd.z / ul) * 1.2;
    const el = Math.hypot(ex, ez); ex /= el; ez /= el;
    tear(r, cx - ex * L, y0 + 1.25, cz - ez * L, cx + ex * L, y0 + 1.25, cz + ez * L, g, 0.46, 0.55, 1.05, 2.2, -0.0024);
  }
  // the ground answers: a ring running out from the middle of it, the dust of it, the air shaking over it
  ripple(cx, y0, cz, 1.5, 1.3, 0.3 + g[0], 0.3 + 0.8 * g[1], 0.3 + g[2]);
  FX.dust(cx, y0, cz, 2.6); FX.dustRing(cx, y0, cz, Math.min(spread, 3) + 1.2, 7, 1.3); FX.dustRing(cx, y0, cz, spread + 3.2, 9, 1);
  VFX.haze(cx, y0 + 0.6, cz, spread + 2.5, 0.3, 1.6);
  // dark smoke curling where each tear closed
  for (const t of r.tears) for (let i = 0; i < FX.n(3); i++) FX.soft.spawn(t[0] + RS(0.8), t[1] + RS(0.3), t[2] + RS(0.8), RS(0.5), R(0.15, 0.6), RS(0.5), R(0.9, 1.7), R(0.6, 1.2), 0.03, 0.012, 0.05, -0.15, 1.2);
  Sound.at('riftblade_burst', cx, cz, 1);
  if (hits) Sound.at('mech_hit_heavy', cx, cz, 0.8, R(0.9, 1.05));
  Clock.hitstop(hits ? 0.17 : 0.09);
  VFX.punch(cx - h.x, cz - h.z, hits ? 12 : 7.5);
}

/** The dark over everything while the cuts wait, deepest in the held breath; at the click it is all given back at once. */
function dusk(r: Run, x: number, y: number, z: number): void {
  const g = r.h.kind.glow, f = VFX.spawn('riftdim', x, y, z, 0, 90, 0.05, 90, DUR + 1.8);
  f.u.uCa.value.set(x, y + 1, z); f.u.uCb.value.set(0.8 + 0.2 * g[0], 0.72 + 0.2 * g[1], 0.9 + 0.1 * g[2]);
  let landAt = -1, lostAt = -1, dark = 0, real = 0;
  f.tick = (c, dt) => {
    const t = c.age;
    if (r.landed && landAt < 0) landAt = t;
    if (r.lost && lostAt < 0) lostAt = t;
    let flash = 0;
    if (landAt >= 0) {
      const a = t - landAt;
      // the white is over in three frames as the eye counts them, though the world is held; the dark stays for the hold
      real += Clock.stop > 0 ? dt / 0.06 : dt;
      r.white = Math.exp(-real * 26);
      dark = 0.72 * Math.exp(-a * 3.2); flash = 0.6 * r.white + 0.02 * Math.exp(-a * 2.4);
      if (a > 1.7) VFX.kill(c);
    } else if (lostAt >= 0) { dark = damp(dark, 0, 12, dt); if (t - lostAt > 0.4) VFX.kill(c); }
    else {
      const want = t < DRAW ? 0.24 * sat(t / DRAW) : t < BACK ? 0.24 + 0.14 * sat((t - DRAW) / (BACK - DRAW)) : 0.38 + 0.28 * sat((t - BACK) / (HOLD * 0.6));
      dark = damp(dark, want, 12, dt);
    }
    c.u.uK.value.set(dark, flash, 8, 0);
  };
}

export const riftblade: Ability = {
  id: 'riftblade', name: 'Riftblade', blurb: 'Step through the dark from mark to mark, a cut at each; the cuts land when the blade is put away.', hue: '#ff4d6d',
  clip: FLURRY, dur: DUR, cd: 7, cancel: CLICK + 0.1, turn: 0,
  start(h) {
    if (run && !run.landed) run.lost = true;
    h.yaw = h.aimYaw;
    const r = run = { h, x0: h.x, y0: h.y, z0: h.z, yaw0: h.aimYaw, spots: plan(h), marks: [], k: -1, seen: -1, back: false, landed: false, lost: false, ten: 0, white: 0, tears: [] };
    // the camera holds between the fight and where the hero will come back to, and does not chase each step
    let mx = 0, mz = 0;
    for (const s of r.spots) { mx += s.x; mz += s.z; }
    const n = r.spots.length || 1, fx = r.spots.length ? mx / n : h.x, fz = r.spots.length ? mz / n : h.z;
    h.camAt = { x: lerp(h.x, fx, 0.55), z: lerp(h.z, fz, 0.55) };
    dusk(r, fx, h.y, fz);
    // a breath of the dark at the feet, and the blade's light drawn down to a line
    for (let i = 0; i < FX.n(10); i++) { const a = R(TAU); FX.soft.spawn(h.x + Math.cos(a) * 0.3, h.y + 0.12, h.z + Math.sin(a) * 0.3, Math.cos(a) * R(0.6, 1.8), R(0.05, 0.4), Math.sin(a) * R(0.6, 1.8), R(0.5, 0.9), R(0.5, 0.9), 0.022, 0.01, 0.04, -0.1, 2.6); }
    glint(h, DRAW, 0.1, 1.5, (t) => 1.2 + 11 * sat(t / DRAW) ** 2, (t) => 0.07 - 0.052 * sat(t / (DRAW * 0.8)), 0.3);
  },
  tick(h, t, dt) {
    const r = run;
    if (!r || r.h !== h) return;
    h.zoom = damp(h.zoom, t < CLICK ? 1.16 : 1, 5, dt);
    if (t < DRAW) { h.flare = 2 + 6 * sat(t / DRAW); return; }
    if (t < BACK) {
      const k = Math.min(MARKS - 1, Math.floor((t - DRAW) / STEP)), into = t - DRAW - k * STEP;
      // (a long frame must not swallow a step: each is taken, in order)
      while (r.k < k) { if (r.seen < r.k) arrive(r, r.seen = r.k); leave(r, ++r.k); }
      if (into >= OUT && r.seen < k) arrive(r, r.seen = k);
      h.hide = into < OUT || !r.marks[k]; h.safe = true;
      return;
    }
    if (!r.back) {
      r.back = true;
      if (r.seen < r.k) arrive(r, r.seen = r.k);
      const fx = h.x, fy = h.y, fz = h.z, fyaw = h.yaw;
      if (h.warp(r.x0, r.z0)) { ghost(h, fx, fy, fz, fyaw, h.x - fx, h.z - fz); tear(r, fx, fy + 1.05, fz, h.x, h.y + 1.05, h.z, h.kind.glow); }
      h.yaw = r.yaw0 + PI;
      // the light running up the steel as it is turned over
      glint(h, HOLD, 0.05, 1.5, (q) => 1.5 + 7 * sat(q / HOLD) ** 2, () => 0.028);
    }
    h.hide = t < BACK + OUT; h.safe = t < CLICK;
    if (t < CLICK) {
      // the held breath: every cut that hangs there shakes, and sheds a little of its light
      const ten = r.ten = sat((t - BACK) / (HOLD * 0.8)), g = h.kind.glow;
      h.flare = 3 + 7 * ten;
      for (const m of r.marks) {
        if (!m || R() > dt * 26 * ten) continue;
        onArc(m, RS(Math.abs(m.half)), RS(0.12), _a);
        FX.add.spawn(_a.x, _a.y, _a.z, RS(0.4), R(0.3, 1.1), RS(0.4), R(0.25, 0.55), R(0.02, 0.04), 1 + g[0] * 4, 0.6 + g[1] * 4, 0.6 + g[2] * 4, -0.4, 1.4);
      }
    }
    if (t > CLICK + 0.12) h.camAt = null;
  },
  beats: [
    { t: CLICK - 0.3, fn: (h) => Sound.at('riftblade_sheathe', h.x, h.z, 1) },
    {
      t: CLICK, fn: (h) => {
        if (!run || run.h !== h) return;
        // the star on the steel as it stops, and then everything behind the hero's back
        glint(h, 0.36, 0, 1.3, (t) => 10 * Math.exp(-t * 8), () => 0.022, 0.75);
        h.flare = 12;
        VFX.flash(h.x, h.y + 1, h.z, 1, 0.95, 0.9, 14, 5, 0.25, { pow: 2 });
        land(run);
      },
    },
  ],
  end(h) {
    h.hide = false; h.safe = false;
    if (run && run.h === h && !run.landed) run.lost = true;
  },
};
