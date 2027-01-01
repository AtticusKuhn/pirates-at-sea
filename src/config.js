// Everything you'd want to tweak to change how the ship feels.
export const TICK = 1;              // seconds between force updates (GAME_DESIGN: 1 tick/second)

export const SAIL_FORCE = 4.5;      // push per sail block in a full following wind
export const HEADWIND_DRIVE = 0.35; // fraction of drive left when pointing straight into the wind
export const FORWARD_DRAG = 0.018;  // higher = lower top speed
export const SIDE_GRIP = 0.7;       // how quickly sideways sliding dies out (1/s); lower = driftier
export const RUDDER_FORCE = 640;    // higher = tighter turns
export const TURN_DAMPING = 0.4;    // how quickly turning dies out (1/s); lower = heavier feel

export const RUDDER_MAX = 0.75;     // radians
export const RUDDER_SPEED = 0.8;    // radians/second while twisting

export const WIND_SPEED = 1;        // 1 = normal breeze
export const CURRENT_SPEED = 0.5;   // blocks/second

export const WALK_SPEED = 4.3;
export const RUN_SPEED = 6.5;
export const SWIM_SPEED = 3.4;
export const CLIMB_SPEED = 8;       // up the ship's side
export const JUMP_SPEED = 7.2;
export const GRAVITY = 21;
