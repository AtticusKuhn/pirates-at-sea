// First-person pirate. Lives in block coordinates, either the ship's, so the deck
// carries you along, or the island's. Collisions are against the same blocks you see.
import * as THREE from 'three';
import { TYPES } from './blocks.js';
import { RUDDER, SPAWN, HULL } from './ship.js';
import { depthAt, LIFT, MAX_DEPTH } from './terrain.js';
import { waveHeight } from './waves.js';
import * as C from './config.js';

const R = 0.3, HEIGHT = 1.7, EYE = 1.55, REACH = 2.3;
const FLOAT = 1.1;       // how deep your feet hang when swimming
const SIDE = 8.6;        // clear of the guns, when climbing the ship's side
const TETHER = 130;      // swim further from the ship than this and you are fished out

export class Player {
  constructor(ship, island) {
    this.ship = ship;
    this.island = island;
    this.pitch = -0.02;
    this.yaw = 0; // start at the helm, looking forward over the ship
    this.holding = false;

    const part = (w, h, d, y, z, color) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
      b.position.set(0, y, z); b.castShadow = true;
      return b;
    };
    this.model = new THREE.Group();
    this.model.add(part(0.4, 0.6, 0.3, 0.3, 0, 0x2b3350), part(0.55, 0.6, 0.35, 0.9, 0, 0xc8483e),
      part(0.42, 0.4, 0.42, 1.4, 0, 0xc98e62), part(0.8, 0.12, 0.6, 1.64, 0, 0x1b1e28), part(0.45, 0.2, 0.4, 1.78, 0, 0x1b1e28));
    this.respawn();
  }

  respawn() {
    if (this.on !== this.ship) this.yaw = 0;
    this.on = this.ship;
    this.x = SPAWN.x; this.y = SPAWN.y; this.z = SPAWN.z;
    this.vy = 0; this.grounded = true; this.lag = 0;
    this.drift = null; this.climb = null; this.swimming = false;
  }

  get ashore() { return this.on === this.island; }
  get world() { return this.on.toWorld(this.x, this.y, this.z); }
  get worldYaw() { return this.yaw + (this.ashore ? 0 : this.ship.yaw); }

  hits(x, y, z, on = this.on) {
    const out = [], e = 1e-4;
    for (let bx = Math.round(x - R); bx <= Math.round(x + R); bx++)
      for (let bz = Math.round(z - R); bz <= Math.round(z + R); bz++)
        for (let by = Math.floor(y + e); by <= Math.floor(y + HEIGHT - e); by++) {
          const b = on.blockAt(bx, by, bz);
          if (b) out.push(b);
        }
    return out;
  }

  // Where a spot on the island is in the ship's own blocks
  aboard(x, y, z) { return this.ship.body.worldToLocal(this.island.toWorld(x, y, z)); }
  hull(x, y, z) { const p = this.aboard(x, y, z); return this.hits(p.x, p.y, p.z, this.ship); }

  walk(dx, dz) {
    const x = this.x + dx, z = this.z + dz, hit = this.hits(x, this.y, z);
    // From outside, the ship is a wall, unless she has already swung into you
    if (this.ashore && this.hull(x, this.y, z).length && !this.hull(this.x, this.y, this.z).length) return;
    if (hit.length) {
      // Walk up single steps (or wade out of the water); anything else is a wall
      const top = Math.max(...hit.map((b) => b.y + 1)), reach = this.swimming ? 1.8 : 1.01;
      const ok = (this.grounded || this.swimming) && top - this.y < reach && hit.every((b) => TYPES[b.type].step) && !this.hits(x, top, z).length;
      if (!ok) return;
      this.lag += top - this.y; // the eye catches up smoothly
      this.y = top;
    }
    this.x = x; this.z = z;
  }

  get nearRudder() {
    if (this.ashore) return false;
    const dx = RUDDER.x - this.x, dy = RUDDER.y + 0.5 - (this.y + EYE), dz = RUDDER.z - this.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > REACH) return false;
    if (this.outside) return true;
    const cp = Math.cos(this.pitch);
    return (-Math.sin(this.yaw) * cp * dx + Math.sin(this.pitch) * dy - Math.cos(this.yaw) * cp * dz) / d > 0.6;
  }

  // Close enough to the hull to climb aboard
  get nearShip() {
    if (!this.ashore || this.climb) return false;
    const p = this.aboard(this.x, this.y, this.z);
    return Math.abs(p.x) < HULL.half + 3 && Math.abs(p.z) < HULL.length / 2 + 4 && p.y < 12;
  }

  // E or click: whatever is in reach
  interact() {
    if (this.holding) {
      this.holding = false;
      if (Math.abs(this.ship.rudder) < 0.06) this.ship.rudder = 0; // settle into the middle
    } else if (this.nearRudder) this.holding = true;
    else if (this.nearShip) this.climbAboard();
  }

  look(dx, dy) {
    this.yaw -= dx * 0.0022;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * 0.0022));
  }

  // --- Between ship and shore ------------------------------------------------
  board(p) {
    this.on = this.ship;
    this.x = p.x; this.y = p.y; this.z = p.z;
    this.yaw -= this.ship.yaw;
    this.drift = null; this.swimming = false;
  }

  climbAboard() {
    const p = this.aboard(this.x, this.y, this.z), s = Math.sign(p.x) || 1, z = Math.max(-10, Math.min(2, p.z));
    this.board(p);
    // Along the hull, up the side, and over the gunwale
    this.climb = [[s * SIDE, p.y, p.z], [s * SIDE, p.y, z], [s * SIDE, 12.3, z], [s * 5, 12.3, z], [s * 5, 11, z]];
  }

  followClimb(dt) {
    for (let step = C.CLIMB_SPEED * dt; step > 0 && this.climb.length;) {
      const to = this.climb[0], d = Math.hypot(to[0] - this.x, to[1] - this.y, to[2] - this.z), k = d > step ? step / d : 1;
      this.x += (to[0] - this.x) * k; this.y += (to[1] - this.y) * k; this.z += (to[2] - this.z) * k;
      step -= d;
      if (k === 1) this.climb.shift();
    }
    this.vy = 0;
    if (!this.climb.length) { this.climb = null; this.grounded = true; }
  }

  // Jumped clear of the ship? Nothing of her is left underneath you
  leaveShip() {
    if (this.grounded) return;
    for (let y = this.y; y > -HEIGHT; y -= 1) if (this.hits(this.x, y, this.z).length) return;
    const w = this.world, ship = this.ship;
    // Out at sea under sail you'd never catch her, so you just fall in and start again
    if (!ship.anchored) {
      if (ship.haulingOff || depthAt(w.x, w.z) > MAX_DEPTH * 0.95) return;
      ship.dropAnchor();
    }
    this.on = this.island;
    this.x = w.x; this.y = w.y - LIFT; this.z = w.z;
    this.yaw += ship.yaw;
    this.drift = { x: ship.vx, z: ship.vz };
  }

  // ---------------------------------------------------------------------------
  update(dt, keys) {
    if (this.climb) this.followClimb(dt);
    else this.step(dt, keys);
    this.lag *= Math.exp(-14 * dt);

    if (this.model.parent !== this.on.body) this.on.body.add(this.model);
    this.model.position.set(this.x, this.y - this.lag, this.z);
    if (this.ashore) this.model.position.copy(this.on.body.worldToLocal(this.world)).y -= this.lag;
    this.model.rotation.y = this.yaw;
    this.model.visible = !!this.outside;
  }

  step(dt, keys) {
    const down = (...k) => k.some((c) => keys.has(c)) ? 1 : 0;
    const right = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft');
    const ahead = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown');
    const surface = this.ashore ? waveHeight(this.x, this.z, this.ship.time) - LIFT : -Infinity;
    const wet = this.y < surface - FLOAT + 0.15;
    if (wet && this.vy < -4) { this.vy = -3; this.splashed = true; }
    this.swimming = wet;

    if (this.holding) {
      const r = this.ship.rudder - right * C.RUDDER_SPEED * dt;
      this.ship.rudder = Math.max(-C.RUDDER_MAX, Math.min(C.RUDDER_MAX, r));
    } else if (right || ahead) {
      const pace = wet ? C.SWIM_SPEED : down('ShiftLeft', 'ShiftRight') ? C.RUN_SPEED : C.WALK_SPEED;
      const s = pace * dt / Math.hypot(right, ahead), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      this.walk((cos * right - sin * ahead) * s, 0);
      this.walk(0, (-sin * right - cos * ahead) * s);
    }
    if (this.drift) { // still carrying the ship's speed after jumping off her
      this.walk(this.drift.x * dt, 0); this.walk(0, this.drift.z * dt);
      if (wet || this.grounded) this.drift = null;
    }

    if (wet) this.vy += ((surface - FLOAT - this.y) * 30 - this.vy * 9) * dt; // bob up to the surface
    else {
      if (this.grounded && !this.holding && down('Space')) { this.vy = C.JUMP_SPEED; this.grounded = false; }
      this.vy -= C.GRAVITY * dt;
    }
    const y = this.y + this.vy * dt, hit = this.hits(this.x, y, this.z);
    this.grounded = false;
    if (!hit.length) this.y = y;
    else {
      if (this.vy < 0) { this.y = Math.max(...hit.map((b) => b.y + 1)); this.grounded = true; }
      this.vy = 0;
    }

    if (this.ashore) {
      // Landed back on the ship?
      const p = this.aboard(this.x, this.y, this.z), on = this.vy < 0 && !wet ? this.hits(p.x, p.y, p.z, this.ship) : [];
      const top = Math.max(...on.map((b) => b.y + 1));
      if (on.length && top - p.y < 0.7) { p.y = top; this.board(p); this.vy = 0; this.grounded = true; }
      else if (depthAt(this.x, this.z) > 10 && Math.hypot(this.x - this.ship.x, this.z - this.ship.z) > TETHER) this.respawn();
    } else {
      this.leaveShip();
      if (!this.ashore && this.y < 0.5) this.respawn(); // fell overboard
    }
  }

  get eye() { return [this.x, this.y + EYE - this.lag, this.z]; }
}
