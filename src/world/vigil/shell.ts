// The temple's own masonry: what the generated pieces (the portal, the wall bays, the columns, the gate) stand in and
// against. The great stair and the forecourt's retaining walls; the facade behind the portal; the nave's walls, floor
// and roof, the vault under the roof that the columns carry, and the lancets high in its walls that the moon comes in
// by; the gate's wall
// and the passage down through it; the round hall's floor, drum and dome, open at the crown. Plain dressed stone and
// old hull plate, in the tiling sets made for it: every surface a player's eye rests on has a model in front of it.
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Group, type Material } from 'three';
import { vnoise } from '../../core/math';
import { TEX, patch, std } from '../../engine/materials';
import type { NavField } from '../nav';
import { EYE_Y, DESCENT, FACE, FLOOR, GATE, HALL, NAVE, STAIR, COURT } from './plan';

/** Triangles gathered for one material. Texture coordinates are laid from the world, so courses of stone run on across pieces. */
class Acc {
  p: number[] = []; n: number[] = []; u: number[] = []; i: number[] = [];
  /** `solid`: its boxes stand in a body's way (SOLIDS) */
  constructor(readonly tile: number, readonly solid = true) {}
  /** a, b, c, d counter-clockwise seen from the side the face is looked at from */
  quad(a: number[], b: number[], c: number[], d: number[]): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const v0 = this.p.length / 3, ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), t = this.tile;
    for (const q of [a, b, c, d]) {
      this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz);
      if (ay >= ax && ay >= az) this.u.push(q[0] / t, q[2] / t); else if (ax >= az) this.u.push(q[2] / t, q[1] / t); else this.u.push(q[0] / t, q[1] / t);
    }
    this.i.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    if (this.solid) SOLIDS.push([x0, y0, z0, x1, y1, z1]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  }
  /** A flat shape stood up facing south (its corners in x and y, counter-clockwise seen from the south), from z0 back to z1 forward. */
  prism(pts: ReadonlyArray<readonly [number, number]>, z0: number, z1: number, back = true): void {
    for (let k = 1; k + 1 < pts.length; k++) {
      const a = pts[0], b = pts[k], c = pts[k + 1];
      this.quad([a[0], a[1], z1], [b[0], b[1], z1], [c[0], c[1], z1], [c[0], c[1], z1]);
      if (back) this.quad([a[0], a[1], z0], [c[0], c[1], z0], [b[0], b[1], z0], [b[0], b[1], z0]);
    }
    for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; this.quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]); }
  }
  /** A pinnacle: a square shaft `w` wide from y0 to y1, and a spire on it to y2. */
  spike(x: number, z: number, w: number, y0: number, y1: number, y2: number): void {
    const h = w / 2, e = h * 1.25;
    this.box(x - h, y0, z - h, x + h, y1, z + h);
    this.box(x - e, y1 - 0.3, z - e, x + e, y1, z + e);
    const c = [[x - e, y1, z + e], [x + e, y1, z + e], [x + e, y1, z - e], [x - e, y1, z - e]], top = [x, y2, z];
    for (let k = 0; k < 4; k++) this.quad(c[k], c[(k + 1) % 4], top, top);
  }
  mesh(group: Group, m: Material): number {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.u), 2)); g.setIndex(new BufferAttribute(new Uint32Array(this.i), 1));
    const me = new Mesh(g, m); me.castShadow = me.receiveShadow = true; me.matrixAutoUpdate = false; group.add(me);
    return this.i.length / 3;
  }
}

/** Every box of masonry that can stand in a body's way, as [x0, y0, z0, x1, y1, z1]: the map of where a body may go is closed under them (shellWalls). */
const SOLIDS: number[][] = [];

/**
 * The lancets high in the nave's walls, which on the western side the moon comes in by. `at`: where along the wall
 * each is (z) and half its width; `sill`, `head`: above the floor. They are not in the middle of the bays. The moon
 * stands north of west, so its light goes down the nave more than across it, and a column is 3.8 m thick: of every
 * ten metres of wall only three send their light between two columns and not into one, and these are those. From
 * there it comes to the floor on the nave's own middle line.
 * `back`, `up`: the wall is 1.4 m thick, so the way through it is cut along the moon's own line: that far north and
 * that much higher at its outer face than at its inner.
 */
