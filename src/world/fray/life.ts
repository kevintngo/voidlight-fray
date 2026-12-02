// What the Fray's larger things do. None of it is scenery: pods burst and set one another off, crystals ring and pass
// the note along, lantern blooms shut against fire and frost, the vents breathe on their own clock and answer when the
// ground is broken near them, the thorns know when something warm is close, and the rocks adrift past the rim ride
// whatever shoves them. Each also keeps a small life of its own going while nothing is happening to it.
import { Matrix4, type Group, type Object3D } from 'three';
import { R, RS, lerp, sat } from '../../core/math';
import { G } from '../../engine/geometry';
import { Lights, type LightSrc } from '../../engine/lights';
import { FX, type Ambient } from '../../engine/particles';
import { Post, type Haze } from '../../engine/post/pipeline';
import { GRADEU } from '../../engine/post/shaders';
import { uTime } from '../../engine/uniforms';
import type { Hero } from '../../hero/hero';
import { VFX } from '../../vfx/stage';
import { B } from '../builder';
import { Land, type Biome, type LandEvent } from '../land';
import { Field } from './field';
import { FRU, PULSE_N } from './ground';

/** A model that has been stood in the world, and the real lights it came with. */
export interface Stood { obj: Object3D; src: LightSrc[]; x: number; y: number; z: number; s: number }
interface Lit extends Stood { base: Matrix4; gain: number[] }
interface Pod extends Lit { down: number; fuse: number; drift: number }
interface Crystal extends Lit { h: number; ring: number; amt: number; wait: number; next: number; shed: number }
interface Bloom extends Lit { shut: number; hold: number; drawn: number }
interface Vent extends Lit { t: number; per: number; on: number; burst: number; flame: Group; haze: Haze; sting: number; was: boolean }
interface Coil extends Lit { ph: number }
interface Rock { obj: Object3D; base: Matrix4; x: number; y: number; z: number; amp: number; per: number; ph: number; spin: number; tilt: number; off: number; vel: number }

const pods: Pod[] = [], crystals: Crystal[] = [], blooms: Bloom[] = [], vents: Vent[] = [], coils: Coil[] = [], rocks: Rock[] = [];
const _a = new Matrix4(), _b = new Matrix4();
const lit = (s: Stood): Lit => ({ ...s, base: s.obj.matrix.clone(), gain: s.src.map((l) => l.i) });
const dim = (o: Lit, k: number): void => { for (let i = 0; i < o.src.length; i++) o.src[i].i = o.gain[i] * k; };
/** Scale a stood model about its own foot (sx across, sy up), and lift it by dy. */
function pose(o: { obj: Object3D; base: Matrix4; x: number; y: number; z: number }, sx: number, sy: number, dy = 0, turn = 0, tilt = 0): void {
  _a.makeTranslation(o.x, o.y + dy, o.z); _b.makeRotationY(turn); _a.multiply(_b);
  if (tilt) { _b.makeRotationX(tilt); _a.multiply(_b); }
  _b.makeScale(sx, sy, sx); _a.multiply(_b); _b.makeTranslation(-o.x, -o.y, -o.z); _a.multiply(_b);
  o.obj.matrix.multiplyMatrices(_a, o.base); o.obj.updateMatrixWorld(true);
}

// ---- pulses: rings of light that run out through the ground and everything growing on it
let pulseAt = 0, pulseT = -9, pulseX = 0, pulseZ = 0;
function pulse(x: number, z: number, strength: number): void {
  const t = uTime.value;
  // one blow tells of itself many times over (a fissure, a burn and its heat): one ring is enough
  if (t - pulseT < 0.25 && Math.hypot(x - pulseX, z - pulseZ) < 6) return;
  pulseT = t; pulseX = x; pulseZ = z;
  FRU.uFrPulse.value[pulseAt++ % PULSE_N].set(x, z, t, strength);
}

