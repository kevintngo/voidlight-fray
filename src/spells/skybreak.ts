// Skybreak: the hero leaves the ground with a kick and a ring of fire, turns over at the top of the leap, throws
// lances of fire down round the spot aimed at, and comes down on it blade first.
// It is staged for an eye behind and above him. The spot is marked on the ground from the moment he coils, and while
// he is in the air the camera is held back from that spot (see `tick`), so the picture is the ground about to be
// struck with the hero hung over it: the wait is a threat that can be watched. The fall is a streak down the picture
// to the mark. The blow is shaped, and never fills the screen: an instant of light, a crown of fire standing round
// him with its near side kept low so that he is seen in the middle of it, a ring of fire and thrown rock running out
// along the ground, and a pit left glowing.
// The shaders are in skybreak-glsl.ts; the sparks, molten drops and clods it shares with Faultline are in skybreak-pyro.ts.
import { Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { HPI, PI, R, RS, TAU, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import { CAM, camera } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { Land } from '../world/land';
import { CRATER, CROWN, DOME, LANCE, MARK, RING, TRAIL, WINGS } from './skybreak-glsl';
import { clods, molten, sparks, standable } from './skybreak-pyro';

VFX.volume('skycrown', CROWN, { steps: 20, pool: 2, order: 11 });
VFX.volume('skyspit', CROWN, { steps: 10, pool: 7, order: 11 });
VFX.volume('skyring', RING, { steps: 12, pool: 3, order: 10 });
VFX.make('skydome', DOME, 2, 13);
VFX.decal('skycrater', CRATER, { pool: 9, order: 1 });
VFX.decal('skymark', MARK, { pool: 2, order: 2 });
VFX.volume('skytrail', TRAIL, { steps: 18, pool: 3, order: 10 });
VFX.volume('skylance', LANCE, { steps: 16, pool: 8, order: 12 });
VFX.volume('skywings', WINGS, { steps: 14, pool: 2, order: 12 });

/** The beats of the cast (seconds): off the ground, the top of the leap, the first lance, the drop, the blow. */
const T_LAUNCH = 0.26, T_APEX = 0.64, T_FIRE = 0.98, FIRE_GAP = 0.065, T_DIVE = 1.42, T_HIT = 1.66, DUR = 2.6;
/** How high the leap goes, how far it can carry, how many lances, and how much of the way the leap itself covers. */
const HIGH = 12, REACH = 11, LANCES = 6, CARRIED = 0.42;
/** How far the blow reaches (m), and how far back from the mark the camera is held while the hero is over it (m). */
const BLAST = 6.6, BACK = 9;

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
  /** the mark on the ground where the blow will fall */
  mark: Fx | null;
  /** how far back from the mark the camera has room to be held (m), and when that was last asked */
  room: number; asked: number;
  down: boolean;
}
let leap: Leap | null = null;
const _tip = new Vector3(), _cam = { x: 0, z: 0 };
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
  const L: Leap = leap = { x0: h.x, y0: h.y, z0: h.z, lx, lz, ly: h.groundAt(lx, lz), ax: h.x, ay: h.y + HIGH, az: h.z, marks: [], mark: null, room: BACK, asked: 0, down: false };
  // dust drawn in along the ground to the coil
  const n = FX.n(22);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), rr = R(1.8, 3.6), v = rr / 0.26;
    FX.soft.spawn(h.x + Math.cos(a) * rr, h.y + R(0.05, 0.3), h.z + Math.sin(a) * rr, -Math.cos(a) * v, R(0.2), -Math.sin(a) * v, 0.3, R(0.4, 0.8), 0.09, 0.085, 0.08, 0, 0.6);
    FX.add.spawn(h.x + Math.cos(a) * rr * 0.7, h.y + R(0.1, 0.9), h.z + Math.sin(a) * rr * 0.7, -Math.cos(a) * v * 0.6, R(0.5, 2), -Math.sin(a) * v * 0.6, 0.26, R(0.025, 0.05), 6, 2.4, 0.6, 0, 0);
  }

  // the mark: laid as he coils, closing on its middle until the blow. Motes climb out of the marked ground, more of
  // them and faster as the blow nears, so that the mark has some height to it and is not only a figure on the floor.
  const half = BLAST * 1.12, m = L.mark = VFX.spawn('skymark', lx, L.ly, lz, 0, half, 2.4, half, T_HIT + 0.3);
  let acc = 0;
  m.tick = (q, dt) => {
    const k = sat(q.age / T_HIT);
    q.u.uK.value.set(k, BLAST, sat(q.age / 0.2) * (1 - sat((q.age - T_HIT) / 0.2)), q.age);
    q.u.uK2.value.x = half;
    if (q.age > T_HIT - 0.06) return;
    acc += dt * FX.part * (12 + 70 * k * k);
    while (acc > 1) {
      acc--;
      const a = R(TAU), rr = BLAST * Math.sqrt(R()) * (1 - 0.45 * k);
      FX.add.spawn(lx + Math.cos(a) * rr, L.ly + R(0.05, 0.3), lz + Math.sin(a) * rr, 0, R(1.2, 3) * (1 + 1.4 * k), 0, R(0.5, 1), R(0.03, 0.06), 7, 4.6, 1.5, 0, 0.3);
    }
  };
  m.tick(m, 0);
  VFX.flash(lx, L.ly + 0.7, lz, 1, 0.74, 0.34, 22, 10, T_HIT + 0.03, { rise: T_HIT, pow: 0.25, glow: 1.5 });
}

