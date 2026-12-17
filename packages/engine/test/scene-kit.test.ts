import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  compileAuthoredScene,
  componentsForMechanic,
  createSceneRuntime,
  getSceneComponent,
  listSceneComponents,
  resolveSceneObjects,
  sceneComponentNames,
  validateSceneDocument,
  BUILTIN_SCENE_COMPONENTS,
  type SceneDocumentSpec,
} from '../src/scene-kit/index.js';

const MECHANICS = [
  'world', 'construction', 'mission-planning', 'rocket-assembly', 'flight', 'landing',
  'laser-mining', 'delivery', 'economy', 'progression', 'training', 'instruments', 'tess',
  'asteroid-review', 'saturn-review', 'records', 'persistence', 'community-research', 'sky-events',
] as const;

const LANDNAM_NAMED_COMPONENTS = [
  'BaseWorldSimulation', 'BaseCamera', 'BuildSiteInteraction', 'Clickable', 'LaunchpadState',
  'LaunchTowerAnimation', 'LaunchStandState', 'StagedRocket', 'LaunchSequence',
  'MissionLaunchControl', 'MissionSelector', 'LaunchpadStatus', 'MissionLaunchAction',
] as const;

const LANDNAM_SCENES: Record<string, string[]> = {
  hub: ['BaseWorldSimulation', 'BaseCamera', 'BuildSiteInteraction', 'Clickable', 'SkyCalendar', 'MissionBoard'],
  'rocket-pad': [...LANDNAM_NAMED_COMPONENTS, 'MissionBoard', 'MissionPlanner', 'MissionRun'],
  fab: ['StagedRocket', 'MissionPlanner', 'MissionLaunchControl', 'MissionLaunchAction', 'LaunchpadStatus', 'MissionSelector'],
  hangar: ['StagedRocket', 'EconomyMarket', 'Clickable'],
  'rocket-buy': ['StagedRocket', 'EconomyMarket', 'MissionSelector', 'Clickable'],
  targets: ['MissionPlanner', 'MissionBoard', 'LaunchpadStatus', 'Clickable'],
  missions: ['MissionBoard', 'MissionPlanner', 'Clickable'],
  transit: ['FlightProgress', 'MissionRun', 'Clickable'],
  landing: ['LandingSequence', 'FlightProgress', 'Clickable', 'MissionRun'],
  mining: ['LaserMining', 'InstrumentFeed', 'MissionRun', 'Clickable'],
  'timed-asteroid': ['MissionPlanner', 'InstrumentFeed', 'LaserMining', 'TimedCapture'],
  'timed-comet': ['MissionPlanner', 'InstrumentFeed', 'LaserMining', 'TimedCapture'],
  delivery: ['Delivery', 'HomeDelivery', 'MissionRun', 'Clickable'],
  debrief: ['MissionDebrief', 'HomeDelivery', 'ProgressionTrack', 'PersistenceOutbox', 'MissionHistory'],
  'mission-history': ['MissionHistory', 'ResearchLedger'],
  'surface-silo': ['HomeDelivery', 'Delivery', 'EconomyMarket', 'Clickable'],
};

