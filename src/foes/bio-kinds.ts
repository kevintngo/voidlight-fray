// What lives in the Fray. Nobody built these: the wilderness took what machines were left in it and grew over them,
// or grew its own and took their parts. Shell over servo and cable, sacs of light where a boiler was. Three of them:
//   spinneret  a skitterer no higher than a knee: six needle legs, a segmented back, a sac of teal light for an
//              abdomen. Comes in numbers; darts, circles, and leaps.
//   tenter     named for tenterhooks. A narrow body carried high on four stilts, an amber lantern slung under it, two
//              long barbed hooks folded at its breast. It stalks, and spears down from well out of a sword's reach.
//   distaff    a medusa that hangs in the air at the height of a head: a ribbed cowl grown over with skin, a ring of
//              violet light inside, tendrils trailing. It gathers current in them and lets it go.
// Each is a blueprint as the machines are (mech-kinds.ts), forged from the same bench (mech-kit.ts) with its grown
// solids, and its pose says how it carries itself through everything that can happen to it: walking, the tell before a
// blow, the blow, being struck, burning, the current, and each of its deaths.
import { HPI, PI, TAU, clamp, damp, sat } from '../core/math';
import type { Bio, Blueprint, Body, LegDef, LinkDef, Motion } from './mech';
import type { ChainDef } from './mech';
import { dome, forge, type RGB } from './mech-kit';
import { HOOK, JAB } from './moves';

const STEEL: RGB = [1.15, 1.15, 1.22], IRON: RGB = [0.5, 0.5, 0.56], BRASS: RGB = [2.3, 1.55, 0.6];
const TEAL: RGB = [0.06, 1, 0.82], AMBER: RGB = [1, 0.34, 0.03], VIOLET: RGB = [0.5, 0.17, 1];

export type BioKind = 'spinneret' | 'tenter' | 'distaff';
/** The colour of each kind's organs, and the film on its shell (its thickness, nm: all of them oily blue-green, each a shade of its own). */
export const BIO: Record<BioKind, Bio> = {
  spinneret: { organ: TEAL, film: 268 },
  tenter: { organ: AMBER, film: 282 },
  distaff: { organ: VIOLET, film: 248 },
};

const smooth = (x: number): number => { x = sat(x); return x * x * (3 - 2 * x); };
const ease = (o: { rotation: { x: number; y: number; z: number } }, x: number, y: number, z: number, k: number, dt: number): void => {
  o.rotation.x = damp(o.rotation.x, x, k, dt); o.rotation.y = damp(o.rotation.y, y, k, dt); o.rotation.z = damp(o.rotation.z, z, k, dt);
};
/**
 * Where it is in an attack. `tell` rises through the wind-up, `go` through the going (a leap, a rush), `down` is the
 * blow itself and what is left of it while it recovers. `own` is whether this is the attack asked about.
 */
function act(m: Motion, move: string): { tell: number; go: number; down: number; hit: number } {
  if (m.state !== 'attack' || m.move !== move) return NOT;
  const a = sat(m.st / m.wind), go = m.go > 0 ? sat((m.st - m.wind) / m.go) : m.st >= m.wind ? 1 : 0, hit = m.hit < 0 ? 0 : sat(m.hit / 0.07), rec = m.hit < 0 ? 0 : smooth((m.hit - 0.07) / Math.max(m.after - 0.07, 0.01));
  return { tell: 1 - (1 - a) * (1 - a), go, down: hit * (1 - rec), hit };
}
const NOT = { tell: 0, go: 0, down: 0, hit: 0 };
/** How far through noticing its quarry it is, as a rise and a fall (it draws itself up, makes its noise, settles). */
const notice = (m: Motion): number => (m.state === 'alert' ? Math.sin(sat(m.st / m.wind) * PI) : 0);
const P: [number, number, number] = [0, 0, 0];
/** A point given in the hull's frame, as the pose is leaving the hull this frame, in the body's own (its pitch only). */
function hullAt(b: Body, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(b.pitch), s = Math.sin(b.pitch);
  P[0] = b.hx + x; P[1] = b.bp.ride + b.hy + y * c - z * s; P[2] = b.hz + y * s + z * c;
  return P;
}
/** How far through its dying it is (0..1), if that is what it is doing, of the cause named (or any). */
const dying = (m: Motion, how?: string): number => (m.state === 'dying' && (!how || m.death === how) ? sat(m.st / m.dur) : 0);

