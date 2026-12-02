// Shader text for Faultline: the fissure as a mark on the ground (a throat seen in depth, something molten at the
// bottom of it), the light and low fire that stand along it, and the gouts it throws up where it breaks the surface.
// The mark and the fire know where the fissure runs from the same few numbers, which faultline.ts also reads (see
// `wander` there): a run that wanders either side of a straight line, and two forks that leave it near its far end.
import { PUFF, PYRO } from './skybreak-pyro';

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
  // (and wider the farther it has run: the whole rupture is a wedge that opens away from the blade)
  float hw = .3*nr.y*taper*(.62 + .8*noise2(vec2(s*1.7, uSeed)))*(1. + 1.1*sat(s/uK.x));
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

// What stands in it. While the rupture runs and for a while after, the light of what is molten below stands in the wet
// air over the throat: a low curtain of glare, taller toward the far end. It is given a little body of its own, so
// that looked at along its length (from where the blade went in) it comes to a limit instead of adding up to white,
// and looked at from the side it is still there. In it, a low fire: in patches, each its own height, each tongue torn
// upward by noise and going from white at its root through orange to nothing, and the patches go out one by one as
// the heat goes. Nothing here is smoke: what the rupture leaves is light.
//   uK: length (m), how far along it is alight (m), fire (1 at the eruption .. 0 out), glare (0..1)
//   uK2: half the box (m: across, up, along), seconds since the blow
export const WALL = /* glsl */ `${PYRO}${PUFF}${PATH}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float lx = p.x*uK2.x, y = p.y*uK2.y + uK2.y, s = p.z*uK2.z + uK.x*.5, t = uK2.w;
  if (s > uK.y || s < -.3 || y < -.02) return;
  vec2 nr = faultNear(lx, s);
  float ae = abs(nr.x), F = uK.z, along = sat(s/uK.x);
  if (ae > 1.9 || nr.y <= 0.) return;
  float lit = smoothstep(0., 1.6, uK.y - s)*smoothstep(-.3, .5, s)*sqrt(nr.y);
  float wide = .22 + .3*along + .16*y, tall = (.45 + 1.5*along)*(.35 + .65*uK.w);
  float glare = exp(-ae*ae/(wide*wide) - y/tall)*uK.w*lit*(.7 + .6*grain(vec3(s*.8, y*1.3 - t*1.6, uSeed)));
  if (glare > .004){ em = vec3(2.6, .72, .1)*glare; ex = vec3(glare*.55); }
  float stand = grain(vec3(s*.5, uSeed, t*.1)), part = grain(vec3(s*1.9 + 9., uSeed, t*.6));
  float alive = smoothstep(0., .2, stand - .8*(1. - F) + .12);
  float H = (.25 + 1.5*F*stand + .5*F*part)*(.7 + .7*along)*alive*lit;
  if (H > .03 && y < H*1.25){
    float yy = y/H, n = puff(vec3(nr.x*2.3, y*1.5 - t*4.4, s*1.5) + uSeed);
    float wid = (.14 + .3*nr.y)*(1. - .7*yy);
    float fire = smoothstep(0., .4, 1. - ae/max(wid, .01) - yy*yy*.7 + (n - .42)*1.3)*smoothstep(1.2, .75, yy)*smoothstep(-.02, .08, y);
    em += heatGlow((1.32 - 1.*yy)*(.6 + .6*n)*(.5 + .5*F))*fire*2.4*(.35 + .65*F);
    ex += vec3(fire*.9);
  }
}`;

// A gout: where the rupture breaks the surface it throws what is molten under it straight up, in a fan that opens
// across the line of the tear and hardly along it. So from where the blade went in each one is a sheet facing the
// eye, as broad as it is tall, and from the side a row of them is a fence of fire. It is made of jets: each keeps to
// its own bearing out of the root (they are the ridges of a noise read round the root, so there is dark between
// them), whole and near white where they leave the ground, torn into drops and gone to orange toward the head.
// It is thrown, not burning: its head climbs in a few frames, and then it dies from the root upward and is gone.
//   uK: how high it is thrown (m), how far up its head has got (0..1), how far up it has died from the root (0..1), heat (1.6 white)
//   uK2: half the box (m: across, up, along), brightness
export const GOUT = /* glsl */ `${PYRO}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 w = p*uK2.xyz; w.y += uK2.y;
  float y = w.y/uK.x;
  if (y < 0. || y > uK.y + .1) return;
  float open = .12 + .88*pow(y, .75);
  vec2 q = vec2(w.x/(uK2.x*open), w.z/(uK2.z*(.4 + .6*y)));
  float rr = dot(q, q);
  if (rr > 1.) return;
  float deep = w.y + .22*uK.x, bearing = atan(w.x, deep), up = length(vec2(w.x, deep))/uK.x;
  float a = grain(vec3(bearing*5.5 + uSeed, up*1.3 - uAge*3.2, w.z*.9 + uSeed));
  float jet = pow(1. - abs(2.*a - 1.), 3.);
  float torn = grain(vec3(bearing*17. - uSeed, up*6.5 - uAge*10., w.z*3.1));
  float head = smoothstep(uK.y + .1, uK.y - .3, y), root = smoothstep(uK.z - .15, uK.z + .2, y);
  float dens = smoothstep(.25 + .47*y, .82, jet + .34*(torn - .5)*(.4 + y) + .3*(1. - y)*(1. - rr))*(1. - rr)*head*root;
  if (dens <= .002) return;
  float temp = uK.w*(.95 - .62*y + .2*jet - .2*rr);
  // (it has body enough that looking through several of them, one behind another, comes to a limit and not to white)
  em = heatGlow(temp)*dens*uK2.w;
  ex = vec3(dens*1.3);
}`;