export const MOONWIN = { at: [[-155.1, 1.3], [-144.3, 0.58], [-135.1, 1.3]], sill: 10.4, head: 16.2, back: 2.15, up: 1.75 };
/** How high the nave's vault is over x (it lies on the columns' fanned heads, which end 18.9 m up, 7.4 m out). */
export const vaultY = (x: number): number => FLOOR + 17 + 4.5 * (1 - Math.pow(Math.min(1, Math.abs(x) / NAVE.x1), 1.6));

/**
 * What is painted on the vault between its ribs: the night, deep blue, sown with gilt stars, a few of them great.
 * `gilt`: only the gilt, on black (what little of the fires' light it gives back by itself). Tiles.
 */
function starfield(gilt: boolean): CanvasTexture {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d')!, h = (k: number, n: number): number => { const v = Math.sin(k * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
  g.fillStyle = gilt ? '#000' : '#0a1232'; g.fillRect(0, 0, S, S);
  // (the blue is laid on by hand: no two spans of it quite alike)
  if (!gilt) for (let k = 0; k < 150; k++) {
    g.fillStyle = `rgba(${Math.round(10 + 22 * h(k, 1))}, ${Math.round(18 + 30 * h(k, 2))}, ${Math.round(58 + 60 * h(k, 3))}, 0.1)`;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.beginPath(); g.arc(h(k, 4) * S + ox, h(k, 5) * S + oy, 24 + 64 * h(k, 6), 0, 7); g.fill(); }
  }
  const star = (x: number, y: number, r: number, pts: number, turn: number): void => {
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) { const a = turn + (i * Math.PI) / pts, rr = i & 1 ? r * 0.36 : r; g.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr); }
    g.closePath(); g.fill();
  };
  for (let k = 0; k < 54; k++) {
    const big = h(k, 9), r = big > 0.9 ? 21 : big > 0.6 ? 10.5 : 5.5;
    g.fillStyle = gilt ? `rgb(${Math.round(150 * (0.6 + 0.4 * h(k, 10)))}, ${Math.round(105 * (0.6 + 0.4 * h(k, 10)))}, 40)` : `rgb(${Math.round(196 + 40 * h(k, 11))}, ${Math.round(150 + 34 * h(k, 11))}, 74)`;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) star(h(k, 7) * S + ox, h(k, 8) * S + oy, r, big > 0.9 ? 8 : 4, h(k, 12));
  }
  const t = new CanvasTexture(cv);
  t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Leaded glass with a fire behind it: small panes, each its own amber, and the fire's light uneven across them. Tiles every metre across and four up. */
function leaded(): CanvasTexture {
  const W = 128, Hh = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d')!, n = 4, s = W / n;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, Hh);
  for (let j = -1; j <= (Hh / s) * 2; j++) for (let i = -1; i <= n; i++) {
    const cx = (i + (j & 1 ? 0.5 : 0)) * s + s / 2, cy = (j * s) / 2, k = vnoise(((i % n) + n) % n * 3.7 + (j & 1) * 1.9, j * 2.3, 37), low = 0.78 + 0.22 * Math.cos((cy / Hh) * Math.PI * 2);
    const v = (0.5 + 0.5 * k) * low;
    g.fillStyle = `rgb(${Math.round(255 * v)}, ${Math.round((150 + 70 * k) * v)}, ${Math.round((40 + 80 * k * k) * v)})`;
    g.beginPath(); g.moveTo(cx, cy - s / 2 + 1.5); g.lineTo(cx + s / 2 - 1.5, cy); g.lineTo(cx, cy + s / 2 - 1.5); g.lineTo(cx - s / 2 + 1.5, cy); g.closePath(); g.fill();
  }
  const t = new CanvasTexture(cv);
  t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.repeat.set(1, 0.25); t.anisotropy = 4;
  return t;
}

/** The level pier half way up each cheek of the great stair: where it is (z), and its top. */
export const PIER = { z: -78.6, y: STAIR.y0 + 0.5 * (STAIR.y1 - STAIR.y0) + 1.75, x: 10.4 };

