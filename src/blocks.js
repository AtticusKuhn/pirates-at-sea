// Block types and the voxel mesher. A block at (x,y,z) fills
// [x-.5,x+.5] x [y,y+1] x [z-.5,z+.5] in ship space.
import * as THREE from 'three';

// tile: texture index, mass: weight, step: you can walk up onto it without jumping,
// hidden: solid but not drawn (the finer detail mesh shows something there instead),
// soft: drawn, but you can push through it
export const TYPES = {
  hull:    { tile: 0, mass: 1 },
  dark:    { tile: 1, mass: 1 },
  deck:    { tile: 2, mass: 1, step: true },
  log:     { tile: 3, mass: 1.2 },
  sail:    { tile: 4, mass: 0.1 },
  gold:    { tile: 5, mass: 1 },
  lantern: { tile: 6, mass: 0.5 },
  rudder:  { tile: 7, mass: 1 },
  paint:   { tile: 8, mass: 1 },
  iron:    { tile: 9, mass: 3 },
  window:  { tile: 10, mass: 0.6 },
  port:    { tile: 11, mass: 1 },
  rope:    { tile: 12, mass: 0.1 },
  grate:   { tile: 13, mass: 0.8, step: true },
  rail:    { tile: 5, mass: 0.3, hidden: true },
  // The island. Similar colours share pairs of tiles, which blend in the far distance.
  sand:    { tile: 30, mass: 1.5, step: true },
  trail:   { tile: 15, mass: 1.5, step: true },
  grass:   { tile: 16, mass: 1.5, step: true },
  litter:  { tile: 17, mass: 1.5, step: true },
  leafDark:  { tile: 18, mass: 0.1, step: true },
  leafMid:   { tile: 19, mass: 0.1, step: true },
  leafOlive: { tile: 20, mass: 0.1, step: true },
  frond:     { tile: 21, mass: 0.1 },
  bushDark:  { tile: 18, mass: 0.1, soft: true },
  bushMid:   { tile: 19, mass: 0.1, soft: true },
  stone:   { tile: 22, mass: 2.5, step: true },
  mossy:   { tile: 23, mass: 2.5, step: true },
  carved:  { tile: 24, mass: 2.5, step: true },
  rock:    { tile: 25, mass: 2.5, step: true },
  trunk:   { tile: 26, mass: 1.2 },
  palm:    { tile: 27, mass: 1 },
  palmWood: { tile: 27, mass: 1, hidden: true },
  flower:  { tile: 28, mass: 0.1 },
  petal:   { tile: 14, mass: 0.1 },
};

export const key = (x, y, z) => `${x},${y},${z}`;

const TILES = 32; // a power of two, so distant mipmaps don't blend neighbouring tiles

