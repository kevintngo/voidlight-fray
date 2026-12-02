// Rime Sigil: the blade driven into the ground, and the cold that answers. It is made to be read from behind the
// knight, so what carries it stands up off the ground.
//   the ice              -> blades of ice thrown up out of the ground along six lines, one after another outward from
//                           the blade and each taller than the last, so the far end of every line stands against the
//                           sky; a broken ring of them where the cold stops; a crown round the feet of whatever it
//                           holds. They stand and glitter for as long as the cold holds, then break, the rim first
//   materials/09 frost   -> the mark under it: a six-armed ice crystal, flat on the ground, whose arms are the
//                           lines the ice comes up along (the land lays its own rime round it)
//   liquids/14 rain rings -> the blow itself: for a moment the ground rings like a pond under hail
// Before any of it, while the blade is lifted, the reach is drawn thin on the ground and cold light gathers on the steel.
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { clamp, R, RNG, RS, sat, TAU } from '../core/math';
import { patch, type Patch } from '../engine/materials';
import { FX } from '../engine/particles';
import { scene } from '../engine/post/pipeline';
import { CAM } from '../engine/view';
import { Foes } from '../foes/foes';
import type { Hero } from '../hero/hero';
import { Land } from '../world/land';
import { FROST } from './frost-glsl';
import { VFX, type Fx } from './stage';

const REACH = 4.4;                // metres from the blade: what the cold holds, and so where the ice stops
const RM = 4.6;                   // the frost's box: half its side
const RG = 5.6;                   // the rings' box: half its side
const RT = 4.8;                   // the tell's box: half its side
const SPEED = 22;                 // metres a second the ice runs out along its lines
const HOLD = 3.3;                 // seconds the ice stands before it starts to break (the cold holds for 3.4)
const LIFE = 6.2;
const SIXTH = Math.PI / 3;

// The mark is the crystal alone, and only its arms and their first branches (the study's finer twigs, and the small
// crystals of hoar that used to lie round it, cost more than the whole of the rest of the frame and cannot be told
// apart from eight metres off: the white on the ground is the land's own rime now, see Land.frost).
//   uK: radius of the sigil (m), how far its branches have grown, -, how much is left of it
//   uK2: where the cold lamp over it stands (an angle), light held in the ice.  uCa: the middle of the sigil, in the world
const RIME = /* glsl */ `${FROST}
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*${RM.toFixed(1)}; float rm = length(d);
  if (rm > uK.x + .15) return vec4(0., 0., 0., 1.);
  FrostDendriteSpec spec = frostDendriteSpec(); spec.tertiary = 0.;
  FrostDendrite o = frostDendrite(d, uK.x, uK.y, spec);
  float dist = o.d, h = o.height, ridge = o.ridge, edge = o.edge;
  float px = length(fwidth(P.xz)), ice = (1. - smoothstep(-px, px, dist));
  if (ice <= .002) return vec4(0., 0., 0., 1.);
  // sublimation: it goes thin first, at its edges and in patches
  float left = uK.w;
  if (left < 1.) ice *= 1. - smoothstep(left*1.25 - .25, left*1.25, .55*fbm(P.xz*2.3 + uSeed) + .45*sat(1. - edge*9.));
  // the roof of the crystal is a height: its slope in the world, from its slope on the screen
  vec2 gs = vec2(dFdx(h), dFdy(h)); mat2 J = mat2(dFdx(P.xz), dFdy(P.xz));
  vec2 gw = abs(determinant(J)) > 1e-12 ? inverse(transpose(J))*gs : vec2(0.);
  gw = clamp(gw, -1.2, 1.2);
  vec3 n = normalize(vec3(-gw.x, 1., -gw.y)), V = -uCamFwd;
  vec3 lamp = normalize(uCa + vec3(2.2*sin(uK2.x), 2.4, 2.2*cos(uK2.x)) - P);
  float sp1 = pow(max(dot(n, normalize(lamp + V)), 0.), 70.), sp2 = pow(max(dot(n, normalize(vec3(-.42, .8, .43) + V)), 0.), 40.);
  float fres = pow(1. - max(dot(n, V), 0.), 3.);
  float lum = dot(scn, vec3(.3, .5, .2));
  vec3 body = mix(vec3(.5, .72, .95), vec3(.92, .98, 1.), max(ridge, .5*fres));
  vec3 add = body*(lum*1.7 + .012)*ice*(1. + .3*ridge);
  add += vec3(.75, .93, 1.)*(sp1*3.4 + sp2*.9)*ice*(.3 + lum*4.);
  // light held in the ice a while: in the crests, and running out along the arms as they grow
  float run = .5 + .5*cos(7.*o.arm - 5.*uAge);
  add += vec3(.16, .55, 1.05)*uK2.y*ice*(.25 + .9*ridge + .5*exp(-abs(dist)*26.))*(.6 + .4*run);
  return vec4(add, 1. - sat(ice*.66));
}`;