describe('scene kit registry', () => {
  it('covers every Landnam mechanic and every named component', () => {
    for (const mechanic of MECHANICS) {
      expect(componentsForMechanic(mechanic).length, `no TakeOn component for ${mechanic}`).toBeGreaterThan(0);
    }
    for (const name of LANDNAM_NAMED_COMPONENTS) {
      expect(getSceneComponent(name), `${name} is missing from the TakeOn registry`).toBeDefined();
    }
    expect(BUILTIN_SCENE_COMPONENTS.length).toBe(new Set(sceneComponentNames()).size);
  });

  it('compiles a TakeOn scene from every Landnam scene declaration', () => {
    for (const [sceneId, components] of Object.entries(LANDNAM_SCENES)) {
      const doc: SceneDocumentSpec = {
        id: sceneId,
        objects: components.map((name, index) => ({
          id: `${sceneId}-${index}`,
          kind: 'object',
          components: [name],
        })),
      };
      expect(() => validateSceneDocument(doc), `${sceneId} did not compile`).not.toThrow();
      const runtime = createSceneRuntime(doc);
      expect(runtime.snapshot().id).toBe(sceneId);
    }
  });

  it('compiles the real Landnam scene objects with TakeOn components for every scene mechanic', () => {
    const fixture = JSON.parse(
      readFileSync(new URL('./fixtures/landnam-scenes.json', import.meta.url), 'utf8'),
    ) as {
      slots: Record<string, { x: number; y: number; w: number; h: number; layer?: string }>;
      scenes: {
        id: string;
        type?: string;
        objects: { id: string; kind: string; parent?: string; slot?: string; rect?: { x: number; y: number; w: number; h: number }; mechanics?: string[]; components?: string[] }[];
      }[];
    };
    expect(fixture.scenes).toHaveLength(16);
    const compiledIds: string[] = [];
    for (const scene of fixture.scenes) {
      const raw: SceneDocumentSpec = {
        id: scene.id,
        type: scene.type,
        slots: fixture.slots,
        objects: scene.objects.map((object) => ({
          ...object,
          ...(object.rect ? { rect: object.rect } : {}),
          components: object.components ?? [],
        })),
      };
      const doc = compileAuthoredScene(raw);
      expect(doc.objects.map((object) => object.id)).toEqual(scene.objects.map((object) => object.id));
      expect(() => validateSceneDocument(doc), `${scene.id} real objects did not compile`).not.toThrow();
      const runtime = createSceneRuntime(doc);
      compiledIds.push(scene.id);
      const sceneMechanics = new Set(scene.objects.flatMap((object) => object.mechanics ?? []));
      for (const mechanic of sceneMechanics) {
        const covered = runtime.objects.some((object) =>
          (object.components ?? []).some((name) => getSceneComponent(name)?.mechanics.includes(mechanic)),
        );
        expect(covered, `${scene.id} does not cover ${mechanic} with a TakeOn component`).toBe(true);
      }
      // Explicit components survive the compile; compile is idempotent.
      for (const original of scene.objects) {
        const compiled = doc.objects.find((object) => object.id === original.id)!;
        expect(compiled.components).toEqual(expect.arrayContaining(original.components ?? []));
      }
      expect(compileAuthoredScene(doc)).toEqual(doc);
    }
    expect(new Set(compiledIds)).toEqual(new Set(Object.keys(LANDNAM_SCENES)));
    const hub = compileAuthoredScene({
      id: 'hub',
      slots: fixture.slots,
      objects: fixture.scenes.find((scene) => scene.id === 'hub')!.objects,
    });
    expect(hub.objects.find((object) => object.id === 'world')!.components).toEqual(
      expect.arrayContaining(['BaseWorldSimulation', 'BaseCamera']),
    );
    expect(hub.objects.find((object) => object.id === 'building-sites')!.components).toContain('BuildSiteInteraction');
    expect(hub.objects.find((object) => object.id === 'sky')!.components).toContain('SkyCalendar');
  });

  it('does not leak keyed component config to a sibling component', () => {
    const runtime = createSceneRuntime({
      id: 'keyed-config',
      objects: [{
        id: 'panel',
        kind: 'panel',
        components: ['MissionSelector', 'LaunchpadStatus'],
        config: { MissionSelector: { selectedId: 'free-mining' } },
      }],
    });
    expect(runtime.state<{ selectedId: string | null }>('panel', 'MissionSelector')!.selectedId).toBe('free-mining');
    // LaunchpadStatus gets no config rather than MissionSelector's config; it
    // still reports the normal blocker list.
    expect(runtime.get('panel', 'LaunchpadStatus')!.snapshot()).toMatchObject({ ready: false });
  });

  it('rejects a scene whose component is unknown', () => {
    expect(() => createSceneRuntime({
      id: 'bad',
      objects: [{ id: 'x', kind: 'world', components: ['NoSuchComponent'] }],
    })).toThrow(/unknown component NoSuchComponent/);
  });
});

describe('scene frames and clicks', () => {
  const doc: SceneDocumentSpec = {
    id: 'click-test',
    slots: {
      world: { x: 0, y: 0, w: 1, h: 1, layer: 'world' },
      primaryAction: { x: 0.6, y: 0.8, w: 0.35, h: 0.15, layer: 'controls' },
    },
    objects: [
      { id: 'world', kind: 'world', slot: 'world' },
      { id: 'rocket', kind: 'vehicle', parent: 'world', rect: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } },
      { id: 'launch', kind: 'button', slot: 'primaryAction', components: ['Clickable', 'MissionLaunchAction'] },
    ],
  };

  it('resolves explicit rects, slots, parents and pixels', () => {
    const normalized = resolveSceneObjects(doc);
    expect(normalized.find((o) => o.id === 'rocket')!.frame).toEqual({ x: 0.5, y: 0.5, w: 0.2, h: 0.2 });
    expect(normalized.find((o) => o.id === 'launch')!.layer).toBe('controls');
    const pixels = resolveSceneObjects(doc, 400, 800, { top: 20 });
    expect(pixels.find((o) => o.id === 'launch')!.frame).toEqual({
      x: 400 * 0.6,
      y: 20 + 0.8 * 780,
      w: 400 * 0.35,
      h: 0.15 * 780,
    });
  });

  it('routes a click through Clickable and then the launch action on the same object', () => {
    const runtime = createSceneRuntime({
      ...doc,
      objects: [
        ...doc.objects,
        { id: 'pad', kind: 'world', components: ['LaunchpadState'], config: { startPhase: 'staged' } },
        { id: 'selector', kind: 'panel', components: ['MissionSelector'] },
        { id: 'rocket-stage', kind: 'vehicle', components: ['StagedRocket'] },
        { id: 'control', kind: 'object', components: ['MissionLaunchControl'] },
        { id: 'sequence', kind: 'object', components: ['LaunchSequence'] },
      ],
    });
    expect(runtime.click(0.1, 0.1)).toBeNull();
    // Launchpad is only staged, not ready, so the launch action is disabled and
    // the hit target does not register a click either.
    expect(runtime.click(0.75, 0.86)).toBeNull();
    expect(runtime.state<{ clicks: number }>('launch', 'Clickable')!.clicks).toBe(0);
    expect(runtime.state<{ enabled: boolean; reason: string | null }>('launch', 'MissionLaunchAction')).toMatchObject({
      enabled: false,
      reason: 'Launchpad is staged',
    });
  });
});

