// Shader text for the Singularity (see singularity.ts for what each part is for and which study it came from).
import { FX_PARS, NOISE3 } from '../vfx/shared-glsl';

/** Half the side of the box the hole bends the picture in (m); beyond it nothing is moved. */
export const REACH = 3.9;
/** The nova's box: half its width and half its height (m), and how far below the box's middle the hole hung. */
export const NV = 4.6, NH = 4.3, NDROP = 0.5;
/** Half the side of the ground the scar may cover (m). */
export const SB = 5.2;
/** Half the side of the bead's box (m). */
export const BB = 0.95;

// The bead: the study's ferrofluid ball (a sphere of mercury with cones drawn out of it by a field, the cones filleted
// into the body the way surface tension does it), found by walking the view ray up to it. The study mirrors a studio;
// this one mirrors the street it hangs in: each bit of its surface shows the scene that lies the way it faces, as a
// convex mirror does. Round it the picture is already drawn inward a little.
//   uCa: its centre.  uK: radius (m), how far its spikes are out (0..1), how far it has turned, how hard it bends the picture
//   uK2.x: brightness
export const BEAD = /* glsl */ `${FX_PARS}
const int SPIKES = 11;
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.)/k; return min(a, b) - h*h*k*.25; }
float body(vec3 q){
  float t = uAge*6., r = length(q);
  float d = r - 1. + .07*sin(q.x*4.1 + t)*cos(q.y*3.7 - t*1.3 + q.z*2.3) + .035*sin(q.y*7. + q.z*5. - t*2.);
  float c = cos(uK.z), s = sin(uK.z); q.xz = mat2(c, s, -s, c)*q.xz;
  for (int i = 0; i < SPIKES; i++){
    float fi = float(i) + .5, y = 1. - 2.*fi/float(SPIKES), w = sqrt(1. - y*y), a = fi*2.39996;
    vec3 dir = vec3(cos(a)*w, y, sin(a)*w); float h = dot(q, dir);
    if (h < .3) continue;
    float len = 1. + uK.y*(1.25 + .85*sin(t*.9 + fi*2.4)), k = clamp((h - .5)/(len - .5), 0., 1.);
    float cone = max(length(q - dir*h) - mix(.4, .012, pow(k, .62)), h - len);
    d = smin(d, cone, .38);
  }
  return d;
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec3 O = planeAt(uv); float R = uK.x;
  if (R < .004) discard;
  float zc = dot(uCa - O, uCamFwd), zs = viewZ(uv); vec3 bv = O + uCamFwd*zc - uCa; float b = length(bv)/R, reach = 1. + 2.2*uK.y;
  if (zs < zc - R*reach) discard;
  if (b < reach){
    float t = -sqrt(reach*reach - b*b), d = 1.; vec3 ro = bv/R;
    for (int i = 0; i < 30; i++){ d = body(ro + uCamFwd*t); if (d < .012 || t > reach) break; t += d*.72; }
    if (d < .03 && zc + t*R < zs){
      vec3 p = ro + uCamFwd*t; vec2 e = vec2(.02, -.02);
      vec3 n = normalize(e.xyy*body(p + e.xyy) + e.yyx*body(p + e.yyx) + e.yxy*body(p + e.yxy) + e.xxx*body(p + e.xxx));
      vec3 rf = reflect(uCamFwd, n); float ndv = max(0., dot(n, -uCamFwd)), fres = mix(.7, 1., pow(1. - ndv, 3.));
      // what a mirror facing this way shows of the street, and the sky it would show if the street were not so dark
      vec3 env = texture2D(tScene, uv + vec2(dot(rf, uCamRight), dot(rf, uCamUp))*1.5/uFrustum).rgb*1.5;
      env += mix(vec3(.012, .014, .024), vec3(.13, .15, .25), smoothstep(-.35, .9, rf.y));
      vec3 col = env*fres;
      col += vec3(1.5, 1.45, 1.6)*pow(max(0., dot(rf, normalize(vec3(-.3, .82, .42)))), 70.)*5.;
      col += vec3(.75, .3, 1.5)*(pow(max(0., dot(rf, normalize(vec3(.7, -.1, .5)))), 22.)*1.4 + pow(1. - ndv, 3.2)*.9);
      // deep between the spikes it is the black of what it is about to become
      col *= smoothstep(.6, 1.45, length(p));
      gl_FragColor = vec4(col*uK2.x, 0.); return;
    }
  }
  // round it, the picture is drawn in: a small lens, strongest at its limb
  float bm = b*R, edge = 1. - smoothstep(.55*${BB.toFixed(2)}, ${BB.toFixed(2)}, bm);
  vec2 dir = vec2(dot(bv, uCamRight), dot(bv, uCamUp))/max(bm, 1e-4), off = -dir*uK.w*R*R/max(bm, R*.7)*edge/uFrustum;
  float w = smoothstep(.3, 1.6, length(off*uRes));
  if (w <= 0. || zs < zc) discard;
  gl_FragColor = vec4(texture2D(tScene, uv + off).rgb*w, 1. - w);
}`;

