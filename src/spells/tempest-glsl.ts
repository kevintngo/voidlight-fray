// Shader text for the Tempest (see tempest.ts): the storm cell overhead, the bolts it throws, and the pulse each one
// sends over the ground. (The gloom and the rain under the cell are tempest-rain.ts.)
import { FX_PARS } from '../vfx/shared-glsl';

/** Half the storm cell's width and half its height (m). */
export const CR = 7.4, CH = 1.9;

// The cell: a heap of cloud with a flat floor, wound about its middle, the middle turning faster than the rim so it
// shears itself into arms (vfx_realistic/05's plume, laid on its side: an envelope with billows carved out of it,
// and the carving is what makes the edge). It is night, so it has almost no light of its own: a little of the sky on
// its upper faces, less where more of itself lies above; and what the bolts throw into it from inside, which is seen
// through its thin places and blocked by its thick ones.
//   uK: how far it has turned (rad), how much of it has gathered (0..1), how far it is torn apart (0..1), the sky's light on it
//   uK2.xy: the light of the two flashes inside it.  uCa, uCb: where they are, in metres from the middle of the box
export const CELL = /* glsl */ `
float heap(vec3 q, float rho, out float big){
  big = grain(q*.3 + vec3(uSeed, 1.7, 0.));
  float ph = atan(q.z, q.x) + 1.5*log(rho + .7), arm = .5 + .5*sin(2.*ph + big*2.);
  float R = ${CR.toFixed(1)}*(.3 + .56*uK.y + .22*uK.z)*(.8 + .2*arm);
  float env = 1. - smoothstep(.6, 1., rho/R + (big - .5)*.4);
  // flat underneath; heaped into towers on top, lower toward the rim
  float yb = q.y + ${CH.toFixed(1)}, top = .3 + ${(2 * CH - 0.55).toFixed(2)}*(.45 + .55*smoothstep(.2, .75, big))*sqrt(max(env, 0.));
  return env*smoothstep(.28, .6, yb)*smoothstep(0., 1.4, top - yb);
}
vec3 wound(vec3 s, float rho){ float a = uK.x*(1.3 - .5*rho/${CR.toFixed(1)}), c = cos(a), sn = sin(a); return vec3(c*s.x - sn*s.z, s.y, sn*s.x + c*s.z); }
float lumps(vec3 q){ return sat((billow(q*.62 + vec3(0., -uAge*.1, uSeed)) - .3)*2.5); }
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 s = p*vec3(${CR.toFixed(1)}, ${CH.toFixed(1)}, ${CR.toFixed(1)}); float rho = length(s.xz);
  if (rho > ${CR.toFixed(1)}) return;
  vec3 q = wound(s, rho);
  float big; float f = heap(q, rho, big);
  if (f <= .01) return;
  // thin and stringy while it gathers, eaten to rags as it is torn apart
  float carve = .3 + .5*(1. - uK.y) + 1.3*uK.z;
  float fine = .65*grain(q*2.1 + vec3(uSeed, uAge*.2, 0.)) + .35*grain(q*4.7 - vec3(0., uAge*.3, uSeed));
  float d = smoothstep(0., .13, f*1.25 - carve*(1. - lumps(q)) - .34*(1. - fine));
  if (d <= 0.) return;
  // one look toward the moon: how much of itself lies that way from this point
  vec3 s2 = s + vec3(-.5, .72, -.12); float r2 = length(s2.xz); vec3 q2 = wound(s2, r2);
  float b2; float f2 = heap(q2, r2, b2);
  float over = smoothstep(0., .3, f2*1.25 - carve*(1. - lumps(q2)));
  float yb = (s.y + ${CH.toFixed(1)})/${(2 * CH).toFixed(1)};
  vec3 sky = (vec3(.026, .03, .05)*exp(-4.2*over)*(.35 + .65*fine) + vec3(.003, .004, .008)*(.4 + .6*yb))*uK.w;
  vec3 l1 = s - uCa, l2 = s - uCb;
  // (a flash is a place, not a wash: it falls off fast, its own side of every billow takes it and the far side does not)
  float lump = lumps(q + vec3(0., .5, 0.));
  vec3 lit = vec3(.5, .7, 1.35)*(uK2.x/(1. + dot(l1, l1)*.42) + uK2.y/(1. + dot(l2, l2)*.42))*(.1 + .9*exp(-2.6*over))*(.3 + .9*fine*(.4 + .6*lump));
  float sig = 2.6*d;
  ex = vec3(sig); sc = sig*(sky + lit*(.3 + .7*(1. - d)));
}`;

