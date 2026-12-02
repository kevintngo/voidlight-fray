// The Tempest's rain (see tempest.ts). Under this sky it is raining already: the cell the knight calls up does not
// bring its own weather, it thickens what is there. While it stands the rain under it comes down harder (the storm
// overhead is told: world/storm.ts), every bolt it throws lights the whole fall, and whoever stands in it sheds beads
// of water that catch that light.
import { R, RS } from '../core/math';
import { FX } from '../engine/particles';
import { SQUALL } from '../engine/uniforms';
import { Foes } from '../foes/foes';
import type { Hero } from '../hero/hero';

/** Metres up to the floor of the cell; how far from the knight the storm strikes. */
export const ALT = 9.5, REACH = 11;
const RR = REACH + 1;

/** The rain of one storm, as the storm drives it. */
export interface Rain {
  /** every frame the cell lives: how deep the gloom under it is, how hard it rains, how bright it is inside (each 0..1) */
  set(gloom: number, rain: number, glare: number): void;
  /** a bolt has come down at (x, z): `i` is its light (1 an ordinary bolt), gone in `life` seconds */
  lamp(x: number, z: number, i: number, life: number): void;
  /** the cell is gone before its time */
  stop(): void;
}

/** Rain under a cell over (cx, cz); `gy` is the ground the knight stood on. */
export function rainOver(h: Hero, cx: number, _gy: number, cz: number, _life: number): Rain {
  let drip = 0, lit = 1;
  const shed = (x: number, y: number, z: number, r: number): void => {
    const a = R(6.283), s = R(0.4, 1.3);
    FX.add.spawn(x + RS(r), y, z + RS(r), Math.cos(a) * s, R(0.4, 1.6), Math.sin(a) * s, R(0.12, 0.26), R(0.012, 0.024), 0.1 * lit, 0.125 * lit, 0.19 * lit, 9.8, 0);
  };
  return {
    set(_gloom, rain, glare) {
      SQUALL.rain = Math.max(SQUALL.rain, rain); SQUALL.x = cx; SQUALL.z = cz;
      lit = Math.max(1 + 6 * glare, lit * 0.9);
      if (rain < 0.05) return;
      // what it knocks off the knight and the pack: a few beads a frame, seen when a bolt lights them
      drip += 1.2 * rain;
      for (; drip >= 1; drip--) {
        const all = Foes.list, e = R() < 0.4 || !all.length ? null : all[Math.floor(R(all.length))];
        if (!e) { if (Math.hypot(h.x - cx, h.z - cz) < RR * 0.8) shed(h.x, h.y + h.lift + R(1.25, 1.8), h.z, 0.24); }
        else if (e.alive && Math.hypot(e.x - cx, e.z - cz) < RR * 0.8) shed(e.x, e.y + e.def.height * R(0.75, 1), e.z, e.r * 0.7);
      }
    },
    lamp(x, z, i, _lifeS) { lit = Math.max(lit, 1 + 26 * i); SQUALL.flash = Math.max(SQUALL.flash, i); SQUALL.fx = x; SQUALL.fz = z; },
    stop() { /* the sky's own rain goes on */ },
  };
}
