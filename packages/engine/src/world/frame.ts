import type { BodyDef, Vec2, Vec3 } from '../types.js';

/**
 * One coordinate system per body.
 *
 * A body's voxel grid is a window onto a place: the Moon, a 1000 km slice of
 * its surface, a landing site. This module anchors that grid in a body-fixed
 * frame — metres east/north/up from a datum — and onto the body's sphere as
 * latitude/longitude. Every representation of the same place (orbit view,
 * top-down map, oblique diorama, side-scroll slice, 3D scene) converts from
 * these coordinates, so a crater has one identity everywhere.
 *
 * Pure and DOM-free: no canvas, no camera, no renderer.
 */

/**
 * The perspectives a scene can be drawn from. Named here, next to the body
 * frame, because they all read the same coordinates; `render/projections.js`
 * turns each one into normalised screen space.
 */
export type ScenePerspective = 'orbit' | 'top-down' | 'oblique' | 'side-scroll' | 'perspective';

/** A point in the body-fixed frame, metres: x east, y north, z up. */
export interface BodyPoint extends Vec3 {}

/** A geographic position on the body's sphere, derived from a `BodyPoint`. */
export interface BodyCoord {
  /** Degrees north, -90..90. */
  lat: number;
  /** Degrees east, -180..180. */
  lon: number;
  /** Metres above the body's datum radius. */
  altitude: number;
}

/**
 * Default ground distance covered by one grid tile when a body does not set
 * `spanKm`. Ten kilometres makes a 96-tile world a ~960 km region — a region
 * you can see from orbit and then land in.
 */
export const DEFAULT_TILE_KM = 10;

/**
 * Default body radius in km, used only to turn local metres into latitude and
 * longitude. It is the Moon's mean radius; set `BodyDef.radiusKm` (or pass
 * `radiusKm` to `bodyFrame`) for any other body.
 */
export const DEFAULT_BODY_RADIUS_KM = 1737.4;

export interface BodyFrame {
  bodyId: string;
  /** Grid edge length in tiles. */
  size: number;
  /** Ground distance covered by the whole grid, metres. */
  spanM: number;
  /** Ground distance covered by one tile, metres. */
  tileM: number;
  /** Height of one grid voxel, metres. */
  voxelM: number;
  /** Datum radius, metres. */
  radiusM: number;
  /** Latitude/longitude of the grid centre, degrees. */
  originLat: number;
  originLon: number;
}

