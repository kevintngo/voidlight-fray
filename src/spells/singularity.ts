// Singularity: a point that swallows light. The Void Star's bigger, stranger sibling: where the star pulls and bursts,
// this opens a true black hole over the ground, lets it feed for a few seconds, and then takes it away. Five studies
// carry it.
//   vfx_animated/09 liquid mercury singularity -> the bead wrung out of the air between the hands: spiked quicksilver
//   vfx_animated/04 breathing nebula sphere    -> the accretion disc's spiral, sheared by its own turning
//   vfx_palette/10 portal rift vortex          -> the way everything loose on the ground winds in toward it
//   vfx_animated/01 charge and release nova    -> what it gives back: the shell of gas, the jets, the ring on the ground
//   wear/15 charring front                     -> the plates the ground breaks into under it
// The hole itself is not from a study: each line of sight is bent past it as light is bent past a mass
// (singularity-glsl.ts), so the street behind it really is pulled into a ring round it.
// It is watched from behind the knight's shoulder, at about its own height. So it hangs well over his head, where it
// stands against the sky and not against his back; its disc leans toward the eye, or it would be seen as a line; the
// wringing of it is told by what streams in past him from all sides (the bead itself is hidden by his body) and by
// what is drawn up off the ground where it will open; and what it gives back goes up as much as out.
import { Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { R, RS, TAU, clamp, lerp, sat } from '../core/math';
import { FX } from '../engine/particles';
import { camera } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Ability } from '../hero/abilities';
import type { Hero } from '../hero/hero';
import { CARRY, clip, legs } from '../hero/pose';
import { arcBolt } from '../vfx/arc';
import { Rubble } from '../vfx/rubble';
import { VFX, type Fx } from '../vfx/stage';
import { Land } from '../world/land';
import { BB, BEAD, HOLE, NDROP, NH, NOVA, NV, REACH, SB, SCAR, SHOCK } from './singularity-glsl';

VFX.make('sing-bead', BEAD, 2, 12);
VFX.make('sing-hole', HOLE, 2, 12);
// (the scar is drawn after the hole: see its shader)
VFX.decal('sing-scar', SCAR, { pool: 2, order: 13 });
VFX.volume('sing-nova', NOVA, { steps: 22, pool: 2, order: 13 });
VFX.make('sing-shock', SHOCK, 2, 14);

/** Seconds into the cast the bead is thrown, seconds it flies, seconds the hole feeds, seconds it takes to close, and the held breath before it gives everything back. */
const THROW = 0.82, FLY = 0.25, FEED = 2.6, CLOSE = 0.28, HUSH = 0.07;
/** Metres above the ground the hole hangs; the radius of its horizon (its shadow is 2.6 times that); the reach of its pull; how near it lets what it has caught come. */
const HANG = NH - NDROP, RS0 = 0.33, PULL = 8, ORBIT = 1.9;
/** How far off the ground it draws what it holds nearest (m): up toward it, not into it. */
const RAISE = 2.1;
/** The disc: its inner and outer edge, in radii of the horizon. */
const RIN = 2.35, ROUT = 9.4;
// The disc's axis leans toward the eye by TILT, so the disc is seen from a little above its own plane: an ellipse with
// the near side crossing in front of the hole and the far side lifted over the top; and round to one side by up to
// SKEW, so that the ellipse lies aslant in the picture. The eye may walk round it while it feeds: the lean follows.
const TILT = 0.5, SKEW = 0.55;
/** How far the nova's shock is drawn (m). */
const SHK = 12.5;
/** Where the camera stands, as a bearing from (x, z). */
const eyeFrom = (x: number, z: number): number => Math.atan2(camera.position.z - z, camera.position.x - x);

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3();
/** The air between the hero's two hands, a little ahead of them. */
function hands(h: Hero, out: Vector3): Vector3 {
  h.at('handL', _a); h.at('handR', _b);
  return out.set((_a.x + _b.x) / 2 + Math.sin(h.yaw) * 0.2, (_a.y + _b.y) / 2 - 0.02, (_a.z + _b.z) / 2 + Math.cos(h.yaw) * 0.2);
}
const backOut = (u: number): number => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;