/** Fire running out along the ground from (x, y, z): from `r0` to `r1` metres, `tall` at its lip, gone in `life` seconds. */
function ring(x: number, y: number, z: number, r0: number, r1: number, tall: number, life: number, gain: number): Fx {
  const hx = r1 * 1.1 + 0.6, hy = tall * 0.9, f = VFX.spawn('skyring', x, y + hy - 0.05, z, 0, hx, hy, hx, life);
  f.tick = (q) => {
    const k = q.age / q.life, out = 1 - Math.pow(1 - k, 2.4);
    q.u.uK.value.set(r0 + (r1 - r0) * out, tall * (1 - 0.5 * k), gain * sat(q.age / 0.03) * (1 - k * k), 0.8 + 0.2 * r1 * k);
    q.u.uK2.value.set(hx, hy, hx, 0);
  };
  f.tick(f, 0);
  return f;
}

/** Off the ground: a kick of light and a ring of fire along the floor. Nothing is left standing between the eye and the ground the leap is aimed at. */
function launch(h: Hero): void {
  const L = leap;
  if (!L) return;
  const x = L.x0, y = L.y0, z = L.z0;
  Sound.at('skybreak_launch', x, z);
  Clock.hitstop(0.04); VFX.punch(1, 1, 7.5);
  VFX.flash(x, y + 0.6, z, 1, 0.8, 0.5, 60, 12, 0.32, { pow: 2.2, glow: 3 });
  VFX.flare(x, y + 0.35, z, 4.5, 1, 0.82, 0.5, 0.2, CAM.right.x, CAM.right.z, 1.2);
  ring(x, y, z, 0.8, 3.8, 0.75, 0.42, 0.5);
  Land.shatter(x, z, 1.8, 0.6); Land.burn(x, z, 1.5, 0.5, 0.6); Land.push(x, z, 6, 1);
  Rubble.burst(x, y, z, 7, { speed: 6.5, up: 0.8, size: 0.16, heat: 0.4 });
  FX.dustRing(x, y, z, 1.2, 5, 0.8);
  sparks(x, y + 0.1, z, 60, 12, 0.7); clods(x, y, z, 18, 9, 0.7);
  scar(x, y, z, 1.05, 0.9, 9);
  // the streak under the leap: its head is the hero until the top, and its tail comes up after him. It is fire and
  // no smoke, and it is gone before he has turned over.
  const W = 0.8, tr = VFX.spawn('skytrail', x, y, z, 0, W, W, 1, 0.95);
  let hx = x, hy = y + 0.3, hz = z, rising = true;
  tr.tick = (q) => {
    if (rising) { hx = h.x; hy = h.y + h.lift + 0.25; hz = h.z; rising = leap === L && h.state === 'cast' && h.st < T_APEX + 0.03; }
    const len = Math.hypot(hx - x, hy - y, hz - z) + 0.01, t = q.age;
    VFX.span(q, x, y, z, hx, hy, hz, W, W);
    q.u.uK.value.set(len, len, Math.max(0, t - 0.3) * 26, 1.8 * (1 - sat((t - 0.4) / 0.5)));
    q.u.uK2.value.set(W, 0.2, 2.5, t * 34);
  };
  tr.tick(tr, 0);
  const fl = VFX.flash(x, y + 1, z, 1, 0.7, 0.36, 30, 10, 0.75, { pow: 1.2, glow: 3 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift; f.src.z = h.z; };
}

/** The top of the leap: wings of fire thrown open behind the shoulders for as long as the hero hangs there, and the line of the fall drawn before it is taken. */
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
  // a thread from the hero to the middle of the mark, brightening until he lets go: where he is going, and that he is
  const LW = 0.3, line = VFX.spawn('skylance', h.x, h.y + h.lift, h.z, 0, LW, LW, 1, hold + 0.04);
  line.tick = (q) => {
    if (leap !== L || L.down) { VFX.kill(q); return; }
    const ax = h.x, ay = h.y + h.lift + 0.5, az = h.z, len = Math.hypot(L.lx - ax, L.ly - ay, L.lz - az);
    VFX.span(q, ax, ay, az, L.lx, L.ly, L.lz, LW, LW);
    q.u.uK.value.set(len, len, 0, 0.08 + 0.2 * sq(sat(q.age / hold)));
    q.u.uK2.value.x = LW;
  };
  line.tick(line, 0);
  const fl = VFX.flash(h.x, h.y + h.lift + 1, h.z, 1, 0.7, 0.3, 34, 16, hold + 0.3, { rise: 0.12, pow: 0.8, glow: 5 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift + 1; f.src.z = h.z; };
  h.flare = 8;
}

/** Where a lance lands: a spit of fire thrown up out of the spot, as tall as a man and gone in a moment. */
function spit(x: number, y: number, z: number): void {
  const tall = R(2.3, 3.1), hx = 2, f = VFX.spawn('skyspit', x, y + tall / 2 - 0.05, z, 0, hx, tall / 2, hx, 0.42);
  f.u.uCa.value.set(1, 0, 0); f.u.uCb.value.set(0.3, 0, 0);
  f.tick = (q) => {
    const k = q.age / q.life;
    q.u.uK.value.set(0.25 + 0.5 * k, tall, 0.3 + 0.7 * (1 - Math.exp(-q.age * 26)), sat((k - 0.3) / 0.7));
    q.u.uK2.value.set(hx, tall / 2, hx, 0.5);
  };
  f.tick(f, 0);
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
      spit(m.x, m.y, m.z);
      scar(m.x, m.y, m.z, 0.62, 0.85, 8);
      Sound.at('blast', m.x, m.z, 0.55, R(0.95, 1.2));
      Foes.circle(m.x, m.y, m.z, 1.9, { dmg: 36, harm: 'fire', push: 3.5, burn: 1.6 }, 0.4);
      Land.burn(m.x, m.z, 1.5, 0.85, 0.7);
      Rubble.burst(m.x, m.y, m.z, 3, { speed: 5, up: 0.8, size: 0.14, heat: 0.7 });
      FX.dust(m.x, m.y, m.z, 0.8);
      // (the stage has six lights and the blow will want three of them: every other lance has one)
      if (i % 2 === 0) VFX.flash(m.x, m.y + 0.5, m.z, 1, 0.72, 0.32, 30, 8.5, 0.3, { pow: 2.2, glow: 2 });
      VFX.punch(m.x - h.x, m.z - h.z, 3.2);
      sparks(m.x, m.y + 0.1, m.z, 34, 11, 0.6); clods(m.x, m.y, m.z, 9, 7, 0.7);
    }
  };
  f.tick(f, 0);
  Sound.at('skybreak_fire', h.x, h.z, 0.9, 0.92 + 0.045 * i);
  h.flare = 11;
  for (let k = 0; k < 6; k++) FX.add.spawn(ax + RS(0.1), ay + RS(0.1), az + RS(0.1), RS(3), R(1, 4), RS(3), R(0.2, 0.45), R(0.03, 0.06), 8, 4, 1.2, 6, 1);
}

