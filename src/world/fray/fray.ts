// The Fray: open ground adrift under a nebula. A ring of broken shelves round a hollow where something vast died:
// glowing meadow to the south, a cinder field to the east, a shelf of frost and crystal to the north-west, joined by
// necks of bare rock with nothing under them. No sun: what light there is comes off the gas overhead and out of the
// land itself, and each stretch of it has its own. The land is one field (field.ts); the ground, the cliffs, the mist,
// what grows and what stands all read it.
import type { Color } from 'three';
import { FX } from '../../engine/particles';
import { renderer } from '../../engine/post/pipeline';
import { GRADEU, RESU, VOLU } from '../../engine/post/shaders';
import { uBlight } from '../../engine/uniforms';
import type { Hero } from '../../hero/hero';
import { B } from '../builder';
import { Land } from '../land';
import type { LevelResult } from '../level';
import { NavField } from '../nav';
import { F_N, F_SIZE, F_X0, F_Z0, Field } from './field';
import { plantFlora } from './flora';
import { buildGround, groundMaterials } from './ground';
import { Life } from './life';
import { START, placeProps, warmGround } from './props';
import { dressStone } from './stone';

/**
 * Where the Fray's packs keep: [x, z, how many, how many great ones (none now)]. Few, and far apart: one thing six metres
 * tall is a meeting, and a dozen of them are a crowd. None within 24 m of the start (they are seen from it, and do not yet
 * see); each is moved onto the nearest open ground once the land is built (settle), so nothing spawns inside a rock.
 * (Which kind each is comes round in turn: foes.ts, FRAY_BROOD. A spinneret is never alone: where one is asked for, two come.)
 */
export const FRAY_PACKS: Array<[number, number, number, number]> = [
  [0, 33, 1, 0], [20, 39, 1, 0],     // the Glowmeadow: a pair of spinnerets, and a tenter off to the east
  [2, -2, 2, 0],                     // the Boneyard: a distaff, and a pair of spinnerets
  [42, -16, 2, 0],                   // the Cinder Reach: a tenter, and a pair of spinnerets
  [-42, -20, 2, 0],                  // the Crystal Shelf: a tenter and a distaff
  [2, -39, 1, 0],                    // the north spur: a pair of spinnerets
];

/** Move each pack to the nearest spot with room round it. */
function settle(nav: NavField): void {
  for (const p of FRAY_PACKS) {
    let best = nav.sdf(p[0], p[1]), bx = p[0], bz = p[1];
    for (let r = 1; r <= 7 && best < 2.4; r++) for (let a = 0; a < 12; a++) {
      const x = p[0] + Math.cos(a * 0.5236) * r, z = p[1] + Math.sin(a * 0.5236) * r, d = nav.sdf(x, z);
      if (d > best) { best = d; bx = x; bz = z; }
    }
    p[0] = bx; p[1] = bz;
  }
}

/** The land's height at a spot, for whoever must keep above it (the camera); far below where there is no land. */
export const frayFloor = (x: number, z: number): number => (Field.edge(x, z) < 0.7 ? Field.y(x, z) : -1e3);

/** Every frame while the Fray is played. */
export function updateFray(dt: number, hero: Hero): void { Life.update(dt, hero); }

export function* buildFray(): Generator<{ p: number }, LevelResult> {
  const nav = new NavField(F_X0, F_Z0, F_X0 + F_SIZE, F_Z0 + F_SIZE);
  B.begin(nav);
  Life.reset();
  // ---- light and air: no sun, a cold key from the gas overhead strong enough to throw a shadow against what the sky
  // fills in, and shadows that keep their colour
  // (what light there is, and the weather, are the storm's to say: world/storm.ts)
  GRADEU.uExposure.value = 1.4; GRADEU.uBloom.value = 0.11; GRADEU.uAccent.value.setRGB(0.3, 0.9, 0.8);
  GRADEU.uShade.value.set(-0.006, -0.001, 0.012);
  RESU.uAbyss.value.set(-3, -24, 0.94); RESU.uAbyssCol.value.setRGB(0.003, 0.006, 0.014);
  FX.ambient = null; FX.moteU.uAmb.value.setRGB(0.02, 0.05, 0.06);
  uBlight.value.set(0, 0, 0, 0);

  // ---- the land
  for (let j = 0; j < F_N; j += 40) { Field.bake(j, 40); yield { p: 0.35 * (j / F_N) }; }
  warmGround();
  Field.upload();
  VOLU.uGround.value = 1; VOLU.tFieldA.value = Field.tA; VOLU.tFieldB.value = Field.tB; VOLU.uFieldRect.value.copy(Field.rect);
  VOLU.uDensity.value = 0.05; VOLU.uMist.value = 0.5; VOLU.uMistCol.value.setRGB(0.1, 0.17, 0.3);
  const mist = VOLU.uMistB.value as Color[];
  mist[0].setRGB(0.08, 0.4, 0.38); mist[1].setRGB(0.5, 0.18, 0.06); mist[2].setRGB(0.28, 0.18, 0.6); mist[3].setRGB(0.26, 0.27, 0.3);
  groundMaterials(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  dressStone();
  yield { p: 0.4 };
  const ground = buildGround(B.group);
  yield { p: 0.6 };
  nav.field((x, z) => Field.edge(x, z) < -0.55, (x, z) => Field.y(x, z));

  // ---- what stands on it, then what grows between
  const props = placeProps(nav);
  yield { p: 0.75 };
  const flora = plantFlora(B.group, nav);
  yield { p: 0.9 };

  Land.cover(F_X0, F_Z0, F_SIZE, Field.biome);
  Life.listen();
  nav.bake();
  settle(nav);
  const batch = B.end();
  console.info(`[fray] ground ${ground} tris, ${props} models, ${flora.count} plants (${flora.tris} tris), batch ${batch} tris`);
  yield { p: 1 };
  return { nav, start: { x: START[0], z: START[1], yaw: Math.PI } };
}