/** Build the masonry under `group`. Returns the triangle count. */
export function buildShell(group: Group): number {
  SOLIDS.length = 0;
  const stone = new Acc(5), plate = new Acc(6), floor = new Acc(7), step = new Acc(2.2, false), glass = new Acc(1);
  /** the nave's vault: its painted field, and its ribs (seen from below only) */
  const sky = new Acc(7, false), rib = new Acc(2.6, false), tracery = new Acc(5, false);
  const F = FLOOR, top = F + NAVE.spring;

  // ---- the great stair, and the walls that hold the forecourt up. A tread's top is where a body stands on it (plan.ts: stairY).
  const N = STAIR.n, run = (STAIR.z0 - STAIR.z1) / N, rise = (STAIR.y1 - STAIR.y0) / N;
  for (let i = 0; i < N; i++) { const z = STAIR.z0 - i * run, y = STAIR.y0 + (i + 1) * rise; step.box(-STAIR.hw - 0.05, y - 1.6, z - run, STAIR.hw + 0.05, y, z); }
  for (const s of [-1, 1]) {
    // a cheek wall up each side, its top keeping to the stair's own slope; a newel block at its foot, and half way up a
    // level pier for a fire to stand on
    const xl = Math.min(s * STAIR.hw, s * 11.4), xr = Math.max(s * STAIR.hw, s * 11.4), zA = STAIR.z0, zB = STAIR.z1 + 1.2, yA = STAIR.y0 + 1.15, yB = STAIR.y1 - 1.2 * (rise / run) + 1.15;
    stone.quad([xl, yA, zA], [xr, yA, zA], [xr, yB, zB], [xl, yB, zB]);
    stone.quad([xl, 8, zB], [xl, 8, zA], [xl, yA, zA], [xl, yB, zB]); stone.quad([xr, 8, zA], [xr, 8, zB], [xr, yB, zB], [xr, yA, zA]);
    for (let k = 0; k < 8; k++) { const z = zA + ((zB - zA) * k) / 8, z2 = zA + ((zB - zA) * (k + 1)) / 8; SOLIDS.push([xl, 8, z2, xr, yA + ((yB - yA) * (k + 1)) / 8, z]); }
    stone.box(Math.min(s * 8.7, s * 11.8), 8, STAIR.z0, Math.max(s * 8.7, s * 11.8), STAIR.y0 + 1.75, STAIR.z0 + 2.7);
    stone.box(Math.min(s * 8.8, s * 12), 8, PIER.z - 1.7, Math.max(s * 8.8, s * 12), PIER.y, PIER.z + 1.7);
    stone.box(Math.min(s * 10.4, s * (COURT.x1 + 1.4)), 6, COURT.z1 - 1.2, Math.max(s * 10.4, s * (COURT.x1 + 1.4)), F + 0.95, COURT.z1 + 1.3);
    stone.box(Math.min(s * COURT.x1, s * (COURT.x1 + 1.4)), s > 0 ? -6 : 12, FACE.z0, Math.max(s * COURT.x1, s * (COURT.x1 + 1.4)), F + 0.95, COURT.z1 + 1.3);
  }

  // ---- the face behind the portal: two shoulders, the wall over the door, a stepped gable
  for (const s of [-1, 1]) stone.box(Math.min(s * FACE.door, s * 13.4), 15, FACE.z0 - 0.4, Math.max(s * FACE.door, s * 13.4), F + 22.4, FACE.z1 - 0.6);
  stone.box(-FACE.door, F + FACE.doorH, FACE.z0 - 0.4, FACE.door, F + 22.4, FACE.z1 - 0.6);
  // over them the gable, pointed as the vault behind it is: a coping up each rake, pinnacles at its feet, its shoulders
  // and its head, and lancets in its field with the nave's light behind them
  {
    const zb = FACE.z0 - 0.4, zf = FACE.z1 - 0.6, gx = 13.4, g0 = F + 22.4, apex = F + 34.2, rake = (x: number): number => apex - ((apex - g0) * Math.abs(x)) / gx;
    stone.prism([[-gx, g0], [gx, g0], [0, apex]], zb, zf);
    for (const sg of [-1, 1]) {
      const a: [number, number] = [sg * (gx + 0.5), g0 - 0.2], b: [number, number] = [0, apex + 0.1], c: [number, number] = [0, apex + 0.95], d: [number, number] = [sg * (gx + 0.5), g0 + 0.65];
      stone.prism(sg > 0 ? [a, d, c, b] : [a, b, c, d], zb - 0.3, zf + 0.5);
      stone.spike(sg * 13.2, zf + 0.15, 1.9, F + 14, F + 28.2, F + 34.4);
      stone.spike(sg * 6.7, zf - 0.6, 1.0, rake(6.7) - 0.4, rake(6.7) + 3.1, rake(6.7) + 6.4);
      // a buttress strip down each corner of the face, stepped out toward the ground
      stone.box(sg * 13.2 - 1.2, F - 1, zf, sg * 13.2 + 1.2, F + 14.6, zf + 1.25);
    }
    stone.spike(0, zf - 0.9, 1.3, apex - 0.6, apex + 3.4, apex + 8.2);
    // a string course under the gable: snow lies along it
    stone.box(-gx - 0.5, g0 - 0.55, zf, gx + 0.5, g0, zf + 0.6);
    const lancet = (x: number, y0: number, y1: number, w: number): void => {
      const h = w / 2, tip = y1 + w * 0.95;
      glass.prism([[x - h, y0], [x + h, y0], [x + h, y1], [x, tip], [x - h, y1]], zf, zf + 0.04, false);
      // its frame, a sill, and the bars across the glass
      stone.box(x - h - 0.3, y0 - 0.35, zf, x + h + 0.3, y0, zf + 0.42);
      for (const e of [-1, 1]) {
        stone.box(x + e * h - (e < 0 ? 0.3 : 0), y0, zf, x + e * h + (e > 0 ? 0.3 : 0), y1, zf + 0.3);
        const p: [number, number][] = e > 0 ? [[x + h, y1], [x + h + 0.3, y1], [x, tip + 0.42], [x, tip]] : [[x - h - 0.3, y1], [x - h, y1], [x, tip], [x, tip + 0.42]];
        stone.prism(p, zf, zf + 0.3, false);
      }
      stone.box(x - 0.07, y0, zf, x + 0.07, y1 + w * 0.5, zf + 0.16);
      for (let y = y0 + 1.5; y < y1 - 0.4; y += 1.5) stone.box(x - h, y - 0.05, zf, x + h, y + 0.05, zf + 0.13);
    };
    lancet(0, F + 23.5, F + 30.2, 1.7);
    for (const sg of [-1, 1]) { lancet(sg * 3.5, F + 23.5, F + 27.5, 1.5); lancet(sg * 6.9, F + 23.5, F + 24.9, 1.3); lancet(sg * 10.4, F + 15.2, F + 20.2, 1.25); }
  }

  // ---- the nave: floor, walls with their lancets, the roof, and the vault under it
  floor.quad([NAVE.x0, F, FACE.z1 + 0.6], [NAVE.x1, F, FACE.z1 + 0.6], [NAVE.x1, F, GATE.z1 - 2], [NAVE.x0, F, GATE.z1 - 2]);
  // (the floor comes out past the temple's face as a sill, and the forecourt's ground falls away under it from there:
  // the sill has stone under its edge, or from the forecourt the eye went in under the floor and out the other side)
  stone.box(NAVE.x0, F - 4, FACE.z1 - 0.4, NAVE.x1, F - 0.012, FACE.z1 + 0.6);
  // the walls, with the lancets high in them
  for (const sd of [-1, 1]) {
    const xi = sd * NAVE.x1, xa = Math.min(xi, xi + sd * 1.4), xb = Math.max(xi, xi + sd * 1.4), W = MOONWIN, sill = F + W.sill, head = F + W.head;
    let zp = NAVE.z0;
    for (const [zc, hw] of W.at) {
      // the way through the wall, wide enough for the moon's line from every part of the lancet
      const za = zc - hw - W.back - 0.25, zb = zc + hw + 0.25, ya = sill - 0.3, yb = head + W.up + 0.3;
      stone.box(xa, 14, zp, xb, top + 0.6, za);
      stone.box(xa, 14, za, xb, ya, zb); stone.box(xa, yb, za, xb, top + 0.6, zb);
      // and across its inner end the lancet's own stone, thin: one light, or two with a mullion between, each with a
      // head that comes to a point (in steps, which the moon's own softness rounds off)
      const m = (y0: number, z0: number, y1: number, z1: number): void => { if (z1 - z0 > 0.01 && y1 - y0 > 0.01) tracery.box(Math.min(xi, xi + sd * 0.2), y0, z0, Math.max(xi, xi + sd * 0.2), y1, z1); };
      m(ya, za, yb, zc - hw); m(ya, zc + hw, yb, zb); m(ya, zc - hw, sill, zc + hw); m(head, zc - hw, yb, zc + hw);
      const two = hw > 0.9, lw = two ? (hw - 0.13) / 2 : hw;
      if (two) m(sill, zc - 0.13, head, zc + 0.13);
      for (const c of two ? [zc - 0.13 - lw, zc + 0.13 + lw] : [zc]) for (let k = 0; k < 5; k++) {
        const y0 = head - 1.6 + k * 0.32, open = lw * (1 - (k + 1) / 5.5);
        m(y0, c - lw, y0 + 0.32, c - open); m(y0, c + open, y0 + 0.32, c + lw);
      }
      zp = zb;
    }
    stone.box(xa, 14, zp, xb, top + 0.6, FACE.z0);
  }
  // the roof: a pointed barrel over everything, which is what the temple shows the sky
  const SEG = 20, vault = (u: number): [number, number] => { const a = u * Math.PI; return [-NAVE.x1 * Math.cos(a), top + (NAVE.top - NAVE.spring) * Math.pow(Math.sin(a), 0.72)]; };
  for (let z = NAVE.z0; z < FACE.z0 - 0.01; z += 1.25) for (let k = 0; k < SEG; k++) {
    const [xa, ya] = vault(k / SEG), [xb, yb] = vault((k + 1) / SEG);
    plate.quad([xa, ya, z], [xa, ya, z + 1.25], [xb, yb, z + 1.25], [xb, yb, z]);
  }
  // ---- and under the roof, the vault. The columns' heads fan out to carry one, so it lies on them: a shallow arch from
  // wall to wall, close over the fans. A rib from each column across to its fellow, one along the ridge, and from every
  // column four more, to the ridge and to the wall, so the whole of it is a net of lozenges with a boss where ribs
  // meet; and in the lozenges the night, painted, sown with gilt stars.
  {
    const VN = 24, dz = 2.5, w = NAVE.x1 - NAVE.x0;
    for (let z = NAVE.z0; z < FACE.z0 - 0.01; z += dz) for (let k = 0; k < VN; k++) {
      const xa = NAVE.x0 + (k * w) / VN, xb = NAVE.x0 + ((k + 1) * w) / VN;
      sky.quad([xa, vaultY(xa), z], [xb, vaultY(xb), z], [xb, vaultY(xb), z + dz], [xa, vaultY(xa), z + dz]);
    }
    /** a rib under the vault from (ax, az) to (bx, bz), following it: `wd` wide, hanging `d` below it */
    const run = (ax: number, az: number, bx: number, bz: number, wd: number, d: number): void => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 0.8)), px = (-(bz - az) / len) * wd * 0.5, pz = ((bx - ax) / len) * wd * 0.5;
      for (let i = 0; i < n; i++) {
        const xs = ax + ((bx - ax) * i) / n, zs = az + ((bz - az) * i) / n, xe = ax + ((bx - ax) * (i + 1)) / n, ze = az + ((bz - az) * (i + 1)) / n, ys = vaultY(xs), ye = vaultY(xe);
        const a0 = [xs - px, ys - d, zs - pz], a1 = [xs + px, ys - d, zs + pz], b0 = [xe - px, ye - d, ze - pz], b1 = [xe + px, ye - d, ze + pz];
        // (its under side faces down, whichever way it runs)
        if ((a1[2] - a0[2]) * (b0[0] - a0[0]) - (a1[0] - a0[0]) * (b0[2] - a0[2]) < 0) rib.quad(a0, a1, b1, b0); else rib.quad(a0, b0, b1, a1);
        rib.quad(a0, b0, [b0[0], ye + 0.1, b0[2]], [a0[0], ys + 0.1, a0[2]]); rib.quad(a1, [a1[0], ys + 0.1, a1[2]], [b1[0], ye + 0.1, b1[2]], b1);
      }
    };
    const boss = (z: number, r: number, d: number): void => rib.box(-r, vaultY(0) - d, z - r, r, vaultY(0) - 0.2, z + r);
    run(0, NAVE.z0, 0, FACE.z0, 0.5, 0.55);
    for (let z = FACE.z0 - 5; z > NAVE.z0 + 1; z -= NAVE.bay) {
      run(NAVE.x0, z, NAVE.x1, z, 0.7, 0.7); boss(z, 0.55, 1.15);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { run(sx * NAVE.col, z, 0, z + sz * 5, 0.36, 0.45); run(sx * NAVE.col, z, sx * NAVE.x1, z + sz * 5, 0.36, 0.45); }
    }
    for (let z = FACE.z0 - 10; z > NAVE.z0 + 1; z -= NAVE.bay) boss(z, 0.4, 0.85);
  }

  // ---- the gate's wall, and the way down through it
  for (const s of [-1, 1]) stone.box(Math.min(s * (GATE.hw + 0.2), s * (NAVE.x1 + 1.4)), 14, GATE.z0 - 0.7, Math.max(s * (GATE.hw + 0.2), s * (NAVE.x1 + 1.4)), top + 9, GATE.z1);
  stone.box(-GATE.hw - 0.2, F + GATE.h, GATE.z0 - 0.7, GATE.hw + 0.2, top + 9, GATE.z1);
  // (the last tread runs on under the hall's floor, which is at its own height: it is a finger higher, so that where they
  // overlap one of them is on top, and not each by turns)
  for (let k = 0; k < DESCENT.n; k++) { const z = DESCENT.z - k * DESCENT.run, y = F - (k + 1) * ((F - HALL.y) / DESCENT.n), last = k === DESCENT.n - 1; step.box(-GATE.hw - 0.2, y - 1.5, z - DESCENT.run - (last ? 2 : 0), GATE.hw + 0.2, y + (last ? 0.012 : 0), z); }
  // (the nave's floor is a sheet: where the way down leaves it, it needs a face under its edge, or the hall looks in under the nave)
  step.quad([GATE.hw + 0.2, F - 1.5, DESCENT.z], [-GATE.hw - 0.2, F - 1.5, DESCENT.z], [-GATE.hw - 0.2, F, DESCENT.z], [GATE.hw + 0.2, F, DESCENT.z]);

  // ---- the round hall: floor, drum, and the dome with its crown open
  const R = HALL.r, cx = HALL.x, cz = HALL.z, S = 72, hy = HALL.y, sp = hy + HALL.spring;
  const at = (a: number, r: number, y: number): number[] => [cx + Math.sin(a) * r, y, cz + Math.cos(a) * r];
  for (let k = 0; k < S; k++) {
    const a0 = (k / S) * Math.PI * 2, a1 = ((k + 1) / S) * Math.PI * 2;
    for (let j = 0; j < 4; j++) { const r0 = Math.max(0.02, (R + 0.6) * (j / 4)), r1 = (R + 0.6) * ((j + 1) / 4); floor.quad(at(a0, r0, hy), at(a0, r1, hy), at(a1, r1, hy), at(a1, r0, hy)); }
    // (the way in is at the south: the drum's foot is left open there)
    // (any length of it that so much as reaches into the way: a corner of the drum left standing there is a wall across the passage)
    const door = Math.min(Math.abs(Math.sin(a0)), Math.abs(Math.sin(a1))) * R < GATE.hw + 0.3 && Math.cos((a0 + a1) / 2) > 0;
    stone.quad(at(a1, R, door ? F + GATE.h : hy - 2), at(a0, R, door ? F + GATE.h : hy - 2), at(a0, R, sp), at(a1, R, sp));
    stone.quad(at(a0, R + 2.4, door ? F + GATE.h : 8), at(a1, R + 2.4, door ? F + GATE.h : 8), at(a1, R + 2.4, sp), at(a0, R + 2.4, sp));
    const eye = Math.acos(HALL.eye / R), M = 14;
    for (let j = 0; j < M; j++) {
      const f0 = (j / M) * eye, f1 = ((j + 1) / M) * eye, r0 = R * Math.cos(f0), r1 = R * Math.cos(f1), y0 = sp + HALL.rise * Math.sin(f0), y1 = sp + HALL.rise * Math.sin(f1);
      plate.quad(at(a1, r0, y0), at(a0, r0, y0), at(a0, r1, y1), at(a1, r1, y1));
    }
    // the crown's rim, a heavy ring of stone
    stone.quad(at(a1, HALL.eye, hy + EYE_Y - 1.4), at(a0, HALL.eye, hy + EYE_Y - 1.4), at(a0, HALL.eye, hy + EYE_Y + 0.5), at(a1, HALL.eye, hy + EYE_Y + 0.5));
    stone.quad(at(a1, HALL.eye + 1.6, hy + EYE_Y - 1.4), at(a0, HALL.eye + 1.6, hy + EYE_Y - 1.4), at(a0, HALL.eye, hy + EYE_Y - 1.4), at(a1, HALL.eye, hy + EYE_Y - 1.4));
  }

  const mStone = std(TEX.ashlar, { vertexColors: false, color: 0x9aa2b8, envMapIntensity: 0.4 });
  const mPlate = std(TEX.ribplate, { vertexColors: false, color: 0x8f96aa, envMapIntensity: 0.45, side: DoubleSide });
  const mFloor = std(TEX.starfloor, { vertexColors: false, color: 0xb4bcd0, envMapIntensity: 0.6 });
  const mStep = std(TEX.flagstone, { vertexColors: false, color: 0x8d97b4, envMapIntensity: 0.4 });
  // (the lancets' glass: lit from within, the colour of the fires)
  const mGlass = patch(new MeshStandardMaterial({ color: 0x140b06, emissive: new Color(1, 0.62, 0.3), emissiveMap: leaded(), emissiveIntensity: 1.25, roughness: 0.35, metalness: 0 }));
  // (the vault: its field is paint, matt, and the gilt on it gives a little of the fires back; its ribs are a warmer stone than the walls)
  const mSky = patch(new MeshStandardMaterial({ map: starfield(false), emissive: new Color(1, 0.74, 0.36), emissiveMap: starfield(true), emissiveIntensity: 0.55, roughness: 0.7, metalness: 0, side: DoubleSide }));
  const mRib = std(TEX.ashlar, { vertexColors: false, color: 0xc4b596, envMapIntensity: 0.4, side: DoubleSide });
  return stone.mesh(group, mStone) + plate.mesh(group, mPlate) + floor.mesh(group, mFloor) + step.mesh(group, mStep) + glass.mesh(group, mGlass) + sky.mesh(group, mSky) + rib.mesh(group, mRib) + tracery.mesh(group, mStone);
}

/** Before the floors are laid in the map of where a body may stand: the temple's whole footprint is ground of a kind (so its walls can be solid to the eye). */
export function shellGround(nav: NavField): void {
  nav.circle(HALL.x, HALL.z, HALL.r + 2.6, HALL.y);
  nav.rect(NAVE.x0 - 2.6, GATE.z0, NAVE.x1 + 2.6, FACE.z1 + 0.4, FLOOR);
}
/** And after (and after buildShell): the masonry itself is closed, wherever a box of it stands between a body's knee and its head. */
export function shellWalls(nav: NavField): void {
  for (const b of SOLIDS) nav.blockBand(b[0], b[2], b[3], b[5], b[1], b[4]);
  const pts: [number, number][] = [];
  for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2 + 0.14; if (Math.abs(Math.sin(a) * HALL.r) < GATE.hw + 0.4 && Math.cos(a) > 0) continue; pts.push([HALL.x + Math.sin(a) * (HALL.r + 1.3), HALL.z + Math.cos(a) * (HALL.r + 1.3)]); }
  nav.blockPath(pts, 2.6, false);
}