/** The drop begins: the fall leaves a streak down the sky to the mark, white at its head, and what is left of it after the blow runs down into the ground. */
function dive(h: Hero): void {
  const L = leap;
  if (!L) return;
  Sound.at('skybreak_dive', h.x, h.z);
  L.ax = h.x; L.ay = h.y + h.lift + 0.9; L.az = h.z;
  const W = 1.2, st = VFX.spawn('skytrail', L.ax, L.ay, L.az, 0, W, W, 1, T_HIT - T_DIVE + 0.4);
  const total = Math.hypot(L.lx - L.ax, L.ly - L.ay, L.lz - L.az) + 0.01;
  VFX.span(st, L.ax, L.ay, L.az, L.lx, L.ly, L.lz, W, W);
  let head = 0, done = -1;
  st.tick = (q) => {
    if (done < 0) { head = Math.min(total, Math.hypot(h.x - L.ax, h.y + h.lift + 0.9 - L.ay, h.z - L.az) + 1.2); if (L.down || leap !== L) done = q.age; }
    const after = done < 0 ? 0 : q.age - done;
    q.u.uK.value.set(total, done < 0 ? head : total, after * 40, 2.1 * (1 - sat(after / 0.28)));
    q.u.uK2.value.set(W, 0.3, 9, q.age * 40);
  };
  st.tick(st, 0);
  const fl = VFX.flash(h.x, h.y + h.lift, h.z, 1, 0.74, 0.4, 42, 14, T_HIT - T_DIVE + 0.1, { pow: 0.6, glow: 4 });
  fl.tick = (f) => { f.src.x = h.x; f.src.y = h.y + h.lift + 0.5; f.src.z = h.z; };
}

