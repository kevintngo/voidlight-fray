// Where everything in the Fray stands. The story the place tells: something vast came down here long ago and lies at
// the heart of it (skull to the north of the hollow, a row of ribs to either side, the husks of what fed on it, thorns
// grown through the lot); a pod came down in the meadow much later and nobody walked away from that either. Around
// them the land goes on with its own business: fungus and lantern blooms in the wet south, vents and fresh crust in the
// east, crystal pushing up through split slate in the north-west, and loose rock adrift past every rim.
// Each fighting ground is left open, with its scenery on the rim; nothing stands on a bridge.
import { RNG, TAU } from '../../core/math';
import { ASSETS } from '../../engine/assets';
import { Lights } from '../../engine/lights';
import { FX } from '../../engine/particles';
import { B } from '../builder';
import type { NavField } from '../nav';
import { ARENAS, F_SIZE, F_X0, F_Z0, Field, bridgeGap } from './field';
import { Life, type Stood } from './life';

type At = readonly [x: number, z: number, rot: number, s: number];

// ---- the Glowmeadow
const POD: At = [9.5, 53.5, 2.2, 1.15];
const GILLS: At[] = [[-13, 31.5, 0.4, 1.1], [11.5, 30, 2.1, 0.95], [-17, 44, 4, 1], [14, 49.5, 5.2, 0.85], [-21, 36, 1.3, 1.2], [24, 41, 3.1, 1], [-3, 53.5, 0.9, 0.8]];
const BLOOMS: ReadonlyArray<readonly [x: number, z: number, n: number]> = [[-9, 28.5, 3], [8, 51, 3], [-20, 46, 3], [18, 36, 3], [4.5, 28, 2], [26, 50, 2], [26.5, 29, 2], [-13, 49, 2]];
const ANEMONES: At[] = [[12, 44, 0, 1], [-12.5, 45, 2, 1.1], [22, 50, 4, 0.9], [-25, 49, 1, 1], [-50, -36, 3, 0.9], [-31, -4, 5, 0.9]];
const PODS: ReadonlyArray<readonly [x: number, z: number, n: number]> = [[-10.5, 33, 4], [10.5, 36.5, 3], [0.5, 52, 3], [-18.5, 40, 3], [20, 46.5, 4], [-6, 29, 2], [30, -3, 2], [-3, 14.5, 2]];
/** Where the meadow's own glow is strong enough to light what stands in it. */
const GLOW: ReadonlyArray<readonly [number, number]> = [[-6, 36], [6, 45], [-15, 42], [16, 42], [2, 31], [-22, 47], [24, 47], [3, 56]];
// ---- the Boneyard
const SKULL: At = [0.5, -11.8, Math.PI / 2, 1.25];
const RIBS: At[] = [[-12.5, 2.5, Math.PI / 2, 0.62], [13, 4, -Math.PI / 2, 0.7]];
const HUSKS: At[] = [[7.5, 12.5, 0.5, 1.3], [13, -6, 2.2, 1.1], [-7.5, -12, 4.1, 1.2]];
const THORNS: At[] = [[7, -12.5, 0, 1], [12, -1.5, 2, 0.8], [-5.5, 12.6, 4, 0.9], [10.5, 11, 1, 1], [-9.5, -9, 3, 1.1], [24, -16, 5, 0.9]];
// ---- the Cinder Reach
export const VENTS: At[] = [[31, -11, 0, 1], [38.5, -28.5, 1, 1.1], [53, -4, 2, 1], [57, -24.5, 3, 0.9], [37.5, 3, 4, 1], [46, -2, 5, 0.85]];
export const LAVA: At[] = [[33.5, -8, 0.3, 1], [36, -30, 1.4, 1.1], [55.5, -6.5, 2.6, 1], [40, 5.5, 3.3, 0.9], [29, -20, 4.4, 1], [51.5, -29.5, 5.1, 1], [27, 22.5, 1, 0.8]];
const SPIRES: At[] = [[26, -8, 0.5, 1], [33.5, -36, 2.2, 1.1], [58.5, -10.5, 4, 0.9]];
const COLUMNS_A: At[] = [[30.5, -23, 0, 1], [56.5, -17.5, 1.9, 0.9], [41, -33.5, 3.6, 1], [-7, -46.5, 5, 1.1]];
const COLUMNS_B: At[] = [[49.5, 1.5, 0.6, 1.2], [34, -2, 2.4, 1.1], [60, -28, 4.2, 1], [-33, -38.5, 1, 1], [9.5, -41.5, 3, 1.2]];
const DEAD: ReadonlyArray<readonly [string, ...At]> = [['dead_tree_b', 28, -29, 0, 0.9], ['dead_tree_b', 31, -37, 2, 0.8], ['dead_tree_a', -26.5, 27.5, 4, 0.7], ['petrified_tree', -27, 46.5, 1, 1], ['petrified_tree', 2, -46, 3, 0.9], ['petrified_tree', 35.5, 27, 5, 0.8]];
// ---- the Crystal Shelf
const CRYSTALS: At[] = [[-30.5, -15, 0, 1], [-41, -34, 1.5, 1.1], [-55.5, -25, 3, 0.9], [-36.5, -6, 4.4, 0.9], [-53, -5.5, 5.6, 1]];
const VOIDS: At[] = [[-29, -25, 0.8, 1], [-47.5, -33.5, 2.9, 0.9], [-57, -14, 4.7, 1.1], [-27, 21, 1.1, 0.7]];
const STONES: At[] = [[-27.5, -30, 0.3, 1], [-58, -30, 2, 1.1], [-43, -2.5, 4, 0.9], [11, -43, 5.2, 1]];
// ---- adrift: x, z, how far below the land its top rides, size, whether it carries a light
const ADRIFT: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [17, 15, -2.5, 0.8, 1], [21, 20, -8, 1.2, 0], [14, 24, -5, 0.5, 0],
  [-23, 16, -10, 1.3, 0], [-17, 19, -17, 1.5, 0],
  [-12, -25, -3.5, 1, 1], [4, -25, -7, 0.8, 0], [17, -24, -4, 0.9, 1], [-2, -29, -15, 1.7, 0], [10, -21, -12, 1.1, 0],
  [6, 68, -5, 1.1, 1], [-14, 66, -12, 1.6, 0], [38, 40, -4, 1, 1], [44, 48, -13, 1.8, 0], [-40, 42, -6, 1.2, 0], [64, -8, -5, 1, 1], [67, -22, -15, 1.7, 0],
  [20, 62, -17, 1.4, 0], [-66, -20, -8, 1.3, 0], [-2, -58, -7, 1.2, 0], [52, 10, -6, 0.9, 1], [30, 56, -9, 1.3, 0], [-28, 58, -7, 1, 0],
];
// ---- the great things: what stands up out of the depths past the rims and in the hollows of the ring, far larger than
// anything on the land. Model, x, z, turn, size, how high its top stands over the land, whether it rides the swell (a
// stack is rooted somewhere far below; an arch, a claw, a length of spine broke off something and never fell).
const GREAT: ReadonlyArray<readonly [string, number, number, number, number, number, number]> = [
  ['sea_stack', -48, 30, 0.4, 1.15, 9, 0], ['sea_stack', 48, 27, 2.6, 1, 7, 0], ['sea_stack', 72, -2, 4.1, 1.1, 10, 0], ['sea_stack', -72, -36, 1.2, 1.25, 12, 0],
  ['sea_stack', 24, 11, 5.3, 0.7, 6.5, 0], ['sea_stack', -30, -60, 3.3, 1.2, 8, 0],
  ['rock_arch', 12, -56, 0.3, 1.1, 5, 1], ['rock_arch', 60, 18, 2.2, 1, 4, 1], ['rock_arch', -54, 12, 4, 0.95, 4.5, 1],
  // the hand of whatever the skull belonged to, in the hollow west of it; and its spine, hung across the gap to the north spur
  ['titan_claw', -23, 8.5, 1.1, 1.05, 7.5, 1],
  ['spine_run', 1, -25, 0, 0.9, 2.2, 1],
];

