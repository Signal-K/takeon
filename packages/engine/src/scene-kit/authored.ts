import type { SceneDocumentSpec, SceneObjectSpec } from './types.js';
import { getSceneComponent } from './runtime.js';

/**
 * The default TakeOn component(s) attached to the first object that declares
 * each mechanic when a scene is compiled. A host can override any entry, or
 * declare explicit `components` on an object to keep its own composition.
 */
export const DEFAULT_COMPONENTS_BY_MECHANIC: Readonly<Record<string, readonly string[]>> = {
  world: ['BaseWorldSimulation', 'BaseCamera'],
  construction: ['BuildSiteInteraction'],
  'mission-planning': ['MissionBoard', 'MissionPlanner'],
  'rocket-assembly': ['StagedRocket', 'LaunchpadState', 'LaunchSequence'],
  flight: ['FlightProgress'],
  landing: ['LandingSequence'],
  'laser-mining': ['LaserMining'],
  delivery: ['Delivery', 'HomeDelivery'],
  economy: ['EconomyMarket'],
  progression: ['ProgressionTrack'],
  training: ['TrainingCoach'],
  instruments: ['InstrumentFeed'],
  tess: ['TessReview'],
  'asteroid-review': ['AsteroidReview'],
  'saturn-review': ['SaturnReview'],
  records: ['MissionHistory'],
  persistence: ['PersistenceOutbox'],
  'community-research': ['ResearchLedger'],
  'sky-events': ['SkyCalendar'],
};

export interface CompileSceneOptions {
  /** Replace or extend the mechanic-to-component defaults for this scene. */
  defaults?: Readonly<Record<string, readonly string[]>>;
  /** Extra components to attach to the first object when not already present. */
  ensure?: readonly string[];
}

/** All mechanics declared on scene objects, in first-seen order. */
export function sceneMechanics(doc: SceneDocumentSpec): string[] {
  const seen = new Set<string>();
  for (const object of doc.objects) {
    for (const mechanic of object.mechanics ?? []) seen.add(mechanic);
  }
  return [...seen];
}

function componentsOf(object: SceneObjectSpec): string[] {
  return [...(object.components ?? [])];
}

/**
 * Compile an authored scene into a component-complete TakeOn scene document.
 *
 * Existing `components` are kept. Every mechanic that no component covers yet
 * gets its TakeOn default component(s) attached to the first object declaring
 * that mechanic. The result validates unless the scene names an unknown
 * component or broken parent/slot.
 */
export function compileAuthoredScene(doc: SceneDocumentSpec, options: CompileSceneOptions = {}): SceneDocumentSpec {
  const defaults = { ...DEFAULT_COMPONENTS_BY_MECHANIC, ...(options.defaults ?? {}) };
  const objects = doc.objects.map((object) => ({ ...object, components: componentsOf(object) }));
  const used = new Set<string>();
  const covered = new Set<string>();
  for (const object of objects) {
    for (const name of object.components ?? []) {
      used.add(name);
      const definition = getSceneComponent(name);
      for (const mechanic of definition?.mechanics ?? []) covered.add(mechanic);
    }
  }
  for (const object of objects) {
    for (const mechanic of object.mechanics ?? []) {
      if (covered.has(mechanic)) continue;
      for (const name of defaults[mechanic] ?? []) {
        if (used.has(name)) {
          covered.add(mechanic);
          continue;
        }
        object.components!.push(name);
        used.add(name);
        covered.add(mechanic);
        for (const extra of getSceneComponent(name)?.mechanics ?? []) covered.add(extra);
      }
      // No TakeOn default exists for this mechanic: leave it for validate to
      // report if the scene has no explicit component.
    }
  }
  for (const name of options.ensure ?? []) {
    if (used.has(name)) continue;
    const target = objects.find((object) => (object.kind === 'world' && object.components?.length === 0) || object.kind === 'world') ?? objects[0];
    if (!target) break;
    target.components = [...(target.components ?? []), name];
    used.add(name);
  }
  return { ...doc, objects };
}