/** A pit of broken plates with the heat in its cracks, and soot round it: what a blow from the sky leaves on the ground. */
function scar(x: number, y: number, z: number, pit: number, heat: number, life: number): Fx {
  const half = pit * 3.5, f = VFX.spawn('skycrater', x, y, z, R(TAU), half, 2.4, half, life);
  f.tick = (q) => {
    const t = q.age;
    q.u.uK.value.set(t, pit, heat * (2.2 * Math.exp(-t * 8) + 0.68 * Math.exp(-t * 0.34)) * (1 - sat((t - 8) / 6)), 1 - sat((t - q.life + 3.5) / 3.5));
    q.u.uK2.value.x = half;
  };
  f.tick(f, 0);
  return f;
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
  // the way to the eye over the ground: what is thrown up on that side is kept low, so the hero is seen in the middle
  const el = Math.hypot(camera.position.x - x, camera.position.z - z) || 1, ex = (camera.position.x - x) / el, ez = (camera.position.z - z) / el;
  Sound.at('skybreak_impact', x, z);
  Clock.hitstop(0.14); VFX.punch(dx + 0.6, dz + 0.6, 17);
  h.flare = 14;

  if (Foes.circle(x, y, z, BLAST, { dmg: 185, harm: 'force', push: 19 }, 0.5)) Sound.at('mech_hit_heavy', x, z, 1, 0.9);
  Foes.circle(x, y, z, 3.6, { dmg: 60, harm: 'fire', burn: 3.4 }, 0.3);

  // the ground: broken, burnt and left hot; rock thrown up out of the pit and more of it flat out along the ground;
  // and two rings of crust levered up round the pit, the second a beat after the first, as the blow goes out
  Land.shatter(x, z, 5, 1); Land.burn(x, z, 4.4, 1, 0); Land.heat(x, z, 2.9, 0.85); Land.push(x, z, 10, 1);
  Rubble.burst(x, y, z, 22, { speed: 11, up: 0.68, size: 0.3, heat: 0.85, life: 9 });
  Rubble.burst(x, y, z, 18, { speed: 17, up: 0.2, size: 0.22, heat: 0.6, life: 7 });
  FX.dust(x, y, z, 3); FX.dustRing(x, y, z, 2.6, 7, 1.5);
  // (each is hinged on the side toward the blow and lifts its outer edge: petals opened away from him, not a tent over him)
  const s0 = R(TAU);
  for (let i = 0; i < 7; i++) {
    const a = s0 + (i / 7) * TAU + RS(0.2), rr = R(1.9, 2.4), c = Math.cos(a), s = Math.sin(a), seen = 1 - 0.55 * Math.max(0, c * ex + s * ez), fang = i % 2 === 1;
    Rubble.slab(x + c * rr, z + s * rr, Math.atan2(-c, -s) + RS(0.25), fang ? R(1.1, 1.5) : R(1.5, 2.3), (fang ? R(2.6, 3.4) : R(1.7, 2.5)) * seen, R(0.34, 0.55), fang ? R(1, 1.25) : R(0.7, 1.05), { rise: 0.13, delay: R(0.04), life: R(8, 11), heat: 0.55, spike: fang });
  }
  for (let i = 0; i < 9; i++) {
    const a = s0 + (i / 9) * TAU + RS(0.25), rr = R(4.4, 5.2), c = Math.cos(a), s = Math.sin(a);
    Rubble.slab(x + c * rr, z + s * rr, Math.atan2(-c, -s) + RS(0.3), R(1.2, 2), R(0.9, 1.5), R(0.25, 0.4), R(0.4, 0.8), { rise: 0.14, delay: R(0.09, 0.15), life: R(6, 9), heat: 0.5 });
  }

  // the crown: up in a few frames, standing a quarter of a second, then let go of the ground and torn away
  const CH = 7, CR = 2.3, FLARE = 0.16, chx = CR + 0.9 + FLARE * CH * 1.5 + 1.2, crown = VFX.spawn('skycrown', x, y + CH / 2 - 0.05, z, 0, chx, CH / 2, chx, 0.72);
  crown.u.uCa.value.set(ex, ez, 0.8); crown.u.uCb.value.set(FLARE, 0, 0);
  crown.tick = (q) => {
    const t = q.age;
    // (the blow stops the clock for a moment: it is already part of the way up in that held frame)
    q.u.uK.value.set(CR + 0.9 * (1 - Math.exp(-t * 5)), CH, 0.35 + 0.65 * (1 - Math.exp(-t * 22)), sat((t - 0.28) / 0.44));
    q.u.uK2.value.set(chx, CH / 2, chx, 0.5 * (1 - 0.3 * sat((t - 0.3) / 0.42)));
  };
  crown.tick(crown, 0);
  // the ring along the ground, and the shock in the air over it: a shell of wrung air racing out
  ring(x, y, z, 2, 9.5, 1.15, 0.55, 0.55);
  const dome = VFX.spawn('skydome', x, y, z, 0, 15, 15, 15, 0.44);
  dome.u.uCa.value.set(x, y, z);
  dome.tick = (q) => {
    const k = q.age / q.life, rad = 1.2 + 11.5 * (1 - Math.pow(1 - k, 2.2));
    VFX.place(q, x, y + rad * 0.5, z, 0, rad + 0.5, rad * 0.5 + 0.5, rad + 0.5);
    q.u.uK.value.set(rad, 0.35 + 1.1 * k, 0.06 * (1 - k) * (1 - k), 0.3 * (1 - k) * sat(k / 0.08));
  };
  dome.tick(dome, 0);
  // the pit, and what climbs out of it while it cools: embers, and a little smoke thin enough to be lit through
  const pit = scar(x, y, z, 2.7, 1.45, 17), cool = pit.tick!;
  let pop = 0;
  pit.tick = (q, dt) => {
    cool(q, dt);
    if (q.age > 4 || (pop -= dt) > 0) return;
    pop = R(0.03, 0.09) * (1 + q.age);
    const a = R(TAU), rr = 2.9 * Math.sqrt(R());
    FX.add.spawn(x + Math.cos(a) * rr, y + R(0.1, 0.5), z + Math.sin(a) * rr, RS(0.4), R(0.8, 2.4), RS(0.4), R(1.1, 2.4), R(0.03, 0.06), 7, 3.4, 0.7, -0.7, 0.5, -1000, 0.5);
    if (R() < 0.3 && q.age < 2.6) FX.soft.spawn(x + Math.cos(a) * rr, y + R(0.3, 0.9), z + Math.sin(a) * rr, RS(0.3), R(0.6, 1.3), RS(0.3), R(1.5, 2.6), R(0.9, 1.6), 0.24, 0.13, 0.05, -0.1, 0.5, -1000, 0.62);
  };

  // light: the instant itself (short, and not so strong that the picture goes white), the crown while it stands, and the pit under it
  VFX.flash(x, y + 1.6, z, 1, 0.9, 0.7, 130, 24, 0.28, { pow: 2.4, glow: 5 });
  VFX.flare(x, y + 0.9, z, 12, 1, 0.86, 0.6, 0.24, CAM.right.x, CAM.right.z, 2);
  VFX.flash(x, y + 2.4, z, 1, 0.68, 0.28, 56, 19, 1.1, { pow: 1.5, glow: 5 });
  VFX.flash(x, y + 0.5, z, 1, 0.34, 0.07, 13, 9, 6.5, { rise: 0.6, pow: 1.4, glow: 1.5 });
  VFX.haze(x, y + 1.2, z, 3.2, 0.7, 1.6); VFX.haze(x, y + 0.4, z, 2.6, 0.5, 7);

  sparks(x, y + 0.2, z, 150, 19, 0.5, 0.6); sparks(x, y + 0.2, z, 70, 26, 0.12, 0.8);
  molten(x, y + 0.2, z, 60, 15, 0.42);
  clods(x, y + 0.1, z, 70, 15, 0.62); clods(x, y + 0.1, z, 40, 20, 0.25);
  // a breath of dust out along the ground, well past the fire
  const n = FX.n(36);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), v = R(7, 16);
    FX.soft.spawn(x + Math.cos(a) * 1.5, y + R(0.1, 0.5), z + Math.sin(a) * 1.5, Math.cos(a) * v, R(0.3, 1.2), Math.sin(a) * v, R(0.7, 1.4), R(0.8, 1.6), 0.1, 0.09, 0.08, 0, 2.6, -1000, 0.3);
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
    h.zoom = t < T_HIT + 0.45 ? 1.7 : 1.15;
    if (t < T_LAUNCH) { h.flare = Math.max(h.flare, 7 * t / T_LAUNCH); return; }
    h.safe = t < T_HIT + 0.3;
    const up = sat((t - T_LAUNCH) / (T_APEX - T_LAUNCH)), fall = sat((t - T_DIVE) / (T_HIT - T_DIVE));
    // The camera. Left to follow the hero it climbs with him and shows sky. So while he is up it is held on a place
    // that slides from him to the mark, and drawn back from that place the way it is looking: the mark and the whole
    // reach of the blow lie in the lower part of the picture, and he hangs over them in the upper part. It stays
    // back, a little less far, as he falls and while the crown stands, so that the blow is seen whole; and then it
    // closes on him.
    const to = io((t - T_LAUNCH) / (T_APEX - T_LAUNCH + 0.12));
    // (Back only over open ground. The eye is far up while he is, and the camera's own care not to stand behind a
    // rock is for things no taller than it usually has to look over: so the ground is asked here, from the mark back
    // to where the eye would stand. Where something stands on it (he could not, yet there is ground), the eye stays
    // this side of it, and gives up its long arm as well if that is still not enough. A thing thinner than two steps
    // is looked past; room is given up at once and taken back at leisure.)
    let clear = BACK + CAM.arm + 2, shut = 0;
    for (let i = 1; i < BACK + CAM.arm + 2; i++) {
      const x = L.lx - CAM.fx * i, z = L.lz - CAM.fz * i;
      shut = h.floorAt(x, z) !== null && !standable(h, x, z) ? shut + 1 : 0;
      if (shut >= 2) { clear = i - 2; break; }
    }
    L.room = Math.min(Math.max(0, clear - CAM.arm), L.room + (t - L.asked) * 8); L.asked = t;
    h.zoom = 1 + (h.zoom - 1) * sat((clear - 4) / 5);
    const back = Math.min(L.room, BACK * (t < T_DIVE ? to : t < T_HIT ? 1 - 0.45 * io(fall) : 0.55 * (1 - io((t - T_HIT - 0.3) / 0.55))));
    if (t < T_HIT + 0.86) { _cam.x = lerp(h.x, L.lx, to) - CAM.fx * back; _cam.z = lerp(h.z, L.lz, to) - CAM.fz * back; h.camAt = _cam; } else h.camAt = null;
    // a turn about its own length on the way up; over backward at the top, to hang head down along the line of the
    // fall; and round the rest of the way as the ground arrives, to land on its feet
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
    // cut short in the air (nothing lets it be, but if it is): nothing more is let go, the mark of a blow that will
    // not come goes out, and the hero is put back on ground
    if (!L || L.down) return;
    if (L.mark) VFX.kill(L.mark);
    if (!h.warp(h.x, h.z)) h.warp(L.x0, L.z0);
  },
};
