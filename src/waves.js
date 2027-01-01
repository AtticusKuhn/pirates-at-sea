// One wave definition, used both by the ocean shader and by the ship's bobbing.
import { depthAt, smoothstep, ISLAND, SIZE, MAX_DEPTH } from './terrain.js';

const SHELTER = 0.22, OPEN = 10; // waves shrink to this fraction at the shore, from this depth inwards
const defs = [ // wavelength, amplitude, direction (radians)
  [71, 0.62, 0.3], [43, 0.38, 0.95], [27, 0.22, -0.4], [15, 0.1, 1.7], [9, 0.05, 2.6],
];
const waves = defs.map(([len, amp, dir]) => {
  const k = (2 * Math.PI) / len;
  return { amp, kx: k * Math.cos(dir), kz: k * Math.sin(dir), w: Math.sqrt(9.8 * k) * 0.75 };
});

export function waveHeight(x, z, t) {
  let h = 0;
  for (const w of waves) h += w.amp * Math.sin(w.kx * x + w.kz * z - w.w * t);
  return h * (SHELTER + (1 - SHELTER) * smoothstep(0, OPEN, depthAt(x, z)));
}

// GLSL: seaDepth(p), and waves(p, t) which returns (height, dh/dx, dh/dz)
const f = (n) => n.toFixed(6);
export const waveGLSL = `
uniform sampler2D depths;
float seaDepth(vec2 p) {
  vec2 q = (p - vec2(${f(ISLAND.x)}, ${f(ISLAND.z)}) + ${f(SIZE / 2 + 0.5)}) / ${f(SIZE)};
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return ${f(MAX_DEPTH)};
  return textureLod(depths, q, 0.0).r * ${f(MAX_DEPTH)};
}
vec3 waves(vec2 p, float t) {
  vec3 r = vec3(0.0); float a;
  ${waves.map((w) => `a = ${f(w.kx)}*p.x + ${f(w.kz)}*p.y - ${f(w.w)}*t;
  r += ${f(w.amp)} * vec3(sin(a), ${f(w.kx)}*cos(a), ${f(w.kz)}*cos(a));`).join('\n  ')}
  return r * mix(${f(SHELTER)}, 1.0, smoothstep(0.0, ${f(OPEN)}, seaDepth(p)));
}`;
