import type { Vec2 } from '../types.js';

/**
 * Rover unpacking, presentation only.
 *
 * A rover does not appear on the ground out of nothing: the craft that
 * carried it down is parked beside the landing tile, the rover sits folded
 * on its deck, then unfolds and rolls onto its own tile. This module holds
 * that little timeline. It never changes simulation state, never enters a
 * save, and a host that does not want it simply never calls
 * `startRoverDeploy`.
 */

export interface RoverDeploy {
  /** Tile the lander sits on. The rover starts on its deck. */
  from: Vec2;
  /** Tile the rover ends up on. */
  to: Vec2;
  /** 0..1 timeline position. */
  t: number;
  /** Seconds the whole unpack takes. */
  duration: number;
}

/** Height above the target tile at the start, in projected units. */
export const DEPLOY_LIFT = 15;

let current: RoverDeploy | null = null;

/** Begin an unpack from `from` (the lander) to `to` (the rover's tile). */
export function startRoverDeploy(from: Vec2, to: Vec2, duration = 4.2): void {
  current = {
    from: { x: from.x, y: from.y },
    to: { x: to.x, y: to.y },
    t: 0,
    duration: Math.max(0.6, duration),
  };
}

/** Advance the timeline. The state clears itself when it reaches the end. */
export function updateRoverDeploy(dt: number): void {
  if (!current) return;
  current.t += dt / current.duration;
  if (current.t >= 1) current = null;
}

/** The live unpack, or null when the rover is already on its wheels. */
export function roverDeployState(): RoverDeploy | null {
  return current;
}

export function clearRoverDeploy(): void {
  current = null;
}

/** Smooth 0..1: slow out of the lander, settle onto the ground. */
function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export interface RoverDeployPose {
  /** World tile position the rover should be drawn at. */
  x: number;
  y: number;
  /** Projected units above the ground; 0 once it has settled. */
  lift: number;
  /** 1 = fully unfolded. Folded hardware scales toward the deck below 1. */
  stow: number;
}

/**
 * Pose for the current timeline point. Staged, not one slide: the rover rests
 * packed on the deck, rolls out still folded, and only then unfolds — wheels
 * under it, mast up — on its own tile.
 */
export function roverDeployPose(state: RoverDeploy): RoverDeployPose {
  const t = Math.max(0, Math.min(1, state.t));
  const travel = ease((t - 0.18) / 0.52);
  const unfold = ease((t - 0.62) / 0.34);
  return {
    x: state.from.x + (state.to.x - state.from.x) * travel,
    y: state.from.y + (state.to.y - state.from.y) * travel,
    lift: (1 - travel) * DEPLOY_LIFT,
    stow: 0.12 + 0.88 * unfold,
  };
}