/** Where the hole will open if it is thrown now: the spot aimed at (no nearer than a few strides, no further than a dozen), and the ground there. */
function aimed(h: Hero, out: { x: number; z: number; gy: number; dx: number; dz: number }): void {
  let dx = h.tx - h.x, dz = h.tz - h.z;
  const d0 = Math.hypot(dx, dz), d = clamp(d0, 3.2, 12);
  if (d0 < 0.01) { dx = Math.sin(h.yaw); dz = Math.cos(h.yaw); } else { dx /= d0; dz /= d0; }
  out.x = h.x + dx * d; out.z = h.z + dz * d; out.gy = h.groundAt(out.x, out.z); out.dx = dx; out.dz = dz;
}
const _aim = { x: 0, z: 0, gy: 0, dx: 0, dz: 1 };

let bead: Fx | null = null, held = false;

/** The cast begins: a bead of quicksilver is wrung out of the air between the hands, and grows its spikes. */
function gather(h: Hero): void {
  Sound.at('star_gather', h.x, h.z, 0.8, 0.66);
  hands(h, _c);
  const f = VFX.spawn('sing-bead', _c.x, _c.y, _c.z, 0, BB, BB, BB, 4);
  f.u.uCa.value.copy(_c);
  bead = f; held = true;
  f.tick = (o) => {
    if (!held) return;
    if (h.state !== 'cast') { VFX.kill(o); return; }       // broken off before the throw
    const t = o.age, g = sat(t / 0.7), e = g * g * (3 - 2 * g);
    hands(h, _c); VFX.place(o, _c.x, _c.y, _c.z, 0, BB, BB, BB); o.u.uCa.value.copy(_c);
    o.u.uK.value.set(0.04 + 0.15 * e, (0.2 + 0.8 * e) * (1 + 0.12 * Math.sin(t * 23)), t * 2.6, 1.8 * e);
    o.u.uK2.value.x = 0.7 + 0.5 * e;
    h.flare = 2 + 3 * e;
    // light and dust drawn in to it along curved ways: from far enough out to be seen coming past him on every side,
    // more of it and from further as the bead grows
    for (let i = 0; i < 8; i++) {
      if (i > 1 && R() > 0.25 + 0.75 * e) continue;
      const a = R(TAU), b = R(-0.35, 1.1), rr = i > 1 ? R(1.8, 4.2) : R(0.5, 1.4), in_ = rr / 0.34, cx = Math.cos(a) * Math.cos(b), cy = Math.sin(b), cz = Math.sin(a) * Math.cos(b);
      FX.add.spawn(_c.x + cx * rr, _c.y + cy * rr, _c.z + cz * rr, -cx * in_ - cz * 2.2, -cy * in_, -cz * in_ + cx * 2.2, 0.33, i > 1 ? R(0.05, 0.11) : R(0.025, 0.05), i & 1 ? 2.2 : 0.9, i & 1 ? 1.9 : 0.4, 2.8, 0, 0);
    }
    // and where it will open, the place is told: what is loose on the ground there is drawn up off it and wound in to
    // a point over it, and that point has begun to shine
    aimed(h, _aim);
    const ax = _aim.x, az = _aim.z, ay = _aim.gy + HANG;
    for (let i = 0; i < 7; i++) {
      if (i > 2 && R() > e) continue;
      const a = R(TAU), rr = R(0.5, 2.8) * (1 - 0.3 * e), co = Math.cos(a), si = Math.sin(a), y = R(0, HANG * 0.7), k = (1 - y / HANG) * rr, up = R(0.38, 0.5);
      FX.add.spawn(ax + co * k, _aim.gy + 0.06 + y, az + si * k, (-co * k) / up + si * 2.6, (HANG - y) / up, (-si * k) / up - co * 2.6, up, R(0.05, 0.1), i % 3 ? 1.3 : 2.3, i % 3 ? 0.45 : 1.9, 2.8, 0, 0);
    }
    if (R() < 0.5) {
      const a = R(TAU), rr = R(1.2, 3.2), co = Math.cos(a), si = Math.sin(a);
      FX.soft.spawn(ax + co * rr, _aim.gy + R(0.08, 0.25), az + si * rr, -co * 3.2 + si * 1.8, R(0.4, 1.4), -si * 3.2 - co * 1.8, R(0.4, 0.7), R(0.25, 0.42), 0.085, 0.07, 0.12, 0, 0.3);
    }
    FX.glow(ax, ay, az, 0.5 + 1.5 * e + R(0.15), 0.6 + 1.1 * e, 0.25 + 0.5 * e, 1.5 + 1.7 * e, 0.05);
    FX.glow(ax, ay, az, 0.16 + 0.3 * e, 2.4, 2, 3, 0.05);
    mark.src.x = ax; mark.src.y = _aim.gy + 1.4; mark.src.z = az;
  };
  const l = VFX.flash(_c.x, _c.y, _c.z, 0.6, 0.42, 1, 15, 7, THROW + FLY + 0.1, { rise: 0.5, pow: 0.01, glow: 1.4 });
  l.tick = (q) => { if (!f.live || bead !== f) { q.age = q.life; return; } const m = f.mesh.matrix.elements; q.src.x = m[12]; q.src.y = m[13]; q.src.z = m[14]; };
  // the light of the place it is meant for, growing on the wet ground there until it is thrown
  const mark = VFX.flash(_c.x, _c.y, _c.z, 0.56, 0.3, 1, 13, 8, THROW + FLY, { rise: THROW, pow: 0.01, glow: 1.6 });
  mark.tick = (q) => { if (!f.live || bead !== f) q.age = q.life; };
  f.tick(f, 0);
}

