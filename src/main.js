import * as THREE from 'three';
import { Ship } from './ship.js';
import { Island } from './island.js';
import { Ocean } from './ocean.js';
import { Sky } from './sky.js';
import { Player } from './player.js';
import { waveHeight } from './waves.js';
import { windAt } from './fields.js';
import { LIFT } from './terrain.js';
import { RUDDER_MAX } from './config.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

const horizon = new THREE.Color(0xf3dcb4);
const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(horizon, 500, 1600);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 7000);

scene.add(new THREE.HemisphereLight(0xdff1ff, 0x7c8a86, 1.9));
const sun = new THREE.DirectionalLight(0xffe2b0, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.05;
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
scene.add(sun, sun.target);

const ship = new Ship();
scene.add(ship.group);
const island = new Island(scene);
const player = new Player(ship, island);
const ocean = new Ocean(scene, sunDir, horizon);
const sky = new Sky(scene, sunDir, horizon);

// --- Input -----------------------------------------------------------------
const keys = new Set();
const $ = (id) => document.getElementById(id);
let playing = false;
function setPlaying(on) {
  playing = on;
  $('start').style.display = on ? 'none' : '';
  keys.clear();
}
// Title screen first, then the controls, then the game
function leaveTitle() {
  $('title').classList.add('gone');
  $('title').inert = true;
}
$('title').addEventListener('click', leaveTitle);
addEventListener('keydown', (e) => {
  if (!$('title').inert && !e.repeat && /^(Enter|NumpadEnter|Space)$/.test(e.code)) { e.preventDefault(); leaveTitle(); }
});
$('start').addEventListener('click', () => {
  setPlaying(true);
  canvas.requestPointerLock()?.catch?.(() => {}); // without it, drag to look
});
document.addEventListener('pointerlockchange', () => setPlaying(document.pointerLockElement === canvas));
addEventListener('blur', () => keys.clear());
addEventListener('keydown', (e) => {
  if (!playing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyE') player.interact();
  if (e.code === 'KeyF' && !player.ashore) ship.anchored ? ship.weighAnchor() : ship.dropAnchor();
  if (e.code === 'KeyV') player.outside = !player.outside;
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('mousedown', () => playing && player.interact());
addEventListener('mousemove', (e) => {
  if (playing && (document.pointerLockElement || e.buttons)) player.look(e.movementX, e.movementY);
});

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// --- Camera and HUD --------------------------------------------------------
const look = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
let chaseYaw = 0;
function placeCamera(dt) {
  chaseYaw += (ship.yaw - chaseYaw) * (1 - Math.exp(-dt * 1.2));
  if (player.ashore) {
    camera.position.copy(island.toWorld(...player.eye));
    camera.quaternion.setFromEuler(euler.set(player.pitch, player.yaw, 0));
    if (player.outside) { // over the shoulder, as far back as there's room for
      const back = new THREE.Vector3(0, 0, 0.25).applyQuaternion(camera.quaternion);
      camera.position.y += 0.6;
      for (let i = 0; i < 24; i++) {
        const p = camera.position.clone().add(back);
        if (island.blockAt(Math.round(p.x), Math.floor(p.y - LIFT), Math.round(p.z))) break;
        if (p.y < waveHeight(p.x, p.z, ship.time) + 0.4) break;
        camera.position.copy(p);
      }
    }
  } else if (player.outside) {
    const p = Math.min(0.1, player.pitch - 0.25);
    camera.quaternion.setFromEuler(euler.set(p, chaseYaw + player.yaw, 0));
    camera.position.set(0, 0, 66).applyQuaternion(camera.quaternion).add(new THREE.Vector3(ship.x, 16, ship.z));
    camera.position.y = Math.max(camera.position.y, waveHeight(camera.position.x, camera.position.z, ship.time) + 1.5);
  } else {
    camera.position.copy(ship.toWorld(...player.eye));
    camera.quaternion.copy(ship.group.quaternion)
      .multiply(look.setFromEuler(euler.set(player.pitch, player.yaw, 0)));
  }
  camera.updateMatrixWorld();
}

function prompt() {
  if (player.climb) return '';
  if (player.ashore) return player.nearShip ? 'E to climb aboard' : '';
  const out = [];
  if (player.holding) out.push('A / D to twist, E to let go');
  else if (player.nearRudder) out.push('E to grab the rudder');
  if (ship.haulingOff) out.push('Hauling off the shore...');
  else if (ship.anchored) out.push(out.length ? 'F to set sail' : 'At anchor: jump over the side to go ashore, F to set sail');
  else if (ship.inShallows) out.push('F to drop anchor');
  return out.join('. ');
}

const promptEl = document.querySelector('#prompt span');
function hud() {
  const deg = ((Math.round(-ship.yaw * 180 / Math.PI) % 360) + 360) % 360;
  $('speed').textContent = `${Math.max(0, ship.speed).toFixed(1)} blocks/s`;
  $('heading').textContent = `${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]} ${deg}°`;
  const w = windAt(ship.x, ship.z, ship.time);
  const view = player.ashore ? player.yaw : (player.outside ? chaseYaw : ship.yaw) + player.yaw;
  $('wind').style.transform = `rotate(${Math.atan2(w.x, -w.z) + view}rad)`;
  $('cross').style.display = player.outside ? 'none' : '';
  const text = prompt();
  if (promptEl.textContent !== text) promptEl.textContent = text;
  $('gauge').style.display = player.holding ? 'block' : 'none';
  $('needle').style.transform = `translateX(${-ship.rudder / RUDDER_MAX * 114}px)`;
}

// How far around the target shadows reach
function lightArea(r) {
  const c = sun.shadow.camera;
  if (c.right === r) return;
  Object.assign(c, { left: -r, right: r, top: r, bottom: -r });
  c.updateProjectionMatrix();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (playing) {
    player.update(dt, keys);
    ship.update(dt);
    const at = player.world;
    if (player.splashed) { ocean.splash(at.x, at.z, ship.time); player.splashed = false; }
    ocean.update(dt, ship, player.ashore ? at : ship);
  }
  placeCamera(playing ? dt : 0);
  sky.update(camera, ship.time);
  island.update(camera);
  if (player.ashore) sun.target.position.copy(player.world).y += 8;
  else sun.target.position.set(ship.x, 18, ship.z);
  lightArea(player.ashore ? 60 : 38);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 80);
  hud();
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

if (import.meta.env.DEV) window.game = { ship, player, island, ocean, camera, renderer, frame }; // for poking at in the console