// The hole. Nothing here is painted on: each pixel's line of sight is carried past the hole the way light goes past
// a mass (the orbit equation of a photon round a Schwarzschild hole, stepped: an inward pull of 1.5 h^2 / r^5 on a ray
// of angular momentum h), and whatever that bent line meets is what the pixel shows. A line that falls inside the
// horizon shows nothing. A line that crosses the plane of the disc picks up the disc's light there, so the far side
// of the disc is seen lifted over the top of the hole and tucked under it, as it would be. A line that comes out the
// other side is followed on to where the scene is, and the scene is read there: the street behind the hole is
// squeezed into a ring round it.
// The disc is the nebula sphere's spiral (vfx_animated/04) laid flat and sheared by its own turning, the inside
// lapping the outside; it is hottest just outside its inner edge, and the side turning toward the eye is the brighter
// and whiter (the Doppler beaming of matter moving at a good part of the speed of light).
//   uCa: its centre.  uK: its radius, the horizon's (m); light of the disc; how far the disc has turned; how far behind it the scene is taken to lie (1: where it is)
//   uK2: outer edge of the disc (in radii), where the disc's axis leans, how much it darkens the air, light of the ring
//   uCb: inner edge of the disc (in radii), how far its axis leans
export const HOLE = /* glsl */ `${FX_PARS}${NOISE3}
vec4 disc(vec3 pc, vec3 v, vec3 n, vec3 e1, vec3 e2){
  float rho = length(pc), rin = uCb.x, rout = uK2.x;
  if (rho < rin*.94 || rho > rout) return vec4(0.);
  float ph = atan(dot(pc, e2), dot(pc, e1)) - uK.z*pow(rho/3., -1.5) + 2.4*log(rho);
  vec2 q = vec2(cos(ph), sin(ph));
  // long round the hole and fine across: streaks drawn out by the shear, lanes between them, and clumps under both
  float streak = .6*grain(vec3(q*1.7 + 7., rho*1.9 + uSeed)) + .4*grain(vec3(q*4.3 + 3., rho*5.3 - uSeed));
  float lanes = grain(vec3(q*2.4 + 21., rho*8.5 + uSeed)), clump = grain(vec3(q*1.2 + 11., rho*.55 + 2.));
  float x = (rho - rin)/max(rout - rin, .01), edge = 1. - smoothstep(.5, 1., x + .55*(clump - .5));
  float dens = smoothstep(rin*.94, rin*1.07, rho)*edge*pow(streak, 2.3)*4.2*(.3 + 1.4*clump)*(.4 + 1.1*lanes);
  if (dens <= .002) return vec4(0.);
  float heat = pow(rin/rho, 1.3);
  float beta = min(.55, .6*sqrt(1.5/rho)), dop = 1./(1. - beta*dot(normalize(cross(n, pc)), -normalize(v)));
  float e = heat*dop*dop;
  vec3 col = mix(vec3(.16, .04, .6), vec3(.9, .26, 1.25), smoothstep(.05, .5, e));
  col = mix(col, vec3(1.3, 1.1, 1.3), smoothstep(.45, 1.5, e));
  return vec4(col*e*dop*min(dens, 1.6)*uK.y, sat(dens*1.1));
}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; float Rs = uK.x;
  if (Rs < .003) discard;
  vec3 O = planeAt(uv); float zc = dot(uCa - O, uCamFwd); vec3 bv = O + uCamFwd*zc - uCa; float bm = length(bv);
  if (bm > ${REACH.toFixed(2)}) discard;
  const float BACK = 3.2, CAP = 5.;
  float zs = viewZ(uv) - zc;
  if (zs < -BACK) discard;
  // the disc's axis, and two directions in its plane to measure angles by
  float tl = uCb.y; vec3 n = normalize(vec3(sin(tl)*cos(uK2.y), cos(tl), sin(tl)*sin(uK2.y)));
  vec3 e1 = normalize(cross(n, vec3(.3, 0., 1.))), e2 = cross(n, e1);
  vec3 p = (bv - uCamFwd*BACK)/Rs, v = uCamFwd; vec3 hv = cross(p, v); float h2 = dot(hv, hv), zEnd = min(zs, CAP)/Rs;
  vec3 L = vec3(0.); float T = 1., side = dot(p, n); bool caught = false;
  for (int i = 0; i < 44; i++){
    float r2 = dot(p, p), r = sqrt(r2), z = dot(p, uCamFwd), vz = dot(v, uCamFwd);
    if (r < 1.03){ caught = true; break; }
    if (z >= zEnd || (r > 15. && dot(p, v) > 0.)) break;
    float ds = clamp(.19*r, .07, 2.5);
    if (vz > .05) ds = min(ds, (zEnd - z)/vz + .002);
    vec3 was = p;
    v -= 1.5*h2*p/(r2*r2*r)*ds; p += v*ds;
    float now = dot(p, n);
    if (now*side < 0.){
      vec4 d = disc(mix(was, p, side/(side - now)), v, n, e1, e2);
      L += T*d.rgb; T *= 1. - d.a;
    }
    side = now;
  }
  vec3 bent = vec3(0.); float w = 1.;
  if (!caught){
    // on from where the stepping left off, to where the scene stands
    float vz = dot(v, uCamFwd), z = dot(p, uCamFwd);
    if (vz > .12) p += v*max(0., zEnd*uK.w - z)/vz; else p += normalize(v - uCamFwd*vz + 1e-5)*9./Rs;
    vec3 dp = p*Rs - bv; dp -= uCamFwd*dot(dp, uCamFwd);
    dp *= 1. - smoothstep(.7*${REACH.toFixed(2)}, ${REACH.toFixed(2)}, bm);
    vec2 off = vec2(dot(dp, uCamRight), dot(dp, uCamUp))/uFrustum;
    w = smoothstep(.35, 2.2, length(off*uRes));
    // the colours do not bend quite alike: a little red inside, a little blue outside
    vec2 ur = uv + off*.95, ug = uv + off, ub = uv + off*1.05;
    bent = vec3(texture2D(tScene, ur).r, texture2D(tScene, ug).g, texture2D(tScene, ub).b);
    vec2 inside = step(vec2(0.), ug)*step(ug, vec2(1.)); bent *= inside.x*inside.y;
    // the thin bright ring where lines of sight wind round the hole before they come away
    float e = (bm/Rs - 2.63)/.07;
    L += T*vec3(1.25, 1.02, 1.5)*exp(-e*e)*uK2.w*step(0., zs);
  }
  float dim = 1. - uK2.z*exp(-bm*bm/5.);
  gl_FragColor = vec4(L + T*w*bent*dim, T*(1. - w)*dim);
}`;

