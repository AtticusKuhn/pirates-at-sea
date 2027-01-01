import * as THREE from 'three';
import { waveGLSL, waveHeight } from './waves.js';
import { HULL } from './ship.js';
import { depths, SIZE } from './terrain.js';

const N = 512, CELL = 0.5; // foam map: one texel per half block, wraps around the ship
const STEP = 1.5;

// Fine grid near the ship, stretching out to the horizon
function oceanGeometry() {
  const half = [];
  for (let x = 0, s = STEP; x < 4500; x += s) { half.push(x); if (x >= 90) s *= 1.12; }
  const a = [...half.slice(1).reverse().map((v) => -v), ...half], n = a.length;
  const pos = new Float32Array(n * n * 3), idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    pos[k * 3] = a[i]; pos[k * 3 + 2] = a[j];
    if (i < n - 1 && j < n - 1) idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class Ocean {
  constructor(scene, sun, horizon) {
    this.foam = new Uint8Array(N * N);
    this.tex = new THREE.DataTexture(this.foam, N, N, THREE.RedFormat);
    const sea = new THREE.DataTexture(depths, SIZE, SIZE, THREE.RedFormat);
    sea.magFilter = sea.minFilter = THREE.LinearFilter;
    sea.needsUpdate = true;
    this.trails = [];
    this.clock = 0;
    this.uniforms = {
      time: { value: 0 }, origin: { value: new THREE.Vector2() }, shipAt: { value: new THREE.Vector2() },
      depths: { value: sea }, lagoon: { value: new THREE.Color(0x5cc4b8) }, foam: { value: this.tex },
      sun: { value: sun }, horizon: { value: horizon },
      deep: { value: new THREE.Color(0x155a7c) }, mid: { value: new THREE.Color(0x1b7d97) },
      light: { value: new THREE.Color(0x41a9ad) }, white: { value: new THREE.Color(0xf4f3e4) },
    };
    this.mesh = new THREE.Mesh(oceanGeometry(), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
        uniform float time; uniform vec2 origin; varying vec3 vW;
        ${waveGLSL}
        void main() {
          vec2 p = position.xz + origin;
          float fade = 1.0 - smoothstep(90.0, 280.0, length(position.xz));
          vW = vec3(p.x, waves(p, time).x * fade, p.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }`,
      fragmentShader: `
        uniform float time; uniform vec2 shipAt; uniform sampler2D foam;
        uniform vec3 sun, horizon, deep, mid, light, white, lagoon; varying vec3 vW;
        ${waveGLSL}
        float hash(vec2 p) {
          uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334677u, 3812015801u);
          uint n = (q.x ^ q.y) * 1597334677u;
          n ^= n >> 15; n *= 2246822519u; n ^= n >> 13;
          return float(n >> 8) / 16777216.0;
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
        }
        void main() {
          float d = distance(cameraPosition, vW);
          // Square "pixels" on the water, doubling in size with distance
          float cell = ${CELL} * exp2(floor(max(0.0, log2(d / 40.0))));
          vec2 id = floor(vW.xz / cell), p = (id + 0.5) * cell;
          vec3 w = waves(p, time);
          vec3 n = normalize(vec3(-w.y, 1.0, -w.z));
          vec3 V = normalize(cameraPosition - vW);
          float h = hash(id);

          float shade = 0.45 + w.x * 0.22 + (dot(n, sun) - sun.y) * 1.6;
          shade += (noise(p / 7.0 + time * 0.12) - 0.5) * 0.35 + (h - 0.5) * 0.1;
          shade -= smoothstep(0.5, 0.75, noise(p / 130.0)) * 0.35;
          shade = clamp(floor(shade * 7.0 + 0.5) / 7.0, 0.0, 1.0);
          vec3 c = shade < 0.5 ? mix(deep, mid, shade * 2.0) : mix(mid, light, shade * 2.0 - 1.0);

          // Turquoise shallows, in steps
          float sea = seaDepth(p);
          float shoal = 1.0 - smoothstep(0.0, 12.0, sea + (noise(p / 5.0) - 0.5) * 2.0);
          c = mix(c, lagoon * (0.8 + shade * 0.35), floor(shoal * 6.0 + 0.5) / 6.0 * 0.85);

          // Little drifting dashes, which give the eye something to measure speed against
          float nearby = 1.0 - smoothstep(60.0, 260.0, d);
          vec2 dash = floor(p / vec2(2.0, 0.5));
          float dh = hash(dash + 91.0);
          if (dh > 0.972 && sin(time * 0.6 + dh * 4000.0) > 0.2) c = mix(c, light * 1.25, nearby);

          // Whitecaps
          if (w.x + (noise(p * vec2(0.35, 0.9) + time * 0.25) - 0.5) * 1.6 > 1.38) c = mix(c, white, 0.75);

          // Surf: foam washing at the waterline, and a broken line of breakers rolling in
          float lap = time * 0.7 + noise(p / 8.0) * 6.0;
          if (sea < 0.45 + 0.3 * sin(lap) + (h - 0.5) * 0.25) c = mix(c, white, 0.85);
          float roll = fract(lap / 6.2832);
          if (abs(sea - 3.0 * (1.0 - roll) - 0.4) < 0.16 && h < 0.35 + roll * 0.6) c = mix(c, white, 0.6);

          // Sky reflection and sun glitter
          c = mix(c, horizon, 0.45 * pow(1.0 - max(dot(V, n), 0.0), 5.0));
          vec3 gn = normalize(n + vec3(h - 0.5, 0.0, hash(id + 37.0) - 0.5) * 0.3);
          float flick = hash(id + floor(time * 3.0) * 13.0);
          if (pow(max(dot(reflect(-V, gn), sun), 0.0), 90.0) > 0.35 + flick * 0.5) c = mix(c, vec3(1.0, 0.86, 0.6), 0.7);

          // Wake, dissolving pixel by pixel
          vec2 fc = floor(vW.xz / ${CELL});
          float fo = texelFetch(foam, ivec2(mod(fc, ${N}.0)), 0).r;
          fo *= 1.0 - smoothstep(95.0, 125.0, distance(vW.xz, shipAt));
          if (fo > 0.08 + hash(fc + 5.0) * 0.75) c = mix(c, white, 0.85);

          c = mix(c, horizon, smoothstep(200.0, 1700.0, d));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // Chunky spray cubes
    this.drops = [];
    this.spray = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xf4f8f2, emissive: 0x556668 }), 160);
    this.spray.frustumCulled = false;
    this.spray.count = 0;
    scene.add(this.spray);
  }

  stamp(x, z, v) {
    const m = (a) => ((Math.floor(a / CELL) % N) + N) % N;
    const i = m(z) * N + m(x);
    if (v > this.foam[i]) this.foam[i] = v;
  }

  // Something heavy falls in
  splash(x, z, t) {
    for (let i = 0; i < 26 && this.drops.length < 160; i++) {
      const a = Math.random() * 6.283, v = 0.8 + Math.random() * 2;
      this.drops.push({ x, z, y: waveHeight(x, z, t) + 0.1, s: 0.1 + Math.random() * 0.14, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 2 + Math.random() * 4 });
    }
  }

  // The fine part of the grid stays around the focus: wherever you are
  update(dt, ship, focus) {
    const u = this.uniforms, rnd = Math.random;
    u.time.value = ship.time;
    u.origin.value.set(Math.round(focus.x / STEP) * STEP, Math.round(focus.z / STEP) * STEP);
    u.shipAt.value.set(ship.x, ship.z);

    const f = ship.forward, rx = -f.z, rz = f.x, speed = Math.max(0, ship.speed);
    const at = (a, s) => [ship.x + f.x * a + rx * s, ship.z + f.z * a + rz * s];

    this.clock += dt;
    while (this.clock > 0.05) {
      this.clock -= 0.05;
      const foam = this.foam;
      for (let i = 0; i < foam.length; i++) if (foam[i]) foam[i] = Math.max(0, foam[i] - 1.1);

      for (const side of [-1, 1]) {
        // Bow wave arms spreading outwards
        const [x, z] = at(HULL.reach - 3, side * 2);
        if (rnd() < speed / 5) {
          const out = side * (0.6 + speed * 0.17);
          this.trails.push({ x, z, vx: rx * out, vz: rz * out, life: 9 + rnd() * 3, on: rnd() < 0.8 });
        }
        // Foam along the hull
        for (let i = 0; i < 9; i++) {
          const a = HULL.reach * (1 - rnd() * 2);
          this.stamp(...at(a, side * (Math.min(HULL.half - 0.4, 0.8 + (HULL.reach - a) * 0.8) + rnd() * 0.5)), 80 + speed * 15);
        }
      }
      for (let i = 0; i < speed * 3; i++) this.stamp(...at(-HULL.reach + 1 - rnd() * 1.5, (rnd() - 0.5) * 2 * HULL.half), 130 + rnd() * 110);
      for (const t of this.trails) {
        t.x += t.vx * 0.05; t.z += t.vz * 0.05; t.life -= 0.05;
        if (t.on) this.stamp(t.x, t.z, Math.min(220, t.life * 28));
      }
      this.trails = this.trails.filter((t) => t.life > 0);
      this.tex.needsUpdate = true;
    }

    // Spray when the bow digs in
    const dig = Math.max(0, -ship.pitch.v) * speed;
    if (rnd() < dt * (speed * 1.5 + dig * 90)) {
      for (let i = 0; i < 2 + dig * 12 && this.drops.length < 160; i++) {
        const side = rnd() < 0.5 ? -1 : 1, [x, z] = at(HULL.reach - 1 - rnd() * 3, side * (1.5 + rnd() * 1.5));
        const out = side * (1 + rnd() * 2.5), go = speed * 0.7;
        this.drops.push({
          x, z, y: waveHeight(x, z, ship.time) + 0.1, s: 0.1 + rnd() * 0.16,
          vx: f.x * go + rx * out, vz: f.z * go + rz * out, vy: 2 + rnd() * (2 + dig * 5),
        });
      }
    }
    const m = new THREE.Matrix4();
    this.drops = this.drops.filter((p) => {
      p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      return p.y > waveHeight(p.x, p.z, ship.time) - 0.2;
    });
    this.drops.forEach((p, i) => this.spray.setMatrixAt(i, m.makeScale(p.s, p.s, p.s).setPosition(p.x, p.y, p.z)));
    this.spray.count = this.drops.length;
    this.spray.instanceMatrix.needsUpdate = true;
  }
}
