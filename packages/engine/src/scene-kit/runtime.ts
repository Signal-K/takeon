import {
  cloneState,
  type ResolvedSceneObject,
  type SceneComponent,
  type SceneComponentDefinition,
  type SceneDocumentSpec,
  type SceneInsets,
  type SceneObjectSpec,
  type SceneRect,
  type SceneRuntimeLike,
  type SceneRuntimeOptions,
  type SceneSlot,
} from './types.js';

/** Global component registry, shared by every scene compiled in this process. */
const registry = new Map<string, SceneComponentDefinition>();

export function registerSceneComponent<S, C>(definition: SceneComponentDefinition<S, C>): void {
  if (!definition.name) throw new Error('takeon: a scene component needs a name');
  registry.set(definition.name, definition as SceneComponentDefinition);
}

export function unregisterSceneComponent(name: string): boolean {
  return registry.delete(name);
}

export function getSceneComponent(name: string): SceneComponentDefinition | undefined {
  return registry.get(name);
}

export function listSceneComponents(): readonly SceneComponentDefinition[] {
  return [...registry.values()];
}

export function sceneComponentNames(): string[] {
  return [...registry.keys()];
}

/** Components that implement a mechanic, in registry order. */
export function componentsForMechanic(mechanic: string): readonly SceneComponentDefinition[] {
  return [...registry.values()].filter((component) => component.mechanics.includes(mechanic));
}

export function clearSceneComponents(): void {
  registry.clear();
}

/**
 * Resolve the object hierarchy into frames the same way hosts expect: an
 * explicit rect wins, then a named slot, then the parent frame, then the safe
 * area. Width/height omit gives normalized 0..1 frames.
 */
export function resolveSceneObjects(
  doc: SceneDocumentSpec,
  width = 1,
  height = 1,
  insets: SceneInsets = {},
): ResolvedSceneObject[] {
  const safe: SceneRect = {
    x: insets.left ?? 0,
    y: insets.top ?? 0,
    w: width - (insets.left ?? 0) - (insets.right ?? 0),
    h: height - (insets.top ?? 0) - (insets.bottom ?? 0),
  };
  const toPixels = (rect: SceneRect, bounds: SceneRect = safe): SceneRect => ({
    x: bounds.x + rect.x * bounds.w,
    y: bounds.y + rect.y * bounds.h,
    w: rect.w * bounds.w,
    h: rect.h * bounds.h,
  });
  const slots = doc.slots ?? {};
  const resolved = new Map<string, ResolvedSceneObject>();
  const pending = [...doc.objects];
  while (pending.length) {
    const before = pending.length;
    for (let i = pending.length - 1; i >= 0; i--) {
      const object = pending[i]!;
      const parent = object.parent ? resolved.get(object.parent) : undefined;
      if (object.parent && !parent) continue;
      const slot: SceneSlot | undefined = object.slot ? slots[object.slot] : undefined;
      const rect = object.rect ?? slot;
      const frame = rect
        ? toPixels(rect, object.space === 'parent' && object.rect ? parent?.frame : safe)
        : parent?.frame ?? safe;
      resolved.set(object.id, {
        ...object,
        frame,
        layer: slot?.layer ?? parent?.layer ?? 'world',
        depth: parent ? parent.depth + 1 : 0,
      });
      pending.splice(i, 1);
    }
    if (pending.length === before) {
      throw new Error(`takeon: scene ${doc.id} has an unresolved object hierarchy`);
    }
  }
  return doc.objects.map((object) => resolved.get(object.id)!);
}

/** Throw a useful error when a scene names a missing component, slot or parent. */
export function validateSceneDocument(
  doc: SceneDocumentSpec,
  definitions: readonly SceneComponentDefinition[] = [...registry.values()],
): void {
  const names = new Set(definitions.map((definition) => definition.name));
  const ids = new Set<string>();
  for (const object of doc.objects) {
    if (!object.id) throw new Error(`takeon: scene ${doc.id} has an object without an id`);
    if (ids.has(object.id)) throw new Error(`takeon: scene ${doc.id} repeats object ${object.id}`);
    ids.add(object.id);
    for (const component of object.components ?? []) {
      if (!names.has(component)) {
        throw new Error(`takeon: scene ${doc.id} object ${object.id} needs unknown component ${component}`);
      }
    }
  }
  for (const object of doc.objects) {
    if (object.parent && !ids.has(object.parent)) {
      throw new Error(`takeon: scene ${doc.id} object ${object.id} has unknown parent ${object.parent}`);
    }
    if (object.slot && !doc.slots?.[object.slot]) {
      throw new Error(`takeon: scene ${doc.id} object ${object.id} has unknown slot ${object.slot}`);
    }
  }
  resolveSceneObjects(doc);
}

function configFor(
  object: SceneObjectSpec,
  component: string,
  options: SceneRuntimeOptions,
  componentNames: Set<string>,
): Record<string, unknown> {
  const raw = object.config;
  let base: Record<string, unknown> = {};
  if (raw) {
    // Config is either flat for the object or keyed by component name. Only
    // keyed config entries for this component are passed through.
    const keyed = Object.keys(raw).some((key) => componentNames.has(key));
    if (keyed) {
      const entry = raw[component];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) base = entry as Record<string, unknown>;
    } else {
      base = raw;
    }
  }
  return {
    ...base,
    ...(options.config?.[object.id]?.[component] ?? {}),
  };
}

interface RuntimeEntry {
  object: ResolvedSceneObject;
  component: SceneComponent;
}

