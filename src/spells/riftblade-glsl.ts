// Shader text for Riftblade: the cut that hangs in the air and the rift it opens, the tear the hero steps through and
// the light left along it, what is left standing where they were, the line each cut leaves in the ground, the glint
// on the steel, and the dark that comes over everything while the cuts wait.
//   vfx_animated/05 rapid combo slash flurry  -> the crescent: a razor outer edge, a belly of brushed wake behind it
//                                                that spirals in toward where the swing began
//   vfx_palette/01 arcane slash arc           -> its frame: every point of the sheet is "how far along the swing, how
//                                                far in from the edge", and the colour runs tip to tail on that
//   vfx_palette/03 arcane blink teleport      -> the ribbon drawn where it is seen (ends carried to the picture, one
//                                                profile on the distance to the line), here turned inside out: a
//                                                slit of nothing with the scene pulled into it
// The studies loop; here every one of these is an event with its own clock, and the crescent has two: the swing that
// drew it, and the moment the blade is put away and it lands.
import { FX_PARS, NOISE2 } from '../vfx/shared-glsl';

// The crescent is a flat sheet, so it is not marched: the view ray is met with the sheet's plane (three of them, a
// hand apart, so it has a little depth and can come apart when it lands) and the pattern is read off where it crosses.
// The box's own y is the plane's normal; its z runs from the hero's shoulder out through the middle of the arc.
// Through the mark, in the same plane, runs the rift: a hair of dark with a lit lip that opens and hums while the cuts
// wait, and is torn wide, white, the length of the box when they land. It wanders, forks and lies a little off the
// chord, each its own way: a tear, not a ruled line.
//   uK:  radius of the cut (m), half the angle it sweeps, the way it sweeps (+1 / -1), half the side of the box (m)
//   uK2: seconds since it landed (negative: not yet; -2: it never will, and has no rift), how near the landing is (0..1: the rift opens, the edge hums) and, once landed, how white it still is (1..0), how much of it is left (0..1), how far it has drifted open (m)
//   uCa: the blade's colour.  uCb: the colour its wake cools to
export const CUT = /* glsl */ `${FX_PARS}${NOISE2}
float sq(float x){ return x*x; }
// a line that goes by corners, as torn cloth does: straight between one chance height and the next
float zig(float x, float s){ float i = floor(x); return mix(hash(vec2(i, s)), hash(vec2(i + 1., s)), x - i) - .5; }
const float SWING = .05;                                              // seconds the blade takes round the arc
// one sheet: w is the point in its plane (m), lay is where the sheet lies among the three (-1, 0, 1)
vec4 sheet(vec2 w, float lay){
  float R = uK.x, A = uK.y, dir = uK.z, td = uK2.x, landed = step(0., td), ten = uK2.y*(1. - landed);
  float r = length(w), ang = atan(w.x, w.y)*dir;
  // the swing: the blade's place along the arc, whipped out and slowing
  float sw = clamp(uAge/SWING, 0., 1.); sw = 1. - pow(1. - sw, 2.6);
  float head = -A + 2.*A*sw, u = (head - ang)/(2.*A);                // 0 at the blade, 1 where the swing began
  if (u < 0. || u > 1.) return vec4(0.);
  float hang = max(uAge - SWING, 0.), flash = landed*max(uK2.y, .14*exp(-td*9.)), gone = landed*smoothstep(.05, .85, td);
  // landed, the arc jumps outward off what it cut and its sheets part
  float rOut = R*(1. - .11*pow(u, .85)) + uK2.w + landed*.5*(1. - exp(-td*10.))*(1. + .35*lay);
  float belly = pow(u, .42)*pow(1. - u, .9)*2.05;
  float wide = (.42 + .17*R)*belly*(1. + 1.4*gone) + 1e-3;
  float v = (rOut - r)/wide;
  if (v > 2.2 || v*wide < -.9) return vec4(0.);
  float headF = smoothstep(0., .035, u), tailF = 1. - smoothstep(.58, 1., u), inArc = headF*tailF;
  // the grain of the wake lies along the swing: long streaks, and hair-fine ones over them
  float along = ang*R;
  float streak = noise2(vec2(along*1.7 + uSeed, v*7.5 + uSeed*3. + lay*2.1 - hang*.6));
  float hair = noise2(vec2(along*3.6 - hang*1.3 + uSeed*5., r*19. + lay*9.));
  float fibre = smoothstep(.18, .8, streak*.66 + hair*.34);
  float vp = max(v, 0.);
  float cut = smoothstep(-.03, .012, rOut - r);
  float feather = exp(-vp*(1.5 + 2.4*(1. - streak)))*(1. - smoothstep(.45, 1.5, vp - (streak - .5)*.6));
  // hanging, the wake thins to what the edge still holds (and fills again as the landing nears); landed, it breaks
  // into pieces from the inside out
  float thin = mix(1., .42, smoothstep(0., .4, hang))*(1. + .9*ten)*(1. - landed*.55*smoothstep(0., .2, td));
  float rag = smoothstep(.1 + .4*vp + .25*u + .2*smoothstep(.1, .6, hang) + 1.1*gone, .88, streak*.7 + hair*.3);
  float wake = cut*feather*inArc*mix(.55 + .45*fibre, rag, smoothstep(.05, .55, vp))*thin*(1. - gone*gone);
  // the edge: thin as the blade, brightest where the blade is; waiting, it hums
  float d = r - rOut, live = headF*(1. - smoothstep(.55, .98, u));
  float beads = mix(1., smoothstep(gone*1.15 - .12, gone*1.15 + .08, noise2(vec2(along*9. + uSeed*7., lay*3.))), landed);
  float razor = exp(-sq(d/.026))*live*beads;
  float bloom = exp(-sq(d/.12))*live*beads;
  float under = exp(-sq((d + .075*(1. + streak))/.034))*inArc*fibre*.5*thin;
  float tip = exp(-abs(d)*22.)*exp(-u*16.)*headF*exp(-hang*9.);
  float aura = exp(-max(d, 0.)*13.)*inArc*(1. - .5*u)*(.35 + .65*fibre)*step(0., d);
  float shimmer = .86 + .14*sin(uTime*37. + along*6. + uSeed);
  float hum = 1. + ten*(1.2 + .9*sin(uTime*64. + along*5. + uSeed*9.));
  float mid = 1. - abs(lay);
  vec3 hot = vec3(1., .95, .88);
  vec3 body = mix(uCa, uCb, clamp(vp*.9 + (1. - fibre)*.3 + u*.3, 0., 1.));
  body = mix(body, hot, clamp(exp(-vp*9.)*.6 + flash, 0., 1.));
  float k = (.4 + .6*mid);
  vec3 L = body*wake*(.35 + 1.5*fibre*fibre)*k;
  L += mix(uCa, hot, .2)*(aura*.3 + bloom*(.16 + .3*ten + .5*flash))*k;
  L += (hot*4.5 + uCa*2.5)*(razor*(.62 + 1.7*exp(-hang*8.))*shimmer*hum + tip*1.3)*mid;
  L += mix(uCa, hot, .45)*under*.9*mid;
  L *= (1. + 7.*flash)*uK2.z*(1. - gone);
  float a = clamp((wake*.2 + razor*.2)*k, 0., .45)*uK2.z*(1. - gone);
  return vec4(L, a);
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 ro = (uInv*vec4(planeAt(uv), 1.)).xyz, rd = (uInv*vec4(uCamFwd, 0.)).xyz;
  if (abs(rd.y) < 1e-4) discard;
  float zs = viewZ(uv), S = uK.w, td = uK2.x, landed = step(0., td), ten = uK2.y*(1. - landed);
  float part = .14 + landed*.9*(1. - exp(-max(td, 0.)*7.));
  vec3 L = vec3(0.); float T = 1.;
  for (int i = 0; i < 3; i++){
    float lay = float(i) - 1., t = (lay*part - ro.y)/rd.y;
    if (t < 0. || t > zs) continue;
    vec3 q = ro + rd*t;
    if (abs(q.x) > 1. || abs(q.z) > 1.) continue;
    vec2 w = q.xz*S;
    vec4 c = sheet(w, lay);
    L += c.rgb; T *= 1. - c.a;
    if (i != 1) continue;
    // (it is there from the moment the cut is made, a third open; the held breath opens it the rest of the way)
    float gap = max(ten, .34*smoothstep(.05, .3, uAge)*(1. - landed))*step(-1.5, td);
    if (gap + landed <= 0.) continue;
    // the rift through the mark
    float tilt = (hash(vec2(uSeed, 3.7)) - .5)*.9, ct = cos(tilt), st = sin(tilt);
    vec2 m = w - vec2(0., uK.x*.97); m = vec2(m.x*ct - m.y*st, m.x*st + m.y*ct);
    float ax = abs(m.x), away = smoothstep(.04, 1., ax);
    // (it wavers while it waits, and crackles as the landing nears)
    float jag = (zig(m.x*1.3 + uSeed, 3.)*.6 + zig(m.x*4.3 + uSeed*2., 9.)*.24 + zig(m.x*11. + floor(uTime*24.)*.37*ten, uSeed)*.07 + sin(m.x*2.1 + uTime*4.5 + uSeed)*.035*(1. - landed))*away;
    float reach = S*.94*(landed > 0. ? min(1., .7 + td/.02) : .42 + .28*smoothstep(.3, 1., gap));
    float fr = ax/max(reach, .01), taper = 1. - smoothstep(.45, 1., fr), dl = m.y - jag;
    if (landed > 0.){
      // torn wide and white, then closing on a lip the colour of blood; a thinner tear forks off it toward each end
      float fall = exp(-td*2.6), wo = (.012 + .08*exp(-td*4.)*taper)*(.6 + .8*noise2(vec2(m.x*2.3, uSeed*4.)));
      float e = abs(dl) - wo, inside = smoothstep(.012, -.012, e)*taper*smoothstep(.9, .25, td);
      vec3 blood = mix(vec3(4.4, .1, .17), uCa*2.4, .3);
      vec3 lit = blood*exp(-sq(e/.022))*1.3 + vec3(1.2, .02, .06)*exp(-max(e, 0.)*9.)*.4 + vec3(6., 5., 5.4)*exp(-sq(dl/(.022 + .05*exp(-td*40.))))*exp(-td*18.);
      float dl2 = m.y - jag*.4 - (m.x < 0. ? -1. : 1.)*(hash(vec2(uSeed, 8.1)) - .5)*1.4*sq(smoothstep(.2, 1., fr))*reach*.3;
      lit += blood*exp(-sq(dl2/.015))*.5*step(.2, fr);
      // and for the instant of it a second stroke across the first, at the mark: a cross of light
      lit += vec3(6., 5., 5.4)*exp(-sq(m.x/(.02 + .04*exp(-td*40.))))*exp(-sq(dl/(reach*.4)))*exp(-td*16.);
      L = L*(1. - .92*inside) + lit*taper*fall*uK2.z;
      T *= 1. - .92*inside;
    } else {
      float flick = .7 + .3*sin(uTime*71. + m.x*7. + uSeed*6.)*ten;
      float e = abs(dl) - (.018 + .06*gap)*(.5 + noise2(vec2(m.x*2.3, uSeed*4.))), inside = smoothstep(.012, -.012, e)*taper*smoothstep(0., .25, gap);
      vec3 lips = vec3(4.2, .08, .18)*exp(-sq(e/.034)) + mix(vec3(3.4, .8, .7), uCa, .4)*exp(-sq(e/.012))*(.25 + ten) + vec3(1.2, .015, .07)*exp(-max(e, 0.)*5.)*.45;
      L = L*(1. - .9*inside) + lips*taper*(.5 + .9*gap)*flick*uK2.z;
      T *= 1. - .9*inside;
    }
  }
  if (dot(L, vec3(1.)) < .002 && T > .998) discard;
  gl_FragColor = vec4(L, T);
}`;

