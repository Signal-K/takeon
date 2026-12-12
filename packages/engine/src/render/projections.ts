import type { BodyFrame, BodyPoint, ScenePerspective, SceneWindow } from '../world/frame.js';
import { pointToCoord } from '../world/frame.js';
import { CAMERA_ELEVATION_DEG, project, TILE_H, TILE_W, TILE_Z } from './sprites.js';

/**
 * Renderer-agnostic projections from body coordinates to a scene frame.
 *
 * A projection answers one question: given a point on (or above) a body and
 * the window being looked at, where does it land, how large is it, how far
 * away is it, and is it visible at all? It returns normalised coordinates so
 * any painter — Canvas 2D, WebGL, Pixi, SVG, a DOM overlay — can scale them
 * to its own viewport and still agree.
 *
 * Five perspectives cover the representations a location can take:
 *
 * - `orbit`       the body as a disc seen from space (orthographic sphere)
 * - `top-down`    a plan view: east/north, elevation only as depth
 * - `oblique`     the engine's 2:1 isometric diorama
 * - `side-scroll` a east/up slice, depth along north
 * - `perspective` a 3D camera with yaw, pitch, distance and field of view
 */

export type { ScenePerspective };

/**
 * A projected point in the scene frame.
 *
 * `x`/`y` are 0..1, screen convention (y down). `depth` is metres from the
 * camera along the view axis: larger is farther, so painting far-to-near is a
 * descending sort. `scale` is the fraction of the frame covered by one metre,
 * so a marker of radius `r` metres draws `r * scale` wide. `visible` is false
 * for points behind the body, outside the window, or behind the camera.
 */
export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
  scale: number;
  visible: boolean;
}

export interface ProjectionOptions {
  /** Orbit/perspective: camera longitude relative to the frame origin, degrees. */
  yawDeg?: number;
  /** Orbit/perspective: camera latitude / tilt above the horizon, degrees. */
  pitchDeg?: number;
  /** Perspective: distance from the window centre, metres. Default 1.5 spans. */
  distanceM?: number;
  /** Perspective: vertical field of view, degrees. Default 55. */
  fovDeg?: number;
  /** Oblique: camera elevation above the horizon, degrees. Default 60, the engine's camera. */
  elevationDeg?: number;
}

export interface Projection {
  readonly kind: ScenePerspective;
  project(frame: BodyFrame, window: SceneWindow, point: BodyPoint): ProjectedPoint;
}

const DEG = Math.PI / 180;

const hidden: ProjectedPoint = { x: 0.5, y: 0.5, depth: 0, scale: 0, visible: false };

/** Build one of the built-in projections. */
export function makeProjection(kind: ScenePerspective, opts: ProjectionOptions = {}): Projection {
  switch (kind) {
    case 'orbit':
      return orbitProjection(opts);
    case 'top-down':
      return topDownProjection();
    case 'oblique':
      return obliqueProjection(opts);
    case 'side-scroll':
      return sideScrollProjection();
    case 'perspective':
      return perspectiveProjection(opts);
  }
}

/** A sphere seen from space, orthographic, with the far side culled. */
export function orbitProjection(opts: ProjectionOptions = {}): Projection {
  const yaw = (opts.yawDeg ?? 0) * DEG;
  const pitch = (opts.pitchDeg ?? 0) * DEG;
  return {
    kind: 'orbit',
    project(frame, _window, point) {
      const coord = pointToCoord(frame, point);
      const lat = coord.lat * DEG;
      const dLon = (coord.lon - frame.originLon) * DEG - yaw;
      const cosLat = Math.cos(lat);
      const sx = cosLat * Math.sin(dLon);
      const sy = Math.cos(pitch) * Math.sin(lat) - Math.sin(pitch) * cosLat * Math.cos(dLon);
      const facing = Math.sin(pitch) * Math.sin(lat) + Math.cos(pitch) * cosLat * Math.cos(dLon);
      const visible = facing > 0;
      const radius = frame.radiusM;
      return {
        x: 0.5 + sx / 2,
        y: 0.5 - sy / 2,
        depth: radius * (1 - facing),
        // One metre of surface is one part of the disc's diameter.
        scale: 1 / (2 * radius),
        visible,
      };
    },
  };
}

/** Plan view: east/north on screen, elevation only as depth. */
export function topDownProjection(): Projection {
  return {
    kind: 'top-down',
    project(_frame, window, point) {
      const u = 0.5 + (point.x - window.centre.x) / window.spanM;
      const v = 0.5 + (point.y - window.centre.y) / window.spanM;
      const visible = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      return {
        x: u,
        y: 1 - v,
        // Higher ground paints later (nearer the camera).
        depth: -point.z,
        scale: 1 / window.spanM,
        visible,
      };
    },
  };
}