// The study's rain: the pond is cut into cells and each cell, on its own clock, is struck somewhere; from the spot a
// ring runs out, a short packet of ripples chirped tight at the front, and where the drop went in a dimple rebounds.
// Here it bends the picture of the ground, in a band that runs outward with the blow.
//   uK: metres the band has run, its width, height of the rings, strikes per second per cell.  uCa: the light they catch
const RINGS = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 dd = q.xz*${RG.toFixed(1)}; float rm = length(dd);
  float zone = (1. - smoothstep(uK.x - .4, uK.x + .5, rm))*smoothstep(uK.x - uK.y - 1., uK.x - uK.y, rm)*smoothstep(.5, 1.1, rm);
  if (zone < .01) return vec4(0., 0., 0., 1.);
  vec2 p = P.xz/.95, slope = vec2(0.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 id = floor(p) + vec2(i, j);
    float tick = uK.w*uAge + hash(id + 9.7 + uSeed);
    vec2 event = id + floor(tick)*13.37; float t = fract(tick);
    vec2 delta = p - id - .13 - .74*vec2(hash(event + 1.1), hash(event + 7.8));
    float r = length(delta), wave = r - 1.26*t;
    float packet = exp(-sq2((wave + .086)/(.08 + .07*t)));
    float phase = (59. + 12.*hash(event))*wave + 24.*wave*wave;
    float life = smoothstep(0., .09, t)*(1. - smoothstep(.51, .97, t));
    slope += delta/max(r, .001)*(.15*life*packet*cos(phase) + .33*exp(-sq2((r - .062*t/.13)/.035))*exp(-21.*t));
  }
  slope *= zone*uK.z;
  vec3 pull = vec3(slope.x, 0., slope.y)*.5;
  vec2 uv = gl_FragCoord.xy/uRes, off = vec2(dot(pull, uCamRight)/uFrustum.x, dot(pull, uCamUp)/uFrustum.y);
  vec3 bent = texture2D(tScene, uv + off).rgb;
  float s = length(slope), up = max(0., slope.x*.6 - slope.y*.6);
  bent += uCa*(up*up*9. + s*.16);
  float wgt = sat(s*14.);
  return vec4(bent*wgt, 1. - wgt);
}`;

// The tell: before the blade comes down, where the cold will reach is drawn on the ground as a thin ring, and six
// lines of light run in from it toward the blade. The ice will come back out along the same six.
//   uK: the reach (m), how far in the lines have run (0..1), how bright it all is
const TELL = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*${RT.toFixed(1)}; float rm = length(d);
  if (rm > uK.x + .3) return vec4(0., 0., 0., 1.);
  float a = atan(d.y, d.x), off = abs(fract(a/1.0471976 + .5) - .5)*1.0471976*rm, front = uK.x*(1. - uK.y);
  float ring = exp(-sq2((rm - uK.x)/.04))*(.55 + .45*sin(a*36. + uAge*9.));
  float line = exp(-sq2(off/.03))*smoothstep(front - .25, front, rm)*step(rm, uK.x)*smoothstep(.5, 1., rm);
  float head = exp(-sq2(off/.08))*exp(-sq2((rm - front)/.18))*step(.02, uK.y)*smoothstep(.4, .9, rm);
  return vec4(vec3(.26, .62, 1.)*(ring*.8 + line*.7 + head*1.8)*uK.z, 1.);
}`;

VFX.decal('rime', RIME, { pool: 2, order: 3 });
VFX.decal('rings', 'float sq2(float x){ return x*x; }' + RINGS, { pool: 2, order: 2 });
VFX.decal('rimetell', 'float sq2(float x){ return x*x; }' + TELL, { pool: 2, order: 2 });

