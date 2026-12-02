// Maelstrom: the hero whirls the blade twice round, the air stands up into a column about them, and the last cut
// throws it forward as a cyclone. It walks toward what was aimed at and then after whatever is nearest. It is the
// white of a storm lit from inside, whatever the ground: a thick pale trunk opening into a bowl against the sky, and
// what it tears up is wound round it in dark bands (grit off stone, loam off a meadow, cinders and their fire off
// burning ground, ice off crystal, ash off bone). What it does to the land and to what it catches changes with that.
//
// It is watched from behind, so everything that says what it is stands up: the bands that show it turning, the stones
// riding its skin, the spray thrown out flat from its foot over the wet ground, and a light at its foot that the wet
// ground gives back. Three beats: the whirl, with only a thin veil about the hero so that they are never hidden; the
// cut, when it stands up to its height in a flash; and the burst, when the light inside blazes the whole height of it.
//
// The cast only starts it. From the release on the cyclone keeps its own time: it stands to its height, walks, wears
// the ground, drags things in, tightens, and bursts; and what it had lifted comes down for a while after.
import { Vector3, Vector4, type IUniform } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, angDiff, angNorm, clamp, damp, sat } from '../core/math';
import { Lights } from '../engine/lights';
import { FX } from '../engine/particles';
import { Foes, type Hit } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs, type PoseSpec } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { ripple } from '../vfx/voidstar';
import { Land, type Biome } from '../world/land';
import { BOX, CYCLONE, RING, SKIRT, TALL } from './maelstrom-glsl';
import { crescent } from './riftblade';

VFX.make('cyclone', CYCLONE, 2, 11);
VFX.decal('cycloneskirt', SKIRT, { pool: 2, order: 2 });
VFX.volume('cyclonering', RING, { steps: 18, pool: 2, order: 10 });
// the funnel's shader takes more numbers than an effect has by default
interface FunnelU { uWear: { value: Vector4 }; uForm: { value: Vector4 } }
for (const f of VFX.kinds.cyclone.pool) { const u = f.u as unknown as Record<string, IUniform>; u.uWear = { value: new Vector4() }; u.uForm = { value: new Vector4(0.45, 0, 0, 0) }; }
const form = (f: Fx): FunnelU => f.u as unknown as FunnelU;

/** The cast's clock: the cut that lets the cyclone go, and the cast's end. Then the cyclone's own: how long it walks, how long it takes to come down. */
const RELEASE = 0.6, DUR = 1.3, LIFE = 4, FALL = 1.4;
/** How fast it walks and turns, how near and far it may be aimed, how far it looks for something to go after; the radius of its foot as it walks, and of the veil about the hero before it is thrown. */
const PACE = 4, VEER = 2.5, AIM_NEAR = 3, AIM_FAR = 9.5, SCENT = 10, FOOT = 0.9, VEIL = 1.7;
/**
 * How far it drags things in from; how far out from its middle it carries them round, how far round ahead of each it
 * sets the place it is dragged to (radians) and how high it takes them off the ground (m); how far its wall cuts.
 */
const DRAW = 6.5, CARRY_R = 1.5, LEAD = 0.8, HOIST = 1.3, GRIND = 3;

// ------------------------------------------------------------------ what it wears
/**
 * What the cyclone wears over each kind of ground. The first nine numbers are blended as it crosses from one to
 * another: the colour of its dark bands and of what rides it, the light inside it (always near white: the ground only
 * warms or cools it), then how much fire is in it, how much its bands are veined with light, and how hard the light at
 * its foot burns. The rest is taken whole from whatever is under it now: how it hurts, and what it throws off.
 */
