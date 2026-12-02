// Shader text for Maelstrom: the funnel itself, the spray it turns out over the wet ground, and the ring it leaves
// when it bursts. The funnel is its own kind of volume: a tornado is a wall round an empty core, so the march is not
// spent evenly through its box but strides over the empty air and treads finely only where the wall is.
//
// It is seen from behind whoever threw it, at night, over ground that glows teal: so it is a body and not a veil. A
// thick pale wall, the white of a storm lit from inside, shut to the eye within a stride; dark bands of what it has
// torn up wound round it like the stripes of a pole, which is what says at a glance that it turns and which way;
// pieces of the ground riding its skin faster than the bands; and its top spread wide and torn against the sky.
import { FX_PARS, NOISE3 } from '../vfx/shared-glsl';

/** The funnel's box (metres): half its width, half its height, and how far under the ground its floor lies. */
export const BOX = { half: 8, tall: 6, sunk: 0.3 };
/** How tall it stands once it has grown (m): well over the head of the tallest thing it will lift. */
export const TALL = 10.5;

/** The light its dark bands are seen by: a cold key from over the camera's left shoulder, and the little the night gives back. */
const LIGHT = /* glsl */ `
const vec3 KEY = vec3(-.18, .848, .498); const vec2 KEYXZ = vec2(-.34, .94);
const vec3 KEYC = vec3(.47, .52, .6), AMB = vec3(.03, .04, .06);
`;

/**
 * The funnel. uK: height it stands to (m), girth, how far it has turned (radians), how much of it is there (0..1).
 * uK2: how far its top leans (x, z, metres), and how hard the light inside it is blazing (0: as it walks; 1: the
 * instant it bursts). uCa: the light inside it. uCb: the colour of its dark bands and of what rides it.
 * uWear: fire in its lower third, veins of light in the bands. uForm: radius of its foot, how far it has come apart
 * (0..1), how far what it carries has climbed.
 */
