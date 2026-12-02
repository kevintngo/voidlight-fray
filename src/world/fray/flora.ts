// What grows on the Fray underfoot: sod and tufts of grass, seed stalks, reeds at the water, ferns, weeds, flowers,
// lantern reeds, caps, splinters of crystal and bone, and the loose stones between. Thousands of them, drawn as
// instanced meshes per stretch of land. They are the part of the land that answers: they sway in a wind that gusts,
// lean away from a tread and from the shove of a spell, flare when the hero is near or a pulse runs through the
// ground, and take whatever has been done to the ground under their roots (burnt black and shrivelled with embers at
// the tips while it is hot, rimed white and stiff, tipped over and half sunk where it broke).
//
// No two are to look alike, so nothing is left to one number. Every kind has several makes; each plant has its own
// height and its own girth, leans, opens or draws itself up, turns as it rises and bows its own way (in the shader,
// from the plant's own number); its colour comes from the land (lush here, dry there), from its clump and from itself;
// and it comes up in clumps and drifts, each kind by its own map, thick against rock and by water, thin where the
// ground is walked. Most of the meadow's light sleeps: it shows in drifts, and wakes round whoever walks through.
import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, type Group } from 'three';
import { RNG, TAU, sat, vnoise } from '../../core/math';
import { OCC_PARS, OCC_U } from '../../engine/contact';
import { patch, type Patch } from '../../engine/materials';
import { GLSL_NOISE } from '../../engine/uniforms';
import { LAND_PARS, LAND_U } from '../land';
import type { NavField } from '../nav';
import { ARENAS, BONE, CINDER, CRYSTAL, F_SIZE, F_X0, F_Z0, Field, MEADOW, bridgeGap } from './field';
import { FLARE_GLSL, FRU } from './ground';
import { START } from './props';

// ---------------------------------------------------------------------------------------------- shapes
/** A corner of a shape: where it is and how much of the plant's light it carries. */
type V = readonly [x: number, y: number, z: number, glow: number];
type Span = readonly [number, number];

/**
 * A mesh of the triangles given, brought to stand one unit tall (the planting gives it its height), with every corner
 * that faces share held once. `shade`: 'soft', faces that meet share a normal (leaves, stalks, anything grown);
 * 'flat', each face keeps its own (crystal); 'round', every corner faces straight out from the middle of the thing,
 * and it shades as a lump.
 */
function shape(tris: V[][], shade: 'soft' | 'flat' | 'round' = 'soft'): BufferGeometry {
  let top = 1e-3;
  for (const t of tris) for (const q of t) top = Math.max(top, q[1]);
  const k = 1 / top, p: number[] = [], n: number[] = [], u: number[] = [], at: number[] = [], seen = new Map<string, number>();
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    // the face's normal, as long as the face is big: so a broad face outweighs a sliver where they meet
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (shade === 'flat') { const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    for (const q of [a, b, c]) {
      const x = q[0] * k, y = q[1] * k, z = q[2] * k, key = shade === 'flat' ? '' : `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)},${Math.round(q[3] * 1e3)}`;
      let i = key ? seen.get(key) : undefined;
      if (i === undefined) { i = p.length / 3; p.push(x, y, z); u.push(q[3], sat(y)); n.push(0, 0, 0); if (key) seen.set(key, i); }
      if (shade === 'round') { n[i * 3] = x; n[i * 3 + 1] = y - 0.25; n[i * 3 + 2] = z; } else { n[i * 3] += nx; n[i * 3 + 1] += ny; n[i * 3 + 2] += nz; }
      at.push(i);
    }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (l > 1e-9) { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } else { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2));
  g.setIndex(at);
  g.computeBoundingSphere();
  return g;
}
/** A ring of `n` corners round a point, square to the y axis. */
const ring = (cx: number, cy: number, cz: number, r: number, n: number, glow: number, turn = 0): V[] =>
  Array.from({ length: n }, (_, i) => { const a = turn + (i / n) * TAU; return [cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r, glow] as const; });
/** The wall between two rings, and a cone from a ring to a point. */
const wall = (out: V[][], a: V[], b: V[]): void => { for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; out.push([a[i], b[i], a[j]], [a[j], b[i], b[j]]); } };
const cone = (out: V[][], a: V[], tip: V, up = true): void => { for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; out.push(up ? [a[i], tip, a[j]] : [a[j], tip, a[i]]); } };

/** Where the joints of a stem fall along it, by how many it has. */
const JOINTS: ReadonlyArray<readonly number[]> = [[0, 1], [0, 0.5, 1], [0, 0.4, 0.75, 1], [0, 0.3, 0.55, 0.8, 1], [0, 0.2, 0.4, 0.6, 0.8, 1]];
/**
 * The line a stem takes from (ox, oz): it leaves the ground `tilt` off upright along heading `a`, curls over by
 * `curl` along its length, and may be snapped (`snap`: the fold, at its second joint from the end). One
 * [x, y, z, how far it has turned from upright] per joint.
 */
function stem(ox: number, oz: number, a: number, len: number, tilt: number, curl: number, ts: readonly number[], snap = 0): Array<[number, number, number, number]> {
  const ca = Math.cos(a), sa = Math.sin(a), out: Array<[number, number, number, number]> = [[ox, 0, oz, tilt]];
  let th = tilt, r = 0, y = 0;
  for (let i = 1; i < ts.length; i++) {
    const dt = ts[i] - ts[i - 1];
    th += curl * dt * 0.5; r += Math.sin(th) * dt * len; y = Math.max(y + Math.cos(th) * dt * len, 0.04 * len); th += curl * dt * 0.5;
    if (snap && i === Math.max(1, ts.length - 3)) th += snap;
    out.push([ox + ca * r, y, oz + sa * r, th]);
  }
  return out;
}
/** A blade: a ribbon along a stem, `w` to either side at the root and drawn to a point; its light gathers toward the tip. */
function blade(out: V[][], ox: number, oz: number, a: number, len: number, w: number, tilt: number, curl: number, joints: number, lit = 1, snap = 0): void {
  const ts = JOINTS[joints - 1], st = stem(ox, oz, a, len, tilt, curl, ts, snap), sa = Math.sin(a), ca = Math.cos(a);
  let L: V | null = null, R: V | null = null;
  for (let i = 0; i < st.length; i++) {
    const t = ts[i], p = st[i], g = (t * t * 0.22 + t ** 4 * 0.78) * lit, hw = w * (1 - t * 0.8);
    if (i === st.length - 1) { out.push([L!, R!, [p[0], p[1], p[2], g]]); break; }
    const l: V = [p[0] - sa * hw, p[1], p[2] + ca * hw, g], r: V = [p[0] + sa * hw, p[1], p[2] - ca * hw, g];
    if (L && R) out.push([L, R, l], [R, r, l]);
    L = l; R = r;
  }
}