interface Wear {
  look: number[];
  hit: Pick<Hit, 'harm' | 'burn' | 'freeze'>;
  /** the flecks it sheds: how many a frame, how long they last, how big, how they fall (negative: they rise), how the air holds them */
  shed: { n: number; life: number; size: number; grav: number; drag: number };
  /** how hot the rock it throws is */
  heat: number;
}
const WEARS: Record<Biome, Wear> = {
  stone: { look: [0.11, 0.115, 0.13, 1.4, 1.45, 1.5, 0, 0, 0.8], hit: { harm: 'force' }, shed: { n: 2, life: 0.45, size: 0.045, grav: 9, drag: 0.4 }, heat: 0 },
  meadow: { look: [0.075, 0.1, 0.085, 1.42, 1.48, 1.44, 0, 0.1, 0.8], hit: { harm: 'force' }, shed: { n: 3, life: 0.9, size: 0.05, grav: 2, drag: 1.2 }, heat: 0 },
  cinder: { look: [0.08, 0.06, 0.055, 1.6, 1.3, 1.05, 1, 0, 1], hit: { harm: 'fire', burn: 2.5 }, shed: { n: 5, life: 1.1, size: 0.05, grav: -2.2, drag: 0.8 }, heat: 0.3 },
  crystal: { look: [0.2, 0.22, 0.36, 1.3, 1.42, 1.7, 0, 0.5, 0.9], hit: { harm: 'frost', freeze: 1.6 }, shed: { n: 4, life: 0.6, size: 0.05, grav: 5, drag: 0.3 }, heat: 0 },
  bone: { look: [0.2, 0.185, 0.16, 1.5, 1.44, 1.3, 0, 0, 0.75], hit: { harm: 'steel' }, shed: { n: 2, life: 0.7, size: 0.04, grav: 6, drag: 0.6 }, heat: 0 },
};

// ------------------------------------------------------------------ the body
// Two turns with the blade carried out and then over the head (the turning itself is the whole body's: h.spin), down
// onto both feet wound far round to the right, and one level cut that lets everything go.
const LEVEL: PoseSpec = { aRx: -1.42, aRz: 0, fRx: -0.12, blX: HPI - 0.1, blY: 0 };
const WHIRL = clip([
  // sink and gather: the blade swept out wide and low on the right, the free arm thrown across the body
  { t: 0.1, e: 'out', p: { hipsY: -0.35, torY: -0.5, torX: 0.32, torZ: -0.08, headX: 0.1, aRx: -0.5, aRy: -0.9, aRz: 0.9, fRx: -0.2, blX: HPI, blY: 0, aLx: -0.6, aLy: 0, aLz: 0.5, fLx: -0.9, ...legs(0.34, 0.3, -0.3) } },
  // the first turn: the blade out level at arm's length, the body leaned away from its weight, one foot off the ground
  { t: 0.28, e: 'io', p: { hipsY: 0, torY: 0.1, torX: 0.12, torZ: 0.14, headX: -0.1, aRx: -1.25, aRy: -0.3, aRz: 1.25, fRx: -0.06, blX: HPI - 0.05, aLx: -0.9, aLz: 1.1, fLx: -0.3, ...legs(0.16, 0.08, -0.1, { upR: 0.42 }) } },
  // the second: risen onto the toes, the blade whirled flat over the head
  { t: 0.48, e: 'io', p: { torY: 0, torX: -0.1, torZ: 0, headX: -0.28, aRx: -2.8, aRy: 0, aRz: 0.3, fRx: -0.4, blX: 0.2, aLx: -1.5, aLz: 0.9, fLx: -0.5, ...legs(0.01, 0.05, -0.05, { upR: 0.75 }) } },
  // down, wound up: the blade far back on the right
  { t: RELEASE - 0.03, e: 'in', p: { ...LEVEL, aRy: -1.4, hipsY: -0.45, torY: -0.55, torX: 0.2, torZ: -0.1, headX: 0, aLx: -0.9, aLz: -0.3, fLx: -0.9, ...legs(0.22, 0.18, -0.3) } },
  // the cut: level, right to left, the whole body through behind it
  { t: RELEASE + 0.05, e: 'snap', p: { ...LEVEL, aRy: 1.3, hipsY: 0.5, torY: 0.6, torX: 0.38, torZ: 0.14, aLx: 0.8, aLz: 0.6, fLx: -0.4, ...legs(0.34, 0.62, -0.58) } },
  // held, watching it go
  { t: 1.0, e: 'out', p: { aRy: 1.52, torY: 0.7, headX: -0.12, ...legs(0.38, 0.64, -0.6) } },
  { t: DUR, e: 'io', p: { hipsY: 0, torY: 0, torX: 0.04, torZ: 0, headX: 0, ...CARRY, aRy: 0, aLx: 0.02, aLy: 0, aLz: 0, fLx: -0.22, ...legs(0.03, 0.1, -0.08) } },
], DUR);

