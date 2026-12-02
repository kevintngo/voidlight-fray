// Shader text for Riftblade: the cut that hangs in the air and opens, the streak the hero steps along, what is left
// standing where they were, the sweep of the blade itself, the line each cut leaves in the ground, the glint on the
// steel, and the dark that comes over everything while the cuts wait.
//
// The spell is watched from behind and above, a fight's length away, so its cuts and its steps are not shapes lying
// in the world (a sheet, a ribbon: edge on from somewhere, and a sliver from behind) but lines between two points of
// the world drawn where they are seen: as long on the screen as they are in the air, and as thin as asked from any side.
import { FX_PARS, NOISE2 } from '../vfx/shared-glsl';

/** The cut's own white, and the crimson it burns at its edge and cools to. */
const HUES = /* glsl */ `
const vec3 HOT = vec3(1., .9, .88), RIM = vec3(1., .04, .1);
float sq(float x){ return x*x; }
`;

// The cut that hangs across what was cut: a hair of white light with a crimson edge, tapered to a point at both ends,
// drawn by the blade in an instant. While the hero is away it only burns; when they are back and the blade is going
// home it shakes, brightens and crackles; and at the click it opens: white the whole length of it and past both ends,
// its lips thrown apart on a slit of nothing, a stroke of light across its middle, then the lips closing crimson on a
// thread that breaks into beads and goes out.
//   uCa, uCb: its ends, in the world (drawn from the first to the second)
//   uK: seconds since it opened (negative: not yet), how near the opening is (0..1), how much of it is left (0..1), seconds the blade took to draw it
export const LINE = /* glsl */ `${FX_PARS}${NOISE2}${HUES}
// a line that goes by corners, as torn cloth does: straight between one chance height and the next
float zig(float x, float s){ float i = floor(x); return mix(hash(vec2(i, s)), hash(vec2(i + 1., s)), x - i) - .5; }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s, a, b; if (!segPlane(uCa, uCb, uv, s, a, b)) discard;
  float len = max(length(b - a), 1e-3); vec2 dir = (b - a)/len;
  float t = dot(s - a, dir)/len, d = dot(s - a, vec2(-dir.y, dir.x));
  float td = uK.x, open = step(0., td), ten = uK.y*(1. - open);
  float over = open*.2*exp(-td*6.);
  if (t < -.02 - over || t > 1.02 + over || abs(d) > .5 + open) discard;
  float tc = clamp(t, 0., 1.), za = dot(uCa - uCamPos, uCamFwd), zb = dot(uCb - uCamPos, uCamFwd);
  // (it is hidden by what stands well in front of it, not by what it was drawn across)
  if (viewZ(uv) < mix(za, zb, tc) - 1.4) discard;
  float x = t*len, hd = uAge/max(uK.w, 1e-3), drawn = smoothstep(hd + .02, hd - .1, t);
  float lens = pow(max(sin(3.14159*clamp((t + over)/(1. + 2.*over), 0., 1.)), 0.), .45);
  float jag = zig(x*2.3 + uSeed, 3.)*.03 + zig(x*8. + floor(uTime*30.)*.37, uSeed)*.035*ten;
  float dl = d - jag*lens;
  vec3 col = vec3(0.); float T = 1.;
  if (open < .5){
    // just drawn it is wide and white, with the blade's stroke still running off its far end
    float fresh = exp(-max(uAge - uK.w, 0.)*7.), w = (.017 + .034*fresh + .014*ten)*lens + 1e-4;
    float core = exp(-sq(dl/w)), edge = exp(-abs(dl)/(.06 + .05*ten + .05*fresh)), halo = exp(-abs(dl)/.3);
    float burn = .85 + .15*sin(uTime*41. + x*5. + uSeed) + ten*(.7 + .6*sin(uTime*67. + x*9. + uSeed*3.));
    col = HOT*core*(2.6 + 4.*fresh + 2.*ten)*burn + RIM*(edge*(1.5 + 1.5*ten + 2.*fresh) + halo*(.16 + .3*ten))*lens;
    col += HOT*exp(-sq((t - min(hd, 1.))*len/.45))*exp(-sq(d/.11))*5.*exp(-uAge*14.);
    col *= drawn;
  } else {
    float fall = exp(-td*2.3), gone = smoothstep(.35, 1.25, td);
    float wg = (.02 + .24*exp(-td*4.5)*(1. - exp(-td*70.)))*lens*(.55 + .9*noise2(vec2(x*1.9, uSeed*4.)))*(1. - gone);
    float e = abs(dl) - wg, inside = smoothstep(.012, -.012, e)*step(.006, wg);
    float beads = smoothstep(gone*1.2 - .12, gone*1.2 + .08, noise2(vec2(x*7. + uSeed*7., 1.)));
    float lip = exp(-sq(e/(.013 + .05*exp(-td*9.))));
    col = mix(RIM*4.2, HOT*5.5, exp(-td*6.))*lip*lens*fall*beads + RIM*exp(-max(e, 0.)/.1)*.9*exp(-td*3.2)*lens;
    // the instant of it: the whole line white, and a stroke across its middle
    col += HOT*4.*(exp(-sq(dl/(.024 + .055*exp(-td*30.))))*lens + exp(-sq((t - .5)*len/(.02 + .05*exp(-td*40.))))*exp(-sq(d/.7)))*exp(-td*15.);
    // inside it there is nothing: the dark, and a little of the crimson
    col = col*(1. - .7*inside) + vec3(.2, .0, .05)*inside*noise2(vec2(x*3. - td*4., dl*30.));
    T = 1. - .93*inside;
  }
  col *= uK.z;
  if (col.r + col.g + col.b < .003 && T > .997) discard;
  gl_FragColor = vec4(col, T);
}`;

