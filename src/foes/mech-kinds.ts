// The machines of Selvage. The town wove; these are what served its looms, and they have gone on working with no one
// to work for. Four of them, named for what they were:
//   bobbin   a spool on four needles. Small, quick, comes in numbers; it rears and stabs.
//   treadle  a walker on back-bent legs, a shear for an arm. What kept the looms' frames.
//   shuttle  it flies, as a shuttle is thrown: a hull between two blades that close like shears.
//   mangle   the press. Two rollers for shoulders, two platens for hands, a furnace in its belly.
// Each is a blueprint: its pieces (forged in mech-kit), where they hinge, where its feet rest, and a pose that says
// how it carries itself when it walks, winds up and strikes.
import { HPI, clamp, damp, sat } from '../core/math';
import { BIO_PRINTS, type BioKind } from './bio-kinds';
import type { Blueprint, Body, LegDef, LinkDef, Motion } from './mech';
import { forge, type RGB } from './mech-kit';

const STEEL: RGB = [1.15, 1.15, 1.22], IRON: RGB = [0.5, 0.5, 0.56], BRASS: RGB = [2.3, 1.55, 0.6], COPPER: RGB = [2.7, 1.05, 0.48];
const BONE: RGB = [2.7, 2.5, 2.05], OXIDE: RGB = [2.2, 0.48, 0.28], OCHRE: RGB = [2.7, 1.75, 0.38], SLATE: RGB = [0.8, 1.1, 1.45];
const EYE: RGB = [1, 0.13, 0.06], COAL: RGB = [1, 0.42, 0.08];

/** The Vigil's machines: their bodies are fetched, not forged (wardens.ts). */
export type WardenKind = 'lancer' | 'hound' | 'bulwark' | 'arbalest' | 'skitter';
export type Kind = 'bobbin' | 'treadle' | 'shuttle' | 'mangle' | BioKind | WardenKind;

// How far through its blow it is: `up` rises through the wind-up and is let go as the blow falls, `down` is the blow
// itself and what is left of it while it recovers.
export function blow(m: Motion): { up: number; down: number; hit: number } {
  if (m.state !== 'attack') return { up: 0, down: 0, hit: 0 };
  const a = sat(m.st / m.wind), hit = sat((m.st - m.wind) / 0.07), rec = sat((m.st - m.wind - 0.07) / Math.max(m.after - 0.07, 0.01));
  const up = (1 - (1 - a) * (1 - a)) * (1 - hit), down = hit * (1 - rec * rec * (3 - 2 * rec));
  return { up, down, hit };
}
export const ease = (o: { rotation: { x: number; y: number; z: number } }, x: number, y: number, z: number, k: number, dt: number): void => {
  o.rotation.x = damp(o.rotation.x, x, k, dt); o.rotation.y = damp(o.rotation.y, y, k, dt); o.rotation.z = damp(o.rotation.z, z, k, dt);
};