/** A live scene compiled from a document and its TakeOn components. */
export class SceneRuntime implements SceneRuntimeLike {
  readonly doc: SceneDocumentSpec;
  readonly objects: ResolvedSceneObject[];
  readonly width: number;
  readonly height: number;
  time = 0;
  private readonly entries: RuntimeEntry[] = [];
  private readonly byKey = new Map<string, SceneComponent>();
  private readonly byObject = new Map<string, RuntimeEntry[]>();

  constructor(doc: SceneDocumentSpec, options: SceneRuntimeOptions = {}) {
    this.doc = doc;
    this.width = options.width ?? 1;
    this.height = options.height ?? 1;
    const definitions = new Map<string, SceneComponentDefinition>();
    for (const definition of registry.values()) definitions.set(definition.name, definition);
    for (const definition of options.components ?? []) definitions.set(definition.name, definition);
    const names = [...definitions.values()];
    validateSceneDocument(doc, names);
    this.objects = resolveSceneObjects(doc, this.width, this.height, options.insets);
    const definitionNames = new Set(definitions.keys());
    for (const object of this.objects) {
      const list: RuntimeEntry[] = [];
      for (const name of object.components ?? []) {
        const definition = definitions.get(name)!;
        const component = definition.create({
          object,
          scene: doc,
          config: configFor(object, name, options, definitionNames),
          runtime: this,
        });
        if (!component.name) (component as { name: string }).name = name;
        const key = `${object.id}:${name}`;
        if (this.byKey.has(key)) throw new Error(`takeon: scene ${doc.id} repeats ${key}`);
        const entry = { object, component };
        this.entries.push(entry);
        this.byKey.set(key, component);
        list.push(entry);
      }
      this.byObject.set(object.id, list);
    }
  }

  get<S = unknown>(objectId: string, name: string): SceneComponent<S> | undefined {
    return this.byKey.get(`${objectId}:${name}`) as SceneComponent<S> | undefined;
  }

  state<S = unknown>(objectId: string, name: string): S | undefined {
    return this.get<S>(objectId, name)?.state;
  }

  find<S = unknown>(name: string): SceneComponent<S> | undefined {
    const entry = this.entries.find((item) => item.component.name === name);
    return entry?.component as SceneComponent<S> | undefined;
  }

  findByObject<S = unknown>(objectId: string, name: string): SceneComponent<S> | undefined {
    return this.get<S>(objectId, name);
  }

  object(id: string): ResolvedSceneObject | undefined {
    return this.objects.find((object) => object.id === id);
  }

  objectsWith(component: string): ResolvedSceneObject[] {
    return this.entries.filter((entry) => entry.component.name === component).map((entry) => entry.object);
  }

  invoke<T = unknown>(objectId: string, name: string, command: string, payload?: unknown): T | undefined {
    const component = this.get(objectId, name);
    if (!component?.command) return undefined;
    return component.command(command, payload) as T | undefined;
  }

  private invokeFirst<T = unknown>(name: string, command: string, payload?: unknown): T | undefined {
    for (const entry of this.entries) {
      if (entry.component.name === name && entry.component.command) {
        const result = entry.component.command(command, payload);
        if (result !== undefined) return result as T;
      }
    }
    return undefined;
  }

  /** Advance every component by dt seconds and the scene clock. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw new Error('takeon: dt must be finite and nonnegative');
    this.time += dt;
    for (const entry of this.entries) entry.component.update?.(dt);
  }

  /**
   * Click in normalized scene coordinates (0..1). The deepest enabled
   * Clickable component whose rect contains the point receives the click,
   * then the other components on that object receive a `click` command.
   */
  click(x: number, y: number): { objectId: string; component: string } | null {
    const candidates = this.entries
      .filter((entry) => entry.component.name === 'Clickable')
      .sort((a, b) => b.object.depth - a.object.depth);
    for (const entry of candidates) {
      const hit = entry.component.command?.('contains', { x, y });
      if (!hit) continue;
      // A disabled action on the same object blocks the hit target too.
      const blocked = (this.byObject.get(entry.object.id) ?? []).some((sibling) => {
        if (sibling.component.name !== 'MissionLaunchAction') return false;
        const state = sibling.component.command?.('state') as { enabled?: boolean } | undefined;
        return state?.enabled === false;
      });
      if (blocked) continue;
      entry.component.command?.('click', { x, y });
      for (const sibling of this.byObject.get(entry.object.id) ?? []) {
        if (sibling === entry) continue;
        sibling.component.command?.('click', { x, y });
      }
      return { objectId: entry.object.id, component: entry.component.name };
    }
    return null;
  }

  /** Plain-data snapshot of the whole scene, safe to persist or post across a worker. */
  snapshot(): {
    id: string;
    time: number;
    objects: { id: string; kind: string; frame: SceneRect; layer: string; components: Record<string, unknown> }[];
  } {
    return {
      id: this.doc.id,
      time: this.time,
      objects: this.objects.map((object) => ({
        id: object.id,
        kind: object.kind,
        frame: object.frame,
        layer: object.layer,
        components: Object.fromEntries(
          (this.byObject.get(object.id) ?? []).map((entry) => [entry.component.name, cloneState(entry.component.snapshot())]),
        ),
      })),
    };
  }
}

export function createSceneRuntime(doc: SceneDocumentSpec, options: SceneRuntimeOptions = {}): SceneRuntime {
  return new SceneRuntime(doc, options);
}
