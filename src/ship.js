// The ship: its block layout, its physics, and its visible model.
// Ship space: -Z is the bow, +X is starboard.
import * as THREE from 'three';
import { TYPES, key, meshBlocks } from './blocks.js';
import { waveHeight } from './waves.js';
import { windAt, currentAt } from './fields.js';
import { ISLAND, MAX_DEPTH, depthAt, groundAt } from './terrain.js';
import * as C from './config.js';

const WATERLINE = 2.2;
const BOW = -23, STERN = 22, HALF = 6; // stem, transom and half the beam
const POOP = 8;                        // the raised stern deck starts here...
const FORE = -12;                      // ...and the forecastle ends here
const DECK = 10, FORE_DECK = 11, POOP_DECK = 14; // y of each deck's blocks
const FOREMAST = -13, MAINMAST = -1, MIZZEN = 14;

// Distances from the middle of the ship, for the wake and the bobbing
export const HULL = { length: STERN - BOW, half: HALF, reach: 22 };
export const RUDDER = { x: 0, y: POOP_DECK + 1, z: 10 };
export const SPAWN = { x: 0, y: POOP_DECK + 1, z: 12 };

// Half the hull's width at a given height, or -1 where there is no hull
function halfWidth(y, z) {
  const rake = [4, 3, 2, 2, 1, 1][y] ?? 0, tuck = [4, 3, 2, 1, 1][y] ?? 0;
  if (z < BOW + rake || z > STERN - tuck) return -1;
  const bow = [0, 2, 3, 4, 5, 5][z - BOW - rake] ?? HALF;
  return Math.max(0, bow - ([3, 2, 1, 1][y] ?? 0));
}

// The top of the hull at each point along it
const deckAt = (z) => (z < -19 ? 9 : z <= FORE ? FORE_DECK : z < POOP ? DECK : POOP_DECK);

// Points on the underside that can touch the seabed
const KEEL = [];
for (let y = 0; y <= 3; y++) for (let z = BOW; z <= STERN; z++) {
  const hw = halfWidth(y, z);
  if (hw >= 0) KEEL.push([-hw, y, z], [0, y, z], [hw, y, z]);
}
const OFFING = 12; // depth of water to haul out to before setting sail again
const HAUL_TURNS = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4]; // ways to pull, from straight out
const SCRAPE_AFTER = 18; // seconds of that before she just scrapes over whatever is in the way

