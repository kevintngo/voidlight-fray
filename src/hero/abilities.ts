// What a spell is to the hero: the motion the body plays, how the hero moves through it, and the beats at which its
// effects are let go. The effects themselves live in src/vfx and src/spells. Ten spells are known (ABILITIES); six
// are carried at a time (loadout.ts), and the HUD swaps them.
import { aegisCall, aegisRaise } from '../vfx/aegis';
import { emberLance, lanceDraw } from '../vfx/ember';
import { rimeGather, rimeSigil, rimeTell } from '../vfx/rime';
import { starGather, starThrow } from '../vfx/voidstar';
import { faultline } from '../spells/faultline';
import { maelstrom } from '../spells/maelstrom';
import { riftblade } from '../spells/riftblade';
import { singularity } from '../spells/singularity';
import { skybreak } from '../spells/skybreak';
import { tempest } from '../spells/tempest';
import { CLIPS } from './clips';
import type { Hero } from './hero';
import type { Clip } from './pose';

/**
 * Captured motion played through a cast (a clip of the hero's moves file). A spell may give one, or several in the
 * order they are played: each takes over at its `from`, cross-faded from the one before. Where the spell has a keyed
 * clip as well, the clip plays throughout and a capture takes the body over while it is on; a cue with no `move`
 * ('') hands the body back to the keys.
 */
export interface Mocap {
  /** the capture's name in the moves file */
  move: string;
  /** cast time at which this capture takes over (a sequence only; the first should start at 0), and seconds to fade it in */
  from?: number; fade?: number;
  /** a cycle (fall, fly): it wraps instead of holding its last frame */
  loop?: boolean;
  /** seconds into the capture at cast time t: retime it (hold the wind-up, snap the blow). Default: t - from. */
  at?: (t: number) => number;
  /** how much of the capture's hip travel to keep, sideways/forward and up (default 0 and 1): the cast's own `move` and `tick` carry the hero */
  rootXZ?: number; rootY?: number;
  /** the blade's pitch out of the fist at cast time t, radians (0: square to the forearm, pi/2: in line with it) */
  blade?: (t: number) => number;
  /** both hands are on the hilt in this capture: the off hand is held to it */
  two?: boolean;
  /** it takes the trunk, the head and the arms only: the legs go on walking under it (a guard held on the move) */
  upper?: boolean;
}

export interface Ability {
  id: string;
  /** shown on the HUD */
  name: string; blurb: string;
  /** HUD accent, a CSS colour */
  hue: string;
  /** the keyed pose track. Under a capture it still points the blade (blX, blY), unless the capture gives its own `blade`. */
  clip?: Clip;
  mocap?: Mocap | Mocap[];
  /** seconds the cast holds the hero, and seconds before it can be cast again */
  dur: number; cd: number;
  /** from this time on a dash, a blow or a step ends the cast early */
  cancel: number;
  /** speed along the facing at time t (a lunge, a recoil) */
  move?: (t: number) => number;
  /** how fast the facing follows the aim (default 22; 0 keeps the facing the cast began with, or leaves it to `tick`) */
  turn?: number;
  start?: (h: Hero) => void;
  /**
   * Every frame of the cast, after the hero has moved: the place to drive what a clip cannot. A spell may set
   * h.lift (metres off the ground), h.pitch / h.roll / h.spin (the whole body turned about its hips: a somersault, a
   * barrel roll, a pirouette), h.fade (0 seen .. 1 gone), h.zoom (camera pulls back: 1 none), h.safe (cannot be hit),
   * and may move the hero outright with h.warp(x, z). All of these ease back by themselves once the cast ends.
   */
  tick?: (h: Hero, t: number, dt: number) => void;
  beats: Array<{ t: number; fn: (h: Hero) => void }>;
  /** the cast is over; `cut` if it was ended early. Anything still in the air is the spell's own to finish. */
  end?: (h: Hero, cut: boolean) => void;
}

const lance: Ability = {
  id: 'lance', name: 'Ember Lance', blurb: 'A jet of fire down the line of the blade, bursting on what it meets.', hue: '#ff8a3c',
  clip: CLIPS.lance, dur: 0.9, cd: 1.4, cancel: 0.66,
  // a half step back as the blade is drawn, the lunge, and the kick of the jet
  move: (t) => (t < 0.2 ? -0.7 : t < 0.24 ? 0 : t < 0.33 ? 9 : t < 0.5 ? -2.4 * (1 - (t - 0.33) / 0.17) : 0),
  start: lanceDraw,
  beats: [{ t: 0.315, fn: emberLance }],
};

const star: Ability = {
  id: 'star', name: 'Void Star', blurb: 'A thrown star that draws everything near it in, then bursts.', hue: '#9a6cff',
  clip: CLIPS.star, dur: 0.95, cd: 2.2, cancel: 0.6,
  move: (t) => (t > 0.44 && t < 0.56 ? 2.6 : 0),
  start: starGather,
  beats: [{ t: 0.5, fn: starThrow }],
};

const sigil: Ability = {
  id: 'sigil', name: 'Rime Sigil', blurb: 'The blade driven into the ground: frost runs out from it and holds what it reaches.', hue: '#8fe3ff',
  clip: CLIPS.sigil, dur: 1.3, cd: 4, cancel: 0.8,
  start: rimeTell, tick: rimeGather, beats: [{ t: 0.365, fn: rimeSigil }],
};

const aegis: Ability = {
  id: 'aegis', name: 'Aegis', blurb: 'A honeycomb ward that turns every blow while it stands.', hue: '#ffd27a',
  clip: CLIPS.aegis, dur: 0.7, cd: 7, cancel: 0.42, start: aegisCall, beats: [{ t: 0.2, fn: aegisRaise }],
};

/** Every spell there is, in the order the loadout panel shows them. */
export const ALL: Ability[] = [skybreak, faultline, singularity, tempest, riftblade, maelstrom, lance, star, sigil, aegis];
export const ABILITIES: Record<string, Ability> = Object.fromEntries(ALL.map((a) => [a.id, a]));
