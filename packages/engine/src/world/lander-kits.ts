import { rules as coreRules } from '../data/core-catalog.js';
import type { ResourceKey, Structure, StructureType } from '../types.js';

/**
 * Lander kits.
 *
 * A kit is the data half of a lander: its name, its colours, the modules it
 * lands with and the modules each upgrade adds. The art half is
 * `render/lander-rig.ts`, which has a module sheet for every id used here.
 *
 * A lander's level lives in `Structure.progress`, a field the core already
 * saves for every structure:
 *
 *   progress 0.00 .. 0.25   level 0   as it landed
 *   progress 0.25 .. 0.50   level 1   first upgrade fitted
 *   progress 0.50 .. 0.75   level 2
 *   progress 0.75 .. 1.00   level 3   fully built out
 *
 * The fraction inside a band drives that level's deploy animation, so a mast
 * rises instead of popping into place. See `landerDeploy`.
 */

/** Levels per lander: 0 = as landed, 3 = fully built out. */
export const LANDER_LEVELS = 4;

/** Every module a lander painter knows how to draw. */
export type LanderModuleId =
  | 'stage'
  | 'legs'
  | 'nozzles'
  | 'bus'
  | 'airbags'
  | 'petals'
  | 'ramp'
  | 'mast'
  | 'solar'
  | 'dish'
  | 'boom'
  | 'rtg'
  | 'beacon';

export interface LanderTier {
  /** What this upgrade is called, for menus and logs. */
  name: string;
  /** Modules fitted at this upgrade. */
  modules: LanderModuleId[];
  cost: Partial<Record<ResourceKey, number>>;
}

export interface LanderKit {
  type: StructureType;
  name: string;
  /** Bus colour, guaranteed #rrggbb. */
  body: string;
  /** Trim colour for rails, panels and stripes. */
  accent: string;
  /** Modules present from the moment it lands. */
  base: LanderModuleId[];
  /** One entry per upgrade: tiers[0] takes level 0 → 1. */
  tiers: LanderTier[];
}

const KITS: Record<string, LanderKit> = {
  'lander-viking': {
    type: 'lander-viking',
    name: 'Viking Lander',
    body: '#c3cad4',
    accent: '#8d5a3a',
    base: ['stage', 'legs', 'nozzles', 'bus'],
    tiers: [
      {
        name: 'Deploy mast',
        modules: ['mast'],
        cost: { iron: 3, copper: 2 },
      },
      {
        name: 'Raise dish and solar deck',
        modules: ['dish', 'solar'],
        cost: { 'iron-plate': 2, silica: 4 },
      },
      {
        name: 'Fit sample boom and RTG',
        modules: ['boom', 'rtg', 'beacon'],
        cost: { 'iron-plate': 2, titanium: 3, alloy: 1 },
      },
    ],
  },
  'lander-pathfinder': {
    type: 'lander-pathfinder',
    name: 'Pathfinder Lander',
    body: '#d3cfc2',
    accent: '#a8823f',
    base: ['bus', 'airbags', 'petals'],
    tiers: [
      {
        name: 'Open petals and lower ramp',
        modules: ['ramp'],
        cost: { iron: 2, silica: 1 },
      },
      {
        name: 'Raise mast and solar panels',
        modules: ['mast', 'solar'],
        cost: { copper: 2, silica: 3 },
      },
      {
        name: 'Fit comms dish and instrument boom',
        modules: ['dish', 'boom', 'beacon'],
        cost: { 'iron-plate': 2, titanium: 2 },
      },
    ],
  },
};

/**
 * The tier cost table lives in the core (`go/data/rules.json` → `landerKits`),
 * because the core charges the hold and checks reach itself. The inline costs
 * above stay as a fallback and for kits a host registers at runtime.
 */
const coreKits = (
  coreRules as {
    landerKits?: Record<
      string,
      { tiers?: Array<{ name?: string; cost?: Partial<Record<ResourceKey, number>> }> }
    >;
  }
).landerKits;
if (coreKits) {
  for (const kit of Object.values(KITS)) {
    const tiers = coreKits[kit.type]?.tiers;
    if (!tiers) continue;
    kit.tiers = kit.tiers.map((tier, i) => (tiers[i]?.cost ? { ...tier, cost: tiers[i].cost! } : tier));
  }
}

/** Add or replace a lander kit. The structure type must also exist in the
 * build catalog for players to place it. */
export function registerLanderKit(kit: LanderKit): LanderKit {
  KITS[kit.type] = kit;
  return kit;
}

export function unregisterLanderKit(type: StructureType): boolean {
  if (!(type in KITS)) return false;
  delete KITS[type];
  return true;
}

export function getLanderKit(type: StructureType): LanderKit | undefined {
  return KITS[type];
}

export function listLanderKits(): LanderKit[] {
  return Object.values(KITS);
}

/** The level a lander structure has reached, 0..LANDER_LEVELS-1. */
export function landerLevel(st: Pick<Structure, 'progress'>): number {
  const p = Math.max(0, Math.min(1, st.progress ?? 0));
  return Math.min(LANDER_LEVELS - 1, Math.floor(p * LANDER_LEVELS));
}

/** How far the newest level has deployed, 0..1 (1 = fully unfolded). */
export function landerDeploy(st: Pick<Structure, 'progress'>): number {
  const p = Math.max(0, Math.min(1, st.progress ?? 0));
  const level = landerLevel(st);
  return Math.max(0, Math.min(1, p * LANDER_LEVELS - level));
}

/** The level at which a module first appears (0 = from landing). */
export function moduleLevel(kit: LanderKit, id: LanderModuleId): number {
  if (kit.base.includes(id)) return 0;
  for (let i = 0; i < kit.tiers.length; i++) {
    if (kit.tiers[i].modules.includes(id)) return i + 1;
  }
  return LANDER_LEVELS;
}

/** Every module fitted at `level`, in draw order. */
export function landerModules(kit: LanderKit, level: number): LanderModuleId[] {
  const out = [...kit.base];
  for (let i = 0; i < Math.min(level, kit.tiers.length); i++) out.push(...kit.tiers[i].modules);
  return out;
}

/** The next upgrade for a lander at `level`, or null when it is maxed out. */
export function nextLanderTier(
  kit: LanderKit,
  level: number,
): { level: number; name: string; cost: Partial<Record<ResourceKey, number>> } | null {
  if (level >= LANDER_LEVELS - 1 || level >= kit.tiers.length) return null;
  const tier = kit.tiers[level];
  return { level: level + 1, name: tier.name, cost: tier.cost };
}

/** Progress value that puts a lander at the start of `level`. */
export function landerProgressFor(level: number): number {
  return Math.max(0, Math.min(LANDER_LEVELS - 1, level)) / LANDER_LEVELS;
}

/** Progress value at which `level` is fully deployed. */
export function landerSettled(level: number): number {
  return Math.min(1, (Math.max(0, Math.min(LANDER_LEVELS - 1, level)) + 1) / LANDER_LEVELS - 1e-4);
}
