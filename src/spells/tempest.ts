// Tempest: the knight calls a storm down on himself and it answers. A cell of cloud winds itself together over the
// square while he rises under it with the blade held up as a rod; the first bolt comes to the blade; then for three
// seconds the storm hunts, a bolt for every machine in reach and the ground between them, the current jumping from
// each one struck to those standing near it; and when it is spent it lets everything it has left go at once, and is
// torn apart. The studies behind it:
//   vfx_realistic/05 smoke plume        -> the cell: an envelope with its billows carved out, lit by what is over it
//   vfx_animated/01 charge and release  -> the bolt's path: thrown about at corners, straight between them
//   vfx_palette/09 chain lightning      -> the bolt's light: white core, violet sheath, the glow of the air; the chains
//   vfx_animated/07 EMP                 -> the pulse a strike sends over the ground, and the last one over all of it
import { Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { PI, R, RS, TAU, sat } from '../core/math';
import { FX } from '../engine/particles';
import { Foes, type Foe } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { Land } from '../world/land';
import { BOLT, CELL, CH, CR, PULSE } from './tempest-glsl';
import { ALT, REACH, rainOver } from './tempest-rain';

VFX.decal('tempest-pulse', PULSE, { pool: 6, order: 3 });
VFX.make('tempest-bolt', BOLT, 16, 13);
// the cell is drawn over its own bolts: where one is seen against the cloud it is behind the near side of it
VFX.volume('tempest-cell', CELL, { steps: 26, pool: 1, order: 15 });

/** Seconds into the cast the first bolt comes to the blade; when each bolt after it falls; when the storm lets go of all it has left; how long it takes to tear apart. */
const ANSWER = 0.5, STRIKES = [0.66, 1.0, 1.3, 1.56, 1.78, 1.98, 2.2, 2.48, 2.84, 3.24], FINALE = 3.72, TORN = 1.7;
/** How long he hangs in the air, and how high (under the height at which nothing can reach him). */
const RISE = 0.2, HANG = 1.08, DOWN = 1.3, LIFT = 0.62;

/** A bolt's make: core half-width (m), brightness, forks, seconds of leader, wander, spread of its glow (m), light at its foot; and whether it runs on to find the ground if the ground is not where it was sent. */
interface Make { w: number; k: number; forks: number; lead: number; wander: number; spread: number; foot: number; past?: boolean }
const MAIN: Make = { w: 0.042, k: 1, forks: 3, lead: 0.06, wander: 0.05, spread: 0.45, foot: 1, past: true };
const BIG: Make = { w: 0.066, k: 1.5, forks: 6, lead: 0.06, wander: 0.06, spread: 0.8, foot: 1.6, past: true };
const CHAIN: Make = { w: 0.022, k: 0.7, forks: 0, lead: 0.02, wander: 0.09, spread: 0.2, foot: 0.35 };
const PRONG: Make = { w: 0.055, k: 1.35, forks: 2, lead: 0.05, wander: 0.055, spread: 0.6, foot: 1.3, past: true };
const LICK: Make = { w: 0.018, k: 0.6, forks: 1, lead: 0.03, wander: 0.11, spread: 0.16, foot: 0.3, past: true };

/** The colour of thrown dirt where the land has not said what it is made of. */
const DIRT = [0.11, 0.107, 0.115] as const;
const _tip = new Vector3();
const io = (u: number): number => { u = sat(u); return u * u * (3 - 2 * u); };

/** A bolt from a to b; `land` is called when its leader touches. */
function bolt(ax: number, ay: number, az: number, bx: number, by: number, bz: number, m: Make, land?: () => void): Fx {
  const len = Math.hypot(bx - ax, by - ay, bz - az), room = Math.min(5.5, 0.6 + len * (m.forks > 0 ? 0.33 : 0.14) + m.spread * 2.4);
  const f = VFX.spawn('tempest-bolt', (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 0, Math.abs(bx - ax) / 2 + room, Math.abs(by - ay) / 2 + room, Math.abs(bz - az) / 2 + room, m.lead + 0.34);
  f.u.uCa.value.set(ax, ay, az); f.u.uCb.value.set(bx, by, bz);
  f.u.uK.value.set(R(100), m.w, m.k, m.forks + (m.past ? 0.5 : 0)); f.u.uK2.value.set(m.lead, m.wander, m.spread, m.foot);
  if (land) { let down = false; f.tick = (q) => { if (!down && q.age >= m.lead) { down = true; land(); } }; }
  return f;
}

/** The front that runs out over the ground from a strike: to `r` metres in `life` seconds. */
function pulse(x: number, y: number, z: number, r: number, light: number, life: number): void {
  const f = VFX.spawn('tempest-pulse', x, y, z, R(TAU), r, 2.6, r, life);
  f.tick = (q) => { const u = q.age / q.life; q.u.uK.value.set(1 - Math.exp(-u * 3.6), light * (1 - u) * (1 - u), 0.035 + 0.05 * u, 9 + 16 * u); };
  f.tick(f, 0);
}

/** Sparks thrown up off whatever a bolt has hit. */
function spray(x: number, y: number, z: number, n: number, v: number): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), up = R(0.15, 1), s = R(0.3, 1) * v;
    FX.add.spawn(x + RS(0.1), y + R(0.05, 0.2), z + RS(0.1), Math.cos(a) * s * (1.1 - up * 0.7), up * s, Math.sin(a) * s * (1.1 - up * 0.7), R(0.3, 0.85), R(0.025, 0.055), 3, 5.5, 9, 13, 1, y);
  }
}