export interface BodyFrameOptions {
  /** Grid edge length in tiles. Defaults to `body.size`. */
  size?: number;
  /** Ground distance of the whole grid, km. Defaults to `body.spanKm` or size * 10. */
  spanKm?: number;
  /** Datum radius, km. Defaults to `body.radiusKm` or the Moon's radius. */
  radiusKm?: number;
  /** Height of one voxel, metres. Defaults to one tile (cubic voxels). */
  voxelM?: number;
  /** Latitude of the grid centre. Default 0. */
  originLat?: number;
  /** Longitude of the grid centre. Default 0. */
  originLon?: number;
}

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/** Wrap a longitude into -180..180. */
export function wrapLongitude(lon: number): number {
  const wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/** Clamp latitude to the sphere. */
export function clampLatitude(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

/** Build the shared coordinate frame for a body. */
export function bodyFrame(body: BodyDef, opts: BodyFrameOptions = {}): BodyFrame {
  const size = opts.size ?? body.size;
  const spanKm = opts.spanKm ?? body.spanKm ?? size * DEFAULT_TILE_KM;
  const radiusKm = opts.radiusKm ?? body.radiusKm ?? DEFAULT_BODY_RADIUS_KM;
  const spanM = spanKm * 1000;
  return {
    bodyId: body.id,
    size,
    spanM,
    tileM: spanM / size,
    voxelM: opts.voxelM ?? spanM / size,
    radiusM: radiusKm * 1000,
    originLat: clampLatitude(opts.originLat ?? 0),
    originLon: wrapLongitude(opts.originLon ?? 0),
  };
}

/** A scaled copy of a frame: same place, a different grid resolution. */
export function resizeFrame(frame: BodyFrame, size: number, opts: BodyFrameOptions = {}): BodyFrame {
  return bodyFrame(
    { id: frame.bodyId, size } as unknown as BodyDef,
    {
      size,
      spanKm: opts.spanKm ?? frame.spanM / 1000,
      radiusKm: opts.radiusKm ?? frame.radiusM / 1000,
      voxelM: opts.voxelM ?? frame.voxelM,
      originLat: opts.originLat ?? frame.originLat,
      originLon: opts.originLon ?? frame.originLon,
    },
  );
}

/** Grid tile (fractional allowed) to body-fixed metres. Tile centre at +0.5. */
export function tileToPoint(frame: BodyFrame, tile: Vec2, zVoxels = 0): BodyPoint {
  const half = frame.spanM / 2;
  return {
    x: (tile.x + 0.5) * frame.tileM - half,
    y: half - (tile.y + 0.5) * frame.tileM,
    z: zVoxels * frame.voxelM,
  };
}

/** Body-fixed metres back to a fractional grid tile. */
export function pointToTile(frame: BodyFrame, point: BodyPoint): Vec2 {
  const half = frame.spanM / 2;
  return {
    x: (point.x + half) / frame.tileM - 0.5,
    y: (half - point.y) / frame.tileM - 0.5,
  };
}

/** Nearest whole tile for a body point. */
export function pointToTileIndex(frame: BodyFrame, point: BodyPoint): Vec2 {
  const tile = pointToTile(frame, point);
  return { x: Math.round(tile.x), y: Math.round(tile.y) };
}

/** Offset in metres from the grid centre. */
export function pointOffset(frame: BodyFrame, point: BodyPoint): { east: number; north: number; up: number } {
  return { east: point.x, north: point.y, up: point.z };
}

/** Body-fixed metres to latitude/longitude on the body's sphere. */
export function pointToCoord(frame: BodyFrame, point: BodyPoint): BodyCoord {
  const rho = Math.hypot(point.x, point.y);
  const lat0 = frame.originLat * DEG;
  if (rho < 1e-9) {
    return { lat: frame.originLat, lon: frame.originLon, altitude: point.z };
  }
  const delta = rho / frame.radiusM;
  const sinLat = Math.sin(lat0) * Math.cos(delta) + (point.y / rho) * Math.sin(delta) * Math.cos(lat0);
  const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
  const lonOffset = Math.atan2(
    (point.x / rho) * Math.sin(delta),
    Math.cos(delta) * Math.cos(lat0) - (point.y / rho) * Math.sin(delta) * Math.sin(lat0),
  );
  return {
    lat: clampLatitude(lat * RAD),
    lon: wrapLongitude(frame.originLon + lonOffset * RAD),
    altitude: point.z,
  };
}

/** Latitude/longitude on the body's sphere back to body-fixed metres. */
export function coordToPoint(frame: BodyFrame, coord: BodyCoord): BodyPoint {
  const lat0 = frame.originLat * DEG;
  const lat1 = clampLatitude(coord.lat) * DEG;
  const dLon = wrapLongitude(coord.lon - frame.originLon) * DEG;
  const cosDelta = Math.sin(lat0) * Math.sin(lat1) + Math.cos(lat0) * Math.cos(lat1) * Math.cos(dLon);
  const delta = Math.acos(Math.max(-1, Math.min(1, cosDelta)));
  const distance = delta * frame.radiusM;
  if (distance < 1e-6) return { x: 0, y: 0, z: coord.altitude };
  const bearing = Math.atan2(
    Math.sin(dLon) * Math.cos(lat1),
    Math.cos(lat0) * Math.sin(lat1) - Math.sin(lat0) * Math.cos(lat1) * Math.cos(dLon),
  );
  return {
    x: distance * Math.sin(bearing),
    y: distance * Math.cos(bearing),
    z: coord.altitude,
  };
}

/** Grid tile to latitude/longitude. */
export function tileToCoord(frame: BodyFrame, tile: Vec2, zVoxels = 0): BodyCoord {
  return pointToCoord(frame, tileToPoint(frame, tile, zVoxels));
}

/** Latitude/longitude to a fractional grid tile. */
export function coordToTile(frame: BodyFrame, coord: BodyCoord): Vec2 {
  return pointToTile(frame, coordToPoint(frame, coord));
}

/** Great-circle surface distance between two body points, km. */
export function distanceKm(frame: BodyFrame, a: BodyPoint, b: BodyPoint): number {
  const ca = pointToCoord(frame, a);
  const cb = pointToCoord(frame, b);
  const lat1 = ca.lat * DEG;
  const lat2 = cb.lat * DEG;
  const dLon = wrapLongitude(cb.lon - ca.lon) * DEG;
  const cosDelta = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.acos(Math.max(-1, Math.min(1, cosDelta))) * (frame.radiusM / 1000);
}

/**
 * A rectangular slice of a body used as the stage for one scene.
 *
 * A window is pure geography: a centre point, a horizontal span and a
 * vertical span. It does not know which perspective will draw it, so an
 * orbit view, an oblique diorama and a 1000 km side-scroll slice can all take
 * the same object list and agree on where each object is.
 */
export interface SceneWindow {
  frame: BodyFrame;
  centre: BodyPoint;
  /** Horizontal span, metres. */
  spanM: number;
  /** Vertical span for side and 3D views, metres. */
  heightM: number;
  /** The window's own grid resolution, for level-of-detail hints. */
  cells: number;
}

export interface SceneWindowOptions {
  /** Centre in body-fixed metres. Takes priority over `centreTile`. */
  centre?: BodyPoint;
  /** Centre tile on the frame's grid, used when `centre` is absent. */
  centreTile?: Vec2;
  /** Horizontal span across the window, km. Defaults to the frame's whole span. */
  spanKm?: number;
  /** Vertical span, km. Defaults to a quarter of the horizontal span. */
  heightKm?: number;
  /** Window grid resolution. Default 128. */
  cells?: number;
}

/** Create a scene window over a body frame. */
export function createSceneWindow(frame: BodyFrame, opts: SceneWindowOptions = {}): SceneWindow {
  const centre = opts.centre ?? tileToPoint(frame, opts.centreTile ?? { x: frame.size / 2, y: frame.size / 2 });
  const spanKm = opts.spanKm ?? frame.spanM / 1000;
  const heightKm = opts.heightKm ?? spanKm * 0.25;
  return {
    frame,
    centre: { ...centre },
    spanM: spanKm * 1000,
    heightM: heightKm * 1000,
    cells: opts.cells ?? 128,
  };
}

/** True when a point is inside the window's plan (east/north) bounds. */
export function windowContains(window: SceneWindow, point: BodyPoint, includeHeight = false): boolean {
  const east = (point.x - window.centre.x) / window.spanM;
  const north = (point.y - window.centre.y) / window.spanM;
  if (Math.abs(east) > 0.5 || Math.abs(north) > 0.5) return false;
  if (includeHeight && Math.abs(point.z - window.centre.z) > window.heightM / 2) return false;
  return true;
}

/**
 * A body point in window coordinates: `u` east, `v` north, `w` up, all 0..1
 * with 0.5 at the centre. `w` uses the window's height; `u` and `v` share the
 * horizontal span so the plan stays square.
 */
export function bodyToWindow(window: SceneWindow, point: BodyPoint): { u: number; v: number; w: number } {
  return {
    u: 0.5 + (point.x - window.centre.x) / window.spanM,
    v: 0.5 + (point.y - window.centre.y) / window.spanM,
    w: 0.5 + (point.z - window.centre.z) / window.heightM,
  };
}

/** Window coordinates back to body-fixed metres. */
export function windowToBody(window: SceneWindow, at: { u: number; v: number; w?: number }): BodyPoint {
  return {
    x: window.centre.x + (at.u - 0.5) * window.spanM,
    y: window.centre.y + (at.v - 0.5) * window.spanM,
    z: window.centre.z + ((at.w ?? 0.5) - 0.5) * window.heightM,
  };
}
