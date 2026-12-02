// Stone, as the Fray's rocks wear it. A generated model brings its shape and a painted skin that goes soft at arm's
// length; what makes rock read as rock is laid over that skin here, in the world's own space, so that no two boulders
// carry the same marks: the grain and fracture of the land's own rock at two sizes, staining that runs through a whole
// outcrop and streaks down its steep faces, whatever the ground it stands in drops on its upward faces (moss, ash,
// rime, bone meal), and a dark, soiled foot where it goes into the ground.
import { Vector4, type IUniform } from 'three';
import { ASSETS } from '../../engine/assets';
import { patch, type Patch } from '../../engine/materials';
import { FRU, LAYER_U, layerOf } from './ground';

/** Which of the land's sets a model's stone is cut from, the size of one repeat (m), how deep its relief, how much settles on it. */
type Stone = readonly [layer: Parameters<typeof layerOf>[0], size: number, relief: number, cover: number];
const STONES: Record<string, Stone> = {
  boulder_a: ['basalt', 1.9, 1.7, 1], boulder_b: ['basalt', 1.6, 1.7, 1], floating_rock: ['basalt', 2.7, 1.4, 0.6],
  monolith: ['frostslate', 2.3, 1.1, 0.7], basalt_columns_a: ['basalt', 1.5, 1.1, 0.8], basalt_columns_b: ['basalt', 1.5, 1.1, 0.8],
  fumarole: ['lavacrust', 1.9, 0.8, 0.5], lava_rock: ['lavacrust', 2.1, 0.8, 0.45], petrified_tree: ['basalt', 1.2, 0.5, 0.4],
  leviathan_skull: ['regolith', 1.7, 0.6, 0.8], rib_arch: ['regolith', 1.5, 0.6, 0.6], husk_shell: ['regolith', 1.3, 0.5, 0.7],
  rubble: ['regolith', 1.3, 0.5, 0.7],
  sea_stack: ['basalt', 3.1, 1.5, 0.6], rock_arch: ['basalt', 2.9, 1.4, 0.6], shard_field: ['frostslate', 2, 1, 0.6],
  titan_claw: ['regolith', 1.9, 0.6, 0.6], spine_run: ['regolith', 1.6, 0.6, 0.6],
};