/** The storm that is gathering or raging: whether its first bolt has come, and whether the call was broken before it did. */
interface Storm { loosed: boolean; broken: boolean; answer: (h: Hero) => void }
let storm: Storm | null = null;

function call(h: Hero): void {
  const hx = h.x, hz = h.z, gy = h.y, cx = hx, cz = hz, floor = gy + ALT, life = FINALE + TORN + 0.3;
  Sound.at('tempest_call', hx, hz);
  const cell = VFX.spawn('tempest-cell', cx, floor + CH - 0.3, cz, 0, CR, CH, CR, life);
  const rain = rainOver(h, cx, gy, cz, life);
  const me: Storm = { loosed: false, broken: false, answer: () => undefined };
  storm = me;
  const struck = new Set<Foe>(), later: Array<{ t: number; fn: () => void }> = [];
  let t = 0, turn = R(TAU), next = 0, done = false, la = 0, lb = 0, shove = 0, gone = 0;
  const after = (s: number, fn: () => void): void => { later.push({ t: t + s, fn }); };
  const inReach = (): Foe[] => Foes.list.filter((e) => e.alive && e.awake && Math.abs(e.y - gy) < 3 && Math.hypot(e.x - hx, e.z - hz) < REACH + e.r);
  const groundAt = (x: number, z: number): number => { const g = h.groundAt(x, z); return Math.abs(g - gy) < 2.5 ? g : gy; };
  /** Light inside the cell, over where a bolt left it. */
  const glare = (x: number, z: number, i: number): void => {
    if (la <= lb) { la = i; cell.u.uCa.value.set(x - cx, -0.5, z - cz); } else { lb = i; cell.u.uCb.value.set(x - cx, -0.5, z - cz); }
  };

  /** The current jumps from one machine to those standing near it. */
  const chain = (from: Foe): void => {
    const near = Foes.list.filter((e) => e !== from && e.alive && e.awake && Math.abs(e.y - from.y) < 2.5 && Math.hypot(e.x - from.x, e.z - from.z) < 5 + e.r)
      .sort((p, q) => (struck.has(p) ? 9 : 0) - (struck.has(q) ? 9 : 0) + Math.hypot(p.x - from.x, p.z - from.z) - Math.hypot(q.x - from.x, q.z - from.z)).slice(0, 3);
    near.forEach((e, i) => after(0.05 * (i + 1), () => {
      if (!e.alive) return;
      const ya = from.y + from.def.height * 0.62, yb = e.y + e.def.height * 0.6;
      bolt(from.x, ya, from.z, e.x, yb, e.z, CHAIN);
      e.take({ dmg: 20, harm: 'shock', push: 1 }, from.x, from.z);
      FX.glow(e.x, yb, e.z, 0.7, 3, 5, 9, 0.09);
      spray(e.x, yb - 0.2, e.z, 8, 4);
    }));
  };

  /** One bolt out of the cell, onto a machine or onto the ground. */
  const strike = (x: number, z: number, foe: Foe | null, big: boolean, m: Make, ox: number, oz: number): void => {
    const y0 = foe ? foe.y : groundAt(x, z), top = foe ? foe.y + foe.def.height * 0.92 : y0;
    bolt(ox, floor + 0.7, oz, x, top, z, m, () => {
      Sound.at('tempest_bolt', x, z, big ? 1.25 : 0.85, R(0.9, 1.1));
      VFX.flash(x, top + 0.6, z, 0.62, 0.78, 1, big ? 95 : 55, big ? 19 : 13, big ? 0.34 : 0.24, { pow: 2, glow: big ? 4 : 2.5 });
      rain.lamp(x, z, big ? 1.7 : 1, big ? 0.34 : 0.24);
      glare(ox, oz, big ? 2 : 1.3);
      Land.shock(x, z, big ? 2.8 : 1.8, 1); Land.burn(x, z, big ? 0.9 : 0.5, 0.6, big ? 1 : 0.7);
      Foes.circle(x, y0, z, big ? 2.3 : 1.4, { dmg: big ? 85 : 48, harm: 'shock', push: big ? 5 : 2 }, 0.35);
      pulse(x, y0, z, big ? 4.4 : 2.7, big ? 1.5 : 1, big ? 0.55 : 0.4);
      spray(x, top, z, big ? 46 : 24, big ? 11 : 8);
      FX.glow(x, top + 0.2, z, big ? 1.7 : 1.1, 4, 6, 10, 0.1);
      const from = foe ?? Foes.list.find((e) => e.alive && e.awake && Math.hypot(e.x - x, e.z - z) < 2.2 + e.r) ?? null;
      if (from) chain(from);
      // where it earths, the ground goes up: stones thrown out of the spot, a column of dirt straight up off it, and
      // dust rolling away from its foot (less of all three when a machine took the bolt and only the leak reached the ground)
      const w = big ? 1 : foe ? 0.4 : 0.7, c = FX.tintAt ? FX.tintAt(x, z) : DIRT;
      Rubble.burst(x, y0 + 0.1, z, Math.round(5 + 9 * w), { speed: 5.5 + 5 * w, up: 0.8, size: 0.15 + 0.11 * w, heat: 0.75, life: 4 });
      Rubble.burst(x, y0 + 0.1, z, Math.round(3 + 5 * w), { speed: 7 + 3 * w, up: 0.36, size: 0.08 + 0.05 * w, heat: 0.5, life: 3 });
      FX.dust(x, y0, z, 0.8 + 1.6 * w);
      // (the column is seen by the bolt's own light: paler than the ground it came out of)
      for (let i = FX.n(8 + 14 * w); i > 0; i--) {
        const k = R(1.2, 2.1), up = R(3, 8) * (0.6 + 0.6 * w);
        FX.soft.spawn(x + RS(0.25), y0 + R(0.1, 0.6), z + RS(0.25), RS(1.3), up, RS(1.3), R(0.8, 1.6), R(0.35, 0.75) * (0.8 + 0.6 * w), c[0] * k, c[1] * k, c[2] * k, 6, 2.4, -1000, R(0.4, 0.65));
      }
      if (!foe) Land.shatter(x, z, big ? 1.5 : 0.85, big ? 0.6 : 0.35);
      if (!big) return;
      const dx = x - hx, dz = z - hz, l = Math.hypot(dx, dz) || 1;
      Clock.hitstop(0.05); VFX.punch(dx / l, dz / l, 6.5);
      if (foe) Land.shatter(x, z, 1.5, 0.6);
      FX.dustRing(x, y0, z, 1.2, 5, 0.8);
      VFX.haze(x, y0 + 0.3, z, 1.6, 0.8, 0.8);
    });
  };

  /** What the next bolt is for: the nearest machine not yet struck; when all have been, one of them again or the bare ground. */
  const hunt = (big: boolean): void => {
    const all = inReach(), fresh = all.filter((e) => !struck.has(e)).sort((p, q) => Math.hypot(p.x - hx, p.z - hz) - Math.hypot(q.x - hx, q.z - hz));
    const foe = fresh[0] ?? (all.length && R() < 0.5 ? all[Math.floor(R(all.length))] : null);
    let x: number, z: number;
    if (foe) { struck.add(foe); x = foe.x; z = foe.z; }
    else {
      // the far side of the square is behind the cloud from where it is watched: most of what falls on bare ground falls on the near side
      const a = PI / 4 + RS(PI * 0.8), r = R(3.2, 9.5);
      x = hx + Math.cos(a) * r; z = hz + Math.sin(a) * r;
    }
    strike(x, z, foe, big, big ? BIG : MAIN, cx + (x - cx) * 0.3 + RS(1.2), cz + (z - cz) * 0.3 + RS(1.2));
  };

  /** Everything it has left, at once: a prong for every machine still standing, and a front over all the ground under it. */
  const finale = (): void => {
    const all = inReach().slice(0, 7);
    const marks: Array<[number, number, Foe | null]> = all.map((e) => [e.x, e.z, e]);
    for (let i = marks.length; i < 3; i++) { const a = PI / 4 + (i - 1) * 1.9 + RS(0.5), r = R(4, 8); marks.push([hx + Math.cos(a) * r, hz + Math.sin(a) * r, null]); }
    for (const [x, z, e] of marks) strike(x, z, e, false, PRONG, cx, cz);
    after(0.05, () => {
      VFX.flash(cx, gy + 3, cz, 0.7, 0.82, 1, 150, 28, 0.5, { pow: 2, glow: 6 });
      rain.lamp(cx, cz, 2.4, 0.5);
      glare(cx, cz, 2.6); lb = 1.8; cell.u.uCb.value.set(2.5, 0.2, -2);
      pulse(cx, gy, cz, REACH + 1, 1.5, 0.9);
      Clock.hitstop(0.1); VFX.punch(0.7, 0.7, 9);
      Land.push(cx, cz, REACH, 1.6, 0);
      Sound.at('tempest_bolt', cx, cz, 1.4, 0.78);
      Sound.at('shock', cx, cz, 0.8, 0.8);
    });
    after(0.3, () => Sound.at('tempest_roll', cx, cz));
  };

  // the first bolt comes to the blade, and goes to ground through him
  me.answer = (k) => {
    me.loosed = true;
    k.at('blade', _tip, 0, 0, 1.15);
    const bx = _tip.x, by = _tip.y, bz = _tip.z;
    bolt(cx + RS(0.8), floor + 0.7, cz + RS(0.8), bx, by, bz, { ...MAIN, forks: 2, lead: 0.05, foot: 1.2, past: false }, () => {
      Sound.at('tempest_bolt', bx, bz, 0.8, 1.15);
      VFX.flash(bx, by, bz, 0.62, 0.8, 1, 60, 14, 0.3, { pow: 2, glow: 3 });
      rain.lamp(bx, bz, 1.1, 0.3);
      glare(cx, cz, 1.5);
      k.flare = 6;
      spray(bx, by - 0.2, bz, 20, 7);
      pulse(k.x, gy, k.z, 3.2, 1.1, 0.45);
      for (let i = 0; i < 4; i++) {
        const a = R(TAU), r = R(1.2, 2.6), x = k.x + Math.cos(a) * r, z = k.z + Math.sin(a) * r;
        after(0.03 * i, () => bolt(bx, by - R(0.2, 1), bz, x, groundAt(x, z) + 0.03, z, LICK));
      }
      VFX.punch(0.7, 0.7, 3);
    });
  };

  cell.tick = (f, dt) => {
    t = f.age;
    // broken before the first bolt: what had gathered thins and drifts off
    if (me.broken) { gone = Math.min(1, gone + dt / 0.6); if (gone >= 1) { VFX.kill(f); rain.stop(); if (storm === me) storm = null; return; } }
    const tear = Math.max(sat((t - FINALE - 0.1) / TORN), gone), full = io(t / 0.8), on = full * (1 - tear);
    turn += dt * (0.45 + 0.5 * full + 1.5 * tear);
    la *= Math.exp(-dt * 8.5); lb *= Math.exp(-dt * 8.5);
    // it mutters to itself between bolts
    if (me.loosed && !done && R() < dt * 4) { lb = Math.max(lb, R(0.3, 0.8)); f.u.uCb.value.set(RS(4), R(-0.6, 0.6), RS(4)); }
    f.u.uK.value.set(turn, full, tear, 1);
    f.u.uK2.value.set(la, lb, 0, 0);
    const glareNow = sat((la + lb) / 2);
    rain.set(0.52 * on * (1 - 0.55 * glareNow), on * sat((t - 0.4) / 0.6), glareNow);
    h.zoom = Math.max(h.zoom, 1 + 0.3 * io(t / 0.7) * (1 - sat((t - FINALE - 0.3) / 0.8)));
    for (let i = later.length - 1; i >= 0; i--) if (t >= later[i].t) { const e = later[i]; later.splice(i, 1); e.fn(); }
    // while it gathers the air is drawn in under it and round
    if (t < ANSWER + 0.2 && !me.broken) { shove -= dt; if (shove <= 0) { shove = 0.1; Land.push(hx, hz, 8, -0.9, 1.1); } }
    if (!me.loosed) return;
    while (next < STRIKES.length && t >= STRIKES[next]) { hunt(next % 3 === 2); next++; }
    if (!done && t >= FINALE) { done = true; finale(); }
    // torn apart, it rains what is left of its light
    if (tear > 0 && tear < 0.85) {
      const n = FX.n(Math.round(420 * dt * (1 - tear)));
      for (let i = 0; i < n; i++) {
        const a = R(TAU), r = Math.sqrt(R()) * CR * 0.8;
        FX.add.spawn(cx + Math.cos(a) * r, floor + R(0, 1.2), cz + Math.sin(a) * r, RS(1.2), R(-8, -3), RS(1.2), R(0.9, 1.6), R(0.045, 0.085), 3, 5.5, 10, 9, 0.5);
      }
    }
    if (t >= f.life - 0.05 && storm === me) storm = null;
  };
  cell.tick(cell, 0);
}

