import { describe, expect, it } from 'vitest';
import {
  LANDER_LEVELS,
  landerDeploy,
  landerLevel,
  landerModules,
  landerProgressFor,
  landerSettled,
  listLanderKits,
  moduleLevel,
  nextLanderTier,
} from '../src/world/lander-kits.js';

const at = (progress: number) => ({ progress });

describe('lander kits', () => {
  it('ships a Viking and a Pathfinder kit', () => {
    const types = listLanderKits().map((k) => k.type);
    expect(types).toContain('lander-viking');
    expect(types).toContain('lander-pathfinder');
  });

  it('maps progress to four levels with a deploy fraction', () => {
    expect(landerLevel(at(0))).toBe(0);
    expect(landerLevel(at(0.24))).toBe(0);
    expect(landerLevel(at(0.25))).toBe(1);
    expect(landerLevel(at(0.5))).toBe(2);
    expect(landerLevel(at(1))).toBe(LANDER_LEVELS - 1);
    expect(landerDeploy(at(0.3))).toBeCloseTo(0.2, 6);
    expect(landerDeploy(at(1))).toBeCloseTo(1, 6);
  });

  it('adds modules as the level rises', () => {
    for (const kit of listLanderKits()) {
      const counts = [0, 1, 2, 3].map((level) => landerModules(kit, level).length);
      expect(counts[0]).toBeGreaterThan(0);
      expect(counts[1]).toBeGreaterThan(counts[0] - 1);
      expect(counts[3]).toBeGreaterThan(counts[2]);
      // Every module the painter draws is fitted at some level.
      expect(landerModules(kit, 3).length).toBeGreaterThanOrEqual(kit.base.length + 3);
    }
  });

  it('gates modules by level and knows the next upgrade', () => {
    const viking = listLanderKits().find((k) => k.type === 'lander-viking')!;
    expect(moduleLevel(viking, 'bus')).toBe(0);
    expect(moduleLevel(viking, 'mast')).toBe(1);
    expect(landerModules(viking, 0)).not.toContain('mast');
    expect(landerModules(viking, 1)).toContain('mast');

    const first = nextLanderTier(viking, 0);
    expect(first?.level).toBe(1);
    expect(Object.keys(first?.cost ?? {}).length).toBeGreaterThan(0);
    expect(nextLanderTier(viking, LANDER_LEVELS - 1)).toBeNull();

    // Starting a level sits in that level, fully deployed sits in it too.
    const start = landerProgressFor(2);
    expect(landerLevel(at(start))).toBe(2);
    const settled = landerSettled(2);
    expect(landerLevel(at(settled))).toBe(2);
    expect(landerDeploy(at(settled))).toBeGreaterThan(0.99);
  });
});
