// The jungle island: sand, dense forest, and a stepped temple in the middle.
// Ground, trees and temple are whole blocks in one grid, which is also what you
// collide with. Palms and undergrowth are finer models, stamped out many times.
import * as THREE from 'three';
import { TYPES, key, meshBlocks, meshFaces, blockMaterial } from './blocks.js';
import { ISLAND, TEMPLE, PLATEAU, SIZE, LIFT, topAt, inland, rockAt, onTrail, noise, hash } from './terrain.js';

const BASE = -4, TALL = 52;      // the grid's lowest layer and height
const CHUNK = 32;                // blocks per mesh, so what's out of view is skipped
const SEEN = { tuft: 45, bloom: 70, fern: 70, broad: 100, vine: 110 }; // small plants are not drawn beyond this
const NAMES = ['', ...Object.keys(TYPES)], ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const HALF = SIZE / 2;

export class Island {
  constructor(scene) {
    this.grid = new Uint8Array(SIZE * SIZE * TALL);
    this.canopy = new Int8Array(SIZE * SIZE).fill(-99); // highest leaf over each column
    this.stamps = new Map();                            // model + chunk -> placements
    this.n = 0;
    this.body = new THREE.Group();
    this.body.position.set(ISLAND.x, LIFT, ISLAND.z);
    scene.add(this.body);

    this.models = {
      palm0: palm(17, 3), palm1: palm(21, 6), palm2: palm(25, 9),
      fern: fern(), broad: broadleaf(), tuft: tuft(), bloom: bloom(), vine: vine(),
    };
    this.buildGround();
    this.buildTemple();
    this.plantTrees();
    this.plantUndergrowth();
    this.buildMeshes();
    this.body.updateMatrixWorld();
  }

  // --- The grid, in blocks from the island's middle --------------------------
  index(u, y, v) {
    const i = u + HALF, j = v + HALF, k = y - BASE;
    return i >= 0 && j >= 0 && k >= 0 && i < SIZE && j < SIZE && k < TALL ? (k * SIZE + j) * SIZE + i : -1;
  }
  get(u, y, v) { const i = this.index(u, y, v); return i < 0 ? '' : NAMES[this.grid[i]]; }
  put(u, y, v, type) { const i = this.index(u, y, v); if (i >= 0) this.grid[i] = ID[type]; }
  rnd() { return hash(this.n++, 4242); }

  // Same interface as the ship's: which solid block is here, and where that is in the world
  blockAt(x, y, z) {
    const type = this.get(x - ISLAND.x, y, z - ISLAND.z);
    return type && !TYPES[type].soft ? { x, y, z, type } : undefined;
  }
  toWorld(x, y, z) { return new THREE.Vector3(x, y + LIFT, z); }

  stamp(model, u, y, v, { scale = 1, turn = 0, shade = 1 } = {}) {
    const size = model.startsWith('palm') ? CHUNK : CHUNK / 2;
    const k = `${model},${Math.floor(u / size)},${Math.floor(v / size)}`;
    if (!this.stamps.has(k)) this.stamps.set(k, []);
    this.stamps.get(k).push({ u, y, v, scale, turn, shade });
  }

  // --- Ground ----------------------------------------------------------------
  buildGround() {
    for (let u = -HALF; u < HALF; u++) for (let v = -HALF; v < HALF; v++) {
      const top = topAt(u, v);
      const rock = rockAt(u, v) > top - 0.6, sandy = inland(u, v) < 11 + noise(u / 6, v / 6) * 6;
      const worn = noise(u / 7 + 9, v / 7) > 0.55;
      const type = rock ? 'rock' : onTrail(u, v) ? 'trail' : sandy ? 'sand' : worn ? 'litter' : 'grass';
      for (let y = BASE; y < top; y++) this.put(u, y, v, y === top - 1 || rock ? type : sandy ? 'sand' : 'trail');
    }
  }
  surface(u, v) { return this.get(u, topAt(u, v) - 1, v); }