// The tear between where the hero was and where they are: a slit in the picture, widest at its middle, ragged,
// black-violet inside with the scene dragged in around its lips, and a rim that burns crimson while it is open. It is
// drawn from the end the hero left in the time a blade takes, and heals from that end too; and along it, after it
// has closed, lies the light the hero went as: white for an instant, then the blade's own colour, thinning to a thread.
// A wide one shows what is behind the picture: a few cold stars.
//   uCa, uCb: its ends, in the world.  uK: half its width at the middle (m), seconds it takes to be drawn end to end (negative: from its middle outward), seed, seconds it takes to heal
//   uK2: the colour of the light left along it (xyz), and how bright it and the rim are
export const TEAR = /* glsl */ `${FX_PARS}${NOISE2}
float sq(float x){ return x*x; }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s, a, b; if (!segPlane(uCa, uCb, uv, s, a, b)) discard;
  float len = max(length(b - a), 1e-3); vec2 dir = (b - a)/len, nrm = vec2(-dir.y, dir.x);
  float t = dot(s - a, dir)/len, d = dot(s - a, nrm);
  if (t < -.03 || t > 1.03 || abs(d) > max(1.3, uK.x*3.5)) discard;
  float tc = clamp(t, 0., 1.), za = dot(uCa - uCamPos, uCamFwd), zb = dot(uCb - uCamPos, uCamFwd);
  if (viewZ(uv) < mix(za, zb, tc) - .5) discard;
  float x = tc*len, heal = uK.w*(.3 + .7*tc);
  float D = abs(uK.y), td = (uK.y < 0. ? abs(tc - .5)*2. : tc)*D;
  float drawn = smoothstep(td - D*.24, td, uAge);
  float open = drawn*(1. - smoothstep(heal*.3, heal, uAge));
  float linger = drawn*(1. - smoothstep(uLife*.25, uLife, uAge))*uK2.w;
  if (open < .002 && linger < .002) discard;
  float lens = pow(max(sin(3.14159*tc), 0.), .6);
  float jag = (noise2(vec2(x*1.7, uK.z)) - .5)*.7 + (noise2(vec2(x*6.1, uK.z + 9.)) - .5)*.28;
  float w = uK.x*open*lens*max(.3, 1. + jag);
  float side = d + ((noise2(vec2(x*.8, uK.z + 3.)) - .5)*.3 + (noise2(vec2(x*3.7, uK.z + 5.)) - .5)*.06)*lens;
  float e = abs(side) - w, sgn = side < 0. ? -1. : 1.;
  float inside = smoothstep(.014, -.014, e)*step(.006, w);
  // around the lips the picture is drawn in toward the slit; inside it, what little shows is from far to one side
  float drag = exp(-max(e, 0.)/.22)*open*lens;
  vec2 off = nrm*(-sgn)*(w*1.5*drag + inside*.6)/uFrustum;
  vec3 bent = texture2D(tScene, uv + off).rgb;
  float deep = noise2(vec2(x*2.6 - uAge*7., side*26. + uK.z)), big = smoothstep(.16, .4, w);
  vec3 dark = bent*vec3(.03, .012, .06) + vec3(.006, .0, .018) + vec3(.42, .08, 1.)*sq(deep)*(.05 + .12*big)*smoothstep(0., -.1, e);
  vec2 cell = vec2(x*6. + uK.z, side*6.);
  dark += vec3(1.5, 1.4, 2.2)*step(.9, hash(floor(cell)))*exp(-sq(length(fract(cell) - .5)/.11))*big*smoothstep(0., -.08, e);
  float wgt = max(inside, .92*drag*smoothstep(.7, 0., e));
  vec3 col = mix(bent, dark, inside)*wgt;
  float young = exp(-uAge*16.), rim = exp(-sq(e/.012));
  col += (vec3(1.9, .025, .06)*rim + vec3(3.6, 1., .9)*exp(-sq(e/.007))*young + vec3(.7, .01, .06)*exp(-abs(e)/.06)*.2)*uK2.w*lens*smoothstep(0., .15, open);
  // the light left along it
  float thread = exp(-sq(side/((.014 + .1*young)*(.12 + .88*lens))))*(.5 + .5*noise2(vec2(x*5. - uAge*9., uK.z + 1.)));
  col += (uK2.xyz*(1.5 + 2.*exp(-uAge*5.)) + vec3(3., 2.7, 2.9)*young*2.)*thread*linger*pow(lens, .4);
  gl_FragColor = vec4(col, 1. - wgt);
}`;

