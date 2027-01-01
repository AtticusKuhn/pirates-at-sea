// Wind and ocean current: smooth vector fields over space and time.
import { WIND_SPEED, CURRENT_SPEED } from './config.js';

export function windAt(x, z, t) {
  const a = -1.9 + 0.5 * Math.sin(x / 410 + t / 90) + 0.5 * Math.sin(z / 530 - t / 130);
  const s = WIND_SPEED * (1 + 0.15 * Math.sin(x / 190 - z / 230 + t / 17));
  return { x: s * Math.cos(a), z: s * Math.sin(a) };
}

export function currentAt(x, z) {
  const a = 2 * Math.sin(x / 700) + 2 * Math.cos(z / 600);
  return { x: CURRENT_SPEED * Math.cos(a), z: CURRENT_SPEED * Math.sin(a) };
}
