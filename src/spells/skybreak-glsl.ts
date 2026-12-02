// Shader text for Skybreak. Five studies carry it (vfx_realistic 01 fuel-air fireball, 03 condensation dome,
// 05 smoke plume, 09 afterburner; vfx_animated 06 phoenix wings): each is a posed loop on a studio floor there; here
// each is one event with a beginning and an end, driven from the spell (skybreak.ts) and lit for a dark world.
import { FX_PARS, NOISE3 } from '../vfx/shared-glsl';
import { PUFF, PYRO, SKY_LIGHT } from './skybreak-pyro';

// The fireball, and the column of smoke it becomes. The study's cloud is an envelope (a cap riding a stem, a skirt on
// the floor) with lobes eaten into it by noise, and soot lit from the key side and shadowed by its own bulk. Here the
// envelope is driven: the cap swells and climbs, rolls over as a ring vortex does (up through the middle, down round
// the rim, and the lobes turn with it), the stem thins, and the wind leans and eats what is left. The heat is kept
// by the heart: a crust of soot forms on the outside within a breath and thickens inward, so that fire is seen only
// down the creases between the lobes and at the foot, which is what makes a fireball look like one.
//   uK: the cap's radius (m), its height (m), heat of the heart (1.6 white .. 0 soot), how much of it is left
//   uK2: half the box (m), how far the cap has rolled over (radians at the core of the ring)
//   uCa: lean at the cap's height (m: x, z), how far the air has eaten into it (0..1)
//   uCb: reach of the skirt on the ground (cap radii; 0 none), thickness of the stem (0 none .. 1), depth of the crust (cap radii)
export const BALL = /* glsl */ `${PYRO}${PUFF}${SKY_LIGHT}
float ballEnv(vec3 q, float yc){
  float d = length((q - vec3(0., yc, 0.))*vec3(1., 1.28, 1.)) - 1.;
  if (uCb.y > 0.) d = smin(d, max(length(q.xz) - uCb.y*mix(.8, .5, sat(q.y/max(yc, .05))), q.y - yc), .4);
  if (uCb.x > 0.) d = smin(d, length(vec3(q.x, q.y*3.2, q.z)) - uCb.x, .3);
  return d;
}
vec3 ballRoll(vec3 q, float yc){
  float rxz = length(q.xz) + 1e-4; vec2 to = vec2(rxz - .6, q.y - yc);
  float ang = uK2.w*exp(-dot(to, to)*1.5), cs = cos(ang), sn = sin(ang);
  vec2 tr = vec2(to.x*cs - to.y*sn, to.x*sn + to.y*cs);
  return vec3(q.x/rxz*(tr.x + .6), tr.y, q.z/rxz*(tr.x + .6));
}
// nothing that burns is round: the largest swirls push the whole cloud about
vec3 ballBent(vec3 w){
  vec3 q = w/uK.x, a = q*.7 + uSeed;
  return q + (vec3(grain(a), grain(a + 31.7), grain(a + 67.3)) - .5)*vec3(.62, .3, .62);
}
// (how much stands at a point already bent: the shadow's taps, which borrow the bend of the point they shade)
float ballLow(vec3 q){
  float yc = uK.y/uK.x, d = ballEnv(q, yc);
  if (d > .3) return 0.;
  return smoothstep(0., .3, -d + (puff1(ballRoll(q, yc)*1.9 + uSeed) - .45)*.8 - uCa.z*.5)*uK.w;
}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 w = p*uK2.xyz; w.y += uK2.y;
  if (w.y < -.05) return;
  w.xz -= uCa.xy*sq(w.y/max(uK.y, .5));
  // (most of the box is empty air: know that before any noise is read)
  float yc = uK.y/uK.x;
  if (ballEnv(w/uK.x, yc) > .9) return;
  vec3 q = ballBent(w); float d = ballEnv(q, yc);
  if (d > .5) return;
  float n = puff(ballRoll(q, yc)*1.9 + uSeed), shape = -d + (n - .45)*1.3 - uCa.z*(.2 + .9*(1. - n));
  if (shape <= 0.) return;
  float deep = smoothstep(0., .6, shape), dens = smoothstep(0., .16, shape)*(1. + 1.6*deep)*uK.w;
  // (the visible surface lies deeper in the envelope the deeper the crease, so a crust measured from the envelope
  // leaves exactly the creases open; what the air has eaten away since does not count)
  float h = uK.z, foot = exp(-max(q.y, 0.)*1.6), in0 = -d - uCa.z*(.2 + .9*(1. - n));
  float hot = smoothstep(uCb.z - .07, uCb.z + .11, in0 + .42*foot);
  // (the swell of each lobe has met the air and is redder; down the creases between them the heart still shows)
  float roil = grain(q*5.3 + uSeed*1.7 - vec3(0., uAge*.9, 0.));
  float temp = h*hot*(.5 + .25*foot + .62*smoothstep(.55, .08, n) + (.3 + .6*smoothstep(1., .3, h))*(roil - .5));
  em = heatGlow(temp)*dens*1.5;
  float above = ballLow(q + SKY_DIR*.3), under = ballLow(q - vec3(0., .4, 0.));
  // (the fire lights the smoke from below and from inside: the underside of the cap and the walls of its creases
  // glow, and its top, with the whole bulk between it and the fire, is soot under a cold sky)
  // (and the fire is one place, at the foot of the column: a puff that has drifted out to the side, or stands high
  // over it, has none of its light and is soot like the rest)
  float form = .1 + .9*smoothstep(.1, .62, n), reach = exp(-dot(q.xz, q.xz)*1.5)/(1. + .6*q.y*q.y);
  vec3 light = vec3(.3, .33, .42)*(.04 + .96*exp(-above*3.6))*form
    + (heatGlow(min(h, 1.)*.8)*.55 + vec3(.5, .17, .03)*sat(h*1.6))*exp(-under*4.2)*(.3 + .7*form)*reach;
  // soot is far blacker to look through than the fire it came from
  float thick = dens*mix(8., 2.6, hot);
  ex = vec3(thick);
  sc = vec3(.088, .083, .078)*light*thick;
}`;