describe('base world and construction', () => {
  it('builds, upgrades and demolishes fixed sites and advances the sky clock', () => {
    const runtime = createSceneRuntime({
      id: 'base',
      objects: [
        { id: 'world', kind: 'world', components: ['BaseWorldSimulation'] },
        { id: 'sites', kind: 'collection', components: ['BuildSiteInteraction'] },
        { id: 'camera', kind: 'world', components: ['BaseCamera'], config: { width: 960, height: 540 } },
      ],
    });
    const sites = runtime.get('sites', 'BuildSiteInteraction')!;
    expect(sites.command!('select', { site: 'pad' })).toBe(true);
    const built = sites.command!('build', { site: 'pad', type: 'launchpad' }) as { level: number; type: string };
    expect(built).toMatchObject({ type: 'launchpad', level: 1 });
    expect(sites.command!('build', { site: 'pad', type: 'launchpad' })).toBeNull();
    expect(sites.command!('upgrade', { site: 'pad' })).toEqual({ site: 'pad', level: 2 });
    expect(runtime.state<{ facilities: { site: string; level: number }[] }>('world', 'BaseWorldSimulation')!.facilities[0]!.level).toBe(2);
    runtime.update(300);
    const world = runtime.state<{ day: number; daylight: number }>('world', 'BaseWorldSimulation')!;
    expect(world.day).toBe(1);
    expect(world.daylight).toBeCloseTo(1, 6);
    expect(runtime.invoke('world', 'BaseWorldSimulation', 'build', { site: 'ops', type: 'agency' })).toBeTruthy();
    expect(runtime.invoke('world', 'BaseWorldSimulation', 'demolish', { site: 'pad' })).toBe(true);
    const camera = runtime.get('camera', 'BaseCamera')!;
    const screen = camera.command!('project', { x: 15, z: 0, elevation: 2 }) as { x: number; y: number };
    const back = camera.command!('unproject', { x: screen.x, y: screen.y, elevation: 2 }) as { x: number; z: number };
    expect(back.x).toBeCloseTo(15, 6);
    expect(back.z).toBeCloseTo(0, 6);
  });
});

