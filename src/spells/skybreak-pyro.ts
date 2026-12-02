// What the two ground-breaking spells (Skybreak, Faultline) have in common: how hot things glow, how fire and smoke
// are given lobes, and the sparks, molten drops and clods that a blow throws. (The glow and the lobes are the
// realistic studies': vfx_realistic 01 fuel-air fireball, 05 smoke plume.)
import { R, RS, TAU, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';

/** Needs no noise: for volumes and ground marks alike. */
export const PYRO = /* glsl */ `
// what a body gives off at temperature t (0 cold, 0.5 orange, 1 yellow, 1.6 white): the studies' black-body ramp
vec3 heatGlow(float t){
  t = clamp(t, 0., 1.65);
  vec3 c = mix(vec3(.01, .002, .0005), vec3(.65, .065, .004), smoothstep(.06, .24, t));
  c = mix(c, vec3(2.1, .46, .025), smoothstep(.24, .48, t));
  c = mix(c, vec3(3.8, 1.58, .2), smoothstep(.48, .76, t));
  c = mix(c, vec3(5.6, 3.7, 1.25), smoothstep(.76, 1.06, t));
  c = mix(c, vec3(8.5, 7.6, 6.1), smoothstep(1.06, 1.48, t));
  return c*smoothstep(.05, .16, t);
}
`;

/** Lobed noise for volumes: round swellings with sharp creases between them (the studies' billow). */
export const PUFF = /* glsl */ `
float puff(vec3 p){ return .56*abs(2.*grain(p) - 1.) + .29*abs(2.*grain(p*2.13 + vec3(-8.4, 6.2, 14.1)) - 1.) + .15*abs(2.*grain(p*4.31 + 3.7) - 1.); }
`;

/** Sparks thrown from a spot: hot, quick, falling. `up` is how much of their speed is upward (0 flat .. 1 straight up). */
export function sparks(x: number, y: number, z: number, n: number, speed: number, up: number, spread = 0.2): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), v = speed * R(0.35, 1), u = sat(up + RS(0.35)), flat = Math.sqrt(1 - u * u);
    FX.add.spawn(x + RS(spread), y + R(0.3), z + RS(spread), Math.cos(a) * v * flat, v * u, Math.sin(a) * v * flat, R(0.35, 1.1), R(0.03, 0.075), 7.5, R(2.2, 4.2), 0.7, 10, 1.6, y, 1);
  }
}
/** Molten rock thrown high: heavy drops that climb, hang and come back down, cooling from yellow to red as they are spawned. */
export function molten(x: number, y: number, z: number, n: number, speed: number, lean = 0.3): void {
  n = FX.n(n);
  for (let i = 0; i < n; i++) {
    const a = R(TAU), vy = speed * R(0.45, 1), vr = speed * lean * R(0.1, 1), g = 13, life = Math.min(2.6, (2 * vy) / g * R(0.8, 1.05)), hot = R();
    FX.add.spawn(x + RS(0.25), y + R(0.4), z + RS(0.25), Math.cos(a) * vr, vy, Math.sin(a) * vr, life, R(0.05, 0.13), 6 + 4 * hot, 1.6 + 3.2 * hot, 0.25 + 0.9 * hot * hot, g, 0.25);
  }
}
/** Clods of earth thrown out of a spot: dark, heavy, gone when they land. */
export function clods(x: number, y: number, z: number, n: number, speed: number, up: number, dirX = 0, dirZ = 0, spread = Math.PI): void {
  n = FX.n(n);
  const a0 = Math.atan2(dirZ, dirX);
  for (let i = 0; i < n; i++) {
    const a = a0 + RS(spread), v = speed * R(0.3, 1), u = sat(up + RS(0.3)), flat = Math.sqrt(1 - u * u), g = 15, c = R(0.035, 0.075);
    FX.soft.spawn(x + RS(0.4), y + R(0.2), z + RS(0.4), Math.cos(a) * v * flat, v * u, Math.sin(a) * v * flat, Math.min(2.4, (2 * v * u) / g + 0.15), R(0.07, 0.19), c, c * 0.93, c * 0.86, g, 0.15);
  }
}
/** Whether the hero could stand at a spot. (Asks by stepping there and back: the hero is the one who knows the ground.) */
export function standable(h: Hero, x: number, z: number): boolean {
  const ox = h.x, oz = h.z, oy = h.y, okX = h.okX, okZ = h.okZ, vx = h.vx, vz = h.vz;
  const ok = h.warp(x, z);
  h.x = ox; h.z = oz; h.y = oy; h.okX = okX; h.okZ = okZ; h.vx = vx; h.vz = vz;
  return ok;
}