interface TuftMake {
  n: number; tilt: Span; curl: Span; w: number;
  /** the shortest a blade may be, as a share of the tallest; how many are snapped over; joints to a blade; how far the roots stray */
  short?: number; snaps?: number; joints?: number; root?: number;
}
/** Blades from one root, each arching its own way: some short, some broken over, not all of them carrying light. */
function tuft(seed: number, o: TuftMake): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [], root = o.root ?? 0.03;
  for (let i = 0; i < o.n; i++) {
    const a = (i / o.n) * TAU + rng.range(-0.7, 0.7), len = i === 0 ? 1 : rng.range(o.short ?? 0.5, 1), snap = i > 0 && i <= (o.snaps ?? 0) ? rng.range(1.3, 2.3) : 0;
    const ra = rng.range(0, TAU), rr = Math.sqrt(rng.next()) * root;
    blade(out, Math.cos(ra) * rr, Math.sin(ra) * rr, a, len, o.w * rng.range(0.7, 1.3), rng.range(o.tilt[0], o.tilt[1]), rng.range(o.curl[0], o.curl[1]), o.joints ?? 3,
      snap ? 0.25 : rng.next() < 0.25 ? 0.2 : rng.range(0.55, 1), snap);
  }
  return shape(out);
}
/** Grass gone to seed: thin stalks above a few blades, each stalk nodding under a head that holds a little light. */
function seedGrass(seed: number, stalks: number, nod: Span, blades: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < stalks; i++) {
    const a = rng.range(0, TAU), len = i === 0 ? 1 : rng.range(0.6, 0.92), st = stem(rng.range(-0.03, 0.03), rng.range(-0.03, 0.03), a, len, rng.range(0.03, 0.22), rng.range(nod[0], nod[1]), JOINTS[1]);
    let prev = ring(st[0][0], 0, st[0][2], 0.014, 3, 0);
    for (let j = 1; j < st.length; j++) { const r = ring(st[j][0], st[j][1], st[j][2], 0.012 - j * 0.003, 3, 0.06 * j, j); wall(out, prev, r); prev = r; }
    // the head: a spindle along the way the stalk is going where it ends
    const e = st[st.length - 1], th = e[3], dx = Math.sin(th) * Math.cos(a), dy = Math.cos(th), dz = Math.sin(th) * Math.sin(a), ux = -Math.sin(a), uz = Math.cos(a);
    const vx = dy * uz, vy = dz * ux - dx * uz, vz = -dy * ux, hl = rng.range(0.13, 0.2), hr = rng.range(0.026, 0.04), lit = rng.range(0.6, 1);
    const mid: V[] = [0, 1, 2, 3].map((k) => { const c = Math.cos(k * 1.5708) * hr, s = Math.sin(k * 1.5708) * hr; return [e[0] + dx * hl * 0.4 + ux * c + vx * s, e[1] + dy * hl * 0.4 + vy * s, e[2] + dz * hl * 0.4 + uz * c + vz * s, lit * 0.8] as const; });
    cone(out, mid, [e[0], e[1], e[2], lit * 0.4], false); cone(out, mid, [e[0] + dx * hl, e[1] + dy * hl, e[2] + dz * hl, lit]);
  }
  for (let i = 0; i < blades; i++) blade(out, rng.range(-0.03, 0.03), rng.range(-0.03, 0.03), rng.range(0, TAU), rng.range(0.3, 0.55), 0.03, rng.range(0.15, 0.5), rng.range(0.6, 1.5), 2, 0.3);
  return shape(out);
}
/** Broad leaves lying out from a crown, each folded along its rib. */
function rosette(seed: number, leaves: number, w: number, tilt: Span, heart: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * TAU + rng.range(-0.4, 0.4), len = rng.range(0.6, 1), st = stem(0, 0, a, len, rng.range(tilt[0], tilt[1]), rng.range(0.3, 1), JOINTS[1]);
    const sa = Math.sin(a), ca = Math.cos(a), hw = w * len * rng.range(0.75, 1.25), up = hw * 0.35, B: V = [st[0][0], 0.01, st[0][2], 0], M: V = [st[1][0], st[1][1], st[1][2], 0.25], T: V = [st[2][0], st[2][1], st[2][2], 0.5];
    const L: V = [M[0] - sa * hw, M[1] + up, M[2] + ca * hw, 0.1], R: V = [M[0] + sa * hw, M[1] + up, M[2] - ca * hw, 0.1];
    out.push([B, M, L], [B, R, M], [L, M, T], [M, R, T]);
  }
  // and what is coming up in the middle of it
  for (let i = 0; i < heart; i++) blade(out, 0, 0, rng.range(0, TAU), rng.range(0.5, 0.8), w * 0.3, rng.range(0.05, 0.3), rng.range(0.2, 0.8), 2, 0.6);
  return shape(out);
}
/** Fronds arching out from a crown, cut into leaflets down both sides; a young one may still be curled up in the middle. */
function fern(seed: number, fronds: number, w: number, curled: boolean): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [], ts = [0, 0.14, 0.3, 0.46, 0.62, 0.78, 1];
  for (let i = 0; i < fronds; i++) {
    const young = curled && i === 0, a = (i / fronds) * TAU + rng.range(-0.4, 0.4), len = young ? 0.6 : rng.range(0.7, 1.05);
    const st = stem(0, 0, a, len, young ? 0.1 : rng.range(0.45, 0.9), young ? 3.6 : rng.range(0.8, 1.7), ts), sa = Math.sin(a), ca = Math.cos(a), fw = w * rng.range(0.8, 1.2) * (young ? 0.5 : 1);
    for (let j = 1; j < st.length; j++) {
      const p = st[j - 1], q = st[j], g = 0.1 * ts[j], P: V = [p[0], p[1], p[2], g], Q: V = [q[0], q[1], q[2], g];
      if (j === st.length - 1) { out.push([[p[0] - sa * fw * 0.3, p[1], p[2] + ca * fw * 0.3, g], [p[0] + sa * fw * 0.3, p[1], p[2] - ca * fw * 0.3, g], Q]); break; }
      // a leaflet to either side: its foot on the rib, its point out, forward and a little down
      const hw = fw * Math.sin(Math.PI * Math.min(1, ts[j] * 1.15)) ** 0.6, k = 0.72, F: V = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k, g];
      out.push([P, F, [q[0] - sa * hw, q[1] - hw * 0.25, q[2] + ca * hw, g]], [P, [q[0] + sa * hw, q[1] - hw * 0.25, q[2] - ca * hw, g], F]);
    }
  }
  return shape(out);
}
/** A few flowers on thin stems, each turned its own way: stars held open to the sky, or bells that hang. */
function flowers(seed: number, n: number, bell: boolean): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), len = i === 0 ? 1 : rng.range(0.5, 0.9), ox = rng.range(-0.08, 0.08), oz = rng.range(-0.08, 0.08), ts = JOINTS[1];
    const st = stem(ox, oz, a, len, rng.range(0.05, 0.3), bell ? rng.range(1.2, 2) : rng.range(0.2, 0.8), ts), sa = Math.sin(a), ca = Math.cos(a);
    for (let j = 1; j < st.length; j++) {
      const p = st[j - 1], q = st[j], w0 = 0.022 - (j - 1) * 0.006, w1 = 0.016 - (j - 1) * 0.006;
      const A: V = [p[0] - sa * w0, p[1], p[2] + ca * w0, 0], Bq: V = [p[0] + sa * w0, p[1], p[2] - ca * w0, 0], C: V = [q[0] - sa * w1, q[1], q[2] + ca * w1, 0.05], D: V = [q[0] + sa * w1, q[1], q[2] - ca * w1, 0.05];
      out.push([A, Bq, C], [Bq, D, C]);
    }
    const e = st[st.length - 1], r = rng.range(0.11, 0.17), lit = rng.range(0.6, 1);
    if (bell) {
      // a cup hung mouth down from the end of the stem
      const rim: V[] = ring(e[0], e[1] - r * 1.5, e[2], r * 0.8, 5, lit, rng.range(0, TAU));
      cone(out, rim, [e[0], e[1], e[2], lit * 0.3]);
    } else {
      // five petals round an eye, the whole face tipped a little off level
      const tx = rng.range(-0.4, 0.4), tz = rng.range(-0.4, 0.4), turn = rng.range(0, TAU), eye: V = [e[0], e[1], e[2], lit];
      for (let k = 0; k < 5; k++) {
        const at = (ang: number, rad: number, g: number): V => { const c = Math.cos(ang) * rad, s = Math.sin(ang) * rad; return [e[0] + c, e[1] + c * tx + s * tz + rad * 0.3, e[2] + s, g]; };
        const f = turn + k * 1.2566, tip = at(f, r, lit * 0.55);
        out.push([eye, at(f - 0.34, r * 0.5, lit * 0.8), tip], [eye, tip, at(f + 0.34, r * 0.5, lit * 0.8)]);
      }
    }
    if (rng.next() < 0.7) blade(out, ox, oz, a + rng.range(1, 5), rng.range(0.25, 0.45), 0.035, rng.range(0.4, 0.9), rng.range(0.4, 1.2), 2, 0);
  }
  return shape(out);
}
/** Stalks with a lit bulb hanging at the head of each. */
function bulbs(seed: number, n: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), ca = Math.cos(a), sa = Math.sin(a), h = i === 0 ? 1 : rng.range(0.5, 0.82), k = rng.range(0.1, 0.36) * h, b = rng.range(0.75, 1.25) * (i === 0 ? 1 : 0.8);
    const ox = i === 0 ? 0 : rng.range(-0.06, 0.06), oz = i === 0 ? 0 : rng.range(-0.06, 0.06), at = (t: number): [number, number, number] => [ox + ca * k * t * t, 0.84 * h * t, oz + sa * k * t * t];
    let prev = ring(ox, 0, oz, 0.04, 3, 0);
    for (const t of [0.5, 1]) { const c = at(t), r = ring(c[0], c[1], c[2], 0.034 - t * 0.008, 3, 0.05 * t, t); wall(out, prev, r); prev = r; }
    // the bulb: brightest round its belly, dim over the crown, so it reads as round from above
    const c = at(1), lo = ring(c[0], c[1] - 0.02 * b, c[2], 0.1 * b, 6, 0.8), hi = ring(c[0], c[1] + 0.06 * b, c[2], 0.13 * b, 6, 1, 0.5), top = ring(c[0], c[1] + 0.135 * b, c[2], 0.075 * b, 6, 0.4, 1);
    cone(out, lo, [c[0], c[1] - 0.1 * b, c[2], 0.6], false); wall(out, lo, hi); wall(out, hi, top); cone(out, top, [c[0] + ca * 0.02, c[1] + 0.17 * b, c[2] + sa * 0.02, 0.2]);
  }
  return shape(out);
}
/** Caps on stems, crowded on one foot: the light is in the gills, under the brim. */
function caps(seed: number, n: number, slim: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU), d = i === 0 ? 0 : rng.range(0.3, 0.55), ox = Math.cos(a) * d, oz = Math.sin(a) * d, h = i === 0 ? 1 : rng.range(0.35, 0.75), br = h * rng.range(0.8, 1.15) * slim;
    const la = rng.range(0, TAU), lx = Math.cos(la) * rng.range(0, 0.12) * h, lz = Math.sin(la) * rng.range(0, 0.12) * h;
    wall(out, ring(ox, 0, oz, 0.09 * h, 3, 0), ring(ox + lx, 0.62 * h, oz + lz, 0.065 * h, 3, 0.2));
    const rim = ring(ox + lx, 0.6 * h, oz + lz, 0.46 * br, 6, 0.55, a), top = rim.map((q): V => [q[0], q[1], q[2], 0.09]), mid = ring(ox + lx, 0.84 * h, oz + lz, 0.3 * br, 6, 0.03, a + 0.3);
    cone(out, mid, [ox + lx, h, oz + lz, 0.02]); wall(out, top, mid); cone(out, rim, [ox + lx, 0.66 * h, oz + lz, 1], false);
  }
  return shape(out);
}
/** Leaning prisms crowded on one root, no two alike, lit from within and brightest at the points. */
function shard(seed: number, n: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < n; i++) {
    const len = i === 0 ? 1 : rng.range(0.3, 0.8), lean = i === 0 ? rng.range(0.05, 0.2) : rng.range(0.3, 0.95), turn = (i / n) * TAU + rng.range(-0.6, 0.6), r = (0.07 + 0.07 * len) * rng.range(0.8, 1.2), off = i === 0 ? 0 : rng.range(0.05, 0.16);
    const dx = Math.sin(lean) * Math.cos(turn), dy = Math.cos(lean), dz = Math.sin(lean) * Math.sin(turn), bx = dx * off, bz = dz * off;
    // two directions square to the prism's axis
    const ux = Math.cos(turn + 1.57), uz = Math.sin(turn + 1.57), vx = -dy * uz, vy = dx * uz - dz * ux, vz = dy * ux;
    const at = (t: number, rr: number, glow: number): V[] => [0, 1, 2, 3, 4].map((k) => { const a = k * 1.2566 + 0.6, c = Math.cos(a) * rr, s = Math.sin(a) * rr; return [bx + dx * len * t + ux * c + vx * s, Math.max(0, dy * len * t + vy * s), bz + dz * len * t + uz * c + vz * s, glow] as const; });
    const lo = at(0, r, 0.2), hi = at(rng.range(0.7, 0.85), r * 0.85, 0.75);
    wall(out, hi, lo); cone(out, hi, [bx + dx * len, dy * len, bz + dz * len, 1], false);
  }
  return shape(out, 'flat');
}
/** Dry spikes, kinked: a twig bush, or a spray of splinters. The light, if any, is at the very tips. */
function spike(seed: number, n: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.range(-0.6, 0.6), o1 = rng.range(0.1, 0.25), o2 = rng.range(0.25, 0.6), h = i === 0 ? 1 : rng.range(0.4, 0.9), ca = Math.cos(a), sa = Math.sin(a), k = rng.range(-0.25, 0.25);
    const lo = ring(ca * 0.03, 0, sa * 0.03, 0.04, 3, 0), mid = ring(ca * o1, h * rng.range(0.4, 0.6), sa * o1, 0.028, 3, 0.05, 1);
    wall(out, mid, lo); cone(out, mid, [ca * o2 - sa * k, h, sa * o2 + ca * k, 1], false);
  }
  return shape(out);
}
/** A loose stone, half in the ground: a lump of five uneven sides under an uneven crown. */
function stone(seed: number, flat: number): BufferGeometry {
  const rng = new RNG(seed), out: V[][] = [], n = 5, turn = rng.range(0, TAU), ox = rng.range(-0.15, 0.15), oz = rng.range(-0.15, 0.15);
  const lump = (y: number, r: number, wob: number, sx: number, sz: number): V[] => Array.from({ length: n }, (_, i) => {
    const a = turn + (i / n) * TAU + rng.range(-0.2, 0.2), rr = r * rng.range(1 - wob, 1 + wob); return [sx + Math.cos(a) * rr * flat, y + (y > 0 ? rng.range(-0.1, 0.1) : 0), sz + Math.sin(a) * rr, 0] as const;
  });
  const foot = lump(0, 1, 0.14, 0, 0), crown = lump(0.72, 0.6, 0.25, ox, oz);
  wall(out, crown, foot); cone(out, crown, [ox, 1, oz, 0], false);
  return shape(out, 'round');
}