// ------------------------------------------------------------------ the cyclone
interface Storm {
  h: Hero; fx: Fx; skirt: Fx;
  /** gathering round the hero, walking, or coming down */
  phase: 'wind' | 'walk' | 'fall'; t: number;
  x: number; y: number; z: number;
  /** the way it is walking, and the point it was thrown at (until it gets there) */
  hx: number; hz: number; ax: number; az: number; aimed: boolean;
  /** its height, girth, the radius of its foot, how far it has turned and how fast, how much of it is there, how far it has come apart, how far what it carries has climbed, how hard the light inside it blazes */
  tall: number; girth: number; foot: number; turn: number; rate: number; there: number; apart: number; climb: number; blaze: number;
  leanX: number; leanZ: number;
  /** what it wears now (see Wear.look), and the ground that is under it */
  look: number[]; biome: Biome;
  /** clocks: the next cut of its wall, the next drag, the next rock; and where it last broke the ground */
  hit: number; drag: number; rock: number; quake: number; markX: number; markZ: number;
}
let storm: Storm | null = null;
/** The light it carries at its foot. Kept and used again: a light has no way to be taken back. */
const GLOW = Lights.add(0, -50, 0, 1, 1, 1, 0, 14, 0.3);
GLOW.on = 0; GLOW.glow = 2.6; GLOW.prio = 7;
/** The spray on the ground reaches this far from its foot (m). */
const SPRAY = 6;
const _tip = new Vector3();

/** The ground's height at a spot, or null where there is none. */
const floor = (h: Hero, x: number, z: number): number | null => h.floorAt(x, z);
/** The funnel's radius at a height, as its shader draws it. */
const radius = (s: Storm, y: number): number => (s.foot + 0.16 * y + 0.012 * y * y) * s.girth;

/** The times in the two turns at which the blade leaves a crescent of its light on the air, and how high each hangs: a spiral, rising. */
const WAKES: Array<[number, number]> = [[0.17, 1.15], [0.3, 1.4], [0.4, 1.75], [0.49, 2.1]];

/** The air begins to stand up round the hero. */
function gather(h: Hero): Storm {
  if (storm) drop(storm);
  const fx = VFX.spawn('cyclone', h.x, h.y + BOX.tall - BOX.sunk, h.z, 0, BOX.half, BOX.tall, BOX.half, 60);
  const skirt = VFX.spawn('cycloneskirt', h.x, h.y, h.z, 0, SPRAY, 1.2, SPRAY, 60);
  const biome = Land.biome(h.x, h.z);
  const s: Storm = {
    h, fx, skirt, phase: 'wind', t: 0, x: h.x, y: h.y, z: h.z, hx: Math.sin(h.yaw), hz: Math.cos(h.yaw), ax: h.x, az: h.z, aimed: false,
    tall: 0.4, girth: 0.9, foot: VEIL, turn: R(TAU), rate: 7, there: 0, apart: 0, climb: 0, blaze: 0, leanX: 0, leanZ: 0,
    look: WEARS[biome].look.slice(), biome, hit: 0, drag: 0, rock: 0.2, quake: 0, markX: h.x, markZ: h.z,
  };
  fx.tick = (_f, dt) => live(s, dt);
  show(s);
  return s;
}
/** Take a cyclone off the stage outright. */
function drop(s: Storm): void {
  VFX.kill(s.fx); VFX.kill(s.skirt); s.fx.tick = null;
  if (storm === s) { storm = null; GLOW.on = 0; GLOW.i = 0; }
}

/** Hand the storm's state to its shaders and its light. */
function show(s: Storm): void {
  const u = s.fx.u, w = s.look, f = form(s.fx), calm = 1 - s.apart;
  VFX.place(s.fx, s.x, s.y + BOX.tall - BOX.sunk, s.z, 0, BOX.half, BOX.tall, BOX.half);
  u.uK.value.set(s.tall, s.girth, s.turn, s.there);
  u.uK2.value.set(s.leanX, s.leanZ, s.blaze, 0);
  u.uCb.value.set(w[0], w[1], w[2]); u.uCa.value.set(w[3], w[4], w[5]);
  f.uWear.value.set(w[6] * calm, w[7] * calm, 0, 0);
  f.uForm.value.set(s.foot, s.apart, s.climb, 0);
  const k = s.skirt.u, low = sat(s.tall / 3);
  VFX.place(s.skirt, s.x, s.y, s.z, 0, SPRAY, 1.2, SPRAY);
  k.uK.value.set(s.turn, Math.min(1, s.there * 2.5) * calm * low, 0.55, w[8]);
  k.uCa.value.set(w[3], w[4], w[5]);
  // the light at its foot, for the wet ground to give back: brighter once it stands, and hard for the instant it bursts
  GLOW.on = 1; GLOW.x = s.x; GLOW.y = s.y + 1.5; GLOW.z = s.z; GLOW.r = w[3] / 1.5; GLOW.g = w[4] / 1.5; GLOW.b = w[5] / 1.5;
  GLOW.i = (4 + 12 * w[8] + 8 * w[6]) * Math.min(1, s.there * 2) * calm * low * (1 + 2 * s.blaze);
}

