// The place there is to play (the table could hold more): what builds it, and what lives there.
import type { SpawnTable } from '../foes/foes';
import { FRAY_BROOD } from '../foes/foes';
import type { Hero } from '../hero/hero';
import { FRAY_PACKS, buildFray, frayFloor, updateFray } from './fray/fray';
import type { NavField } from './nav';
import { VIGIL_MODELS } from './vigil/props';
import { VIGIL_WARDENS, buildVigil, updateVigil, vigilFloor } from './vigil/vigil';

export interface LevelResult { nav: NavField; start: { x: number; z: number; yaw: number } }
export interface Level {
  id: string; name: string;
  /** one line for the title screen */
  blurb: string;
  build: () => Generator<{ p: number }, LevelResult>;
  spawns: SpawnTable;
  /** the loop that lies under it, and how much of the hall's echo it has (1: inside the hull; default) */
  bed?: string; room?: number;
  /**
   * Soulslike play: no spells; the mouse is the eye's, and the hands have a roll, a guard, a lock, a light and a heavy
   * blow, and stamina to pay for them (hero.ts, SOULS; core/input.ts, SOULMAP).
   */
  souls?: boolean;
  /** the Wardens keep it: their files are fetched for it (foes/wardens.ts) */
  wardens?: boolean;
  /** every frame while the level is played: whatever of it is alive */
  update?: (dt: number, hero: Hero) => void;
  /** the height of whatever the camera must keep above at a spot (far below where there is nothing) */
  floor?: (x: number, z: number) => number;
  /**
   * Every model the place is built from (the hero's blade apart). A phone fetches these and no others (core/device.ts),
   * so one that is missing here is missing there; in development main.ts says when the list and the place disagree.
   */
  models: string[];
}

const FRAY_MODELS = (
    'anemone_bush basalt_columns_a basalt_columns_b boulder_a boulder_b crystal_cluster crystal_spire dead_tree_a '
    + 'dead_tree_b floating_rock fumarole fungus_cluster fungus_shelf fungus_small gill_tree husk_shell lantern_bloom '
    + 'lava_rock leviathan_skull monolith obsidian_spire petrified_tree rib_arch rock_arch root_mass rubble sea_stack '
    + 'shard_field spine_run spore_pod thorn_coil titan_claw void_crystal_a void_crystal_b wreck_pod'
).split(' ');

export const LEVELS: Record<string, Level> = {
  fray: { id: 'fray', name: 'The Fray', blurb: 'Open ground under a storm: glowing meadow, boneyard, cinder reach, crystal shelf. Everything here is alive, large, and hungry.', build: buildFray, spawns: { packs: FRAY_PACKS, ...FRAY_BROOD }, update: updateFray, floor: frayFloor, bed: 'fray_ambience', room: 0.45, models: FRAY_MODELS },
  vigil: { id: 'vigil', name: 'The Vigil', blurb: 'A temple on a mountain, under a full moon. Snow on the road up to it; inside, a nave, a gate, and the round hall where the road ends.', build: buildVigil, souls: true, wardens: true, spawns: VIGIL_WARDENS, update: updateVigil, floor: vigilFloor, bed: 'fray_ambience', room: 0.5, models: VIGIL_MODELS },
};