describe('rocket assembly and launchpad', () => {
  const padDoc: SceneDocumentSpec = {
    id: 'rocket-pad',
    objects: [
      { id: 'world', kind: 'world', components: ['BaseWorldSimulation', 'BaseCamera'] },
      { id: 'pad', kind: 'structure', components: ['LaunchpadState'], config: { startPhase: 'staged', assembleSeconds: 0.5, cooldownSeconds: 2 } },
      { id: 'tower', kind: 'structure', components: ['LaunchTowerAnimation'] },
      { id: 'stand', kind: 'structure', components: ['LaunchStandState'] },
      { id: 'rocket', kind: 'vehicle', components: ['StagedRocket'] },
      { id: 'selector', kind: 'panel', components: ['MissionSelector'], config: { selectedId: 'free-mining' } },
      { id: 'status-panel', kind: 'panel', components: ['LaunchpadStatus'] },
      { id: 'control', kind: 'object', components: ['MissionLaunchControl'] },
      { id: 'sequence', kind: 'object', components: ['LaunchSequence'], config: { countdown: 1, duration: 2 } },
      { id: 'launch', kind: 'button', components: ['Clickable', 'MissionLaunchAction'], rect: { x: 0, y: 0, w: 1, h: 1 }, config: { label: 'Launch' } },
    ],
  };

  it('computes rocket stats, loadout and blockers from parts', () => {
    const runtime = createSceneRuntime(padDoc);
    const rocket = runtime.get('rocket', 'StagedRocket')!;
    expect(rocket.command!('stats')).toEqual({ capacity: 4, range: 3, laser: 2 });
    expect(rocket.command!('install', { slot: 'cargo-hold', partId: 'hold-large' })).toBe(true);
    expect(rocket.command!('install', { slot: 'engine', partId: 'hold-large' })).toBe(false);
    expect((rocket.command!('stats') as { capacity: number }).capacity).toBe(6);
    expect(rocket.command!('next', { slot: 'engine' })).toBe('engine-ion');
    expect(rocket.command!('blockers')).toEqual([]);
    expect(rocket.command!('uninstall', { slot: 'engine' })).toBe(true);
    expect(rocket.command!('blockers')).toEqual(['engine missing']);
  });

  it('prepares, launches and runs the full launch sequence once', () => {
    const runtime = createSceneRuntime(padDoc);
    const control = runtime.get('control', 'MissionLaunchControl')!;
    expect((control.command!('canLaunch') as { ok: boolean; blockers: string[] }).blockers).toContain('Launchpad is staged');
    expect(control.command!('launch')).toMatchObject({ ok: false });
    expect(runtime.click(0.5, 0.5)).toBeNull();
    expect(control.command!('prepare')).toBe(true);
    expect(runtime.state<{ phase: string }>('pad', 'LaunchpadState')!.phase).toBe('ready');
    expect(runtime.click(0.5, 0.5)).toEqual({ objectId: 'launch', component: 'Clickable' });
    expect(runtime.state<{ phase: string }>('pad', 'LaunchpadState')!.phase).toBe('launching');
    expect(runtime.state<{ phase: string }>('sequence', 'LaunchSequence')!.phase).toBe('countdown');
    runtime.update(0.5);
    expect(runtime.state<{ phase: string }>('tower', 'LaunchTowerAnimation')!.phase).toBe('launching');
    expect(runtime.state<{ beacon: boolean }>('tower', 'LaunchTowerAnimation')!.beacon).toBe(true);
    expect(runtime.state<{ state: string }>('stand', 'LaunchStandState')!.state).toBe('released');
    runtime.update(1);
    expect(runtime.state<{ phase: string }>('sequence', 'LaunchSequence')!.phase).toMatch(/ignition|liftoff/);
    runtime.update(3);
    expect(runtime.state<{ phase: string }>('sequence', 'LaunchSequence')!.phase).toBe('orbit');
    expect(runtime.state<{ phase: string }>('pad', 'LaunchpadState')!.phase).toBe('cooldown');
    expect(runtime.state<{ launchCount: number }>('control', 'MissionLaunchControl')!.launchCount).toBe(1);
    runtime.update(3);
    expect(runtime.state<{ phase: string }>('pad', 'LaunchpadState')!.phase).toBe('empty');
  });

  it('reports blockers when the selected mission exceeds rocket range or capacity', () => {
    const runtime = createSceneRuntime(padDoc, {
      config: { selector: { MissionSelector: { selectedId: 'relay-bennu-vesta' } } },
    });
    runtime.invoke('pad', 'LaunchpadState', 'ready', { missionId: 'relay-bennu-vesta' });
    const status = runtime.get('status-panel', 'LaunchpadStatus')!;
    const state = status.snapshot() as { ready: boolean; blockers: string[] };
    expect(state.ready).toBe(false);
    expect(state.blockers.join(' ')).toMatch(/Capacity 4 < required 5/);
    runtime.invoke('rocket', 'StagedRocket', 'install', { slot: 'cargo-hold', partId: 'hold-large' });
    runtime.invoke('rocket', 'StagedRocket', 'install', { slot: 'engine', partId: 'engine-ion' });
    expect((status.snapshot() as { ready: boolean }).ready).toBe(true);
    const action = runtime.get('launch', 'MissionLaunchAction')!;
    expect((action.command!('click') as { ok: boolean }).ok).toBe(true);
  });

  it('carries frame overshoot into the launchpad cooldown', () => {
    const runtime = createSceneRuntime({
      id: 'overshoot',
      objects: [
        { id: 'pad', kind: 'structure', components: ['LaunchpadState'], config: { startPhase: 'staged', cooldownSeconds: 5 } },
        { id: 'rocket', kind: 'vehicle', components: ['StagedRocket'] },
        { id: 'selector', kind: 'panel', components: ['MissionSelector'], config: { selectedId: 'free-mining' } },
        { id: 'control', kind: 'object', components: ['MissionLaunchControl'] },
        { id: 'sequence', kind: 'object', components: ['LaunchSequence'], config: { countdown: 1, duration: 2 } },
      ],
    });
    expect(runtime.invoke('control', 'MissionLaunchControl', 'prepare')).toBe(true);
    expect(runtime.invoke('control', 'MissionLaunchControl', 'launch')).toEqual({ ok: true });
    runtime.update(6);
    expect(runtime.state<{ phase: string; cooldown: number }>('pad', 'LaunchpadState')).toMatchObject({ phase: 'cooldown' });
    expect(runtime.state<{ cooldown: number }>('pad', 'LaunchpadState')!.cooldown).toBeCloseTo(2, 6);
  });

  it('keeps MissionSelector and MissionBoard eligibility in sync', () => {
    const runtime = createSceneRuntime({
      id: 'eligibility',
      objects: [
        { id: 'board', kind: 'panel', components: ['MissionBoard'], config: { missions: [
          { id: 'open', title: 'Open', target: 'moon', requires: { cargoMin: 1, maxOrbit: 2 } },
          { id: 'locked-1', title: 'Locked', target: 'mars', unlockAfter: 1, requires: { cargoMin: 1, maxOrbit: 2 } },
        ], selectedId: 'open' } },
        { id: 'selector', kind: 'panel', components: ['MissionSelector'] },
        { id: 'pad', kind: 'structure', components: ['LaunchpadState'], config: { startPhase: 'staged' } },
        { id: 'rocket', kind: 'vehicle', components: ['StagedRocket'] },
        { id: 'status', kind: 'panel', components: ['LaunchpadStatus'] },
        { id: 'control', kind: 'object', components: ['MissionLaunchControl'] },
      ],
    });
    const board = runtime.get('board', 'MissionBoard')!;
    const selector = runtime.get('selector', 'MissionSelector')!;
    expect(selector.command!('select', { id: 'locked-1' })).toBe(false);
    expect(runtime.state<{ error: string | null }>('selector', 'MissionSelector')!.error).toMatch(/locked/i);
    expect(selector.command!('select', { id: 'open' })).toBe(true);
    expect(runtime.state<{ selectedId: string | null }>('board', 'MissionBoard')!.selectedId).toBe('open');
    expect(board.command!('complete')).toBe(1);
    expect(selector.command!('select', { id: 'locked-1' })).toBe(true);
    expect(runtime.state<{ selectedId: string | null }>('board', 'MissionBoard')!.selectedId).toBe('locked-1');
    expect(runtime.invoke('control', 'MissionLaunchControl', 'prepare')).toBe(true);
    expect(runtime.get('status', 'LaunchpadStatus')!.snapshot()).toMatchObject({ ready: true, missionId: 'locked-1' });
  });

  it('assembles from empty and stages when the assembly timer completes', () => {
    const runtime = createSceneRuntime({
      id: 'assembly',
      objects: [
        { id: 'pad', kind: 'structure', components: ['LaunchpadState'], config: { assembleSeconds: 1 } },
        { id: 'tower', kind: 'structure', components: ['LaunchTowerAnimation'] },
      ],
    });
    expect(runtime.invoke('pad', 'LaunchpadState', 'assemble', { rocketId: 'r1' })).toBe(true);
    runtime.update(0.5);
    expect(runtime.state<{ phase: string; assembleProgress: number }>('pad', 'LaunchpadState')!.phase).toBe('assembling');
    expect(runtime.state<{ arm: number }>('tower', 'LaunchTowerAnimation')!.arm).toBeGreaterThan(0.3);
    runtime.update(0.6);
    expect(runtime.state<{ phase: string }>('pad', 'LaunchpadState')!.phase).toBe('staged');
  });
});