// ---------------------------------------------------------------------------------------------- the material
// aFx: the plant's own light at full (rgb, HDR) and a number of its own. aSw: how far the wind carries it; how rigid
// it is (crystal and bone do not bend, and shine; 2: a stone, which does neither; -1: a flower, whose light is the
// colour of its petals too); how far it opens (negative: draws
// itself up); and how much of its light it shows unasked (the rest waits for a tread or a pulse).
const floraPatch: Patch = {
  key: 'frayflora',
  uniforms: { ...LAND_U, ...OCC_U, uFrHero: FRU.uFrHero, uFrPulse: FRU.uFrPulse },
  vsPars: 'attribute vec4 aFx, aSw; varying vec4 vFx, vLd, vFl; varying vec3 vFlN; varying float vLit;\n' + GLSL_NOISE + LAND_PARS + FLARE_GLSL,
  vsMove: /* glsl */ `{
    mat3 fm = mat3(instanceMatrix); vec2 rx = instanceMatrix[3].xz;
    vec3 s2 = vec3(dot(fm[0], fm[0]), dot(fm[1], fm[1]), dot(fm[2], fm[2]));
    float hf = uv.y, H = sqrt(s2.y), id = aFx.a, hard = clamp(aSw.y, 0., 1.), stone = step(1.5, aSw.y), own = 1. - hard;
    vec4 ld = landAt(rx); vec2 shove = bendAt(rx);
    float burnt = smoothstep(.08, .5, ld.r), broke = ld.g, frost = smoothstep(.12, .5, ld.a);
    float soft = own*(1. - frost*.85)*(1. - burnt*.5);
    // no two of a kind grow alike: each turns as it rises, opens or draws itself up, and bows its own way
    vec3 lp = transformed;
    float tw = (fract(id*7.31) - .5)*1.5*hf*own, ct = cos(tw), st = sin(tw);
    lp.xz = mat2(ct, st, -st, ct)*lp.xz*(1. + aSw.z*hf*own);
    float bow = fract(id*13.17); bow *= bow*.5*own; float ba = fract(id*29.7)*6.2832;
    lp.xz += vec2(cos(ba), sin(ba))*bow*hf*hf; lp.y *= 1. - (max(aSw.z, 0.)*.3 + bow*.45)*hf*own;
    // a wind that never quite drops, and gusts that cross the land
    float gust = fn(rx*.06 + vec2(uTime*.32, uTime*.2)); gust *= gust;
    float sway = sin(uTime*(1.4 + id) + id*40. + dot(rx, vec2(.35, .27)));
    vec2 lean = vec2(-.82, -.57)*(.06 + gust*.55 + sway*(.05 + gust*.12))*aSw.x*soft;
    // the shove of a spell, and whoever wades through
    lean += shove*1.1*(.25 + .75*soft)*(1. - stone);
    vec2 hd = rx - uFrHero.xy; float hl = length(hd);
    lean += hd/max(hl, .08)*smoothstep(1.3, .25, hl)*.55*soft;
    // what is burnt curls down on itself; what stood on ground that broke tips with its plate and half sinks
    vec2 rd = vec2(cos(id*6.2832), sin(id*6.2832));
    lean += rd*(burnt*.45*(1. - stone) + broke*.7);
    lp.y *= 1. - burnt*.45*(1. - stone);
    vec3 dw = vec3(lean.x, -dot(lean, lean)*.4, lean.y)*(hf*hf*H); dw.y -= broke*.3*H;
    transformed = lp + (dw*fm)/s2;
    vFx = aFx; vLd = ld; vFl = vec4(hf, uv.x, frFlare(rx), aSw.y); vLit = aSw.w;
    vFlN = normalize(mix(vec3(0., 1., 0.), normalize(fm*normal), mix(.4, 1., hard))); }`,
  fsPars: 'varying vec4 vFx, vLd, vFl; varying vec3 vFlN; varying float vLit;' + OCC_PARS,
  fsAlbedo: /* glsl */ `{
    float burnt = smoothstep(.08, .5, vLd.r), frost = smoothstep(.12, .5, vLd.a), hard = clamp(vFl.w, 0., 1.), stone = step(1.5, vFl.w);
    // a blade is dark and brown where it leaves the thatch, and the older ones have dried from the tip down
    vec3 rise = mix(mix(vec3(.46, .4, .34), vec3(1.12), smoothstep(0., .6, vFl.x)), vec3(mix(.5, 1.1, vFl.x)), hard);
    diffuseColor.rgb *= mix(rise, vec3(mix(.55, 1.05, vFl.x)), stone);
    float dry = smoothstep(.68, .98, fract(vFx.a*17.3))*(1. - hard);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.35, .5, .15)))*vec3(1.7, 1.35, .6), dry*smoothstep(.3, .9, vFl.x));
    // a petal is the colour of its light, lit or not
    diffuseColor.rgb = mix(diffuseColor.rgb, vFx.rgb/(max(vFx.r, max(vFx.g, vFx.b)) + .02)*.3, step(vFl.w, -.5)*smoothstep(.2, .6, vFl.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .011, .01), burnt*.94);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .7, .84), frost*(.4 + .45*vFl.x));
    // what stands in it keeps the light off it, as off the ground
    { vec2 frO = occAt(vWPos, vec3(0., 1., 0.)); diffuseColor.rgb *= frO.x*frO.y; } }`,
  fsSurface: 'roughnessFactor = mix(mix(mix(.86, .26, clamp(vFl.w, 0., 1.)), .93, step(1.5, vFl.w)), .3, smoothstep(.12, .5, vLd.a)*.6);',
  fsNormal: 'normal = normalize((viewMatrix*vec4(normalize(vFlN), 0.)).xyz); if (normal.z < 0.) normal = -normal;',
  fsEmissive: /* glsl */ `{
    float alive = (1. - smoothstep(.08, .5, vLd.r))*(1. - smoothstep(.12, .5, vLd.a)*.8);
    totalEmissiveRadiance += vFx.rgb*vFl.y*(vLit*(.6 + .4*sin(uTime*(.6 + vFx.a*.9) + vFx.a*50.)) + min(vFl.z, 2.5)*1.8)*alive;
    totalEmissiveRadiance += vec3(1.6, .45, .08)*smoothstep(.6, 1., vFl.x)*smoothstep(.05, .35, vLd.b)*(.5 + .5*sin(uTime*(4. + vFx.a*5.) + vFx.a*90.))*(1. - step(1.5, vFl.w)); }`,
};