// ---- the ice: one shape, stood a few hundred times
/** A blade of ice: a six-sided column with no two sides alike, drawn in to a chisel point off its middle. Its foot is at 0 (and goes a little under), its point at 1. */
function shardGeom(): BufferGeometry {
  const rng = new RNG(7), foot: Vector3[] = [], mid: Vector3[] = [], pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i + rng.range(-0.24, 0.24)) * SIXTH, r = rng.range(0.7, 1);
    foot.push(new Vector3(Math.cos(a) * r, -0.12, Math.sin(a) * r));
    mid.push(new Vector3(Math.cos(a) * r * 0.76 + 0.05, rng.range(0.46, 0.74), Math.sin(a) * r * 0.76 - 0.03));
  }
  const tip = new Vector3(0.2, 1, -0.1), n = new Vector3(), e1 = new Vector3(), e2 = new Vector3();
  // every face is flat and has its own normal, turned to face out from the column's axis
  const face = (a: Vector3, b: Vector3, c: Vector3): void => {
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    if (n.x * (a.x + b.x + c.x) + n.z * (a.z + b.z + c.z) < 0) { const t = b; b = c; c = t; n.negate(); }
    for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); }
  };
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; face(foot[i], mid[i], mid[j]); face(foot[i], mid[j], foot[j]); face(mid[i], tip, mid[j]); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  return g;
}

// Ice, lit: dark and blue where it is thick at the foot, pale at the point; every facet a mirror of its own; a rim of
// light where a face turns edge on to the eye (what makes a blade of it stand out of a dark sky); flaws that hold
// light along its length; and here and there a facet that catches the eye for a moment and lets it go.
//   aIce: its own number, the light in it just now (bright as it bursts up, a glow while it stands)
const ICE: Patch = {
  key: 'rimeice', body: true, wet: 0.35,
  vsPars: 'attribute vec4 aIce; varying vec4 vIce; varying vec3 vIceP;',
  vsMove: 'vIce = vec4(position.y, aIce.xyz); vIceP = position;',
  fsPars: 'varying vec4 vIce; varying vec3 vIceP;',
  fsAlbedo: /* glsl */ `{
    // one that would stand between the eye and the knight thins to nothing instead
    if (smoothstep(1.3, 2.8, distance(vWPos, cameraPosition)) <= vdBayer4(gl_FragCoord.xy)) discard;
    float up = saturate(vIce.x);
    diffuseColor.rgb = mix(vec3(.06, .15, .3), vec3(.6, .8, .96), up*up); }`,
  fsSurface: 'roughnessFactor = .16 + .2*fn(vIceP.xy*vec2(9., 3.) + vIce.y*40.); metalnessFactor = 0.;',
  fsEmissive: /* glsl */ `{
    float up = saturate(vIce.x), fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.2);
    float held = .22 + .78*up*up + .45*exp(-up*6.);
    float flaw = pow(fn(vec2(vIceP.x*5. + vIceP.z*3. + vIce.y*31., vIceP.y*1.7 + vIce.y*7.)), 3.);
    // (the glints are cut in the world, not in the blade: a point of light is one size on a tall blade and a short one)
    vec3 gc = floor(vWPos*17.), gf = fract(vWPos*17.) - .5;
    float gh = fract(sin(dot(gc, vec3(12.9898, 78.233, 37.719)))*43758.5453);
    float glit = step(.88, gh)*exp(-dot(gf, gf)*14.)*pow(.5 + .5*sin(uTime*(2.5 + 8.*fract(gh*71.)) + gh*90.), 10.);
    vec3 ice = mix(vec3(.1, .4, 1.), vec3(.66, .9, 1.), up);
    totalEmissiveRadiance += ice*(fr*1.1 + held*.16 + flaw*.45)*(.3 + vIce.z) + vec3(.85, .95, 1.)*glit*3.*min(1., .4 + vIce.z); }`,
};

/** Most blades standing at once: two sigils' worth (a third cannot be cast before the first has gone). */
const CAP = 384;
interface Shard {
  slot: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number;
  /** the way it points (unit), half its width, its height; when it bursts up and when it breaks (seconds after the blow) */
  ux: number; uy: number; uz: number; w: number; h: number; born: number; crack: number; seed: number;
  /** one of the tall ones (they throw chips); has come up; has broken */
  big: boolean; up: boolean; broke: boolean;
}
interface Cast { f: Fx; tick: Fx['tick']; mine: Shard[] }