describe('missions, delivery and debrief', () => {
  it('plans, runs, delivers, settles and records a contract exactly once', () => {
    const runtime = createSceneRuntime({
      id: 'debrief',
      objects: [
        { id: 'board', kind: 'panel', components: ['MissionBoard'], config: { completedCount: 0 } },
        { id: 'planner', kind: 'panel', components: ['MissionPlanner'] },
        { id: 'run', kind: 'object', components: ['MissionRun'], config: { cargoCapacity: 5 } },
        { id: 'delivery', kind: 'object', components: ['Delivery'] },
        { id: 'home', kind: 'object', components: ['HomeDelivery'], config: { capacity: 2 } },
        { id: 'debrief', kind: 'panel', components: ['MissionDebrief'], config: { payout: { credits: 180, xp: 30 } } },
        { id: 'history', kind: 'panel', components: ['MissionHistory'] },
      ],
    });
    const board = runtime.get('board', 'MissionBoard')!;
    expect(board.command!('select', { id: 'relay-bennu-vesta' })).toBe(true);
    const planner = runtime.get('planner', 'MissionPlanner')!;
    expect(planner.command!('chooseMission')).toBe(true);
    expect(planner.command!('setZone', { zone: 'east' })).toBe(true);
    const plan = planner.command!('begin') as { missionId: string; target: string; deliveryTarget: string };
    expect(plan).toMatchObject({ missionId: 'relay-bennu-vesta', target: 'bennu', deliveryTarget: 'vesta' });
    const run = runtime.get('run', 'MissionRun')!;
    runtime.invoke('run', 'MissionRun', 'setRequirements', { requirements: { cargoMin: 5, maxOrbit: 3, minerals: { iron: 3, carbon: 2 } } });
    expect(run.command!('load', { resource: 'iron', qty: 3 })).toBe(3);
    expect(run.command!('load', { resource: 'carbon', qty: 2 })).toBe(2);
    expect(run.command!('load', { resource: 'carbon', qty: 1 })).toBe(0);
    expect((run.command!('objective') as { complete: boolean }).complete).toBe(false);
    runtime.invoke('run', 'MissionRun', 'advance', { stage: 'delivery' });
    expect(run.command!('unload')).toBe(5);
    expect(run.command!('objective')).toMatchObject({ complete: true });

    const delivery = runtime.get('delivery', 'Delivery')!;
    delivery.command!('startUnload', { cargo: { iron: 3, carbon: 2 }, unloadSeconds: 2 });
    runtime.update(1);
    expect((delivery.command!('settle') as Record<string, number> | null)).toBeNull();
    runtime.update(1.1);
    expect(runtime.state<{ stage: string }>('delivery', 'Delivery')!.stage).toBe('ready');
    expect(delivery.command!('settle')).toEqual({ iron: 3, carbon: 2 });
    expect(delivery.command!('settle')).toEqual({ iron: 3, carbon: 2 });
    expect(delivery.command!('startReturn')).toBe(true);
    expect(delivery.command!('arriveHome')).toBe(true);

    const home = runtime.get('home', 'HomeDelivery')!;
    // Every unit of cargo must be allocated; partial allocations are rejected
    // and do not mark the delivery settled.
    expect(home.command!('settle', {
      cargo: { iron: 3, carbon: 2 },
      allocation: { client: { iron: 1 } },
    })).toBeNull();
    expect(runtime.state<{ settled: boolean }>('home', 'HomeDelivery')!.settled).toBe(false);
    expect(home.command!('settle', {
      cargo: { iron: 3, carbon: 2 },
      allocation: {
        client: { iron: 3, carbon: 2 },
        storage: { iron: 1 },
        exchange: { carbon: 1 },
      },
    })).toBeNull();
    const settled = home.command!('settle', {
      cargo: { iron: 3, carbon: 2 },
      allocation: {
        client: { iron: 2, carbon: 1 },
        storage: { iron: 1 },
        exchange: { carbon: 1 },
      },
    });
    expect(settled).toEqual({
      client: { iron: 2, carbon: 1 },
      storage: { iron: 1 },
      exchange: { carbon: 1 },
    });
    expect(home.command!('contents')).toMatchObject({ used: 1, silo: { iron: 1 }, overflow: {} });
    expect(home.command!('settle', { cargo: { iron: 3, carbon: 2 } })).toEqual(settled);

    const debrief = runtime.get('debrief', 'MissionDebrief')!;
    const first = debrief.command!('settle') as { id: string; credits: number; xp: number; objectiveComplete: boolean };
    expect(first).toMatchObject({ credits: 180, xp: 30, objectiveComplete: true });
    runtime.update(5);
    const second = debrief.command!('settle', { credits: 9999 }) as { credits: number };
    expect(second.credits).toBe(180);
    expect(runtime.state<{ calls: number }>('debrief', 'MissionDebrief')!.calls).toBe(2);
    const history = runtime.get('history', 'MissionHistory')!;
    expect(history.command!('record', first)).toMatchObject({ id: first.id });
    expect(history.command!('record', first)).toMatchObject({ id: first.id });
    expect(history.command!('count')).toBe(1);
    expect(board.command!('complete')).toBe(1);
    expect(board.command!('select', { id: 'relay-bennu-vesta' })).toBe(true);
  });
});