// The nova's shock: a shell of driven air seen as a lens. Looking through the middle of a shell one looks through
// little of it; at its limb one looks along it, and the picture behind is pinched there. With it, the ball of light
// at the heart of the release, and for an instant the two jets along the axis the disc turned on: lines of light too
// thin to march, so they are drawn where they are seen (as the arcs are).
//   uCa: its centre.  uK: radius of the shell (m), its thickness (m), how hard it bends the picture, light in its limb
//   uK2: light of the ball at its heart, that ball's radius (m), how far the jets reach (m), their light.  uCb: the axis
export const SHOCK = /* glsl */ `${FX_PARS}
void main(){
  vec2 uv = gl_FragCoord.xy/uRes; vec3 O = planeAt(uv); float zc = dot(uCa - O, uCamFwd), zs = viewZ(uv) - zc;
  vec3 bv = O + uCamFwd*zc - uCa; float b = length(bv), R = uK.x;
  vec2 s = vec2(dot(bv, uCamRight), dot(bv, uCamUp)), dir = s/max(b, 1e-3);
  vec3 L = vec3(0.); vec2 off = vec2(0.);
  // the half of the shell that would be under the ground is not there
  float e = (b - R)/uK.y, lim = exp(-e*e)*smoothstep(-.8, .1, zs);
  if (lim > .003){
    off = -dir*e*lim*uK.z/uFrustum;
    float ang = atan(dir.y, dir.x), fray = .65 + .35*sin(ang*7. + uSeed)*sin(ang*13. - uSeed*2.);
    L += vec3(.8, .55, 1.5)*lim*lim*lim*uK.w*fray;
  }
  if (uK2.x > 0.){
    float sg = uK2.y, g = exp(-b*b/(sg*sg))*smoothstep(-1.5*sg, 1.2*sg, zs);
    L += vec3(1.2, 1.1, 1.3)*g*uK2.x + vec3(.5, .2, 1.1)*uK2.x*.05/(1. + b*b*.8)*smoothstep(-3., 1., zs);
  }
  if (uK2.w > 0.){
    vec2 ax = vec2(dot(uCb, uCamRight), dot(uCb, uCamUp)); float fl = max(length(ax), 1e-3); vec2 an = ax/fl;
    float along = dot(s, an)/fl, la = abs(along), across = abs(s.x*an.y - s.y*an.x), len = along > 0. ? uK2.z : .5*uK2.z;
    if (la < len && zs > along*dot(uCb, uCamFwd) - .15){
      float u = la/len, wide = .028 + .07*u, core = exp(-across*across/(wide*wide)), skin = wide/(across + wide)*exp(-across*1.6);
      float knots = 1. + .6*cos(la*8. - uAge*46.)*exp(-la*.45);
      L += (vec3(1.7, 1.5, 1.9)*core*knots*4. + vec3(.5, .16, 1.3)*skin*.6)*uK2.w*pow(1. - u, 1.4)*smoothstep(.1, .7, la);
    }
  }
  float w = smoothstep(.3, 1.6, length(off*uRes));
  if (w <= 0. && L.r + L.g + L.b < .002) discard;
  gl_FragColor = vec4(L + texture2D(tScene, uv + off).rgb*w, 1. - w);
}`;