  // --- Temple: seven tiers, stairs up all four sides, and a shrine on top -------
  buildTemple() {
    const Y = PLATEAU, TOP = Y + 21;
    const put = (a, y, b, type) => this.put(TEMPLE.u + a, y, TEMPLE.v + b, type);
    const weathered = (a, y, b) => {
      const damp = noise(a / 5 + 70, b / 5 + y / 4) + (Y + 8 - y) * 0.012;
      return damp + hash(a * 31 + y, b) * 0.25 > 0.78 ? 'mossy' : 'stone';
    };
    for (let a = -28; a <= 28; a++) for (let b = -28; b <= 28; b++) {
      const d = Math.max(Math.abs(a), Math.abs(b)), side = Math.min(Math.abs(a), Math.abs(b));
      const tier = 3 * (d <= 6 ? 7 : Math.max(0, 7 - Math.ceil((d - 6) / 3)));
      let h = tier;
      if (d > 6 && side <= 3) h = Math.max(h, 28 - d);                       // steps
      else if (d > 6 && side === 4) h = Math.max(h, 29 - d);                 // and their low walls
      else if (d > 6 && d % 3 === 0 && hash(a + 200, b) < 0.07) h -= 1;      // stones lost to time
      for (let i = 0; i < h; i++) {
        const edging = i === h - 1 && ((h === tier && d % 3 === 0 && side > 4) || (side === 4 && d > 6));
        put(a, Y + i, b, edging ? 'carved' : weathered(a, Y + i, b));
      }
    }
    for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) {
      const d = Math.max(Math.abs(a), Math.abs(b)), side = Math.min(Math.abs(a), Math.abs(b));
      if (d === 4) for (let y = 0; y < 5; y++) {
        if (side > 1 || y > 2) put(a, TOP + y, b, y === 3 || side === 4 ? 'carved' : weathered(a, TOP + y, b));
      }
      put(a, TOP + 5, b, d === 5 ? 'carved' : 'stone');
      if (d <= 3) put(a, TOP + 6, b, weathered(a, TOP + 6, b));
      if (d === 2 && side === 2) { put(a, TOP, b, 'carved'); put(a, TOP + 1, b, 'lantern'); }
    }
    for (let a = -3; a <= 3; a++) for (let y = 7; y <= 10; y++) { // the roof comb, pierced with windows
      if (y === 10 ? Math.abs(a) < 3 : y !== 8 || a % 2) put(a, TOP + y, 0, y === 10 ? 'carved' : weathered(a, TOP + y, 0));
    }
    put(0, TOP, 0, 'carved'); put(0, TOP + 1, 0, 'gold'); // the idol
    // Standing stones along the trail
    for (const v of [20, 29, 38]) for (const s of [-1, 1]) {
      const u = Math.round((v - 11) * 0.15 + 3 * Math.sin((v - 11) / 8)) + s * 4, h = 3 + Math.floor(hash(u, v) * 3);
      for (let y = 0; y < h; y++) this.put(u, topAt(u, v) + y, v, y === h - 1 ? 'carved' : 'mossy');
    }
  }
  nearTemple(u, v) { return Math.max(Math.abs(u - TEMPLE.u), Math.abs(v - TEMPLE.v)); }

  // --- Trees -----------------------------------------------------------------
  plantTrees() {
    const clear = (u, v, r) => {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (onTrail(u + a, v + b)) return false;
      return this.nearTemple(u, v) > 31;
    };
    const G = 5;
    for (let i = -100; i < 100; i += G) for (let j = -100; j < 100; j += G) {
      const u = i + Math.floor(this.rnd() * G), v = j + Math.floor(this.rnd() * G), pick = this.rnd();
      const ground = this.surface(u, v), e = inland(u, v);
      if (ground === 'sand' && e > 6) { if (pick < 0.3 && clear(u, v, 2)) this.palm(u, v); }
      else if ((ground === 'grass' || ground === 'litter') && clear(u, v, 2)) {
        if (pick < 0.09 && e > 20) this.giant(u, v);
        else if (pick < 0.8) this.tree(u, v);
        else if (pick < 0.92) this.palm(u, v);
      }
    }
  }

  leaves(u, y, v, r, h, type) {
    const R = Math.ceil(r) + 1, H = Math.ceil(h);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -H; c <= H; c++) {
      if ((a * a + b * b) / (r * r) + (c * c) / (h * h) > 0.85 + this.rnd() * 0.35) continue;
      if (this.get(u + a, y + c, v + b) || this.nearTemple(u + a, v + b) < 27) continue;
      this.put(u + a, y + c, v + b, type);
      const i = (v + b + HALF) * SIZE + u + a + HALF;
      this.canopy[i] = Math.max(this.canopy[i], y + c);
    }
    // Vines trail from under the rim
    for (let n = 0; n < r * 1.5; n++) {
      const t = this.rnd() * 6.283, a = u + Math.round(Math.cos(t) * r * 0.8), b = v + Math.round(Math.sin(t) * r * 0.8);
      let under = y;
      while (under > y - h - 2 && this.get(a, under, b)) under--;
      if (under === y || !this.get(a, under + 1, b) || this.get(a, under, b)) continue;
      const end = Math.max(topAt(a, b) + 1, under - 2 - Math.floor(this.rnd() * 6));
      for (let k = under; k >= end && !this.get(a, k, b); k--) this.stamp('vine', a, k, b, { turn: (k + n) % 4, shade: 0.85 });
    }
  }
  leafType() { return ['leafDark', 'leafDark', 'leafMid', 'leafMid', 'leafOlive'][Math.floor(this.rnd() * 5)]; }

  tree(u, v) {
    const y = topAt(u, v), h = 6 + Math.floor(this.rnd() * 6), type = this.leafType(), r = 2.8 + this.rnd() * 1.4;
    for (let k = 0; k < h; k++) this.put(u, y + k, v, 'trunk');
    this.leaves(u, y + h, v, r, 2, type);
    this.leaves(u + Math.round(this.rnd() * 4 - 2), y + h + 2, v + Math.round(this.rnd() * 4 - 2), r * 0.65, 1.5, type);
  }

  giant(u, v) {
    const y = topAt(u, v), h = 15 + Math.floor(this.rnd() * 5), type = this.leafType();
    for (let k = -1; k < h; k++) for (const a of [0, 1]) for (const b of [0, 1]) this.put(u + a, y + k, v + b, 'trunk');
    for (const [a, b] of [[-1, 0], [2, 1], [1, -1], [0, 2]]) { // buttress roots
      const tall = 2 + Math.floor(this.rnd() * 3);
      for (let k = topAt(u + a, v + b); k < y + tall; k++) this.put(u + a, k, v + b, 'trunk');
      const c = a < 0 || a > 1 ? a + Math.sign(a) : a, d = b < 0 || b > 1 ? b + Math.sign(b) : b;
      this.put(u + c, topAt(u + c, v + d), v + d, 'trunk');
    }
    this.leaves(u, y + h, v, 6 + this.rnd(), 2.3, type);
    this.leaves(u + 1, y + h + 3, v, 4, 2, type);
    for (let n = 0; n < 3; n++) { // boughs lower down
      const t = this.rnd() * 6.283, a = Math.round(Math.cos(t) * 4), b = Math.round(Math.sin(t) * 4), k = y + h - 5 + n;
      for (let s = 1; s <= 4; s++) this.put(u + Math.round(a * s / 4), k, v + Math.round(b * s / 4), 'trunk');
      this.leaves(u + a, k + 1, v + b, 2.6, 1.5, type);
    }
  }

  palm(u, v) {
    const n = Math.floor(this.rnd() * 3), turn = Math.floor(this.rnd() * 4), y = topAt(u, v);
    const [c, s] = [[1, 0], [0, -1], [-1, 0], [0, 1]][turn];
    this.stamp(`palm${n}`, u, y, v, { turn, shade: 0.9 + this.rnd() * 0.15 });
    this.models[`palm${n}`].trunk.forEach((lean, k) => { // something solid to bump into
      const a = u + Math.round(c * lean), b = v + Math.round(s * lean);
      if (!this.get(a, y + k, b)) this.put(a, y + k, b, 'palmWood');
    });
  }

  // --- Undergrowth: thick, but you can push through all of it ------------------
  plantUndergrowth() {
    for (let u = -100; u < 100; u++) for (let v = -100; v < 100; v++) {
      const ground = this.surface(u, v), y = topAt(u, v), pick = this.rnd();
      if (this.get(u, y, v) || onTrail(u, v)) continue;
      const near = this.nearTemple(u, v), stairs = Math.min(Math.abs(u - TEMPLE.u), Math.abs(v - TEMPLE.v)) < 6;
      const put = (model, scale) => this.stamp(model, u, y, v, {
        turn: Math.floor(this.rnd() * 4), scale: scale * (0.8 + this.rnd() * 0.45), shade: 0.8 + this.rnd() * 0.25,
      });
      if (ground === 'sand') { if (pick < 0.03 && inland(u, v) > 7) put('tuft', 1); continue; }
      if (ground !== 'grass' && ground !== 'litter') continue;
      if (near < 31) { if (!stairs && pick < 0.25) put(pick < 0.17 ? 'tuft' : pick < 0.22 ? 'fern' : 'bloom', 0.9); continue; }
      const thick = noise(u / 8 + 30, v / 8 + 30);
      if (pick < 0.05 * thick * 2) { // a leafy bush
        const type = this.rnd() < 0.5 ? 'bushDark' : 'bushMid';
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const g = topAt(u + a, v + b);
          if ((!a && !b) || this.rnd() < 0.55) if (!this.get(u + a, g, v + b) && !onTrail(u + a, v + b)) this.put(u + a, g, v + b, type);
        }
      } else if (pick < 0.2) put('fern', 1);
      else if (pick < 0.2 + thick * 0.18) put('broad', 1);
      else if (pick < 0.46) put('tuft', 1);
      else if (pick < 0.48) put('bloom', 1);
    }
  }

  // --- Meshes ----------------------------------------------------------------
  buildMeshes() {
    const drawn = (u, y, v) => {
      if (y < BASE) return true;
      const i = this.index(u, y, v), t = i < 0 ? 0 : this.grid[i];
      return t > 0 && !TYPES[NAMES[t]].hidden;
    };
    const covered = (u, y, v) => y < (this.canopy[(v + HALF) * SIZE + u + HALF] ?? -99);
    const light = (u, y, v) => (covered(u, y, v) ? 0.74 : 1); // dim under the trees

    for (let i = -HALF; i < HALF; i += CHUNK) for (let j = -HALF; j < HALF; j += CHUNK) {
      const blocks = [];
      for (let u = i; u < i + CHUNK; u++) for (let v = j; v < j + CHUNK; v++) for (let y = -3; y < BASE + TALL; y++) {
        if (drawn(u, y, v)) blocks.push({ x: u, y, z: v, type: this.get(u, y, v) });
      }
      if (blocks.length) this.body.add(meshFaces(blocks, drawn, light));
    }

    this.plants = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    for (const [k, list] of this.stamps) {
      const name = k.split(',')[0];
      const mesh = new THREE.InstancedMesh(this.models[name].geometry, blockMaterial(), list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(UP, p.turn * Math.PI / 2);
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.u, p.y, p.v), q, new THREE.Vector3().setScalar(p.scale)));
        mesh.setColorAt(i, tint.setScalar(p.shade * light(p.u, p.y, p.v)));
      });
      mesh.castShadow = name.startsWith('palm') || name === 'broad'; // the rest is in the shade anyway
      mesh.receiveShadow = true;
      mesh.seen = SEEN[name];
      mesh.computeBoundingSphere();
      this.body.add(mesh);
      if (mesh.seen) this.plants.push(mesh);
    }
  }

  update(camera) {
    const c = this.body.worldToLocal(camera.position.clone());
    for (const p of this.plants) p.visible = p.boundingSphere.distanceToPoint(c) < p.seen;
  }
}

