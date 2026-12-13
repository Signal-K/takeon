import { describe, expect, it } from 'vitest';
import { listVehicleHudProfiles, vehicleHud, vehicleKeyOf } from '../src/vehicle-hud.js';

/**
 * Every chassis class gets its own HUD, on one shared structure. These tests
 * keep the promise: three distinct consoles, no duplicate keys, and a sane
 * fallback for a chassis the engine has never seen.
 */

const CHASSIS = ['chassis-scout', 'chassis-lab', 'chassis-hauler'] as const;

describe('per-vehicle HUD profiles', () => {
  it('gives each chassis class its own profile', () => {
    const profiles = CHASSIS.map((chassis) => vehicleHud({ chassis }));
    expect(new Set(profiles.map((p) => p.key)).size).toBe(3);
    expect(new Set(profiles.map((p) => p.layout)).size).toBe(3);
    expect(new Set(profiles.map((p) => p.accent)).size).toBe(3);
    expect(new Set(profiles.map((p) => p.console.join(','))).size).toBe(3);
    for (const p of profiles) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.tag.length).toBeGreaterThan(0);
    }
  });

  it('puts at most three unique keys on the console', () => {
    for (const p of listVehicleHudProfiles()) {
      expect(p.console.length, p.key).toBeGreaterThan(0);
      expect(p.console.length, p.key).toBeLessThanOrEqual(3);
      expect(new Set(p.console).size, p.key).toBe(p.console.length);
    }
  });

  it('never shows the same action on the console and in the tray', () => {
    for (const p of listVehicleHudProfiles()) {
      const overlap = p.tray.filter((id) => p.console.includes(id));
      expect(overlap, p.key).toEqual([]);
      expect(new Set(p.tray).size, p.key).toBe(p.tray.length);
    }
  });

  it('shows at least one distinct meter per vehicle, never twice', () => {
    for (const p of listVehicleHudProfiles()) {
      expect(p.meters.length, p.key).toBeGreaterThan(0);
      expect(new Set(p.meters).size, p.key).toBe(p.meters.length);
    }
    // The Hauler cares about the hold; the Scout must not need it to drive.
    expect(vehicleHud({ chassis: 'chassis-hauler' }).meters).toContain('cargo');
    expect(vehicleHud({ chassis: 'chassis-scout' }).meters).not.toContain('cargo');
  });

  it('falls back to the Scout for a missing or unknown chassis', () => {
    expect(vehicleKeyOf(undefined)).toBe('scout');
    expect(vehicleKeyOf(null)).toBe('scout');
    expect(vehicleKeyOf('chassis-unknown')).toBe('scout');
    expect(vehicleHud({ chassis: 'chassis-unknown' }).key).toBe('scout');
    expect(vehicleHud(null).key).toBe('scout');
  });
});
