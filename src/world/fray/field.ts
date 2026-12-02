// The Fray as numbers: where there is land, how high it stands and what it is made of. Everything else reads this one
// field: the ground mesh and its cliffs, the nav, the flora, the mist, and the spells that ask what they are standing on.
// It is worked out once on a quarter-metre grid; the shaders read it as two textures, the game as the arrays behind them,
// so the two can never disagree about where a biome ends.
import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat, UnsignedByteType, Vector4 } from 'three';
import { clamp, sat, vnoise } from '../../core/math';
import type { Biome } from '../land';

export const F_X0 = -80, F_Z0 = -80, F_SIZE = 160, F_N = 640, F_CELL = F_SIZE / F_N;

/** Biome order in the weight map's channels. */
export const MEADOW = 0, CINDER = 1, CRYSTAL = 2, BONE = 3;
const NAMES: Biome[] = ['meadow', 'cinder', 'crystal', 'bone'];

/** The open fighting grounds: x, z, radius. Scenery keeps to their rims and the ground lies flatter inside. */
export const ARENAS = {
  meadow: [-1, 40, 10], bone: [0, 0, 10.5], cinder: [42, -16, 10], crystal: [-42, -20, 10],
} as const satisfies Record<string, readonly [number, number, number]>;

// ---- the islands: discs that melt into one another, by biome (-1: bare rock)
type Blob = readonly [x: number, z: number, r: number, biome: number];
const BLOBS: Blob[] = [
  // the Glowmeadow, south
  [0, 42, 17, MEADOW], [-15, 38, 12, MEADOW], [15, 40, 12, MEADOW], [3, 57, 9, MEADOW], [-24, 47, 8, MEADOW], [25, 48, 7.5, MEADOW], [-8, 30, 7, MEADOW], [10, 31, 7, MEADOW],
  // the Boneyard, the heart
  [0, 0, 15, BONE], [-9, -9, 9, BONE], [9, 8, 8, BONE], [10, -10, 8.5, BONE],
  // the Cinder Reach, east and north-east
  [42, -16, 17, CINDER], [53, -4, 10, CINDER], [33, -31, 11, CINDER], [56, -25, 9, CINDER], [38, 3, 9, CINDER], [27, -12, 8.5, CINDER],
  // the Crystal Shelf, north-west
  [-42, -20, 17, CRYSTAL], [-54, -8, 10, CRYSTAL], [-33, -36, 11, CRYSTAL], [-56, -28, 9, CRYSTAL], [-37, -2, 9, CRYSTAL],
  // bare rock: the north spur, and the two islets that close the ring
  [-4, -41, 9, -1], [8, -37, 8, -1], [31, 26, 8, -1], [-31, 24, 8, -1],
];
/** Natural bridges: a neck of rock from a to b, `r` to either side. */
export const BRIDGES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [1, 25, 0, 13, 3.9],          // meadow -> boneyard, the broad way in
  [-13, 27, -11, 11, 3.3],      // and a second, west of it
  [-15, -6, -30, -10, 3.5],     // boneyard -> crystal shelf
  [-24, -38, -11, -40, 3.4],    // crystal shelf -> north spur
  [14, -36, 24, -32, 3.4],      // north spur -> cinder reach
  [26, 42, 30, 32, 3.3],        // meadow -> east islet
  [32, 20, 37, 10, 3.3],        // east islet -> cinder reach
  [-27, 41, -30, 30, 3.3],      // meadow -> west islet
  [-32, 18, -36, 5, 3.3],       // west islet -> crystal shelf
];
/** Holes worn through an island: you look down through them. Discs, or a rift from a to b. */
const HOLES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-11, 51, -11, 51, 3.6], [46, -29, 52, -15, 1.7], [-50, -15, -47, -12, 3.0], [20, 44, 21, 45, 2.4],
];

