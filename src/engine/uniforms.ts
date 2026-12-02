// Uniform objects shared by every shader that needs them: one write per frame reaches all materials.
import { Color, DataTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType, Vector2, Vector3, Vector4 } from 'three';

/** Scene time in seconds (pauses with the simulation). */
export const uTime = { value: 0 };
/** Scene render resolution in pixels. */
export const uRes = { value: new Vector2(640, 360) };
/** Scene pixels a world unit covers one unit in front of the eye (a point sprite's size is this over its distance). */
export const uPx = { value: 700 };
/** World units of height the view shows at the knight. */
export const uViewH = { value: 9 };
/** The knight on screen: xy in 0..1, z = distance along the view direction. */
export const uHero = { value: new Vector4(0.5, 0.5, 100, 0) };

/** Where the world is blighted: xz = the centre, z = the radius inside which the blight is whole, w = where it ends (0 turns it off). */
export const uBlight = { value: new Vector4(0, 0, 0, 0) };

/**
 * The weather, for every shader that answers it: the sky, the air, the rain itself, and every surface the rain lands
 * on. Written once a frame by world/storm.ts.
 */
export const STORM = {
  /** how wet everything is, 0 dry .. 1 running with water */
  uWet: { value: 1 },
  /** how hard it is raining now, 0 .. 1.4 (it comes in squalls) */
  uRain: { value: 1 },
  /** xyz: the way the wind blows (unit, level); w: how hard, now (1 a steady blow, 2 a gust) */
  uWind: { value: new Vector4(0.82, 0, 0.57, 1) },
  /** how far the wind has carried the air since the start (metres, xz): what drifts, drifts by this */
  uDrift: { value: new Vector2() },
  /** the velocity rain falls with, m/s */
  uFall: { value: new Vector3(2.4, -9.5, 1.7) },
  /** lightning: rgb is its light now (0 between strokes); w says which stroke shows in the sky (0: none does) */
  uFlash: { value: new Vector4(0, 0, 0, 0) },
  /** the way to the stroke (unit) */
  uFlashDir: { value: new Vector3(0.35, 0.5, -0.79).normalize() },
  /** the way to the break in the cloud the key light comes through (unit) */
  uKeyDir: { value: new Vector3(-0.42, 0.5, -0.76).normalize() },
  /** the key's colour and strength as the air and the rain see it */
  uKeyCol: { value: new Color(0.03, 0.04, 0.064) },
  /** what the cloud glows with round that break */
  uSkyGlow: { value: new Color(0.3, 0.38, 0.6) },
  /** the colour of the air far off: what rain and distance make of everything */
  uFogCol: { value: new Color(0.0105, 0.0145, 0.023) },
  /** where the clouds are in their drift */
  uCloud: { value: new Vector2() },
};

/**
 * What a spell asks of the weather (the Tempest): rain coming down harder round a spot, and the light of a bolt it has
 * thrown there. The storm takes both in and lets them die away.
 */
export const SQUALL = { rain: 0, x: 0, z: 0, flash: 0, fx: 0, fz: 0 };

/**
 * The lens: what the eye is focused on and how wide it stands open. The depth-of-field pass reads it, and so does
 * every sprite that draws its own blur (a raindrop near the glass is a soft oval, not a hairline).
 */
export const LENS = {
  /** how far off the eye is focused, m */
  uFocus: { value: 6 },
  /** a point's blur: its radius as a share of the picture's height, per unit of |1/focus - 1/distance| */
  uApert: { value: 0.02 },
  /** the largest blur drawn, as a share of the picture's height */
  uMaxR: { value: 0.018 },
  /** how much narrower than tall a blurred point is (an anamorphic lens squeezes it: 0.5) */
  uSqueeze: { value: 0.56 },
};

/** Value noise shared by surface and effect shaders (same functions as Voidlight). */
export const GLSL_NOISE = /* glsl */ `
float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float fn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(fh(i),fh(i+vec2(1.,0.)),f.x), mix(fh(i+vec2(0.,1.)),fh(i+vec2(1.,1.)),f.x), f.y); }
float ffbm(vec2 p){ return fn(p)*.5 + fn(p*2.13+7.)*.3 + fn(p*4.7+19.)*.2; }
`;

