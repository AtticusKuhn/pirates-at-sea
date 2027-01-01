// The lie of the land: the island's ground height, and the depth of the sea around it.
// Shared by the island's blocks, the ship's keel, the waves and the ocean shader.
// Here u and v are blocks east and south of the island's middle.

export const ISLAND = { x: 60, z: -330 };
export const TEMPLE = { u: 0, v: -16 };  // middle of the ziggurat...
export const PLATEAU = 6;                // ...and the level ground it stands on
export const SIZE = 256;                 // the map is this many blocks square
export const LIFT = 0.4;                 // land sits this far above whole blocks, clear of the ripples
export const MAX_DEPTH = 15;             // deep water; the seabed is not modelled below this

// Repeatable randomness, so it is the same island every time
export function hash(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), s = (t) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}
export const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Roughly how many blocks inland a point is (negative = out at sea)
export function inland(u, v) {
  const a = Math.atan2(v, u);
  const coast = 78 + 7 * Math.sin(2 * a + 1) + 5 * Math.sin(3 * a + 2.2) + 3 * Math.sin(5 * a) - Math.hypot(u, v);
  const cove = Math.hypot(u - 6, v - 84) - 30; // a bite out of the south coast to land in
  const k = Math.max(0, 1 - Math.abs(coast - cove) / 10);
  return Math.min(coast, cove) - k * k * 2.5 + (noise(u / 9 + 50, v / 9 + 50) - 0.5) * 4;
}

const ROCKS = [[47, 91, 3.5, 5], [52, 86, 1.5, 3], [-52, 82, 3, 5], [93, 22, 4, 6], [-90, -38, 5, 6], [-96, -30, 2, 4], [34, -91, 3, 5]];
export const rockAt = (u, v) => Math.max(...ROCKS.map(([x, z, h, r]) => h - ((u - x) ** 2 + (v - z) ** 2) * (h + 2) / (r * r)));

function height(u, v) {
  const e = inland(u, v);
  let h = e < 0 ? e * 0.4 : Math.min(e, 14) * 0.16;
  h += smoothstep(14, 45, e) * (3 + 5 * noise(u / 22, v / 22));
  const flat = 1 - smoothstep(28, 42, Math.max(Math.abs(u - TEMPLE.u), Math.abs(v - TEMPLE.v)));
  return Math.max(h + (PLATEAU - h) * flat, rockAt(u, v));
}

const tops = new Int8Array(SIZE * SIZE);          // ground level, in whole blocks
export const depths = new Uint8Array(SIZE * SIZE); // sea depth, 255 = MAX_DEPTH
for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
  const u = i - SIZE / 2, v = j - SIZE / 2, h = height(u, v);
  tops[j * SIZE + i] = Math.max(-MAX_DEPTH - 1, Math.round(h));
  const deep = Math.max(-h - 0.5, MAX_DEPTH * smoothstep(110, 126, Math.max(Math.abs(u), Math.abs(v))));
  depths[j * SIZE + i] = Math.max(0, Math.min(1, deep / MAX_DEPTH)) * 255;
}

// Level of the ground's top face at a block, before LIFT
export function topAt(u, v) {
  const i = u + SIZE / 2, j = v + SIZE / 2;
  return i >= 0 && j >= 0 && i < SIZE && j < SIZE ? tops[j * SIZE + i] : -MAX_DEPTH - 1;
}
export const groundAt = (x, z) => topAt(Math.round(x) - ISLAND.x, Math.round(z) - ISLAND.z) + LIFT;

// Smooth water depth at a point in the world: 0 on land, MAX_DEPTH out at sea
export function depthAt(x, z) {
  const a = x - ISLAND.x + SIZE / 2, b = z - ISLAND.z + SIZE / 2, i = Math.floor(a), j = Math.floor(b);
  if (i < 0 || j < 0 || i >= SIZE - 1 || j >= SIZE - 1) return MAX_DEPTH;
  const f = a - i, g = b - j, k = j * SIZE + i;
  return ((depths[k] * (1 - f) + depths[k + 1] * f) * (1 - g) +
    (depths[k + SIZE] * (1 - f) + depths[k + SIZE + 1] * f) * g) * MAX_DEPTH / 255;
}

// The trail from the cove up to the temple steps
export const onTrail = (u, v) => v > 10 && v < 56 && Math.abs(u - (v - 11) * 0.15 - 3 * Math.sin((v - 11) / 8)) < 1.8;