// A bolt. The camera does not converge, so it is drawn where it is seen (as the arcs are): both ends are carried to
// the picture and the channel is strung between them. The channel does not wriggle: it is thrown about at corners and
// runs straight between them, at three sizes (vfx_animated/01's jagged bolt), and it keeps that one path for the whole
// of its short life, as a real one does. First a faint leader feels its way down in steps, forking as it goes; when it
// touches, the stroke comes back up the same path, blinding, two or three times in a fifth of a second, the forks lit
// only by the first; then what is left of the channel breaks into beads and is gone. Across it the light is in three
// layers (vfx_palette/09): a white core a few centimetres thick, a blue-violet sheath, and the glow of the air.
// A bolt sent at the ground is sent at where the ground was thought to be; if it is not there (a stair down, the
// edge of the quay) the channel runs on past its end until something does stop it.
//   uCa, uCb: where it starts and where it lands.  uK: seed, half-width of the core (m), brightness, how many forks
//   (and a half more if it may run on past its end)
//   uK2: seconds the leader takes, how far it wanders (of its length), how far its glow spreads (m), light where it lands
export const BOLT = /* glsl */ `${FX_PARS}
float sq(float x){ return x*x; }
float bh(float n){ return fract(sin(n*127.1 + 3.7)*43758.5453); }
float kink(float x, float sd){ float i = floor(x), f = x - i; return mix(bh(i + sd), bh(i + 1. + sd), f)*2. - 1.; }
float way(float t, float sd){ return kink(t*4.3, sd)*.58 + kink(t*12.1, sd + 7.3)*.28 + kink(t*31., sd + 13.9)*.14; }
float held(float t){ return min(1., (1. - t)*7.)*min(1., t*5. + .35); }
// how far off the straight line the channel is at t; past its end (t > 1) it goes on wandering as it did, or what runs
// on down out of a thing struck in the air is a bar and not a bolt
float off(float t, float sd, float amp){ return way(t, sd)*amp*(t > 1. ? .7*min(1., (t - 1.)*9.) : held(t)); }
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec2 s, a, b; if (!segPlane(uCa, uCb, uv, s, a, b)) discard;
  float len = max(length(b - a), 1e-3); vec2 dir = (b - a)/len;
  float t = dot(s - a, dir)/len, d = dot(s - a, vec2(-dir.y, dir.x));
  float sd = uK.x, w = uK.y, amp = len*uK2.y, spread = uK2.z;
  float edge = 2.2*spread + .25;
  float past = step(.25, fract(uK.w))*.35;
  if (t < -edge/len || t > 1. + max(past, edge/len) || abs(d) > amp*1.5 + .31*len*step(.5, uK.w) + edge) discard;
  float tl = uK2.x, tr = uAge - tl, head = tr < 0. ? (floor(uAge/tl*5.) + 1.)/5. : 2.;
  // (te: how far down it the channel has come; tc: the place on it nearest this)
  float te = min(head, 1.), tc = clamp(t, 0., te), za = dot(uCa - uCamPos, uCamFwd), zb = dot(uCb - uCamPos, uCamFwd);
  float zs = viewZ(uv);
  // whatever stands nearer than the channel hides it and its glow: let in over a stride, or the glow ends on a line
  float clear = smoothstep(-1.5, -.5, zs - mix(za, zb, tc));
  if (clear <= 0.) discard;
  float f1 = .06 + .03*bh(sd + 1.), f2 = f1 + .05 + .03*bh(sd + 2.);
  float I = tr < 0. ? 0. : exp(-tr/.045) + .6*step(f1, tr)*exp(-(tr - f1)/.04) + .38*step(f2, tr)*exp(-(tr - f2)/.05);
  // (a thread of it is left hanging in the air for a third of a second more, thinner than the stroke was: what the eye keeps of a bolt)
  float tail = tr < 0. ? 0. : .1*exp(-tr/.2);
  float Ib = tr < 0. ? 0. : exp(-tr/.03) + .12*I, lead = tr < 0. ? .09 : 0.;
  float tq = t > 1. && head > 1. ? min(t, 1. + past) : tc, e = .004;
  float o = off(tq, sd, amp), slope = (off(tq + e, sd, amp) - o)/(e*len);
  float x = abs(d - o)/sqrt(1. + slope*slope);
  // the light round the channel is round its two ends as well (it is seen foreshortened, and a light that stopped
  // square across it would stop on a line in the picture): xr is how far this is from the stroke, ends and all
  float xr = length(vec2(x, max(max(t - te, -t), 0.)*len));
  float seen = step(-.002, t)*(t <= te + .002 ? 1. : (head < 1. ? 0. : step(t, 1.002 + past)*step(mix(za, zb, t), zs)));
  // some reaches of it burn harder than others; and as it dies it goes to beads
  float hot = .7 + .6*bh(floor(tc*37.) + sd);
  float bead = mix(1., smoothstep(.35, .6, .5 + .5*kink(tc*26., sd + 40.)), sat((tr - f2 - .03)/.07));
  float kA = (I + lead*(1. + 4.*exp(-sq((tc - head)*len/.5))))*hot*bead, kM = kA*seen, kT = tail*hot*bead*seen;
  // the light round it is gone by a couple of spreads out: the box it is drawn in ends not far beyond. Where the
  // channel runs on past its end it takes only a close sheath with it
  // (the core is cut hard: seen from behind him at a dozen strides it must be a bar of white, not a soft tube)
  float core = exp(-sq(sq(x/w)))*kM + exp(-x*x/(w*w*.16))*kT, glow = kA*exp(-xr/spread)*smoothstep(edge, edge*.5, xr);
  float sheath = max(kA/(1. + sq(xr/(w*1.9)))*smoothstep(edge, edge*.3, xr), kM*step(te, t)/(1. + sq(x/(w*1.9)))*smoothstep(.25, .05, x));
  float coreB = 0., sheathB = 0.;
  int nb = int(uK.w);
  for (int i = 0; i < 6; i++){
    if (i >= nb) break;
    float fi = float(i), t0 = .1 + .68*bh(sd + fi*3.1 + 20.), L = (.1 + .22*bh(sd + fi*5.7 + 30.))*(1.15 - t0*.5), u = (t - t0)/L;
    if (u <= 0. || u >= 1. || t > head) continue;
    float k = (bh(sd + fi*9.3) < .5 ? -1. : 1.)*(.3 + .55*bh(sd + fi*7.3 + 50.));
    float ob = way(t0, sd)*amp*held(t0) + k*(t - t0)*len + way(u*.6 + fi, sd + 60. + fi*11.)*amp*.45*min(1., u*4.);
    float xb = abs(d - ob)/sqrt(1. + k*k), wb = w*.6*(1. - .7*u), kb = (Ib + lead)*(1. - .55*u);
    // a fork's own glow is kept close to it and let in and out gently, or its ends show as lines across the air
    coreB += exp(-xb*xb/(wb*wb))*kb; sheathB += kb/(1. + sq(xb/(wb*2.6)))*smoothstep(.45, .08, xb)*smoothstep(0., .2, u)*(1. - smoothstep(.75, 1., u));
  }
  float rb = length((s - b)*vec2(1., 1.3)), foot = uK2.w*I*exp(-rb*rb/sq(.13 + .3*spread));
  vec3 c = vec3(7., 8.5, 11.)*(core + .45*coreB) + vec3(.42, .5, 2.1)*(sheath*.55 + sheathB*.3) + vec3(.2, .28, .95)*glow*.5 + vec3(1.5, 1.9, 3.2)*foot;
  c *= uK.z*clear;
  if (c.r + c.g + c.b < .004) discard;
  gl_FragColor = vec4(c, 1.);
}`;