const warned = new Set<string>();
const have = (id: string): boolean => {
  if (ASSETS[id]) return true;
  if (!warned.has(id)) { warned.add(id); console.warn('[fray] model not loaded, left out: ' + id); }
  return false;
};
/** Where the hero arrives: kept clear, like the fighting grounds. */
export const START = [3, 58] as const;
const inArena = (x: number, z: number, pad: number): boolean => Math.hypot(x - START[0], z - START[1]) < 3 + pad || Object.values(ARENAS).some((a) => Math.hypot(x - a[0], z - a[1]) < a[2] + pad);

/** How high a body stands: a rock closes the ground under all of itself below this, so that nothing walks through its flank. */
const BODY = 1.5;
/** Stand a model on the land: on the lowest ground under it, sunk a little so its foot is buried on a slope. */
function put(id: string, x: number, z: number, rot: number, s = 1, o: { walk?: boolean; lit?: number; sink?: number } = {}): Stood | null {
  if (!have(id)) return null;
  if (Field.edge(x, z) > -0.8) { console.warn(`[fray] no ground for ${id} at ${x}, ${z}`); return null; }
  const info = ASSETS[id].info, h = Math.max(info.size[0], info.size[2]) * s * 0.3;
  const y = Math.min(Field.y(x, z), Field.y(x + h, z + h), Field.y(x - h, z + h), Field.y(x + h, z - h), Field.y(x - h, z - h)) - (o.sink ?? 0.1) * s;
  const n0 = Lights.sources.length, obj = B.put(id, x, y, z, rot, s, { clean: true, walk: o.walk, lit: o.lit, body: BODY + Field.y(x, z) - y });
  return { obj, src: Lights.sources.slice(n0), x, y, z, s };
}