const iceAt = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
// (always drawn, as nothing at all while no ice stands: so the first cast does not stop the game to build its shader)
const iceMesh = ((): InstancedMesh => {
  const g = shardGeom(); iceAt.setUsage(DynamicDrawUsage); g.setAttribute('aIce', iceAt);
  const m = new InstancedMesh(g, patch(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0, envMapIntensity: 0.8 }), ICE), CAP);
  m.instanceMatrix.setUsage(DynamicDrawUsage); (m.instanceMatrix.array as Float32Array).fill(0);
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  scene.add(m);
  return m;
})();
let casts: Cast[] = [], nextSlot = 0;

const _m = new Matrix4(), _p = new Vector3(), _s = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _ax = new Vector3(), _v = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Write one blade as it stands this frame: `g` of its height up, `wide` of its width, `glow` in it. */
function put(s: Shard, g: number, wide: number, glow: number): void {
  // (one with no height is not drawn at all: squashed flat it would lie on the ground as a black tile)
  if (g < 0.01) (iceMesh.instanceMatrix.array as Float32Array).fill(0, s.slot * 16, s.slot * 16 + 16);
  else _m.compose(_p.set(s.x, s.y, s.z), _q.set(s.qx, s.qy, s.qz, s.qw), _s.set(s.w * wide, s.h * g, s.w * wide)).toArray(iceMesh.instanceMatrix.array, s.slot * 16);
  const a = iceAt.array as Float32Array, i = s.slot * 4; a[i] = s.seed; a[i + 1] = glow;
}
/**
 * Plant a blade of ice at a spot (nothing, where there is no ground): `hgt` tall, leaning `lean` radians off upright
 * toward the world angle `to`. Near the eye it is kept low, so nothing tall stands between the eye and the knight.
 */
function stand(out: Shard[], h: Hero, x: number, z: number, hgt: number, lean: number, to: number, born: number, crack: number, big = false): void {
  const y = h.floorAt(x, z);
  if (y === null) return;
  const far = sat((Math.hypot(x - CAM.pos.x, y - CAM.pos.y, z - CAM.pos.z) - 5.5) / 5), k = 0.3 + 0.7 * far * far * (3 - 2 * far);
  _q.setFromAxisAngle(_ax.set(Math.cos(to), 0, -Math.sin(to)), lean).multiply(_q2.setFromAxisAngle(UP, R(TAU)));
  _v.set(0, 1, 0).applyQuaternion(_q);
  const tall = hgt * k;
  out.push({ slot: nextSlot, x, y: y - 0.02, z, qx: _q.x, qy: _q.y, qz: _q.z, qw: _q.w, ux: _v.x, uy: _v.y, uz: _v.z, w: 0.06 + tall * 0.085, h: tall, born, crack, seed: R(), big, up: false, broke: false });
  nextSlot = (nextSlot + 1) % CAP;
}