/**
 * The same noise read from a picture of it: one sample where GLSL_NOISE works out four sines. The ground asks for noise
 * some fifty times a pixel and the air thirty times a step, so it is what they use. (It repeats every 256 cells, which
 * nothing here is wide enough to show.) Needs the tNoise uniform: `uNoise`.
 */
export const uNoise = { value: ((): DataTexture => {
  const n = 256, d = new Uint8Array(n * n);
  let s = 0x2f6e2b1;
  for (let i = 0; i < d.length; i++) { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d); s = Math.imul(s ^ (s >>> 12), 0x297a2d39); s ^= s >>> 15; d[i] = s & 255; }
  const t = new DataTexture(d, n, n, RedFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})() };
export const GLSL_NOISE_TEX = /* glsl */ `
uniform sampler2D tNoise;
float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float fn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return textureLod(tNoise, (i + f + .5)*.00390625, 0.).r; }
float ffbm(vec2 p){ return fn(p)*.5 + fn(p*2.13+7.)*.3 + fn(p*4.7+19.)*.2; }
`;

/**
 * The storm overhead, by the way one looks: a torn deck of cloud lit from a break in it, the nebula showing through
 * the rifts, lightning inside it, rain haze along the horizon, and under the horizon the gulf the land hangs over.
 * Whoever draws the sky uses it (the sky itself, the reflections in standing water, the light that metal catches).
 * Needs: uTime, uCloud, uKeyDir, uSkyGlow, uFogCol, uFlash, uFlashDir.
 */