// ------------------------------------------------------------------ bobbin
function bobbin(): Blueprint {
  const hull = forge()
    .paint(IRON).cyl(0.2, 0.2, 0.25)
    .paint(BONE, 1).cyl(0.35, 0.31, 0.045, 0, -0.135, 0, 0, 0, 0, 18).cyl(0.31, 0.35, 0.045, 0, 0.135, 0, 0, 0, 0, 18)
    .paint(STEEL).cyl(0.365, 0.365, 0.018, 0, -0.165, 0, 0, 0, 0, 18).cyl(0.365, 0.365, 0.018, 0, 0.165, 0, 0, 0, 0, 18)
    .paint(IRON).cyl(0.09, 0.17, 0.1, 0, -0.22, 0)
    .paint(STEEL).cyl(0.01, 0.05, 0.34, 0, -0.42, 0.02, 0, 0, 0, 8)
    .glow(EYE, 0.7).ring(0.06, 0.012, 0, -0.275, 0.02);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * HPI; hull.paint(IRON).box(0.11, 0.1, 0.13, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3, 0, a, 0).paint(BRASS).cyl(0.03, 0.03, 0.15, Math.sin(a) * 0.33, 0, Math.cos(a) * 0.33, 0, a, HPI, 8); }
  const coil = forge().paint(COPPER);
  for (let i = 0; i < 6; i++) coil.ring(0.226, 0.023, 0, -0.085 + i * 0.034, 0);
  const cap = forge().paint(STEEL).ball(0.27, 0, 0, 0, 1, 0.42, 1).paint(BONE, 1).ring(0.2, 0.014, 0, 0.07, 0);
  const head = forge()
    .paint(IRON).cyl(0.1, 0.1, 0.1, 0, 0.06, 0)
    .paint(STEEL).box(0.19, 0.15, 0.24, 0, 0.11, 0.06)
    .paint(BONE, 1).box(0.21, 0.022, 0.14, 0, 0.195, 0.1, 0.12)
    .glow(EYE).ball(0.066, 0, 0.11, 0.165, 1, 1, 0.6)
    .paint(IRON).cyl(0.005, 0.007, 0.34, 0.05, 0.3, -0.04, -0.25, 0, 0.1, 5).cyl(0.005, 0.007, 0.26, -0.05, 0.27, -0.04, -0.3, 0, -0.14, 5);
  const up = forge()
    .paint(BRASS).cyl(0.055, 0.055, 0.12, 0, 0, 0, 0, 0, HPI, 10)
    .paint(STEEL).taper(0.075, 0.5, 0.095, 1.35, 1.4, 0, -0.25, 0)
    .paint(BONE, 1).box(0.065, 0.3, 0.02, 0, -0.2, 0.064)
    .paint(IRON).cyl(0.013, 0.013, 0.38, 0.04, -0.22, -0.03, 0, 0, 0, 6).done();
  const low = forge()
    .paint(BRASS).cyl(0.06, 0.06, 0.13, 0, 0, 0, 0, 0, HPI, 10)
    .paint(STEEL).cyl(0.008, 0.052, 0.98, 0, -0.49, 0, 0, 0, 0, 8)
    .paint(IRON).plate([[0, 0], [0.11, -0.03], [0.05, -0.34], [0, -0.3]], 0.03, 0, -0.03, 0, 0, -HPI, 0)
    .glow(EYE, 0.6).box(0.014, 0.1, 0.014, 0, -0.16, 0.085).done();
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(), at: [0, 0, 0], mass: 1.6 },
    { name: 'coil', parent: 'hull', geo: coil.done(), at: [0, 0, 0], sheds: 0.45 },
    { name: 'cap', parent: 'hull', geo: cap.done(), at: [0, 0.17, 0], sheds: 0.75 },
    { name: 'head', parent: 'hull', geo: head.done(), at: [0, 0.2, 0.05] },
  ];
  const legs: LegDef[] = [];
  for (let i = 0; i < 4; i++) {
    // front left, front right, back right, back left
    const a = [0.75, -0.75, -2.35, 2.35][i], sx = Math.sin(a), cz = Math.cos(a);
    links.push({ name: 'up' + i, parent: null, geo: up, at: [0, 0, 0], mass: 0.5 }, { name: 'low' + i, parent: null, geo: low, at: [0, 0, 0], mass: 0.5 });
    legs.push({ up: 'up' + i, low: 'low' + i, hip: [sx * 0.31, 0, cz * 0.31], l1: 0.5, l2: 0.98, home: [sx * 0.8, cz * 0.8], pole: [sx * 0.55, 1, cz * 0.55], group: i % 2 });
  }
  return {
    links, legs, ride: 0.62, height: 1.15, stride: 0.34, stepH: 0.22,
    pose(b: Body, m: Motion, dt: number): void {
      const { up, down } = blow(m), run = sat(b.speed / 3.5);
      b.hy = -0.2 * (1 - b.alert) + Math.sin(b.t * 2.3) * 0.012 + Math.sin(b.gait * 9) * 0.02 * run + 0.12 * up - 0.1 * down;
      b.pitch = 0.1 * run - 0.6 * up + 0.42 * down; b.hz = -0.12 * up + 0.4 * down;
      ease(b.L.head, -0.25 * up, clamp(m.look, -1.3, 1.3), 0, 12, dt);
      // it rears, both front needles drawn back over it, and drives them into what is in front of it
      if (up + down > 0.001) for (let i = 0; i < 2; i++) { const sx = i ? -1 : 1; b.reach(i, sx * (0.36 - 0.2 * down), 0.95 * up + 0.42 * down + 0.05, 0.5 * up + 1.25 * down, Math.max(up, down)); }
    },
  };
}