/** The shove: the bead leaves the hands for the spot aimed at, and falls in on itself there. */
function release(h: Hero): void {
  const f = bead;
  if (!f || !f.live) return;
  held = false;
  Sound.at('singularity_cast', h.x, h.z);
  const m = f.mesh.matrix.elements, x0 = m[12], y0 = m[13], z0 = m[14], t0 = f.age, r0 = f.u.uK.value.x;
  aimed(h, _aim);
  const dx = _aim.dx, dz = _aim.dz, x1 = _aim.x, z1 = _aim.z, gy = _aim.gy, y1 = gy + HANG;
  let px = x0, py = y0, pz = z0;
  f.tick = (o) => {
    const u = (o.age - t0) / FLY;
    if (u >= 1) { VFX.kill(o); open(x1, gy, z1, dx, dz, h); return; }
    const k = u * (0.55 + 0.45 * u), x = lerp(x0, x1, k), y = lerp(y0, y1, k) + 0.7 * Math.sin(Math.PI * k), z = lerp(z0, z1, k);
    VFX.place(o, x, y, z, 0, BB, BB, BB); o.u.uCa.value.set(x, y, z);
    // its spikes are swept back and in as it goes, and it is already falling in on itself
    o.u.uK.value.set(r0 * (1 - 0.55 * u * u), 0.7 * (1 - u), o.age * 2.6 + u * 9, 1.8 + 2.4 * u);
    // it is up and over his head in a quarter of a second: what is seen of it is the line it leaves, laid down all
    // the way from where it was a frame ago to where it is
    for (let i = 0; i < 9; i++) {
      const w = R(), hot = i % 3 !== 0;
      FX.add.spawn(lerp(px, x, w) + RS(0.07), lerp(py, y, w) + RS(0.07), lerp(pz, z, w) + RS(0.07), -dx * R(0.5, 3) + RS(0.5), R(-0.3, 0.5), -dz * R(0.5, 3) + RS(0.5), R(0.3, 0.7), R(0.045, 0.1), hot ? 2.3 : 0.9, hot ? 1.9 : 0.35, 2.9, 0.5, 2);
    }
    FX.glow(x, y, z, 0.9, 1.6, 1.1, 2.6, 0.06);
    px = x; py = y; pz = z;
  };
  VFX.punch(-dx, -dz, 4.5);
  h.flare = 5;
}