export const GLSL_SKY = /* glsl */ `
uniform vec2 uCloud; uniform vec3 uKeyDir, uSkyGlow, uFogCol, uFlashDir; uniform vec4 uFlash;
float skH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float skN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(skH(i), skH(i + vec2(1., 0.)), f.x), mix(skH(i + vec2(0., 1.)), skH(i + vec2(1., 1.)), f.x), f.y); }
float skF(vec2 p, int n){ float a = .5, s = 0.; for (int i = 0; i < n; i++){ s += a*skN(p); p = mat2(1.62, 1.18, -1.18, 1.62)*p + vec2(13.1, 7.7); a *= .5; } return s; }
// gas a long way off: cold teal running into violet, a thread or two the colour of embers, and stars
vec3 skNebula(vec2 p){
  vec2 w = vec2(skF(p*1.15, 4), skF(p*1.15 + vec2(5.2, 1.3), 4)), q = p + (w - .5)*1.7;
  float n1 = skF(q*1.05, 5), n2 = skF(q*2.2 + 7.1 + n1*.8, 4), n3 = skF(q*.5 + 21., 3);
  float body = smoothstep(.44, .84, n1 + n3*.4 - .1);
  vec3 col = vec3(.0008, .0012, .003) + vec3(.0014, .003, .007)*n3;
  col += mix(vec3(.004, .011, .036), mix(vec3(.014, .11, .12), vec3(.1, .03, .19), smoothstep(.36, .66, n3 + (n2 - .5)*.3)), body)*body*.5;
  col += vec3(.03, .17, .18)*pow(clamp(n1*n2*2.5, 0., 1.), 4.)*.5 + vec3(.16, .045, .26)*pow(n2, 5.)*body*.5;
  float rdg = 1. - abs(skF(q*.8 + 31., 4)*2. - 1.);
  col += vec3(.62, .16, .035)*pow(rdg, 16.)*.2*smoothstep(.34, .62, skF(p*.45 + 44., 3));
  for (int L = 0; L < 2; L++){ float fl = float(L), sc = L == 0 ? 70. : 150.; vec2 g = p*sc + fl*37., id = floor(g), f = fract(g) - .5; float h = skH(id + fl*17.);
    if (h > .965){ vec2 o = vec2(skH(id + 1.3), skH(id + 2.7)) - .5; float d = length(f - o*.7), m = (h - .965)/.035;
      col += mix(vec3(.6, .76, 1.), vec3(1., .8, .62), skH(id + 5.))*(.3 + 3.*m*m*m)*(smoothstep(.16, .03, d) + smoothstep(.5, 0., d)*.04*m)*(.8 + .2*sin(uTime*(.5 + h*3.) + h*50.)); } }
  return col;
}
// the stroke itself, where the sky has one: a crooked thread from the cloud to the ground, and a branch that gives out
// on the way (uFlash.a: which stroke it is, and nothing when the light is all inside the cloud)
vec3 skBolt(vec3 rd){
  if (uFlash.a <= 0.) return vec3(0.);
  float seed = floor(uFlash.a), top = uFlashDir.y + .1, el = rd.y;
  if (el > top || el < -.03) return vec3(0.);
  float az = atan(rd.x, rd.z) - atan(uFlashDir.x, uFlashDir.z); az = mod(az + 3.14159265, 6.2831853) - 3.14159265;
  if (abs(az) > .6) return vec3(0.);
  float y = top - el, lv = length(rd.xz);
  float off = (skF(vec2(y*5.5, seed*3.7), 4) - .47)*.3*smoothstep(0., .25, y) + (skN(vec2(y*46., seed*1.3)) - .5)*.022;
  float d = abs(az - off)*lv, core = .0011/(d + .0011);
  float c = core*core*26. + .012/(d + .03);
  float y2 = y - (.1 + .12*skH(vec2(seed, 2.)));
  if (y2 > 0.){ float sd = skH(vec2(seed, 5.)) > .5 ? 1. : -1., off2 = off + sd*y2*(.45 + .5*skF(vec2(y2*9., seed), 3)), c2 = .0008/(abs(az - off2)*lv + .0008);
    c += c2*c2*10.*smoothstep(.24, 0., y2); }
  return uFlash.rgb*c*smoothstep(-.03, .02, el);
}
vec3 stormSky(vec3 rd){
  float up = rd.y, kd = max(dot(rd, uKeyDir), 0.), fd = max(dot(rd, uFlashDir), 0.);
  vec3 haze = uFogCol*(1. + .5*pow(kd, 3.)) + uFlash.rgb*(.05 + .22*pow(fd, 3.));
  if (up < 0.){
    // the gulf: the same gas far below, and the land's own mist pouring off its edges into it
    vec2 p = rd.xz/(.34 - up);
    vec3 c = skNebula(p*.9 + 3.3)*.75 + uFogCol*.5*skF(p*1.3 + uCloud*.2, 3)*smoothstep(-.8, 0., up);
    return mix(haze, c, smoothstep(0., -.3, up));
  }
  // the cloud deck, bent down to meet the horizon
  vec2 p = rd.xz/(up + .17), w = uCloud;
  float base = skF(p*.4 + w*.3, 5);
  vec2 warp = vec2(skF(p*.9 + w*.8 + 4., 3), skF(p*.9 - w*.6 + 9., 3)) - .5;
  float det = skF(p*1.6 + warp*1.4 + w*1.3, 5), mass = base*.66 + det*.44;
  // the break the light comes through
  float gap = smoothstep(.86, .99, kd);
  float dens = smoothstep(.36, .7, mass - gap*.3);
  // toward the light the cloud thins or thickens: its near side takes the glow, its far side is the dark of its own bulk
  vec2 lp = p + uKeyDir.xz*.3;
  float toward = skF(lp*.4 + w*.3, 4)*.66 + skF(lp*1.6 + warp*1.4 + w*1.3, 3)*.44;
  float lit = clamp(.5 + (mass - toward)*3., 0., 1.);
  vec3 cl = mix(vec3(.008, .011, .018), vec3(.034, .044, .066), lit*(1. - dens*.55))*(.7 + .6*det);
  cl += uSkyGlow*(pow(kd, 5.)*.1 + pow(kd, 28.)*.5)*(1.15 - dens)*(.5 + lit);
  vec3 c = cl;
  if (dens < .98){ vec3 neb = skNebula(p*.5 + 1.7)*(1. + 5.*gap) + uSkyGlow*gap*.55; c = mix(neb, cl, clamp(dens*1.5, 0., 1.)); }
  // lightning inside it: the stroke's own neighbourhood blazes, and the whole deck answers faintly
  c += uFlash.rgb*(pow(fd, 3.)*.9 + pow(fd, 22.)*3.4 + .12)*(.3 + dens)*(.45 + 1.1*det*det);
  return mix(haze, c, smoothstep(0., .16, up)) + skBolt(rd);
}
`;