// --- Plant models, made of half or quarter blocks -------------------------------
function model(size, build) {
  const m = new Map();
  build((x, y, z, type) => {
    [x, y, z] = [x, y, z].map(Math.round);
    m.set(key(x, y, z), { x, y, z, type });
  });
  const { geometry } = meshBlocks(m);
  geometry.scale(size, size, size);
  return { geometry };
}
const ring = (n, f, start = 0) => { for (let i = 0; i < n; i++) { const a = start + i / n * 2 * Math.PI; f(Math.cos(a), Math.sin(a), i); } };

function palm(h, lean) { // in half blocks
  const bend = (y) => lean * (y / h) ** 2;
  const made = model(0.5, (put) => {
    for (let y = 0; y < h; y++) for (const a of [-0.01, 1]) for (const b of [0, 1]) put(Math.round(bend(y)) + Math.ceil(a), y, b, 'palm');
    const x0 = Math.round(bend(h)) + 0.5;
    ring(9, (c, s, i) => {
      const long = 8 + (i % 2), droop = i % 2 ? 4 : 7;
      for (let t = 0.5; t <= long; t += 0.5) {
        const y = h + 2.2 * Math.sin(Math.min(1, t / 4) * Math.PI / 2) - droop * (t / long) ** 2.5;
        put(x0 + c * t, y, 0.5 + s * t, 'frond');
        if (t > 2 && t < long - 1) for (const k of [-1, 1]) put(x0 + c * t - s * k, y - 0.7, 0.5 + s * t + c * k, 'frond');
      }
    });
    ring(3, (c, s) => put(x0 + c * 1.4, h - 1, 0.5 + s * 1.4, 'trunk'), 0.5); // coconuts
  });
  made.geometry.translate(-0.25, 0, -0.25);
  made.trunk = Array.from({ length: Math.floor(h / 2) }, (_, y) => bend(y * 2) / 2);
  return made;
}