// Down into a crouch with the blade drawn back and low; then all of him goes up after the point of it, onto his toes
// and off them, arm and blade one line to the sky, head thrown back, the free arm flung out wide; he hangs there
// turning while the storm takes hold; and comes down hard on one knee's worth of bend, the blade brought down with him.
const CALL = clip([
  { t: 0.17, e: 'out', p: { torX: 0.34, torY: 0.28, headX: 0.25, aRx: 0.55, aRz: -0.12, fRx: -0.75, blX: 1.25, blY: 0, aLx: -0.7, aLz: -0.2, fLx: -1.0, ...legs(0.34, 0.2, -0.22) } },
  { t: 0.34, e: 'out3', p: { torX: -0.2, torY: 0, headX: -0.5, aRx: -3.02, aRz: 0.06, fRx: -0.04, blX: 1.57, blY: 0, aLx: 0.35, aLz: 0.75, fLx: -0.2, ...legs(0, 0.04, -0.1, { upR: 0.2, flat: 0 }) } },
  { t: 0.52, e: 'back', p: { torX: -0.26, headX: -0.58, aRx: -3.08, aLx: 0.45, aLz: 0.95, fLx: -0.12, ...legs(0, 0.02, -0.14, { upR: 0.26, flat: 0 }) } },
  { t: 0.8, e: 'io', p: { torX: -0.2, torZ: 0.05, headX: -0.5, aRx: -2.98, aLx: 0.3, aLz: 1.1, fLx: -0.3, ...legs(0, 0.06, -0.08, { upR: 0.2, flat: 0 }) } },
  { t: 1.08, e: 'io', p: { torX: -0.12, torZ: 0, headX: -0.35, aRx: -2.8, fRx: -0.2, aLx: 0.2, aLz: 0.8, fLx: -0.4, ...legs(0, 0.1, -0.06, { upR: 0.12, flat: 0 }) } },
  { t: 1.3, e: 'in', p: { torX: 0.38, headX: 0.1, aRx: -0.75, aRz: 0, fRx: -0.9, blX: 1.0, blY: -0.1, aLx: -0.35, aLz: 0.3, fLx: -0.7, ...legs(0.3, 0.24, -0.24) } },
  { t: 1.5, e: 'io', p: { torX: 0.06, torY: 0, headX: 0, ...CARRY, aLx: 0.02, aLy: 0, aLz: 0, fLx: -0.22, ...legs(0.05, 0.14, -0.12) } },
]);

