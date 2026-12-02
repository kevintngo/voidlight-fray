// Shader text for Maelstrom: the funnel itself, the turning dust it drags over the ground, and the ring it leaves
// when it bursts. The funnel is its own kind of volume: a tornado is a thin wall round an empty core, so the march is
// not spent evenly through its box but strides over the empty air and treads finely only where the wall is.
import { FX_PARS, NOISE3 } from '../vfx/shared-glsl';

/** The funnel's box (metres): half its width, half its height, and how far under the ground its floor lies. */
export const BOX = { half: 7, tall: 5.5, sunk: 0.3 };

/** The light the dust is seen by: a cold key from over the camera's left shoulder, and the little the night gives back. */
const LIGHT = /* glsl */ `
const vec3 KEY = vec3(-.18, .848, .498); const vec2 KEYXZ = vec2(-.34, .94);
const vec3 KEYC = vec3(.47, .52, .6), AMB = vec3(.03, .04, .06);
`;

/**
 * The funnel. uK: height it stands to (m), girth, how far it has turned (radians), how much of it is there (0..1).
 * uK2: how far its top leans (x, z, metres). uCa: the light it carries (its ribbons, the bright band of what it has
 * torn up, its glitter). uCb: the colour of its dust. uWear: fire in its lower third, glitter, the band, the ribbons.
 * uForm: radius of its foot, how far it has come apart (0..1), how far its dust has climbed, unused.
 */
export const CYCLONE = /* glsl */ `${FX_PARS}${NOISE3}${LIGHT}
uniform vec4 uWear, uForm;
mat2 turn(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// where the funnel's middle is at a height: leaned downwind and sheared off at the top, writhing, kinked over its foot
vec2 axis(float y){
  float u = y/9.5;
  vec2 c = uK2.xy*u*u*(1. + 1.1*smoothstep(.7, 1.05, y/uK.x));
  c += vec2(sin(y*.62 + uTime*2.1 + uSeed), cos(y*.5 - uTime*1.6 + uSeed*1.7))*(.03 + .07*y);
  c += vec2(sin(uTime*3.4 + y*2.6), cos(uTime*2.9 - y*2.2))*.3*exp(-sq((y - 1.)/.8));
  return c;
}
float girth(float y){ return (uForm.x + .1*y + .016*y*y + 1.1*sq(smoothstep(.68, 1.05, y/uK.x)))*uK.y; }
float wallOf(float y){ return (.17 + .062*y)*(1. + 3.2*uForm.y); }
float gB;
// how much dust is at a point. The noise is laid round the wall and not through it: long the way the wind goes,
// thin the way it climbs, so the wall is banded as a real one is; it is carried round faster where the funnel is
// narrow, which winds the bands into a helix, and the wall is eaten away where the noise is thin.
float dust(vec3 p, vec2 rel, float r, float R, float w, bool fine){
  float th = atan(rel.y, rel.x) + uK.z*1.6/(.7 + .45*R), k = 1.15 + .35*r;
  vec3 n = vec3(cos(th)*k, p.y*mix(.95, .45, uForm.y) - uForm.z, sin(th)*k);
  // the finer grain is kept to the lower funnel, where the steps are short enough to see it
  float u = sat(p.y/9.5), f2 = .3*(1. - .8*u);
  float b = fine ? (1. - f2)*grain(n) + f2*grain(n*2.03 + 4.7) : grain(n);
  b = sat(.5 + (b - .5)*mix(2.15, 1.6, u)); gB = b;
  float carve = 1. + .4*uForm.y;
  // its top is torn: higher on one side than the other, and the tear goes round with the wall
  float crown = uK.x - 1.1 - 1.3*sin(th + 1.3) - .7*sin(2.*th + uSeed);
  float top = smoothstep(crown, crown - 3.6, p.y + 1.2*(b - .5)); top *= top;
  return smoothstep(.02, .52, exp(-sq((r - R)/w)) - carve*(1. - b))*top*smoothstep(-.12, .18, p.y);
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
  float j = fract(texture2D(tBlue, gl_FragCoord.xy/64.).r + .61803399*float(uFrame));
  float t = tn + j*.3, T = 1., was = 0.; vec3 L = vec3(0.); bool out0 = true;
  for (int i = 0; i < 64; i++){
    if (t >= tf || T < .02) break;
    vec3 p = ro + rd*t;
    float smin = .09 + .011*max(p.y, 0.);
    // above its top there is nothing: come down to it in one stride
    if (p.y > uK.x + .8 && rd.y < 0.){ t += max((p.y - uK.x - .8)/-rd.y, smin); continue; }
    vec2 rel = p.xz - axis(p.y); float r = length(rel), R = girth(p.y), w = wallOf(p.y);
    float dw = abs(r - R) - 1.3*w, d = min(dw, max(p.y - 1.3, length(p.xz) - 3.4));
    if (d > 0.){ t += max(d*.6, smin); out0 = true; was = 0.; continue; }
    j = fract(j + .618034);
    // a stride lands wherever it lands: step back a random part of a step, or every ray would start the wall on the same shells
    if (out0){ out0 = false; t -= j*smin; p = ro + rd*t; rel = p.xz - axis(p.y); r = length(rel); R = girth(p.y); w = wallOf(p.y); dw = abs(r - R) - 1.3*w; }
    // and tread finer where the dust is thick, so that a dense wall is entered over many steps and not one; coarser
    // again behind what has already hidden most of what is there
    float ds = min((dw > 0. ? .2 : smin)*(.8 + .4*j)/(1. + 1.7*was)*(1. + 1.6*(1. - T)), tf - t);
    float dn = dust(p, rel, r, R, w, true), b = gB; was = dn;
    // the low skirt of dust it turns out over the ground round its foot
    if (p.y < 1.3){
      float r0 = length(p.xz);
      float sk = grain(vec3(turn(uK.z*.8 + r0*.8)*p.xz*1.15, p.y*2.2 - uTime*.8).xzy + uSeed);
      dn = max(dn, .42*exp(-p.y*2.)*smoothstep(3.4, .7, r0)*smoothstep(-.1, .15, p.y)*smoothstep(.38, .8, sk)*(1. - uForm.y));
    }
    if (dn > .004){
      float u = p.y/max(uK.x, 1.);
      // one look toward the light says whether a lump stands in the way; the far side of the funnel is in its own shadow
      vec3 pl = p + KEY*(.3 + .5*w); vec2 rl = pl.xz - axis(pl.y);
      float dl = dust(pl, rl, length(rl), girth(pl.y), wallOf(pl.y), false);
      float side = smoothstep(-.8, .55, dot(rel/max(r, .001), KEYXZ));
      float shade = exp(-dl*3.4)*mix(.07, 1., side);
      float fl = uWear.x*smoothstep(.62*uK.x, .04*uK.x, p.y)*sat(1.8*b - .5);
      vec3 lit = uCb*mix(.72, 1.08, u)*(AMB + KEYC*shade*(.7 + .6*b)) + uCb*uCa*(.22 + 1.5*uWear.x)*exp(-p.y*mix(.5, .26, uWear.x)) + uCa*.03*exp(-p.y*.8);
      float sig = mix(6.4, 4.4, u)*(1. - .55*fl)*uK.w;
      // what it has torn up rides low in it, the brightest of it in flecks; fire, where the ground was burning
      vec3 em = uCa*uWear.z*exp(-sq((p.y - 1.)/1.2))*(.12 + 1.5*b*b*b)*dn;
      em += (vec3(3.2, .6, .06)*fl + vec3(2.6, 1.7, .55)*fl*fl*fl)*1.25*dn;
      // and where the ground gave it something that shines, veins of that light are wound through the wall
      em += uCa*uWear.y*sq(sat(2.4*b - 1.))*1.3*dn*(1. - .5*u);
      // the ribbons: five streaks of light wound up the wall faster than the dust turns
      float ang = atan(rel.y, rel.x), ph = ang + uK.z*2.7, hel = 5.*ph + p.y*2.7 + uSeed;
      float arc = atan(sin(hel), cos(hel))/5.*r;
      float rib = exp(-sq(arc/(.024 + .005*p.y)))*exp(-sq((r - R*1.03)/(.09 + .3*w)));
      rib *= smoothstep(.3, .7, grain(vec3(cos(ph)*1.3, p.y*.5 - uTime*2.6, sin(ph)*1.3) + uSeed))*smoothstep(uK.x - .5, uK.x - 3., p.y);
      em += (uCa*1.4 + vec3(.1))*rib*uWear.w*3.*smoothstep(0., .5, p.y);
      float al = 1. - exp(-dn*sig*ds);
      L += T*(lit*al + em*uK.w*ds); T *= 1. - al;
    }
    t += ds;
  }
  gl_FragColor = vec4(L, T);
}`;