const fern = () => model(0.2, (put) => ring(7, (c, s, i) => {
  const long = 4 + (i % 3);
  for (let t = 0; t <= long; t++) put(c * t, 1 + 3.4 * Math.sin(t / long * 2.5), s * t, t > long - 2 ? 'leafMid' : 'frond');
}));

const broadleaf = () => model(0.25, (put) => ring(5, (c, s, i) => {
  const tall = 3 + (i * 2) % 4;
  for (let y = 0; y <= tall; y++) put(c * y * 0.3, y, s * y * 0.3, 'leafDark');
  for (let t = 0; t <= 3; t++) for (let w = -1; w <= 1; w++) {
    if (w && (t === 0 || t === 3)) continue;
    const r = tall * 0.3 + t;
    put(c * r - s * w, tall + (t === 1 || t === 2 ? 1 : 0), s * r + c * w, i % 2 ? 'leafMid' : 'leafDark');
  }
}));

const tuft = () => model(0.125, (put) => ring(7, (c, s, i) => {
  const tall = 3 + (i * 3) % 5;
  for (let y = 0; y <= tall; y++) put(c * (1.5 + y * y * 0.05), y, s * (1.5 + y * y * 0.05), i % 2 ? 'frond' : 'leafMid');
}));

const bloom = () => model(0.2, (put) => {
  for (let y = 0; y < 4; y++) put(0, y, 0, 'leafMid');
  ring(4, (c, s) => { put(c, 1, s, 'leafMid'); put(c * 2, 1, s * 2, 'leafMid'); put(c, 4, s, 'flower'); });
  put(0, 4, 0, 'petal');
});

const vine = () => model(0.2, (put) => {
  for (let y = 0; y < 5; y++) put(0, y, 0, 'leafDark');
  put(1, 1, 0, 'leafMid'); put(0, 3, 1, 'leafMid'); put(-1, 4, 0, 'leafMid');
});