// ---- biome air: what drifts through it, and the cast of the light
const AIR: Record<Biome, { amb: Ambient; sky: [number, number, number]; gnd: [number, number, number]; accent: [number, number, number] }> = {
  meadow: { amb: { rate: 26, y0: 0.2, yr: 3, vx: -0.25, vy: 0.18, vz: -0.15, j: 0.25, s0: 0.035, s1: 0.07, r: 0.25, g: 1.6, b: 1.2, grav: 0 }, sky: [0.11, 0.16, 0.17], gnd: [0.03, 0.07, 0.06], accent: [0.3, 0.9, 0.8] },
  cinder: { amb: { rate: 34, y0: 0.1, yr: 4, vx: -0.5, vy: 0.9, vz: -0.3, j: 0.5, s0: 0.03, s1: 0.06, r: 3.2, g: 0.9, b: 0.15, grav: 0 }, sky: [0.17, 0.125, 0.11], gnd: [0.1, 0.045, 0.025], accent: [1, 0.5, 0.2] },
  crystal: { amb: { rate: 30, y0: 2, yr: 5, vx: -0.3, vy: -0.5, vz: -0.2, j: 0.2, s0: 0.025, s1: 0.05, r: 0.9, g: 0.8, b: 2, grav: 0 }, sky: [0.13, 0.13, 0.22], gnd: [0.06, 0.04, 0.1], accent: [0.6, 0.4, 1] },
  bone: { amb: { rate: 18, y0: 0.2, yr: 3, vx: -0.6, vy: 0.02, vz: -0.4, j: 0.3, s0: 0.03, s1: 0.06, r: 0.5, g: 0.5, b: 0.55, grav: 0 }, sky: [0.155, 0.15, 0.155], gnd: [0.055, 0.05, 0.048], accent: [0.8, 0.75, 0.7] },
  stone: { amb: { rate: 10, y0: 0.2, yr: 3, vx: -0.5, vy: 0.05, vz: -0.3, j: 0.3, s0: 0.03, s1: 0.05, r: 0.35, g: 0.45, b: 0.6, grav: 0 }, sky: [0.13, 0.14, 0.17], gnd: [0.05, 0.045, 0.045], accent: [0.5, 0.7, 0.9] },
};
let air: Biome = 'meadow';

function burst(p: Pod): void {
  if (p.down > 0) return;
  p.down = REGROW; p.fuse = 0;
  const y = p.y + 0.7 * p.s;
  for (let i = FX.n(26); i > 0; i--) FX.add.spawn(p.x + RS(0.3), y + R(0.5), p.z + RS(0.3), RS(2.6), R(1, 4.2), RS(2.6), R(1.2, 2.8), R(0.05, 0.11), 3.4, 1.4, 0.25, 0.6, 1.2);
  for (let i = FX.n(6); i > 0; i--) FX.soft.spawn(p.x + RS(0.4), y + R(0.4), p.z + RS(0.4), RS(0.8), R(0.4, 1.2), RS(0.8), R(1.4, 2.4), R(0.9, 1.6), 0.2, 0.16, 0.05, 0, 0.8);
  VFX.flash(p.x, y, p.z, 1, 0.6, 0.2, 9, 5, 0.35, { pow: 2, glow: 1 });
  Land.push(p.x, p.z, 3.2 * p.s, 0.9);
  pulse(p.x, p.z, 0.6);
  // the spores of one set off the next
  for (const q of pods) if (q !== p && q.down <= 0 && q.fuse <= 0 && Math.hypot(q.x - p.x, q.z - p.z) < 3.6) q.fuse = 0.12 + R(0.2);
}
function ring(c: Crystal, amt: number): void {
  if (c.ring > 0.3) return;
  c.ring = 1; c.amt = amt; c.wait = 0;
  VFX.flash(c.x, c.y + c.h * 0.6, c.z, 0.6, 0.3, 1, 10 * amt, 6, 0.4, { pow: 2, glow: 1.2 });
  for (let i = FX.n(10); i > 0; i--) FX.add.spawn(c.x + RS(0.5 * c.s), c.y + R(c.h), c.z + RS(0.5 * c.s), RS(1.6), R(0.5, 2.4), RS(1.6), R(0.5, 1.2), R(0.035, 0.07), 1.4, 0.8, 3, 1.5, 0.6);
  pulse(c.x, c.z, 0.85 * amt);
  // the note carries to whatever stands near enough to hear it, a little fainter each time
  if (amt > 0.3) for (const q of crystals) { const d = Math.hypot(q.x - c.x, q.z - c.z); if (q !== c && q.ring <= 0.3 && q.wait <= 0 && d < 9) { q.wait = 0.08 + d / 14; q.next = amt * 0.74; } }
}