export const CYCLONE = /* glsl */ `${FX_PARS}${NOISE3}${LIGHT}
uniform vec4 uWear, uForm;
mat2 turn(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// where the funnel's middle is at a height: leaned downwind and sheared off at the top, writhing, kinked over its foot
vec2 axis(float y){
  float u = y/${TALL.toFixed(1)};
  vec2 c = uK2.xy*u*u*(1. + .6*smoothstep(.7, 1.05, y/uK.x));
  c += vec2(sin(y*.5 + uTime*1.7 + uSeed), cos(y*.41 - uTime*1.3 + uSeed*1.7))*(.03 + .05*y);
  c += vec2(sin(uTime*3.1 + y*2.6), cos(uTime*2.7 - y*2.2))*.2*exp(-sq((y - 1.)/.8));
  return c;
}
// a trunk as wide as a man is tall where the creatures hang in it, opened out into a bowl over their heads
float girth(float y){ return (uForm.x + .16*y + .012*y*y + 1.5*sq(smoothstep(.6, 1.05, y/uK.x)))*uK.y; }
float wallOf(float y){ return (.26 + .045*y)*(1. + 2.4*uForm.y); }
float gG, gS, gIn, gBand;
// How much of the wall is at a point. Its skin is thin and streaked, long the way the wind goes, and behind the skin
// it is solid: so the eye gets deeper where a streak is thin, and it is deeper in that the light is (gIn). Two dark
// bands are wound up it as a screw is, so that turning carries them up the trunk, and where a band lies the skin is
// thick with it (gBand). All of it goes round together.
float body(vec3 p, float a, float r, float R, float w){
  float th = a + uK.z*.6, k = 1.5 + .25*R, k2 = 1.3 + .55*R;
  float g = grain(vec3(cos(th)*k, p.y*.5 - uForm.z*.6, sin(th)*k) + uSeed); gG = g;
  float s = grain(vec3(cos(th)*k2, p.y*3. - uForm.z*2., sin(th)*k2) - uSeed); gS = s;
  gBand = smoothstep(.02, .55, sin(2.*th - p.y*2.6 + 1.5*(g - .5)) + 1.3*(s - .5) - .1)*(.72 + .28*smoothstep(.3, .6, g));
  // its top is torn: higher on one side than the other, and the tear goes round with the wall
  float crown = uK.x - 1. - 1.2*sin(th + 1.3) - .6*sin(2.*th + uSeed);
  float top = smoothstep(crown, crown - 3., p.y + 1.4*(g - .5));
  float torn = .2 + .95*uForm.y + .9*(1. - top);
  float prof = exp(-sq((r - R - .4*w*(g - .5))/w)); gIn = smoothstep(.3, .92, prof);
  float skin = smoothstep(.06, .6, prof - torn*(1. - g));
  return skin*mix(gIn + (.25 + 1.2*s)*(1. - gIn), 1.7, gBand)*top*smoothstep(-.12, .2, p.y);
}
// What rides its skin: clods and stones, one to a cell of the wall or none, going round faster than the bands and
// climbing; each drawn out along the way it is going, as the eye sees anything that quick. Seven cells round, so
// that the seam where the angle wraps falls between two of them.
float chunk(vec3 p, float a, float r, float R, float w){
  vec2 q = vec2((a + uK.z*1.05)*1.1140846, (p.y - uForm.z*1.1)*.62), id = floor(q); id.x = mod(id.x, 7.);
  float h = lattice(vec3(id, 7. + floor(uSeed)));
  if (h < .42) return 0.;
  vec2 c = .5 + (vec2(fract(h*13.7), fract(h*71.3)) - .5)*vec2(.2, .5);
  float size = .1 + .1*fract(h*37.1);
  vec3 d = vec3((fract(q) - c)*vec2(r*.8975979*.3, 1.6129*1.3), (r - R - w*(.5 + .8*fract(h*5.3)))*.6);
  return smoothstep(size, size*.55, length(d))*(1. - uForm.y)*step(.6, p.y);
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 bo = (uInv*vec4(planeAt(uv), 1.)).xyz, bd = (uInv*vec4(uCamFwd, 0.)).xyz;
  bd = mix(bd, vec3(1e-5), lessThan(abs(bd), vec3(1e-5)));
  vec3 ia = 1./bd, t0 = (-1. - bo)*ia, t1 = (1. - bo)*ia, lo = min(t0, t1), hi = max(t0, t1);
  float tn = max(max(max(lo.x, lo.y), lo.z), 0.), tf = min(min(min(hi.x, hi.y), hi.z), viewZ(uv));
  if (tf <= tn || uK.w <= .003) discard;
  // metres from the foot, the ground at y = 0
  const vec3 S = vec3(${BOX.half.toFixed(2)}, ${BOX.tall.toFixed(2)}, ${BOX.half.toFixed(2)});
  vec3 ro = bo*S + vec3(0., ${(BOX.tall - BOX.sunk).toFixed(2)}, 0.), rd = bd*S;
  vec2 eye = normalize(rd.xz + 1e-5);
  float j = fract(texture2D(tBlue, gl_FragCoord.xy/64.).r + .61803399*float(uFrame));
  float t = tn + j*.3, T = 1., was = 0.; vec3 L = vec3(0.); bool out0 = true;
  // the light inside is never quite steady
  float blaze = (.9 + .1*sin(uTime*19.)*sin(uTime*7.3 + 1.))*(1. + 3.*uK2.z);
  for (int i = 0; i < 64; i++){
    if (t >= tf || T < .02) break;
    vec3 p = ro + rd*t;
    float smin = .1 + .012*max(p.y, 0.);
    // above its top there is nothing: come down to it in one stride, or stop
    if (p.y > uK.x + .8){ if (rd.y >= 0.) break; t += max((p.y - uK.x - .8)/-rd.y, smin); continue; }
    vec2 rel = p.xz - axis(p.y); float r = length(rel), R = girth(p.y), w = wallOf(p.y), r0 = length(p.xz);
    float dw = abs(r - R) - 1.4*w, d = min(dw, max(p.y - 1.6, r0 - 5.4));
    if (d > 0.){ t += max(d*.6, smin); out0 = true; was = 0.; continue; }
    j = fract(j + .618034);
    // a stride lands wherever it lands: step back a random part of a step, or every ray would start the wall on the same shells
    if (out0){ out0 = false; t -= j*smin; p = ro + rd*t; rel = p.xz - axis(p.y); r = length(rel); R = girth(p.y); w = wallOf(p.y); r0 = length(p.xz); dw = abs(r - R) - 1.4*w; }
    // and tread finer where the wall is thick, so that it is entered over many steps and not one; coarser again
    // behind what has already hidden most of what is there, and through the spray, which has no edges to keep
    float ds = min((dw > 0. ? .34 : smin)*(.8 + .4*j)/(1. + 1.7*was)*(1. + 1.6*(1. - T)), tf - t);
    // (no more than a veil where it stands close to the eye, so that it never shuts the picture)
    float near = smoothstep(.8, 2.5, t)*mix(.14, 1., smoothstep(3., 8., t)), dn = 0., ck = 0., g = .5, st = .5, in0 = 0., band = 0.;
    if (dw <= 0.){ float a = atan(rel.y, rel.x); dn = body(p, a, r, R, w); g = gG; st = gS; in0 = gIn; band = gBand; ck = chunk(p, a, r, R, w); }
    was = max(dn, ck);
    if (was > .004){
      float u = p.y/max(uK.x, 1.); vec2 e = rel/max(r, .001);
      // the skin is grey cloud under the night's own light. The light inside is strongest a third of the way up and
      // gets out best straight toward the eye: so the trunk is bright down its middle wherever the skin is thin,
      // dim at its edges and its top, and is round and not flat
      float heart = exp(-sq((p.y - .3*uK.x)/(.55*uK.x)))*blaze, face = abs(dot(e, eye));
      float side = smoothstep(-.8, .55, dot(e, KEYXZ));
      float fl = uWear.x*smoothstep(.62*uK.x, .04*uK.x, p.y)*sat(1.8*g - .5);
      vec3 pale = uCa*((.008 + .02*side)*(.5 + st) + (.06 + .5*heart)*(.05 + .95*face*face*face)*(.4 + 1.2*st*st)*(.35 + .65*in0));
      vec3 dark = uCb*(AMB*1.6 + KEYC*(.04 + side*(.1 + .4*st)));
      // and it gets out round the edge of every band
      vec3 lit = mix(pale, dark, band) + uCa*.05*heart*face*in0*sq(1. - abs(2.*band - 1.));
      // fire, where the ground was burning; veins of light, where the ground gave it something that shines
      vec3 em = (vec3(3.2, .6, .06)*fl + vec3(2.6, 1.7, .55)*fl*fl*fl)*1.25*dn + uCa*uWear.y*sq(sat(2.4*g - 1.))*1.3*dn*(1. - .5*u);
      lit = mix(lit, uCb*(AMB*.6 + KEYC*(.03 + .12*side)), ck);
      float al = 1. - exp(-max(dn*mix(6.5, 4.5, u)*(1. - .5*fl), ck*14.)*uK.w*near*ds);
      L += T*(lit*al + em*uK.w*near*ds); T *= 1. - al;
    }
    // the spray it throws out over the wet ground round its foot: low, white where the light at the foot reaches it
    if (p.y < 1.6 && r0 < 5.4){
      float sk = grain(vec3(turn(uK.z*.5 + r0*.55)*p.xz*.8, p.y*1.8 - uTime*.9).xzy + uSeed);
      float sp = exp(-p.y*1.5)*smoothstep(5.4, 1.2, r0)*smoothstep(-.1, .15, p.y)*smoothstep(.3, .74, sk)*(1. - uForm.y);
      float al = 1. - exp(-sp*2.4*uK.w*near*ds);
      L += T*uCa*(.035 + .3*exp(-r0*.36))*blaze*al; T *= 1. - al;
    }
    t += ds;
  }
  gl_FragColor = vec4(L, T);
}`;