// ------------------------------------------------------------------ spinneret
function spinneret(): Blueprint {
  // (its back is plate, what is left of a machine's: slate enamel, worn to the steel along every lip)
  const SHELL: RGB = [0.075, 0.09, 0.12], PALE: RGB = [0.17, 0.16, 0.13], COAT: RGB = [1.35, 1.9, 2.15];
  const hull = forge()
    .chitin(PALE).ball(0.15, 0, -0.01, 0.0, 1, 0.62, 1.5).ball(0.085, 0, 0, 0.26, 1.15, 0.75, 1.2)
    .paint(COAT, 1)
    .lathe([[0.15, 0.1], [0.165, 0.02], [0.14, -0.1]], 9, 2.9, 0.014, 0, 0.02, 0.2, -HPI, 0, 0, [5, 0.07], 5)
    .lathe([[0.2, 0.11], [0.215, 0.02], [0.18, -0.1]], 10, 2.9, 0.016, 0, 0.03, 0.04, -HPI, 0, 0, [5, 0.08], 5)
    .lathe([[0.18, 0.1], [0.2, 0.02], [0.17, -0.09]], 10, 2.8, 0.016, 0, 0.03, -0.12, -HPI, 0, 0, [5, 0.08], 5)
    .paint(STEEL).bolts(5, 0.151, 0.011, 0, 0.02, 0.26, -HPI, 0, 0, 2.2, { rib: [5, 0.07] }).bolts(6, 0.194, 0.012, 0, 0.03, 0.1, -HPI, 0, 0, 2.3, { rib: [5, 0.08] }).bolts(6, 0.183, 0.012, 0, 0.03, -0.07, -HPI, 0, 0, 2.2, { rib: [5, 0.08] })
    .chitin(SHELL)
    .horn([[0.045, -0.03, 0.32], [0.085, -0.05, 0.4], [0.035, -0.075, 0.46]], [0.02, 0.014, 0.002], 5)
    .horn([[-0.045, -0.03, 0.32], [-0.085, -0.05, 0.4], [-0.035, -0.075, 0.46]], [0.02, 0.014, 0.002], 5)
    .horn([[0, 0.14, 0.02], [0, 0.2, -0.04], [0, 0.21, -0.14]], [0.02, 0.012, 0.002], 5).horn([[0, 0.13, 0.17], [0, 0.18, 0.13], [0, 0.19, 0.06]], [0.016, 0.01, 0.002], 5)
    .veins(0, 0.05, -0.3, 0.42)
    .paint(STEEL).ring(0.13, 0.02, 0, 0.02, -0.2, HPI, 0, 0, 14)
    .paint(BRASS).cyl(0.014, 0.014, 0.2, 0.13, -0.02, 0.0, HPI, 0, 0.2, 6).cyl(0.014, 0.014, 0.2, -0.13, -0.02, 0.0, HPI, 0, -0.2, 6)
    .paint(IRON).hose([[0.05, 0.1, 0.18], [0.1, 0.16, 0.05], [0.07, 0.13, -0.2]], 0.012)
    .glow(TEAL, 0.9).bead(0.016, 0.05, 0.035, 0.335).bead(0.016, -0.05, 0.035, 0.335).bead(0.011, 0.075, 0.015, 0.3).bead(0.011, -0.075, 0.015, 0.3);
  for (let i = 0; i < 6; i++) { const a = [0.65, -0.65, HPI, -HPI, 2.45, -2.45][i]; hull.paint(BRASS).bead(0.036, Math.sin(a) * 0.14, 0, Math.cos(a) * 0.19); }
  const sac = forge()
    .organ(TEAL).ball(0.19, 0, 0, -0.16, 0.92, 0.88, 1.18)
    .chitin(SHELL).horn([[0, 0.02, -0.33], [0, 0.0, -0.4], [0, -0.04, -0.47]], [0.05, 0.03, 0.004], 6)
    .lathe([[0.12, 0.05], [0.135, -0.02]], 12, TAU, 0.012, 0, 0, -0.04, -HPI, 0, 0)
    .veins(0, 0, -0.16, 0.3)
    .paint(IRON).ring(0.165, 0.011, 0, 0, -0.16, 0, 0, 0, 14).ring(0.165, 0.011, 0, 0, -0.16, 0, 0, HPI, 14);
  const feel = forge()
    .chitin(SHELL).horn([[0.03, 0, 0], [0.08, 0.11, 0.09], [0.13, 0.13, 0.26]], [0.009, 0.006, 0.002], 4).horn([[-0.03, 0, 0], [-0.08, 0.11, 0.09], [-0.13, 0.13, 0.26]], [0.009, 0.006, 0.002], 4);
  const plate = forge()
    .paint(COAT, 1).lathe([[0.2, 0.12], [0.225, 0.02], [0.19, -0.12]], 10, 2.2, 0.016, 0, 0, 0, -HPI, 0, 0, [3, 0.1], 5)
    .paint(STEEL).bolts(5, 0.202, 0.012, 0, 0, 0.08, -HPI, 0, 0, 1.7, { rib: [3, 0.1] })
    .chitin(SHELL).horn([[0, 0.2, 0.0], [0, 0.27, -0.06], [0, 0.28, -0.17]], [0.022, 0.012, 0.002], 5).veins(0, 0.1, -0.2, 0.3);
  const up = forge()
    .paint(COAT, 1).horn([[0, 0, 0], [0, -0.15, 0.014], [0, -0.3, 0]], [0.03, 0.037, 0.024], 6)
    .paint(STEEL).rod([0, -0.03, -0.045], [0, -0.27, -0.035], 0.009, 0.009, 5).done(1.6);
  const low = forge()
    .chitin(SHELL).bead(0.034).horn([[0, 0.01, 0.01], [0, 0.06, 0.05]], [0.022, 0.002], 5)
    .horn([[0, 0, 0], [0, -0.22, 0.03], [0, -0.5, 0]], [0.027, 0.018, 0.003], 5).done();
  const needle = forge()
    .chitin(SHELL).bead(0.036).horn([[0, 0.01, 0.01], [0, 0.07, 0.06]], [0.024, 0.002], 5)
    .horn([[0, 0, 0], [0, -0.22, 0.045], [0, -0.44, 0.02]], [0.03, 0.022, 0.014], 5)
    .paint(STEEL).horn([[0, -0.42, 0.022], [0, -0.55, 0.008], [0, -0.66, 0]], [0.015, 0.009, 0.001], 5).done();
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(1.5), at: [0, 0, 0], mass: 1.2 },
    { name: 'sac', parent: 'hull', geo: sac.done(), at: [0, 0.05, -0.2], organ: true },
    { name: 'feel', parent: 'hull', geo: feel.done(), at: [0, 0.05, 0.3], mass: 0.3, slight: true },
    { name: 'plate', parent: 'hull', geo: plate.done(1.5), at: [0, 0.045, 0.0], sheds: 0.55, mass: 0.5 },
  ];
  const legs: LegDef[] = [];
  for (let i = 0; i < 6; i++) {
    // front left, front right, middle left, middle right, back left, back right: the front pair are its needles
    const a = [0.65, -0.65, HPI, -HPI, 2.45, -2.45][i], sx = Math.sin(a), cz = Math.cos(a), front = i < 2, l2 = front ? 0.66 : 0.5, reach = front ? 0.66 : 0.6;
    links.push({ name: 'up' + i, parent: null, geo: up, at: [0, 0, 0], mass: 0.4, limb: true, slight: true, sheds: i === 3 ? 0.4 : i === 4 ? 0.2 : undefined }, { name: 'low' + i, parent: null, geo: front ? needle : low, at: [0, 0, 0], mass: 0.4, limb: true, slight: true });
    legs.push({ up: 'up' + i, low: 'low' + i, hip: [sx * 0.14, 0, cz * 0.19], l1: 0.3, l2, home: [sx * reach, cz * reach + (front ? 0.08 : 0)], pole: [sx * 0.6, 1, cz * 0.6], group: (i + (i >> 1)) % 2 });
  }
  return {
    links, legs, ride: 0.24, height: 0.58, stride: 0.24, stepH: 0.13, pace: [0.05, 0.13], weight: 0.03, heft: 1.15, give: 0.5, bio: BIO.spinneret, wear: [0.6, 0.18, 0.45],
    pose(b: Body, m: Motion, dt: number): void {
      const { tell, go, down } = act(m, 'pounce'), run = sat(b.speed / 5), flinch = m.state === 'hit' ? 1 - smooth(m.st / 0.3) : 0, end = dying(m), F = b.slump;
      // low and close to the ground, never quite still; it crouches before it leaps, and comes down on its needles
      b.hy = -0.05 * (1 - b.alert) + Math.sin(b.t * 2.6) * 0.007 + Math.sin(b.gait * 26) * 0.012 * run - 0.1 * tell * (1 - go) + 0.05 * Math.sin(go * PI) - 0.11 * down - 0.08 * flinch + 0.1 * m.shock;
      b.hz = -0.07 * tell * (1 - go) + 0.1 * down;
      b.pitch = clamp(-b.surge * 0.012, -0.3, 0.3) - 0.32 * tell * (1 - go) + (go > 0 && go < 1 ? -0.5 + 1.1 * go : 0) + 0.4 * down + Math.sin(b.t * 37) * 0.3 * m.burn;
      b.roll = clamp(b.spin * 0.035, -0.3, 0.3) + Math.sin(b.t * 41) * 0.12 * flinch + Math.sin(b.t * 29) * 0.35 * m.burn;
      b.twist = Math.sin(b.t * 23) * 0.3 * m.burn;
      // the sac breathes, and swells as it gathers itself
      b.pulse = 0.55 + 1.1 * b.alert + 3.5 * tell * (1 - go) + 5 * m.burn + 6 * m.shock; b.glow = (0.75 + 0.9 * tell + 0.5 * go + m.burn) * (F ? 1 - 0.8 * sat(b.ft / 1.2) : 1);
      // (fire and current whiten the sac before it goes; steel only lets the light out of it)
      b.swell = 0.012 * (0.5 + 0.5 * Math.sin(b.beat * TAU)) + 0.02 * tell + 0.03 * end; b.flare = Math.max(sat(Math.max(dying(m, 'burn'), dying(m, 'shock')) * 1.5 - 0.3), m.burn * 0.35);
      b.L.sac.rotation.x = b.rock2 * -0.9 + Math.sin(b.t * 3.1) * 0.03 + 0.3 * tell; b.L.sac.rotation.z = b.tilt2 * -0.9;
      const tw = Math.max(0, Math.sin(b.t * 1.7) * Math.sin(b.t * 0.61 + 1) - 0.55) * 2.2;
      ease(b.L.feel, -0.2 + 0.25 * Math.sin(b.t * 5.3) * (0.3 + tw) - 0.5 * tell + 0.6 * down, clamp(m.look, -0.6, 0.6) + Math.sin(b.t * 7.1) * 0.25 * tw, 0, 18, dt);
      for (let i = 0; i < 6; i++) {
        const h = b.legs[i].def.home, sx = i % 2 ? -1 : 1;
        if (i < 2) {
          // the needles: lifted and spread as it gathers, thrown forward in the air, driven down as it lands
          const k = Math.max(tell, down, go > 0 ? 1 : 0);
          if (k > 0.001) b.reach(i, sx * (0.34 - 0.2 * go - 0.06 * down), 0.3 * tell * (1 - go) + 0.12 * go * (1 - go) * 4 - (b.bp.ride - 0.02) * down * 0.6, 0.42 + 0.34 * go + 0.25 * down, k);
          else if (!F && b.alert < 0.5 && tw > 0.3) b.reach(i, sx * 0.1, 0.02 + 0.05 * Math.sin(b.t * 19 + i * PI), 0.44, sat(tw - 0.3));
        } else if (go > 0 && go < 1) b.reach(i, h[0] * 0.75, -0.04, h[1] - 0.22, 0.9);
        // current locks them out straight
        if (m.shock > 0 && !F) b.reach(i, h[0] * 1.3, -b.bp.ride + 0.02, h[1] * 1.3, m.shock * 0.85);
        // dead, they are limp while it is in the air; once it is down they draw in over it, shaking, and the shaking dies
        if (F && b.down >= 0) { const sh = Math.exp(-b.down * 2.2); b.reach(i, h[0] * 0.34 + Math.sin(b.t * 37 + i * 1.7) * 0.08 * sh, F.lie + 0.2 + Math.sin(b.t * 31 + i * 2.3) * 0.07 * sh, h[1] * 0.34 + Math.cos(b.t * 41 + i) * 0.08 * sh, 0.2 + 0.8 * smooth(b.down / 0.5)); }
      }
    },
  };
}