// ---------------------------------------------------------------------------------------------- planting
type RGB = readonly [number, number, number];
/** One thing a biome grows. */
interface Sown {
  kind: number;
  /** plants to the square metre where it stands thickest, and the map its patches follow: a noise of this grain, and the band of it they fill */
  dens: number; seed: number; grain: number; lo: number; hi: number;
  /** height (m), and girth against what that height would give it */
  s: Span; girth?: Span;
  /** its colour where the land is lush, and where it is dry */
  col: RGB; dry?: RGB;
  /** its light at full, a second hue it drifts to across the land, and how much of it shows unasked: everywhere, and more in its drifts */
  glow: RGB; glow2?: RGB; gain: number; lit?: Span;
  sway: number; rigid: number;
  /** it comes up in clumps: how few and how many to a clump, and how far they stray (m) */
  clump?: readonly [number, number, number];
  /** the most it leans, and how far it opens (negative: draws itself up) */
  tilt?: number; splay?: Span;
  /** how it takes to water near by and to something to grow against; the share of it that survives being walked on; only at the water's edge */
  wet?: number; crowd?: number; open?: number; shore?: boolean;
  /** the share of it standing dead, and how much of its height is in the ground */
  dead?: number; sink?: number;
  alt?: { glow: RGB; chance: number };
}

