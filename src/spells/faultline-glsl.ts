// Shader text for Faultline: the fissure as a mark on the ground (a throat seen in depth, something molten at the
// bottom of it) and the fire that stands along it afterwards. Both know where the fissure runs from the same few
// numbers, which faultline.ts also reads (see `wander` there): a run that wanders either side of a straight line, and
// two forks that leave it near its far end.
import { PUFF, PYRO, SKY_LIGHT } from './skybreak-pyro';

// Along the box's own z is distance s from where the blade went in; across is its x. Both shaders carry:
//   uK.x: the fissure's length (m), uK.y: how far it has torn so far (m)
//   uCa: the two phases of its wander, where the first fork leaves (m along)
//   uCb: the first fork's length (m; its sign is the side it takes), where the second leaves, the second's length
const PATH = /* glsl */ `
float faultWander(float s){ return smoothstep(0., 2.5, s)*(.55*sin(.55*s + uCa.x) + .2*sin(1.7*s + uCa.y)); }
float faultFork(float lx, float s, float from, float run, out float k){
  float a = s - from, fl = min(abs(run), uK.y - from);
  k = 0.;
  if (a <= 0. || a >= fl) return 1e3;
  k = .62*(1. - a/abs(run));
  return (lx - (faultWander(from) + sign(run)*(.6*a + .05*a*a)))*.8;
}
// x: how far across the nearest run of the fissure is (m, signed); y: how wide that run is there (1: the main one)
vec2 faultNear(float lx, float s){
  float e = lx - faultWander(s), k = 1., kf;
  float f = faultFork(lx, s, uCa.z, uCb.x, kf); if (abs(f) < abs(e)){ e = f; k = kf; }
  f = faultFork(lx, s, uCb.y, uCb.z, kf); if (abs(f) < abs(e)){ e = f; k = kf; }
  return vec2(e, k);
}
`;

// The fissure on the ground. Its throat is not painted flat: the camera looks down at a fixed angle, so each pixel
// inside the opening knows how far its ray runs before it meets the far wall, and so how deep it lands: on rock near
// the lip, black; lower down, rock lit from beneath; or on the floor, where something molten moves and skins over as
// it cools. Either side of it the ground is darkened and crazed, and the throat's light lies on its lips.
//   uK: length (m), torn so far (m), heat (1.5 erupting .. 0 cold), what is left of the mark
//   uK2: half the box across and along (m), how squarely the eye looks across the fissure (-1..1), seconds since the blow
export const CRACK = /* glsl */ `${PYRO}${PATH}
float sq2(float x){ return x*x; }
float breaks(vec2 p){ vec2 k = floor(p); float first = 9., second = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 id = k + vec2(x, y), v = id + .08 + .84*hash2(id) - p; float d = dot(v, v);
    if (d < first){ second = first; first = d; } else second = min(second, d); }
  return sqrt(second) - sqrt(first); }
vec4 mark(vec3 q, vec3 P, vec3 scn){
  float lx = q.x*uK2.x, s = q.z*uK2.y + uK.x*.5, t = uK2.w, head = uK.y;
  if (s > head + 1.6 || s < -1.4) return vec4(0., 0., 0., 1.);
  vec2 g = P.xz; float lum = dot(scn, vec3(.3, .5, .2)), heat = uK.z;
  vec2 nr = faultNear(lx + (noise2(g*4.3 + uSeed) - .5)*.22 + (noise2(g*13.) - .5)*.07, s);
  float e = nr.x, ae = abs(e);
  // open behind the head, widest well behind it, and never the same width for long
  float taper = smoothstep(-.6, .7, s)*pow(sat((head - s)/3.2), .6);
  float hw = .36*nr.y*taper*(.62 + .8*noise2(vec2(s*1.7, uSeed)));
  // the ground either side: darkened, hairline breaks running off through it
  float band = (1. - smoothstep(hw + .1, hw + .8 + .7*noise2(g*1.6 + 4.), ae))*sat(taper*3.)*sat(nr.y*4.);
  float hair = (1. - smoothstep(.012, .075, breaks(g*2.3 + uSeed)))*band;
  float cover = max(band*.55, hair*.92);
  // the throat's light on its lips, and in the breaks nearest it
  float lip = exp(-max(ae - hw, 0.)*3.4)*sat(taper*3.)*sat(nr.y*4.)*sat(heat);
  vec3 add = vec3(1., .33, .05)*lip*(lum*3.6 + .05)*heat + heatGlow(heat*.55)*hair*exp(-max(ae - hw, 0.)*5.)*.6;
  // the point of the rip, while it runs
  add += vec3(7., 4., 1.5)*exp(-sq2((s - head)/.6) - sq2(nr.x/.26))*sat((uK.x - head)*2.);
  float in1 = smoothstep(0., .035, hw - ae);
  if (in1 > 0.){
    float vn = uK2.z, sg = vn < 0. ? -1. : 1.;
    float depth = (hw - e*sg)/max(abs(vn), .16)*.9, floorD = hw*3.3 + .18;
    float onFloor = smoothstep(-.07, .07, depth - floorD);
    float flow = fbm(vec2(s*1.6 - t*.3, e*7.) + uSeed), skin = smoothstep(.4, .68, flow + .42*(1. - sat(heat*1.5)));
    vec3 pool = heatGlow(heat*(1.12 - .78*skin));
    float up = sat((floorD - depth)/floorD);
    vec3 wall = heatGlow(heat*.85*exp(-up*3.))*(.45 + .9*noise2(vec2(s*9., depth*15.)));
    add = mix(add, mix(wall, pool, onFloor), in1); cover = mix(cover, 1., in1);
  }
  // (laid thin over ground that is itself alight: where the land keeps its own rift, that one shows)
  float lava = smoothstep(.5, 1.6, scn.r - 1.6*scn.b)*(1. - in1);
  return vec4(add*uK.w, 1. - cover*uK.w*(1. - .7*lava));
}`;