/** The engine's isometric diorama: 2:1 ground plane, voxel height. */
export function obliqueProjection(opts: ProjectionOptions = {}): Projection {
  const elevationDeg = opts.elevationDeg ?? CAMERA_ELEVATION_DEG;
  // The engine's default iso camera is 60°; at that angle the shipping
  // sprite metrics are reused exactly, so the two projections cannot drift.
  const isDefault = elevationDeg === CAMERA_ELEVATION_DEG;
  const elevation = (elevationDeg * Math.PI) / 180;
  const tileH = isDefault ? TILE_H : TILE_W * Math.sin(elevation);
  const tileZ = isDefault ? TILE_Z : (TILE_W / 2) * Math.cos(elevation);
  return {
    kind: 'oblique',
    project(frame, window, point) {
      const gx = (point.x - window.centre.x) / frame.tileM;
      const gy = (window.centre.y - point.y) / frame.tileM;
      const gz = (point.z - window.centre.z) / frame.voxelM;
      const sx = (gx - gy) * (TILE_W / 2);
      const sy = ((gx + gy) * tileH) / 2 - gz * tileZ;
      const groundTiles = window.spanM / frame.tileM;
      const spanPx = Math.max(1, groundTiles * TILE_W);
      const x = 0.5 + sx / spanPx;
      const y = 0.5 + sy / spanPx;
      return {
        x,
        y,
        depth: -(gx + gy),
        // One metre covers this fraction of the frame, the same contract as
        // every other projection (not one pixel of the internal iso space).
        scale: 1 / window.spanM,
        visible: x >= 0 && x <= 1 && y >= 0 && y <= 1,
      };
    },
  };
}

/** A slice of the surface drawn east/up, with north along the view axis. */
export function sideScrollProjection(): Projection {
  return {
    kind: 'side-scroll',
    project(_frame, window, point) {
      const x = 0.5 + (point.x - window.centre.x) / window.spanM;
      const y = 0.5 - (point.z - window.centre.z) / window.heightM;
      const visible = x >= 0 && x <= 1 && y >= 0 && y <= 1;
      return {
        x,
        y,
        depth: -point.y,
        scale: 1 / window.spanM,
        visible,
      };
    },
  };
}

/** A 3D camera with yaw, pitch, distance and field of view. */
export function perspectiveProjection(opts: ProjectionOptions = {}): Projection {
  const yaw = (opts.yawDeg ?? 45) * DEG;
  const pitch = (opts.pitchDeg ?? 30) * DEG;
  const fov = (opts.fovDeg ?? 55) * DEG;
  const focal = 0.5 / Math.tan(fov / 2);
  const near = 0.1;
  return {
    kind: 'perspective',
    project(_frame, window, point) {
      const distance = opts.distanceM ?? window.spanM * 1.5;
      // Camera sits above and to one side of the window centre.
      const cx = window.centre.x + distance * Math.cos(pitch) * Math.cos(yaw);
      const cy = window.centre.y + distance * Math.cos(pitch) * Math.sin(yaw);
      const cz = window.centre.z + distance * Math.sin(pitch);
      // Basis: right (east-ish), up (above the horizon), forward (to centre).
      const right = { x: -Math.sin(yaw), y: Math.cos(yaw), z: 0 };
      const forward = {
        x: (window.centre.x - cx) / distance,
        y: (window.centre.y - cy) / distance,
        z: (window.centre.z - cz) / distance,
      };
      const up = {
        x: right.y * forward.z - right.z * forward.y,
        y: right.z * forward.x - right.x * forward.z,
        z: right.x * forward.y - right.y * forward.x,
      };
      const dx = point.x - cx;
      const dy = point.y - cy;
      const dz = point.z - cz;
      const viewX = dx * right.x + dy * right.y + dz * right.z;
      const viewY = dx * up.x + dy * up.y + dz * up.z;
      const viewZ = dx * forward.x + dy * forward.y + dz * forward.z;
      const visible = viewZ > near;
      if (!visible) return hidden;
      return {
        x: 0.5 + (viewX / viewZ) * focal * 0.5,
        y: 0.5 - (viewY / viewZ) * focal * 0.5,
        depth: viewZ,
        scale: focal / viewZ,
        visible,
      };
    },
  };
}

/** A game object placed by body coordinates, not by a scene's pixels. */
export interface FrameObject {
  id: string;
  kind: string;
  /** Absolute position in the body frame. */
  point: BodyPoint;
  variant?: string;
  /** Visual radius in metres, used for markup and picking. */
  radiusM?: number;
  data?: Record<string, unknown>;
}

export interface ProjectedObject extends FrameObject {
  projected: ProjectedPoint;
}

export interface ProjectObjectsOptions {
  frame: BodyFrame;
  window: SceneWindow;
  projection: Projection;
  /** Paint far-to-near (default). Pass false to keep input order. */
  sort?: boolean;
}

/**
 * Project a list of body-placed objects into the scene frame. Culled objects
 * are dropped, so a host can pass every object it knows about and let the
 * projection decide what this scene shows.
 */
export function projectObjects(objects: readonly FrameObject[], opts: ProjectObjectsOptions): ProjectedObject[] {
  const out: ProjectedObject[] = [];
  for (const object of objects) {
    const projected = opts.projection.project(opts.frame, opts.window, object.point);
    if (!projected.visible) continue;
    out.push({ ...object, projected });
  }
  if (opts.sort !== false) out.sort((a, b) => b.projected.depth - a.projected.depth);
  return out;
}

/** Normalised frame coordinates in pixels, for a concrete viewport. */
export function toPixels(
  point: ProjectedPoint,
  viewport: { width: number; height: number },
): { x: number; y: number } {
  return { x: point.x * viewport.width, y: point.y * viewport.height };
}