// What stands for a moment where the hero stepped out: the light they were carrying, in their shape, the blade still
// out at the end of its cut. A standing figure (legs, a trunk widening to the shoulders, a head, the sword arm and the
// steel) made of that light, with a bright skin; it holds a beat, then is combed into threads like the dash's curtain
// and torn off toward the way they went.
//   uK: the way they went, in the box's own frame (x, z), how hard it is torn that way, brightness.  uCa: its colour
export const GHOST = /* glsl */ `
float seg(vec3 p, vec3 a, vec3 b){ vec3 pa = p - a, ba = b - a; return length(pa - ba*clamp(dot(pa, ba)/dot(ba, ba), 0., 1.)); }
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 q = vec3(p.x*1.1, (p.y + 1.)*1.05, p.z*1.1);
  float k = uAge/uLife, thread = grain(vec3(q.x*5. + uSeed, q.y*1.6, q.z*5.));
  q.xz -= uK.xy*uK.z*k*k*(.2 + 1.6*thread*thread)*(.35 + .65*q.y);
  q.z -= .16*(q.y - .9);                                              // leaning into the cut
  float y = q.y;
  float legs = min(length(vec2(q.x - .13, q.z)), length(vec2(q.x + .13, q.z))) - .1;
  float trunk = length(vec2(q.x*.72, q.z*1.25)) - mix(.17, .25, smoothstep(.85, 1.42, y));
  float body = mix(legs, trunk, smoothstep(.72, .98, y));
  body = max(body, y - 1.52);
  float head = length(vec3(q.x, y - 1.69, q.z - .03)) - .135;
  float arm = seg(q, vec3(.2, 1.42, 0.), vec3(.3, 1.2, .3)) - .055;
  float blade = seg(q, vec3(.3, 1.2, .3), vec3(.56, 1.4, 1.02));
  float d = min(min(body, head), arm);
  if (min(d, blade) > .3 || y < .02) return;
  // a figure of light with a brighter skin, combed into threads; it goes from the feet up, drawn off after the hero
  float solid = smoothstep(.035, -.035, d), skin = exp(-d*d/.0028);
  float comb = grain(vec3(q.x*13. + uSeed, y*.8 - uAge*3., q.z*13.));
  float fade = smoothstep(0., .04, k)*(1. - smoothstep(.22, 1., k*1.2 + .42*thread - .25*y/1.9));
  em = (uCa*(solid*(.3 + .9*comb*comb) + skin*1.2) + mix(uCa, vec3(1.), .65)*exp(-blade*blade/.0011)*2.6)*fade*uK.w;
}`;