describe('travel, landing and flight timing', () => {
  it('runs a timestamp landing that can pause, resume and finish', () => {
    const runtime = createSceneRuntime({
      id: 'landing',
      objects: [{ id: 'landing', kind: 'world', components: ['LandingSequence'], config: { duration: 8 } }],
    });
    const landing = runtime.get('landing', 'LandingSequence')!;
    expect(landing.command!('start', { at: 100 })).toBe(true);
    expect(landing.command!('sync', { now: 104 })).toEqual({ progress: 0.5, phase: 'descent' });
    expect(landing.command!('pause')).toBe(true);
    runtime.update(30);
    expect(runtime.state<{ progress: number }>('landing', 'LandingSequence')!.progress).toBe(0.5);
    expect(landing.command!('resume')).toBe(true);
    expect(landing.command!('complete')).toBe(true);
    expect(runtime.state<{ phase: string; progress: number }>('landing', 'LandingSequence')).toMatchObject({ phase: 'complete', progress: 1 });
  });

  it('maps host-paced flight timestamps to flight phases', () => {
    const runtime = createSceneRuntime({
      id: 'transit',
      objects: [{ id: 'flight', kind: 'world', components: ['FlightProgress'], config: { autoClock: false } }],
    });
    const flight = runtime.get('flight', 'FlightProgress')!;
    expect(flight.command!('depart', { at: 10, duration: 20 })).toEqual({ departureAt: 10, arrivalAt: 30 });
    expect(flight.command!('sync', { now: 20 })).toEqual({ progress: 0.5, phase: 'cruise', now: 20 });
    expect(flight.command!('sync', { now: 30 })).toEqual({ progress: 1, phase: 'orbit', now: 30 });
    expect(flight.command!('remaining')).toBe(0);
    expect(flight.command!('setProgress', { progress: 0.9 })).toEqual({ progress: 0.9, phase: 'approach' });
  });
});

