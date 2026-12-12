import type { ActiveWeather, Anomaly, BodyDef, RoverState, Structure, Vec2 } from '../types.js';
import type { BodyFrame, BodyPoint, ScenePerspective } from '../world/frame.js';

/**
 * The scene model: a renderer-agnostic description of what is on screen.
 *
 * The simulation owns *state*; a scene is the frame's worth of that state a
 * painter needs, flattened into entities with positions, facings and variants.
 * The built-in isometric and flat views both draw from it, and a host game can
 * take the same scene and draw it with its own technology (Pixi, WebGL, SVG)
 * without reaching into `Simulation`.
 */

/** How a scene is being looked at. `iso` is the voxel diorama; `flat` is the
 * top-down 2D map — the same world, drawn two ways. The union stays open so
 * a host can name its own view (orbit, side-scroll, 3D) without a fork. */
export type ViewKind = 'iso' | 'flat' | (string & {});

export type SceneEntityKind = 'rover' | 'structure' | 'anomaly' | 'marker' | (string & {});

export interface SceneEntity {
  id: string;
  kind: SceneEntityKind;
  /** Tile position; fractional while an entity is between tiles. */
  pos: Vec2;
  /** Surface height in voxels at that tile. */
  z: number;
  /**
   * The same position in the body's shared frame (metres east/north/up).
   * This is what stays constant across orbit, plan, oblique and side-scroll
   * representations of the same place — `pos` is only this grid's indexing.
   */
  point?: BodyPoint;
  /** SE, SW, NW, NE in world space. */
  facing?: 0 | 1 | 2 | 3;
  /** Sub-type the painter switches on (structure type, anomaly type…). */
  variant?: string;
  /** Draw order within a tile; higher paints later. */
  layer?: number;
  label?: string;
  /** Painter hints and gameplay flags (powered, documented, progress…). */
  data?: Record<string, unknown>;
  /**
   * Legacy rover renderer hint. It is process-local, not serializable, and
   * must not be required by host-neutral scene consumers.
   */
  ref?: RoverState | Structure | Anomaly | unknown;
}

/** Data-only entity form for portable scene snapshots and host bridges. */
export type SceneEntitySnapshot = Omit<SceneEntity, 'ref'>;

export interface Scene {
  id: string;
  name: string;
  view: ViewKind;
  /** The coordinate frame this scene's tiles index into. */
  frame?: BodyFrame;
  /** The perspective this frame is drawn from (defaults from `view`). */
  perspective?: ScenePerspective;
  /** World edge length in tiles. */
  size: number;
  maxHeight: number;
  /** Game seconds since landing. */
  time: number;
  /** 0 = night, 1 = noon. */
  daylight: number;
  palette: BodyDef['palette'];
  weather: ActiveWeather | null;
  entities: SceneEntity[];
  /** Deterministic landing/home tile, for framing and map pins. */
  home: Vec2;
}

/** A scene frame that contains no live references into a simulation. */
export type SceneSnapshot = Omit<Scene, 'entities'> & {
  entities: SceneEntitySnapshot[];
};

/** Entities of one kind, in paint order. */
export function entitiesOfKind(scene: Scene, kind: SceneEntityKind): SceneEntity[] {
  return scene.entities.filter((e) => e.kind === kind);
}