// ------------------------------------------------------------------ treadle
function treadle(): Blueprint {
  // a pod slung between two haunches: sloped brow over a slit of an eye, engine and stacks behind, the hips outboard
  const hull = forge()
    .paint(IRON).taper(0.5, 0.24, 0.5, 0.9, 0.9, 0, 0, 0)
    .paint(BRASS).cyl(0.1, 0.1, 0.98, 0, 0.02, 0, 0, 0, HPI, 12)
    .paint(IRON).cyl(0.17, 0.17, 0.1, 0.43, 0.02, 0, 0, 0, HPI, 14).cyl(0.17, 0.17, 0.1, -0.43, 0.02, 0, 0, 0, HPI, 14)
    .paint(OXIDE, 1).taper(0.72, 0.44, 0.86, 0.84, 0.8, 0, 0.36, 0.1, 0.1, 0, 0, 0.06, 0.05)
    .paint(STEEL).taper(0.66, 0.22, 0.34, 0.9, 0.35, 0, 0.3, 0.6, 0.55, 0, 0, 0, 0.03)
    .paint(IRON).box(0.76, 0.07, 0.9, 0, 0.13, 0.1, 0.1, 0, 0, 0.02)
    .paint(STEEL).box(0.2, 0.06, 0.5, 0, 0.6, 0.02, 0.1).box(0.74, 0.05, 0.1, 0, 0.59, 0.36, 0.1)
    .paint(IRON).box(0.16, 0.1, 0.3, 0.24, 0.6, -0.08, 0.1).box(0.16, 0.1, 0.3, -0.24, 0.6, -0.08, 0.1)
    .paint(STEEL).box(0.12, 0.012, 0.03, 0.24, 0.656, -0.02, 0.1).box(0.12, 0.012, 0.03, 0.24, 0.652, -0.08, 0.1).box(0.12, 0.012, 0.03, 0.24, 0.646, -0.14, 0.1).box(0.12, 0.012, 0.03, -0.24, 0.656, -0.02, 0.1).box(0.12, 0.012, 0.03, -0.24, 0.652, -0.08, 0.1).box(0.12, 0.012, 0.03, -0.24, 0.646, -0.14, 0.1)
    .paint(BRASS).cyl(0.07, 0.07, 0.94, 0, 0.42, 0.34, 0, 0, HPI, 10)
    .paint(IRON).hose([[0.22, 0.2, 0.5], [0.3, 0.08, 0.42], [0.26, -0.04, 0.2]], 0.024).hose([[-0.2, 0.2, 0.52], [-0.31, 0.06, 0.42], [-0.26, -0.05, 0.18]], 0.02);
  const head = forge()
    .paint(IRON).box(0.44, 0.16, 0.2, 0, 0, 0, 0, 0, 0, 0.03)
    .glow(EYE).box(0.32, 0.04, 0.02, 0, 0.0, 0.105)
    .paint(STEEL).box(0.5, 0.035, 0.24, 0, 0.095, 0.03, 0.2).box(0.035, 0.13, 0.2, 0.235, 0, 0.02).box(0.035, 0.13, 0.2, -0.235, 0, 0.02)
    .paint(IRON).cyl(0.006, 0.008, 0.4, 0.2, 0.25, -0.06, -0.3, 0, 0.12, 5);
  const cowl = forge()
    .paint(OXIDE, 1).taper(0.7, 0.13, 0.5, 0.8, 0.6, 0, 0, 0, 0.3, 0, 0, 0, 0.04)
    .paint(BONE, 1).box(0.14, 0.135, 0.42, 0, 0.004, 0.0, 0.3)
    .paint(STEEL).box(0.74, 0.03, 0.07, 0, -0.03, 0.22, 0.3);
  const pack = forge()
    .paint(IRON).box(0.6, 0.38, 0.26, 0, 0, 0, 0, 0, 0, 0.05)
    .paint(BRASS).cyl(0.08, 0.08, 0.5, 0, -0.1, -0.14, 0, 0, HPI, 10)
    .paint(STEEL).cyl(0.055, 0.045, 0.5, 0.18, 0.3, -0.06, -0.3, 0, 0, 8).cyl(0.055, 0.045, 0.5, -0.18, 0.3, -0.06, -0.3, 0, 0, 8)
    .paint(IRON).cyl(0.062, 0.062, 0.05, 0.18, 0.5, -0.122, -0.3, 0, 0, 8).cyl(0.062, 0.062, 0.05, -0.18, 0.5, -0.122, -0.3, 0, 0, 8)
    .glow(COAL, 0.8).cyl(0.036, 0.036, 0.02, 0.18, 0.545, -0.136, -0.3, 0, 0, 8).cyl(0.036, 0.036, 0.02, -0.18, 0.545, -0.136, -0.3, 0, 0, 8);
  const armR = forge()
    .paint(BRASS).ball(0.12)
    .paint(STEEL).box(0.13, 0.4, 0.16, 0, -0.2, 0)
    .paint(OXIDE, 1).taper(0.2, 0.24, 0.3, 0.8, 0.8, -0.04, -0.02, 0)
    .paint(BRASS).cyl(0.06, 0.06, 0.17, 0, -0.4, 0, 0, 0, HPI, 8);
  const bladeR = forge()
    .paint(IRON).box(0.14, 0.3, 0.17, 0, -0.14, 0, 0, 0, 0, 0.03)
    .paint(STEEL).plate([[-0.08, -0.2], [0.11, -0.25], [0.15, -0.95], [0.0, -1.3], [-0.08, -1.05]], 0.034, 0, 0, 0, 0, -HPI, 0)
    .paint(BRASS).box(0.06, 0.06, 0.24, 0, -0.27, 0.02)
    .glow(EYE, 0.75).box(0.014, 0.66, 0.014, 0, -0.62, 0.133, -0.055);
  const armL = forge()
    .paint(BRASS).ball(0.115)
    .paint(STEEL).box(0.12, 0.34, 0.14, 0, -0.17, 0)
    .paint(OXIDE, 1).taper(0.19, 0.22, 0.28, 0.8, 0.8, 0.04, -0.02, 0)
    .paint(IRON).box(0.12, 0.34, 0.13, 0, -0.42, 0.11, -0.9)
    .paint(STEEL).plate([[0, 0], [0.06, -0.02], [0.035, -0.24], [0, -0.19]], 0.035, 0.035, -0.52, 0.26, -0.9, -HPI, 0).plate([[0, 0], [0.06, -0.02], [0.035, -0.24], [0, -0.19]], 0.035, -0.035, -0.52, 0.26, -0.9, -HPI, 0);
  const shield = forge()
    .paint(BONE, 1).cyl(0.31, 0.31, 0.04, 0, 0, 0, 0, 0, HPI, 18)
    .paint(STEEL).ring(0.31, 0.02, 0, 0, 0, 0, 0, HPI, 22)
    .paint(BRASS).ball(0.085, 0.03, 0, 0, 0.5, 1, 1)
    .paint(OXIDE, 1).box(0.045, 0.58, 0.07, 0.005, 0, 0);
  const thigh = forge()
    .paint(BRASS).cyl(0.12, 0.12, 0.2, 0, 0, 0, 0, 0, HPI, 12)
    .paint(STEEL).taper(0.17, 0.62, 0.24, 1.15, 1.4, 0, -0.3, 0, 0, 0, 0, 0, 0.035)
    .paint(OXIDE, 1).taper(0.21, 0.46, 0.05, 1, 0.9, 0, -0.24, -0.16, 0, 0, 0, 0, 0.02)
    .paint(BONE, 1).box(0.215, 0.05, 0.055, 0, -0.1, -0.165)
    .paint(IRON).cyl(0.028, 0.028, 0.44, 0, -0.3, 0.14, 0, 0, 0, 6).done();
  const shin = forge()
    .paint(BRASS).cyl(0.1, 0.1, 0.19, 0, 0, 0, 0, 0, HPI, 12)
    .paint(STEEL).taper(0.11, 0.72, 0.14, 1.4, 1.4, 0, -0.36, 0, 0, 0, 0, 0, 0.03)
    .paint(IRON).box(0.14, 0.34, 0.08, 0, -0.22, 0.09)
    .paint(BRASS).cyl(0.02, 0.02, 0.4, 0, -0.42, -0.08, 0, 0, 0, 6).done();
  const foot = forge()
    .paint(IRON).cyl(0.07, 0.07, 0.17, 0, 0, 0, 0, 0, HPI, 8)
    .paint(STEEL).taper(0.24, 0.08, 0.44, 0.85, 0.8, 0, -0.06, 0.08, 0, 0, 0, 0, 0.03)
    .paint(IRON).box(0.085, 0.06, 0.18, 0.07, -0.07, 0.36, 0.15).box(0.085, 0.06, 0.18, -0.07, -0.07, 0.36, 0.15).box(0.1, 0.06, 0.16, 0, -0.065, -0.17, -0.3)
    .paint(OXIDE, 1).box(0.2, 0.03, 0.2, 0, -0.012, 0.1).done();
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(), at: [0, 0, 0], mass: 2.2 },
    { name: 'head', parent: 'hull', geo: head.done(), at: [0, 0.3, 0.66] },
    { name: 'cowl', parent: 'hull', geo: cowl.done(), at: [0, 0.6, 0.36], sheds: 0.7 },
    { name: 'pack', parent: 'hull', geo: pack.done(), at: [0, 0.4, -0.44], sheds: 0.35, mass: 1.2 },
    { name: 'armR', parent: 'hull', geo: armR.done(), at: [-0.5, 0.42, 0.34] },
    { name: 'bladeR', parent: 'armR', geo: bladeR.done(), at: [0, -0.4, 0] },
    { name: 'armL', parent: 'hull', geo: armL.done(), at: [0.5, 0.42, 0.34] },
    { name: 'shield', parent: 'armL', geo: shield.done(), at: [0.1, -0.4, 0.14], sheds: 0.5 },
  ];
  const legs: LegDef[] = [];
  for (let i = 0; i < 2; i++) {
    const sx = i ? -1 : 1;
    links.push({ name: 'thigh' + i, parent: null, geo: thigh, at: [0, 0, 0] }, { name: 'shin' + i, parent: null, geo: shin, at: [0, 0, 0] }, { name: 'foot' + i, parent: null, geo: foot, at: [0, 0, 0], mass: 0.7 });
    legs.push({ up: 'thigh' + i, low: 'shin' + i, foot: 'foot' + i, hip: [sx * 0.56, 0.02, 0], l1: 0.6, l2: 0.72, home: [sx * 0.56, 0.06], pole: [0, 0.12, -1], group: i, ankle: 0.1 });
  }
  return {
    links, legs, ride: 1.12, height: 2.05, stride: 0.5, stepH: 0.24,
    pose(b: Body, m: Motion, dt: number): void {
      const { up, down } = blow(m), run = sat(b.speed / 3.5), sw = Math.sin(b.gait * 3.1);
      b.hy = -0.16 * (1 - b.alert) - Math.abs(sw) * 0.04 * run - 0.03 * sat(b.speed) + Math.sin(b.t * 1.7) * 0.008 + 0.05 * up - 0.14 * down;
      b.pitch = 0.16 * (1 - b.alert) + 0.05 + 0.16 * run - 0.18 * up + 0.34 * down; b.roll = sw * 0.05 * run;
      b.twist = -0.75 * up + 0.7 * down; b.hz = -0.08 * up + 0.3 * down;
      ease(b.L.head, 0.1 * (1 - b.alert), clamp(m.look, -0.9, 0.9) - b.twist * 0.7, 0, 12, dt);
      // the shear: carried low and forward; drawn up and back over the shoulder; brought down across
      const k = 26;
      ease(b.L.armR, 0.2 + sw * 0.25 * run + (-3.0 - 0.2) * up + (-0.75 - 0.2) * down, 0, -0.1 - 0.5 * up + 0.75 * down, k, dt);
      ease(b.L.bladeR, -1.15 + (-0.6 + 1.15) * up + (-0.75 + 1.15) * down, 0, 0, k, dt);
      ease(b.L.armL, 0.1 - sw * 0.25 * run - 0.5 * up + 0.5 * down, 0, 0.12 + 0.3 * up, 14, dt);
    },
  };
}

