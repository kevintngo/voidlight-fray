// The Fray's ground: one continuous skin of rock and soil over the field, cut along the shore, with a broken cliff
// hung under every edge the camera can see. Its material lays seven tiling rock and soil sets over one another by
// biome, each claiming the high or the low of the one beneath it, and carries the land's own light: veins in the moss,
// seams in the lava crust, glitter in the frost.
import {
  BufferAttribute, BufferGeometry, DataArrayTexture, LinearMipmapLinearFilter, LinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace,
  UnsignedByteType, Vector4, type Group, type IUniform, type Texture,
} from 'three';
import { vnoise } from '../../core/math';
import { MATS, TEX, patch, regMat, type Patch } from '../../engine/materials';
import { RAIN_LAYER } from '../../engine/view';
import { Land } from '../land';
import { F_SIZE, F_X0, F_Z0, Field } from './field';

/** The tiling sets, in the order of their layers in the two array textures. */
const LAYERS = ['basalt', 'regolith', 'moss', 'lavacrust', 'ash', 'frostslate', 'fused'] as const;
const LS = 1024;
export const PULSE_N = 6;

/**
 * What the ground and everything growing on it share: the field's two maps, where the hero stands (xz, the radius the
 * growth answers within, how strongly), and the last few pulses of light sent through the land (x, z, when, strength).
 */
export const FRU: { tFrA: IUniform<Texture | null>; tFrB: IUniform<Texture | null>; uFrRect: IUniform<Vector4>; uFrHero: IUniform<Vector4>; uFrPulse: IUniform<Vector4[]> } = {
  tFrA: { value: null }, tFrB: { value: null }, uFrRect: { value: Field.rect }, uFrHero: { value: new Vector4(0, 0, 3.2, 1) },
  uFrPulse: { value: Array.from({ length: PULSE_N }, () => new Vector4(0, 0, -100, 0)) },
};
/** Light answering the hero's tread and the pulses, at world xz `g`: for any shader that holds FRU. */
export const FLARE_GLSL = /* glsl */ `
uniform vec4 uFrHero; uniform vec4 uFrPulse[${PULSE_N}];
float frFlare(vec2 g){
  vec2 hd = g - uFrHero.xy; float f = uFrHero.w*exp(-dot(hd, hd)/(uFrHero.z*uFrHero.z));
  for (int i = 0; i < ${PULSE_N}; i++){ vec4 pu = uFrPulse[i]; float age = uTime - pu.z; if (age < 0. || age > 4.) continue;
    float d = length(g - pu.xy) - age*11.; f += pu.w*exp(-d*d*.22)*exp(-age*1.1)*smoothstep(0., .12, age); }
  return f; }
`;

const tArrC: IUniform<DataArrayTexture | null> = { value: null }, tArrN: IUniform<DataArrayTexture | null> = { value: null };
/** The packed sets, and how bright each is on the whole: for whatever else wants the land's own rock (stone.ts). */
export const LAYER_U = { tFrC: tArrC, tFrN: tArrN, uFrLum: { value: new Float32Array(LAYERS.length) } as IUniform<Float32Array> };
export const layerOf = (name: (typeof LAYERS)[number]): number => LAYERS.indexOf(name);

/**
 * Pack the tiling sets into two array textures (two texture units for all seven, where the pool of real lights and
 * their shadow maps leave few to spare): colour with a height in alpha, and normal.xy with roughness and occlusion.
 */