// The step: a streak of the blade's own light from where the hero was to where they are, thrown across in the time a
// blade takes, thick and white-hot where they have come out and thinned to nothing where they went in; then a thread,
// going out from that end. (The blade's colour, not the cuts': it is how the eye follows the hero through the fight.)
//   uCa, uCb: where from, where to.  uK: seconds it takes to cross, half its width at its head (m), seed, brightness.  uK2.xyz: the blade's colour
export const STREAK = /* glsl */ `${FX_PARS}${NOISE2}${HUES}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s, a, b; if (!segPlane(uCa, uCb, uv, s, a, b)) discard;
  float len = max(length(b - a), 1e-3); vec2 dir = (b - a)/len;
  float t = dot(s - a, dir)/len, d = dot(s - a, vec2(-dir.y, dir.x));
  if (t < -.03 || t > 1.03 || abs(d) > .6) discard;
  float tc = clamp(t, 0., 1.), za = dot(uCa - uCamPos, uCamFwd), zb = dot(uCb - uCamPos, uCamFwd);
  if (viewZ(uv) < mix(za, zb, tc) - .7) discard;
  float x = tc*len, hd = uAge/uK.x, k = uAge/uLife;
  float drawn = smoothstep(hd + .01, hd - .06, t), ends = smoothstep(-.03, .05, t)*(1. - smoothstep(.96, 1.03, t));
  float tail = smoothstep(k*1.3 - .3, k*1.3, tc*.75 + .25*noise2(vec2(x*2.6, uK.z)));
  float w = uK.y*(.2 + .8*tc*tc)*(1. - .75*k) + .004;
  float strand = .55 + .45*noise2(vec2(x*3. - uAge*16., d*26. + uK.z));
  vec3 c = (mix(uK2.xyz, HOT, .55)*exp(-sq(d/w))*3.6*strand + uK2.xyz*exp(-abs(d)/(w*2.6 + .025))*.8)*drawn*tail*ends*(1. - k)*(1. - k)*uK.w;
  if (c.r + c.g + c.b < .004) discard;
  gl_FragColor = vec4(c, 1.);
}`;

