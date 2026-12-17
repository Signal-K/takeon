/**
 * Scene kit: reusable, renderer-agnostic components for authored scenes.
 *
 * A host scene is a list of objects (world, structure, vehicle, panel, button…)
 * with mechanics and component names. The kit compiles that list into live
 * component instances, resolves frames, routes commands and keeps pure state.
 * It is the same vocabulary Landnam uses in `shared/authoring/scenes/*.toml`,
 * so a scene can be built from TakeOn components before a host adds its own
 * presentation or content.
 */

export interface SceneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneSlot extends SceneRect {
  layer?: string;
}

export interface SceneObjectSpec {
  id: string;
  kind: string;
  parent?: string;
  slot?: string;
  rect?: SceneRect;
  space?: 'safe-area' | 'parent';
  layout?: string;
  mechanics?: string[];
  components?: string[];
  label?: string;
  prefab?: string;
  asset?: string;
  bindings?: Record<string, string>;
  /** Component configuration; keyed by component name when several components share an object. */
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SceneDocumentSpec {
  id: string;
  type?: string;
  name?: string;
  slots?: Record<string, SceneSlot>;
  objects: SceneObjectSpec[];
}

export interface SceneInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface ResolvedSceneObject extends SceneObjectSpec {
  /** Pixels when width/height are given; normalized 0..1 otherwise. */
  frame: SceneRect;
  layer: string;
  depth: number;
}

/**
 * One live component on one scene object. State is plain data so a host can
 * snapshot it, send it over a worker boundary or persist it.
 */
export interface SceneComponent<S = unknown> {
  readonly name: string;
  readonly state: S;
  update?(dt: number): void;
  command?(name: string, payload?: unknown): unknown;
  snapshot(): S;
}

/** The slice of the runtime a component can reach while it runs. */
export interface SceneRuntimeLike {
  readonly time: number;
  get<S = unknown>(objectId: string, name: string): SceneComponent<S> | undefined;
  state<S = unknown>(objectId: string, name: string): S | undefined;
  invoke<T = unknown>(objectId: string, name: string, command: string, payload?: unknown): T | undefined;
  find<S = unknown>(name: string): SceneComponent<S> | undefined;
}

export interface SceneComponentEnvironment<C = Record<string, unknown>> {
  object: SceneObjectSpec;
  scene: SceneDocumentSpec;
  config: C;
  runtime: SceneRuntimeLike;
}

export interface SceneComponentDefinition<S = unknown, C = Record<string, unknown>> {
  name: string;
  mechanics: readonly string[];
  description: string;
  create(env: SceneComponentEnvironment<C>): SceneComponent<S>;
}

export interface SceneRuntimeOptions {
  width?: number;
  height?: number;
  insets?: SceneInsets;
  /** Per-object, per-component configuration overrides: config[objectId][componentName]. */
  config?: Record<string, Record<string, Record<string, unknown> | undefined> | undefined>;
  /** Extra or replacement component definitions for this runtime only. */
  components?: readonly SceneComponentDefinition[];
}

export function cloneState<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value)) as T;
}