function packLayers(aniso: number): void {
  const cv = document.createElement('canvas'); cv.width = cv.height = LS;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  const px = (t: Texture): Uint8ClampedArray => { g.clearRect(0, 0, LS, LS); g.drawImage(t.image as CanvasImageSource, 0, 0, LS, LS); return g.getImageData(0, 0, LS, LS).data; };
  const n = LS * LS * 4, C = new Uint8Array(n * LAYERS.length), N = new Uint8Array(n * LAYERS.length);
  LAYERS.forEach((name, li) => {
    const set = TEX[name];
    if (!set) throw new Error('missing tiling set: ' + name);
    const c = px(set.map).slice(), nn = px(set.normalMap).slice(), orm = px(set.orm);
    // what stands proud: open, bright rock; what lies low: the shaded joints. Stretched to the full range per set.
    const h = new Float32Array(LS * LS); let lo = 1e9, hi = -1e9;
    let lum = 0;
    for (let i = 0; i < LS * LS; i++) {
      const l = c[i * 4] * 0.3 + c[i * 4 + 1] * 0.5 + c[i * 4 + 2] * 0.2, v = orm[i * 4] * 0.7 + l * 0.3;
      h[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; lum += (l / 255) ** 2.2;
    }
    LAYER_U.uFrLum.value[li] = lum / (LS * LS);
    for (let y = 0; y < LS; y++) for (let x = 0; x < LS; x++) {
      // rows go in bottom first, as a loaded texture's do, so normals keep their sense
      const s = (y * LS + x) * 4, d = li * n + ((LS - 1 - y) * LS + x) * 4;
      C[d] = c[s]; C[d + 1] = c[s + 1]; C[d + 2] = c[s + 2]; C[d + 3] = Math.round(((h[y * LS + x] - lo) / (hi - lo || 1)) * 255);
      N[d] = nn[s]; N[d + 1] = nn[s + 1]; N[d + 2] = orm[s + 1]; N[d + 3] = orm[s];
    }
  });
  const make = (data: Uint8Array, srgb: boolean): DataArrayTexture => {
    const t = new DataArrayTexture(data, LS, LS, LAYERS.length);
    t.format = RGBAFormat; t.type = UnsignedByteType; t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = SRGBColorSpace; t.needsUpdate = true;
    return t;
  };
  tArrC.value = make(C, true); tArrN.value = make(N, false);
}

// ---------------------------------------------------------------------------------------------- shared GLSL
const LAYER_GLSL = /* glsl */ `
uniform highp sampler2DArray tFrC, tFrN; uniform sampler2D tFrA, tFrB; uniform vec4 uFrRect;
varying vec3 vFrN; varying vec2 vFrUv;
struct FrL { vec3 c; float h; vec2 n; float r; float ao; };
vec2 frDx, frDy;
/* one tiling set, laid at its own angle and size so no two repeat together; frDx, frDy are the screen derivatives of the plane it lies in */
FrL frTapUv(float layer, vec2 g, float size, float ang){
  float c = cos(ang), s = sin(ang); mat2 m = mat2(c, s, -s, c)/size; vec3 uv = vec3(m*g, layer);
  vec4 a = textureGrad(tFrC, uv, m*frDx, m*frDy), b = textureGrad(tFrN, uv, m*frDx, m*frDy);
  vec2 n = b.xy*2. - 1.; return FrL(a.rgb, a.a, vec2(c*n.x + s*n.y, c*n.y - s*n.x), b.z, b.a); }
FrL frLerp(FrL a, FrL b, float k){ return FrL(mix(a.c, b.c, k), mix(a.h, b.h, k), mix(a.n, b.n, k), mix(a.r, b.r, k), mix(a.ao, b.ao, k)); }
/* b laid over a: t is b's share, and it takes a's low ground first */
FrL frOver(FrL a, FrL b, float t){ float ma = a.h + 1. - t, mb = b.h*.6 + .4 + t - .2, m = max(ma, mb) - .22, wa = max(ma - m, 0.), wb = max(mb - m, 0.)*step(.003, t);
  // (not by height alone: a whole flat plate would go over at once, and the border would be cut out along its joints. Part of it lies thin over everything)
  return frLerp(a, b, mix(smoothstep(.2, .8, t), wb/(wa + wb + 1e-5), .58)); }
vec2 frH2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))))*43758.5453); }
/* cells: x the distance to the nearest wall between two of them, y a number of the cell's own */
vec2 frCells(vec2 x){ vec2 n = floor(x), f = fract(x), mg = vec2(0.), mr = vec2(0.); float md = 8.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec2 q = vec2(float(i), float(j)), r = q + .14 + .72*frH2(n + q) - f; float d = dot(r, r); if (d < md){ md = d; mr = r; mg = q; } }
  md = 8.;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++){ vec2 q = mg + vec2(float(i), float(j)), r = q + .14 + .72*frH2(n + q) - f; if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(.5*(mr + r), normalize(r - mr))); }
  return vec2(md, fh(n + mg)); }
float frRidge(vec2 p){ float v = 0., a = .52; for (int i = 0; i < 3; i++){ float n = 1. - abs(fn(p)*2. - 1.); v += a*n*n; p = p*2.12 + vec2(5.2, 11.4); a *= .48; } return v; }
`;

/** The top of the land. */
const groundPatch: Patch = {
  key: 'frayground',
  uniforms: { tFrC: tArrC, tFrN: tArrN, ...FRU },
  vsPars: 'varying vec3 vFrN; varying vec2 vFrUv;',
  vsMove: 'vFrN = normal; vFrUv = uv;',
  fsPars: LAYER_GLSL + FLARE_GLSL + 'vec3 fgEm; vec2 fgN; float fgRough, fgRefl, fgFlat, fgIce;',
  fsAlbedo: /* glsl */ `{
    vec2 g = vWPos.xz; frDx = dFdx(g); frDy = dFdy(g);
    vec2 fu = (g - uFrRect.xy)*uFrRect.z;
    // the field draws the borders between grounds as smooth arcs; on the ground itself they wander at a stride's scale
    vec2 rag = (vec2(fn(g*.37 + 13.), fn(g*.37 + 29.)) - .5)*3.4;
    vec4 A = texture2D(tFrA, fu + rag*uFrRect.z), F = texture2D(tFrB, fu);
    float inland = (F.g - .5)*16., wet = F.b, thin = F.a;
    float n1 = ffbm(g*.21 + 3.), n2 = ffbm(g*.055 + 17.), n3 = fn(g*1.7 + 5.), flare = frFlare(g);
    // no border on the ground is a clean line at any size: every hold is frayed at a hand's breadth and a finger's
    float fray = (fn(g*5.7 + 3.) - .5)*.2 + (fn(g*15.3 + 9.) - .5)*.12;
    vec2 jag = (vec2(fn(g*2.9 + 4.), fn(g*2.9 + 17.)) - .5)*.34 + (vec2(fn(g*8.3 + 1.), fn(g*8.3 + 23.)) - .5)*.1;
    // a ground does not fade out into the next: it holds or it does not, in torn tongues and outlying patches. Bare rock
    // at every lip, and showing through wherever a biome's hold is weak
    vec4 nz = vec4(n1, ffbm(g*.21 + 31.), ffbm(g*.21 + 57.), ffbm(g*.21 + 83.));
    float tear = fn(g*.9 + 11.)*.55 + fn(g*2.7 + 5.)*.45;
    vec4 wb = smoothstep(vec4(.4), vec4(.6), A + (nz - .5)*1.2 + (tear - .5)*.5 + fray)*smoothstep(.3, 3., inland + (n1 - .5)*2.4)*(.6 + .8*nz);
    float sum = wb.r + wb.g + wb.b + wb.a; if (sum > 1.){ wb /= sum; sum = 1.; }
    float wS = 1. - sum;
    FrL L[5]; float M[5]; vec3 E[5];
    for (int i = 0; i < 5; i++){ M[i] = 0.; E[i] = vec3(0.); L[i] = FrL(vec3(0.), 0., vec2(0.), 1., 1.); }

    // ---- bare basalt, at two sizes so its plates never fall into step, with grit in the joints
    if (wS > .004){
      FrL a = frLerp(frTapUv(0., g, 6.3, .3), frTapUv(0., g + 11.3, 10.9, 1.9), smoothstep(.38, .62, n2));
      FrL b = frTapUv(1., g, 4.1, 1.1); b.c *= .8;
      L[0] = frOver(a, b, smoothstep(.62, .34, n1)*.6); L[0].c *= vec3(.8, .82, .9); M[0] = wS; }

    // ---- the meadow: dark soil under a carpet of moss, and the mycelium that lights it
    if (wb.r > .004){
      FrL so = frTapUv(1., g, 4.1, 1.1), mo = frTapUv(2., g, 5.2, 2.); mo.c *= mix(vec3(.5, .9, .76), vec3(.66, .84, .5), smoothstep(.36, .7, ffbm(g*.09 + 13.)))*(.8 + .4*fn(g*.6 + 29.)); so.c *= vec3(.86, .9, .95);
      float cover = smoothstep(.26, .5, ffbm(g*.13 + 41.) + (n3 - .5)*.2 + fray*.7);
      FrL m = frOver(so, mo, cover*.92);
      float mossy = smoothstep(.2, .6, cover);
      // the moss holds a little light of its own, in soft patches that breathe, and answers a tread; spore bodies wink in clusters
      float grown = smoothstep(.36, .62, ffbm(g*.085 + 71.));
      float lum = smoothstep(.42, .75, ffbm(g*.3 + 55.))*mo.h*mo.h*grown;
      float breath = mix(.5, 1., .5 + .5*sin(uTime*.8 - g.x*.33 + g.y*.24 + n2*7.));
      vec2 sq = mat2(.8, .6, -.6, .8)*g*4.7, si = floor(sq); float sh = fh(si + 3.7), sd = length(fract(sq) - .5 - (vec2(fh(si + 1.1), fh(si + 2.9)) - .5)*.84);
      float speck = smoothstep(mix(.05, .12, fh(si + 5.3)), .015, sd)*step(.72, sh)*smoothstep(.5, .72, fn(g*.42 + 19.))*(.3 + .7*pow(.5 + .5*sin(uTime*(.6 + sh*1.7) + sh*61.), 3.));
      vec3 fox = mix(vec3(.04, .8, .7), vec3(.2, 1., .56), fn(g*.2 + 61.));
      E[1] = fox*(lum*.16*breath + min(flare, 2.)*mo.h*mo.h*.18)*mossy + mix(fox, vec3(.5, 1., .9), .4)*speck*(.4 + flare*1.5)*(.25 + .75*mossy);
      L[1] = m; M[1] = wb.r; }

    // ---- the cinder reach: ropy crust, ash drifted into its lows, and seams of what is still molten beneath
    if (wb.g > .004){
      FrL cr = frLerp(frTapUv(3., g, 5.7, -.5), frTapUv(3., g + 23.7, 9.3, 1.3), smoothstep(.36, .64, n2)), as = frTapUv(4., g, 3.7, .8); cr.c *= vec3(.66, .62, .62); cr.r *= .82; as.c *= vec3(.52, .47, .45);
      FrL m = frOver(cr, as, smoothstep(.5, .62, ffbm(g*.3 + 23.))*.85);
      vec2 gj = g + jag, cc = frCells(gj*.4 + (vec2(fn(g*.8 + 2.), fn(g*.8 + 6.)) - .5)*.35), c2 = frCells(gj*1.15 + 7.3);
      // the crust is thin in patches; a seam is hot along some of its length, and breathes
      float T = thin*smoothstep(.3, .65, fn(g*.55 + vec2(uTime*.03, 5.)) + thin*.4)*(.75 + .25*sin(uTime*.7 + cc.y*30. + n2*9.)) + flare*.35*smoothstep(.1, .5, thin + .25);
      // a seam is no drawn line: it gapes and pinches along its length, and stretches of it have skinned over
      float sw = .004 + .034*pow(fn(g*.9 + 41.), 2.), open = smoothstep(.2, .55, fn(g*1.9 + 9.) + thin*.25);
      float core = smoothstep(sw, sw*.12, cc.x)*mix(.1, 1., open), halo = exp(-cc.x*16.)*mix(.35, 1., open), fine = smoothstep(.035, .0, c2.x)*smoothstep(.45, .9, thin)*smoothstep(.3, .6, fn(g*3.1 + 77.));
      E[2] = mix(vec3(1., .1, .015), vec3(1.5, .62, .16), clamp(T*core, 0., 1.))*(core*2. + halo*.25 + fine*.5)*T*T;
      m.c = mix(m.c, m.c*vec3(.45, .3, .28), halo*clamp(T*1.5, 0., 1.)); m.h -= core*.5;
      L[2] = m; M[2] = wb.g; }

    // ---- the crystal shelf: split slate under frost, sheets of dark glass
    if (wb.b > .004){
      FrL ba = frTapUv(0., g + 5.1, 7.3, .9), fs = frLerp(frTapUv(5., g, 7.4, -1.2), frTapUv(5., g + 9.1, 12.3, .7), smoothstep(.36, .64, n2)), gl = frTapUv(6., g, 5., 1.7);
      ba.c *= vec3(.82, .82, 1.02); fs.c = mix(fs.c, vec3(.2, .21, .25), .45)*vec3(.5, .52, .62); gl.c = vec3(dot(gl.c, vec3(.3, .45, .25)))*vec3(.5, .44, .74)*2.3; gl.r *= .55;
      fs = frOver(ba, fs, smoothstep(.36, .62, ffbm(g*.11 + 27.) + (n3 - .5)*.12)*.9);
      float sheet = smoothstep(.62, .72, ffbm(g*.15 + 61. + (n1 - .5)*1.3));
      FrL m = frOver(fs, gl, sheet*.8);
      // frost glitter: each grain catches the light for a moment
      vec2 kq = mat2(.8, .6, -.6, .8)*g*19., ki = floor(kq); float kh = fh(ki), frosty = (1. - sheet)*smoothstep(.35, .8, fs.h + n1*.4);
      float glit = step(.95, kh)*smoothstep(.4, .65, fn(g*.5 + 77.))*pow(max(0., sin(kh*40. + uTime*(.7 + kh*2.2) + dot(g, vec2(2.3, 1.7)))), 18.)*smoothstep(mix(.16, .32, fh(ki + 7.)), .05, length(fract(kq) - .5 - (vec2(fh(ki + 1.3), fh(ki + 4.1)) - .5)*.6));
      // and something violet shows in the joints between the plates, in places
      float seep = pow(1. - m.h, 5.)*smoothstep(.5, .72, ffbm(g*.12 + 71.))*(1. - sheet);
      E[3] = vec3(.75, .8, 1.3)*glit*(.22 + .6*frosty)*(1. + flare*2.) + vec3(.36, .1, .95)*seep*(.55 + .2*sin(uTime*1.1 + g.x*.4 + g.y*.3) + min(flare, 2.)*.8)
        + vec3(.2, .08, .52)*sheet*(.006 + .08*gl.h*gl.h*gl.h)*(1. + min(flare, 2.));
      L[3] = m; M[3] = wb.b; }

    // ---- the boneyard: grey meal over dark soil, strewn with splinters
    if (wb.a > .004){
      FrL du = frTapUv(4., g + 7.7, 6.8, 2.6), so = frTapUv(1., g + 3.1, 5.3, -.7); du.c = mix(du.c, vec3(.3), .3)*vec3(.96, .85, .68); du.n *= .5; so.c *= vec3(1.08, .96, .82);
      FrL m = frOver(du, so, smoothstep(.45, .7, ffbm(g*.33 + 91.))*.55);
      // where the meal lies deep the pan has dried and split into plates, no two quite the same grey
      vec2 pw = g + jag*.9 + (vec2(fn(g*.7 + 2.3), fn(g*.7 + 8.1)) - .5)*1.2, pc = frCells(pw*.42), p2 = frCells(pw*1.25 + 4.7);
      // a crack opens wide in one place and closes to a hair in the next; the plate's edge curls up pale beside it
      float cw = .006 + .034*fn(g*1.1 + 27.)*fn(g*.47 + 3.), held = smoothstep(.2, .5, fn(pw*.8 + 51.) + .22);
      float pan = smoothstep(.3, .5, ffbm(g*.07 + 47.) + fray*.3), crack = max(smoothstep(cw, cw*.2, pc.x)*held, smoothstep(.03, .0, p2.x)*.45*smoothstep(.3, .7, pc.y)*smoothstep(.35, .6, fn(g*2.3 + 61.)))*pan;
      m.c *= mix(1., .8 + .4*pc.y, pan*.7)*(1. + .14*smoothstep(.1, .03, pc.x)*held*pan*(1. - crack)); m.c = mix(m.c, m.c*.18, crack); m.h -= crack*.4;
      vec2 bq = g*3.3, bi = floor(bq); float bh = fh(bi + 9.1); vec2 bo = fract(bq) - .5 - (vec2(fh(bi + 4.1), fh(bi + 7.9)) - .5)*.5; float ba = bh*6.283;
      float fleck = step(.8, bh)*smoothstep(.02, .0, abs(dot(bo, vec2(cos(ba), sin(ba)))) - .012)*smoothstep(.2, .12, length(bo));
      m.c = mix(m.c, vec3(.46, .42, .34), fleck*.8); m.h += fleck*.3;
      L[4] = m; M[4] = wb.a; }

    // ---- one over another: where two grounds meet, each keeps the heights it holds
    float top = 0.; for (int i = 0; i < 5; i++){ M[i] = M[i] > .004 ? M[i] + L[i].h*.3 : 0.; top = max(top, M[i]); }
    FrL S = FrL(vec3(0.), 0., vec2(0.), 0., 0.); vec3 em = vec3(0.); float ws = 0.;
    for (int i = 0; i < 5; i++){ float w = max(M[i] - top + .24, 0.); if (w <= 0.) continue; ws += w; S.c += L[i].c*w; S.h += L[i].h*w; S.n += L[i].n*w; S.r += L[i].r*w; S.ao += L[i].ao*w; em += E[i]*w; }
    S.c /= ws; S.h /= ws; S.n /= ws; S.r /= ws; S.ao /= ws; em /= ws;
    // the land is not one colour over any distance
    S.c *= (.7 + .6*n2)*(.9 + .2*n3); S.c = mix(S.c, S.c*vec3(1.1, .96, .86), smoothstep(.42, .7, ffbm(g*.031 + 7.)));

    // ---- rain stands in every low the land has: broad shallow sheets of it, wider the wetter the night
    { float low = smoothstep(.4, .68, ffbm(g*.105 + 91.) + (n1 - .5)*.22 + (n2 - .5)*.3);
      wet = max(wet, uWet*(.16 + .56*low)*smoothstep(.2, 1.6, inland)*(1. - .8*wb.g*step(.5, thin))); }
    // ---- water in the hollows (ice on the shelf), with a damp margin around it and stones standing out of the shallows
    float damp = smoothstep(.03, .45, wet), water = smoothstep(.42, .66, wet - (S.h - .5)*.22);
    float icy = A.b/(A.r + A.b + A.a + 1e-3), ice = water*icy, wtr = water - ice;
    S.c *= 1. - .5*damp; S.r = mix(S.r, S.r*.5, damp*(1. - water));
    vec2 ic = ice > .01 ? frCells(g*.6 + (vec2(n3, n1) - .5)*.8 + 3.) : vec2(1.);
    float icl = smoothstep(.03, .0, ic.x)*.5;
    // clear ice is as dark as what lies under it; frost whitens it in blotches and along the margin
    float frost = clamp(smoothstep(.52, .78, ffbm(g*1.3 + 9.))*.8 + smoothstep(.72, .46, wet), 0., 1.);
    S.c = mix(S.c, vec3(.004, .009, .011), wtr*.94); S.c = mix(S.c, mix(vec3(.012, .02, .04)*(.5 + ic.y), vec3(.1, .125, .19)*(.6 + .6*n3), frost) + icl*.3*(1. - frost*.5), ice*.95);
    S.r = mix(S.r, .035, wtr); S.r = mix(S.r, mix(.06, .5, frost) + icl*.25, ice);
    em *= 1. - water; em += vec3(.03, .2, .19)*wtr*smoothstep(.75, .45, wet)*(.3 + .7*fn(g*1.3 + uTime*.1))*(.6 + flare*3.)*wb.r;
    em += vec3(.3, .09, .85)*ice*smoothstep(.45, .8, ffbm(g*.4 + 3.))*(.12 + min(flare, 2.)*.5);
    fgFlat = water; fgIce = ice; fgRefl = max(max(wtr*.86, ice*(.36 - .3*frost)), .1*(1. - S.r));
    diffuseColor.rgb = S.c*mix(1., S.ao, .65); fgEm = em; fgN = S.n; fgRough = S.r; }`,
  fsSurface: 'roughnessFactor = clamp(fgRough, .03, 1.); metalnessFactor = 0.;',
  fsNormal: /* glsl */ `{ vec3 N = normalize(vFrN);
    // water lies level and stirs; ice keeps half the relief of what it froze over, and does not move
    float still = fgFlat - fgIce*.5; N = normalize(N + vec3(fgN.x, 0., fgN.y)*1.25*(1. - still));
    // (and every drop that lands in it sends its ring out)
    vec3 rr = still > .05 && length(vViewPosition) < 46. ? rainRipple(vWPos.xz, uRain)*smoothstep(46., 30., length(vViewPosition)) : vec3(0.);
    N = normalize(mix(N, vec3(0., 1., 0.) + vec3(fn(vWPos.xz*2.1 + uTime*.25) - .5, 0., fn(vWPos.xz*2.3 - uTime*.2) - .5)*.035*(1. - fgIce) + vec3(rr.x, 0., rr.y)*.3*(1. - fgIce), still));
    normal = normalize((viewMatrix*vec4(N, 0.)).xyz); }`,
  fsEmissive: 'totalEmissiveRadiance += fgEm;',
  // (its own water is its own business: the rain that wets everything else only darkens it a little more)
  wet: 0.45,
};

/** The broken edge under the land: strata of basalt, and whatever the biome above lets hang, seep or freeze down it. */
const cliffPatch: Patch = {
  key: 'fraycliff',
  uniforms: { tFrC: tArrC, tFrN: tArrN, ...FRU },
  vsPars: 'varying vec3 vFrN; varying vec2 vFrUv;',
  vsMove: 'vFrN = normal; vFrUv = uv;',
  fsPars: LAYER_GLSL + 'vec3 fgEm; vec3 fgN; float fgRough;',
  fsAlbedo: /* glsl */ `{
    vec3 P = vWPos, N = normalize(vFrN); float dep = vFrUv.x;
    vec4 A = texture2D(tFrA, (P.xz - uFrRect.xy)*uFrRect.z);
    // the rock, from the two sides a face can show
    vec3 bw = pow(abs(N), vec3(4.)); float wx = bw.x/(bw.x + bw.z + 1e-4);
    vec2 pa = vec2(P.z, P.y*1.5), pb = vec2(P.x, P.y*1.5);
    frDx = dFdx(pa); frDy = dFdy(pa); FrL ra = frTapUv(0., pa, 6.1, .12);
    frDx = dFdx(pb); frDy = dFdy(pb); FrL rb = frTapUv(0., pb, 6.1, -.12);
    FrL R = frLerp(rb, ra, wx);
    float u = P.x - P.z, wob = fn(P.xz*.13 + 5.)*2.6 + fn(vec2(u*.7, P.y*.3))*.5;
    // beds: each a little lighter or darker than the next, with a dark parting between
    float bed = P.y*1.15 + wob, bi = floor(bed), bf = fract(bed), tone = fh(vec2(bi, 3.)), part = smoothstep(.12, .0, bf)*smoothstep(.35, .75, fh(vec2(bi, 9.)));
    vec3 c = R.c*vec3(.78, .8, .9)*(.55 + .7*tone)*(1. - .55*part)*(.6 + .7*ffbm(vec2(u*.16, P.y*.22) + 9.));
    c *= mix(1., .5, smoothstep(.5, 9., dep));
    float ledge = smoothstep(.45, .85, N.y);
    // meadow: moss over the lip and down the first beds, lit cords hanging in it
    float hang = A.r*smoothstep(2.6, .2, dep + (fn(vec2(u*.9, 2.))- .5)*2.2);
    c = mix(c, vec3(.03, .075, .06)*(.6 + .8*R.h), max(hang*.8, A.r*ledge*.6));
    float drip = pow(fn(vec2(u*4.5, P.y*.35 + 7.)), 9.)*smoothstep(3.5, .3, dep)*A.r;
    fgEm = vec3(.05, .85, .7)*(drip*.35 + hang*pow(frRidge(vec2(u, P.y)*2.3), 3.)*.1)*(.6 + .4*sin(uTime*.8 + u*.4));
    // cinder: the partings between beds are open and hot, deeper ones hotter
    float seam = part*A.g*smoothstep(.42, .7, fn(vec2(u*.35 + uTime*.02, bi*3.1)))*smoothstep(.3, 2.2, dep);
    fgEm += mix(vec3(1., .12, .02), vec3(1.4, .5, .12), seam)*seam*.9*(.75 + .25*sin(uTime*.9 + bi*2.));
    c = mix(c, c*vec3(.7, .5, .45), A.g*.5);
    // shelf: rime on every ledge and in the first metre, veins of crystal through the beds
    float rime = A.b*max(ledge, smoothstep(1.6, .0, dep + (R.h - .5)*1.2));
    c = mix(c, vec3(.13, .165, .26)*(.35 + 1.1*R.h), rime*.5);
    float kv = pow(1. - abs(fn(vec2(u*.5, P.y*.9) + 13.)*2. - 1.), 22.)*A.b*smoothstep(.4, .7, fn(vec2(u*.12, P.y*.2) + 3.));
    fgEm += vec3(.4, .12, 1.)*kv*.6;
    // boneyard: pale meal sifts down the face
    c = mix(c, vec3(.2, .185, .16)*(.6 + .6*R.h), A.a*max(ledge*.7, pow(fn(vec2(u*3.1, P.y*.25)), 4.)*smoothstep(5., .5, dep)));
    diffuseColor.rgb = c*mix(1., R.ao, .7);
    // the bed's parting is cut in, the rock's own relief laid over the face
    vec3 t1 = normalize(cross(vec3(0., 1., 0.), N) + vec3(1e-4, 0., 0.)), t2 = cross(N, t1);
    fgN = normalize(N + (t1*mix(R.n.x, -R.n.x, step(0., N.z*wx + N.x*(1. - wx))) + t2*R.n.y)*.9 - vec3(0., 1., 0.)*part*.55);
    fgRough = mix(R.r, .95, max(hang, A.a*.5)); fgRough = mix(fgRough, .35, rime*.5); }`,
  fsSurface: 'roughnessFactor = clamp(fgRough, .05, 1.); metalnessFactor = 0.;',
  fsNormal: 'normal = normalize((viewMatrix*vec4(fgN, 0.)).xyz);',
  fsEmissive: 'totalEmissiveRadiance += fgEm;',
};

/** Make the Fray's ground materials (once the tiling sets are loaded). */
export function groundMaterials(aniso: number): void {
  packLayers(aniso);
  FRU.tFrA.value = Field.tA; FRU.tFrB.value = Field.tB;
  const base = (): MeshStandardMaterial => new MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  regMat('fray_ground', patch(base(), groundPatch, Land.patch), 0, false, true);
  regMat('fray_cliff', patch(base(), cliffPatch), 0, false, true);
}

// ---------------------------------------------------------------------------------------------- the mesh
const G = 0.5, GN = Math.round(F_SIZE / G), CH = 32;
interface Bin { p: number[]; n: number[]; u: number[]; i: number[]; ids: Map<number, number> }
const newBin = (): Bin => ({ p: [], n: [], u: [], i: [], ids: new Map() });
const toMesh = (b: Bin, mat: string, group: Group): number => {
  if (!b.i.length) return 0;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(b.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(b.n), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(b.u), 2));
  g.setIndex(new BufferAttribute(b.p.length / 3 > 65535 ? new Uint32Array(b.i) : new Uint16Array(b.i), 1));
  const m = new Mesh(g, MATS[mat].m); m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false;
  // (the rain lands on it: world/rain.ts)
  m.layers.enable(RAIN_LAYER); m.renderOrder = 4;
  group.add(m);
  return b.i.length / 3;
};

