import * as THREE from 'three';

const RANGE = 1500;

export class Sky {
  constructor(scene, sun, horizon) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { sun: { value: sun }, horizon: { value: horizon }, top: { value: new THREE.Color(0x4a9fc0) } },
      vertexShader: `varying vec3 vD; void main() {
        vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 sun, horizon, top; varying vec3 vD; void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(horizon, top, floor(smoothstep(0.0, 0.55, d.y) * 14.0) / 14.0);
        vec3 r = normalize(cross(vec3(0,1,0), sun)), u = cross(sun, r);
        float s = max(abs(dot(d, r)), abs(dot(d, u)));   // a square sun, of course
        if (dot(d, sun) > 0.0) c = s < 0.055 ? vec3(1.0, 0.93, 0.72) : mix(c, vec3(1.0, 0.86, 0.62), 0.35 * step(s, 0.08));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);

    // Blocky clouds: landmarks that make turning readable on an empty sea
    this.puffs = [];
    for (let c = 0; c < 34; c++) {
      const cx = (Math.random() * 2 - 1) * RANGE, cz = (Math.random() * 2 - 1) * RANGE;
      const y = 190 + Math.random() * 120, n = 4 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) {
        this.puffs.push({
          cx, cz, y: y + (i % 3) * 8, ox: (i - n / 2) * 22, oz: (Math.random() - 0.5) * 44,
          s: [34 + Math.random() * 30, 12 + Math.random() * 12, 30 + Math.random() * 24],
        });
      }
    }
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x777a80 }), this.puffs.length);
    this.clouds.frustumCulled = false;
    scene.add(this.clouds);
  }

  update(camera, t) {
    this.dome.position.copy(camera.position);
    const m = new THREE.Matrix4(), W = RANGE * 2;
    const wrap = (v, c) => c + ((((v - c + RANGE) % W) + W) % W) - RANGE;
    this.puffs.forEach((p, i) => {
      m.makeScale(...p.s).setPosition(
        wrap(p.cx - t * 1.5, camera.position.x) + p.ox, p.y, wrap(p.cz - t * 3, camera.position.z) + p.oz);
      this.clouds.setMatrixAt(i, m);
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