function makeAtlas() {
  const S = 16, N = TILES;
  const c = document.createElement('canvas');
  c.width = S * N; c.height = S;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const px = (tile, x, y, rgb, k) => {
    g.fillStyle = `rgb(${rgb.map((v) => Math.min(255, Math.round(v * k))).join()})`;
    g.fillRect(tile * S + x, y, 1, 1);
  };
  const planks = (tile, rgb, gap) => {
    for (let y = 0; y < S; y++) {
      const row = y >> 2, joint = (row * 7 + 3) % S, tone = 0.94 + (row % 3) * 0.05;
      for (let x = 0; x < S; x++) {
        const seam = y % 4 === 3 || x === joint;
        px(tile, x, y, rgb, seam ? gap : tone + rnd() * 0.08);
      }
    }
  };
  planks(0, [158, 104, 58], 0.72);
  planks(1, [96, 60, 40], 0.7);
  planks(2, [196, 145, 88], 0.78);
  planks(8, [158, 32, 36], 0.76);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    px(3, x, y, [112, 72, 46], x % 5 === 0 ? 0.78 : 0.95 + rnd() * 0.12);
    px(4, x, y, [172, 26, 36], y % 8 === 7 ? 0.88 : 0.95 + rnd() * 0.08);
    px(5, x, y, [226, 174, 58], x === 0 || y === 0 || x === 15 || y === 15 ? 0.8 : 0.97 + rnd() * 0.1);
    const frame = x < 2 || y < 2 || x > 13 || y > 13;
    px(6, x, y, frame ? [60, 50, 48] : [255, 206, 104], frame ? 1 : 0.95 + rnd() * 0.05);
    px(7, x, y, frame ? [214, 160, 50] : [122, 50, 42], 0.95 + rnd() * 0.1);
    px(9, x, y, [52, 54, 62], 0.9 + rnd() * 0.2);
    const edge = x < 2 || y < 2 || x > 13 || y > 13, lead = (x + y) % 5 === 0 || (x - y + 15) % 5 === 0;
    px(10, x, y, edge ? [226, 174, 58] : lead ? [58, 62, 74] : [138, 164, 176], 0.94 + rnd() * 0.1);
    const ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    px(11, x, y, ring > 6 ? [158, 32, 36] : ring > 3 ? [226, 174, 58] : [34, 26, 28], 0.94 + rnd() * 0.08);
    px(12, x, y, [214, 180, 112], (x + y) % 4 === 0 ? 0.8 : 0.96 + rnd() * 0.08);
    px(13, x, y, x % 4 < 2 || y % 4 < 2 ? [122, 78, 46] : [38, 26, 22], 0.94 + rnd() * 0.1);
  }
  const speckle = (tile, colors, lo = 0.93, hi = 1.07) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      px(tile, x, y, colors[Math.floor(rnd() * colors.length)], lo + rnd() * (hi - lo));
    }
  };
  // Sand fills the tiles either side too: any bleeding at the edges shows up on a bright beach
  for (const tile of [29, 30, 31]) speckle(tile, [[236, 208, 148], [236, 208, 148], [242, 216, 160], [224, 192, 130]], 0.97, 1.03);
  speckle(15, [[196, 160, 106], [184, 146, 94], [206, 172, 118]]);
  speckle(16, [[84, 128, 52], [72, 114, 46], [98, 140, 58]]);
  speckle(17, [[78, 104, 48], [96, 84, 50], [66, 96, 44], [84, 112, 50]]);
  // Leaves: little lit sprigs over deep shadow
  const leaves = (tile, dark, mid, lit) => {
    speckle(tile, [dark, mid, mid]);
    for (let i = 0; i < 20; i++) {
      const x = Math.floor(rnd() * 15), y = Math.floor(rnd() * 15);
      px(tile, x, y, lit, 1); px(tile, x + 1, y, lit, 0.92); px(tile, x, y + 1, mid, 1.05); px(tile, x + 1, y + 1, dark, 0.85);
    }
  };
  leaves(18, [24, 66, 42], [34, 86, 48], [56, 116, 58]);
  leaves(19, [40, 90, 40], [58, 116, 46], [92, 150, 58]);
  leaves(20, [74, 104, 38], [104, 132, 44], [150, 164, 58]);
  leaves(21, [48, 106, 44], [76, 140, 52], [124, 176, 68]);
  // Cut stone in two staggered courses
  const masonry = (tile, moss) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const seam = y % 8 === 7 || (x + (y >> 3) * 8) % 16 === 15;
      const green = rnd() < moss * (y < 6 ? 1.5 : 0.8);
      px(tile, x, y, green ? [94, 116, 62] : [176, 162, 132], seam ? 0.72 : 0.92 + rnd() * 0.12);
    }
  };
  masonry(22, 0.02); masonry(23, 0.45);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // A square spiral, cut into the edging stones
    const ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    const cut = (ring > 5 && ring < 6 && !(x < 4 && y > 8)) || (ring > 2 && ring < 3 && !(x > 8 && y < 7)) || (x === 2 && y === 9);
    px(24, x, y, [200, 184, 148], cut ? 0.66 : ring > 7 ? 0.84 : 0.95 + rnd() * 0.08);
    px(25, x, y, [132, 124, 116], 0.86 + rnd() * 0.2 - (rnd() < 0.08 ? 0.15 : 0));
    px(26, x, y, [104, 76, 50], x % 4 === 0 ? 0.72 : 0.92 + rnd() * 0.16);
    px(27, x, y, [156, 118, 76], y % 5 === 4 ? 0.7 : 0.92 + rnd() * 0.14);
    px(28, x, y, [222, 72, 72], 0.9 + rnd() * 0.15);
    px(14, x, y, [240, 170, 70], 0.9 + rnd() * 0.12);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let material;
export function blockMaterial() {
  return (material ??= new THREE.MeshLambertMaterial({ map: makeAtlas(), vertexColors: true }));
}

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export function meshBlocks(blocks) {
  const map = new Map([...blocks].filter(([, b]) => !TYPES[b.type].hidden));
  return meshFaces(map.values(), (x, y, z) => map.has(key(x, y, z)));
}

// Emits only exposed faces, with Minecraft-style corner darkening. has(x,y,z) says whether
// a block is drawn there; light(x,y,z) can dim the faces that open onto a space.
export function meshFaces(blocks, has, light = () => 1) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  for (const b of blocks) {
    for (const n of DIRS) {
      if (has(b.x + n[0], b.y + n[1], b.z + n[2])) continue;
      const lit = light(b.x + n[0], b.y + n[1], b.z + n[2]);
      // v is "up" in the texture, u = v x n so that (u,v,n) is right-handed
      const v = n[1] ? [0, 0, -n[1]] : [0, 1, 0];
      const u = [v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]];
      const base = pos.length / 3, ao = [];
      const h = Math.abs(Math.sin(b.x * 12.9 + b.y * 78.2 + b.z * 37.7) * 43758.5) % 1;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let i = 0; i < 3; i++) pos.push([b.x, b.y + 0.5, b.z][i] + (n[i] + u[i] * su + v[i] * sv) / 2);
        nor.push(...n);
        uv.push((TYPES[b.type].tile + 0.5 + su * 0.498) / TILES, 0.5 + sv * 0.498); // inset: no bleeding
        const at = (a, c) => has(...[b.x, b.y, b.z].map((p, i) => p + n[i] + u[i] * a + v[i] * c));
        const s1 = at(su, 0), s2 = at(0, sv);
        const occ = s1 && s2 ? 3 : s1 + s2 + at(su, sv);
        ao.push(occ);
        const k = (1 - occ * 0.16) * (0.93 + h * 0.07) * lit;
        col.push(k, k, k);
      }
      // flip the quad so the shading interpolates cleanly
      const q = ao[0] + ao[2] > ao[1] + ao[3] ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
      idx.push(...q.map((i) => base + i));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, blockMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