// ------------------------------------------------------------------ shuttle
function shuttle(): Blueprint {
  const hull = forge()
    .paint(SLATE, 1).cyl(0.264, 0.264, 0.3564, 0, 0, 0, HPI, 0, 0, 16)
    .paint(STEEL).cyl(0.264, 0.0396, 0.6072, 0, 0, 0.4818, HPI, 0, 0, 16).cyl(0.0924, 0.264, 0.4752, 0, 0, -0.4158, HPI, 0, 0, 16)
    .paint(BRASS).ring(0.2666, 0.0198, 0, 0, 0.1782, HPI).ring(0.2666, 0.0198, 0, 0, -0.1782, HPI)
    .paint(IRON).box(0.2376, 0.0792, 0.3696, 0, 0.231, 0)
    .glow(EYE).cyl(0.0726, 0.0726, 0.264, 0, 0.297, 0, HPI, 0, 0, 10)
    .paint(BRASS).box(0.029, 0.1056, 0.3696, 0.1056, 0.2772, 0).box(0.029, 0.1056, 0.3696, -0.1056, 0.2772, 0)
    .glow(EYE).ball(0.0554, 0, 0, 0.7722)
    .paint(IRON).cyl(0.0396, 0.0396, 0.1584, 0, -0.2904, 0, 0, 0, 0, 8).cyl(0.066, 0.066, 0.1056, 0, 0, -0.6864, HPI, 0, 0, 8)
    .paint(IRON).hose([[0, 0, -0.71], [0, 0.09, -0.9], [0, 0.04, -1.11], [0, -0.09, -1.29]], 0.016);
  const shell = forge()
    .paint(SLATE, 1).taper(0.396, 0.132, 0.528, 0.45, 0.85, 0, 0, 0, 0.14, 0, 0, 0.0528)
    .paint(BONE, 1).box(0.0792, 0.1386, 0.396, 0, 0.0053, 0.0264, 0.14);
  const ring = forge()
    .paint(IRON).ring(0.3564, 0.0422, 0, 0, 0, 0, 0, 0, 22).cyl(0.0924, 0.0924, 0.0924, 0, 0, 0, 0, 0, 0, 10)
    .paint(STEEL).box(0.7128, 0.033, 0.066, 0, 0, 0).box(0.7128, 0.033, 0.066, 0, 0, 0, 0, HPI * 0.667, 0).box(0.7128, 0.033, 0.066, 0, 0, 0, 0, -HPI * 0.667, 0)
    .glow(COAL, 0.9).cyl(0.1452, 0.1452, 0.0158, 0, -0.0528, 0, 0, 0, 0, 12);
  const fin = (sx: number) => forge()
    .paint(BRASS).cyl(0.0594, 0.0594, 0.0924, 0, 0, 0, 0, 0, 0, 10)
    .paint(STEEL).plate([[0, 0.05], [sx * -0.16, -0.06], [sx * -0.21, -0.62], [sx * -0.03, -1.12], [sx * 0.07, -0.55]], 0.036, 0, 0, 0, HPI, 0, 0)
    .paint(BONE, 1).plate([[sx * -0.02, -0.08], [sx * -0.12, -0.12], [sx * -0.15, -0.5], [sx * 0.02, -0.46]], 0.044, 0, 0, 0, HPI, 0, 0)
    .glow(EYE, 0.7).box(0.016, 0.016, 0.5, sx * -0.2, 0, 0.36, 0, sx * 0.08, 0);
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(), at: [0, 0, 0], mass: 1.5 },
    { name: 'shell', parent: 'hull', geo: shell.done(), at: [0, 0.09, 0.42], sheds: 0.6 },
    { name: 'ring', parent: 'hull', geo: ring.done(), at: [0, -0.38, 0] },
    { name: 'finL', parent: 'hull', geo: fin(1).done(), at: [0.26, -0.03, 0.13] },
    { name: 'finR', parent: 'hull', geo: fin(-1).done(), at: [-0.26, -0.03, 0.13] },
  ];
  return {
    links, legs: [], ride: 1.35, height: 1.8, hover: true, stride: 1, stepH: 0,
    pose(b: Body, m: Motion, dt: number): void {
      const { up, down } = blow(m), run = sat(b.speed / 3.5), c = Math.cos(m.yaw), s = Math.sin(m.yaw), side = m.vx * c - m.vz * s;
      b.hy = -0.75 * (1 - b.alert) + Math.sin(b.t * 3.1) * 0.07 + 0.12 * up - 0.28 * down;
      b.pitch = 0.2 * run - 0.4 * up + 0.38 * down; b.roll = clamp(-side * 0.09, -0.5, 0.5) + Math.sin(b.t * 2.2) * 0.04; b.hz = -0.32 * up + 0.8 * down;
      b.L.ring.rotation.y += dt * (2 + 12 * b.alert + 10 * run);
      // the blades stand open; they open wide, and close past one another on what is between them
      const open = 0.5 + Math.sin(b.t * 4.3) * 0.05 + 0.8 * up - 0.95 * down;
      ease(b.L.finL, 0, open, -0.1, 30, dt); ease(b.L.finR, 0, -open, 0.1, 30, dt);
    },
  };
}

