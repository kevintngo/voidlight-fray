// Shader text for Skybreak. Some of it is from the studies (vfx_realistic 03 condensation dome, 09 afterburner;
// vfx_animated 06 phoenix wings): each is a posed loop on a studio floor there; here each is one event with a
// beginning and an end, driven from the spell (skybreak.ts) and lit for a dark world. The rest is the spell's own,
// made to be read from behind and above the hero: the mark on the ground where the blow will fall, the crown of fire
// that stands round it when it does, and the ring of fire that runs out from it along the ground.
import { FX_PARS, NOISE3 } from '../vfx/shared-glsl';
import { PYRO } from './skybreak-pyro';

// Where the blow will fall, laid on the ground for as long as the hero is in the air: the wait made into a threat. A
// dashed rim at the reach of the blow, creeping round; rings that run in from it to the middle, slowly at first and
// quicker as the blow nears; ticks inside the rim; and under the point of the blade a spot that grows toward white.
// It is light lying on wet ground, so it is strongest where the ground would mirror it.
//   uK: how near the blow is (0 just marked .. 1 now), the reach of the blow (m), brightness, seconds
//   uK2.x: half the box (m)
export const MARK = /* glsl */ `
float markSq(float x){ return x*x; }
vec4 mark(vec3 q, vec3 P, vec3 scn){
  vec2 d = q.xz*uK2.x; float r = length(d), R = uK.y, k = uK.x, t = uK.w;
  if (r > R*1.1) return vec4(0., 0., 0., 1.);
  float a = atan(d.y, d.x), u = r/R, lum = dot(scn, vec3(.3, .5, .2));
  float rim = exp(-markSq((r - R)/.09))*(.3 + .7*step(.3, fract(a*3.8197 + t*.5)));
  // (the cosine of a phase that grows with time and with radius: its crests run inward)
  float ph = u*2.2 + t*(.9 + 1.6*k) + 1.3*k*k;
  float rings = pow(.5 + .5*cos(6.2832*ph), 10.)*smoothstep(1.02, .9, u)*smoothstep(0., .12, u)*(.25 + .75*k)*(.4 + .6*u);
  float ticks = pow(.5 + .5*cos(a*12.), 40.)*smoothstep(.72, .98, u)*step(u, 1.)*.5;
  float spot = exp(-r*r/(.5 + 2.6*k*k))*(.3 + 1.7*k*k);
  float fill = (1. - smoothstep(.2, 1., u))*.07*(1. + 3.*k);
  float n = .75 + .5*noise2(P.xz*5. + t);
  vec3 gold = mix(vec3(1., .62, .2), vec3(1., .86, .6), k);
  vec3 add = gold*(rim*2.4 + rings*2. + ticks + fill)*n*(lum*5. + .26) + vec3(1., .82, .5)*spot*(lum*4. + .3);
  return vec4(add*uK.z, 1.);
}`;

// The crown: what stands round the place where the hero comes down. Not a ball: a ring of fire thrown up out of the
// ground about him and opening a little as it climbs, as the crown of a splash does, each bearing with a tongue of
// its own height, white-gold at the root and gold where it thins. He is in the middle of it and must be seen there,
// so the side of the ring toward the eye is kept low. It is thrown, not burning: it is up in a few frames, stands a
// moment, and then lets go of the ground and is torn away upward. Small, the same thing is the spit of fire where a
// lance lands.
//   uK: its radius at the ground (m), its height (m), how far it has risen (0..1), how much of it has let go (0..1)
//   uK2: half the box (m), brightness.  uCa: the way to the eye over the ground (unit x, z), how low the side toward it is kept (0..1)
//   uCb.x: how much it opens as it climbs (metres out per metre up)
export const CROWN = /* glsl */ `${PYRO}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 w = p*uK2.xyz; w.y += uK2.y;
  float r = length(w.xz), H = uK.y;
  if (r < 1e-3) return;
  vec2 dir = w.xz/r;
  // (noise read round a circle has no seam.) A few bearings have the tall tongues; between them the wall is low
  float peak = sat(1.9*(.7*grain(vec3(dir*2.6, uSeed)) + .3*grain(vec3(dir*7., uSeed + 5.))) - .45);
  float low = 1. - uCa.z*smoothstep(.1, .85, dot(dir, uCa.xy));
  float tall = H*(.28 + .72*peak)*low*uK.z, y = w.y/max(tall, .05);
  if (y > 1.1) return;
  float rc = uK.x + uCb.x*w.y*(1. + .5*y), thick = (.26 + .04*H)*(1.05 - .85*y), off = (r - rc)/thick;
  if (abs(off) > 1.5) return;
  float n = grain(vec3(dir*(5. + r), w.y*1.3 - uAge*8.) + uSeed), f = grain(vec3(dir*(13. + 2.*r), w.y*3.1 - uAge*14.) - uSeed);
  float body = n*.66 + f*.34, gone = uK.w;
  float dens = smoothstep(0., .45, 1. - off*off - .5*y*y + (body - .5)*(1.1 + 1.3*y) - gone*1.4*(1.25 - y));
  if (dens <= .002) return;
  float temp = (1.26 - .7*y - .2*abs(off) + .4*(body - .5))*(1. - .25*gone);
  // (it has body enough that the far side of the ring seen through the near side comes to a limit, and not to white;
  // and it is brightest at the root, so that the tongues keep their gold against the sky)
  em = heatGlow(temp)*dens*uK2.w*(1.25 - .6*min(y, 1.));
  ex = vec3(dens*1.1);
}`;

