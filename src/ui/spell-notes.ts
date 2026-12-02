// What the loadout panel says about each spell beyond its one-line blurb: what it harms with, and a few lines on
// what casting it is like. Nothing here is a number the game does not keep.
import type { Harm } from '../foes/foes';

export interface SpellNote { harm: Harm; text: string }

export const NOTES: Record<string, SpellNote> = {
  skybreak: { harm: 'fire', text: 'Leap clear of the fight and hang there while fire falls on everything beneath you. Then follow it down, blade first, with a meteor’s weight behind the point. The ground remembers where you landed.' },
  faultline: { harm: 'fire', text: 'Open the ground in a line ahead of you. The rock on either side heaves up in broken plates, and a breath later the fissure erupts along its whole length. What it leaves goes on glowing for a long time.' },
  singularity: { harm: 'void', text: 'Set down a point that swallows light. Machines, sparks and loose stone all slide toward it and are held there; then it lets go of everything it took, in every direction at once.' },
  tempest: { harm: 'shock', text: 'Call a storm cell to stand over the fight. Its bolts pick out every machine in reach, and each strike jumps on to the next one near enough to carry it.' },
  riftblade: { harm: 'steel', text: 'Vanish, and step through the dark from mark to mark, leaving a cut hanging in the air at each. Nothing falls until the blade goes back into its sheath. Then all of it does.' },
  maelstrom: { harm: 'force', text: 'Loose a cyclone that walks ahead of you, tearing up whatever the land is made of (ash, glass, petals, frost) and wearing it as it goes. What it catches, it keeps turning.' },
  lance: { harm: 'fire', text: 'Level the blade and send a jet of fire down its line. It bursts on the first thing it meets and scorches the ground on the way there. Quick to cast, and quick to come back.' },
  star: { harm: 'void', text: 'Gather a dark star in the off hand and throw it. Where it hangs, everything near is drawn in close; then it bursts, and the ones it gathered take it together.' },
  sigil: { harm: 'frost', text: 'Drive the blade into the ground. Frost runs out from it in a ring and holds fast whatever it reaches, and a machine held in ice breaks hard under the next heavy blow.' },
  aegis: { harm: 'force', text: 'Raise a ward of six-sided cells around you, throwing back whatever stood too near. While it stands, every blow that reaches it is turned aside, and you go on fighting inside it.' },
};

/** The two things the hero can always do, for the fixed slots at the end of the bar. */
export const FIXED = {
  attack: { id: 'attack', name: 'Great Sword', blurb: 'Both hands on the hilt: a cut down, a cut back across, then the whole weight of it round and wide. Out of a jump, one blow brought down with the fall.', keys: ['LMB', 'J'] },
  jump: { id: 'jump', name: 'Jump', blurb: 'Off the ground and over what is swung at your feet. Let go early for a short hop; strike in the air to come down blade first.', keys: ['Space'] },
} as const;