/** One frame of a cyclone's life. */
function live(s: Storm, dt: number): void {
  const h = s.h;
  s.t += dt; s.turn += s.rate * dt; s.climb += (s.phase === 'fall' ? -3.2 : 1.5) * dt;
  // it takes on the ground it is over, in about half a second
  s.biome = Land.biome(s.x, s.z);
  const want = WEARS[s.biome].look;
  for (let i = 0; i < want.length; i++) s.look[i] = damp(s.look[i], want[i], 4.5, dt);

  if (s.phase === 'wind') {
    // an embryo of it round the hero; if the cast is broken off before the cut, it never becomes more
    if (h.ab !== maelstrom || h.state !== 'cast') { s.phase = 'fall'; s.t = FALL * 0.45; }
    s.x = h.x; s.z = h.z; s.y = h.y;
    // (no more than a veil, and that held off them: whoever is whirling inside it has to be seen)
    s.there = damp(s.there, 0.3, 7, dt); s.tall = damp(s.tall, 3.4, 5, dt); s.rate = damp(s.rate, 13, 4, dt);
    const u = sat(s.t / RELEASE);
    Land.push(s.x, s.z, 4.8, -0.9 * u, 1.5 * u);
    // dust off the ground all round is drawn in and round
    for (let i = FX.n(2); i > 0; i--) {
      const a = R(TAU), r = R(1.6, 3.6), c = Math.cos(a), n = Math.sin(a), g = 0.2 + 0.1 * R();
      FX.soft.spawn(s.x + c * r, s.y + R(0.05, 0.5), s.z + n * r, n * 5 - c * 3.5, R(0.6, 2.2), -c * 5 - n * 3.5, R(0.35, 0.6), R(0.4, 0.8), s.look[0] * g, s.look[1] * g, s.look[2] * g, -1, 2);
    }
  } else if (s.phase === 'walk') {
    const ending = s.t > LIFE - 0.55;
    s.there = damp(s.there, 1, 7, dt); s.tall = damp(s.tall, TALL, 4.2, dt); s.foot = damp(s.foot, FOOT, 5, dt);
    // at the last it draws itself thin and spins up
    s.girth = damp(s.girth, ending ? 0.5 : 1, ending ? 5 : 3, dt); s.rate = damp(s.rate, ending ? 19 : 7.5, ending ? 5 : 3, dt);
    walk(s, dt);
    // its top trails behind the way it goes
    s.leanX = damp(s.leanX, -s.hx * 1.3 + Math.sin(s.t * 1.3) * 0.3, 2.5, dt); s.leanZ = damp(s.leanZ, -s.hz * 1.3 + Math.cos(s.t * 1.1) * 0.3, 2.5, dt);
    // drawn thin, the light inside it has less to get through
    s.blaze = damp(s.blaze, ending ? 0.35 : 0, 6, dt);
    wear(s, dt);
    if (s.t >= LIFE) burst(s);
  } else {
    // what it had lifted hangs, spreads and comes down
    const u = sat(s.t / FALL);
    s.apart = sat(s.t / (FALL * 0.75)); s.there = 1 - u * u * (3 - 2 * u); s.blaze *= Math.exp(-dt * 7);
    s.rate = damp(s.rate, 1.5, 3, dt); s.girth = damp(s.girth, 1.5, 2.2, dt); s.leanX = damp(s.leanX, 0, 1, dt); s.leanZ = damp(s.leanZ, 0, 1, dt);
    if (u < 0.75) for (let i = FX.n(2); i > 0; i--) {
      const a = R(TAU), yy = R(1.5, Math.max(2, s.tall - 1.5)), r = radius(s, yy) * R(0.5, 1.2), pale = i & 1, g = pale ? 0.1 + 0.08 * R() : 0.3 + 0.2 * R(), q = pale ? 3 : 0;
      FX.soft.spawn(s.x + Math.cos(a) * r + s.leanX * yy / TALL, s.y + yy, s.z + Math.sin(a) * r + s.leanZ * yy / TALL, Math.sin(a) * 1.2, R(-2.5, -0.6), -Math.cos(a) * 1.2, R(0.8, 1.4), R(0.5, 1.1), s.look[q] * g, s.look[q + 1] * g, s.look[q + 2] * g, 4.5, 1.2);
    }
    if (s.t >= FALL) { drop(s); return; }
  }
  show(s);
}