/** Warm the ground where the vents and the fresh lava are (before the field is handed to the shaders). */
export function warmGround(): void {
  for (const v of VENTS) Field.warm(v[0], v[1], 6 * v[3], 0.85);
  for (const l of LAVA) Field.warm(l[0], l[1], 4 * l[3], 0.7);
}

/** Stand everything. Returns how many models went in. */
export function placeProps(nav: NavField): number {
  const rng = new RNG(51177);
  let count = 0;
  const set = (id: string, a: At, o?: Parameters<typeof put>[5]): Stood | null => { const st = put(id, a[0], a[1], a[2], a[3], o); if (st) count++; return st; };
  /** Strew `n` of the given models over a disc, each turned and sized at random, off the fighting grounds, the bridges and the water. */
  const strew = (ids: readonly string[], cx: number, cz: number, r: number, n: number, sc: readonly [number, number], each?: (st: Stood, id: string) => void, gap = 0.5): void => {
    for (let i = 0, tries = 0; i < n && tries < n * 14; tries++) {
      const a = rng.range(0, TAU), d = Math.sqrt(rng.next()) * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const id = ids[Math.floor(rng.next() * ids.length) % ids.length];
      if (!have(id)) { i++; continue; }
      const info = ASSETS[id].info, s = rng.range(sc[0], sc[1]), half = Math.max(info.size[0], info.size[2]) * s * 0.5;
      if (inArena(x, z, half + 0.6) || bridgeGap(x, z) < half + 0.8 || Field.edge(x, z) > -(half + 1) || Field.wet(x, z) > 0.3 || !nav.free(x, z, half + gap)) continue;
      const st = put(id, x, z, rng.range(0, TAU), s, { walk: info.size[1] * s <= 0.7 });
      if (st) { count++; each?.(st, id); }
      i++;
    }
  };
  const crystal = (st: Stood | null, id: string): void => { if (st) Life.crystal(st, ASSETS[id].info.size[1] * st.s); };

  // ---- the Glowmeadow: the pod, the gill trees round the clearing, blooms and pods in drifts between them
  set('wreck_pod', POD);
  for (const g of GILLS) { const st = set('gill_tree', g); if (st) FX.emitter('mote', st.x, st.y + 0.4, st.z, 2.4, 0.8, 4, 3.4, 2.4 * st.s); }
  set('gill_tree', [-35.5, 25.5, 2, 0.75]);
  for (const [x, z, n] of BLOOMS) strew(['lantern_bloom'], x, z, 2.6, n, [0.7, 1.15], (st) => Life.bloom(st), 0.25);
  for (const a of ANEMONES) set('anemone_bush', a);
  for (const [x, z, n] of PODS) strew(['spore_pod'], x, z, 2.4, n, [0.75, 1.25], (st) => Life.pod(st), 0.3);
  strew(['fungus_cluster', 'fungus_shelf', 'fungus_small', 'fungus_small'], 0, 42, 25, 24, [0.8, 1.3]);
  strew(['boulder_a', 'boulder_b', 'root_mass', 'boulder_b'], 0, 42, 27, 12, [0.7, 1.25]);
  for (const [x, z] of GLOW) if (Field.edge(x, z) < -1) B.lightW(x, Field.y(x, z) + 1.3, z, 0.12, 0.8, 0.62, 5, 9, 0.06);

  // ---- the Boneyard: what fell here, and what has grown through it
  set('leviathan_skull', SKULL, { sink: 0.2 });
  for (const r of RIBS) set('rib_arch', r, { sink: 0.2 });
  for (const h of HUSKS) set('husk_shell', h);
  for (const t of THORNS) { const st = set('thorn_coil', t); if (st) Life.coil(st); }
  strew(['boulder_b', 'rubble', 'boulder_a', 'fungus_small'], 0, 0, 17, 10, [0.6, 1.1]);

  // ---- the Cinder Reach: vents, fresh crust, glass and columns
  for (const v of VENTS) { const st = set('fumarole', v); if (st) Life.vent(st, st.y + 2.05 * st.s); }
  for (const l of LAVA) { const st = set('lava_rock', l, { sink: 0.18 }); if (st) FX.emitter('ember', st.x, st.y + 0.6, st.z, 1.4, 5, 1.6, 0.3, 1.3 * st.s); }
  for (const s of SPIRES) set('obsidian_spire', s);
  for (const c of COLUMNS_A) set('basalt_columns_a', c);
  for (const c of COLUMNS_B) set('basalt_columns_b', c);
  for (const [id, ...a] of DEAD) set(id, a);
  strew(['shard_field'], 43, -15, 22, 2, [0.6, 0.9]);
  strew(['boulder_a', 'boulder_b', 'lava_rock', 'rubble'], 43, -15, 22, 12, [0.5, 1]);

  // ---- the Crystal Shelf: spires on the rim, clusters wherever the slate has split
  for (const c of CRYSTALS) crystal(set('crystal_spire', c), 'crystal_spire');
  for (const v of VOIDS) crystal(set('void_crystal_a', v), 'void_crystal_a');
  for (const m of STONES) set('monolith', m);
  strew(['shard_field'], -43, -20, 24, 3, [0.7, 1.05]);
  strew(['crystal_cluster', 'crystal_cluster', 'void_crystal_b'], -43, -20, 24, 20, [0.8, 1.5], crystal);
  strew(['boulder_a', 'boulder_b'], -43, -20, 24, 6, [0.6, 1.1]);
  // and a little of each neighbour on the islets and the spur between them
  strew(['boulder_a', 'boulder_b', 'crystal_cluster'], -31, 24, 7, 4, [0.6, 1], (st, id) => { if (id === 'crystal_cluster') crystal(st, id); });
  strew(['boulder_a', 'boulder_b', 'fungus_cluster'], 31, 26, 7, 4, [0.6, 1]);
  strew(['boulder_a', 'boulder_b', 'rubble'], 2, -40, 11, 6, [0.6, 1.2]);

  // ---- adrift past the rim: shelves that broke off and never fell, and the gravel that went with them
  if (have('floating_rock')) for (const [x, z, top, s, glow] of ADRIFT) {
    if (Field.edge(x, z) < 3.4 * s) { console.warn(`[fray] no room adrift at ${x}, ${z}`); continue; }
    const y = top - 7 * s;
    Life.rock(B.put('floating_rock', x, y, z, rng.range(0, TAU), s, { clean: true, walk: true, lit: glow ? 0.8 : 0 }), x, y, z, glow ? 0 : rng.range(-0.05, 0.05), 0.03);
    count++;
  }
  for (const [id, x, z, rot, s, top, rides] of GREAT) {
    if (!have(id)) continue;
    const info = ASSETS[id].info;
    if (Field.edge(x, z) < Math.min(info.size[0], info.size[2]) * s * 0.42) { console.warn(`[fray] no room for ${id} at ${x}, ${z}`); continue; }
    const y = top - info.size[1] * s, obj = B.put(id, x, y, z, rot, s, { clean: true, walk: true });
    if (rides) Life.rock(obj, x, y, z, 0, 0.012);
    count++;
  }
  for (let i = 0, tries = 0; i < 26 && tries < 600; tries++) {
    const x = F_X0 + rng.range(6, F_SIZE - 6), z = F_Z0 + rng.range(6, F_SIZE - 6), e = Field.edge(x, z), id = rng.next() < 0.5 ? 'boulder_a' : 'boulder_b';
    if (e < 2.5 || e > 7.5 || !have(id)) continue;
    const s = rng.range(0.35, 1.1), y = rng.range(-16, -1.5);
    Life.rock(B.put(id, x, y, z, rng.range(0, TAU), s, { clean: true, walk: true }), x, y, z, rng.range(-0.25, 0.25), 0.35);
    i++; count++;
  }
  return count;
}