// What the release throws out and what it leaves in the air. The first is the energy nova's shell (vfx_animated/01):
// gas driven out in a thin sphere, torn into filaments along the way it is going. The second is that study's ring of
// nebula, here what is left when the light has gone: dust in a sheet, wound into arms, turning slowly and sinking to
// the ground, lit only by what still glows below it. The sheet lies in the plane the disc turned in: the disc is leant
// toward whoever is watching, so what it leaves is seen as a wheel and not as a line.
//   uK: radius of the shell (m), its light, how much dust, light on the dust
//   uK2: how far the dust has sunk (m), how far it has turned, thickness of the shell (m), light at the heart
//   uCa: the axis the disc turned on
export const NOVA = /* glsl */ `
void medium(vec3 p, out vec3 em, out vec3 sc, out vec3 ex){
  em = vec3(0.); sc = vec3(0.); ex = vec3(0.);
  vec3 s = p*vec3(${NV.toFixed(1)}, ${NH.toFixed(1)}, ${NV.toFixed(1)}); s.y += ${NDROP.toFixed(2)};
  float r = length(s), e = (r - uK.x)/uK2.z;
  if (uK.y > 0. && abs(e) < 2.4){
    vec3 d = s/max(r, .01);
    float fil = billow(d*4.8 + uSeed), fine = grain(d*15. + uSeed*2.);
    // torn into strings along the way it is going: most of the shell is nothing, and the strings are what is seen
    float shell = exp(-e*e)*(.015 + 3.8*sq(smoothstep(.44, .78, fil))*(.25 + 1.5*fine));
    em += mix(vec3(.4, .08, 1.3), vec3(1.5, 1.25, 1.7), sat(fil*3.2 - 1.75))*shell*uK.y;
    ex += vec3(shell*.6*sat(uK.y*1.5));
  }
  if (uK2.w > 0.) em += vec3(1.15, 1., 1.3)*uK2.w*gauss(r/.55);
  if (uK.z > 0.){
    vec3 e1 = normalize(cross(uCa, vec3(.3, 0., 1.))), w = vec3(dot(s, e1), dot(s, uCa), dot(s, cross(uCa, e1)));
    float rho = length(w.xz);
    if (rho < 4.4){
      float y = w.y + uK2.x - .3*sin(rho*1.5 - uK2.y*2.) - .1*rho, band = bell(y, .2 + .09*rho);
      if (band > .01){
        float ph = atan(w.z, w.x) - 2.1*log(rho + .35) + uK2.y;
        float arms = grain(vec3(cos(ph)*1.5 + 5., sin(ph)*1.5 + 5., rho*.95 + uSeed)), fine = billow(s*2.3 + uSeed);
        float dust = band*smoothstep(.4, .72, arms)*(.12 + 2.*fine*fine*1.3)*smoothstep(4.4, 2.4, rho)*smoothstep(.15, .9, rho)*uK.z;
        // dust that still glows of itself: it veils the ground a little and no more, or the fused ground is lost under it
        ex += vec3(.5, .56, .75)*dust*.2;
        sc += dust*mix(vec3(.24, .05, .85), vec3(.8, .34, 1.35), sat(fine*1.6 - .7))*uK.w/(.8 + .16*rho*rho);
      }
    }
  }
}`;