/** Where it goes: at what it was thrown at, then after the nearest thing standing; never off the ground or up a wall. */
function walk(s: Storm, dt: number): void {
  let tx = s.x + s.hx * 4, tz = s.z + s.hz * 4, near = 4, held = false;
  if (!s.aimed && (Math.hypot(s.ax - s.x, s.az - s.z) < 1.1 || s.t > 1.7)) s.aimed = true;
  if (!s.aimed) { tx = s.ax; tz = s.az; near = Math.hypot(tx - s.x, tz - s.z); }
  else {
    let best = SCENT;
    for (const f of Foes.list) {
      if (!f.alive || Math.abs(f.y - s.y) > 2.2) continue;
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      // what it already has goes round with it, and is not gone after
      if (d < CARRY_R + f.r + 1.6) held = true;
      else if (d < best) { best = d; tx = f.x; tz = f.z; near = d; }
    }
  }
  if (near > 0.05) {
    const to = Math.atan2(tx - s.x, tz - s.z), yaw = Math.atan2(s.hx, s.hz) + clamp(angDiff(Math.atan2(s.hx, s.hz), to), -VEER * dt, VEER * dt);
    s.hx = Math.sin(yaw); s.hz = Math.cos(yaw);
  }
  // it slows over what it has caught, and grinds on with it
  const v = PACE * (s.t < 0.35 ? 1.9 - s.t * 2.6 : 1) * (held ? 0.4 : 1) * dt;
  for (const off of [0, 0.7, -0.7, 1.4, -1.4]) {
    const a = Math.atan2(s.hx, s.hz) + off, nx = s.x + Math.sin(a) * v, nz = s.z + Math.cos(a) * v, g = floor(s.h, nx, nz);
    if (g === null || Math.abs(g - s.y) > 1.2) continue;
    s.x = nx; s.z = nz; s.y = damp(s.y, g, 9, dt);
    if (off !== 0) { s.hx = Math.sin(a); s.hz = Math.cos(a); s.aimed = true; }
    break;
  }
}

