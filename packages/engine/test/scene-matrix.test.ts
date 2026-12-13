import { describe, expect, it } from 'vitest';
import {
  BODIES,
  EventBus,
  Simulation,
  TICK_RATE,
  computeStats,
  defaultSpec,
  getBody,
} from '../src/index.js';
import type { RoverSpec } from '../src/index.js';

/**
 * Every body crossed with every chassis class.
 *
 * Each case is a whole scene, not a unit: boot on the surface, try to drive,
 * try to dig, save, and resume. A new body or a new chassis joins the matrix
 * automatically, so nothing ships that only works on the Moon in a Scout.
 */

const CHASSIS = ['chassis-scout', 'chassis-lab', 'chassis-hauler'] as const;

function specFor(chassis: (typeof CHASSIS)[number]): RoverSpec {
  return { ...defaultSpec(), id: `matrix-${chassis}`, name: chassis, chassis };
}

function scene(bodyId: string, chassis: (typeof CHASSIS)[number]) {
  const body = getBody(bodyId)!;
  return new Simulation({ body, spec: specFor(chassis), events: new EventBus() });
}

const cases = BODIES.flatMap((body) => CHASSIS.map((chassis) => [body.id, chassis] as const));

describe('scene matrix: every body × every chassis', () => {
  it.each(cases)('%s × %s boots, drives, digs and resumes', (bodyId, chassis) => {
    const sim = scene(bodyId, chassis);
    let resumed: Simulation | null = null;
    try {
      // ── Boot: on solid ground, with power and a hold ──────────────────────
      const start = { ...sim.rover.pos };
      expect(sim.world.isSolid(start.x, start.y)).toBe(true);
      expect(sim.world.height(start.x, start.y)).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(sim.rover.battery)).toBe(true);
      expect(sim.rover.battery).toBeGreaterThan(0);
      expect(sim.rover.stats.cargoCapacity).toBeGreaterThan(0);
      const home = sim.landingSite;
      expect(Math.max(Math.abs(start.x - home.x), Math.abs(start.y - home.y))).toBeLessThanOrEqual(8);

      // ── Drive: one direction works, or every refusal names a reason ───────
      const refusals: string[] = [];
      const off = sim.events.on('blocked', (payload) => refusals.push(String(payload?.reason)));
      const batteryBefore = sim.rover.battery;
      let moved = false;
      for (const dir of [0, 1, 2, 3] as const) {
        if (sim.move(dir)) {
          moved = true;
          break;
        }
      }
      off();
      for (let i = 0; i < TICK_RATE && sim.rover.moveFrom; i++) sim.tick();

      if (moved) {
        expect(sim.rover.pos).not.toEqual(start);
        expect(sim.rover.battery).toBeLessThanOrEqual(batteryBefore);
      } else {
        expect(refusals.length).toBeGreaterThan(0);
        for (const reason of refusals) expect(reason).toMatch(/^(cliff|battery|edge|busy)$/);
        expect(sim.rover.pos).toEqual(start);
      }
      expect(Number.isFinite(sim.rover.battery)).toBe(true);
      expect(sim.rover.battery).toBeGreaterThanOrEqual(0);

      // ── Dig: a start is honoured or refused, never a crash ───────────────
      const dig = { ...sim.rover.pos };
      const heightBefore = sim.world.height(dig.x, dig.y);
      const started = sim.mine();
      for (let i = 0; i < TICK_RATE * 4 && sim.rover.mining; i++) sim.tick();
      expect(Number.isFinite(sim.rover.battery)).toBe(true);
      expect(sim.rover.battery).toBeGreaterThanOrEqual(0);
      if (started) {
        expect(sim.world.height(dig.x, dig.y)).toBeLessThanOrEqual(heightBefore);
        for (const value of Object.values(sim.rover.cargo)) expect(Number.isFinite(value)).toBe(true);
        expect(sim.rover.cargoUsed).toBeGreaterThanOrEqual(0);
        expect(sim.rover.cargoUsed).toBeLessThanOrEqual(sim.rover.stats.cargoCapacity + 0.001);
      }

      // ── Save and resume: the scene comes back the same ───────────────────
      const snap = sim.serialize();
      resumed = new Simulation({
        body: getBody(bodyId)!,
        spec: snap.rover.spec,
        events: new EventBus(),
        resume: snap,
      });
      expect(resumed.rover.pos).toEqual(sim.rover.pos);
      expect(resumed.rover.battery).toBeCloseTo(sim.rover.battery, 2);
      expect(resumed.rover.cargo).toEqual(sim.rover.cargo);
      expect(resumed.structures.length).toBe(sim.structures.length);
      expect(resumed.world.edits).toEqual(sim.world.edits);
      expect(Number.isFinite(resumed.rover.battery)).toBe(true);
    } finally {
      resumed?.dispose();
      sim.dispose();
    }
  });
});

describe('scene matrix: the chassis classes are distinct vehicles', () => {
  const stats = CHASSIS.map((chassis) => ({
    chassis,
    stats: computeStats(specFor(chassis)),
  }));

  it('every class has a working drive, hold and battery', () => {
    for (const { chassis, stats: s } of stats) {
      expect(s.cargoCapacity, chassis).toBeGreaterThan(0);
      expect(s.moveEnergy, chassis).toBeGreaterThan(0);
      expect(s.batteryCapacity, chassis).toBeGreaterThan(0);
      expect(s.durabilityMax, chassis).toBeGreaterThan(0);
    }
  });

  it('a bigger chassis carries more and takes more punishment', () => {
    const [scout, lab, hauler] = stats.map((s) => s.stats);
    expect(scout.cargoCapacity).toBeLessThan(lab.cargoCapacity);
    expect(lab.cargoCapacity).toBeLessThan(hauler.cargoCapacity);
    expect(scout.durabilityMax).toBeLessThan(lab.durabilityMax);
    expect(lab.durabilityMax).toBeLessThan(hauler.durabilityMax);
    // Heavier hardware costs more to move: one of the three must differ.
    const drive = new Set(stats.map((s) => s.stats.moveEnergy));
    expect(drive.size).toBeGreaterThan(1);
  });
});