// The shock: the study's condensation dome. For an instant the air behind the front is wrung into mist, and a
// thin shell of it races out from the blast; seen from outside it is a ring (the eye looks along the shell at its
// limb, and through it at its middle), and the ground beyond swims in it. Solved here, not marched: the length of
// each ray inside the shell, above the ground and in front of the scene.
//   uK: its radius (m), its thickness (m), how strongly it bends the picture, how much mist.  uCa: its middle (world)
export const DOME = /* glsl */ `${FX_PARS}${NOISE3}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec3 ro = planeAt(uv) - uCa, rd = uCamFwd;
  float b = dot(ro, rd), c2 = dot(ro, ro) - b*b, R = uK.x, Ri = max(R - uK.y, 0.);
  if (c2 >= R*R) discard;
  float ho = sqrt(R*R - c2), hi = c2 < Ri*Ri ? sqrt(Ri*Ri - c2) : 0.;
  float end = min(viewZ(uv), rd.y < -1e-4 ? -ro.y/rd.y : 1e9);
  float path = max(0., min(-b - hi, end) - (-b - ho)) + max(0., min(-b + ho, end) - (-b + hi));
  float k = path/(2.*sqrt(max(R*R - Ri*Ri, 1e-3)));
  if (k <= .002) discard;
  vec3 hit = normalize(ro + rd*(-b - ho));
  float wisp = smoothstep(.2, .7, grain(hit*3.5 + uSeed))*(.5 + grain(hit*11. - uSeed));
  // the picture behind is pushed outward along the shell, the colours a little apart
  vec2 off = vec2(dot(ro, uCamRight), dot(ro, uCamUp)); off = off/max(length(off), 1e-3)*k*k*uK.z/uFrustum;
  vec3 bent = vec3(texture2D(tScene, uv - off*1.15).r, texture2D(tScene, uv - off).g, texture2D(tScene, uv - off*.87).b);
  float wgt = sat(k*2.2)*sat(uK.z*40.);
  float m = k*k*wisp*uK.w;
  vec3 mist = (vec3(.22, .25, .31) + vec3(.9, .42, .14)*exp(-R*.3))*m;
  gl_FragColor = vec4(bent*wgt + mist, 1. - wgt);
}`;