// The fire along it. After the eruption a low wall of flame stands in the fissure: in patches, each its own height,
// each tongue torn upward by noise and going from white at its root through orange to nothing, and the patches go
// out one by one as the heat goes. Black smoke gathers over it, lit from beneath by what still burns, and shears
// away as it climbs.
//   uK: length (m), how far along it is alight (m), fire (1 at the eruption .. 0 out), smoke (0..1)
//   uK2: half the box (m: across, up, along), seconds since the blow
export const WALL = /* glsl */ `${PYRO}${PUFF}${SKY_LIGHT}${PATH}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float lx = p.x*uK2.x, y = p.y*uK2.y + uK2.y, s = p.z*uK2.z + uK.x*.5, t = uK2.w;
  if (s > uK.y || s < -.3 || y < -.02) return;
  vec2 nr = faultNear(lx, s);
  float ae = abs(nr.x), F = uK.z;
  if (ae > 1.9 || nr.y <= 0.) return;
  float lit = smoothstep(0., 1.6, uK.y - s)*smoothstep(-.3, .5, s)*sqrt(nr.y);
  float stand = grain(vec3(s*.5, uSeed, t*.1)), part = grain(vec3(s*1.9 + 9., uSeed, t*.6));
  float alive = smoothstep(0., .2, stand - .8*(1. - F) + .12);
  float H = (.25 + 1.75*F*stand + .55*F*part)*alive*lit, fire = 0.;
  if (H > .03 && y < H*1.25){
    float yy = y/H, n = puff(vec3(nr.x*2.3, y*1.5 - t*4.4, s*1.5) + uSeed);
    float wid = (.14 + .3*nr.y)*(1. - .7*yy);
    fire = smoothstep(0., .4, 1. - ae/max(wid, .01) - yy*yy*.7 + (n - .42)*1.3)*smoothstep(1.2, .75, yy)*smoothstep(-.02, .08, y);
    em = heatGlow((1.32 - 1.*yy)*(.6 + .6*n)*(.5 + .5*F))*fire*2.4*(.35 + .65*F);
    ex = vec3(fire*.9);
  }
  float S = uK.w*lit;
  if (S > .01 && y > .2){
    float m = puff(vec3(nr.x*.85 + .3*y, y*.7 - t*1.15, s*.62) + uSeed*1.7);
    float smoke = smoothstep(0., .35, 1. - ae/(.35 + .5*y) + (m - .5)*1.35 - smoothstep(1.5, 3.2, y))*smoothstep(.2, .9, y)*S*(.35 + .9*stand);
    if (smoke > .003){
      vec3 light = SKY_COL*(.1 + .5*smoothstep(.4, 2.6, y))*(.35 + .65*smoothstep(.1, .6, m)) + heatGlow(.55)*F*alive*exp(-y*1.2)*.7;
      ex += vec3(smoke*2.6); sc = vec3(.09, .085, .08)*light*smoke*2.6;
    }
  }
}`;