/** Something loose on the ground on its way in: where it is round the hole, and how it is coloured. */
interface Mote { a: number; r: number; lift: number; hot: number }

/** The hole opens `HANG` above the ground at (x, gy, z); (dx, dz) is the way the bead came, `h` who threw it. */
function open(x: number, gy: number, z: number, dx: number, dz: number, h: Hero): void {
  const cy = gy + HANG, total = FEED + CLOSE + HUSH, h0 = (px: number, pz: number): number => h.groundAt(px, pz);
  Sound.at('singularity_hum', x, z);
  VFX.punch(dx, dz, 3.5);
  // the instant it falls in: a wink of light, and the air for strides round rushing to fill the place
  VFX.flash(x, cy, z, 0.75, 0.6, 1, 46, 12, 0.26, { pow: 2, glow: 3 });
  VFX.flare(x, cy, z, 6.5, 0.8, 0.62, 1, 0.3, 1, 0, 1.3);
  for (let i = 0; i < FX.n(72); i++) {
    const a = R(TAU), b = R(-0.7, 1.2), rr = R(1.4, 4.4), cx = Math.cos(a) * Math.cos(b), cz = Math.sin(a) * Math.cos(b), sy = Math.sin(b);
    FX.add.spawn(x + cx * rr, cy + sy * rr, z + cz * rr, -cx * rr * 3.6 - cz * 2, -sy * rr * 3.6, -cz * rr * 3.6 + cx * 2, 0.27, R(0.04, 0.085), 1.8, 1.4, 2.8, 0, 0);
  }
  const hole = VFX.spawn('sing-hole', x, cy, z, 0, REACH, REACH, REACH, total + 0.2);
  hole.u.uCa.value.set(x, cy, z);
  const scar = VFX.spawn('sing-scar', x, gy, z, 0, SB, 1.3, SB, total + 11);
  scar.u.uCa.value.set(x, cy, z); scar.u.uCb.value.set(0, x, z);
  // its own light: dim, violet, growing as it feeds
  const glow = VFX.flash(x, cy - 1.2, z, 0.56, 0.3, 1, 30, 13, total + 0.3, { rise: FEED, pow: 0.01, glow: 2.6 });
  const motes: Mote[] = [];
  for (let i = 0; i < FX.n(60); i++) motes.push({ a: R(TAU), r: R(1.5, 7), lift: R(0.7, 1.15), hot: R(0.6, 1.4) });
  const skew = (R() < 0.5 ? -1 : 1) * R(0.3, SKEW);
  let turn = 0, lean = eyeFrom(x, z) + skew, grind = 0.25, drag = 0, shove = 0, breaks = 0, nextBreak = 0.05, throwAt = 0.5, closing = false, hushed = false, novaAt = -1;

  hole.tick = (o, dt) => {
    const t = o.age, c = sat((t - FEED) / CLOSE), cc = c * c * (3 - 2 * c), up = backOut(sat(t / 0.42)), hush = t >= FEED + CLOSE;
    const rs = RS0 * up * (1 + 0.03 * Math.sin(t * 8.5)) * (1 - 0.7 * cc), wide = sat((t - 0.08) / 0.8);
    const want = eyeFrom(x, z) + skew + 0.1 * Math.sin(t * 0.9);
    turn += dt * (3 + 1.1 * t + 30 * cc); lean += Math.atan2(Math.sin(want - lean), Math.cos(want - lean)) * (1 - Math.exp(-dt * 1.8));
    // the eye stands back from it for as long as it hangs there, to have all of it and him in the one picture
    h.zoom = Math.max(h.zoom, 1 + 0.2 * (1 - cc));
    // closing, the disc is drawn down into it from the outside in, and burns hardest as the last of it goes
    o.u.uK.value.set(rs, hush ? 0 : 2.8 * sat(t / 0.45) * (1 + 2.6 * cc), turn, 1);
    o.u.uK2.value.set(lerp(lerp(RIN + 0.3, ROUT, wide * wide * (3 - 2 * wide)), RIN, cc), lean, (0.34 + 0.3 * cc) * sat(t / 0.5), hush ? 0.5 : 3 * up * (1 + cc));
    o.u.uCb.value.set(RIN, TILT + 0.05 * Math.sin(t * 1.4), 0);
    scar.u.uCb.value.x = hush ? 0 : rs;
    glow.i = hush ? 0 : 30 * (1 + 1.4 * cc);
    if (t >= total) { VFX.kill(o); glow.age = glow.life; novaAt = scar.age; nova(x, gy, z, dx, dz, lean, TILT); return; }
    if (hush) { if (!hushed) { hushed = true; Clock.hitstop(0.13); } return; }
    if (c > 0 && !closing) { closing = true; Sound.at('singularity_collapse', x, z); VFX.punch(dx, dz, 2.5); }

    // everything loose winds in along the ground and up into it, and is white hot by the time it gets there
    for (const m of motes) {
      const vr = 0.9 + 4.2 / (m.r + 0.5) + 6 * cc, vt = 2.4 + 3.2 / (m.r + 0.5);
      m.r -= vr * dt; m.a -= (vt / Math.max(m.r, 0.25)) * dt;
      if (m.r < 0.3) { if (closing) continue; m.r = R(4, 7.5); m.a = R(TAU); }
      // (two to a step, so that what is seen is a thread and not a string of beads)
      const w = vt / Math.max(m.r, 0.25);
      for (let j = 0; j < 2; j++) {
        const r = m.r + vr * dt * 0.5 * j, a = m.a + w * dt * 0.5 * j, near = sat(1 - r / 2.5), rise = near * near * (3 - 2 * near), k = near * near, co = Math.cos(a), si = Math.sin(a);
        FX.add.spawn(x + co * r, gy + 0.08 + (HANG - 0.08) * rise * m.lift, z + si * r, (-co * vr + si * vt) * 0.25, 0.2, (-si * vr - co * vt) * 0.25, 0.3 + 0.14 * near, 0.055 + 0.055 * near,
          lerp(0.9, 2.6, k) * m.hot, lerp(0.35, 2.1, k) * m.hot, lerp(2.4, 3, k) * m.hot, 0, 0);
      }
    }
    // dust dragged over the ground toward it
    for (let i = 0; i < 2; i++) {
      const a = R(TAU), rr = R(1.8, 5), co = Math.cos(a), si = Math.sin(a), v = R(3, 5.5), py = h0(x + co * rr, z + si * rr);
      if (Math.abs(py - gy) > 0.6) continue;
      FX.soft.spawn(x + co * rr, py + R(0.08, 0.3), z + si * rr, -co * v + si * 2.2, R(0.1, 0.6), -si * v - co * 2.2, R(0.4, 0.75), R(0.25, 0.45), 0.075, 0.065, 0.1, 0, 0.3);
    }
    // what stands near is dragged in, and ground down while it is held there
    // (not to the middle, where it would stand in the hole: into a ring about it, and round that ring the way the disc turns)
    if ((drag -= dt) <= 0) {
      drag = 0.1;
      for (const e of Foes.list) {
        if (!e.alive || !e.awake || Math.abs(e.y - gy) > 2.2) continue;
        const ex = e.x - x, ez = e.z - z, far = Math.hypot(ex, ez);
        if (far > PULL) continue;
        const a = Math.atan2(ez, ex) - (0.42 + 0.3 * cc) * sat(2 - far / (ORBIT + 1)), rr = ORBIT + e.r;
        // (and up: the nearer it has them, the further their feet are off the ground)
        e.pull(x + Math.cos(a) * rr, z + Math.sin(a) * rr, 0.25, lerp(0.5, RAISE + 0.4 * cc, sat(1 - (far - rr) / 3.5)));
      }
    }
    if ((grind -= dt) <= 0) { grind = 0.28; if (Foes.circle(x, gy, z, ORBIT + 1.6, { dmg: 12, harm: 'void' }, 0.2) && R() < 0.4) VFX.punch(RS(1), RS(1), 1.2); }
    // the land leans in and whirls: what grows there, and the ground itself, breaking toward the middle
    if ((shove -= dt) <= 0) { shove = 0.09; Land.push(x, z, PULL + 1, -1.5 * up * (1 + cc), 1.1 * up); }
    if (t >= nextBreak && breaks < 6) {
      Land.shatter(x, z, 0.9 + 0.36 * breaks, 0.28 + 0.1 * breaks);
      FX.dust(x, gy, z, 0.4 + 0.12 * breaks);
      nextBreak = 0.4 + 0.42 * breaks++;
    }
    // stones torn loose a little way off, thrown at it, falling short
    if (t >= throwAt && !closing) {
      throwAt = t + R(0.3, 0.5);
      const a = R(TAU), rr = R(2, 3.6);
      Rubble.burst(x + Math.cos(a) * rr, gy + 0.1, z + Math.sin(a) * rr, 2, { speed: R(3, 4.4), up: 0.75, size: 0.15, dirX: -Math.cos(a), dirZ: -Math.sin(a), spread: 0.4, life: 4 });
    }
  };
  hole.tick(hole, 0);

  scar.tick = (s) => {
    const t = s.age;
    if (novaAt < 0) {
      s.u.uK.value.set(0.25 + 2.6 * Math.pow(sat(t / FEED), 0.7), 1 + 0.35 * Math.sin(t * 9) + 1.6 * sat((t - FEED) / CLOSE), 0, 0);
      s.u.uK2.value.set(0, 0, 1, 2.5);
      return;
    }
    const a = t - novaAt, out = sat((a - 7.5) / 2.6);
    s.u.uK.value.set(3.5, 2.6 * Math.exp(-a * 1.2) + 0.1, 0.5 + 4.6 * (1 - Math.exp(-a * 6)), 4 * Math.exp(-a * 5));
    s.u.uK2.value.set(1.7 * Math.exp(-a * 0.8) + 0.12 * Math.exp(-a * 0.25), sat(a / 0.06), 1 - out, 2.5);
    // sparks crawling on the glass while it cools
    if (a < 3.4 && R() < 0.55 * (1 - a / 3.4)) {
      const b = R(TAU), rr = R(0.2, 2.3), px = x + Math.cos(b) * rr, pz = z + Math.sin(b) * rr;
      FX.add.spawn(px, gy + 0.06, pz, RS(1.4), R(0.1, 0.8), RS(1.4), R(0.15, 0.4), R(0.03, 0.05), 1.7, 1.1, 3.2, 3, 2);
      if (R() < 0.22) arcBolt(px, gy + 0.08, pz, px + RS(0.7), gy + 0.08, pz + RS(0.7), 0.1, 0.3);
    }
  };
  scar.tick(scar, 0);
}