/** What it does, every frame it walks, to the ground under it and to whatever is near. */
function wear(s: Storm, dt: number): void {
  const w = WEARS[s.biome], L = s.look, h = s.h;
  Land.push(s.x, s.z, 6.6, -1.3, 2.2);
  if (Math.hypot(s.x - s.markX, s.z - s.markZ) > 0.65) {
    s.markX = s.x; s.markZ = s.z;
    Land.shatter(s.x + RS(0.25), s.z + RS(0.25), 0.9, 0.34);
    if (s.biome === 'cinder') Land.burn(s.x, s.z, 1.5, 0.6, 0.75);
    else if (s.biome === 'crystal') Land.frost(s.x, s.z, 2, 0.75);
  }
  s.drag -= dt; s.hit -= dt; s.rock -= dt; s.quake -= dt;
  // what stands near is dragged in, taken off its feet and carried round with the wall: each is drawn not to the
  // middle but to a place round ahead of it on a ring about the foot, on the line that touches the ring there, so it
  // goes round and is never wound in to the middle. What is heavy is led less far, and comes up less
  if (s.drag <= 0) {
    s.drag = 0.08;
    for (const f of Foes.list) {
      if (!f.alive || !f.awake || Math.abs(f.y - s.y) > 2.2) continue;
      const ex = f.x - s.x, ez = f.z - s.z, far = Math.hypot(ex, ez);
      if (far > DRAW + f.r) continue;
      const ring = CARRY_R + f.r, near = sat(1 - (far - ring) / (DRAW - CARRY_R)), lead = LEAD * (0.3 + 0.7 * near) / Math.max(1, f.def.mass) ** 0.35;
      const a = Math.atan2(ez, ex) - lead, out = ring / Math.cos(lead);
      f.pull(s.x + Math.cos(a) * out, s.z + Math.sin(a) * out, 0.25, 0.5 + HOIST * near * near);
    }
  }
  if (s.hit <= 0) {
    s.hit = 0.27;
    if (Foes.circle(s.x, s.y, s.z, GRIND, { dmg: 10, push: 0, ...w.hit }, 0.45) > 0) Sound.at('mech_hit', s.x, s.z, 0.35, R(1.1, 1.5));
  }
  // rock comes out of the track and is flung from up in the wall
  if (s.rock <= 0) {
    s.rock = R(0.13, 0.24);
    const a = R(TAU), yy = R(0.3, 4.5), r = radius(s, yy);
    Rubble.burst(s.x + Math.cos(a) * r, s.y + yy, s.z + Math.sin(a) * r, 2, { speed: R(6, 10), up: 0.55, size: R(0.15, 0.28), heat: w.heat, dirX: Math.sin(a), dirZ: -Math.cos(a), spread: 0.7, life: 4 });
  }
  // it shakes the ground it stands on, harder the nearer it is to whoever made it
  if (s.quake <= 0) {
    s.quake = 0.11;
    const a = R(TAU);
    VFX.punch(Math.cos(a), Math.sin(a), 0.4 + 0.9 * sat(1 - Math.hypot(s.x - h.x, s.z - h.z) / 12));
  }
  // what rides in the wall is thrown off along the turn: bright flecks of whatever the ground gave, and clods of its dust
  const om = s.rate * 0.9;
  for (let i = FX.n(w.shed.n); i > 0; i--) {
    const a = R(TAU), yy = R(0.15, 6) * R(0.3, 1), r = radius(s, yy) * R(0.9, 1.25), c = Math.cos(a), n = Math.sin(a), v = Math.min(om * r, 11) * R(0.7, 1.1), b = R(0.5, 1.5);
    FX.add.spawn(s.x + c * r + s.leanX * yy * yy / 90, s.y + yy, s.z + n * r + s.leanZ * yy * yy / 90, n * v + c * 1.5, R(1, 5), -c * v + n * 1.5, w.shed.life * R(0.6, 1.2), w.shed.size * R(0.7, 1.4), L[3] * b, L[4] * b, L[5] * b, w.shed.grav, w.shed.drag);
  }
  for (let i = FX.n(2); i > 0; i--) {
    const a = R(TAU), r = R(0.5, 2.3), c = Math.cos(a), n = Math.sin(a), g = 0.2 + 0.12 * R();
    FX.soft.spawn(s.x + c * r, s.y + R(0.1, 0.7), s.z + n * r, n * R(4, 7.5) + c * 1.2, R(0.5, 2.6), -c * R(4, 7.5) + n * 1.2, R(0.5, 0.95), R(0.5, 1.05), L[0] * g, L[1] * g, L[2] * g, -0.5, 1.6);
  }
  // the spray off the wet ground: thrown out flat from the foot all round, white in the light there, and the standing
  // water kicked up a little way out
  for (let i = FX.n(2); i > 0; i--) {
    const a = R(TAU), r = R(0.8, 2), c = Math.cos(a), n = Math.sin(a), v = R(5, 9.5), g = 0.13 + 0.1 * R();
    FX.soft.spawn(s.x + c * r, s.y + R(0.1, 0.45), s.z + n * r, c * v + n * 3, R(0.2, 1.5), n * v - c * 3, R(0.4, 0.75), R(0.5, 1), L[3] * g, L[4] * g, L[5] * g, 1.5, 2.2);
  }
  if (R() < dt * 7) { const a = R(TAU), r = R(1.2, 3.4); FX.splash(s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r, R(0.5, 1)); }
  // sparks where its foot grinds on stone
  if (L[6] < 0.5 && R() < 0.5) {
    const a = R(TAU), v = R(5, 10);
    FX.add.spawn(s.x + RS(0.4), s.y + 0.1, s.z + RS(0.4), Math.sin(a) * v, R(1.5, 5), -Math.cos(a) * v, R(0.2, 0.45), R(0.025, 0.045), 2.6, 1.5, 0.6, 12, 0.4);
  }
}