let glinted = false;
/** The cast begins: the reach is drawn on the ground round him, and a cold light starts on the lifted blade. */
export function rimeTell(h: Hero): void {
  glinted = false;
  const f = VFX.spawn('rimetell', h.x, h.y, h.z, h.yaw, RT, 1, RT, 0.5);
  f.tick = (o) => {
    const yaw = h.yaw, x = h.x + Math.sin(yaw) * 0.6, z = h.z + Math.cos(yaw) * 0.6, t = o.age;
    VFX.place(o, x, h.groundAt(x, z), z, yaw, RT, 1, RT);
    o.u.uK.value.set(REACH, sat(t / 0.3) ** 1.5, sat(t / 0.08) * (1 - sat((t - 0.36) / 0.12)), 0);
  };
  f.tick(f, 0);
  const l = VFX.flash(h.x, h.y + 2.4, h.z, 0.42, 0.74, 1, 15, 8, 0.42, { rise: 0.33, pow: 3, glow: 1.6 });
  l.tick = (q) => { h.at('blade', _v, 0, 0, 0.9); q.src.x = _v.x; q.src.y = _v.y; q.src.z = _v.z; };
}
/** While the blade is lifted: motes of cold stream in onto it from all round, and at the top of the lift its point glints. */
export function rimeGather(h: Hero, t: number, dt: number): void {
  if (t > 0.34) return;
  h.flare = Math.max(h.flare, 5 * sat(t / 0.3));
  h.at('blade', _v, 0, 0, 0.8);
  for (let i = FX.n(Math.ceil(dt * 200)); i > 0; i--) {
    const a = R(TAU), u = RS(1), q = Math.sqrt(1 - u * u), r = R(0.9, 2.1), life = R(0.14, 0.24), k = -r * 0.92 / life;
    FX.add.spawn(_v.x + Math.cos(a) * q * r, _v.y + u * r, _v.z + Math.sin(a) * q * r, Math.cos(a) * q * k, u * k, Math.sin(a) * q * k, life, R(0.025, 0.05), 0.7, 1.7, 3, 0, 0);
  }
  if (!glinted && t >= 0.24) { glinted = true; h.at('blade', _v, 0, 0, 1.25); VFX.flare(_v.x, _v.y, _v.z, 1.5, 0.6, 0.85, 1, 0.16, CAM.right.x, CAM.right.z, 0.8); }
}