// What it does to the ground. Before the blow: light gathering under the point of the blade. At the blow: the front
// of the shock running out over the floor, the floor swimming under it. After: a scorched pit, its paving cracked
// small at the middle, embers standing in it (yellow for a moment, then orange, then the red that lasts), a few long
// fractures run out past the rim, and soot and pale dirt combed outward the way the blast went. Where the land
// keeps its own marks (see world/land.ts) those show through: this is laid thin over anything already glowing.
//   uK: seconds since the blow (negative: still coming), radius of the pit (m), heat left in it, what is left of the mark
//   uK2.x: half the box (m)
export const CRATER = /* glsl */ `${PYRO}
float sq2(float x){ return x*x; }
vec3 plates(vec2 p){ vec2 k = floor(p); float first = 9., second = 9., seed = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 id = k + vec2(x, y), v = id + .08 + .84*hash2(id) - p; float d = dot(v, v);
    if (d < first){ second = first; first = d; seed = hash(id + 3.9); } else second = min(second, d); }
  return vec3(sqrt(second) - sqrt(first), sqrt(first), seed); }
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*uK2.x, g = P.xz; float r = length(d), t = uK.x;
  float lum = dot(scn, vec3(.3, .5, .2));
  if (t < 0.){
    float k = smoothstep(-.36, 0., t), n = fbm(g*3. + uSeed);
    float spot = exp(-r*r/(.25 + 1.6*k))*k*k;
    float ring = exp(-sq2((r - 3.6*(1. - k))/.22))*k*(1. - k)*3.;
    return vec4(vec3(1., .44, .11)*(spot*4.5 + ring*.6)*(.55 + .9*n)*(lum*7. + .12), 1.);
  }
  float rough = fbm(g*1.3 + uSeed) - .5, fine = fbm(g*5.7 + 3.), grow = smoothstep(0., .07, t), Rp = uK.y;
  vec2 dir = d/max(r, .001);
  // the front over the ground, and the ground swimming under it
  float Rs = uK2.x*.95*(1. - exp(-t*6.5)), front = exp(-sq2((r - Rs)/(.2 + .34*t)))*(1. - smoothstep(.08, .5, t));
  vec3 pull = vec3(dir.x, 0., dir.y)*front*.1;
  vec3 bent = texture2D(tScene, gl_FragCoord.xy/uRes + vec2(dot(pull, uCamRight)/uFrustum.x, dot(pull, uCamUp)/uFrustum.y)).rgb;
  float wgt = sat(front*1.4);
  vec3 add = vec3(1., .62, .3)*front*(.4 + fine)*(lum*7. + .08);
  // which way things were thrown: noise read round a circle has no seam, and changes slowly along each ray
  float comb = fbm(dir*3.1 + uSeed), streak = fbm(dir*8.5 + r*.06 + uSeed*2.);
  float rn = r/Rp + rough*.45;
  // the pit: paving broken small at the middle and larger toward the rim; the breaks are dark lines
  vec2 warp = vec2(fbm(g*1.9 + 11.), fbm(g*1.9 + 37.)) - .5;
  vec3 big = plates(g*1.25 + 1.3*warp + uSeed), small = plates(g*3.3 + 2.2*warp.yx + 5.);
  float inPit = 1. - smoothstep(.65, 1.15, rn), inBreak = 1. - smoothstep(1.05, 1.9, rn + .5*(comb - .5));
  float line = max((1. - smoothstep(.01, .075, big.x))*inBreak, (1. - smoothstep(.01, .1, small.x))*inPit);
  // a few fractures run out from it, wandering, each as far as it will go
  float turn = atan(d.y, d.x)*1.1141 + 1.3*(fbm(dir*1.7 + r*.21 + uSeed) - .5), id = mod(floor(turn), 7.);
  float reach = Rp*(1.25 + 1.9*hash(vec2(id, uSeed)))*step(.28, hash(vec2(id + 3., uSeed)));
  float wide = .012 + .05*sat(1. - r/max(reach, .01));
  float spoke = (1. - smoothstep(wide*.4, wide, abs(fract(turn) - .5)*r*.8976))*step(r, reach)*smoothstep(Rp*.4, Rp*.8, r);
  float cracks = max(line, spoke);
  float soot = (1. - smoothstep(.7, 2.5, rn + 1.5*(comb - .45)))*(.7 + .3*fine);
  float thrown = smoothstep(1., 1.5, rn)*(1. - smoothstep(1.7, 3.6, rn + 2.2*(streak - .5)))*smoothstep(.36, .62, streak);
  // (a mark on ground that is itself alight would put it out)
  float lava = smoothstep(.5, 1.6, scn.r - 1.6*scn.b);
  float cover = max(soot*.86, cracks*.93)*uK.w*grow*(1. - .85*lava);
  add += vec3(.5, .46, .42)*thrown*(.4 + .6*fine)*lum*1.2*uK.w*grow;
  // the heat: the whole pit for an instant, then embers in a mottle of their own with the breaks between them brightest
  float h = uK.z, core = exp(-rn*rn*1.7), vein = exp(-small.x*10.)*inPit, mott = fbm(g*2.6 + uSeed*.7);
  float temp = h*core*(.3 + .5*vein + .55*smoothstep(.3, .75, mott)) + h*.42*exp(-big.x*11.)*inBreak*(1. - smoothstep(.7, 1.7, rn));
  add += heatGlow(temp)*(.35 + .65*max(vein, core*sat(h - .7)))*uK.w*grow*(1. - .6*lava)*.85;
  float keep = 1. - cover;
  return vec4(add + bent*wgt*keep, (1. - wgt)*keep);
}`;

