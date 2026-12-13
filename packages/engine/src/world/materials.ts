import { materials } from '../data/core-catalog.js';
import { Material, type MaterialDef, type ResourceKey } from '../types.js';

/**
 * Saturated, stylised material palette (Crashlands-adjacent): warm golds and
 * ochres for soils, oxidised teal copper, vivid crystal. Deliberately not
 * grey — side faces darken toward purple rather than desaturating.
 */
export const MATERIALS = materials as unknown as Record<Material, MaterialDef>;

/**
 * Per-tile friction from material density.
 *
 * Each column's surface adds rolling resistance in proportion to how dense its
 * material is: fine dust and regolith roll easy, dense ore resists. The result
 * multiplies the move energy in the core, on top of slope and weather, and the
 * same number is shown in the tile menu.
 *
 * This mirrors `frictionForDensity` in go/data.go — change both together.
 */
export const FRICTION_MIN = 0.8;
export const FRICTION_MAX = 1.45;

/**
 * Friction for a bulk density in kg/m3. Zero or unknown stays neutral (1), so
 * host catalogs written before densities existed keep their old move costs.
 */
export function frictionForDensity(density?: number): number {
  if (!(density && density > 0)) return 1;
  return Math.min(FRICTION_MAX, Math.max(FRICTION_MIN, 0.72 + density / 6500));
}

/** Friction of one material id. */
export function frictionForMaterial(mat: Material): number {
  const def = MATERIALS[mat];
  return def ? frictionForDensity(def.density) : 1;
}

/** Anything that can report the surface material of a column. */
export interface SurfaceSource {
  surfaceMaterial(x: number, y: number): Material;
}

/** Friction of the tile at (x, y), read from the material on its surface. */
export function surfaceFriction(world: SurfaceSource, x: number, y: number): number {
  return frictionForMaterial(world.surfaceMaterial(x, y));
}

export const RESOURCE_NAMES: Record<ResourceKey, string> = {
  regolith: 'Regolith',
  stone: 'Stone',
  ice: 'Water ice',
  iron: 'Iron',
  silica: 'Silica',
  copper: 'Copper',
  titanium: 'Titanium',
  crystal: 'Crystal',
  sulfur: 'Sulfur',
  'iron-plate': 'Iron plate',
  glass: 'Glass',
  water: 'Water',
  alloy: 'Ti-alloy',
};

/**
 * Runtime material/resource registry.
 *
 * TakeOn ships a Mars-rover-flavoured catalog (regolith, iron, copper…), but a
 * different game built on the engine — a precious-metals mining game, say —
 * needs its own voxel materials and cargo resource keys. `Material` and
 * `ResourceKey` are open types precisely so this doesn't require a fork:
 * register new entries and every built-in lookup (`MATERIALS[id]`, terrain
 * generation, both renderers, the editor's maps/analysis) picks them up with
 * no other change, because `MATERIALS`/`RESOURCE_NAMES` are plain mutable
 * objects, not closed enums.
 *
 * Use ids at or above `CUSTOM_MATERIAL_BASE` (64) so a body shared between
 * hosts never collides with another game's custom materials.
 */

/** Add or replace a voxel material. Returns the id that was registered. */
export function registerMaterial(def: MaterialDef): Material {
  MATERIALS[def.id] = def;
  return def.id;
}

/** Remove a registered material. Built-ins (id < `CUSTOM_MATERIAL_BASE`) refuse to unregister. */
export function unregisterMaterial(id: Material): boolean {
  if (id < 64 || !(id in MATERIALS)) return false;
  delete MATERIALS[id];
  return true;
}

/** Every material currently known, built-in and registered. */
export function listMaterials(): MaterialDef[] {
  return Object.values(MATERIALS);
}

/**
 * Give a resource key a display name (`RESOURCE_NAMES[key]`). Pair with
 * `registerResourceValue` (`net/sync.js`) to price it for mission payouts.
 */
export function registerResource(key: ResourceKey, name: string): void {
  RESOURCE_NAMES[key] = name;
}