const stonePatch = (st: Stone): Patch => ({
  key: 'fraystone',
  uniforms: { ...LAYER_U, tFrA: FRU.tFrA, tFrB: FRU.tFrB, uFrRect: FRU.uFrRect, uRk: { value: new Vector4(layerOf(st[0]), st[1], st[2], st[3]) } as IUniform<Vector4> },
  fsPars: /* glsl */ `uniform highp sampler2DArray tFrC, tFrN; uniform sampler2D tFrA, tFrB; uniform vec4 uFrRect, uRk; uniform float uFrLum[${LAYER_U.uFrLum.value.length}];
    vec3 rkN; float rkRough, rkSoft;`,
  fsAlbedo: /* glsl */ `{
    vec3 P = vWPos, N = inverseTransformDirection(normalize(vNormal), viewMatrix);
    vec3 bw = pow(abs(N), vec3(5.)); bw /= bw.x + bw.y + bw.z;
    // the three faces a rock can show, each set off from the others so their repeats never meet
    float S = uRk.y, L = uRk.x;
    vec3 ua = vec3(P.zy/S + .37, L), ub = vec3(P.xz/S + .11, L), uc = vec3(P.xy/S + .73, L);
    vec4 ca = texture(tFrC, ua), cb = texture(tFrC, ub), cc = texture(tFrC, uc), na = texture(tFrN, ua), nb = texture(tFrN, ub), nc = texture(tFrN, uc);
    vec4 c = ca*bw.x + cb*bw.y + cc*bw.z, n = na*bw.x + nb*bw.y + nc*bw.z;
    // the same rock four times the size: the fractures a whole outcrop breaks along
    vec4 big = texture(tFrC, vec3(P.zy/(S*4.3) + .61, L))*bw.x + texture(tFrC, vec3(P.xz/(S*4.3) + .29, L))*bw.y + texture(tFrC, vec3(P.xy/(S*4.3) + .83, L))*bw.z;
    float avg = uFrLum[int(L + .5)], lum = dot(c.rgb, vec3(.3, .5, .2))/avg, lumB = dot(big.rgb, vec3(.3, .5, .2))/avg;
    vec3 base = diffuseColor.rgb;
    // grain and fracture over the painted skin; the joints go dark
    vec3 k = base*clamp(mix(1., lum, .85)*mix(1., lumB, .55), .25, 2.4)*mix(.6, 1.1, smoothstep(.08, .55, c.a))*mix(.72, 1.06, smoothstep(.15, .6, big.a));
    k = mix(k, c.rgb*dot(base, vec3(.3, .5, .2))/avg, .25);
    // no outcrop is one colour: a slow drift through the whole of it, a warm stain in places, and dark runs down what is steep
    float m1 = ffbm(P.xz*.33 + P.y*.21 + 3.), m2 = fn(vec2(P.x + P.z, P.y*1.7)*.55 + 11.), run = fn(vec2((P.x - P.z)*2.6, P.y*.3) + 5.);
    k *= .9 + .62*m1; k = mix(k, k*vec3(1.2, 1., .78), smoothstep(.52, .8, m2)*.5);
    k *= 1. - .35*smoothstep(.55, .85, run)*(1. - abs(N.y))*smoothstep(.3, .7, m1);
    // what the ground it stands in lets settle on it: on what faces up, and in the hollows first
    vec2 fu = (P.xz - uFrRect.xy)*uFrRect.z; vec4 A = texture2D(tFrA, fu);
    float mossy = step(max(A.g, A.a), A.r), up = smoothstep(.38, .82, N.y + (.5 - c.a)*.55 + (m1 - .5)*.5)*uRk.w;
    vec4 lay = texture(tFrC, vec3(P.xz/2.7 + .5, mix(4., 2., mossy)));
    vec3 moss = lay.rgb*vec3(.42, .78, .62)*.8, ash = lay.rgb*vec3(.5, .46, .44), rime = vec3(.34, .39, .52)*(.5 + .8*c.a), meal = lay.rgb*vec3(.92, .82, .66);
    float wsum = A.r + A.g + A.b + A.a + 1e-3;
    vec3 cov = (moss*A.r + ash*A.g + rime*A.b + meal*A.a)/wsum;
    float amt = up*clamp(A.r*.95 + A.g*.7 + A.b*.8 + A.a*.8, 0., 1.);
    // and its foot: soiled and dark where it goes into the ground
    float gy = texture2D(tFrB, fu).r*12. - 6., foot = smoothstep(.5, .03, abs(P.y - gy) + (c.a - .5)*.35 + (m1 - .5)*.3)*step(.02, wsum);
    k = mix(k, cov, amt*.86); k = mix(k, mix(cov, k, .35)*.55, foot*.8);
    diffuseColor.rgb = k;
    vec2 pa = na.xy*2. - 1., pb = nb.xy*2. - 1., pc = nc.xy*2. - 1.;
    rkN = (vec3(0., pa.y, pa.x)*bw.x + vec3(pb.x, 0., pb.y)*bw.y + vec3(pc.x, pc.y, 0.)*bw.z)*uRk.z*(1. - amt*.6);
    rkRough = mix(n.z, mix(.96, .42, A.b/wsum), amt); rkSoft = max(amt, foot); }`,
  fsSurface: 'roughnessFactor = clamp(mix(roughnessFactor, rkRough, .7), .08, 1.); metalnessFactor *= .3*(1. - rkSoft);',
  fsNormal: 'normal = normalize(normal + (viewMatrix*vec4(rkN, 0.)).xyz);',
});

/** Lay the land's stone over every rock model the Fray stands (once the ground's sets are packed). */
export function dressStone(): void {
  for (const id in STONES) for (const p of ASSETS[id]?.parts ?? []) {
    if (p.mat.userData.stone) continue;
    p.mat.userData.stone = true;
    patch(p.mat, stonePatch(STONES[id]));
  }
}
