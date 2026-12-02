// Skybreak: the hero leaves the ground on a column of fire, turns over at the top of the leap, throws lances of fire
// down round the spot aimed at, and comes down on it blade first. The ground is broken where the leap began and
// broken worse where it ends; what goes up from there is a fireball that rolls over into a column of smoke.
// The shaders are in skybreak-glsl.ts; the fire, dust and cinders it shares with Faultline are in skybreak-pyro.ts.
import { Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import { CAM } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { Land } from '../world/land';
import { BALL, CRATER, DOME, LANCE, TRAIL, WINGS } from './skybreak-glsl';
import { cinders, clods, dustBurst, fireball, molten, smokePuffs, sparks, standable } from './skybreak-pyro';

VFX.volume('skyball', BALL, { steps: 46, pool: 2, order: 11 });
VFX.volume('skyburst', BALL, { steps: 16, pool: 7, order: 11 });
VFX.make('skydome', DOME, 2, 13);
VFX.decal('skycrater', CRATER, { pool: 9, order: 1 });
VFX.volume('skytrail', TRAIL, { steps: 22, pool: 3, order: 10 });
VFX.volume('skylance', LANCE, { steps: 16, pool: 8, order: 12 });
VFX.volume('skywings', WINGS, { steps: 14, pool: 2, order: 12 });

/** The beats of the cast (seconds): off the ground, the top of the leap, the first lance, the drop, the blow. */
const T_LAUNCH = 0.26, T_APEX = 0.64, T_FIRE = 0.98, FIRE_GAP = 0.065, T_DIVE = 1.42, T_HIT = 1.66, DUR = 2.6;
/** How high the leap goes, how far it can carry, how many lances, and how much of the way the leap itself covers. */
const HIGH = 12, REACH = 11, LANCES = 6, CARRIED = 0.42;

// The body. The leap, the turn in the air and the fall are driven in tick(); the clip is what the limbs do meanwhile.
const CLIP = clip([
  // the coil: down over the left foot, the blade drawn back low behind, the free hand to the ground
  { t: 0.2, e: 'out', p: { torX: 0.62, torY: -0.25, headX: -0.35, aRx: 0.95, aRy: 0, aRz: 0.2, fRx: -0.35, blX: 1.9, blY: 0, aLx: -0.55, aLz: -0.25, fLx: -0.35, ...legs(0.44, 0.24, -0.3) } },
  { t: 0.26, e: 'in', p: { torX: 0.7, ...legs(0.5, 0.24, -0.3) } },
  // gone: the whole body one line behind the point of the blade
  { t: 0.33, e: 'snap', p: { hipY: 0, torX: -0.16, torY: 0, headX: -0.4, aRx: -2.95, aRz: 0.05, fRx: -0.08, blX: HPI - 0.05, aLx: 0.45, aLz: 0.12, fLx: -0.15, lLx: 0.12, lLz: 0, sLx: 0.1, lRx: 0.2, lRz: 0, sRx: 0.15, flat: 0 } },
  // rising: one knee comes up, the free arm out
  { t: 0.58, e: 'io', p: { torX: -0.1, aRx: -2.8, lLx: -1.0, sLx: 1.5, lRx: 0.28, sRx: 0.2, aLx: -0.3, aLz: 0.7, fLx: -0.5 } },
  // the turn at the top: tucked tight, the blade held in to the chest
  { t: 0.78, e: 'io', p: { torX: 0.55, headX: 0.3, aRx: -1.1, fRx: -1.9, blX: 0.9, aLx: -1.0, aLz: 0, fLx: -1.9, lLx: -1.75, sLx: 2.1, lRx: -1.6, sRx: 2.0 } },
  // opened head down over the mark: the blade thrust at the ground, the free arm and the legs flung wide
  { t: 0.96, e: 'out', p: { torX: -0.22, headX: -0.45, aRx: -2.85, aRz: 0, fRx: -0.1, blX: HPI, aLx: -0.4, aLz: 1.0, fLx: -0.3, lLx: 0.35, lLz: 0.3, sLx: 0.5, lRx: -0.5, lRz: 0.2, sRx: 1.2 } },
  // each lance kicks the arm back a little
  { t: 1.08, e: 'io', p: { aRx: -2.55, fRx: -0.35, torX: -0.3 } },
  { t: 1.2, e: 'io', p: { aRx: -2.9, fRx: -0.08, torX: -0.2 } },
  { t: 1.36, e: 'io', p: { aRx: -2.6, fRx: -0.3, torX: -0.3 } },
  // the drop: both hands on the hilt, the body a spear
  { t: 1.46, e: 'out', p: { torX: -0.08, headX: -0.3, aRx: -2.98, aRz: -0.12, fRx: -0.06, blX: HPI, aLx: -2.9, aLz: -0.22, fLx: -0.3, lLx: 0.12, lLz: 0.05, sLx: 0.12, lRx: 0.2, lRz: 0.05, sRx: 0.3 } },
  // down: on one knee and one fist, the blade driven in
  { t: 1.67, e: 'in3', p: { torX: 0.64, torY: 0.1, headX: 0.42, aRx: -1.0, aRz: 0.22, fRx: -0.6, blX: 2.75, aLx: -0.75, aLz: -0.45, fLx: -0.25, ...legs(0.52, 0.36, -0.5, { sL: 0.1, sR: 0.05 }) } },
  { t: 1.76, e: 'back', p: { torX: 0.56, ...legs(0.46, 0.36, -0.5, { sL: 0.1, sR: 0.05 }) } },
  // held there while the fire goes up; then the head comes up, and the rest after it
  { t: 2.14, e: 'io', p: { torX: 0.6, headX: 0.3, ...legs(0.5, 0.36, -0.5, { sL: 0.1, sR: 0.05 }) } },
  { t: 2.3, e: 'io', p: { torX: 0.4, headX: -0.25, aRx: -0.7, blX: 2.2, ...legs(0.36, 0.34, -0.44) } },
  { t: DUR, e: 'io', p: { torX: 0.06, torY: 0, headX: 0, ...CARRY, aLx: 0.02, aLz: 0, fLx: -0.22, ...legs(0.05, 0.14, -0.12) } },
]);

interface Spot { x: number; y: number; z: number }
/** One cast: where it left the ground, where it comes down, and what it has let go so far. */
interface Leap {
  x0: number; y0: number; z0: number;
  lx: number; ly: number; lz: number;
  /** where the drop began (the hero's hips) */
  ax: number; ay: number; az: number;
  marks: Spot[];
  crater: Scar | null;
  down: boolean;
}
let leap: Leap | null = null;
const _tip = new Vector3();
const io = (u: number): number => { u = sat(u); return u * u * (3 - 2 * u); };
const sq = (v: number): number => v * v;

function begin(h: Hero): void {
  // where it will come down: the spot aimed at, no farther than the leap carries, drawn back toward the hero until
  // there is ground there to stand on (and if there is none on the way, straight back down)
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d0 = Math.hypot(dx, dz) || 1, d = Math.min(d0, REACH);
  dx /= d0; dz /= d0;
  let lx = h.x, lz = h.z;
  for (let s = d; s > 0.5; s -= 0.75) if (standable(h, h.x + dx * s, h.z + dz * s)) { lx = h.x + dx * s; lz = h.z + dz * s; break; }
  leap = { x0: h.x, y0: h.y, z0: h.z, lx, lz, ly: h.groundAt(lx, lz), ax: h.x, ay: h.y + HIGH, az: h.z, marks: [], crater: null, down: false };
  // dust drawn in along the ground to the coil
  const n = FX.n(22);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), rr = R(1.8, 3.6), v = rr / 0.26;
    FX.soft.spawn(h.x + Math.cos(a) * rr, h.y + R(0.05, 0.3), h.z + Math.sin(a) * rr, -Math.cos(a) * v, R(0.2), -Math.sin(a) * v, 0.3, R(0.4, 0.8), 0.09, 0.085, 0.08, 0, 0.6);
    FX.add.spawn(h.x + Math.cos(a) * rr * 0.7, h.y + R(0.1, 0.9), h.z + Math.sin(a) * rr * 0.7, -Math.cos(a) * v * 0.6, R(0.5, 2), -Math.sin(a) * v * 0.6, 0.26, R(0.025, 0.05), 6, 2.4, 0.6, 0, 0);
  }
}