/**
 * The ground under it: its shadow, the spray it draws round in arms, and the air over the stones turned a little with
 * it. uK: how far it has turned, how much of it is there, how far it drags what is seen through it, the glow at its
 * foot. uCa: its light.
 */
export const SKIRT = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scene){
  float r = length(q.xz); if (r > 1.) return vec4(0., 0., 0., 1.);
  float k = uK.y, edge = smoothstep(1., .55, r), ang = atan(q.z, q.x);
  float sp = ang + uK.x*.6 + log(r + .06)*2.3;
  float n = fbm(vec2(cos(sp), sin(sp))*(1.2 + r*3.4) + vec2(uSeed, -uTime*.5));
  float arms = .5 + .5*sin(sp*3. + n*5.);
  float spray = edge*smoothstep(.3, .78, n*.75 + arms*.4)*(.3 + .7*exp(-r*r*3.2))*k;
  float shadow = sat(exp(-r*r*9.)*.75*k + spray*.2);
  vec2 tg = vec2(q.z, -q.x)/max(r, .05);
  vec2 off = vec2(dot(vec3(tg.x, 0., tg.y), uCamRight), dot(vec3(tg.x, 0., tg.y), uCamUp))/uFrustum*uK.z*edge*exp(-r*r*2.4)*(.5 + n)*k;
  vec3 bent = texture2D(tScene, gl_FragCoord.xy/uRes + off).rgb;
  float wgt = sat(edge*3.)*sat(k*4.), keep = (1. - shadow)*(1. - spray*.4);
  vec3 col = bent*wgt*keep + uCa*spray*(.04 + .15*exp(-r*r*4.)) + uCa*exp(-r*r*14.)*uK.w*k*.2;
  return vec4(col, (1. - wgt)*keep);
}`;

/**
 * What is left when it bursts: a ring of its spray rolling out over the ground. uK: the ring's radius (m), how thick it
 * is (m), how dense, how much of the funnel's light is still in it. uK2: half the box's width and height (m). uCa: the
 * funnel's light. uCb: the colour of the spray.
 */
export const RING = /* glsl */ `${LIGHT}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = sc = ex = vec3(0.);
  vec3 m = vec3(p.x*uK2.x, (p.y + 1.)*uK2.y, p.z*uK2.x);
  float r = length(m.xz); vec2 dir = m.xz/max(r, .01);
  // no burst goes out as a clean circle: some of it runs ahead and some hangs back
  float lag = grain(vec3(dir*1.7, uSeed)) - .5, tube = uK.y*(1. + .7*lag), R = uK.x*(1. + .5*lag);
  float d = length(vec2(r - R, (m.y - tube*.6)*.85));
  if (d > tube*1.8 || uK.z <= 0.) return;
  // it rolls: the noise is carried out with the ring and over its top
  float b = billow(vec3(m.x - dir.x*uAge*2.2, m.y*1.2 - uAge*.9, m.z - dir.y*uAge*2.2)*.95 + uSeed);
  float dn = smoothstep(.04, .55, exp(-sq(d/tube)) - 1.05*(1. - b))*uK.z*smoothstep(-.05, .25, m.y);
  if (dn <= 0.) return;
  float side = smoothstep(-.8, .55, dot(dir, KEYXZ)), up = smoothstep(-.6, 1., (m.y - tube*.6)/tube);
  ex = vec3(dn*1.5);
  sc = (uCb*(AMB + KEYC*mix(.22, 1., side)*mix(.3, 1., up)*(.6 + .8*b)) + uCb*uCa*uK.w*.5)*ex;
  em = uCa*uK.w*exp(-sq((r - R - tube*.4)/(tube*.5)))*sq(b)*1.1*dn;
}`;