// The line a cut leaves in the ground: a slit a few fingers wide that wanders a little, dark at first with the
// blade's colour faint in it; when the cuts land it fills with light, which cools from white through the blade's
// colour to blood and goes out. (The land keeps its own lasting record of the cut; this is only its light.)
//   uK: how hot it is now (0..1 and over), half its length (m), how much of the dark slit shows, 1 until the cuts land.  uCa: the blade's colour
export const SCAR = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scn){
  float z = q.z, along = z*uK.y, x = q.x*.6;
  x += (noise2(vec2(along*1.3 + uSeed, 2.)) - .5)*.17 + (noise2(vec2(along*5. + uSeed, 7.)) - .5)*.04;
  float lenF = pow(max(1. - z*z, 0.), .7), w = .036*lenF*(.6 + .8*noise2(vec2(along*3.1, uSeed))) + 1e-4;
  float drawn = smoothstep(0., .05, uAge)*(1. - smoothstep(uLife - 1.6, uLife, uAge));
  float slit = smoothstep(w, w*.3, abs(x))*lenF*drawn;
  float core = exp(-x*x/(w*w*1.6))*lenF, halo = exp(-abs(x)/.09)*lenF;
  float heat = uK.x;
  vec3 glow = mix(vec3(1.7, .07, .09), uCa*2.2, smoothstep(.3, .75, heat)*(1. - uK.w) + uK.w);
  glow = mix(glow, vec3(3., 2.6, 2.3), smoothstep(.75, 1.3, heat));
  vec3 add = glow*(core*2.4 + halo*.42*heat)*heat*drawn;
  float cover = slit*.82*uK.z;
  return vec4(add, 1. - cover);
}`;

// Light running along the steel: a line between two points in the world, drawn where it is seen, as thin as asked,
// with a four-pointed star standing at one place along it.
//   uCa, uCb: its ends.  uK: brightness, half its width (m), where the star stands (0..1 along it), the star's size (m; 0: none).  uK2.xyz: its colour
export const GLINT = /* glsl */ `${FX_PARS}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s, a, b; if (!segPlane(uCa, uCb, uv, s, a, b)) discard;
  float len = max(length(b - a), 1e-3); vec2 dir = (b - a)/len;
  float t = dot(s - a, dir)/len, d = dot(s - a, vec2(-dir.y, dir.x)), tc = clamp(t, 0., 1.);
  float line = exp(-d*d/(uK.y*uK.y))*smoothstep(-.02, .06, t)*(1. - smoothstep(.9, 1.04, t)) + .16*exp(-abs(d)/(uK.y*5.))*smoothstep(0., .1, tc)*(1. - smoothstep(.85, 1., tc));
  vec3 c = mix(uK2.xyz, vec3(1., .97, .93), .55)*line;
  if (uK.w > 0.){
    vec2 g = (s - mix(a, b, uK.z))/uK.w; g = vec2(g.x + g.y, g.x - g.y)*.7071;
    float star = exp(-abs(g.x)*26.)*exp(-abs(g.y)*2.6) + exp(-abs(g.y)*26.)*exp(-abs(g.x)*2.6) + .9*exp(-dot(g, g)*30.);
    c += vec3(1., .97, .93)*star*1.5;
  }
  c *= uK.x;
  if (c.r + c.g + c.b < .004) discard;
  gl_FragColor = vec4(c, 1.);
}`;

// The dark that comes over everything while the cuts wait, and the light when they land. A slab laid over the ground,
// far wider than the picture: it has no pattern of its own, it only takes the scene down (what the spell draws over it
// is not dimmed) and, at the click, gives it all back at once and more.
//   uCa: the middle of the fight.  uK: how dark (0..1), how bright the flash, how far round the middle the flash reaches (m).  uCb: the flash's colour
export const DIM = /* glsl */ `${FX_PARS}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s = offPlane(uCa, uv); float r2 = dot(s, s);
  // the fight itself keeps a little of its light
  float T = 1. - uK.x*(1. - .3*exp(-r2/40.));
  gl_FragColor = vec4(uCb*uK.y*(.12 + .88*exp(-r2/(uK.z*uK.z))), T);
}`;
