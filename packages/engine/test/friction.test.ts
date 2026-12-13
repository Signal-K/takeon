import { describe, expect, it } from 'vitest';
import {
  FRICTION_MAX,
  FRICTION_MIN,
  MATERIALS,
  Material,
  frictionForDensity,
  frictionForMaterial,
  generateTerrain,
  getBody,
  surfaceFriction,
} from '../src/index.js';

describe('per-tile friction', () => {
  it('gives every built-in material a density', () => {
    for (const [id, def] of Object.entries(MATERIALS)) {
      expect(def.density, `material ${id} (${def?.name})`).toBeGreaterThan(0);
    }
  });

  it('rises with density and stays inside the band', () => {
    expect(frictionForDensity(1300)).toBeLessThan(frictionForDensity(4500));
    expect(frictionForDensity(0)).toBe(1);
    for (const d of [-5, 1, 400, 1500, 2600, 4200, 9000]) {
      const f = frictionForDensity(d);
      expect(f).toBeGreaterThanOrEqual(FRICTION_MIN);
      expect(f).toBeLessThanOrEqual(FRICTION_MAX);
    }
  });

  it('makes rock resist more than regolith and ice resist less', () => {
    const rock = frictionForMaterial(Material.Rock);
    const regolith = frictionForMaterial(Material.Regolith);
    const ice = frictionForMaterial(Material.Ice);
    expect(rock).toBeGreaterThan(regolith);
    expect(regolith).toBeGreaterThan(ice);
  });

  it('reads the friction of a tile from the material on its surface', () => {
    const body = getBody('moon')!;
    const world = generateTerrain(body);
    for (let i = 0; i < 200; i++) {
      const x = (i * 37) % body.size;
      const y = (i * 71) % body.size;
      if (world.height(x, y) < 0) continue;
      expect(surfaceFriction(world, x, y)).toBe(
        frictionForMaterial(world.surfaceMaterial(x, y)),
      );
    }
  });
});