describe('renderer-backed components', () => {
  it('drives a FieldScene rover on generated terrain', () => {
    const runtime = createSceneRuntime({
      id: 'field-scene',
      objects: [{ id: 'field', kind: 'world', components: ['FieldScene'], config: { style: 'regolith', seed: 7, size: 120, deposits: 3 } }],
    });
    const field = runtime.get('field', 'FieldScene')!;
    const start = field.snapshot() as { rover: { x: number; y: number } };
    expect(field.command!('drive', { x: 1, y: 0 })).toBe(true);
    runtime.update(1);
    const moved = field.snapshot() as { rover: { x: number; y: number; odometer: number } };
    expect(moved.rover.x).toBeGreaterThan(start.rover.x);
    expect(moved.rover.odometer).toBeGreaterThan(0);
    expect(field.command!('reset')).toBe(true);
    const reset = field.snapshot() as { rover: { x: number; y: number } };
    expect(reset.rover.x).toBe(start.rover.x);
  });

  it('steps a FlightScene through the Go flight core and saves it', () => {
    const runtime = createSceneRuntime({
      id: 'flight-scene',
      objects: [{ id: 'flight', kind: 'world', components: ['FlightScene'], config: { seed: 11, duration: 10, debris: 0, pickups: 0 } }],
    });
    const flight = runtime.get('flight', 'FlightScene')!;
    expect(runtime.state<{ phase: string }>('flight', 'FlightScene')!.phase).toBe('departure');
    runtime.update(4);
    expect(runtime.state<{ phase: string; progress: number }>('flight', 'FlightScene')!.progress).toBeGreaterThan(0);
    const save = flight.command!('save');
    expect(typeof save).toBe('string');
    expect(flight.command!('dispose')).toBe(true);
  });
});

describe('timed targets', () => {
  it('requires an active window and a completed scan before a capture', () => {
    const runtime = createSceneRuntime({
      id: 'timed-target',
      objects: [{ id: 'target', kind: 'world', components: ['TimedCapture'], config: {
        targetId: 'bennu', kind: 'asteroid', startsAt: 0, windowSeconds: 10, scanSeconds: 2,
      } }],
    });
    const capture = runtime.get('target', 'TimedCapture')!;
    expect(capture.command!('capture')).toBeNull();
    expect(capture.command!('scan')).toBe(true);
    runtime.update(2);
    expect(runtime.state<{ scanned: boolean; active: boolean }>('target', 'TimedCapture')).toMatchObject({ scanned: true, active: true });
    expect(capture.command!('capture', { qty: 2 })).toMatchObject({ targetId: 'bennu', hits: 1, collected: 2 });
    runtime.update(9);
    expect(runtime.state<{ active: boolean }>('target', 'TimedCapture')!.active).toBe(false);
    expect(capture.command!('capture')).toBeNull();
  });
});