/**
 * The ground under it: its shadow, the dust it draws round in arms, and the air over the stones turned a little with
 * it. uK: how far it has turned, how much of it is there, how far it drags what is seen through it, the glow at its
 * foot. uCa, uCb: its light and its dust.
 */
export const SKIRT = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scene){
  float r = length(q.xz); if (r > 1.) return vec4(0., 0., 0., 1.);
  float k = uK.y, edge = smoothstep(1., .55, r), ang = atan(q.z, q.x);
  float sp = ang + uK.x*.9 + log(r + .06)*2.3;
  float n = fbm(vec2(cos(sp), sin(sp))*(1.2 + r*3.4) + vec2(uSeed, -uTime*.5));
  float arms = .5 + .5*sin(sp*3. + n*5.);
  float dust = edge*smoothstep(.3, .78, n*.75 + arms*.4)*(.3 + .7*exp(-r*r*3.2))*k;
  float shadow = sat(exp(-r*r*8.)*.8*k + dust*.25);
  vec2 tg = vec2(q.z, -q.x)/max(r, .05);
  vec2 off = vec2(dot(vec3(tg.x, 0., tg.y), uCamRight), dot(vec3(tg.x, 0., tg.y), uCamUp))/uFrustum*uK.z*edge*exp(-r*r*2.4)*(.5 + n)*k;
  vec3 bent = texture2D(tScene, gl_FragCoord.xy/uRes + off).rgb;
  float wgt = sat(edge*3.)*sat(k*4.), keep = (1. - shadow)*(1. - dust*.5);
  vec3 col = bent*wgt*keep + uCb*dust*.11 + uCb*uCa*dust*.2*exp(-r*r*5.) + uCa*exp(-r*r*16.)*uK.w*k*.3;
  return vec4(col, (1. - wgt)*keep);
}`;

/**
 * What is left when it bursts: a ring of its dust rolling out over the ground. uK: the ring's radius (m), how thick it
 * is (m), how dense, how much of the funnel's light is still in it. uK2: half the box's width and height (m).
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
  sc = (uCb*(AMB + KEYC*mix(.22, 1., side)*mix(.3, 1., up)*(.6 + .8*b)) + uCb*uCa*uK.w*.4)*ex;
  em = uCa*uK.w*exp(-sq((r - R - tube*.4)/(tube*.5)))*sq(b)*1.6*dn;
}`;