// The sweep of the blade itself, where the hero is seen to cut: a crescent left on the air for a moment (another
// spell's whirl borrows it for its trail). It is a flat sheet, so it is not marched: the view ray is met with the
// sheet's plane (three of them, a hand apart, so it has a little depth) and the pattern is read off where it
// crosses: a razor outer edge, and a belly of brushed wake behind it that spirals in toward where the swing began.
// The box's own y is the plane's normal; its z runs from the hero out through the middle of the arc.
//   uK:  radius of the cut (m), half the angle it sweeps, the way it sweeps (+1 / -1), half the side of the box (m)
//   uK2: z how much of it is left (0..1), w how far it has drifted open (m)
//   uCa: the blade's colour.  uCb: the colour its wake cools to
export const CUT = /* glsl */ `${FX_PARS}${NOISE2}
float sq(float x){ return x*x; }
const float SWING = .05;                                              // seconds the blade takes round the arc
// one sheet: w is the point in its plane (m), lay is where the sheet lies among the three (-1, 0, 1)
vec4 sheet(vec2 w, float lay){
  float R = uK.x, A = uK.y, dir = uK.z;
  float r = length(w), ang = atan(w.x, w.y)*dir;
  // the swing: the blade's place along the arc, whipped out and slowing
  float sw = clamp(uAge/SWING, 0., 1.); sw = 1. - pow(1. - sw, 2.6);
  float head = -A + 2.*A*sw, u = (head - ang)/(2.*A);                // 0 at the blade, 1 where the swing began
  if (u < 0. || u > 1.) return vec4(0.);
  float hang = max(uAge - SWING, 0.);
  float rOut = R*(1. - .11*pow(u, .85)) + uK2.w;
  float belly = pow(u, .42)*pow(1. - u, .9)*2.05;
  float wide = (.42 + .17*R)*belly + 1e-3;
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
  // hanging, the wake thins to what the edge still holds
  float thin = mix(1., .42, smoothstep(0., .4, hang));
  float rag = smoothstep(.1 + .4*vp + .25*u + .2*smoothstep(.1, .6, hang), .88, streak*.7 + hair*.3);
  float wake = cut*feather*inArc*mix(.55 + .45*fibre, rag, smoothstep(.05, .55, vp))*thin;
  // the edge: thin as the blade, brightest where the blade is
  float d = r - rOut, live = headF*(1. - smoothstep(.55, .98, u));
  float razor = exp(-sq(d/.026))*live;
  float bloom = exp(-sq(d/.12))*live;
  float under = exp(-sq((d + .075*(1. + streak))/.034))*inArc*fibre*.5*thin;
  float tip = exp(-abs(d)*22.)*exp(-u*16.)*headF*exp(-hang*9.);
  float aura = exp(-max(d, 0.)*13.)*inArc*(1. - .5*u)*(.35 + .65*fibre)*step(0., d);
  float shimmer = .86 + .14*sin(uTime*37. + along*6. + uSeed);
  float mid = 1. - abs(lay);
  vec3 hot = vec3(1., .95, .88);
  vec3 body = mix(uCa, uCb, clamp(vp*.9 + (1. - fibre)*.3 + u*.3, 0., 1.));
  body = mix(body, hot, clamp(exp(-vp*9.)*.6, 0., 1.));
  float k = (.4 + .6*mid);
  vec3 L = body*wake*(.35 + 1.5*fibre*fibre)*k;
  L += mix(uCa, hot, .2)*(aura*.3 + bloom*.16)*k;
  L += (hot*4.5 + uCa*2.5)*(razor*(.62 + 1.7*exp(-hang*8.))*shimmer + tip*1.3)*mid;
  L += mix(uCa, hot, .45)*under*.9*mid;
  return vec4(L*uK2.z, clamp((wake*.2 + razor*.2)*k, 0., .45)*uK2.z);
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 ro = (uInv*vec4(planeAt(uv), 1.)).xyz, rd = (uInv*vec4(uCamFwd, 0.)).xyz;
  if (abs(rd.y) < 1e-4) discard;
  float zs = viewZ(uv), S = uK.w;
  vec3 L = vec3(0.); float T = 1.;
  for (int i = 0; i < 3; i++){
    float lay = float(i) - 1., t = (lay*.14 - ro.y)/rd.y;
    if (t < 0. || t > zs) continue;
    vec3 q = ro + rd*t;
    if (abs(q.x) > 1. || abs(q.z) > 1.) continue;
    vec4 c = sheet(q.xz*S, lay);
    L += c.rgb; T *= 1. - c.a;
  }
  if (dot(L, vec3(1.)) < .002 && T > .998) discard;
  gl_FragColor = vec4(L, T);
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
// is not dimmed) and, at the click, gives it back at once and a little more. The fight keeps some of its light, and
// the hero more: wherever they stand in it they are the one thing not dimmed.
//   uCa: the middle of the fight.  uK: how dark (0..1), how bright the flash, how far round the middle the flash reaches (m).  uCb: the flash's colour
export const DIM = /* glsl */ `${FX_PARS}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s = offPlane(uCa, uv), k = offPlane(uKnight.xyz + vec3(0., 1., 0.), uv); float r2 = dot(s, s);
  float T = 1. - uK.x*(1. - min(1., .3*exp(-r2/40.) + .8*exp(-dot(k, k)/2.6)));
  gl_FragColor = vec4(uCb*uK.y*(.12 + .88*exp(-r2/(uK.z*uK.z))), T);
}`;