/** The end of its walk: it lets go of everything at once. */
function burst(s: Storm): void {
  const w = WEARS[s.biome], L = s.look, h = s.h;
  s.phase = 'fall'; s.t = 0; s.blaze = 1;
  // whatever it was carrying is let go of (or the drag would hold it against the blow) and thrown clear, hard
  for (const f of Foes.list) if (f.alive && f.pullT > 0 && Math.hypot(f.x - s.x, f.z - s.z) < DRAW + f.r + 1) f.pull(f.x, f.z, 0, 0);
  const hits = Foes.circle(s.x, s.y, s.z, 4.8, { dmg: 60, push: 22, ...w.hit }, 0.3);
  Land.shatter(s.x, s.z, 2.4, 0.7); Land.push(s.x, s.z, 8.5, 1.7, 0.5);
  if (s.biome === 'cinder') Land.burn(s.x, s.z, 3, 0.8, 1); else if (s.biome === 'crystal') Land.frost(s.x, s.z, 3.6, 1);
  Rubble.burst(s.x, s.y + 0.5, s.z, 16, { speed: 9.5, up: 0.55, size: 0.2, heat: w.heat, life: 6 });
  Rubble.burst(s.x, s.y + 3.5, s.z, 6, { speed: 6, up: 0.2, size: 0.16, heat: w.heat, life: 6 });
  FX.dust(s.x, s.y, s.z, 2.4); FX.dustRing(s.x, s.y, s.z, 2.2, 6, 1.1);
  // the spray goes out as a ring over the ground, pale with a little of what was torn up in it
  const ring = VFX.spawn('cyclonering', s.x, s.y + 1.4, s.z, 0, 9.5, 1.4, 9.5, 1.7);
  ring.u.uK2.value.set(9.5, 1.4, 0, 0); ring.u.uCa.value.set(L[3], L[4], L[5]); ring.u.uCb.value.set(0.42 + 0.5 * L[0], 0.44 + 0.5 * L[1], 0.47 + 0.5 * L[2]);
  ring.tick = (f) => { const a = f.age; f.u.uK.value.set(0.9 + 6.4 * (1 - Math.exp(-a * 2.6)), 0.7 + 0.9 * sat(a / 1.1), 0.85 * (1 - sat((a - 0.45) / 1.25)), Math.exp(-a * 5)); };
  ring.tick(ring, 0);
  ripple(s.x, s.y, s.z, 1.5, 1.2, L[3] * 0.4, L[4] * 0.4, L[5] * 0.4);
  // the light that was inside it, let out: one at its foot for the ground, one half way up for whatever it had lifted
  VFX.flash(s.x, s.y + 1.6, s.z, L[3] / 1.5, L[4] / 1.5, L[5] / 1.5, 80, 17, 0.6, { glow: 4 });
  VFX.flash(s.x + s.leanX * 0.3, s.y + 5.5, s.z + s.leanZ * 0.3, L[3] / 1.5, L[4] / 1.5, L[5] / 1.5, 45, 14, 0.4, { glow: 6 });
  VFX.flare(s.x + s.leanX * 0.15, s.y + 3.2, s.z + s.leanZ * 0.15, 8, L[3] / 1.5, L[4] / 1.5, L[5] / 1.5, 0.3, s.hz, -s.hx, 1);
  for (let i = FX.n(46); i > 0; i--) {
    const a = R(TAU), v = R(5, 14), b = R(0.6, 1.6), yy = R(0.2, 4);
    FX.add.spawn(s.x + Math.cos(a) * 0.6, s.y + yy, s.z + Math.sin(a) * 0.6, Math.cos(a) * v + Math.sin(a) * 4, R(0.5, 6), Math.sin(a) * v - Math.cos(a) * 4, w.shed.life * R(0.7, 1.5), w.shed.size * R(0.8, 1.6), L[3] * b, L[4] * b, L[5] * b, Math.max(w.shed.grav, 3), 0.9);
  }
  for (let i = FX.n(16); i > 0; i--) {
    const a = R(TAU), v = R(3, 8), g = 0.2 + 0.1 * R();
    FX.soft.spawn(s.x + Math.cos(a), s.y + R(0.2, 1.4), s.z + Math.sin(a), Math.cos(a) * v, R(0.4, 2), Math.sin(a) * v, R(0.7, 1.3), R(0.8, 1.5), L[3] * g * 0.6, L[4] * g * 0.6, L[5] * g * 0.6, 0, 2);
  }
  Sound.at('maelstrom_burst', s.x, s.z, 1);
  const dx = s.x - h.x, dz = s.z - h.z, d = Math.hypot(dx, dz) || 1;
  VFX.punch(dx / d, dz / d, 10); Clock.hitstop(hits ? 0.08 : 0.035);
}