function buildBlocks() {
  const m = new Map();
  const put = (x, y, z, type) => m.set(key(x, y, z), { x, y, z, type });
  const inHull = (x, y, z) => y >= 0 && y <= deckAt(z) && Math.abs(x) <= halfWidth(y, z);

  // Details are blocks too, but half the size. This fills the one containing a point.
  const details = new Map();
  const bit = (x, y, z, type) => {
    const i = Math.floor(x * 2 + 1e-6), j = Math.floor(y * 2 + 1e-6), k = Math.floor(z * 2 + 1e-6);
    details.set(key(i, j, k), { x: i, y: j, z: k, type });
  };
  const line = (a, b, type) => {
    const n = Math.ceil(Math.max(...a.map((v, i) => Math.abs(b[i] - v))) * 2);
    for (let i = 0; i <= n; i++) bit(...a.map((v, j) => v + (b[j] - v) * i / n), type);
  };
  // A gold balustrade on one block: solid to walk into, but you can see through it
  const rail = (x, y, z, across = false) => {
    put(x, y, z, 'rail');
    for (const dx of [-0.25, 0.25]) for (const dz of [-0.25, 0.25]) bit(x + dx, y + 0.5, z + dz, 'gold');
    bit(across ? x - 0.25 : x + (Math.sign(x) || 1) * 0.25, y, across ? z : z - 0.25, 'gold');
  };

  // --- Hull: brown below, then red between gold wales that sweep up at both ends
  const NEIGHBOURS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let z = BOW; z <= STERN; z++) {
    const sheer = z >= 17 ? 2 : z >= 12 ? 1 : z <= -20 ? 1 : 0, deck = deckAt(z);
    for (let y = 0; y <= deck; y++) {
      const hw = halfWidth(y, z);
      for (let x = -hw; x <= hw; x++) {
        if (NEIGHBOURS.every(([a, b, c]) => inHull(x + a, y + b, z + c))) continue; // hollow
        const side = Math.abs(x) === hw || z === STERN || !inHull(x, y, z - 1) || !inHull(x, y, z + 1);
        const band = y - sheer;
        let type = band < 5 ? 'dark' : band === 5 || band === 8 ? 'gold' : 'paint';
        if (y === deck) type = Math.abs(x) === hw || z === STERN || z === BOW ? 'gold' : 'deck';
        else if (!side && y > 4) type = 'paint';
        put(x, y, z, type);
      }
    }
  }
  for (let y = 0; y <= 5; y++) for (let z = 18; z <= STERN; z++) if (!m.has(key(0, y, z))) put(0, y, z, 'dark');

  // --- Rails and bulwarks
  for (let z = -19; z <= STERN; z++) {
    const hw = halfWidth(10, z), y = deckAt(z) + 1;
    for (let x = -hw; x <= hw; x++) {
      const edge = Math.abs(x) === hw || (z <= FORE && Math.abs(x) > halfWidth(10, z - 1)) || z === -19;
      if (z > FORE && z < POOP) {
        if (edge) put(x, y, z, 'gold');
      } else if (z >= 20) { // the tall taffrail right at the stern
        if (edge || z === STERN) { put(x, y, z, 'paint'); put(x, y + 1, z, 'gold'); }
      } else if (edge) rail(x, y, z, z === -19);
    }
  }
  for (let x = -3; x <= 3; x++) rail(x, POOP_DECK + 1, POOP, true);

  // --- Stairs up both sides of the bulkhead, with the gunwale climbing alongside
  for (let i = 0; i < 4; i++) {
    const z = POOP - 4 + i;
    for (const s of [-1, 1]) {
      for (let y = DECK + 1; y <= DECK + 1 + i; y++) {
        put(s * 4, y, z, 'deck'); put(s * 5, y, z, 'deck'); put(s * 6, y, z, 'paint');
      }
      put(s * 6, DECK + 2 + i, z, 'gold');
    }
  }
  // The captain's door, between two windows
  for (const y of [DECK + 1, DECK + 2]) { put(0, y, POOP, 'dark'); put(-1, y, POOP, 'gold'); put(1, y, POOP, 'gold'); }
  put(0, DECK + 3, POOP, 'gold');
  for (const x of [-2, 2]) put(x, DECK + 2, POOP, 'window');

  // --- Quarter galleries and stern windows
  for (const s of [-1, 1]) for (let z = 16; z <= STERN; z++) {
    const x = s * (HALF + 1), pane = z % 2 === 1;
    put(x, 10, z, 'gold');
    for (const y of [11, 12]) put(x, y, z, pane ? 'window' : 'gold');
    put(x, 13, z, 'gold');
    put(x, 14, z, 'paint');
    if (pane) bit(x + s * 0.25, 9.5, z, 'gold');
  }
  for (let x = -7; x <= 7; x++) {
    put(x, 10, STERN + 1, 'gold'); put(x, 13, STERN + 1, 'gold'); put(x, 14, STERN + 1, 'paint');
    for (const y of [11, 12]) put(x, y, STERN + 1, x % 2 ? 'window' : 'gold');
  }
  for (const x of [-5, 5]) { // stern lanterns
    for (const y of [17, 17.5, 18]) bit(x, y, STERN, 'gold');
    for (const dx of [-0.5, 0, 0.5]) for (const dz of [-0.5, 0, 0.5]) {
      bit(x + dx, 18.5, STERN + dz, 'gold'); bit(x + dx, 20, STERN + dz, 'gold');
      for (const y of [19, 19.5]) bit(x + dx, y, STERN + dz, dx && dz ? 'gold' : 'lantern');
    }
    bit(x, 20.5, STERN, 'gold');
  }

  // --- Guns, little windows and anchors on each side
  for (const s of [-1, 1]) {
    const at = (out, y, z, type) => bit(s * (HALF + 0.75 + out / 2) - (s < 0 ? 0.01 : 0), y, z, type);
    const gun = (y, z) => {
      for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) {
        const middle = j % 3 && k % 3;
        at(0, y + j / 2, z + k / 2, middle ? 'iron' : 'gold');
        if (middle) { at(1, y + j / 2, z + k / 2, 'iron'); at(2, y + j / 2, z + k / 2, 'iron'); }
        if (j === 3) at(1, y + 2, z + k / 2, 'gold'); // the raised lid
      }
    };
    for (const z of [-13, -9, -5, -1, 3, 7]) gun(6, z);
    gun(11, 11);
    for (const z of [-7, -3]) put(s * HALF, 9, z, 'port');

    for (let y = 5; y <= 9; y += 0.5) at(0, y, -15.5, 'iron');
    for (const k of [-1, -0.5, 0.5, 1]) { at(0, 8.5, -15.5 + k, 'iron'); at(0, 5, -15.5 + k, 'iron'); }
    for (const k of [-1.5, 1.5]) { at(0, 5.5, -15.5 + k, 'iron'); at(0, 6, -15.5 + k, 'iron'); }
  }

  // --- Beak: a gold figurehead curling up from the stem, with curved head rails
  for (const [y, z] of [[3, -22], [4, -23], [5, -23], [6, -24], [7, -24], [7, -25], [8, -25], [8, -26], [9, -26], [9, -27], [10, -27], [10, -26]]) {
    put(0, y, z, 'gold');
  }
  for (const s of [-1, 1]) {
    const curve = (t) => [s * (0.5 + 6 * Math.sin(t * Math.PI / 2)), 9 - 1.6 * Math.sin(t * Math.PI), -26 + 7.5 * t];
    for (let i = 0; i < 12; i++) {
      const a = curve(i / 12), b = curve((i + 1) / 12);
      line(a, b, 'gold');
      line([a[0], a[1] + 1.5, a[2]], [b[0], b[1] + 1.5, b[2]], 'gold');
      if (i % 2) line(a, [a[0], a[1] + 1.5, a[2]], 'gold');
    }
  }

  // --- Cargo hatch
  for (let x = -2; x <= 2; x++) for (let z = -9; z <= -5; z++) put(x, DECK, z, Math.abs(x) === 2 || z === -9 || z === -5 ? 'dark' : 'grate');

  // --- Bowsprit
  const tip = -36, sprit = (z) => Math.round(10.4 + (-20 - z) * 0.36);
  for (let z = -20; z >= tip; z--) {
    put(0, sprit(z), z, z % 4 === 0 ? 'log' : 'gold');
    if (sprit(z) !== sprit(z + 1)) put(0, sprit(z + 1), z, 'gold');
  }

  // --- Masts, yards and square sails, which billow forwards in terraces.
  // Sails hang high enough to see under from the helm.
  const collar = (y, z) => {
    for (const x of [-0.75, -0.25, 0.25, 0.75]) for (const k of [-0.75, -0.25, 0.25, 0.75]) {
      if (Math.abs(x) > 0.5 || Math.abs(k) > 0.5) bit(x, y, z + k, 'gold');
    }
  };
  const mast = (z, y0, y1, gilt) => {
    for (let y = y0; y <= y1; y++) put(0, y, z, y > gilt ? 'gold' : 'log');
    collar(y0, z); collar(y0 + 0.5, z);
  };
  const furled = new Map(); // what shows instead of the sails at anchor
  const sail = (z, x0, y0, y1, belly) => {
    for (let x = -x0; x <= x0; x++) furled.set(key(x, y1, z - 1), { x, y: y1, z: z - 1, type: 'sail' });
    for (let x = -x0 - 1; x <= x0 + 1; x++) put(x, y1 + 1, z - 1, 'gold');
    collar(y1 + 2, z);
    for (let x = -x0; x <= x0; x++) {
      for (let y = Math.abs(x) === x0 ? y0 - 1 : y0; y <= y1; y++) {
        put(x, y, z - 1 - Math.max(0, Math.min(x0 - Math.abs(x), y1 - y, y - y0 + 1, belly)), 'sail');
      }
    }
  };
  mast(FOREMAST, FORE_DECK + 1, 42, 38);
  sail(FOREMAST, 7, 20, 27, 3);
  sail(FOREMAST, 5, 31, 36, 2);
  mast(MAINMAST, DECK + 1, 50, 99);
  sail(MAINMAST, 8, 20, 30, 4);
  sail(MAINMAST, 6, 34, 41, 3);
  mast(MIZZEN, POOP_DECK + 1, 40, 36);
  // Crow's nest
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
    if (!x && !z) continue;
    put(x, 44, MAINMAST + z, 'gold');
    rail(x, 45, MAINMAST + z, !x);
  }

  // --- Fore-and-aft sails: the jib on its stay, and the mizzen's slanted lateen
  const stay = (z) => Math.round(17 + (z - tip) * 0.95);
  for (let z = tip + 1; z <= -18; z++) {
    for (let y = stay(z - 1); y <= stay(z); y++) put(0, y, z, 'gold');
    for (let y = Math.round(18 + (z - tip) * 0.12); y < stay(z - 1); y++) put(0, y, z, 'sail');
  }
  line([0, 34, -17.5], [0, 38, FOREMAST - 1], 'gold');
  const spar = (z) => Math.round(23 + (z - 5) * 1.15);
  for (let z = 5; z <= 20; z++) {
    for (let y = z > 5 ? spar(z - 1) + 1 : spar(z); y <= spar(z); y++) put(0, y, z, 'gold');
    for (let y = 21; y < spar(z); y++) if (z !== MIZZEN && !m.has(key(0, y, z))) put(0, y, z, 'sail');
  }

  // --- Rope ladders down both sides, for climbing back aboard
  for (const s of [-1, 1]) for (let y = 1; y <= 11.5; y += 0.5) for (const k of [-2.5, -2, -1.5]) {
    if (k !== -2 || y % 1) bit(s * (HALF + 0.75) - (s < 0 ? 0.01 : 0), y, k, 'rope');
  }

  // --- Rigging: stays between the mastheads, and ratlines down to the sides
  line([0, 39, FOREMAST + 1], [0, 43, MAINMAST - 1.5], 'gold');
  line([0, 43, MAINMAST + 1.5], [0, 37, MIZZEN - 1], 'gold');
  for (const [z, y0, y1] of [[FOREMAST, FORE_DECK, 29], [MAINMAST, DECK, 32], [MIZZEN, POOP_DECK, 32]]) {
    for (const s of [-1, 1]) {
      for (let k = 1; k <= 4; k++) put(s * (HALF + 1), y0, z + k, 'gold');
      const at = (t, side) => [s * (HALF + 1 - 6 * t), y0 + 1 + (y1 - y0 - 1) * t, z + 2.5 - 1.5 * t + side * 1.5 * (1 - 0.8 * t)];
      for (const side of [-1, 0, 1]) line(at(0, side), at(1, side), 'rope');
      for (let y = y0 + 2.5; y < y1 - 1; y += 1.5) {
        const t = (y - y0 - 1) / (y1 - y0 - 1);
        line(at(t, -1), at(t, 1), 'rope');
      }
    }
  }

  put(RUDDER.x, RUDDER.y, RUDDER.z, 'rudder');
  return { blocks: m, details, furled };
}