// The ring: fire running out along the ground from a blow, low and fast. Its front is a ragged lip (fingers run
// ahead of it); behind the front it is a carpet of small flame that is out in a moment. Seen from above and behind it
// is an ellipse opening across the whole picture, and it never stands higher than a knee, so it hides nothing.
//   uK: the radius of its front (m), the height of its lip (m), brightness, how far behind the front it still burns (m)
//   uK2: half the box (m)
export const RING = /* glsl */ `${PYRO}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 w = p*uK2.xyz; w.y += uK2.y;
  float r = length(w.xz);
  if (r < .2) return;
  vec2 dir = w.xz/r;
  float b = uK.x*(.86 + .22*grain(vec3(dir*3.3, uSeed))) - r;
  if (b < -.3 || b > uK.w) return;
  float n = grain(vec3(w.xz*1.25, w.y*1.6 - uAge*5.) + uSeed), lip = exp(-b*1.3);
  float tall = uK.y*(.22 + .78*lip)*(.5 + n);
  float dens = smoothstep(tall, tall*.2, w.y)*smoothstep(-.3, .12, b)*(1. - smoothstep(uK.w*.45, uK.w, b))*smoothstep(.28, .62, n + .4*lip);
  if (dens <= .002) return;
  float temp = .52 + .64*lip - .4*w.y/max(tall, .05) + .3*(n - .5);
  em = heatGlow(temp)*dens*uK.z;
  ex = vec3(dens*1.2);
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

// What it does to the ground. At the blow: the front of the shock running out over the floor, the floor swimming
// under it. After: a scorched pit, its paving cracked small at the middle, embers standing in it (yellow for a moment,
// then orange, then the red that lasts), a few long fractures run out past the rim, and soot and pale dirt combed
// outward the way the blast went. Where the land keeps its own marks (see world/land.ts) those show through: this is
// laid thin over anything already glowing.
//   uK: seconds since the blow, radius of the pit (m), heat left in it, what is left of the mark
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

// What the hero leaves in the air: the streak under the leap, and the streak of the fall. The afterburner study's jet
// (a core whose width breathes, shock cells strung along it as bright knots), white at its head and cooling behind it.
// It is fire only: nothing of it is left standing to hide the ground.
//   uK: its length (m), how far its head has got (m), where it now begins (m), brightness
//   uK2: half its width (m), radius of the fire at the head (m), how far behind the head it stays hot (m), how far the shock cells have streamed
export const TRAIL = /* glsl */ `${PYRO}
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  float s = (p.z*.5 + .5)*uK.x, b = uK.y - s;
  if (b < -.25 || s < uK.z - .6) return;
  vec2 c = p.xy*uK2.x; float r = length(c), rf = uK2.y;
  float n = grain(vec3(c*(.9/rf), s*.5 - uAge*3.) + uSeed);
  float left = smoothstep(uK.z - .5, uK.z + 1.4, s)*smoothstep(-.25, .15, b);
  float phase = b*5.2/sqrt(rf*4.) - uK2.w;
  float radius = rf*(1. + .1*min(b, 6.))*(1. + .28*cos(phase)*exp(-b*.45));
  float core = gauss(r/radius)*left;
  float knots = gauss((r - radius*.45*abs(fract(phase/6.2831853) - .5)*2.)/(radius*.3))*exp(-b*.55);
  float temp = (1.55*exp(-b/uK2.z) + .2)*(.55 + .6*core)*(1. - .35*n);
  em = heatGlow(temp)*core*(1. + 1.4*knots)*uK.w*exp(-b*.64/uK2.z);
  ex = vec3(core*.5);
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