describe('systems components', () => {
  it('mines with laser charges, recharges and respects range and capacity', () => {
    const runtime = createSceneRuntime({
      id: 'mining',
      objects: [{ id: 'laser', kind: 'instrument', components: ['LaserMining'], config: { maxCharges: 2, chargeSeconds: 1, capacity: 3, range: 10 } }],
    });
    const laser = runtime.get('laser', 'LaserMining')!;
    expect(laser.command!('fire', { resource: 'iron', qty: 2, distance: 4 })).toBe(2);
    expect(laser.command!('fire', { resource: 'iron', qty: 2, distance: 20 })).toBe(0);
    expect(laser.command!('fire', { resource: 'carbon', qty: 2, distance: 4 })).toBe(1);
    expect(laser.command!('fire', { resource: 'carbon', qty: 1, distance: 4 })).toBe(0);
    runtime.update(2.1);
    expect(runtime.state<{ charges: number }>('laser', 'LaserMining')!.charges).toBe(2);
    expect(laser.command!('unload')).toEqual({ iron: 2, carbon: 1 });
    expect(laser.command!('freeSpace')).toBe(3);
  });

  it('tracks economy, progression, training and survey scans', () => {
    const runtime = createSceneRuntime({
      id: 'systems',
      objects: [
        { id: 'market', kind: 'panel', components: ['EconomyMarket'], config: { credits: 20 } },
        { id: 'progress', kind: 'panel', components: ['ProgressionTrack'], config: { xpPerLevel: 50 } },
        { id: 'coach', kind: 'panel', components: ['TrainingCoach'] },
        { id: 'feed', kind: 'panel', components: ['InstrumentFeed'] },
      ],
    });
    const market = runtime.get('market', 'EconomyMarket')!;
    expect(market.command!('sell', { resource: 'iron', qty: 3 })).toBe(30);
    expect(market.command!('buy', { cost: 100, label: 'engine' })).toBe(false);
    expect(market.command!('buy', { cost: 45, label: 'engine' })).toBe(true);
    expect(runtime.state<{ credits: number }>('market', 'EconomyMarket')!.credits).toBe(5);

    const progress = runtime.get('progress', 'ProgressionTrack')!;
    expect(progress.command!('award', { amount: 120 })).toEqual({ xp: 120, level: 3, levelsGained: 2 });
    expect(progress.command!('unlock', { id: 'lander-t2' })).toBe(true);
    expect(progress.command!('unlock', { id: 'lander-t2' })).toBe(true);
    expect(runtime.state<{ unlocks: string[] }>('progress', 'ProgressionTrack')!.unlocks).toEqual(['lander-t2']);

    const coach = runtime.get('coach', 'TrainingCoach')!;
    expect(coach.command!('complete')).toMatchObject({ done: 1, total: 3, complete: false });
    expect(coach.command!('skip')).toBe(true);
    expect(coach.command!('progress')).toMatchObject({ skipped: true, complete: false });

    const feed = runtime.get('feed', 'InstrumentFeed')!;
    const scan = feed.command!('record', { bodyId: 'mars', kind: 'spectroscopy', title: 'Jezero', data: { iron: 0.4 } }) as { id: string };
    expect(feed.command!('latest')).toMatchObject({ bodyId: 'mars', title: 'Jezero' });
    expect(feed.command!('select', { id: scan.id })).toBe(true);
    expect(runtime.state<{ entries: unknown[] }>('feed', 'InstrumentFeed')!.entries).toHaveLength(1);
  });

  it('classifies TESS, asteroid and Saturn subjects', () => {
    const runtime = createSceneRuntime({
      id: 'reviews',
      objects: [
        { id: 'tess', kind: 'panel', components: ['TessReview'], config: { subjects: [{ id: 't1' }, { id: 't2' }], required: 2 } },
        { id: 'ast', kind: 'panel', components: ['AsteroidReview'], config: { subjects: [{ id: 'a1' }] } },
        { id: 'sat', kind: 'panel', components: ['SaturnReview'], config: { subjects: [{ id: 's1' }] } },
      ],
    });
    const tess = runtime.get('tess', 'TessReview')!;
    expect(tess.command!('classify', { id: 't1', verdict: 'planet' })).toMatchObject({ classified: 1, complete: false });
    expect(tess.command!('classify', { id: 'missing', verdict: 'noise' })).toBeNull();
    expect(tess.command!('classify', { id: 't2', verdict: 'eclipsing-binary' })).toMatchObject({ classified: 2, complete: true });
    expect(runtime.state<{ completedAt: number | null }>('tess', 'TessReview')!.completedAt).not.toBeNull();
    expect((runtime.get('ast', 'AsteroidReview')!.command!('classify', { id: 'a1', verdict: 'candidate' }) as { complete: boolean }).complete).toBe(true);
    expect((runtime.get('sat', 'SaturnReview')!.command!('classify', { id: 's1', verdict: 'storm' }) as { complete: boolean }).complete).toBe(true);
  });

  it('persists offline state and flushes the outbox only after a successful send', () => {
    const runtime = createSceneRuntime({
      id: 'save',
      objects: [{ id: 'save', kind: 'object', components: ['PersistenceOutbox'], config: { key: 'takeon.world' } }],
    });
    const save = runtime.get('save', 'PersistenceOutbox')!;
    expect(save.command!('save', { value: { credits: 50 } })).toEqual({ version: 2, key: 'takeon.world' });
    const entry = save.command!('enqueue', { kind: 'save', payload: { credits: 50 } }) as { id: string };
    save.command!('enqueue', { kind: 'discovery', payload: { id: 'd1' } });
    const flaky = save.command!('flush', { send: (item: { id: string }) => item.id !== entry.id }) as { sent: string[]; remaining: number };
    expect(flaky.sent).toHaveLength(1);
    expect(flaky.remaining).toBe(1);
    const all = save.command!('flush', { send: () => true }) as { remaining: number };
    expect(all.remaining).toBe(0);
    expect(save.command!('load')).toEqual({ credits: 50 });
  });

  it('records research contributions and keeps a sky-event fragment ledger', () => {
    const runtime = createSceneRuntime({
      id: 'science',
      objects: [
        { id: 'research', kind: 'panel', components: ['ResearchLedger'] },
        { id: 'sky', kind: 'world', components: ['SkyCalendar'], config: { time: 100, events: [
          { id: 'orionids', kind: 'orionids', label: 'Orionids', start: 90, end: 130, fragments: 2 },
          { id: 'jupiter', kind: 'planet', label: 'Jupiter', start: 0 },
        ] } },
      ],
    });
    const research = runtime.get('research', 'ResearchLedger')!;
    const first = research.command!('record', { id: 'c1', kind: 'classification', subjectId: 't1' }) as { id: string };
    expect(research.command!('record', { id: 'c1', kind: 'classification', subjectId: 't1' })).toEqual(first);
    research.command!('record', { kind: 'survey', subjectId: 'mars' });
    expect(research.command!('summary')).toEqual({ total: 2, byKind: { classification: 1, survey: 1 } });

    const sky = runtime.get('sky', 'SkyCalendar')!;
    expect((sky.command!('visible') as { id: string }[]).map((event) => event.id)).toEqual(['orionids', 'jupiter']);
    expect(sky.command!('catch', { eventId: 'orionids', id: 'catch-1' })).toMatchObject({ eventId: 'orionids', fragments: 2 });
    expect(sky.command!('catch', { eventId: 'jupiter' })).toMatchObject({ fragments: 1 });
    expect(sky.command!('catch', { eventId: 'orionids', at: 200 })).toBeNull();
    expect(sky.command!('ledger')).toMatchObject({ fragments: { orionids: 2, jupiter: 1 }, total: 3 });
    runtime.update(5);
    expect(runtime.state<{ time: number }>('sky', 'SkyCalendar')!.time).toBe(105);
  });
});