const mat = (color) => new THREE.MeshLambertMaterial({ color });
function box(w, h, d, x, y, z, material) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  b.position.set(x, y, z);
  b.castShadow = true;
  return b;
}

// Flags, '#' in gold on red
const CROSS = ['..........', '....##....', '....##....', '..######..', '....##....', '....##....', '..........'];
const FLAG_BIT = 0.45;
const PENNANT = ['......', '......', '......', '......'];

export class Ship {
  constructor() {
    Object.assign(this, buildBlocks()); // blocks are physical, details are only for show
    this.x = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = -3; this.yawRate = 0;
    this.ax = 0; this.az = 0; this.yawAcc = 0;
    this.rudder = 0;                       // radians, + = turn to port (left)
    this.heave = { p: 0, v: 0 }; this.pitch = { p: 0, v: 0 }; this.roll = { p: 0, v: 0 };
    this.time = 0; this.untilTick = 0; this.ticks = 0;

    this.anchored = false;
    this.haulingOff = false;               // being worked back out to deep water
    this.touching = 0;                     // keel points on the bottom

    this.mass = 0; this.inertia = 0;
    for (const b of this.blocks.values()) {
      const mass = TYPES[b.type].mass;
      this.mass += mass;
      this.inertia += mass * (b.x * b.x + b.z * b.z);
    }
    this.buildModel();
    this.pose(0);
  }