/** The cut: the column round the hero is thrown forward and stands up. */
function loose(h: Hero): void {
  const s = storm;
  if (!s || s.phase !== 'wind') return;
  const dx = Math.sin(h.yaw), dz = Math.cos(h.yaw);
  const far = clamp(Math.hypot(h.tx - h.x, h.tz - h.z), AIM_NEAR, AIM_FAR);
  s.phase = 'walk'; s.t = 0; s.hx = dx; s.hz = dz; s.ax = h.x + dx * far; s.az = h.z + dz * far;
  const g = floor(h, h.x + dx * 1.2, h.z + dz * 1.2);
  if (g !== null && Math.abs(g - h.y) < 1.2) { s.x = h.x + dx * 1.2; s.z = h.z + dz * 1.2; s.y = g; }
  s.markX = s.x; s.markZ = s.z;
  Sound.at('maelstrom_roar', s.x, s.z, 1);
  h.flare = 9;
  crescent(h, 1.2, h.yaw, 2.6, 1.5, 1, 0.5, 1.2);
  VFX.flash(s.x, s.y + 1.6, s.z, s.look[3] / 1.5, s.look[4] / 1.5, s.look[5] / 1.5, 55, 13, 0.45, { glow: 4 });
  s.blaze = 0.8;
  VFX.punch(dx, dz, 6);
  ripple(h.x + dx * 0.6, h.y, h.z + dz * 0.6, 1.1, 0.9, s.look[3] * 0.4, s.look[4] * 0.4, s.look[5] * 0.4);
  Land.push(h.x, h.z, 6, 1.4, 0.6); Land.shatter(s.x, s.z, 1.3, 0.45);
  Rubble.burst(s.x, s.y + 0.3, s.z, 6, { speed: 6.5, up: 0.6, size: 0.16, heat: WEARS[s.biome].heat, dirX: dx, dirZ: dz, spread: 1.1, life: 5 });
  // the cut's own wind: dust and light thrown out flat ahead of the blade
  for (let i = FX.n(22); i > 0; i--) {
    const a = h.yaw + RS(1.25), v = R(6, 13), b = R(0.6, 1.5);
    FX.add.spawn(h.x + Math.sin(a) * 0.9, h.y + R(0.7, 1.4), h.z + Math.cos(a) * 0.9, Math.sin(a) * v, R(-0.3, 1.6), Math.cos(a) * v, R(0.2, 0.5), R(0.03, 0.06), s.look[3] * b, s.look[4] * b, s.look[5] * b, 2, 1.4);
  }
  FX.dust(h.x + dx, h.y, h.z + dz, 1.3, dx, dz);
}

export const maelstrom: Ability = {
  id: 'maelstrom', name: 'Maelstrom', blurb: 'A cyclone that walks ahead, tearing up whatever the land is made of and wearing it.', hue: '#dfe8f6',
  clip: WHIRL, dur: DUR, cd: 8, cancel: RELEASE + 0.16, turn: 0,
  start: (h) => {
    h.yaw = h.aimYaw;
    storm = gather(h);
    Sound.at('maelstrom_spin', h.x, h.z, 1);
    FX.dust(h.x, h.y, h.z, 0.9);
  },
  tick: (h, t, dt) => {
    h.zoom = damp(h.zoom, 1.15, 4.5, dt);
    if (t >= RELEASE) { h.spin = 0; h.lift = 0; return; }
    // two whole turns, quickening, so that the body comes round square for the cut; lifted a little off its feet in the middle of them
    const u = t / RELEASE;
    h.spin = TAU * 2 * (0.3 * u + 0.7 * u * u);
    h.lift = 0.4 * Math.pow(Math.sin(PI * sat(t / (RELEASE - 0.05))), 0.7);
    h.flare = Math.max(h.flare, 2 + 4 * u);
    for (const [at, up] of WAKES) if (t >= at && t - dt < at) crescent(h, up, h.yaw + h.spin, 1.9, 1.35, 1, 0.26, 0.7);
    // the blade's point leaves its light on the air
    h.at('blade', _tip, 0, 0, 1);
    const g = h.kind.glow;
    for (let i = FX.n(3); i > 0; i--) FX.add.spawn(_tip.x + RS(0.05), _tip.y + RS(0.05), _tip.z + RS(0.05), RS(0.6), R(0.2, 1.4), RS(0.6), R(0.15, 0.35), R(0.03, 0.06), g[0] * 2.4, g[1] * 2.4, g[2] * 2.4, -1, 2);
  },
  beats: [{ t: RELEASE, fn: loose }],
  // broken off before the cut, the column round the hero simply falls apart (the cyclone watches for it); the turn
  // the body was in is left to ease out the short way
  end: (h) => { h.spin = angNorm(h.spin); },
};