/** It gives it all back. (dx, dz): the way the cast went; `lean`, `tilt`: where the disc's axis stood. */
function nova(x: number, gy: number, z: number, dx: number, dz: number, lean: number, tilt: number): void {
  const cy = gy + HANG;
  Sound.at('singularity_nova', x, z);
  if (Foes.circle(x, gy, z, 6.5, { dmg: 160, harm: 'void', push: 17 }, 0.5)) Clock.hitstop(0.09);
  // the shell of driven air, bending the picture as it goes; the ball of light it leaves; and the jets, up into the
  // dark and down into the ground, along the axis the disc turned on
  const nx = Math.sin(tilt) * Math.cos(lean), ny = Math.cos(tilt), nz = Math.sin(tilt) * Math.sin(lean);
  const sh = VFX.spawn('sing-shock', x, cy, z, 0, SHK, SHK, SHK, 1.05);
  sh.u.uCa.value.set(x, cy, z); sh.u.uCb.value.set(nx, ny, nz);
  sh.tick = (f) => {
    const t = f.age, k = 1 - t / f.life, rad = 0.35 + 11 * (1 - Math.exp(-t * 3.4));
    f.u.uK.value.set(rad, 0.13 + 0.04 * rad, 0.5 * k * k, 3 * Math.exp(-t * 5));
    // (the jets are what is seen of it from behind him: a line of light up into the sky, held for most of a second)
    f.u.uK2.value.set(60 * Math.exp(-t * 26), 0.5 + 5 * t, 12 * sat(t / 0.06), 9 * Math.pow(sat(1 - t / 0.8), 1.6) * (0.8 + 0.2 * Math.sin(t * 130)));
  };
  sh.tick(sh, 0);
  // the gas thrown out, and the dust that is left turning in the air, in the plane the disc turned in
  const nv = VFX.spawn('sing-nova', x, cy + NDROP, z, 0, NV, NH, NV, 4.4);
  nv.u.uCa.value.set(nx, ny, nz);
  nv.tick = (f) => {
    const t = f.age, k = 1 - t / f.life;
    f.u.uK.value.set(0.3 + 3.7 * (1 - Math.exp(-t * 5.2)), 2.5 * Math.exp(-t * 4.6), 1.5 * sat((t - 0.22) / 0.5) * Math.pow(k, 1.3), 2.5 * Math.exp(-t * 1.3) + 0.2);
    f.u.uK2.value.set(-0.3 + 0.9 * (1 - Math.exp(-t * 0.7)), t * 0.85, 0.14 + 0.5 * t, 14 * Math.exp(-t * 20));
  };
  nv.tick(nv, 0);
  VFX.flare(x, cy, z, 11, 0.85, 0.7, 1, 0.45, 1, 0, 1.6);
  VFX.flash(x, cy, z, 1, 0.9, 1, 150, 24, 0.6, { pow: 2.4, glow: 6 });
  VFX.flash(x, gy + 0.8, z, 0.6, 0.3, 1, 18, 11, 3.4, { pow: 1.3, glow: 2.2 });
  VFX.haze(x, gy + 0.3, z, 3.2, 1.3, 3);
  VFX.punch(dx, dz, 10);
  Land.glass(x, z, 2.5); Land.shatter(x, z, 4.4, 1); Land.burn(x, z, 3.4, 0.8, 1); Land.push(x, z, 11, 1.7, 0);
  Rubble.burst(x, gy + 0.2, z, 16, { speed: 8, up: 0.55, size: 0.22, heat: 0.7, life: 6 });
  FX.dustRing(x, gy, z, 2.8, 8, 1.5);
  // what it had taken, thrown back out white hot
  const n = FX.n(130);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), b = R(-0.25, 1.4), c = Math.cos(b), v = R(4, 18), pale = i % 3 !== 0;
    FX.add.spawn(x + Math.cos(a) * c * 0.4, cy + Math.sin(b) * 0.4, z + Math.sin(a) * c * 0.4, Math.cos(a) * c * v, Math.sin(b) * v * 0.75, Math.sin(a) * c * v, R(0.4, 1.3), R(0.03, 0.075), pale ? 2.6 : 1.6, pale ? 2.2 : 0.4, 3.2, 5, 2.6, gy);
  }
  // and the dust of it, alight, settling in a slow turn
  for (let i = 0; i < n * 0.6; i++) {
    const a = R(TAU), rr = R(0.5, 3.6), co = Math.cos(a), si = Math.sin(a), v = R(0.5, 1.5);
    FX.add.spawn(x + co * rr, gy + R(0.3, 2.6), z + si * rr, si * v, R(-0.25, 0.1), -co * v, R(1.8, 3.8), R(0.025, 0.05), 1.1, 0.5, 2.4, 0.2, 0.4);
  }
  FX.puff(x, gy + 0.3, z, 12, 0.11, 5, 1, 1.1);
}