  get forward() { return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) }; }
  get speed() { const f = this.forward; return this.vx * f.x + this.vz * f.z; }

  // --- Landing -------------------------------------------------------------
  dropAnchor() { this.anchored = true; this.haulingOff = false; }
  weighAnchor() {
    this.anchored = false;
    this.haulingOff = !this.clearAhead;
    this.haul = { from: { x: this.x, z: this.z }, turn: 0, free: 0, ticks: 0, blocked: false };
  }
  // Deep water under the whole hull, and for a good way past the bow
  get clearAhead() {
    const f = this.forward;
    for (let a = -24; a <= 80; a += 8) if (depthAt(this.x + f.x * a, this.z + f.z * a) < OFFING) return false;
    return true;
  }
  get inShallows() { return depthAt(this.x + this.forward.x * 30, this.z + this.forward.z * 30) < MAX_DEPTH * 0.95; }

  grounding(x, z, yaw) {
    if (Math.hypot(x - ISLAND.x, z - ISLAND.z) > 170) return 0;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let n = 0;
    for (const [px, py, pz] of KEEL) if (groundAt(x + c * px + s * pz, z - s * px + c * pz) > py - WATERLINE + 0.05) n++;
    return n;
  }

  // Move, unless that would drive the keel (further) into the ground
  move(dx, dz, dyaw) {
    const n = this.grounding(this.x + dx, this.z + dz, this.yaw + dyaw);
    const scrape = this.haulingOff && this.haul.ticks > SCRAPE_AFTER;
    if (n > this.touching && !scrape) return false;
    this.touching = n;
    this.x += dx; this.z += dz; this.yaw += dyaw;
    return true;
  }

  // --- Physics -------------------------------------------------------------
  // Forces are worked out once per tick and held until the next one. Position
  // is integrated every frame in between, so motion stays smooth on screen.
  tick() {
    this.ticks++;
    // Drag that decays exponentially stays stable however long a tick is
    const decay = (rate) => (1 - Math.exp(-rate * C.TICK)) / C.TICK;
    const f = this.forward, r = { x: -f.z, z: f.x };

    // At anchor she is brought to rest; hauling off, she is warped straight out from
    // the island and turned until the bow points out to sea
    let steer = null;
    if (this.anchored) steer = { x: 0, z: 0, yaw: 0 };
    else if (this.haulingOff) {
      const ox = this.x - ISLAND.x, oz = this.z - ISLAND.z, d = Math.hypot(ox, oz);
      const turn = Math.atan2(-ox, -oz) - this.yaw, off = Math.atan2(Math.sin(turn), Math.cos(turn));
      // Fetched up on something? Try pulling another way for a while
      const h = this.haul;
      h.ticks++;
      if (h.ticks > SCRAPE_AFTER) h.turn = 0;
      else if (h.blocked) { h.turn = (h.turn + 1) % HAUL_TURNS.length; h.free = 0; }
      else if (++h.free > 6) h.turn = 0;
      h.blocked = false;
      const a = HAUL_TURNS[h.turn], c = Math.cos(a), s = Math.sin(a);
      if (this.clearAhead && Math.hypot(this.x - h.from.x, this.z - h.from.z) > 12) this.haulingOff = false;
      else steer = { x: (ox * c - oz * s) / d * 5, z: (ox * s + oz * c) / d * 5, yaw: Math.max(-0.22, Math.min(0.22, off)) };
    }
    if (steer) {
      this.ax = (steer.x - this.vx) * decay(0.9);
      this.az = (steer.z - this.vz) * decay(0.9);
      this.yawAcc = (steer.yaw - this.yawRate) * decay(1.2);
      return;
    }

    const wind = windAt(this.x, this.z, this.time), cur = currentAt(this.x, this.z);
    const rvx = this.vx - cur.x, rvz = this.vz - cur.z;
    const ahead = rvx * f.x + rvz * f.z, side = rvx * r.x + rvz * r.z;

    const strength = Math.hypot(wind.x, wind.z);
    const follow = (wind.x * f.x + wind.z * f.z) / strength; // 1 = from behind, -1 = head on
    const drive = C.SAIL_FORCE * strength * strength *
      (C.HEADWIND_DRIVE + (1 - C.HEADWIND_DRIVE) * (follow + 1) / 2);

    // Sum the force on each block, in ship space (fx = starboard, fz = aft)
    let fx = 0, fz = 0, torque = 0;
    for (const b of this.blocks.values()) {
      let bx = 0, bz = 0;
      if (b.type === 'sail') bz = -drive;
      else if (b.type === 'rudder') bx = C.RUDDER_FORCE * ahead * Math.sin(this.rudder);
      else continue;
      fx += bx; fz += bz;
      // The rudder's push lands on the blade at the stern, not on the block you hold
      torque += (b.type === 'rudder' ? STERN : b.z) * bx - b.x * bz;
    }

    const aAhead = -fz / this.mass - C.FORWARD_DRAG * ahead * Math.abs(ahead);
    const aSide = (fx / this.mass) * 0.15 - side * decay(C.SIDE_GRIP);
    this.ax = f.x * aAhead + r.x * aSide;
    this.az = f.z * aAhead + r.z * aSide;
    this.yawAcc = (torque / this.inertia / C.TURN_DAMPING - this.yawRate) * decay(C.TURN_DAMPING);
  }

  update(dt) {
    for (let left = dt; left > 1e-9;) {
      if (this.untilTick <= 1e-9) { this.tick(); this.untilTick = C.TICK; }
      const h = Math.min(left, this.untilTick);
      this.vx += this.ax * h; this.vz += this.az * h; this.yawRate += this.yawAcc * h;
      const dx = this.vx * h, dz = this.vz * h, turn = this.yawRate * h;
      if (!this.move(dx, dz, turn)) {
        if (this.haulingOff) {
          if (!this.move(dx, dz, 0)) { this.haul.blocked = true; this.vx = this.vz = this.ax = this.az = 0; this.move(0, 0, turn); }
        } else { // Run aground: stop dead, with a lurch, and let the anchor go
          this.pitch.v -= Math.hypot(this.vx, this.vz) * 0.012;
          this.vx = this.vz = this.yawRate = this.ax = this.az = this.yawAcc = 0;
          this.dropAnchor();
        }
      }
      this.time += h; this.untilTick -= h; left -= h;
    }
    this.pose(dt);
  }

  // Bob on the waves: soft springs chasing the water surface under the hull.
  pose(dt) {
    const f = this.forward, t = this.time;
    const at = (a, s) => waveHeight(this.x + f.x * a - f.z * s, this.z + f.z * a + f.x * s, t);
    const a = HULL.reach * 0.75, s = HULL.half;
    const bow = at(a, 0), stern = at(-a, 0), port = at(0, -s), star = at(0, s);
    const spring = (s, target, k, c) => {
      s.v += ((target - s.p) * k - s.v * c) * dt;
      s.p += s.v * dt;
    };
    spring(this.heave, (bow + stern + port + star) / 4, 7, 4);
    spring(this.pitch, Math.atan((bow - stern) / (2 * a)), 6, 3);
    spring(this.roll, Math.atan((star - port) / (2 * s)) * 0.8 - this.yawRate * this.speed * 0.045, 4, 1.8);

    this.group.position.set(this.x, this.heave.p, this.z);
    this.group.rotation.set(this.pitch.p, this.yaw, this.roll.p);

    this.canvas.visible = !this.anchored && !this.haulingOff;
    this.furl.visible = !this.canvas.visible;

    this.helm.rotation.y = this.rudder;
    this.blade.rotation.y = -this.rudder;
    const w = windAt(this.x, this.z, t);
    const fly = Math.atan2(-(w.z * 8 - this.vz * 0.5), w.x * 8 - this.vx * 0.5) - this.yaw;
    for (const flag of this.flags) { flag.rotation.y = fly; this.waveFlag(flag, t); }
    this.group.updateMatrixWorld();
  }

  // --- Model ---------------------------------------------------------------
  buildModel() {
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.body = new THREE.Group(); // holds everything in block coordinates
    this.body.position.y = -WATERLINE;
    this.group.add(this.body);

    const fixed = new Map([...this.blocks].filter(([, b]) => b.type !== 'rudder' && b.type !== 'sail'));
    this.canvas = meshBlocks(new Map([...this.blocks].filter(([, b]) => b.type === 'sail')));
    this.furl = meshBlocks(this.furled);
    const trim = meshBlocks(this.details);
    trim.scale.setScalar(0.5);
    trim.position.set(0.25, 0, 0.25); // blocks are centred on x and z, half blocks sit either side
    this.body.add(meshBlocks(fixed), trim, this.canvas, this.furl);

    // The rudder block you grab. The gold arrow shows where it points the ship.
    this.helm = new THREE.Group();
    this.helm.position.set(RUDDER.x, RUDDER.y, RUDDER.z);
    const cube = meshBlocks(new Map([['r', { x: 0, y: 0, z: 0, type: 'rudder' }]]));
    cube.scale.setScalar(0.92);
    const gold = mat(0xf0bd3e), wood = mat(0x8a5632);
    this.helm.add(cube,
      box(0.14, 0.08, 0.4, 0, 0.96, 0.2, gold),
      box(0.6, 0.08, 0.12, 0, 0.96, -0.05, gold),
      box(0.4, 0.08, 0.12, 0, 0.96, -0.17, gold),
      box(0.18, 0.08, 0.12, 0, 0.96, -0.29, gold),
      box(1.7, 0.14, 0.14, 0, 0.7, 0, wood));
    this.body.add(this.helm);

    // The blade in the water, geared to the block
    this.blade = new THREE.Group();
    this.blade.position.set(0, 0, STERN + 0.6);
    this.blade.add(box(0.5, 6, 2.4, 0, 2.5, 1.2, mat(0x5a3826)));
    this.body.add(this.blade);

    this.flags = [this.makeFlag(CROSS, 47.6, MAINMAST), this.makeFlag(PENNANT, 40.6, FOREMAST)];
  }

  makeFlag(rows, y, z) {
    const flag = new THREE.Group(), cols = rows[0].length, n = cols * rows.length;
    flag.position.set(0, y, z);
    flag.cols = cols;
    flag.cloth = new THREE.InstancedMesh(new THREE.BoxGeometry(FLAG_BIT, FLAG_BIT, 0.16), mat(0xffffff), n);
    flag.cloth.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      const on = rows[rows.length - 1 - Math.floor(i / cols)][i % cols] === '#';
      flag.cloth.setColorAt(i, new THREE.Color(on ? 0xf0bd3e : 0xb01c28));
    }
    flag.add(flag.cloth);
    this.body.add(flag);
    return flag;
  }

  waveFlag({ cloth, cols }, t) {
    const m = new THREE.Matrix4();
    for (let i = 0; i < cloth.count; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      m.setPosition(0.7 + c * FLAG_BIT, r * FLAG_BIT, Math.sin(c * 0.7 - t * 7) * 0.05 * c);
      cloth.setMatrixAt(i, m);
    }
    cloth.instanceMatrix.needsUpdate = true;
  }

  blockAt(x, y, z) { return this.blocks.get(key(x, y, z)); }

  // Block coordinates -> world
  toWorld(x, y, z) { return this.body.localToWorld(new THREE.Vector3(x, y, z)); }
}