/** Off the ground: the floor kicks, a geyser of earth goes up after the hero, and the leap rides a column of fire. */
function launch(h: Hero): void {
  const L = leap;
  if (!L) return;
  const x = L.x0, y = L.y0, z = L.z0;
  Sound.at('skybreak_launch', x, z);
  Clock.hitstop(0.04); VFX.punch(1, 1, 7.5);
  dustBurst(x, y, z, { ring: 3.6, thick: 0.6, column: 4.8, foot: 0.55, dust: 1.15, life: 1.7, warm: [6, 2.2, 0.5] });
  Land.shatter(x, z, 1.8, 0.6); Land.burn(x, z, 1.5, 0.5, 0.6); Land.push(x, z, 6, 1);
  Rubble.burst(x, y, z, 8, { speed: 6.5, up: 0.8, size: 0.16, heat: 0.4 });
  VFX.flash(x, y + 0.6, z, 1, 0.6, 0.25, 48, 11, 0.5, { pow: 2.2, glow: 3 });
  VFX.haze(x, y + 0.5, z, 2.4, 1, 1.3);
  sparks(x, y + 0.1, z, 70, 12, 0.7); clods(x, y, z, 26, 9, 0.7); smokePuffs(x, y, z, 5, 0.8, 1.6, 1.1, 0.07);
  scar(x, y, z, 1.05, 0.9, 9);
  // the exhaust: its head is the hero until the top of the leap, then it is left standing and goes to smoke
  const W = 1.5, tr = VFX.spawn('skytrail', x, y, z, 0, W, W, 1, 2.1);
  let hx = x, hy = y + 0.3, hz = z, rising = true;
  tr.tick = (q) => {
    if (rising) { hx = h.x; hy = h.y + h.lift + 0.25; hz = h.z; rising = leap === L && h.state === 'cast' && h.st < T_APEX + 0.03; }
    const len = Math.hypot(hx - x, hy - y, hz - z) + 0.01, t = q.age;
    VFX.span(q, x, y, z, hx, hy, hz, W, W);
    q.u.uK.value.set(len, len, Math.max(0, t - 0.55) * 13, 1.5 * (1 - sat((t - 0.3) / 0.45)));
    q.u.uK2.value.set(W, 0.3, 1 - sat((t - 1.2) / 0.9), t * 34);
  };
  tr.tick(tr, 0);
  const fl = VFX.flash(x, y + 1, z, 1, 0.55, 0.2, 30, 10, 0.75, { pow: 1.2, glow: 3 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift; f.src.z = h.z; };
}

/** The top of the leap: wings of fire thrown open behind the shoulders for as long as the hero hangs there. */
function hang(h: Hero): void {
  const L = leap;
  if (!L) return;
  // what the lances are for: whatever stands near the mark, and the ground in a ring about it for the rest
  const near = Foes.list.filter((f) => f.alive && Math.abs(f.y - L.ly) < 2.5 && Math.hypot(f.x - L.lx, f.z - L.lz) < 7)
    .sort((a, b) => Math.hypot(a.x - L.lx, a.z - L.lz) - Math.hypot(b.x - L.lx, b.z - L.lz));
  for (const f of near.slice(0, LANCES)) L.marks.push({ x: f.x, y: f.y, z: f.z });
  const a0 = R(TAU);
  for (let k = 0; L.marks.length < LANCES; k++) {
    const a = a0 + k * 2.4, rr = R(2.3, 4.5), x = L.lx + Math.cos(a) * rr, z = L.lz + Math.sin(a) * rr;
    L.marks.push({ x, y: Math.abs(h.groundAt(x, z) - L.ly) < 2.5 ? h.groundAt(x, z) : L.ly, z });
  }
  const yaw = Math.atan2(-CAM.right.z, CAM.right.x), SPAN = 3.9, TALL = 2.6, hold = T_DIVE - h.st;
  const w = VFX.spawn('skywings', h.x, h.y + h.lift + 1, h.z, yaw, SPAN, TALL, 0.4, hold + 0.5);
  w.tick = (q) => {
    const t = q.age, gone = sat((t - hold + 0.06) / 0.5);
    if (leap === L && !L.down) VFX.place(q, h.x, h.y + h.lift + 1.05, h.z, yaw, SPAN, TALL, 0.4);
    // thrown open past the mark and settling back, a slow beat while they are held, torn away when the hero drops
    const open = t < 0.16 ? 1.12 * io(t / 0.16) : 1 + 0.12 * Math.exp(-(t - 0.16) * 9) * Math.cos((t - 0.16) * 22) - 0.05 * Math.sin((t - 0.16) * 7);
    q.u.uK.value.set(open, 1.5 * (1 - 0.6 * gone) * (0.9 + 0.1 * Math.sin(t * 47)), gone, SPAN);
    q.u.uK2.value.x = TALL;
  };
  w.tick(w, 0);
  const fl = VFX.flash(h.x, h.y + h.lift + 1, h.z, 1, 0.55, 0.18, 34, 16, hold + 0.3, { rise: 0.12, pow: 0.8, glow: 5 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift + 1; f.src.z = h.z; };
  h.flare = 8;
}

/** A lance of fire from the point of the blade to its mark on the ground, and what it does there. */
function lance(h: Hero, i: number): void {
  const L = leap;
  if (!L || !L.marks[i]) return;
  const m = L.marks[i], W = 0.42, SPEED = 150;
  h.at('blade', _tip, 0, 0, 1.2);
  const ax = _tip.x, ay = _tip.y, az = _tip.z, len = Math.hypot(m.x - ax, m.y - ay, m.z - az);
  const f = VFX.spawn('skylance', ax, ay, az, 0, W, W, 1, 0.36);
  VFX.span(f, ax, ay, az, m.x, m.y, m.z, W, W);
  let landed = false;
  f.tick = (q) => {
    const t = q.age;
    q.u.uK.value.set(len, Math.min(len, 1 + SPEED * t), Math.max(0, t - 0.13) * 95, 1.5 * (1 - 0.7 * sat((t - 0.14) / 0.2)));
    q.u.uK2.value.x = W;
    if (!landed && 1 + SPEED * t >= len) {
      landed = true;
      fireball('skyburst', m.x, m.y, m.z, 0.36, 0.3, RS(0.5), RS(0.5));
      scar(m.x, m.y, m.z, 0.62, 0.85, 8);
      Sound.at('blast', m.x, m.z, 0.55, R(0.95, 1.2));
      Foes.circle(m.x, m.y, m.z, 1.9, { dmg: 36, harm: 'fire', push: 3.5, burn: 1.6 }, 0.4);
      Land.burn(m.x, m.z, 1.5, 0.85, 0.7);
      Rubble.burst(m.x, m.y, m.z, 3, { speed: 5, up: 0.8, size: 0.14, heat: 0.7 });
      FX.dust(m.x, m.y, m.z, 0.8);
      VFX.flash(m.x, m.y + 0.5, m.z, 1, 0.6, 0.22, 30, 8.5, 0.4, { pow: 2.2, glow: 2 });
      VFX.haze(m.x, m.y + 0.3, m.z, 1.4, 0.4, 0.8);
      VFX.punch(m.x - h.x, m.z - h.z, 3.2);
      sparks(m.x, m.y + 0.1, m.z, 34, 11, 0.6); clods(m.x, m.y, m.z, 9, 7, 0.7);
    }
  };
  f.tick(f, 0);
  Sound.at('skybreak_fire', h.x, h.z, 0.9, 0.92 + 0.045 * i);
  h.flare = 11;
  for (let k = 0; k < 6; k++) FX.add.spawn(ax + RS(0.1), ay + RS(0.1), az + RS(0.1), RS(3), R(1, 4), RS(3), R(0.2, 0.45), R(0.03, 0.06), 8, 4, 1.2, 6, 1);
}

/** The drop begins: the ground under the mark starts to light, and the fall leaves a streak down the sky. */
function dive(h: Hero): void {
  const L = leap;
  if (!L) return;
  Sound.at('skybreak_dive', h.x, h.z);
  L.ax = h.x; L.ay = h.y + h.lift + 0.9; L.az = h.z;
  L.crater = scar(L.lx, L.ly, L.lz, 2.7, 0, 17, T_HIT - T_DIVE);
  const W = 1.3, st = VFX.spawn('skytrail', L.ax, L.ay, L.az, 0, W, W, 1, T_HIT - T_DIVE + 0.85);
  const total = Math.hypot(L.lx - L.ax, L.ly - L.ay, L.lz - L.az) + 0.01;
  VFX.span(st, L.ax, L.ay, L.az, L.lx, L.ly, L.lz, W, W);
  let head = 0, done = -1;
  st.tick = (q) => {
    if (done < 0) { head = Math.min(total, Math.hypot(h.x - L.ax, h.y + h.lift + 0.9 - L.ay, h.z - L.az) + 1.2); if (L.down || leap !== L) done = q.age; }
    const after = done < 0 ? 0 : q.age - done;
    q.u.uK.value.set(total, done < 0 ? head : total, after * 16, 1.7 * (1 - sat(after / 0.4)));
    q.u.uK2.value.set(W, 0.34, 0.8 * (1 - sat((after - 0.3) / 0.5)), q.age * 40);
  };
  st.tick(st, 0);
  const fl = VFX.flash(h.x, h.y + h.lift, h.z, 1, 0.6, 0.25, 42, 14, T_HIT - T_DIVE + 0.1, { pow: 0.6, glow: 4 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift + 0.5; f.src.z = h.z; };
}

/** A mark a blow from the sky leaves on the ground; `land` is called when the blow arrives, with how hot it leaves the pit. */
interface Scar { fx: Fx; land: (heat: number) => void }
/**
 * A pit of broken plates with the heat in its cracks, and soot round it. With `warn`, it is laid that many seconds
 * before the blow, and the ground lights under it first.
 */
function scar(x: number, y: number, z: number, pit: number, heat: number, life: number, warn = 0): Scar {
  const half = pit * 3.5, f = VFX.spawn('skycrater', x, y, z, R(TAU), half, 2.4, half, life + warn);
  let t0 = warn > 0 ? -1 : 0, hot = heat;
  f.tick = (q) => {
    const t = t0 < 0 ? Math.min(q.age - warn, -0.001) : q.age - t0;
    q.u.uK.value.set(t, pit, hot * (2.2 * Math.exp(-t * 8) + 0.68 * Math.exp(-t * 0.34)) * (1 - sat((t - 8) / 6)), 1 - sat((q.age - q.life + 3.5) / 3.5));
    q.u.uK2.value.x = half;
  };
  f.tick(f, 0);
  return { fx: f, land: (ht) => { if (t0 < 0) { t0 = f.age; hot = ht; } } };
}

/** The blow. */
function impact(h: Hero): void {
  const L = leap;
  if (!L) return;
  // (the spot was tried when the leap began; if the ground has gone since, the hero comes down where the leap started)
  if (!h.warp(L.lx, L.lz) && h.warp(L.x0, L.z0)) { L.lx = L.x0; L.lz = L.z0; L.ly = h.y; }
  L.down = true; h.lift = 0;
  const x = L.lx, y = h.y, z = L.lz;
  let dx = L.lx - L.ax, dz = L.lz - L.az;
  const dl = Math.hypot(dx, dz);
  if (dl > 0.3) { dx /= dl; dz /= dl; } else { dx = Math.sin(h.yaw); dz = Math.cos(h.yaw); }
  Sound.at('skybreak_impact', x, z);
  Clock.hitstop(0.14); VFX.punch(dx + 0.6, dz + 0.6, 17);
  h.flare = 14;

  if (Foes.circle(x, y, z, 6.6, { dmg: 185, harm: 'force', push: 19 }, 0.5)) Sound.at('mech_hit_heavy', x, z, 1, 0.9);
  Foes.circle(x, y, z, 3.6, { dmg: 60, harm: 'fire', burn: 3.4 }, 0.3);

  Land.shatter(x, z, 5, 1); Land.burn(x, z, 4.4, 1, 0); Land.heat(x, z, 2.9, 0.85); Land.push(x, z, 10, 1);
  Rubble.burst(x, y, z, 26, { speed: 11, up: 0.68, size: 0.3, heat: 0.85, life: 9 });
  Rubble.burst(x, y, z, 12, { speed: 15, up: 0.28, size: 0.2, heat: 0.5, life: 7 });
  FX.dust(x, y, z, 3); FX.dustRing(x, y, z, 2.6, 7, 1.5);
  const s0 = R(TAU);
  for (let i = 0; i < 8; i++) {
    const a = s0 + (i / 8) * TAU + RS(0.2), rr = R(2.5, 3.3), c = Math.cos(a), s = Math.sin(a);
    Rubble.slab(x + c * rr, z + s * rr, Math.atan2(c, s) + RS(0.25), R(1.5, 2.5), R(1, 1.6), R(0.28, 0.46), R(0.5, 0.95), { rise: 0.13, delay: R(0.05), life: R(9, 13), heat: 0.8 });
  }

  // the fireball, and the column of smoke it becomes. It stands a little beyond the hero as the camera sees it, and
  // leans away: the hero is in front of the fire, not inside it
  const lean = R(-0.7, 0.7), wx = CAM.fwd.x * Math.cos(lean) - CAM.fwd.z * Math.sin(lean), wz = CAM.fwd.z * Math.cos(lean) + CAM.fwd.x * Math.sin(lean);
  const fx = x + CAM.fwd.x * 2.4, fz = z + CAM.fwd.z * 2.4, ball = fireball('skyball', fx, y, fz, 1, 1, wx, wz), grown = ball.tick!;
  let rain = 0.5;
  ball.tick = (q, dt) => {
    grown(q, dt);
    // what went up comes back down for a while
    rain -= dt;
    if (rain <= 0 && q.age < 3.6) { rain = 0.11; cinders(x, y, z, 5, 5.5, 7); }
  };
  // the shock: a shell of wrung air racing out, and its front over the ground (the crater's own)
  const dome = VFX.spawn('skydome', x, y, z, 0, 15, 15, 15, 0.44);
  dome.u.uCa.value.set(x, y, z);
  dome.tick = (q) => {
    const k = q.age / q.life, rad = 1.2 + 11.5 * (1 - Math.pow(1 - k, 2.2));
    VFX.place(q, x, y + rad * 0.5, z, 0, rad + 0.5, rad * 0.5 + 0.5, rad + 0.5);
    q.u.uK.value.set(rad, 0.35 + 1.1 * k, 0.06 * (1 - k) * (1 - k), 0.42 * (1 - k) * sat(k / 0.08));
  };
  dome.tick(dome, 0);
  if (L.crater && L.crater.fx.live && Math.hypot(L.crater.fx.mesh.matrix.elements[12] - x, L.crater.fx.mesh.matrix.elements[14] - z) < 0.5) L.crater.land(1.45); else scar(x, y, z, 2.7, 1.45, 17);
  dustBurst(fx, y, fz, { ring: 8.5, thick: 1.15, column: 7.5, foot: 1.15, dust: 1.25, life: 2.6, warm: [16, 5.5, 1.1] });

  // light: the instant itself, the fireball as it climbs, and the pit under it
  VFX.flash(x, y + 1.6, z, 1, 0.86, 0.62, 190, 28, 0.42, { pow: 2.6, glow: 9 });
  const glow = VFX.flash(x, y + 2, z, 1, 0.47, 0.13, 62, 19, 2.3, { pow: 1.5, glow: 5 });
  glow.tick = (f) => { f.src.y = y + 1.5 + 1.7 * (1 - Math.exp(-f.age * 3)) + 0.9 * f.age; };
  VFX.flash(x, y + 0.5, z, 1, 0.3, 0.06, 13, 9, 6.5, { rise: 0.6, pow: 1.4, glow: 1.5 });
  VFX.haze(fx, y + 1.5, fz, 3.4, 0.8, 2.6); VFX.haze(x, y + 0.4, z, 2.6, 0.5, 7);

  sparks(x, y + 0.2, z, 150, 19, 0.5, 0.6); sparks(x, y + 0.2, z, 60, 26, 0.12, 0.8);
  molten(x, y + 0.2, z, 90, 15, 0.42);
  clods(x, y + 0.1, z, 90, 15, 0.62); clods(x, y + 0.1, z, 40, 20, 0.25);
  // a breath of dust out along the ground, well past the fire
  const n = FX.n(46);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), v = R(7, 16);
    FX.soft.spawn(x + Math.cos(a) * 1.5, y + R(0.1, 0.5), z + Math.sin(a) * 1.5, Math.cos(a) * v, R(0.3, 1.6), Math.sin(a) * v, R(0.7, 1.5), R(0.8, 1.7), 0.1, 0.09, 0.08, 0, 2.6);
  }
}

export const skybreak: Ability = {
  id: 'skybreak', name: 'Skybreak', blurb: 'Leap into the sky, rain fire on the ground below, then come down on it like a meteor.', hue: '#ffb347',
  clip: CLIP, dur: DUR, cd: 6, cancel: 2.12,
  // the coil and the spring off the ground are a captured standing leap, and the landing a captured hard one; in the
  // air between, the keys above have the body (they are what points the blade at the ground)
  mocap: [
    { move: 'leap', at: (t) => (t < T_LAUNCH ? 0.5 * t / T_LAUNCH : 0.5 + 2.4 * (t - T_LAUNCH)), rootY: 0.7 },
    { move: '', from: T_LAUNCH + 0.08 },
    { move: 'hardland', from: T_HIT - 0.03, fade: 0.07, at: (t) => 0.2 + (t - T_HIT) * 1.9 },
  ],
  start: begin,
  tick: (h, t) => {
    const L = leap;
    if (!L) return;
    // the camera gives the sky room, and comes back in once the hero is down
    h.zoom = t < T_HIT + 0.3 ? 1.7 : 1.12;
    if (t < T_LAUNCH) { h.flare = Math.max(h.flare, 7 * t / T_LAUNCH); return; }
    h.safe = t < T_HIT + 0.3;
    // a turn about its own length on the way up; over backward at the top, to hang head down along the line of the
    // fall; and round the rest of the way as the ground arrives, to land on its feet
    const up = sat((t - T_LAUNCH) / (T_APEX - T_LAUNCH)), fall = sat((t - T_DIVE) / (T_HIT - T_DIVE));
    const steep = Math.atan2(HIGH, Math.hypot(L.lx - L.x0, L.lz - L.z0) * (1 - CARRIED)), hung = HPI + steep - TAU;
    h.spin = up < 1 ? TAU * io(up) : 0;
    h.pitch = t < T_HIT - 0.05 ? hung * io((t - T_APEX + 0.05) / (T_FIRE - T_APEX)) : t < T_HIT + 0.05 ? lerp(hung, -TAU, io((t - T_HIT + 0.05) / 0.1)) : 0;
    if (L.down) { h.lift = 0; return; }
    h.flare = Math.max(h.flare, 4);
    // the leap carries the hero part of the way to the mark; the fall covers the rest
    const along = t < T_DIVE ? CARRIED * (1 - sq(1 - sat((t - T_LAUNCH) / (T_DIVE - T_LAUNCH)))) : CARRIED + (1 - CARRIED) * fall * fall;
    h.x = lerp(L.x0, L.lx, along); h.z = lerp(L.z0, L.lz, along); h.y = lerp(L.y0, L.ly, along);
    h.lift = t < T_APEX ? HIGH * (1 - (1 - up) ** 3) : t < T_DIVE ? HIGH + 0.6 * Math.sin(PI * (t - T_APEX) / (T_DIVE - T_APEX)) : HIGH * (1 - Math.pow(fall, 2.2));
  },
  beats: [
    { t: T_LAUNCH, fn: launch },
    { t: T_APEX + 0.06, fn: hang },
    ...Array.from({ length: LANCES }, (_, i) => ({ t: T_FIRE + i * FIRE_GAP, fn: (h: Hero) => lance(h, i) })),
    { t: T_DIVE, fn: dive },
    { t: T_HIT, fn: impact },
  ],
  end: (h) => {
    const L = leap;
    leap = null;
    // cut short in the air (nothing lets it be, but if it is): nothing more is let go, the light gathering under a
    // blow that will not come goes out, and the hero is put back on ground
    if (!L || L.down) return;
    if (L.crater) VFX.kill(L.crater.fx);
    if (!h.warp(h.x, h.z)) h.warp(L.x0, L.z0);
  },
};