// What the hero leaves in the air: the column of exhaust under the leap, and the streak of the fall. The afterburner
// study's jet at the head (a core whose width breathes, shock cells strung along it as bright knots), cooling behind
// it through orange into a sheath of smoke that swells and stays.
//   uK: its length (m), how far its head has got (m), where it now begins (m), brightness
//   uK2: half its width (m), radius of the fire at the head (m), how much smoke, how far the shock cells have streamed
export const TRAIL = /* glsl */ `${PYRO}${PUFF}${SKY_LIGHT}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float s = (p.z*.5 + .5)*uK.x, b = uK.y - s;
  if (b < -.25 || s < uK.z - .6) return;
  vec2 c = p.xy*uK2.x; float r = length(c), rf = uK2.y;
  float n = puff(vec3(c*(.55/rf), s*.5) + uSeed);
  float left = smoothstep(uK.z - .5, uK.z + 1.4, s)*smoothstep(-.25, .15, b);
  // the fire: white at the head, orange a few metres behind it, gone by six
  float phase = b*5.2/sqrt(rf*4.) - uK2.w;
  float radius = rf*(1. + .1*b)*(1. + .28*cos(phase)*exp(-b*.45));
  float core = gauss(r/radius)*left;
  float knots = gauss((r - radius*.45*abs(fract(phase/6.2831853) - .5)*2.)/(radius*.3))*exp(-b*.55);
  float temp = (1.55*exp(-b*.5) + .2)*(.55 + .6*core)*(1. - .35*n);
  em = heatGlow(temp)*core*(1. + 1.4*knots)*uK.w*exp(-b*.32);
  // the smoke it turns to, swelling as it is left behind
  float rs = rf*(1.5 + 1.25*pow(max(b, 0.), .6));
  float shape = 1. - r/rs + (n - .4)*1.05;
  float smoke = smoothstep(0., .3, shape)*smoothstep(.5, 2.6, b)*uK2.z*left;
  vec3 light = SKY_COL*(.2 + .8*sat(.55 + .6*c.y/rs))*(.35 + .65*smoothstep(.05, .5, n)) + heatGlow(temp*.8)*uK.w*.35/(1. + sq(r/radius)*.5);
  ex = vec3(smoke*1.8 + core*.5);
  sc = vec3(.11, .105, .1)*light*smoke*1.8;
}`;