// ------------------------------------------------------------------ tenter
function tenter(): Blueprint {
  // (its plates were a survey machine's once: old ivory enamel, flaking, rust run down from every seam)
  const SHELL: RGB = [0.1, 0.088, 0.075], PALE: RGB = [0.2, 0.16, 0.11], COAT: RGB = [3.3, 2.95, 2.2];
  // a narrow thorax slung between four hips, plated down its back, spined
  const hull = forge()
    .chitin(PALE).ball(0.24, 0, -0.1, -0.02, 0.9, 0.85, 2.2)
    .paint(COAT, 1)
    .lathe([[0.23, 0.2], [0.29, 0.03], [0.23, -0.17]], 10, 3.1, 0.024, 0, 0.0, 0.3, -HPI, 0, 0, [5, 0.09], 5)
    .lathe([[0.24, 0.2], [0.3, 0.03], [0.2, -0.2]], 10, 3.1, 0.024, 0, 0.0, -0.36, -HPI, 0, 0, [5, 0.09], 5)
    .paint(IRON).bolts(7, 0.241, 0.016, 0, 0, 0.44, -HPI, 0, 0, 2.5, { rib: [5, 0.09] }).bolts(7, 0.253, 0.016, 0, 0, 0.16, -HPI, 0, 0, 2.5, { rib: [5, 0.09] }).bolts(7, 0.228, 0.016, 0, 0, -0.22, -HPI, 0, 0, 2.5, { rib: [5, 0.09] }).bolts(7, 0.256, 0.016, 0, 0, -0.52, -HPI, 0, 0, 2.5, { rib: [5, 0.09] })
    .paint(STEEL).ram([0.17, -0.2, 0.42], [0.15, -0.22, -0.4], 0.026).ram([-0.17, -0.2, 0.42], [-0.15, -0.22, -0.4], 0.026)
    .chitin(SHELL)
    .horn([[0, 0.22, 0.36], [0, 0.36, 0.3], [0, 0.42, 0.16]], [0.03, 0.018, 0.002], 5).horn([[0, 0.22, -0.3], [0, 0.4, -0.4], [0, 0.44, -0.58]], [0.034, 0.02, 0.002], 5)
    .horn([[0, 0.05, -0.5], [0, 0.0, -0.72], [0, -0.14, -0.9]], [0.1, 0.06, 0.004], 6)
    .veins(0, 0.0, 0, 0.6)
    .paint(STEEL).ring(0.25, 0.024, 0, -0.03, 0.5, HPI, 0, 0, 16).ring(0.2, 0.02, 0, -0.03, -0.5, HPI, 0, 0, 14)
    .paint(IRON).hose([[0.1, 0.16, 0.42], [0.2, 0.26, 0.1], [0.14, 0.2, -0.36]], 0.02).hose([[-0.1, 0.16, 0.42], [-0.21, 0.24, 0.05], [-0.12, 0.2, -0.36]], 0.016)
    .cyl(0.035, 0.035, 0.34, 0, -0.27, -0.02, 0, 0, 0, 8);
  for (let i = 0; i < 4; i++) { const sx = i % 2 ? -1 : 1, sz = i < 2 ? 1 : -1; hull.paint(BRASS).bead(0.085, sx * 0.2, -0.02, sz * 0.32).paint(STEEL).cyl(0.05, 0.05, 0.1, sx * 0.25, -0.02, sz * 0.32, 0, 0, HPI, 8); }
  const crest = forge()
    .paint(COAT, 1).lathe([[0.27, 0.24], [0.35, 0.04], [0.27, -0.2]], 10, 2.7, 0.024, 0, 0, 0, -HPI, 0, 0, [5, 0.1], 5)
    .paint(IRON).bolts(7, 0.292, 0.017, 0, 0, -0.19, -HPI, 0, 0, 2.1, { rib: [5, 0.1] }).bolts(7, 0.289, 0.017, 0, 0, 0.15, -HPI, 0, 0, 2.1, { rib: [5, 0.1] })
    .chitin(SHELL).horn([[0, 0.28, 0.02], [0, 0.5, -0.06], [0, 0.6, -0.26]], [0.04, 0.022, 0.002], 5).horn([[0.12, 0.24, 0.04], [0.2, 0.36, -0.02], [0.24, 0.4, -0.16]], [0.024, 0.014, 0.002], 5).horn([[-0.12, 0.24, 0.04], [-0.2, 0.36, -0.02], [-0.24, 0.4, -0.16]], [0.024, 0.014, 0.002], 5)
    .veins(0, 0.1, 0, 0.4);
  // a small low head: it looks down at what it hunts
  const head = forge()
    .chitin(SHELL).ball(0.12, 0, 0, 0.1, 0.95, 0.8, 1.5)
    .paint(COAT, 1).lathe([[0.1, 0.12], [0.135, 0], [0.11, -0.1]], 8, 2.6, 0.014, 0, 0.02, 0.06, -HPI, 0, 0, [3, 0.1], 4)
    .chitin(SHELL).horn([[0.07, -0.04, 0.2], [0.13, -0.16, 0.3], [0.05, -0.3, 0.3]], [0.03, 0.02, 0.002], 5).horn([[-0.07, -0.04, 0.2], [-0.13, -0.16, 0.3], [-0.05, -0.3, 0.3]], [0.03, 0.02, 0.002], 5)
    .horn([[0.06, 0.07, 0.0], [0.16, 0.2, -0.08], [0.2, 0.22, -0.26]], [0.016, 0.01, 0.002], 4).horn([[-0.06, 0.07, 0.0], [-0.16, 0.2, -0.08], [-0.2, 0.22, -0.26]], [0.016, 0.01, 0.002], 4)
    .paint(STEEL).box(0.14, 0.03, 0.12, 0, -0.085, 0.16, 0.2, 0, 0, 0.01)
    .glow(AMBER, 1).bead(0.022, 0.07, 0.03, 0.235).bead(0.022, -0.07, 0.03, 0.235).bead(0.015, 0.1, 0.0, 0.18).bead(0.015, -0.1, 0.0, 0.18).bead(0.013, 0.035, 0.07, 0.22).bead(0.013, -0.035, 0.07, 0.22);
  // the lantern: a sac of amber slung under it in an iron cage, on a stalk of sinew
  const lantern = forge()
    .chitin(PALE).sinew([0, 0, 0], [0, -0.3, 0], 4, 0.035, 0.016, 0.4)
    .organ(AMBER).ball(0.21, 0, -0.5, 0, 0.95, 1.12, 0.95)
    .chitin(SHELL).lathe([[0.1, 0.06], [0.16, -0.02], [0.17, -0.08]], 12, TAU, 0.012, 0, -0.28, 0).horn([[0, -0.72, 0], [0, -0.8, 0.01], [0, -0.9, 0]], [0.06, 0.035, 0.003], 6)
    .paint(IRON).ring(0.218, 0.008, 0, -0.5, 0, HPI, 0.3, 0, 16).ring(0.218, 0.008, 0, -0.5, 0, HPI, 0.3 + HPI, 0, 16)
    .paint(BRASS).cyl(0.07, 0.11, 0.05, 0, -0.26, 0, 0, 0, 0, 10);
  const gland = (sx: number): ReturnType<typeof forge> => forge().organ(AMBER).ball(0.085, 0, 0, 0, 1, 1, 1.4).chitin(SHELL).lathe([[0.06, 0.03], [0.08, -0.01]], 8, TAU, 0.01, 0, 0, 0, 0, 0, sx * HPI);
  // a stilt: thigh out to a knee, then a long shin down to a hooked foot. The lantern's light runs down them in threads
  const up = forge()
    .paint(COAT, 1).horn([[0, 0, 0], [0, -0.48, 0.04], [0, -0.95, 0]], [0.08, 0.1, 0.07], 6)
    .chitin(PALE).sinew([0, -0.08, -0.04], [0, -0.86, -0.04], 3, 0.07, 0.02, 0.3).veins(0, 0, 0, 1.5, 0.75)
    .paint(IRON).ring(0.1, 0.014, 0, -0.2, 0.02, 0, 0, 0, 10).ring(0.102, 0.014, 0, -0.72, 0.03, 0, 0, 0, 10)
    .paint(STEEL).ram([0, -0.1, 0.12], [0, -0.86, 0.1], 0.028, 0.5).done(0.9);
  const low = forge()
    .chitin(SHELL).horn([[0, 0.02, 0.03], [0, 0.16, 0.14], [0, 0.4, 0.16]], [0.06, 0.035, 0.002], 5)
    .horn([[0, 0, 0], [0, -0.9, 0.08], [0, -1.8, 0.06], [0, -2.5, -0.02]], [0.085, 0.066, 0.046, 0.032], 6, 12)
    .horn([[0, -1.2, 0.08], [0, -1.27, 0.24], [0, -1.15, 0.36]], [0.036, 0.02, 0.002], 4).veins(0, 0.6, 0, 3.4, 0.75)
    .paint(BRASS).bead(0.105).paint(STEEL).cyl(0.06, 0.06, 0.24, 0, 0, 0, 0, 0, HPI, 8)
    .horn([[0, -2.44, -0.02], [0, -2.58, 0.0], [0, -2.62, 0.1], [0, -2.5, 0.18]], [0.04, 0.032, 0.02, 0.002], 5, 8).done();
  // a fore-hook: an arm that carries its elbow high, and from the elbow a scythe longer than the arm, barbed down its back
  const arm = forge()
    .chitin(SHELL).horn([[0, 0, 0], [0, -0.55, 0.04], [0, -1.1, 0]], [0.065, 0.085, 0.06], 6)
    .chitin(PALE).sinew([0, -0.1, -0.03], [0, -1.0, -0.03], 3, 0.06, 0.016, 0.3).veins(0, 0, 0, 1.6, 0.6)
    .paint(BRASS).bead(0.08).done();
  const hook = forge()
    .chitin(SHELL).horn([[0, 0, 0.02], [0, -0.5, 0.07], [0, -1.0, 0.03], [0, -1.26, -0.1]], [0.07, 0.06, 0.042, 0.02], 6, 10)
    .horn([[0, -0.2, 0.08], [0, -0.1, 0.2], [0, 0.06, 0.26]], [0.035, 0.02, 0.002], 4).horn([[0, -0.55, 0.1], [0, -0.46, 0.22], [0, -0.3, 0.28]], [0.032, 0.018, 0.002], 4).horn([[0, -0.88, 0.07], [0, -0.8, 0.18], [0, -0.66, 0.23]], [0.026, 0.015, 0.002], 4)
    .veins(0, 0, 0, 1.8, 0.6)
    .paint(STEEL).plate([[0.03, 0.0], [0.05, -0.5], [0.0, -1.02], [-0.14, -1.3], [-0.36, -1.47], [-0.2, -1.14], [-0.13, -0.8], [-0.11, -0.4], [-0.1, 0.0]], 0.026, 0, 0, 0, 0, -HPI, 0, 0.006)
    .paint(BRASS).bead(0.075).paint(STEEL).cyl(0.045, 0.045, 0.18, 0, 0, 0, 0, 0, HPI, 8).done();
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(0.9), at: [0, 0, 0], mass: 1.6 },
    { name: 'head', parent: 'hull', geo: head.done(1.4), at: [0, -0.1, 0.56], mass: 0.6 },
    { name: 'lantern', parent: 'hull', geo: lantern.done(), at: [0, -0.26, -0.02], organ: true, mass: 0.8 },
    { name: 'glandL', parent: 'hull', geo: gland(1).done(), at: [0.2, 0.1, -0.04], organ: true, sheds: 0.66 },
    { name: 'glandR', parent: 'hull', geo: gland(-1).done(), at: [-0.2, 0.1, -0.04], organ: true, sheds: 0.33 },
    { name: 'crest', parent: 'hull', geo: crest.done(0.9), at: [0, 0.02, -0.03], sheds: 0.5, mass: 0.6 },
  ];
  const legs: LegDef[] = [];
  for (let i = 0; i < 4; i++) {
    // front left, front right, back left, back right: opposite corners go together
    const sx = i % 2 ? -1 : 1, sz = i < 2 ? 1 : -1;
    links.push({ name: 'up' + i, parent: null, geo: up, at: [0, 0, 0], mass: 0.7, limb: true }, { name: 'low' + i, parent: null, geo: low, at: [0, 0, 0], mass: 0.8, limb: true });
    legs.push({ up: 'up' + i, low: 'low' + i, hip: [sx * 0.2, -0.02, sz * 0.32], l1: 0.95, l2: 2.6, home: [sx * 0.8, sz * 0.92], pole: [sx * 0.9, 0.8, sz * 0.5], group: i === 0 || i === 3 ? 0 : 1 });
  }
  for (let i = 0; i < 2; i++) {
    const sx = i ? -1 : 1;
    links.push({ name: 'arm' + i, parent: null, geo: arm, at: [0, 0, 0], mass: 0.6, limb: true, sheds: i ? 0.28 : undefined }, { name: 'hook' + i, parent: null, geo: hook, at: [0, 0, 0], mass: 0.7, limb: true });
    legs.push({ up: 'arm' + i, low: 'hook' + i, hip: [sx * 0.2, -0.08, 0.44], l1: 1.1, l2: 1.45, home: [sx * 0.2, 1], pole: [sx * 0.5, 1, 0.45], group: 2, arm: true });
  }
  return {
    links, legs, ride: 2.45, height: 3.0, stride: 0.8, stepH: 0.6, pace: [0.3, 0.55], walk: { order: [0, 3, 1, 2], below: 1.7 }, weight: 0.9, heft: 2.6, stomp: 1.6, give: 0.35, bio: BIO.tenter, wear: [0.62, 0.4, 0.5],
    pose(b: Body, m: Motion, dt: number): void {
      const L = act(m, 'lunge'), J = act(m, 'jab'), walk = sat(b.speed / 1.3), see = notice(m), flinch = m.state === 'hit' ? 1 - smooth(m.st / 0.5) : 0;
      // (dying of the current it is held locked till the current lets it go; how it falls after that is not this pose's to say)
      const end = dying(m), F = b.slump, seized = end > 0 && m.death === 'shock' && !F ? 1 : 0, dim = F ? 1 - 0.8 * sat(b.ft / 1.6) : 1;
      // the spear: its hooks stay in the ground a moment after they land, and it has to pull them out
      const rear = L.tell * (1 - L.go) + 0.45 * see, stuck = m.move === 'lunge' && m.state === 'attack' ? (m.hit < 0 ? L.go * L.go : 1 - smooth((m.hit - 0.32) / Math.max(m.after - 0.4, 0.1))) : 0;
      const shake = (rear > 0.7 ? Math.sin(b.t * 47) * 0.012 : 0) + Math.sin(b.t * 31) * 0.05 * m.burn;
      b.hy = Math.sin(b.t * 1.1) * 0.035 + Math.sin(b.gait * 3.9) * 0.05 * walk + 0.24 * rear - 1.05 * stuck + 0.12 * J.tell * (1 - J.hit) - 0.3 * J.down - 0.16 * flinch + 0.12 * m.shock + shake;
      b.hz = Math.sin(b.t * 0.7) * 0.03 - 0.32 * rear + 0.55 * stuck + 0.12 * J.down;
      b.hx = Math.sin(b.t * 0.83 + 1) * 0.04 + Math.sin(b.t * 13) * 0.06 * m.burn;
      b.pitch = clamp(-b.surge * 0.01, -0.12, 0.12) + 0.05 * Math.sin(b.t * 0.9) - 0.4 * rear + 0.6 * stuck + 0.2 * J.down - 0.1 * J.tell * (1 - J.hit) - 0.25 * flinch + Math.sin(b.t * 17) * 0.2 * m.burn;
      b.roll = clamp(b.spin * 0.03, -0.12, 0.12) + Math.sin(b.gait * 1.95) * 0.035 * walk + Math.sin(b.t * 21) * 0.16 * m.burn;
      // what is left of its stilts shakes under it before they go
      if (F && b.down < 0) b.lr = Math.sin(b.ft * 34) * 0.05 * Math.max(0, 1 - b.ft / 0.6);
      b.twist = Math.sin(b.t * 0.6) * 0.04 * (1 - b.alert) + Math.sin(b.t * 9) * 0.1 * m.burn;
      // the lantern hangs plumb whatever the body does, swings after a blow, and beats faster the nearer it is to striking
      b.pulse = 0.4 + 0.8 * b.alert + 3.2 * rear + 2 * J.tell * (1 - J.hit) + 5 * m.burn + 6 * m.shock + 4 * end; b.glow = (0.7 + 0.9 * rear + 0.6 * stuck + 0.5 * J.tell + m.burn + 0.6 * see) * dim;
      b.swell = 0.012 * (0.5 + 0.5 * Math.sin(b.beat * TAU)) + 0.03 * rear + 0.06 * dying(m, 'burn') + 0.05 * dying(m, 'shock'); b.flare = Math.max(sat(dying(m, 'burn') * 2 - 0.5), sat(dying(m, 'shock') * 2.2 - 0.9), m.burn * 0.12);
      ease(b.L.lantern, clamp(-b.pitch - b.fp, -1.3, 1.3) + b.rock2 * -1.6 + clamp(b.surge * 0.03, -0.5, 0.5) + Math.sin(b.t * 1.9) * 0.05, 0, clamp(-b.roll - b.fr, -1.3, 1.3) + b.tilt2 * -1.6 + clamp(b.spin * -0.12, -0.5, 0.5) + Math.sin(b.t * 1.5 + 2) * 0.04, 6, dt);
      // (dead, its head no longer follows him: it hangs)
      if (F) ease(b.L.head, 0.75, 0, b.fr * -0.3, 4, dt);
      else ease(b.L.head, 0.25 - 0.3 * rear + 0.5 * stuck + 0.2 * Math.sin(b.t * 0.8) * (1 - b.alert) - 0.5 * flinch + 0.4 * J.tell, clamp(m.look, -0.8, 0.8) + Math.sin(b.t * 0.47) * 0.5 * (1 - b.alert), Math.sin(b.t * 5.3) * 0.25 * see, 9, dt);
      b.L.crest.rotation.x = b.rock2 * -0.5 - 0.25 * rear;
      for (let i = 0; i < 4; i++) {
        const h = b.legs[i].def.home;
        // the current locks its stilts out straight (falling, they are the ground's: see Body.fall)
        if (!F && (m.shock > 0 || seized > 0)) b.reach(i, h[0] * 1.18, 0, h[1] * 1.18, Math.max(m.shock, seized) * 0.8);
      }
      for (let i = 0; i < 2; i++) {
        const sx = i ? -1 : 1, preen = b.alert < 0.5 ? Math.max(0, Math.sin(b.t * 0.9 + i * 2.4) - 0.6) * 0.3 * Math.sin(b.t * 9 + i) : 0;
        // folded at its breast; lifted high and spread through the tell; driven into the ground where it chose
        let p = hullAt(b, sx * (0.2 + 0.05 * Math.sin(b.t * 1.3 + i * 2)), -0.5 + preen + 0.07 * Math.sin(b.t * 1.7 + i * 3), 1.72 + 0.12 * preen + 0.1 * walk * Math.sin(b.gait * 3.9 + i * PI)), x = p[0], y = p[1], z = p[2];
        const lift = Math.max(rear, 0.7 * flinch, m.burn, i === 1 ? J.tell * (1 - J.hit) : 0);
        if (lift > 0) { p = hullAt(b, sx * (0.62 + 0.3 * m.burn * Math.sin(b.t * 19 + i * 2)), 1.75 + Math.sin(b.t * 43 + i) * 0.02 * rear + 0.3 * m.burn * Math.sin(b.t * 23 + i), -0.1 + 0.6 * m.burn); x += (p[0] - x) * lift; y += (p[1] - y) * lift; z += (p[2] - z) * lift; }
        if (stuck > 0) { x += (sx * 0.2 - x) * stuck; y += (0.04 - y) * stuck; z += (HOOK + 0.05 - z) * stuck; }
        if (i === 1 && J.down > 0) { x += (-0.08 - x) * J.down; y += (0.04 - y) * J.down; z += (JAB - z) * J.down; }
        if (m.shock > 0 || seized > 0) { const k = Math.max(m.shock, seized); p = hullAt(b, sx * 0.9, 0.5, 1.4); x += (p[0] - x) * k; y += (p[1] - y) * k; z += (p[2] - z) * k; }
        if (!F) b.reach(4 + i, x, Math.max(y, 0.04), z, 1);
        // dead: its hooks are thrown wide as it goes over; and once it is down they come up off the ground once more, slowly, and are let fall
        else if (b.down < 0) b.reach(4 + i, sx * 1.1, 2.7, 1.3, 0.05 * sat(b.ft / 0.3));
        else if (b.down > 0.7 && b.down < 1.9) b.reach(4 + i, sx * 0.7, 1.2, 1.6, 0.04 * Math.sin((b.down - 0.7) * 2.62) * (i ? 0.7 : 1));
      }
    },
  };
}