/** Rings of the cliff: how far down each sits, as a share of the cliff's depth there. */
const RINGS = [0, 0.018, 0.045, 0.085, 0.14, 0.2, 0.28, 0.38, 0.5, 0.64, 0.8, 1];

/**
 * Build the ground under `group`: the top as a half-metre grid cut along the shore (marching squares over the field,
 * so the outline is the field's own and not a staircase), in chunks; and under each stretch of shore that faces the
 * camera, a wall that steps back bed by bed as it drops and curls in under the land. Returns the triangle count.
 */
export function buildGround(group: Group): number {
  const s = new Float32Array((GN + 1) * (GN + 1));
  for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) s[j * (GN + 1) + i] = Field.edge(F_X0 + i * G, F_Z0 + j * G);
  const tops = new Map<number, Bin>(), cliffs = new Map<number, Bin>();
  const binOf = (m: Map<number, Bin>, ci: number, cj: number): Bin => { const k = cj * 64 + ci; let b = m.get(k); if (!b) { b = newBin(); m.set(k, b); } return b; };
  const e = 0.3;
  const topVert = (b: Bin, id: number, x: number, z: number): number => {
    let v = b.ids.get(id); if (v !== undefined) return v;
    v = b.p.length / 3;
    const hx = (Field.y(x + e, z) - Field.y(x - e, z)) / (2 * e), hz = (Field.y(x, z + e) - Field.y(x, z - e)) / (2 * e), l = Math.hypot(hx, 1, hz);
    b.p.push(x, Field.y(x, z), z); b.n.push(-hx / l, 1 / l, -hz / l); b.u.push(x, z); b.ids.set(id, v);
    return v;
  };
  /** The column of cliff vertices under a point of the shore: made once per chunk, shared by the two spans that meet there. */
  const cliffCol = (b: Bin, id: number, x: number, z: number): number => {
    let v = b.ids.get(id); if (v !== undefined) return v;
    v = b.p.length / 3; b.ids.set(id, v);
    // outward, by the field's own slope
    let nx = Field.edge(x + 0.4, z) - Field.edge(x - 0.4, z), nz = Field.edge(x, z + 0.4) - Field.edge(x, z - 0.4); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    // how much land stands behind this point: a bridge is a beam, an island's flank is deep
    let thick = 0;
    for (const d of [1.5, 3, 5, 8, 12]) thick = Math.max(thick, Math.min(-Field.edge(x - nx * d, z - nz * d), d));
    const depth = (1.6 + thick * 1.05) * (0.75 + 0.5 * vnoise(x * 0.11, z * 0.11, 51)), reach = thick * 0.9, y0 = Field.y(x, z);
    const wob = vnoise(x * 0.13 + 5, z * 0.13 + 5, 52) * 2.6;
    const col: number[] = [];
    for (let r = 0; r < RINGS.length; r++) {
      const q = RINGS[r];
      let dep = depth * Math.pow(q, 0.9), inw = reach * Math.pow(q, 2.3);
      if (r > 0) {
        // the lip overhangs; below it each bed stands a little out from or back of the last, and the face is lumpy
        const y = y0 - dep, bed = Math.floor(y * 1.15 + wob), lump = vnoise(x * 0.42 + r * 1.7, z * 0.42 - r * 1.3, 53) - 0.5;
        inw += (r <= 2 ? -0.22 : (vnoise(bed * 7.3, 0.5, 54) - 0.5) * 0.9 * Math.min(1, dep)) + lump * Math.min(1.2, dep * 0.8) * (1 - q * 0.4);
        if (r === RINGS.length - 1) dep += vnoise(x * 0.75, z * 0.75, 55) ** 2 * 3.5;
      }
      col.push(x - nx * inw, y0 - dep, z - nz * inw);
    }
    for (let r = 0; r < RINGS.length; r++) {
      const a = Math.max(0, r - 1), c = Math.min(RINGS.length - 1, r + 1);
      const tx = col[c * 3] - col[a * 3], ty = col[c * 3 + 1] - col[a * 3 + 1], tz = col[c * 3 + 2] - col[a * 3 + 2];
      // the face's normal: square to the run of the shore and to the fall of the wall
      let mx = ty * nx, my = -(tx * nx + tz * nz), mz = ty * nz; const ml = Math.hypot(mx, my, mz) || 1; mx /= -ml; my /= -ml; mz /= -ml;
      if (mx * nx + mz * nz < 0) { mx = -mx; my = -my; mz = -mz; }
      b.p.push(col[r * 3], col[r * 3 + 1], col[r * 3 + 2]); b.n.push(mx, my, mz); b.u.push(y0 - col[r * 3 + 1], RINGS[r]);
    }
    return v;
  };
  const W = GN + 1;
  const cx = [0, 1, 1, 0], cz = [0, 0, 1, 1], poly: number[] = [], cuts: number[] = [];
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const sv = [s[j * W + i], s[j * W + i + 1], s[(j + 1) * W + i + 1], s[(j + 1) * W + i]];
    const inside = (sv[0] < 0 ? 1 : 0) + (sv[1] < 0 ? 1 : 0) + (sv[2] < 0 ? 1 : 0) + (sv[3] < 0 ? 1 : 0);
    if (!inside) continue;
    const ci = Math.floor(i / CH), cj = Math.floor(j / CH), b = binOf(tops, ci, cj);
    poly.length = 0; cuts.length = 0;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) & 3, ia = i + cx[k], ja = j + cz[k], ib = i + cx[k2], jb = j + cz[k2];
      if (sv[k] < 0) poly.push(topVert(b, (ja * W + ia) * 3, F_X0 + ia * G, F_Z0 + ja * G));
      if (sv[k] < 0 !== sv[k2] < 0) {
        // where the shore crosses this side of the cell
        const t = sv[k] / (sv[k] - sv[k2]), x = F_X0 + (ia + (ib - ia) * t) * G, z = F_Z0 + (ja + (jb - ja) * t) * G;
        const id = (Math.min(ja, jb) * W + Math.min(ia, ib)) * 3 + (ja === jb ? 1 : 2);
        poly.push(topVert(b, id, x, z)); cuts.push(id, x, z);
      }
    }
    for (let k = 1; k < poly.length - 1; k++) b.i.push(poly[0], poly[k + 1], poly[k]);
    // the wall under each cut (two cuts in a cell make one span; four make two, paired round whichever corners are off the land)
    if (cuts.length === 12 && sv[0] >= 0) cuts.push(cuts.shift()!, cuts.shift()!, cuts.shift()!);
    for (let k = 0; k + 5 < cuts.length; k += 6) {
      const ax = cuts[k + 1], az = cuts[k + 2], bx = cuts[k + 4], bz = cuts[k + 5], mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const nx = Field.edge(mx + 0.4, mz) - Field.edge(mx - 0.4, mz), nz = Field.edge(mx, mz + 0.4) - Field.edge(mx, mz - 0.4);
      const cb = binOf(cliffs, ci, cj), va = cliffCol(cb, cuts[k], ax, az), vb = cliffCol(cb, cuts[k + 3], bx, bz);
      const flip = (bx - ax) * nz - (bz - az) * nx > 0;
      for (let r = 0; r < RINGS.length - 1; r++) {
        const a0 = va + r, a1 = va + r + 1, b0 = vb + r, b1 = vb + r + 1;
        if (flip) cb.i.push(a0, a1, b0, b0, a1, b1); else cb.i.push(a0, b0, a1, b0, b1, a1);
      }
    }
  }
  let tris = 0;
  for (const b of tops.values()) tris += toMesh(b, 'fray_ground', group);
  for (const b of cliffs.values()) tris += toMesh(b, 'fray_cliff', group);
  return tris;
}