// A lance of fire out of the sky: a white thread in an orange sheath, its head running down, dying from the top.
//   uK: its length (m), how far its head has got (m), where it now begins (m), brightness.  uK2.x: half its width (m)
export const LANCE = /* glsl */ `
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float s = (p.z*.5 + .5)*uK.x;
  if (s > uK.y + .05 || s < uK.z - .3) return;
  vec2 c = p.xy*uK2.x; float r = length(c);
  float n = grain(vec3(c*7., s*1.7 - uAge*46.) + uSeed);
  float live = smoothstep(uK.z - .3, uK.z + .8, s), head = exp(-max(uK.y - s, 0.)*.5);
  float core = gauss(r/.065), sheath = gauss(r/(.15 + .1*n))*(.3 + 1.1*n);
  em = (vec3(10., 8., 5.2)*core + vec3(4.4, 1.15, .12)*sheath)*uK.w*live*(.5 + head);
  ex = vec3(.5*sheath*live);
}`;

// Wings: for the moment the hero hangs at the top of the leap, two fans of flame thrown open behind the shoulders.
// From the phoenix study only the plan is kept (a fan of long plumes from a root at the back, the longest high and
// outermost, white at the root and red at the tips); here each plume is a tongue of fire, drooping toward its tip,
// combed into threads by noise that streams out along it, and the whole burns away from the tips inward when the
// hero drops.
//   uK: how far open (0 folded .. 1), brightness, how much has burnt away (0..1), half the span (m).  uK2.x: half the height (m)
export const WINGS = /* glsl */ `${PYRO}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec2 d = vec2(abs(p.x)*uK.w - .14, p.y*uK2.x + .25); float side = sign(p.x);
  float r = length(d), th = atan(d.y, d.x), open = uK.x;
  float lo = mix(.95, -.5, open), hi = mix(1.45, 1.38, open), u = (th - lo)/(hi - lo);
  if (u < -.2 || u > 1.3 || r > uK.w) return;
  float flow = grain(vec3(d*1.6 + side*7., uAge*3.5 - r*.9) + uSeed);
  // the plumes droop as they run out, and waver
  u += .3*sq(r/uK.w) + (flow - .5)*.24*smoothstep(.2, 1.5, r);
  float fi = u*7., id = floor(fi), fl = fract(fi) - .5;
  if (id < 0. || id > 6.) return;
  float len = uK.w*(.3 + .7*pow(sin(3.1416*pow(sat((id + .5)/7.), .62)), 1.4))*(.8 + .3*lattice(vec3(id + 20., side + 3., 5.)))*(.35 + .65*open);
  float tip = r/len;
  if (tip > 1.2) return;
  float lick = grain(vec3(id*3.1 + side, r*2.2 - uAge*7., uSeed));
  float thread = grain(vec3(fl*7. + id*5.3, r*1.1 - uAge*4.5, uSeed + side*3.));
  float halfw = .5*pow(max(0., 1. - pow(tip, 1.3)), .75)*(.7 + .5*lick);
  float vane = smoothstep(halfw, halfw*.25, abs(fl));
  float torn = smoothstep(uK.z*1.5 - .35, uK.z*1.5, flow + .55*(1. - tip));
  float slab = gauss(p.z*1.6);
  float dens = vane*torn*slab*smoothstep(.02, .14, r)*smoothstep(.22, .62, thread + .35*(1. - tip))*(.35 + 1.2*lick);
  if (dens <= .002) return;
  float temp = 1.5 - 1.42*pow(tip, .62) + .3*exp(-fl*fl*40.) - .3*lick;
  em = heatGlow(temp)*dens*uK.y;
  ex = vec3(dens*1.2);
}`;