// The ground under it. While the hole hangs there the ground breaks toward it: plates, the breaks widest and
// brightest in the middle (wear/15's cells, as the lance's char has them). When it lets go a ring runs out over the
// ground, and the middle is left fused: dark glass that holds its heat a while, the rim of it last, with motes of
// light still walking on it.
//   uK: how far the breaks have run (m), light in them, radius of the ring (m), its light
//   uK2: heat left in the glass, how much of the ground is fused (0..1), what is left of the whole mark, radius of the glass (m)
//   uCa: the hole's centre, uCb.x: its radius while it is there (0: gone), uCb.yz: the middle of the mark (x, z)
export const SCAR = /* glsl */ `
float sq_(float x){ return x*x; }
vec3 plates(vec2 p){ vec2 k = floor(p); float first = 9., second = 9., seed = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 id = k + vec2(x, y), v = id + .1 + .8*hash2(id) - p; float d = dot(v, v);
    if (d < first){ second = first; first = d; seed = hash(id + 3.9); } else second = min(second, d); }
  return vec3(sqrt(second) - sqrt(first), sqrt(first), seed); }
vec4 mark(vec3 q, vec3 P, vec3 scn){
  float left = uK2.z, Rs = uCb.x, shade = 1.;
  if (left <= 0.) return vec4(0., 0., 0., 1.);
  // while the hole hangs over it the ground is seen past the hole, as everything is: its marks are carried to where
  // the bent line of sight lands (to first order: a turn of 2 radii over the miss, taken at the nearest point), and
  // none of them shows in the hole's shadow
  if (Rs > 0.){
    vec3 rel = P - uCa; float tg = dot(rel, uCamFwd); vec3 bv = rel - uCamFwd*tg; float b = max(length(bv), 1e-3);
    shade = smoothstep(2.7*Rs, 3.6*Rs, b);
    if (shade <= 0.) return vec4(0., 0., 0., 1.);
    vec3 turn = -bv/b*(2.*Rs/b)*max(tg, 0.)*smoothstep(${REACH.toFixed(2)}, .7*${REACH.toFixed(2)}, b);
    P += turn - uCamFwd*(turn.y/min(uCamFwd.y, -.12));
  }
  vec2 d = P.xz - uCb.yz, g = P.xz; float r = length(d);
  vec3 add = vec3(0.); float cover = 0., rough = fbm(g*1.3 + uSeed) - .5, lum = dot(scn, vec3(.3, .5, .2));
  float reach = uK.x*(1. + .7*rough);
  if (r < reach && uK.x > .05){
    vec2 warp = vec2(fbm(g*1.7 + 11.), fbm(g*1.7 + 37.)) - .5;
    vec3 big = plates(g*1.35 + warp*1.5 + uSeed), small = plates(g*3.9 + warp.yx*2.2);
    float near = 1. - r/reach;
    float crack = exp(-big.x*(15. - 8.*near)) + .55*exp(-small.x*15.)*smoothstep(.3, .75, near);
    crack *= smoothstep(0., .25, near);
    add += vec3(.5, .17, 1.35)*crack*uK.y*(.25 + 1.9*near*near);
    // a plate nearer the middle has sunk a little: it takes less light
    cover = max(cover, .7*min(crack, 1.) + .28*near*step(.5, big.z));
  }
  float rim = r + rough*1.3 - uK2.w, glass = (1. - smoothstep(-.35, 0., rim))*uK2.y;
  if (glass > 0.){
    // a crust of plates over what is still soft: the light lasts longest in the seams between them
    vec3 crust = plates(g*2.1 + 1.6*(vec2(fbm(g*2.3 + 5.), fbm(g*2.3 + 19.)) - .5) - uSeed);
    float n = fbm(g*4.6 + uSeed), seam = exp(-crust.x*8.);
    float h = uK2.x*(.22 + .5*n + 1.15*seam)*(.45 + .55*smoothstep(-2.4, 0., rim));
    vec3 hot = mix(vec3(.3, .03, .32), vec3(.95, .25, 1.3), smoothstep(.08, .6, h)); hot = mix(hot, vec3(1.5, 1.3, 1.6), smoothstep(.6, 1.7, h));
    add += hot*h*glass*1.5;
    // dark and smooth: it drinks the light, and gives back a little sheen
    add += vec3(.1, .12, .2)*lum*glass*smoothstep(.55, .8, fbm(g*2.2 - uSeed));
    // motes still walking on it
    vec2 cp = g*5.5, id = floor(cp); float tick = floor(uTime*11.), lit = step(.9, hash(id + tick*3.7));
    vec2 at = fract(cp) - .5 - .6*(hash2(id + tick) - .5);
    add += vec3(.85, .6, 1.6)*lit*exp(-dot(at, at)*70.)*glass*min(1.5, uK2.x*2.5 + .2)*3.;
    cover = max(cover, glass*(.74 - .2*crust.z));
  }
  // the rim of the glass is the last of it to cool: a ring left hanging in the eye
  add += vec3(.6, .22, 1.3)*exp(-sq_(rim/.11))*uK2.y*min(1., uK2.x*1.4)*(.5 + fbm(g*3. + uSeed));
  if (uK.w > 0.){
    float e = (r - uK.z)/(.12 + .03*uK.z), ang = atan(d.y, d.x);
    float far = smoothstep(${SB.toFixed(1)}, ${(SB * 0.72).toFixed(1)}, r);
    add += vec3(1.1, .85, 1.6)*exp(-e*e)*uK.w*(.55 + .9*fbm(vec2(ang*4. + uSeed, r*.7)))*far;
    add += vec3(.5, .18, 1.2)*smoothstep(uK.z, uK.z - 2.5, r)*smoothstep(0., uK.z, r)*uK.w*.12*far;
  }
  // (with the hole still there this is drawn over it, and only as light: it must not darken the disc that hangs before it)
  return vec4(add*left*shade, Rs > 0. ? 1. : 1. - cover*left);
}`;