const SOD = 0, TUFT = 1, STIFF = 2, SEED = 3, WEED = 4, FERN = 5, FLOWER = 6, BULB = 7, CAP = 8, SHARD = 9, SPIKE = 10, STONE = 11;
/** Every make of every kind. */
const makes = (): BufferGeometry[][] => [
  /* SOD */ [5, 6, 7, 9, 6, 8].map((n, i) => tuft(300 + i * 17, { n, tilt: [0.1, 0.75], curl: [0.3, 1.4], w: 0.1, joints: 1, short: 0.4, root: 0.9 })),
  /* TUFT */ [
    tuft(101, { n: 7, tilt: [0.15, 0.5], curl: [0.5, 1.3], w: 0.05 }),
    tuft(117, { n: 4, tilt: [0.03, 0.2], curl: [0.1, 0.5], w: 0.04, short: 0.6 }),
    tuft(131, { n: 9, tilt: [0.25, 0.7], curl: [1, 2], w: 0.036, short: 0.45 }),
    tuft(149, { n: 5, tilt: [0.1, 0.6], curl: [0.4, 1.6], w: 0.055, snaps: 1 }),
    tuft(163, { n: 6, tilt: [0.1, 0.45], curl: [0.3, 1], w: 0.045, short: 0.3, snaps: 1 }),
    tuft(181, { n: 8, tilt: [0.4, 0.9], curl: [0.6, 1.2], w: 0.065, short: 0.5 }),
    tuft(199, { n: 3, tilt: [0.05, 0.3], curl: [0.2, 0.9], w: 0.05, short: 0.5 }),
    tuft(211, { n: 6, tilt: [0.08, 0.35], curl: [0.8, 1.9], w: 0.04, short: 0.6, snaps: 2 }),
  ],
  /* STIFF */ [6, 4, 8, 5, 3].map((n, i) => tuft(202 + i * 23, { n, tilt: [0.04, 0.4], curl: [0, 0.3], w: 0.045, joints: 2, short: 0.35, root: 0.08 + i * 0.05, snaps: i === 3 ? 1 : 0 })),
  /* SEED */ [seedGrass(401, 1, [0.2, 0.6], 2), seedGrass(419, 2, [0.3, 0.9], 3), seedGrass(433, 3, [0.7, 1.4], 2), seedGrass(457, 1, [0.9, 1.5], 3)],
  /* WEED */ [rosette(501, 5, 0.26, [0.9, 1.3], 0), rosette(523, 7, 0.15, [0.8, 1.35], 1), rosette(541, 4, 0.32, [0.7, 1.2], 2), rosette(557, 6, 0.2, [1, 1.4], 0)],
  /* FERN */ [fern(311, 5, 0.1, false), fern(331, 7, 0.085, false), fern(347, 4, 0.12, true), fern(367, 6, 0.095, true)],
  /* FLOWER */ [flowers(601, 3, false), flowers(617, 2, false), flowers(631, 4, false), flowers(647, 3, true), flowers(659, 2, true)],
  /* BULB */ [bulbs(701, 1), bulbs(719, 1), bulbs(733, 2), bulbs(751, 2), bulbs(769, 1)],
  /* CAP */ [caps(801, 1, 1), caps(821, 3, 1), caps(839, 2, 0.7), caps(853, 4, 0.9)],
  /* SHARD */ [shard(41, 5), shard(77, 3), shard(113, 1), shard(151, 7), shard(193, 4), shard(229, 2)],
  /* SPIKE */ [spike(977, 4), spike(431, 3), spike(557, 6), spike(683, 2)],
  /* STONE */ [stone(901, 1), stone(919, 1.35), stone(937, 0.8), stone(953, 1.2)],
];