// Both hands are brought up to the chest and wrung, one way and then the other, against something that is not there
// yet; drawn in close as it takes him a half step toward itself; then all of him goes into the heels of both hands,
// and he is thrown back off it as it leaves.
const WRING = clip([
  { t: 0.15, e: 'out', p: { torX: 0.14, torY: -0.1, headX: 0.2, aLx: -0.95, aLy: 0, aLz: 0.28, fLx: -1.3, aRx: -0.9, aRy: 0, aRz: -0.22, fRx: -1.4, blX: 0.55, blY: -0.5, ...legs(0.13, 0.16, -0.18) } },
  { t: 0.38, e: 'io', p: { torX: 0.24, torY: 0.22, torZ: 0.07, headX: 0.3, aLx: -0.8, aLz: -0.32, fLx: -1.75, aRx: -1.05, aRz: 0.3, fRx: -1.6, blX: 0.35, blY: -0.7, ...legs(0.2, 0.2, -0.2) } },
  { t: 0.6, e: 'io', p: { torX: 0.32, torY: -0.26, torZ: -0.07, headX: 0.34, aLx: -1.1, aLz: -0.36, fLx: -1.55, aRx: -0.8, aRz: 0.34, fRx: -1.8, blX: 0.45, blY: -0.6, ...legs(0.24, 0.26, -0.22) } },
  { t: 0.76, e: 'out', p: { torX: -0.08, torY: 0, torZ: 0, headX: 0.05, aLx: -0.4, aLz: -0.2, fLx: -2.15, aRx: -0.35, aRz: 0.2, fRx: -2.15, blX: 0.25, blY: -0.5, ...legs(0.3, -0.1, -0.3) } },
  { t: 0.84, e: 'in', p: { torX: 0.5, headX: -0.3, aLx: -1.5, aLz: -0.14, fLx: -0.08, hLx: -0.5, aRx: -1.46, aRz: 0.14, fRx: -0.1, blX: 0.2, blY: -0.3, ...legs(0.3, 0.6, -0.55) } },
  { t: 0.92, e: 'back', p: { torX: 0.44, ...legs(0.27, 0.58, -0.52) } },
  { t: 1.1, e: 'io', p: { torX: 0.1, headX: 0, aLx: -0.9, aLz: 0.22, fLx: -0.7, hLx: 0, aRx: -0.7, aRz: 0, fRx: -0.6, blX: 0.9, blY: -0.2, ...legs(0.12, 0.2, -0.3) } },
  { t: 1.3, e: 'io', p: { torX: 0.06, torY: 0, ...CARRY, aLx: 0.02, aLy: 0, aLz: 0, fLx: -0.22, ...legs(0.05, 0.14, -0.12) } },
]);

export const singularity: Ability = {
  id: 'singularity', name: 'Singularity', blurb: 'A point that swallows light. It drags everything in, grinds it down, then gives it all back at once.', hue: '#b48cff',
  clip: WRING, dur: 1.3, cd: 8, cancel: 1.0,
  // dragged a half step toward what he is making; a step into the shove; thrown back off it
  move: (t) => (t < 0.6 ? 0.8 : t < 0.76 ? -0.5 : t < 0.86 ? 4.4 : t < 1.04 ? -2.8 * (1 - (t - 0.86) / 0.18) : 0),
  start: gather,
  tick: (h, t) => { h.zoom = Math.max(h.zoom, 1 + 0.2 * sat(t / 0.9)); },
  beats: [{ t: THROW, fn: release }],
};