const fbm = (x: number, z: number, s: number): number => vnoise(x, z, s) * 0.5 + vnoise(x * 2.03 + 13.1, z * 2.03 + 7.7, s) * 0.3 + vnoise(x * 4.1 + 3.3, z * 4.1 + 9.1, s) * 0.2;
const smin = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const sstep = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const seg = (x: number, z: number, ax: number, az: number, bx: number, bz: number): number => {
  const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

/** How far a spot is from the nearest bridge's walkway (negative: on it). Scenery keeps off them. */
export function bridgeGap(x: number, z: number): number {
  let d = 1e9;
  for (const b of BRIDGES) d = Math.min(d, seg(x, z, b[0], b[1], b[2], b[3]) - b[4]);
  return d;
}

/** Signed distance to the edge of the land, negative on it (approximate: the outline is warped). */
function landSdf(x: number, z: number): number {
  // the outline wanders at two scales, so no shore is an arc
  const ox = (fbm(x * 0.05, z * 0.05, 11) - 0.5) * 6.5 + (vnoise(x * 0.3, z * 0.3, 12) - 0.5) * 1.5, oz = (fbm(x * 0.05, z * 0.05, 13) - 0.5) * 6.5 + (vnoise(x * 0.3, z * 0.3, 14) - 0.5) * 1.5;
  const wx = x + ox, wz = z + oz;
  let d = 1e9;
  for (const b of BLOBS) d = smin(d, Math.hypot(wx - b[0], wz - b[1]) - b[2], 3.5);
  // bridges keep their width: they take only a third of the wander
  const bx = x + ox * 0.35, bz = z + oz * 0.35;
  for (const b of BRIDGES) d = smin(d, seg(bx, bz, b[0], b[1], b[2], b[3]) - b[4], 2.2);
  for (const h of HOLES) d = -smin(-d, seg(wx, wz, h[0], h[1], h[2], h[3]) - h[4], 1.2);
  // and the rim is bitten
  return d + (vnoise(x * 1.1, z * 1.1, 15) - 0.5) * 0.7 + (vnoise(x * 2.7, z * 2.7, 16) - 0.5) * 0.25;
}

/** How much of each biome is at a spot, before the bare rim is taken off (meadow, cinder, crystal, bone). */
function weightsAt(x: number, z: number, out: number[]): void {
  // biome borders wander on their own, not with the shore
  const wx = x + (fbm(x * 0.06, z * 0.06, 21) - 0.5) * 9, wz = z + (fbm(x * 0.06, z * 0.06, 22) - 0.5) * 9;
  const d = [1e9, 1e9, 1e9, 1e9];
  for (const b of BLOBS) if (b[3] >= 0) d[b[3]] = smin(d[b[3]], Math.hypot(wx - b[0], wz - b[1]) - b[2], 4);
  let sum = 0;
  for (let i = 0; i < 4; i++) { out[i] = Math.exp(-Math.max(d[i] + 2.5, 0) / 2.6); sum += out[i]; }
  if (sum > 1) for (let i = 0; i < 4; i++) out[i] /= sum;
}

const POOL = 0.34;
/** Ground height, how wet the spot is (0..1: standing water) and how thin the crust is (cinder only). */
function shapeAt(x: number, z: number, w: number[], out: { h: number; wet: number; heat: number }): void {
  let flat = 0;
  for (const k in ARENAS) { const a = ARENAS[k as keyof typeof ARENAS]; flat = Math.max(flat, sstep(a[2] + 5, a[2] - 2, Math.hypot(x - a[0], z - a[1]))); }
  const stone = Math.max(0, 1 - w[0] - w[1] - w[2] - w[3]);
  // each biome lies at its own level: the shelf stands proud, the boneyard is a shallow bowl
  let h = w[MEADOW] * 0 + w[CINDER] * 0.35 + w[CRYSTAL] * 1.25 + w[BONE] * -0.55 + stone * 0.25;
  const roll = fbm(x * 0.05 + 40, z * 0.05 + 40, 31);
  // water finds the hollows and lies level in them (ice on the shelf; the cinder has none: there the hollows are where
  // the crust is thin), but never in the open fighting grounds
  const poolK = w[MEADOW] + w[CRYSTAL] * 0.9 + w[BONE] * 0.85, gate = sstep(0.4, 0.55, vnoise(x * 0.09 + 5, z * 0.09 + 9, 33)) * (1 - flat);
  const wet = sstep(POOL + 0.012, POOL - 0.02, roll) * sat(poolK * 1.5 - 0.25) * gate;
  const r2 = roll + (POOL - roll) * wet;
  h += (r2 - 0.5) * 2.6 * (1 - flat * 0.72);
  h += ((vnoise(x * 0.19, z * 0.19, 34) - 0.5) * 0.55 + (vnoise(x * 0.55, z * 0.55, 35) - 0.5) * 0.14) * (1 - flat * 0.55) * (1 - wet);
  // the shelf is stepped: frost-split slate breaks in treads
  const kk = w[CRYSTAL] * (1 - wet) * 0.55;
  if (kk > 0.01) { const t = h / 0.42 + vnoise(x * 0.13, z * 0.13, 36) * 1.5, f = t - Math.floor(t); h += ((Math.floor(t) + sstep(0.15, 0.85, f)) - t) * 0.42 * kk; }
  out.h = h; out.wet = wet;
  out.heat = w[CINDER] * sstep(0.44, 0.7, fbm(x * 0.075 + 9, z * 0.075 + 3, 37)) * (0.55 + 0.45 * sstep(0.55, 0.3, roll));
}

export const Field = {
  sdf: new Float32Array(F_N * F_N),
  hgt: new Float32Array(F_N * F_N),
  /** per cell: meadow, cinder, crystal, bone, each 0..255 */
  wgt: new Uint8Array(F_N * F_N * 4),
  /** per cell: height, distance to the edge, standing water, thin crust (see the encodings in bake) */
  aux: new Uint8Array(F_N * F_N * 4),
  tA: null as unknown as DataTexture,
  tB: null as unknown as DataTexture,
  /** x0, z0, 1 / size, size: what the two textures cover */
  rect: new Vector4(F_X0, F_Z0, 1 / F_SIZE, F_SIZE),

  /** Work the field out. `rows` at a time, so the loading bar can move: returns true when done. */
  bake(from: number, rows: number): boolean {
    const w = [0, 0, 0, 0], s = { h: 0, wet: 0, heat: 0 }, to = Math.min(F_N, from + rows);
    for (let j = from; j < to; j++) for (let i = 0; i < F_N; i++) {
      const x = F_X0 + (i + 0.5) * F_CELL, z = F_Z0 + (j + 0.5) * F_CELL, k = j * F_N + i;
      const d = landSdf(x, z);
      this.sdf[k] = d;
      weightsAt(x, z, w); shapeAt(x, z, w, s);
      // the lip of the land rounds over before it breaks off
      this.hgt[k] = s.h - 0.3 * sstep(1.6, 0, -d);
      for (let c = 0; c < 4; c++) this.wgt[k * 4 + c] = Math.round(w[c] * 255);
      this.aux[k * 4] = Math.round(sat((s.h + 6) / 12) * 255); this.aux[k * 4 + 1] = Math.round(sat(0.5 - d / 16) * 255);
      this.aux[k * 4 + 2] = Math.round(s.wet * 255); this.aux[k * 4 + 3] = Math.round(sat(s.heat) * 255);
    }
    return to >= F_N;
  },
  /** Hand the field to the shaders. */
  upload(): void {
    const make = (px: Uint8Array): DataTexture => {
      const t = new DataTexture(px, F_N, F_N, RGBAFormat, UnsignedByteType);
      t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true;
      return t;
    };
    this.tA?.dispose(); this.tB?.dispose();
    this.tA = make(this.wgt); this.tB = make(this.aux);
  },
  /** Thin the crust around a spot (a vent, a seam of lava): the ground's cracks glow there. Before upload(). */
  warm(x: number, z: number, r: number, amount = 1): void {
    const i0 = Math.max(0, Math.floor((x - r - F_X0) / F_CELL)), i1 = Math.min(F_N - 1, Math.ceil((x + r - F_X0) / F_CELL)), j0 = Math.max(0, Math.floor((z - r - F_Z0) / F_CELL)), j1 = Math.min(F_N - 1, Math.ceil((z + r - F_Z0) / F_CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(F_X0 + (i + 0.5) * F_CELL - x, F_Z0 + (j + 0.5) * F_CELL - z) / r; if (d >= 1) continue;
      const o = (j * F_N + i) * 4 + 3; this.aux[o] = Math.min(255, this.aux[o] + (1 - d * d) * (1 - d * d) * amount * 255);
    }
  },
  sample(a: Float32Array, x: number, z: number): number {
    const fx = clamp((x - F_X0) / F_CELL - 0.5, 0, F_N - 1.001), fz = clamp((z - F_Z0) / F_CELL - 0.5, 0, F_N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * F_N + i;
    return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - tz) + (a[k + F_N] * (1 - tx) + a[k + F_N + 1] * tx) * tz;
  },
  /** Distance to the edge of the land: negative on it. */
  edge(x: number, z: number): number { return this.sample(this.sdf, x, z); },
  /** Ground height (meaningful a little way past the edge too). */
  y(x: number, z: number): number { return this.sample(this.hgt, x, z); },
  cellOf(x: number, z: number): number { return clamp(Math.floor((z - F_Z0) / F_CELL), 0, F_N - 1) * F_N + clamp(Math.floor((x - F_X0) / F_CELL), 0, F_N - 1); },
  /** Share of one biome at a spot, 0..1 (the bare rim not taken off). */
  weight(x: number, z: number, biome: number): number { return this.wgt[this.cellOf(x, z) * 4 + biome] / 255; },
  /** Standing water (or ice) at a spot, 0..1. */
  wet(x: number, z: number): number { return this.aux[this.cellOf(x, z) * 4 + 2] / 255; },
  /** The lip of every island is bare rock: how much of the biome is left this far in from the edge. */
  rim(x: number, z: number): number { return sstep(0.4, 2.4, -this.edge(x, z)); },
  /** What the ground is at a spot: the same answer the ground's shader draws. */
  biome(x: number, z: number): Biome {
    const k = Field.cellOf(x, z) * 4, rim = Field.rim(x, z);
    let best = -1, top = 0, sum = 0;
    for (let c = 0; c < 4; c++) { const v = (Field.wgt[k + c] / 255) * rim; sum += v; if (v > top) { top = v; best = c; } }
    return best < 0 || 1 - sum > top ? 'stone' : NAMES[best];
  },
};
