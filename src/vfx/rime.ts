// Rime Sigil: the blade driven into the ground, and the frost that answers. Two studies carry it.
//   materials/09 frost       -> the sigil: a six-armed ice crystal that grows its arms, then its branches, each facet
//                               of its roof catching light; the same crystal, small, a hundred times over, is the
//                               hoar that creeps out round it; and the study's rime, the white grains on its edges
//   liquids/14 rain rings    -> the blow itself: for a moment the ground rings like a pond under hail
import { Sound } from '../audio/sound';
import { Clock } from '../core/clock';
import { Foes } from '../foes/foes';
import { R, RS, sat } from '../core/math';
import { FX } from '../engine/particles';
import type { Hero } from '../hero/hero';
import { FROST } from './frost-glsl';
import { VFX } from './stage';
import { ripple } from './voidstar';

const RM = 5.4;                   // the frost's box: half its side
const RG = 5.6;                   // the rings' box: half its side
const CELL = 0.82;                // metres between the small crystals of the hoar

//   uK: radius of the sigil (m), how far its branches have grown, how far the hoar has crept (m), how much is left of it all
//   uK2: where the cold lamp over it stands (an angle), light held in the ice.  uCa: the middle of the sigil, in the world
const RIME = /* glsl */ `${FROST}
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*${RM.toFixed(1)}; float rm = length(d);
  if (rm > uK.z + .7) return vec4(0., 0., 0., 1.);
  FrostDendriteSpec spec = frostDendriteSpec();
  FrostDendrite o = frostDendrite(d, uK.x, uK.y, spec);
  float dist = o.d, h = o.height, ridge = o.ridge, edge = o.edge, big = 1.;
  float rimeOn = frostDendriteRime(d, uK.x, o, .7);
  // the hoar: one small crystal to a cell, each turned its own way, each opening as the cold reaches it
  vec2 cell = floor(d/${CELL} + .5), jit = hash2(cell + floor(uSeed)) - .5, c = (cell + .56*jit)*${CELL};
  float rc = length(c), reached = smoothstep(0., 1.1, uK.z - rc)*step(.6, rc);
  if (dist > .02 && reached > 0.){
    float seed = hash(cell + 3.3), rad = ${CELL}*(.2 + .2*seed)*smoothstep(0., .5, reached);
    spec.seed = floor(seed*40.); spec.branchReach = .26 + .1*seed;
    FrostDendrite m = frostDendrite(rot2(seed*6.2831853)*(d - c), max(rad, .002), smoothstep(.25, 1., reached), spec);
    if (m.d < dist){ dist = m.d; h = m.height; ridge = m.ridge; edge = m.edge; big = 0.; rimeOn = frostDendriteRime(d - c, rad, m, .5); }
  }
  float px = length(fwidth(P.xz)), ice = (1. - smoothstep(-px, px, dist));
  // sublimation: it goes thin first, at its edges and in patches
  float left = uK.w, gone = smoothstep(left*1.25 - .25, left*1.25, .55*fbm(P.xz*2.3 + uSeed) + .45*sat(1. - edge*9.));
  ice *= 1. - gone;
  // the film of frost the crystals lie in: thin, grainy, thicker near the heart
  float film = (1. - smoothstep(uK.z - 1.2, uK.z, rm + .5*(fbm(P.xz*1.6 + uSeed) - .5)))*smoothstep(.25, .75, fbm(P.xz*5.1) + .25*exp(-rm*.5))*left;
  float grain = vnoise(P.xz*150.);
  if (ice + film + rimeOn <= .002) return vec4(0., 0., 0., 1.);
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
  vec3 add = body*(lum*1.7 + .012)*ice*(.5 + .5*big + .3*ridge);
  add += vec3(.75, .93, 1.)*(sp1*3.4 + sp2*.9)*ice*(.35 + .65*big)*(.3 + lum*4.);
  // light held in the ice a while: in the crests, and running out along the arms as they grow
  float run = .5 + .5*cos(7.*o.arm - 5.*uAge);
  add += vec3(.16, .55, 1.05)*uK2.y*ice*(.25 + .9*ridge + .5*exp(-abs(dist)*26.))*(.6 + .4*run)*(.3 + .7*big);
  add += vec3(.8, .9, 1.)*(lum*2.4 + .02)*(rimeOn*(1. - gone)*.8 + film*(.1 + .3*grain));
  float cover = sat(ice*(.5 + .16*big) + .5*rimeOn*(1. - gone) + film*.22);
  return vec4(add, 1. - cover);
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

VFX.decal('rime', RIME, { pool: 2, order: 3 });
VFX.decal('rings', 'float sq2(float x){ return x*x; }' + RINGS, { pool: 2, order: 2 });

const LIFE = 9;

/** The blade has gone into the ground: the sigil grows from its point. */
export function rimeSigil(h: Hero): void {
  const yaw = h.yaw, x = h.x + Math.sin(yaw) * 0.6, z = h.z + Math.cos(yaw) * 0.6, y = h.groundAt(x, z);
  Sound.at('sigil', x, z);
  if (Foes.circle(x, y, z, 4.4, { dmg: 34, harm: 'frost', freeze: 3.4 })) Clock.hitstop(0.06);
  const f = VFX.spawn('rime', x, y, z, yaw + Math.PI / 6, RM, 1, RM, LIFE);
  f.u.uCa.value.set(x, y, z);
  let puff = 0;
  f.tick = (o, dt) => {
    const t = o.age, left = 1 - sat((t - (LIFE - 2.8)) / 2.8);
    o.u.uK.value.set(3.15 * (1 - Math.exp(-3.4 * t)), sat((t - 0.2) / 1.1) ** 0.8, 0.6 + 4.5 * (1 - Math.exp(-1.5 * t)), left);
    o.u.uK2.value.set(t * 0.9, 1.5 * Math.exp(-1.1 * t) + 0.12 * left, 0, 0);
    // it does not melt: it goes up as vapour, mote by mote
    if (left < 1) { puff += dt * 26 * left; while (puff > 1) { puff -= 1; const a = R(6.283), rr = Math.sqrt(R()) * 3.6; FX.soft.spawn(x + Math.cos(a) * rr, y + 0.05, z + Math.sin(a) * rr, RS(0.15), R(0.3, 0.9), RS(0.15), R(1, 2.2), R(0.14, 0.3), 0.5, 0.62, 0.8, -0.1, 0.6); } }
    else if (Math.random() < 0.3) { const a = R(6.283), rr = Math.sqrt(R()) * 3.2; FX.add.spawn(x + Math.cos(a) * rr, y + R(0.05, 0.5), z + Math.sin(a) * rr, RS(0.1), R(0.05, 0.3), RS(0.1), R(0.6, 1.4), R(0.02, 0.045), 0.9, 1.9, 3, 0, 0.5); }
  };
  f.tick(f, 0);
  const g = VFX.spawn('rings', x, y, z, 0, RG, 1, RG, 1.3);
  g.u.uCa.value.set(0.25, 0.55, 0.85);
  g.tick = (o) => { const t = o.age; o.u.uK.value.set(0.8 + 5 * (1 - Math.exp(-2.6 * t)), 2.6, 0.4 * sat(t / 0.05) * (1 - sat((t - 0.4) / 0.8)), 1.5); };
  g.tick(g, 0);
  ripple(x, y, z, 1.1, 0.6, 0.2, 0.42, 0.62);
  VFX.flash(x, y + 0.9, z, 0.5, 0.78, 1, 46, 11, 0.85, { pow: 2.4, glow: 3 });
  VFX.flash(x, y + 1.3, z, 0.42, 0.7, 1, 6.5, 8, LIFE - 1.5, { pow: 0.7, glow: 1.6 });
  VFX.punch(0.7, 0.7, 6);               // straight down the screen: the ground takes the blow
  h.flare = 4;
  const n = FX.n(54);
  for (let i = 0; i < n; i++) {
    // splinters of ice thrown out low along the six arms, and a breath of cold dust
    const arm = Math.floor(R(6)), a = yaw + Math.PI / 6 + arm * 1.0472 + RS(0.2), c = Math.cos(a), s = Math.sin(a), v = R(3, 10);
    FX.add.spawn(x + s * 0.3, y + R(0.05, 0.3), z + c * 0.3, s * v, R(0.4, 2.6), c * v, R(0.35, 0.9), R(0.03, 0.065), 1.2, 2.4, 3.6, 5, 2.6);
  }
  for (let i = 0; i < n * 0.4; i++) { const a = R(6.283), v = R(1, 3.4); FX.soft.spawn(x + Math.cos(a) * 0.4, y + 0.15, z + Math.sin(a) * 0.4, Math.cos(a) * v, R(0.1, 0.5), Math.sin(a) * v, R(0.7, 1.5), R(0.3, 0.6), 0.42, 0.52, 0.66, 0, 2.2); }
}