const GROWS: Record<number, Sown[]> = {
  [MEADOW]: [
    { kind: SOD, dens: 4.4, seed: 60, grain: 0.085, lo: 0.3, hi: 0.5, s: [0.07, 0.16], girth: [0.9, 1.7], col: [0.05, 0.14, 0.085], dry: [0.15, 0.14, 0.055], glow: [0.04, 0.6, 0.48], glow2: [0.08, 0.7, 0.25], gain: 0.4, lit: [0, 0.3],
      sway: 0.7, rigid: 0, clump: [3, 7, 0.5], tilt: 0.2, splay: [-0.1, 0.5], wet: 0.6, crowd: 0.4, open: 0.8, dead: 0.12 },
    { kind: TUFT, dens: 2.8, seed: 61, grain: 0.11, lo: 0.34, hi: 0.6, s: [0.18, 0.52], girth: [0.7, 1.4], col: [0.07, 0.19, 0.13], dry: [0.2, 0.185, 0.07], glow: [0.05, 0.75, 0.6], glow2: [0.12, 0.85, 0.3], gain: 1.3, lit: [0.02, 1],
      sway: 1, rigid: 0, clump: [2, 6, 0.55], tilt: 0.28, splay: [-0.3, 0.55], wet: 0.8, crowd: 1.3, open: 0.3, dead: 0.1 },
    { kind: SEED, dens: 0.55, seed: 76, grain: 0.07, lo: 0.5, hi: 0.7, s: [0.5, 1], girth: [0.8, 1.3], col: [0.09, 0.17, 0.1], dry: [0.2, 0.18, 0.08], glow: [0.5, 0.85, 0.45], glow2: [0.2, 0.8, 0.75], gain: 1, lit: [0.06, 0.8],
      sway: 1.3, rigid: 0, clump: [2, 5, 0.6], tilt: 0.2, splay: [-0.2, 0.3], crowd: 1.6, open: 0.06, dead: 0.2 },
    // reeds, at the water and nowhere else
    { kind: SEED, dens: 2.2, seed: 77, grain: 0.3, lo: 0.2, hi: 0.5, s: [0.6, 1.25], girth: [0.8, 1.2], col: [0.05, 0.14, 0.11], dry: [0.12, 0.14, 0.09], glow: [0.1, 0.6, 1], glow2: [0.1, 0.9, 0.8], gain: 1.2, lit: [0.25, 0.6],
      sway: 1.1, rigid: 0, clump: [2, 4, 0.4], tilt: 0.14, splay: [-0.3, 0.1], wet: 1, open: 0.2, shore: true, dead: 0.1 },
    { kind: WEED, dens: 0.6, seed: 78, grain: 0.17, lo: 0.5, hi: 0.72, s: [0.05, 0.12], girth: [0.8, 1.3], col: [0.04, 0.13, 0.075], dry: [0.11, 0.12, 0.05], glow: [0.04, 0.6, 0.4], gain: 0.5, lit: [0, 0.2],
      sway: 0.3, rigid: 0, clump: [1, 3, 0.5], tilt: 0.15, splay: [-0.1, 0.2], crowd: 0.8, open: 0.6, dead: 0.06 },
    { kind: FERN, dens: 0.45, seed: 62, grain: 0.11, lo: 0.42, hi: 0.7, s: [0.22, 0.6], girth: [0.8, 1.3], col: [0.035, 0.1, 0.065], dry: [0.1, 0.1, 0.045], glow: [0.02, 0.4, 0.3], gain: 0.6, lit: [0.1, 0.6],
      sway: 0.7, rigid: 0, clump: [1, 3, 0.7], tilt: 0.2, splay: [-0.2, 0.3], wet: 0.5, crowd: 2.2, open: 0.2, dead: 0.08 },
    { kind: FLOWER, dens: 0.8, seed: 79, grain: 0.065, lo: 0.6, hi: 0.72, s: [0.16, 0.4], girth: [0.8, 1.3], col: [0.06, 0.15, 0.1], glow: [0.6, 0.85, 1], glow2: [0.75, 0.4, 1], gain: 0.8, lit: [0.3, 0.5],
      sway: 0.9, rigid: -1, clump: [3, 7, 1], tilt: 0.2, splay: [-0.1, 0.3], open: 0.25, alt: { glow: [1, 0.7, 0.2], chance: 0.08 } },
    { kind: BULB, dens: 0.75, seed: 63, grain: 0.11, lo: 0.6, hi: 0.78, s: [0.4, 1.05], girth: [0.8, 1.25], col: [0.06, 0.1, 0.08], glow: [0.15, 1, 0.7], glow2: [0.1, 0.75, 1], gain: 2.4, lit: [0.75, 0.4],
      sway: 0.8, rigid: 0, clump: [1, 2, 0.7], tilt: 0.15, splay: [-0.1, 0.2], open: 0.25, alt: { glow: [0.95, 0.8, 0.25], chance: 0.1 } },
    { kind: CAP, dens: 0.45, seed: 64, grain: 0.11, lo: 0.62, hi: 0.8, s: [0.1, 0.34], girth: [0.8, 1.3], col: [0.12, 0.1, 0.13], glow: [0.1, 0.7, 1], glow2: [0.3, 0.4, 1], gain: 1.6, lit: [0.6, 0.5],
      sway: 0.15, rigid: 0.2, clump: [1, 4, 0.35], tilt: 0.3, crowd: 2, open: 0.3 },
    { kind: STONE, dens: 0.5, seed: 80, grain: 0.23, lo: 0.45, hi: 0.7, s: [0.03, 0.1], girth: [0.9, 1.5], col: [0.085, 0.095, 0.11], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 2, clump: [1, 4, 0.5], tilt: 0.35, crowd: 1.5, open: 0.9, sink: 0.3 },
  ],
  [CINDER]: [
    // what burnt down to the root, and what is left standing of it
    { kind: SOD, dens: 2.4, seed: 92, grain: 0.13, lo: 0.4, hi: 0.62, s: [0.04, 0.11], girth: [0.9, 1.6], col: [0.1, 0.085, 0.075], dry: [0.15, 0.13, 0.11], glow: [1, 0.25, 0.04], gain: 0.3, lit: [0, 0.5],
      sway: 0.4, rigid: 0.3, clump: [2, 6, 0.5], tilt: 0.3, splay: [0, 0.7], crowd: 0.6, open: 0.7, dead: 0.3 },
    { kind: STIFF, dens: 2.4, seed: 150, grain: 0.11, lo: 0.38, hi: 0.66, s: [0.1, 0.42], girth: [0.7, 1.4], col: [0.085, 0.07, 0.06], dry: [0.16, 0.14, 0.12], glow: [1, 0.3, 0.05], glow2: [1, 0.12, 0.03], gain: 0.8, lit: [0.2, 1],
      sway: 0.6, rigid: 0.3, clump: [2, 6, 0.5], tilt: 0.3, splay: [-0.2, 0.6], crowd: 1, open: 0.7, dead: 0.25 },
    { kind: SPIKE, dens: 0.5, seed: 66, grain: 0.11, lo: 0.5, hi: 0.75, s: [0.25, 0.9], girth: [0.7, 1.4], col: [0.055, 0.042, 0.036], dry: [0.09, 0.08, 0.07], glow: [1.2, 0.35, 0.06], gain: 1.6, lit: [0.15, 0.85],
      sway: 0.25, rigid: 0.6, clump: [1, 3, 0.6], tilt: 0.3, crowd: 1, open: 0.45 },
    { kind: SEED, dens: 0.25, seed: 81, grain: 0.09, lo: 0.52, hi: 0.72, s: [0.35, 0.8], girth: [0.8, 1.2], col: [0.045, 0.036, 0.03], glow: [1.3, 0.4, 0.06], gain: 1.2, lit: [0, 1],
      sway: 0.8, rigid: 0.2, clump: [1, 4, 0.5], tilt: 0.3, splay: [-0.1, 0.4], open: 0.1 },
    { kind: SHARD, dens: 0.2, seed: 67, grain: 0.11, lo: 0.58, hi: 0.8, s: [0.12, 0.5], girth: [0.7, 1.4], col: [0.02, 0.02, 0.026], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 1, clump: [1, 4, 0.4], tilt: 0.35, open: 0.4 },
    { kind: STONE, dens: 1.6, seed: 82, grain: 0.19, lo: 0.38, hi: 0.64, s: [0.03, 0.13], girth: [0.9, 1.5], col: [0.066, 0.056, 0.052], dry: [0.1, 0.068, 0.056], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 2, clump: [2, 6, 0.6], tilt: 0.4, crowd: 1.5, open: 0.9, sink: 0.3 },
  ],
  [CRYSTAL]: [
    { kind: SHARD, dens: 0.3, seed: 68, grain: 0.11, lo: 0.5, hi: 0.74, s: [0.3, 0.95], girth: [0.7, 1.3], col: [0.1, 0.08, 0.2], glow: [0.85, 0.22, 1], glow2: [0.22, 0.3, 1], gain: 1.1, lit: [0.45, 0.65],
      sway: 0, rigid: 1, clump: [1, 3, 0.5], tilt: 0.3, crowd: 1, open: 0.5, alt: { glow: [0.2, 0.6, 0.85], chance: 0.15 } },
    // seedlings: sprays of small points, crowded
    { kind: SHARD, dens: 1.5, seed: 75, grain: 0.14, lo: 0.42, hi: 0.68, s: [0.06, 0.3], girth: [0.6, 1.5], col: [0.12, 0.1, 0.22], glow: [0.85, 0.25, 1], glow2: [0.22, 0.32, 1], gain: 0.9, lit: [0.2, 0.9],
      sway: 0, rigid: 1, clump: [3, 9, 0.55], tilt: 0.5, crowd: 0.6, open: 0.75, alt: { glow: [0.2, 0.6, 0.85], chance: 0.15 } },
    { kind: STIFF, dens: 2.4, seed: 69, grain: 0.1, lo: 0.4, hi: 0.68, s: [0.1, 0.4], girth: [0.7, 1.4], col: [0.3, 0.36, 0.5], dry: [0.4, 0.42, 0.46], glow: [0.3, 0.45, 0.8], gain: 0.35, lit: [0.2, 0.8],
      sway: 0.5, rigid: 0.55, clump: [2, 6, 0.5], tilt: 0.25, splay: [-0.2, 0.5], crowd: 0.8, open: 0.6, dead: 0.15 },
    { kind: SOD, dens: 2, seed: 93, grain: 0.12, lo: 0.42, hi: 0.64, s: [0.04, 0.11], girth: [0.9, 1.6], col: [0.24, 0.29, 0.4], dry: [0.32, 0.33, 0.36], glow: [0.3, 0.45, 0.8], gain: 0.2, lit: [0, 0.5],
      sway: 0.4, rigid: 0.4, clump: [2, 6, 0.5], tilt: 0.2, splay: [-0.1, 0.5], open: 0.7, dead: 0.15 },
    // frost flowers
    { kind: FLOWER, dens: 0.45, seed: 83, grain: 0.07, lo: 0.6, hi: 0.72, s: [0.12, 0.3], girth: [0.8, 1.3], col: [0.2, 0.24, 0.34], glow: [0.55, 0.7, 1.1], glow2: [0.65, 0.4, 1.1], gain: 0.8, lit: [0.35, 0.5],
      sway: 0.2, rigid: -1, clump: [2, 6, 0.8], tilt: 0.2, open: 0.25 },
    { kind: STONE, dens: 0.9, seed: 84, grain: 0.2, lo: 0.42, hi: 0.68, s: [0.03, 0.12], girth: [0.85, 1.5], col: [0.085, 0.085, 0.125], dry: [0.14, 0.16, 0.22], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 2, clump: [2, 6, 0.6], tilt: 0.4, crowd: 1.2, open: 0.85, sink: 0.35 },
  ],
  [BONE]: [
    { kind: SOD, dens: 3, seed: 85, grain: 0.1, lo: 0.38, hi: 0.6, s: [0.05, 0.13], girth: [0.9, 1.6], col: [0.29, 0.25, 0.16], dry: [0.19, 0.18, 0.16], glow: [0, 0, 0], gain: 0, sway: 0.8, rigid: 0, clump: [2, 6, 0.5], tilt: 0.2, splay: [-0.1, 0.6], crowd: 0.8, open: 0.75, dead: 0.3 },
    { kind: TUFT, dens: 1.8, seed: 70, grain: 0.11, lo: 0.36, hi: 0.66, s: [0.2, 0.62], girth: [0.55, 1.1], col: [0.36, 0.31, 0.19], dry: [0.17, 0.16, 0.15], glow: [0, 0, 0], gain: 0, sway: 1.3, rigid: 0, clump: [2, 6, 0.6], tilt: 0.3, splay: [-0.25, 0.7], crowd: 1.6, open: 0.25, dead: 0.3 },
    { kind: SEED, dens: 0.3, seed: 86, grain: 0.08, lo: 0.5, hi: 0.72, s: [0.5, 1], girth: [0.8, 1.2], col: [0.34, 0.29, 0.19], dry: [0.26, 0.25, 0.22], glow: [0, 0, 0], gain: 0, sway: 1.4, rigid: 0, clump: [2, 5, 0.6], tilt: 0.25, splay: [-0.2, 0.3], crowd: 1.5, open: 0.06 },
    { kind: WEED, dens: 0.22, seed: 87, grain: 0.15, lo: 0.52, hi: 0.74, s: [0.05, 0.12], girth: [0.8, 1.3], col: [0.17, 0.17, 0.13], glow: [0, 0, 0], gain: 0, sway: 0.3, rigid: 0, clump: [1, 3, 0.5], tilt: 0.15, open: 0.5, dead: 0.2 },
    { kind: SPIKE, dens: 0.35, seed: 71, grain: 0.11, lo: 0.52, hi: 0.8, s: [0.14, 0.6], girth: [0.7, 1.4], col: [0.32, 0.29, 0.23], dry: [0.24, 0.23, 0.21], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 1, clump: [1, 4, 0.5], tilt: 0.5, crowd: 1.2, open: 0.3 },
    // chips of bone
    { kind: STONE, dens: 1.1, seed: 88, grain: 0.2, lo: 0.4, hi: 0.66, s: [0.03, 0.11], girth: [0.9, 1.8], col: [0.33, 0.3, 0.24], dry: [0.2, 0.19, 0.17], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 2, clump: [2, 7, 0.7], tilt: 0.5, crowd: 1.2, open: 0.9, sink: 0.25 },
    { kind: CAP, dens: 0.25, seed: 72, grain: 0.11, lo: 0.66, hi: 0.82, s: [0.1, 0.3], girth: [0.8, 1.3], col: [0.25, 0.22, 0.24], glow: [0.5, 0.3, 0.9], gain: 0.8, lit: [0.6, 0.5], sway: 0.15, rigid: 0.2, clump: [1, 4, 0.35], tilt: 0.3, crowd: 2, open: 0.3 },
    { kind: BULB, dens: 0.14, seed: 73, grain: 0.11, lo: 0.7, hi: 0.85, s: [0.55, 1.1], col: [0.16, 0.15, 0.15], glow: [0.7, 0.75, 1], gain: 1.2, lit: [0.8, 0.3], sway: 0.9, rigid: 0, clump: [1, 3, 0.5], tilt: 0.15, open: 0.2 },
  ],
  // bare rock: a little grass in the joints, and what has come off the rock
  [-1]: [
    { kind: TUFT, dens: 0.3, seed: 74, grain: 0.11, lo: 0.4, hi: 0.7, s: [0.14, 0.36], girth: [0.7, 1.3], col: [0.06, 0.09, 0.08], dry: [0.12, 0.12, 0.08], glow: [0.05, 0.6, 0.5], gain: 0.3, lit: [0.1, 0.9],
      sway: 1, rigid: 0, clump: [1, 4, 0.35], tilt: 0.25, splay: [-0.2, 0.5], crowd: 1.5, open: 0.4, dead: 0.25 },
    { kind: SOD, dens: 0.5, seed: 89, grain: 0.14, lo: 0.5, hi: 0.72, s: [0.05, 0.12], girth: [0.9, 1.5], col: [0.05, 0.085, 0.07], dry: [0.11, 0.11, 0.07], glow: [0.04, 0.5, 0.4], gain: 0.25, lit: [0, 0.3], sway: 0.7, rigid: 0, clump: [2, 5, 0.4], open: 0.6, dead: 0.2 },
    { kind: STONE, dens: 0.6, seed: 91, grain: 0.2, lo: 0.42, hi: 0.68, s: [0.03, 0.12], girth: [0.9, 1.6], col: [0.085, 0.09, 0.105], glow: [0, 0, 0], gain: 0, sway: 0, rigid: 2, clump: [2, 6, 0.6], tilt: 0.4, crowd: 1.2, open: 0.8, sink: 0.3 },
  ],
};

