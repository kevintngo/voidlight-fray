// Contact shade: the dark a body keeps on the ground it stands on. The key light's shadow map says where a body
// stands between the ground and the key; it says nothing of the sky's light or the lamps', which have no shadows, so
// a creature in fill light alone seemed to float. Here each body near the knight is a few spheres, and the ground
// works out for itself how much of what is above it each one covers: a tight dark under a foot, a wide faint one under
// what hovers.
import { Vector4, type IUniform } from 'three';

export const OCC_N = 24;
/** uOcc: (x, y, z, r squared) of each sphere; unused ones lie far below with no size. */
export const OCC_U: { uOcc: IUniform<Vector4[]> } = { uOcc: { value: Array.from({ length: OCC_N }, () => new Vector4(0, -1000, 0, 0)) } };

/** occAt(p, n): the share of light left at p (world), on a surface facing n (world). */
export const OCC_PARS = /* glsl */ `
uniform vec4 uOcc[${OCC_N}];
float occAt(vec3 p, vec3 n){
  float k = 1.;
  for (int i = 0; i < ${OCC_N}; i++){
    vec3 d = uOcc[i].xyz - p; float l2 = dot(d, d) + 1e-4;
    k *= 1. - min(uOcc[i].w*max(dot(n, d), 0.)/(l2*sqrt(l2)), .8);
  }
  return k;
}
`;

let used = 0;
export const Contact = {
  begin(): void { used = 0; },
  /** A sphere of radius r at (x, y, z). The nearest to the knight are put first; what does not fit is left out. */
  put(x: number, y: number, z: number, r: number): void {
    if (used < OCC_N) OCC_U.uOcc.value[used++].set(x, y, z, r * r);
  },
  end(): void { for (let i = used; i < OCC_N; i++) OCC_U.uOcc.value[i].set(0, -1000, 0, 0); },
};