// ------------------------------------------------------------------ distaff
function distaff(): Blueprint {
  const SHELL: RGB = [0.095, 0.08, 0.12], SKIN: RGB = [0.13, 0.095, 0.16], PALE: RGB = [0.17, 0.13, 0.16], COWL: RGB = [2.5, 2.05, 3.5], N = 6, SEG = 6, LEN = 0.28;
  // the cowl: a bell of plate in gores under violet-black enamel, its machine still in the crown, a skirt of skin grown from the rim, a stalk hanging inside
  const hull = forge()
    .paint(COWL, 1).lathe(dome(0.6, 0.2, 1.72, 8, 0.82), 20, TAU, 0.03, 0, 0, 0, 0, 0, 0, [10, 0.075], 10)
    .skin(SKIN, 0.13).lathe([[0.585, -0.1], [0.65, -0.2], [0.61, -0.32], [0.66, -0.43]], 30, TAU, 0.012, 0, 0, 0, 0, 0, 0, [10, 0.07], 7)
    .chitin(PALE).horn([[0, 0.3, 0], [0, -0.2, 0.02], [0, -0.52, 0]], [0.3, 0.2, 0.07], 8, 8)
    .veins(0, 0.5, 0, 0.75, 0.8);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; hull.chitin(SHELL).horn([[Math.sin(a) * 0.28, 0.42, Math.cos(a) * 0.28], [Math.sin(a) * 0.36, 0.52, Math.cos(a) * 0.36], [Math.sin(a) * 0.47, 0.5, Math.cos(a) * 0.47]], [0.035, 0.02, 0.002], 5); }
  hull.paint(STEEL).cyl(0.15, 0.17, 0.08, 0, 0.485, 0, 0, 0, 0, 14).ring(0.598, 0.026, 0, -0.085, 0, 0, 0, 0, 28)
    .paint(BRASS).cyl(0.07, 0.09, 0.1, 0, 0.55, 0, 0, 0, 0, 10).ring(0.17, 0.016, 0, 0.5, 0, 0, 0, 0, 16)
    .paint(IRON).cyl(0.03, 0.03, 0.14, 0.1, 0.56, 0.02, 0, 0, 0.5, 6);
  // the cowl's own ribs still show through what has grown over it
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU, sa = Math.sin(a), ca = Math.cos(a), at = (t: number): [number, number, number] => [Math.sin(t) * 0.648 * sa, Math.cos(t) * 0.648 * 0.82, Math.sin(t) * 0.648 * ca];
    hull.paint(BRASS).horn([at(0.27), at(0.7), at(1.15), at(1.58)], [0.02, 0.016, 0.016, 0.02], 4, 9).cyl(0.022, 0.022, 0.05, sa * 0.615, -0.085, ca * 0.615, 0, 0, 0, 6);
    // a port in each gore, where the light shows: a brass bezel, bolted
    const w = ((i + 0.5) / 10) * TAU;
    hull.paint(BRASS).ring(0.104, 0.013, Math.sin(w) * 0.588, 0.13, Math.cos(w) * 0.588, HPI - 0.3, w, 0, 12, 0.66, 1.08);
  }
  hull.paint(IRON).bolts(20, 0.601, 0.013, 0, -0.03, 0, 0, 0, 0, TAU, { rib: [10, 0.075] })
    .hose([[0.12, 0.5, 0.08], [0.3, 0.44, 0.2], [0.44, 0.32, 0.25]], 0.014).hose([[-0.1, 0.5, -0.1], [-0.28, 0.46, -0.24], [-0.36, 0.36, -0.36]], 0.012);
  // the ring of light: a hoop of it inside the rim, and where it shows through the bell between the ribs
  const halo = forge().organ(VIOLET).ring(0.47, 0.085, 0, -0.16, 0, 0, 0, 0, 24);
  for (let i = 0; i < 10; i++) { const a = ((i + 0.5) / 10) * TAU, r = 0.565, y = 0.13; halo.organ(VIOLET).ball(0.075, Math.sin(a) * r, y, Math.cos(a) * r, 0.9, 1.5, 0.55, 0, a, 0); }
  const core = forge().organ(VIOLET).ball(0.17, 0, -0.5, 0, 1, 1.25, 1).chitin(SHELL).horn([[0, -0.68, 0], [0, -0.8, 0.02], [0, -0.92, 0]], [0.06, 0.035, 0.003], 6).paint(IRON).ring(0.165, 0.011, 0, -0.5, 0, 0, 0, 0, 14);
  const crown = forge().organ(VIOLET).ball(0.1, 0, 0.64, 0, 1, 0.8, 1).paint(IRON).ring(0.105, 0.01, 0, 0.64, 0, HPI, 0, 0, 10).ring(0.105, 0.01, 0, 0.64, 0, HPI, HPI, 0, 10);
  // a tendril: short stiff lengths, knuckled, thinning to a steel sting
  const seg = [0, 1, 2].map((k) => {
    const r = [0.052, 0.038, 0.024][k], f = forge().chitin(k ? SHELL : PALE).bead(r * 1.25).horn([[0, 0, 0], [0, -LEN * 0.5, r * 0.3], [0, -LEN, 0]], [r, r * 0.9, r * 0.72], 5, 4).glow(VIOLET, 0.9).bead(r * 0.42, 0, -LEN * 0.12, r * 0.95);
    if (k === 0) f.paint(BRASS).cyl(r * 1.15, r * 1.15, 0.04, 0, -LEN * 0.5, r * 0.15, 0, 0, 0, 7);
    if (k === 1) f.chitin(SHELL).horn([[0, -LEN * 0.4, 0.02], [0, -LEN * 0.5, 0.09], [0, -LEN * 0.36, 0.13]], [0.016, 0.01, 0.001], 4);
    if (k === 2) f.paint(STEEL).horn([[0, -LEN * 0.9, 0], [0, -LEN * 1.2, 0.01], [0, -LEN * 1.5, 0]], [0.018, 0.012, 0.001], 5).glow(VIOLET, 1.2).bead(0.022, 0, -LEN * 0.92, 0);
    return f.done();
  });
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(0.8), at: [0, 0, 0], mass: 1.4 },
    { name: 'halo', parent: 'hull', geo: halo.done(), at: [0, 0, 0], organ: true },
    { name: 'core', parent: 'hull', geo: core.done(), at: [0, 0, 0], organ: true, sheds: 0.3 },
    { name: 'crown', parent: 'hull', geo: crown.done(), at: [0, 0, 0], organ: true, sheds: 0.6 },
  ];
  const chains: ChainDef[] = [];
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.5) / N) * TAU, x = Math.sin(a), z = Math.cos(a), names: string[] = [];
    for (let j = 0; j < SEG; j++) { names.push(`t${i}_${j}`); links.push({ name: names[j], parent: null, geo: seg[j < 2 ? 0 : j < 5 ? 1 : 2], at: [0, 0, 0], mass: 0.3, limb: true, slight: true, sheds: j === 3 && i === 1 ? 0.45 : j === 2 && i === 4 ? 0.2 : undefined }); }
    chains.push({ links: names, from: 'hull', at: [x * 0.44, -0.3, z * 0.44], len: LEN, grav: 10, keep: 0.05, out: [x * 0.16, -1, z * 0.16], firm: [0.16, 0.015] });
  }
  return {
    links, legs: [], chains, ride: 2.2, height: 2.75, hover: true, stride: 1, stepH: 0, heft: 2, give: 0.9, bio: BIO.distaff, wear: [0.5, 0.14, 0.38],
    pose(b: Body, m: Motion, dt: number): void {
      const D = act(m, 'discharge'), W = act(m, 'lash'), see = notice(m), flinch = m.state === 'hit' ? 1 - smooth(m.st / 0.4) : 0, end = dying(m);
      const c = Math.cos(m.yaw), s = Math.sin(m.yaw), lx = m.vx * c - m.vz * s, lz = m.vx * s + m.vz * c;
      // it swims: the bell closes quickly and opens slowly, and each stroke lifts it
      const ph = (b.t * (0.55 + 0.25 * b.alert)) % 1, stroke = ph < 0.18 ? Math.sin((ph / 0.18) * HPI) : Math.pow(Math.cos(((ph - 0.18) / 0.82) * HPI), 2);
      // (dying of the current it is held, stiff, till the current lets it go)
      const F = b.slump, charge = D.tell * (1 - D.hit), seized = end > 0 && m.death === 'shock' && !F ? 1 : 0;
      // let go, its bell empties: it sags as it sinks, and lists; where it lands it is pressed flat, and shudders like the jelly it is
      const sag = F ? smooth((b.ft - 0.05) / 0.7) : 0, flat = F && b.down >= 0 ? smooth(b.down / 0.3) : 0;
      const squeeze = stroke * (0.07 + 0.03 * b.alert) * (1 - sag) + 0.1 * charge + 0.08 * W.tell * (1 - W.hit) - 0.16 * D.down - 0.1 * flinch + Math.sin(b.t * 27) * 0.06 * m.burn;
      const wide = 1 - squeeze + 0.16 * sag + 0.1 * flat - 0.4 * b.wob;
      b.hull.scale.set(wide, Math.max(0.16, 1 + squeeze * 1.3 - 0.58 * sag + 0.55 * b.wob), wide);
      b.hy = Math.sin(b.t * 1.3) * 0.07 + (stroke - 0.4) * 0.09 * (1 - sag) + 0.3 * charge - 0.4 * D.down + 0.18 * see - 0.2 * flinch + Math.sin(b.t * 15) * 0.07 * m.burn;
      b.hx = Math.sin(b.t * 11) * 0.07 * m.burn; b.hz = -0.25 * W.tell * (1 - W.hit) + 0.3 * W.down;
      b.pitch = clamp(lz * 0.13, -0.4, 0.4) + Math.sin(b.t * 0.9) * 0.05 - 0.3 * W.tell * (1 - W.hit) + 0.4 * W.down + Math.sin(b.t * 19) * 0.25 * m.burn;
      b.roll = clamp(-lx * 0.13, -0.4, 0.4) + Math.sin(b.t * 0.7 + 1) * 0.05 + Math.sin(b.t * 23) * 0.25 * m.burn;
      if (F && b.down < 0) { b.lr = 0.34 * sag * Math.sin(b.ft * 7); b.lp = 0.2 * sag * Math.sin(b.ft * 5.3 + 1); }
      b.twist = b.t * 0.12 * (1 - b.alert) + (charge > 0 ? Math.sin(b.t * 53) * 0.03 * charge : 0);
      b.pulse = 0.35 + 0.6 * b.alert + 4 * charge + 2 * W.tell + 5 * m.burn + 6 * m.shock + 3 * end; b.glow = (0.65 + 1.2 * charge + 1.5 * D.down + 0.5 * W.tell + 0.6 * see + m.burn) * (1 - 0.8 * sag);
      b.swell = 0.01 * stroke + 0.035 * charge + 0.05 * dying(m, 'burn') + 0.05 * dying(m, 'shock'); b.flare = Math.max(D.down * 0.7, sat(charge * 2 - 1.4) * 0.45, sat(dying(m, 'burn') * 2 - 0.6), sat(dying(m, 'shock') * 2 - 0.9), m.burn * 0.12);
      for (let i = 0; i < N; i++) {
        const ch = b.chains[i], o = ch.def.out, a = ((i + 0.5) / N) * TAU, front = Math.cos(a) > 0.2;
        // they trail and sway, and are drawn in as the bell closes
        ch.ox = o[0] * (1.6 - 1.9 * stroke) + Math.sin(b.t * 1.1 + i * 1.9) * 0.14; ch.oz = o[2] * (1.6 - 1.9 * stroke) + Math.cos(b.t * 0.9 + i * 2.3) * 0.14;
        // gathering current they rise and spread stiff, shaking; let go, every one of them goes to the ground about it
        if (charge > 0) { ch.ox += (o[0] * 8 - ch.ox) * charge; ch.oz += (o[2] * 8 - ch.oz) * charge; ch.oy = -1 + 0.8 * charge; ch.firm = 1 + 5 * charge; }
        if (D.down > 0) b.whip(i, Math.sin(a) * 2.1, 0.05, Math.cos(a) * 2.1, 0.75 * D.down);
        // the lash: the front ones drawn up and back, and thrown
        if (front && W.tell > 0) { if (W.hit <= 0) b.whip(i, Math.sin(a) * 1.4, 3.1, -0.7, 0.45 * W.tell); else b.whip(i, Math.sin(a) * 0.35, 1.0 + 0.3 * Math.sin(i * 5), Math.min(m.dist, 2.6) - 0.2, 0.9 * W.down); }
        if (see > 0) { ch.ox += o[0] * 5 * see; ch.oz += o[2] * 5 * see; ch.oy = -1 + 0.5 * see; ch.firm = 1 + 3 * see; }
        if (!F && (m.shock > 0 || seized > 0)) { const k = Math.max(m.shock, seized); ch.ox = o[0] * 7; ch.oz = o[2] * 7; ch.oy = -0.25; ch.firm = 1 + 5 * k; }
        // dead, nothing floats them: they whip as it sinks, come down about it, and what is left in them twitches itself out
        const whip = F ? (b.down < 0 ? 0.8 : 0.5 * Math.exp(-b.down * 2.5)) : 0;
        if (F) { ch.firm = 0.04; ch.g = 2.4; }
        if (m.burn > 0.05 || flinch > 0.3 || whip > 0.02) b.flail(i, 9 * Math.max(m.burn, flinch * 0.6, whip), dt);
      }
    },
  };
}

export const BIO_PRINTS: Record<BioKind, () => Blueprint> = { spinneret, tenter, distaff };