// What a strike sends out over the ground: a thin front of current, and behind it for a moment the ground crawls with
// what it left (the veins are the ridges of a noise, as the charring study draws its cracks). It is light on the
// ground, so it takes the ground's own colour.
//   uK: where the front is (0..1 of the box), its light, how thick it is (0..1), how fast what is behind it dies
export const PULSE = /* glsl */ `
vec4 mark(vec3 q, vec3 P, vec3 scn){
  float r = length(q.xz);
  if (r > 1.) return vec4(0., 0., 0., 1.);
  float e = (r - uK.x)/uK.z, ring = exp(-e*e);
  float n = fbm(P.xz*1.7 + uSeed), vein = pow(1. - abs(2.*n - 1.), 14.);
  float n2 = fbm(P.xz*4.3 - uSeed), vein2 = pow(1. - abs(2.*n2 - 1.), 11.);
  float wake = step(r, uK.x)*exp(-(uK.x - r)*uK.w)*(vein + .5*vein2);
  vec3 c = vec3(.5, .75, 1.6)*ring*(.3 + 1.3*vein2 + .6*vein) + vec3(.35, .6, 1.5)*wake*.7;
  return vec4(c*uK.y*(1. - smoothstep(.85, 1., r))*(.25 + 2.6*min(scn, vec3(.6))), 1.);
}`;