/** The blade has gone into the ground: the ice comes up along its six lines, out to where the cold stops. */
export function rimeSigil(h: Hero): void {
  const yaw = h.yaw, x = h.x + Math.sin(yaw) * 0.6, z = h.z + Math.cos(yaw) * 0.6, y = h.groundAt(x, z);
  Sound.at('sigil', x, z);
  if (Foes.circle(x, y, z, REACH, { dmg: 34, harm: 'frost', freeze: 3.4 })) Clock.hitstop(0.06);
  Land.frost(x, z, 1.5, 1);

  // ---- the ice. Two lines go out ahead of him either side of his aim, two straight out to his sides, two back.
  const mine: Shard[] = [];
  for (let k = 0; k < 6; k++) {
    const a = yaw + Math.PI / 6 + k * SIXTH, sa = Math.sin(a), ca = Math.cos(a);
    for (let i = 0; i < 6; i++) {
      const u = i / 5, r = 1.1 + u * 3.1 + RS(0.08), off = RS(0.07), px = x + sa * r + ca * off, pz = z + ca * r - sa * off;
      const hgt = (0.42 + 3 * u ** 1.5) * R(0.88, 1.12), born = r / SPEED + R(0.02), crack = HOLD + (1 - u) * 0.4 + R(0.12);
      stand(mine, h, px, pz, hgt, 0.1 + 0.2 * u + RS(0.05), a + RS(0.25), born, crack, true);
      // smaller ones crowd the foot of the tall ones, thrown wider; the end of the line is a cluster
      for (let j = i === 5 ? 3 : i === 4 ? 2 : i >= 2 ? 1 : 0; j > 0; j--) {
        const side = (j & 1 ? 1 : -1) * R(0.2, 0.4) * (1 + u * 0.7), fwd = RS(0.25);
        stand(mine, h, px + ca * side + sa * fwd, pz - sa * side + ca * fwd, hgt * R(0.3, 0.55), R(0.3, 0.6), a + Math.sign(side) * R(0.5, 1.2), born + R(0.02, 0.06), crack + RS(0.08));
      }
    }
  }
  // where the cold stops: a broken ring of low ones between the ends of the lines
  for (let i = 0; i < 30; i++) {
    if (i % 5 === 0) continue;
    const a = yaw + Math.PI / 6 + (i / 30) * TAU + RS(0.04), r = REACH - 0.15 + RS(0.12);
    stand(mine, h, x + Math.sin(a) * r, z + Math.cos(a) * r, R(0.4, 0.95), R(0.15, 0.45), a + RS(0.4), REACH / SPEED + R(0.01, 0.07), HOLD + R(0.15));
  }
  // round the blade itself, small
  for (let i = 0; i < 6; i++) { const a = yaw + i * SIXTH + RS(0.2), r = R(0.4, 0.6); stand(mine, h, x + Math.sin(a) * r, z + Math.cos(a) * r, R(0.2, 0.36), R(0.3, 0.55), a, R(0.03), HOLD + 0.4 + R(0.1)); }
  // and whatever it has caught: ice closes round its feet, leaning in on it, and frost goes up it
  const held: Array<{ x: number; y: number; z: number; r: number; top: number; at: number }> = [];
  for (const e of Foes.list) {
    const d = Math.hypot(e.x - x, e.z - z);
    if (e.state !== 'frozen' || d > REACH + e.r + 0.6 || held.length >= 4) continue;
    const rr = Math.max(0.5, e.r * 0.85), top = clamp(e.def.height * 0.3, 0.55, 2), at = Math.min(d, REACH) / SPEED;
    for (let j = 0; j < 7; j++) { const a = (j + R(0.6)) * TAU / 7; stand(mine, h, e.x + Math.sin(a) * rr, e.z + Math.cos(a) * rr, top * R(0.45, 1), R(0.1, 0.3), a + Math.PI, at + R(0.02, 0.12), HOLD + R(0.3), j % 2 === 0); }
    held.push({ x: e.x, y: e.y, z: e.z, r: rr, top: Math.min(e.def.height * 0.8, 4.5), at });
  }

  const f = VFX.spawn('rime', x, y, z, yaw, RM, 1, RM, LIFE);
  f.u.uCa.value.set(x, y, z);
  let puff = 0, glint = 0, climb = 0, broken = false, rimed = 1.5;
  f.tick = (o, dt) => {
    const t = o.age, left = 1 - sat((t - (LIFE - 2.3)) / 2.3);
    o.u.uK.value.set(4.3 * sat(t * SPEED / REACH) ** 0.8, sat((t - 0.1) / 0.6) ** 0.8, 0, left);
    o.u.uK2.value.set(t * 0.9, 1.6 * Math.exp(-1.4 * t) + 0.14 * left, 0, 0);
    // the ground whitens outward with the ice, not all at once
    if (rimed < REACH && t * SPEED + 1 > rimed) { rimed = Math.min(REACH, rimed + 1); Land.frost(x, z, rimed, 1); }
    // the ice: up with a jolt (a little past its height, and back), bright as it comes; it stands; it breaks and drops
    for (const s of mine) {
      const a = t - s.born;
      if (a <= 0) continue;
      const u = sat(a / 0.14) - 1, c = t - s.crack;
      let g = 1 + 2.7 * u * u * u + 1.7 * u * u, wide = 0.55 + 0.45 * sat(a / 0.1), glow = 2.6 * Math.exp(-a * 3.2) + 0.4;
      if (!s.up) {
        s.up = true;
        if (s.big) for (let i = FX.n(2); i > 0; i--) FX.add.spawn(s.x + RS(0.1), s.y + R(0.1, 0.4), s.z + RS(0.1), s.ux * R(1, 4) + RS(1.2), R(2.5, 6.5) * (0.5 + s.h * 0.4), s.uz * R(1, 4) + RS(1.2), R(0.4, 0.9), R(0.03, 0.06), 1, 2.1, 3.4, 13, 0.6, s.y);
      }
      if (c > 0) {
        if (!s.broke) {
          s.broke = true;
          for (let i = FX.n(s.big ? 4 : 2); i > 0; i--) { const q = R(0.15, 0.95) * s.h; FX.add.spawn(s.x + s.ux * q + RS(0.08), s.y + s.uy * q, s.z + s.uz * q + RS(0.08), RS(1.6) + s.ux * 1.5, R(-0.5, 2.4), RS(1.6) + s.uz * 1.5, R(0.45, 1), R(0.03, 0.065), 0.9, 1.8, 3, 14, 0.4, s.y); }
          if (s.big) FX.soft.spawn(s.x, s.y + s.h * 0.3, s.z, RS(0.4), R(0.2, 0.7), RS(0.4), R(0.9, 1.6), R(0.35, 0.7) * (0.6 + s.h * 0.3), 0.5, 0.6, 0.76, -0.05, 1.2);
        }
        const q = sat(c / 0.22); g *= 1 - q * q; wide *= 1 + 0.25 * q; glow = 1.6 * (1 - q);
      }
      put(s, g, wide, glow);
    }
    iceMesh.instanceMatrix.needsUpdate = true; iceAt.needsUpdate = true;
    // frost going up what is held: a ring of glints that climbs it
    for (const e of held) {
      const a = (t - e.at) / 0.55;
      if (a < 0 || a > 1) continue;
      climb += dt * 90;
      while (climb > 1) { climb -= 1; const b = R(TAU), rr = e.r * (1 - 0.35 * a) * R(0.7, 1.1); FX.add.spawn(e.x + Math.cos(b) * rr, e.y + a * e.top + RS(0.15), e.z + Math.sin(b) * rr, RS(0.3), R(0.2, 1.2), RS(0.3), R(0.35, 0.8), R(0.025, 0.05), 0.8, 1.8, 3, 0, 1); }
    }
    if (t > 0.45 && t < HOLD) {
      // the stillness: now and then a point of one catches the light; a little mist lies at their feet
      glint += dt * 16;
      while (glint > 1) { glint -= 1; const s = mine[(R(mine.length)) | 0]; if (s) { const q = s.h * R(0.6, 1); FX.add.spawn(s.x + s.ux * q, s.y + s.uy * q, s.z + s.uz * q, 0, R(0.05, 0.2), 0, R(0.25, 0.6), R(0.03, 0.06), 1.1, 2, 3.2, 0, 0); } }
      puff += dt * 12;
      while (puff > 1) { puff -= 1; const b = R(TAU), rr = (0.35 + 0.65 * Math.sqrt(R())) * REACH; FX.soft.spawn(x + Math.cos(b) * rr, y + 0.08, z + Math.sin(b) * rr, RS(0.3), R(0, 0.08), RS(0.3), R(1.2, 2.2), R(0.4, 0.7), 0.2, 0.25, 0.33, 0, 0.6); }
    } else if (t >= HOLD) {
      if (!broken) { broken = true; Sound.at('shatter', x, z, 0.45, R(1.2, 1.35)); VFX.flash(x, y + 1.2, z, 0.5, 0.8, 1, 9, 10, 0.5, { pow: 1.6, glow: 0.8 }); }
      // what is left on the ground does not melt: it goes up as vapour, mote by mote
      if (left < 1) { puff += dt * 22 * left; while (puff > 1) { puff -= 1; const b = R(TAU), rr = Math.sqrt(R()) * 3.8; FX.soft.spawn(x + Math.cos(b) * rr, y + 0.05, z + Math.sin(b) * rr, RS(0.15), R(0.3, 0.9), RS(0.15), R(1, 2.2), R(0.14, 0.3), 0.5, 0.62, 0.8, -0.1, 0.6); } }
    }
  };
  f.tick(f, 0);
  // a sigil whose mark has been taken for a newer one (or has gone) leaves no ice standing
  casts.push({ f, tick: f.tick, mine });
  casts = casts.filter((c) => { if (c.f.live && c.f.tick === c.tick) return true; for (const s of c.mine) put(s, 0, 0, 0); return false; });

  const g = VFX.spawn('rings', x, y, z, 0, RG, 1, RG, 1.1);
  g.u.uCa.value.set(0.25, 0.55, 0.85);
  g.tick = (o) => { const t = o.age; o.u.uK.value.set(0.8 + 5 * (1 - Math.exp(-4 * t)), 2.6, 0.4 * sat(t / 0.05) * (1 - sat((t - 0.3) / 0.7)), 1.5); };
  g.tick(g, 0);
  // the light of it: one hard flash from above the blade, and a cold lamp that stays while the ice stands
  VFX.flash(x, y + 1.5, z, 0.5, 0.78, 1, 32, 12, 0.7, { pow: 2.4, glow: 2 });
  VFX.flash(x, y + 1.6, z, 0.42, 0.7, 1, 6, 9, HOLD + 0.5, { pow: 0.7, glow: 1 });
  VFX.punch(0.7, 0.7, 6);               // straight down the screen: the ground takes the blow
  h.flare = 4;
  // a low roll of mist goes out with it, from a pace off him so that it does not bury him
  for (let i = FX.n(64); i > 0; i--) {
    const a = R(TAU), c = Math.cos(a), s = Math.sin(a), v = R(4, 10.5), r0 = R(1, 1.5);
    FX.soft.spawn(x + c * r0, y + R(0.05, 0.2), z + s * r0, c * v, R(0, 0.15), s * v, R(1.4, 2.8), R(0.4, 0.8), 0.3, 0.37, 0.48, 0, 2.6);
  }
}