const REGROW = 16;
export const Life = {
  /** Forget everything (a level is being built). */
  reset(): void {
    pods.length = crystals.length = blooms.length = vents.length = coils.length = rocks.length = 0;
    for (const p of FRU.uFrPulse.value) p.set(0, 0, -100, 0);
    air = 'meadow';
  },
  pod(s: Stood): void { pods.push({ ...lit(s), down: 0, fuse: 0, drift: R(2) }); },
  crystal(s: Stood, h: number): void { crystals.push({ ...lit(s), h, ring: 0, amt: 0, wait: 0, next: 0, shed: R(2) }); },
  bloom(s: Stood): void { blooms.push({ ...lit(s), shut: 0, hold: 0, drawn: 0 }); },
  coil(s: Stood): void { coils.push({ ...lit(s), ph: R(6) }); },
  /** A vent: `top` is the height of its mouth. Its flame is built here, and stands hidden until it breathes. */
  vent(s: Stood, top: number): void {
    const flame = B.dyn((k) => { k.tint(5, 1.8, 0.45); k.geo(G.planeB, 'flame', 0, 0, 0, 1.5 * s.s, 4.4 * s.s, 1, 0, Math.PI / 4); k.geo(G.planeB, 'flame', 0, 0, 0, 1.2 * s.s, 3.6 * s.s, 1, 0, Math.PI / 4 + 1.3); }, s.x, top, s.z);
    flame.visible = false;
    const haze: Haze = { x: s.x, y: top + 1.2, z: s.z, r: 1.6 * s.s, s: 0.2 };
    Post.hazes.push(haze);
    vents.push({ ...lit(s), y: top, t: R(9), per: R(7.5, 11.5), on: 0, burst: 0, flame, haze, sting: 0, was: false });
  },
  /** A rock adrift in the void: it rides a slow swell, turns (unless it carries a light), and takes a shove. */
  rock(obj: Object3D, x: number, y: number, z: number, spin: number, tilt = 0): void {
    rocks.push({ obj, base: obj.matrix.clone(), x, y, z, amp: R(0.25, 0.6), per: R(7, 13), ph: R(6), spin, tilt, off: 0, vel: 0 });
  },
  /** Start listening to what is done to the land (after Land.cover, which clears whoever listened before). */
  listen(): void {
    Land.on((e: LandEvent) => {
      const near = (o: { x: number; z: number }, pad: number): boolean => Math.hypot(o.x - e.x, o.z - e.z) < e.r + pad;
      if (e.kind === 'burn' || e.kind === 'shock' || e.kind === 'shatter') for (const p of pods) if (p.down <= 0 && p.fuse <= 0 && near(p, 0.8)) p.fuse = 0.05 + R(0.15);
      if (e.kind === 'shatter' || e.kind === 'shock' || e.kind === 'rend' || e.kind === 'frost' || e.kind === 'glass') for (const c of crystals) if (near(c, 2.5)) ring(c, 1);
      if (e.kind === 'burn' || e.kind === 'heat' || e.kind === 'frost') for (const b of blooms) if (near(b, 1.5)) b.hold = 7 + R(3);
      if (e.kind === 'shatter' || e.kind === 'rend') for (const v of vents) if (v.burst <= 0 && near(v, 5)) v.burst = 2.6;
      if (e.kind === 'push') { for (const r of rocks) if (r.y > -9 && near(r, 7)) r.vel += e.amount * 2.2; } else if (e.kind !== 'heat') pulse(e.x, e.z, Math.min(1, 0.5 + e.amount * 0.5));
    });
  },
  update(dt: number, hero: Hero): void {
    const t = uTime.value, hx = hero.x, hz = hero.z;
    FRU.uFrHero.value.set(hx, hz, 3.2, 1);
    // ---- the air and the cast of the light follow the ground underfoot
    const here = Field.biome(hx, hz);
    if (here !== air || !FX.ambient) { air = here; FX.ambient = AIR[here].amb; }
    const A = AIR[air], k = Math.min(1, dt * 0.9), hs = Lights.hemi.color, hg = Lights.hemi.groundColor, ac = GRADEU.uAccent.value;
    hs.setRGB(lerp(hs.r, A.sky[0], k), lerp(hs.g, A.sky[1], k), lerp(hs.b, A.sky[2], k)); hg.setRGB(lerp(hg.r, A.gnd[0], k), lerp(hg.g, A.gnd[1], k), lerp(hg.b, A.gnd[2], k));
    ac.setRGB(lerp(ac.r, A.accent[0], k), lerp(ac.g, A.accent[1], k), lerp(ac.b, A.accent[2], k));
    FX.moteU.uAmb.value.setRGB(A.amb.r * 0.06, A.amb.g * 0.06, A.amb.b * 0.06);

    // ---- pods: burst, lie shrivelled, swell again; whole ones let spores go toward whatever is near
    for (const p of pods) {
      if (p.fuse > 0 && (p.fuse -= dt) <= 0) burst(p);
      if (p.down > 0) {
        p.down = Math.max(0, p.down - dt);
        const g = sat(1 - p.down / REGROW), s = 0.32 + 0.68 * g * g * (3 - 2 * g);
        pose(p, 0.55 + 0.45 * s, s); dim(p, s * s * (p.down > 0 ? 0.6 : 1));
      } else {
        const d = Math.hypot(hx - p.x, hz - p.z);
        if (d < 10 && (p.drift -= dt) <= 0) {
          p.drift = R(0.5, 1.4);
          const y = p.y + 1.1 * p.s, l = Math.max(d, 0.5);
          FX.add.spawn(p.x + RS(0.2), y, p.z + RS(0.2), ((hx - p.x) / l) * 0.9 + RS(0.25), R(0.1, 0.5), ((hz - p.z) / l) * 0.9 + RS(0.25), R(3, 5), R(0.04, 0.07), 2.6, 1.2, 0.25, 0, 0.1);
        }
      }
    }
    // ---- crystals: the flash of a struck one dies away; the note arrives at the next; near ones shed glitter
    for (const c of crystals) {
      if (c.wait > 0 && (c.wait -= dt) <= 0) ring(c, c.next);
      if (c.ring > 0) { c.ring = Math.max(0, c.ring - dt * 1.5); dim(c, 1 + 3.2 * c.ring * c.ring * c.amt); }
      if ((c.shed -= dt) <= 0) {
        c.shed = R(0.7, 2.2);
        if (Math.hypot(hx - c.x, hz - c.z) < 15) FX.add.spawn(c.x + RS(0.6 * c.s), c.y + R(0.3, 1) * c.h, c.z + RS(0.6 * c.s), RS(0.15), -R(0.2, 0.6), RS(0.15), R(0.8, 1.6), R(0.03, 0.055), 0.9, 0.5, 2, 0.5, 0.3);
      }
    }
    // ---- blooms: shut fast, open slowly
    for (const b of blooms) {
      if (b.hold > 0) b.hold -= dt;
      const to = b.hold > 0 ? 1 : 0;
      if (b.shut === to) continue;
      b.shut += (to - b.shut) * Math.min(1, dt * (to ? 6 : 0.8));
      if (Math.abs(b.shut - to) < 0.004) b.shut = to;
      if (Math.abs(b.shut - b.drawn) > 0.004 || b.shut === to) { b.drawn = b.shut; pose(b, 1 - 0.14 * b.shut, 1 - 0.24 * b.shut); dim(b, 1 - 0.93 * b.shut); }
    }
    // ---- vents: a warning glow, then the jet; anyone standing in it burns
    for (const v of vents) {
      v.t += dt; if (v.burst > 0) v.burst -= dt;
      const ph = v.t % v.per, warn = ph > v.per - 3 && ph <= v.per - 2.2, jet = ph > v.per - 2.2 || v.burst > 0;
      v.on += ((jet ? 1 : 0) - v.on) * Math.min(1, dt * 6);
      const big = v.burst > 0 ? 1.45 : 1, d = Math.hypot(hx - v.x, hz - v.z), seen = d < 30;
      if (jet && !v.was) { Land.heat(v.x, v.z, 2.7 * v.s * big, 0.55); if (seen) VFX.flash(v.x, v.y + 1, v.z, 1, 0.5, 0.15, 16 * big, 8, 0.5, { pow: 2, glow: 1.4 }); }
      v.was = jet;
      v.flame.visible = v.on > 0.03;
      if (v.flame.visible) v.flame.scale.set(0.6 + 0.4 * v.on, v.on * big * (0.9 + 0.12 * Math.sin(t * 17 + v.x)), 0.6 + 0.4 * v.on);
      dim(v, 1 + 2.6 * v.on * big + (warn ? 0.8 : 0));
      v.haze.s = 0.2 + 0.9 * v.on;
      if (seen) {
        const n = (warn ? 6 : v.on * 46 * big) * dt * FX.part;
        for (let i = Math.floor(n) + (R() < n % 1 ? 1 : 0); i > 0; i--) FX.add.spawn(v.x + RS(0.35 * v.s), v.y + R(0.4), v.z + RS(0.35 * v.s), RS(1.3), R(2.5, 7) * (warn ? 0.4 : big), RS(1.3), R(0.6, 1.5), R(0.045, 0.1), 5, 1.6, 0.3, 2.6, 0.3);
      }
      v.sting -= dt;
      if (v.on > 0.6 && d < 1.9 * v.s * big && v.sting <= 0) { v.sting = 0.7; hero.hurt(9, hx - v.x, hz - v.z); }
    }
    // ---- thorns: a slow pulse that quickens and brightens as something warm comes close
    for (const c of coils) {
      const near = sat((10 - Math.hypot(hx - c.x, hz - c.z)) / 7.5);
      c.ph += dt * (1.4 + 4.5 * near);
      dim(c, (0.4 + 2.2 * near) * (0.78 + 0.22 * Math.sin(c.ph)));
    }
    // ---- the rocks adrift
    for (const r of rocks) {
      r.vel += (-r.off * 5 - r.vel * 1.3) * dt; r.off += r.vel * dt;
      pose(r, 1, 1, Math.sin((t / r.per) * 6.2832 + r.ph) * r.amp + r.off, r.spin * t, r.tilt * Math.sin(t * 0.13 + r.ph));
    }
  },
};