// One mesh per make and stretch of land, culled as one. A draw costs more here than the few thousand triangles it
// carries, so the stretches are big: the grasses by quarters of the map, everything sparser as one lot.
const QUARTER = F_SIZE / 2;
interface Bin { m: number[]; c: number[]; fx: number[]; sw: number[] }
const sstep = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a: RGB, b: RGB, k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const RING8: ReadonlyArray<readonly [number, number]> = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.7854), Math.sin(i * 0.7854)] as const);

/**
 * Sow the land (after the big things stand, so nothing grows through them) and hang the meshes under `group`.
 * Returns how many plants, and how many triangles they come to.
 */
export function plantFlora(group: Group, nav: NavField): { count: number; tris: number } {
  const kinds = makes(), geos = kinds.flat(), first: number[] = [];
  kinds.reduce((n, k, i) => { first[i] = n; return n + k.length; }, 0);
  const mat = patch(new MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: DoubleSide, envMapIntensity: 0.5 }), floraPatch);
  const bins = new Map<number, Bin>(), rng = new RNG(90417), w = [0, 0, 0, 0];
  const arenas = Object.values(ARENAS);
  let count = 0;

  /** One plant of `g` at a spot, `size` tall: of whichever make, with its own girth, lean, colour and light. */
  const plant = (g: Sown, px: number, pz: number, size: number, lush: number, dryK: number, drift: number, hue: number): void => {
    if (Field.edge(px, pz) > -0.7 || Field.wet(px, pz) > 0.3 || !nav.free(px, pz, 0.12)) return;
    const dead = rng.next() < (g.dead ?? 0), make = first[g.kind] + Math.floor(rng.next() * kinds[g.kind].length) % kinds[g.kind].length;
    const h = size * (dead ? 0.75 : 1), gs = g.girth ?? [0.8, 1.25], gi = h * (gs[0] + (gs[1] - gs[0]) * rng.next()) * (dead ? 1.2 : 1);
    // turned, then tipped over about some level line
    const yaw = rng.range(0, TAU), tip = (g.tilt ?? 0.12) * rng.next() ** 1.5 * (dead ? 1.6 : 1), ta = rng.range(0, TAU), ax = Math.cos(ta), az = Math.sin(ta), ct = Math.cos(tip), st = Math.sin(tip);
    const key = make * 64 + (g.kind <= STIFF ? Math.floor((pz - F_Z0) / QUARTER) * 2 + Math.floor((px - F_X0) / QUARTER) : 0);
    let b = bins.get(key); if (!b) { b = { m: [], c: [], fx: [], sw: [] }; bins.set(key, b); }
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const [vx, vy, vz, sc] of [[cy, 0, -sy, gi], [0, 1, 0, h], [sy, 0, cy, gi]] as const) {
      const d = (ax * vx + az * vz) * (1 - ct);
      b.m.push((vx * ct - az * vy * st + ax * d) * sc, (vy * ct + (az * vx - ax * vz) * st) * sc, (vz * ct + ax * vy * st + az * d) * sc, 0);
    }
    b.m.push(px, Field.y(px, pz) - 0.02 - (g.sink ?? 0) * h, pz, 1);
    // its colour: the land's, then its own
    const tone = (0.68 + 0.64 * lush) * rng.range(0.82, 1.2);
    let c = mix3(g.col, g.dry ?? g.col, sat(dryK * rng.range(0.5, 1.2)));
    if (dead) { const v = (c[0] + c[1] + c[2]) / 3; c = mix3(c, [v * 1.5 + 0.03, v * 1.25 + 0.025, v * 0.7 + 0.012], 0.85); }
    b.c.push(c[0] * tone * rng.range(0.9, 1.1), c[1] * tone * rng.range(0.92, 1.08), c[2] * tone * rng.range(0.88, 1.12));
    // its light: what it holds, and how much of that it shows unasked
    const hold = g.alt && rng.next() < g.alt.chance ? g.alt.glow : mix3(g.glow, g.glow2 ?? g.glow, sat(hue + rng.range(-0.2, 0.2))), gain = dead ? 0 : g.gain * rng.range(0.6, 1.3), lit = g.lit ?? [1, 0];
    const show = lit[0] * rng.range(0.6, 1.2) + lit[1] * (drift * (rng.next() < 0.75 ? rng.range(0.5, 1.3) : rng.range(0, 0.25)) + (rng.next() < 0.03 ? 0.7 : 0));
    b.fx.push(hold[0] * gain, hold[1] * gain, hold[2] * gain, rng.next());
    const sp = g.splay ?? [-0.15, 0.3];
    b.sw.push(g.sway * rng.range(0.55, 1.45), g.rigid, sp[0] + (sp[1] - sp[0]) * rng.next() + (dead ? 0.5 : 0), show);
    count++;
  };

  for (let j = 0; j < F_SIZE; j++) for (let i = 0; i < F_SIZE; i++) {
    const x = F_X0 + i + 0.5, z = F_Z0 + j + 0.5;
    if (Field.edge(x, z) > -0.4) continue;
    // which biome's growth this square metre takes: by its share of the ground
    const rim = Field.rim(x, z); let sum = 0;
    for (let b = 0; b < 4; b++) { w[b] = Field.weight(x, z, b) * rim; sum += w[b]; }
    let biome = -1, pick = rng.next() * Math.max(1, sum);
    for (let b = 0; b < 4; b++) { if (pick < w[b]) { biome = b; break; } pick -= w[b]; }
    // how walked on the spot is: the fighting grounds, where the hero arrives, the bridges
    let trod = sat(1 - (Math.hypot(x - START[0], z - START[1]) - 2) / 3) * 0.8;
    for (const a of arenas) trod = Math.max(trod, 1 - sat((Math.hypot(x - a[0], z - a[1]) - a[2] + 3) / 4));
    trod = Math.max(trod, sstep(-0.3, -2.2, bridgeGap(x, z)) * 0.85);
    // water close by; and something standing close by to grow up against
    let moist = 0;
    for (const [cx, cz] of RING8) moist = Math.max(moist, Field.wet(x + cx * 1.5, z + cz * 1.5), Field.wet(x + cx * 3, z + cz * 3) * 0.55);
    moist = sstep(0.1, 0.6, moist);
    const near = !nav.free(x, z, 0.12) || !nav.free(x, z, 0.9) ? 1 : nav.free(x, z, 1.9) ? 0 : 0.45;
    // the land's own colour hereabouts: lush or lean, and dry in patches (never by water)
    const lush = sat(vnoise(x * 0.045, z * 0.045, 811) * 0.65 + vnoise(x * 0.17, z * 0.17, 812) * 0.35 + moist * 0.25);
    const dryK = sstep(0.48, 0.72, vnoise(x * 0.07 + 31, z * 0.07 + 17, 813) * 0.7 + vnoise(x * 0.31, z * 0.31, 814) * 0.3) * (1 - moist);
    for (const g of GROWS[biome]) {
      const patchy = sstep(g.lo, g.hi, vnoise(x * g.grain, z * g.grain, g.seed) * 0.7 + vnoise(x * g.grain * 3.4, z * g.grain * 3.4, g.seed + 40) * 0.3);
      if (patchy <= 0) continue;
      const open = g.open ?? 0.3, kids = g.clump ? (g.clump[0] + g.clump[1]) * 0.5 : 1;
      let n = g.dens * patchy * (1 - trod * (1 - open)) * (g.shore ? moist : 1 + (g.wet ?? 0) * moist) * (1 + (g.crowd ?? 0) * near) / kids;
      n = Math.floor(n) + (rng.next() < n % 1 ? 1 : 0);
      for (; n > 0; n--) {
        // a clump: one root picks the spot and the stature, the rest come up round it, smaller the farther out
        const cx = x + rng.range(-0.5, 0.5), cz = z + rng.range(-0.5, 0.5), tall = rng.next() ** 1.6;
        const size = (g.s[0] + (g.s[1] - g.s[0]) * tall) * (1 + 0.3 * near * Math.min(1, g.crowd ?? 0) + 0.2 * moist * Math.min(1, g.wet ?? 0)) * (0.82 + 0.36 * lush) * (1 - trod * 0.35 * (1 - open));
        // where its kind keeps its light awake, and which of its two hues it has here
        const drift = sstep(0.5, 0.66, vnoise(cx * 0.06, cz * 0.06, g.seed + 500) * 0.72 + vnoise(cx * 0.23, cz * 0.23, g.seed + 501) * 0.28);
        const hue = sstep(0.36, 0.64, vnoise(cx * 0.04, cz * 0.04, g.seed + 600));
        const k = g.clump ? rng.int(g.clump[0], g.clump[1]) : 1, reach = g.clump ? g.clump[2] * (0.6 + 0.8 * tall) : 0;
        for (let c = 0; c < k; c++) {
          const d = c === 0 ? 0 : rng.next() ** 0.8, a = rng.range(0, TAU);
          plant(g, cx + Math.cos(a) * d * reach, cz + Math.sin(a) * d * reach, size * (c === 0 ? 1 : (1.05 - 0.55 * d) * rng.range(0.8, 1.15)), lush, dryK, drift, hue);
        }
      }
    }
  }
  let tris = 0;
  for (const [key, b] of bins) {
    const base = geos[key >> 6], n = b.m.length / 16, g = new BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, base.getAttribute(name));
    g.setIndex(base.index);
    g.setAttribute('aFx', new InstancedBufferAttribute(new Float32Array(b.fx), 4)); g.setAttribute('aSw', new InstancedBufferAttribute(new Float32Array(b.sw), 4));
    g.boundingSphere = base.boundingSphere;
    const mesh = new InstancedMesh(g, mat, n);
    mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(b.m), 16); mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(b.c), 3);
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    group.add(mesh);
    tris += n * base.index!.count / 3;
  }
  return { count, tris };
}