export const tempest: Ability = {
  id: 'tempest', name: 'Tempest', blurb: 'Call a storm overhead. Its bolts find every machine in reach and jump between them.', hue: '#7fd0ff',
  clip: CALL, dur: 1.5, cd: 8, cancel: 1.2, turn: 0,
  start: call,
  tick: (h, t, dt) => {
    // lifted under the cell, turning once round as it turns; set down again before the cast lets go of him
    h.lift = LIFT * (t < HANG ? io((t - RISE) / 0.3) : 1 - sat((t - HANG) / (DOWN - HANG)) ** 2) + (t > RISE + 0.3 && t < HANG ? 0.04 * Math.sin((t - RISE) * 7) : 0);
    h.spin = t >= DOWN ? 0 : TAU * io((t - RISE) / (DOWN - RISE));
    if (t > 0.3 && t < HANG) {
      // the rod he has made of himself, alight at its point
      h.at('blade', _tip, 0, 0, 1.15);
      if (R() < dt * 40) FX.add.spawn(_tip.x + RS(0.06), _tip.y + RS(0.06), _tip.z + RS(0.06), RS(1.5), R(0.5, 3), RS(1.5), R(0.15, 0.4), R(0.02, 0.04), 2.4, 4.4, 8, 6, 1);
      FX.glow(_tip.x, _tip.y, _tip.z, 0.3 + R(0.12), 1.6, 3, 6, 0.05);
    }
    if (t >= DOWN && t - dt < DOWN) { FX.dust(h.x, h.y, h.z, 0.7); VFX.punch(0.7, 0.7, 2.5); }
  },
  beats: [{ t: ANSWER, fn: (h) => storm?.answer(h) }],
  end: (_h, cut) => { if (cut && storm && !storm.loosed) storm.broken = true; },
};