// ------------------------------------------------------------------ mangle
function mangle(): Blueprint {
  const hull = forge()
    .paint(IRON).cyl(0.36, 0.42, 0.32, 0, 0, 0, 0, 0, 0, 16)
    .paint(BRASS).cyl(0.12, 0.12, 0.96, 0, -0.07, 0, 0, 0, HPI, 12)
    .paint(STEEL).taper(1.16, 0.92, 0.88, 1.14, 0.86, 0, 0.62, 0.04, 0.12, 0, 0, 0.05, 0.06)
    .paint(IRON).box(0.6, 0.4, 0.1, 0, 0.36, 0.475, 0.12)
    .glow(COAL).box(0.48, 0.28, 0.04, 0, 0.36, 0.5, 0.12)
    .paint(BRASS).cyl(0.14, 0.14, 1.5, 0, 0.95, 0, 0, 0, HPI, 12)
    .paint(IRON).box(0.52, 0.2, 0.52, 0, 1.13, 0.04, 0, 0, 0, 0.04)
    .paint(IRON).hose([[0.34, 0.9, 0.44], [0.46, 0.6, 0.47], [0.36, 0.3, 0.42]], 0.035).hose([[-0.36, 0.86, 0.44], [-0.47, 0.56, 0.47], [-0.34, 0.26, 0.4]], 0.03);
  for (let i = 0; i < 5; i++) hull.paint(IRON).box(0.52, 0.026, 0.08, 0, 0.25 + i * 0.055, 0.53 - i * 0.0065, 0.12);
  const head = forge()
    .paint(IRON).box(0.34, 0.22, 0.3, 0, 0, 0, 0, 0, 0, 0.04)
    .paint(OCHRE, 1).box(0.36, 0.05, 0.32, 0, 0.12, -0.01)
    .paint(STEEL).box(0.38, 0.04, 0.16, 0, 0.07, 0.12, 0.3)
    .glow(EYE).ball(0.036, 0.085, 0.0, 0.15).ball(0.036, -0.085, 0.0, 0.15).ball(0.03, 0, -0.06, 0.155);
  const chest = forge()
    .paint(OCHRE, 1).taper(1.0, 0.44, 0.1, 1.08, 1, 0, 0, 0, 0.12, 0, 0, 0, 0.03)
    .paint(IRON).box(0.1, 0.45, 0.11, -0.3, 0, 0.005, 0.12, 0, 0.5).box(0.1, 0.45, 0.11, 0, 0, 0.005, 0.12, 0, 0.5).box(0.1, 0.45, 0.11, 0.3, 0, 0.005, 0.12, 0, 0.5)
    .paint(BRASS).ball(0.03, 0.44, 0.17, 0.06).ball(0.03, -0.44, 0.17, 0.06).ball(0.03, 0.42, -0.17, 0.04).ball(0.03, -0.42, -0.17, 0.04);
  const stacks = forge()
    .paint(IRON).box(0.92, 0.3, 0.22, 0, -0.05, 0.02, 0, 0, 0, 0.04)
    .paint(STEEL).cyl(0.105, 0.085, 0.72, 0.3, 0.3, 0, 0, 0, 0, 12).cyl(0.105, 0.085, 0.72, -0.3, 0.3, 0, 0, 0, 0, 12)
    .paint(BRASS).ring(0.1, 0.018, 0.3, 0.2, 0).ring(0.1, 0.018, -0.3, 0.2, 0).ring(0.09, 0.018, 0.3, 0.6, 0).ring(0.09, 0.018, -0.3, 0.6, 0)
    .glow(COAL, 0.9).cyl(0.07, 0.07, 0.02, 0.3, 0.66, 0, 0, 0, 0, 10).cyl(0.07, 0.07, 0.02, -0.3, 0.66, 0, 0, 0, 0, 10);
  const arm = (sx: number) => forge()
    .paint(BRASS).cyl(0.3, 0.3, 0.4, 0, 0, 0, 0, 0, HPI, 18)
    .paint(IRON).cyl(0.33, 0.33, 0.04, sx * 0.19, 0, 0, 0, 0, HPI, 18).cyl(0.33, 0.33, 0.04, sx * -0.19, 0, 0, 0, 0, HPI, 18)
    .paint(STEEL).taper(0.3, 0.56, 0.34, 1.1, 1.1, sx * 0.02, -0.36, 0, 0, 0, 0, 0, 0.04)
    .paint(IRON).cyl(0.16, 0.16, 0.37, sx * 0.02, -0.66, 0, 0, 0, HPI, 12);
  const pauld = forge()
    .paint(OCHRE, 1).taper(0.5, 0.2, 0.66, 0.78, 0.7, 0, 0, 0, 0, 0, 0, 0, 0.05)
    .paint(IRON).box(0.52, 0.04, 0.7, 0, -0.1, 0).box(0.08, 0.21, 0.5, 0, 0.005, 0);
  const fist = forge()
    .paint(STEEL).cyl(0.13, 0.13, 0.18, 0, -0.09, 0, 0, 0, 0, 12)
    .paint(BRASS).cyl(0.085, 0.085, 0.4, 0, -0.22, 0, 0, 0, 0, 10)
    .paint(OCHRE, 1).box(0.44, 0.46, 0.5, 0, -0.62, 0, 0, 0, 0, 0.05)
    .paint(IRON).box(0.48, 0.09, 0.54, 0, -0.87, 0, 0, 0, 0, 0.03).box(0.46, 0.07, 0.52, 0, -0.4, 0, 0, 0, 0, 0.02)
    .paint(IRON).box(0.45, 0.3, 0.09, 0, -0.62, 0.21, 0, 0, 0.6).box(0.45, 0.3, 0.09, 0, -0.62, -0.21, 0, 0, 0.6).done();
  const thigh = forge()
    .paint(BRASS).cyl(0.13, 0.13, 0.32, 0, 0, 0, 0, 0, HPI, 12)
    .paint(STEEL).taper(0.28, 0.6, 0.32, 1.15, 1.15, 0, -0.3, 0, 0, 0, 0, 0, 0.04)
    .paint(OCHRE, 1).box(0.3, 0.22, 0.06, 0, -0.48, 0.19).done();
  const shin = forge()
    .paint(IRON).cyl(0.125, 0.125, 0.34, 0, 0, 0, 0, 0, HPI, 12)
    .paint(STEEL).taper(0.24, 0.56, 0.28, 1.15, 1.15, 0, -0.28, 0, 0, 0, 0, 0, 0.04)
    .paint(BRASS).cyl(0.035, 0.035, 0.44, 0, -0.26, -0.17, 0, 0, 0, 8).done();
  const foot = forge()
    .paint(IRON).cyl(0.1, 0.1, 0.32, 0, 0, 0, 0, 0, HPI, 10)
    .paint(STEEL).taper(0.38, 0.16, 0.58, 0.85, 0.8, 0, -0.08, 0.07, 0, 0, 0, 0, 0.04)
    .paint(OCHRE, 1).box(0.4, 0.1, 0.15, 0, -0.1, 0.32).done();
  const links: LinkDef[] = [
    { name: 'hull', parent: null, geo: hull.done(), at: [0, 0, 0], mass: 6 },
    { name: 'head', parent: 'hull', geo: head.done(), at: [0, 1.15, 0.32] },
    { name: 'chest', parent: 'hull', geo: chest.done(), at: [0, 0.86, 0.5], sheds: 0.66, mass: 1.5 },
    { name: 'stacks', parent: 'hull', geo: stacks.done(), at: [0, 1.06, -0.44], sheds: 0.33, mass: 2 },
  ];
  const legs: LegDef[] = [];
  for (let i = 0; i < 2; i++) {
    const sx = i ? -1 : 1;
    links.push(
      { name: 'arm' + i, parent: 'hull', geo: arm(sx).done(), at: [sx * 0.8, 0.95, 0], mass: 3 }, { name: 'pauld' + i, parent: 'arm' + i, geo: pauld.done(), at: [sx * 0.02, 0.36, 0], sheds: i ? 0.5 : 0.82, mass: 1.5 },
      { name: 'fist' + i, parent: 'arm' + i, geo: fist, at: [sx * 0.02, -0.66, 0], mass: 3 },
      { name: 'thigh' + i, parent: null, geo: thigh, at: [0, 0, 0], mass: 2 }, { name: 'shin' + i, parent: null, geo: shin, at: [0, 0, 0], mass: 2 }, { name: 'foot' + i, parent: null, geo: foot, at: [0, 0, 0], mass: 2 },
    );
    legs.push({ up: 'thigh' + i, low: 'shin' + i, foot: 'foot' + i, hip: [sx * 0.39, -0.07, 0], l1: 0.6, l2: 0.56, home: [sx * 0.46, 0.03], pole: [sx * 0.15, 0.1, 1], group: i, ankle: 0.16 });
  }
  return {
    links, legs, ride: 1.22, height: 2.75, stride: 0.62, stepH: 0.2,
    pose(b: Body, m: Motion, dt: number): void {
      const { up, down } = blow(m), run = sat(b.speed / 4.4), sw = Math.sin(b.gait * 2.5);
      b.hy = -0.22 * (1 - b.alert) - Math.abs(sw) * 0.07 * sat(b.speed) + Math.sin(b.t * 1.3) * 0.012 + 0.1 * up - 0.34 * down;
      b.pitch = 0.2 * (1 - b.alert) + 0.06 + 0.14 * run - 0.3 * up + 0.6 * down; b.roll = sw * 0.07 * sat(b.speed); b.hz = -0.1 * up + 0.3 * down;
      ease(b.L.head, 0.15 * (1 - b.alert) + 0.3 * up - 0.3 * down, clamp(m.look, -0.7, 0.7), 0, 10, dt);
      // both platens go up over its head, and come down together on the ground in front of it
      const k = 22;
      for (let i = 0; i < 2; i++) {
        const sx = i ? -1 : 1, swing = sw * sx * 0.3 * sat(b.speed);
        ease(b.L['arm' + i], -0.12 + swing + (-2.95 + 0.12) * up + (-0.42 + 0.12) * down, 0, sx * (0.13 + 0.25 * up - 0.1 * down), k, dt);
        ease(b.L['fist' + i], -0.32 + (-0.55 + 0.32) * up + (-0.1 + 0.32) * down, 0, 0, k, dt);
      }
    },
  };
}

export const BLUEPRINTS: Record<Exclude<Kind, WardenKind>, () => Blueprint> = { bobbin, treadle, shuttle, mangle, ...BIO_PRINTS };
