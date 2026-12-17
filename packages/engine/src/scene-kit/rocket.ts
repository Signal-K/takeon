import {
  cloneState,
  type SceneComponent,
  type SceneComponentDefinition,
  type SceneComponentEnvironment,
  type SceneRuntimeLike,
} from './types.js';
import { DEFAULT_MISSION_OPTIONS, type MissionOption } from './mission-types.js';
import type { MissionBoardState } from './missions.js';

// ── Rocket part catalog ─────────────────────────────────────────────────

export type RocketSlotId = 'engine' | 'fuel-tank' | 'cargo-hold' | 'mining-laser' | 'booster' | 'lander';

export const ROCKET_SLOTS: readonly RocketSlotId[] = [
  'engine',
  'fuel-tank',
  'cargo-hold',
  'mining-laser',
  'booster',
  'lander',
];

export interface RocketPart {
  id: string;
  slot: RocketSlotId;
  label: string;
  price?: number;
  range?: number;
  capacity?: number;
  laser?: number;
}

/** Minimal generic catalog; a host passes its own parts in config.parts. */
export const DEFAULT_ROCKET_PARTS: readonly RocketPart[] = [
  { id: 'engine-basic', slot: 'engine', label: 'Basic engine', price: 0, range: 2 },
  { id: 'engine-ion', slot: 'engine', label: 'Ion engine', price: 120, range: 3 },
  { id: 'engine-fusion', slot: 'engine', label: 'Fusion engine', price: 320, range: 4 },
  { id: 'tank-small', slot: 'fuel-tank', label: 'Small tank', price: 0, range: 1 },
  { id: 'tank-large', slot: 'fuel-tank', label: 'Large tank', price: 90, range: 2 },
  { id: 'hold-small', slot: 'cargo-hold', label: 'Small hold', price: 0, capacity: 4 },
  { id: 'hold-large', slot: 'cargo-hold', label: 'Large hold', price: 140, capacity: 6 },
  { id: 'laser-basic', slot: 'mining-laser', label: 'Basic laser', price: 0, laser: 1 },
  { id: 'laser-ring', slot: 'mining-laser', label: 'Ring laser', price: 110, laser: 2 },
  { id: 'laser-twin', slot: 'mining-laser', label: 'Twin laser', price: 260, laser: 3 },
  { id: 'booster-basic', slot: 'booster', label: 'Basic booster', price: 0, range: 1 },
  { id: 'booster-long', slot: 'booster', label: 'Long booster', price: 150, range: 2 },
  { id: 'lander-basic', slot: 'lander', label: 'Lander module', price: 80 },
];

export interface StagedRocketSlots {
  engine: string | null;
  'fuel-tank': string | null;
  'cargo-hold': string | null;
  'mining-laser': string | null;
  booster: string | null;
  lander: string | null;
}

export interface StagedRocketState {
  slots: StagedRocketSlots;
  parts: RocketPart[];
  missionCount: number;
  fuelFraction: number;
}

export interface StagedRocketStats {
  capacity: number;
  range: number;
  laser: number;
}

export interface StagedRocketConfig {
  slots: Partial<StagedRocketSlots>;
  parts: RocketPart[];
  missionCount: number;
  fuelFraction: number;
}

const DEFAULT_SLOTS: StagedRocketSlots = {
  engine: 'engine-basic',
  'fuel-tank': 'tank-small',
  'cargo-hold': 'hold-small',
  'mining-laser': 'laser-basic',
  booster: null,
  lander: null,
};

function partFor(state: StagedRocketState, slot: RocketSlotId): RocketPart | undefined {
  const id = state.slots[slot];
  return id ? state.parts.find((part) => part.id === id && part.slot === slot) : undefined;
}

class StagedRocketComponent implements SceneComponent<StagedRocketState> {
  readonly name = 'StagedRocket';
  readonly state: StagedRocketState;

  constructor(env: SceneComponentEnvironment<Partial<StagedRocketConfig>>) {
    const config = env.config;
    this.state = {
      slots: { ...DEFAULT_SLOTS, ...(config.slots ?? {}) },
      parts: (config.parts ?? DEFAULT_ROCKET_PARTS).map((part) => ({ ...part })),
      missionCount: config.missionCount ?? 0,
      fuelFraction: config.fuelFraction ?? 0,
    };
  }

  stats(): StagedRocketStats {
    const state = this.state;
    let capacity = 0;
    let range = 0;
    let laser = 1;
    for (const slot of ROCKET_SLOTS) {
      const part = partFor(state, slot);
      if (!part) continue;
      capacity += part.capacity ?? 0;
      range += part.range ?? 0;
      laser += part.laser ?? 0;
    }
    // Fuel enriches the fitted range by up to half a step, rounded down so
    // integer orbit requirements stay comparable with Landnam's builder.
    range += Math.floor(Math.max(0, Math.min(1, state.fuelFraction)) * 0.5);
    return { capacity, range, laser };
  }

  blockers(): string[] {
    const blockers: string[] = [];
    for (const required of ['engine', 'fuel-tank', 'cargo-hold'] as const) {
      if (!partFor(this.state, required)) blockers.push(`${required} missing`);
    }
    return blockers;
  }

  partsForSlot(slot: RocketSlotId): RocketPart[] {
    return this.state.parts.filter((part) => part.slot === slot);
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { slot?: RocketSlotId; partId?: string };
    const slot = data.slot;
    switch (name) {
      case 'stats':
        return this.stats();
      case 'blockers':
        return this.blockers();
      case 'install': {
        if (!slot || !ROCKET_SLOTS.includes(slot) || !data.partId) return false;
        const part = this.state.parts.find((item) => item.id === data.partId && item.slot === slot);
        if (!part) return false;
        this.state.slots[slot] = part.id;
        return true;
      }
      case 'uninstall': {
        if (!slot || !ROCKET_SLOTS.includes(slot)) return false;
        this.state.slots[slot] = null;
        return true;
      }
      case 'next': {
        if (!slot || !ROCKET_SLOTS.includes(slot)) return null;
        const options = this.partsForSlot(slot);
        if (!options.length) return null;
        const current = this.state.slots[slot];
        const index = options.findIndex((part) => part.id === current);
        const next = options[(index + 1) % options.length]!;
        this.state.slots[slot] = next.id;
        return next.id;
      }
      case 'setFuel': {
        const fraction = typeof (payload as { fraction?: number })?.fraction === 'number'
          ? (payload as { fraction: number }).fraction
          : this.state.fuelFraction;
        if (!Number.isFinite(fraction)) return false;
        this.state.fuelFraction = Math.max(0, Math.min(1, fraction));
        return this.state.fuelFraction;
      }
      case 'setMissionCount': {
        const count = (payload as { count?: number })?.count;
        if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return false;
        this.state.missionCount = Math.floor(count);
        return this.state.missionCount;
      }
      default:
        return undefined;
    }
  }

  snapshot(): StagedRocketState {
    return cloneState(this.state);
  }
}

export const StagedRocket: SceneComponentDefinition<StagedRocketState, Partial<StagedRocketConfig>> = {
  name: 'StagedRocket',
  mechanics: ['rocket-assembly'],
  description: 'Rocket loadout slots and part catalog that compute capacity, range and laser stats.',
  create: (env) => new StagedRocketComponent(env),
};

// ── LaunchpadState ──────────────────────────────────────────────────────

export type LaunchpadPhase = 'empty' | 'assembling' | 'staged' | 'ready' | 'launching' | 'cooldown';

export interface LaunchpadState {
  phase: LaunchpadPhase;
  rocketId: string | null;
  missionId: string | null;
  assembleProgress: number;
  cooldown: number;
  assembleSeconds: number;
  cooldownSeconds: number;
  launches: number;
}

export interface LaunchpadConfig {
  rocketId: string | null;
  missionId: string | null;
  assembleSeconds: number;
  cooldownSeconds: number;
  startPhase: LaunchpadPhase;
}

class LaunchpadComponent implements SceneComponent<LaunchpadState> {
  readonly name = 'LaunchpadState';
  readonly state: LaunchpadState;

  constructor(env: SceneComponentEnvironment<Partial<LaunchpadConfig>>) {
    const config = env.config;
    const startPhase = config.startPhase ?? 'empty';
    this.state = {
      phase: startPhase,
      rocketId: config.rocketId ?? null,
      missionId: config.missionId ?? null,
      assembleProgress: startPhase === 'staged' || startPhase === 'ready' || startPhase === 'launching' ? 1 : 0,
      cooldown: 0,
      assembleSeconds: config.assembleSeconds ?? 4,
      cooldownSeconds: config.cooldownSeconds ?? 8,
      launches: 0,
    };
  }

  update(dt: number): void {
    const state = this.state;
    if (state.phase === 'assembling') {
      state.assembleProgress = Math.min(1, state.assembleProgress + dt / Math.max(0.1, state.assembleSeconds));
      if (state.assembleProgress >= 1) state.phase = 'staged';
    } else if (state.phase === 'cooldown') {
      state.cooldown = Math.max(0, state.cooldown - dt);
      if (state.cooldown <= 0) {
        state.phase = 'empty';
        state.rocketId = null;
        state.missionId = null;
      }
    }
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { rocketId?: string; missionId?: string | null };
    switch (name) {
      case 'assemble': {
        if (state.phase !== 'empty' && state.phase !== 'assembling') return false;
        state.rocketId = data.rocketId ?? state.rocketId ?? 'rocket';
        state.phase = 'assembling';
        state.assembleProgress = 0;
        state.missionId = null;
        return true;
      }
      case 'stage': {
        if (state.phase === 'launching' || state.phase === 'cooldown') return false;
        state.rocketId = data.rocketId ?? state.rocketId ?? 'rocket';
        state.phase = 'staged';
        state.assembleProgress = 1;
        return true;
      }
      case 'ready': {
        if (state.phase !== 'staged') return false;
        state.missionId = data.missionId ?? state.missionId;
        state.phase = 'ready';
        return true;
      }
      case 'launch': {
        if (state.phase !== 'ready') return false;
        state.phase = 'launching';
        state.launches += 1;
        return true;
      }
      case 'finishLaunch': {
        if (state.phase !== 'launching') return false;
        state.phase = 'cooldown';
        state.cooldown = state.cooldownSeconds;
        return true;
      }
      case 'reset': {
        state.phase = 'empty';
        state.rocketId = null;
        state.missionId = null;
        state.assembleProgress = 0;
        state.cooldown = 0;
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): LaunchpadState {
    return cloneState(this.state);
  }
}

export const LaunchpadState: SceneComponentDefinition<LaunchpadState, Partial<LaunchpadConfig>> = {
  name: 'LaunchpadState',
  mechanics: ['rocket-assembly'],
  description: 'Launchpad lifecycle: empty, assembling, staged, ready, launching and cooldown.',
  create: (env) => new LaunchpadComponent(env),
};

function launchpadOf(runtime: SceneRuntimeLike): SceneComponent<LaunchpadState> | undefined {
  return runtime.find<LaunchpadState>('LaunchpadState');
}

// ── LaunchTowerAnimation ────────────────────────────────────────────────

export interface LaunchTowerState {
  phase: LaunchpadPhase | 'idle';
  arm: number;
  trolley: number;
  beacon: boolean;
}

class LaunchTowerComponent implements SceneComponent<LaunchTowerState> {
  readonly name = 'LaunchTowerAnimation';
  readonly state: LaunchTowerState = { phase: 'idle', arm: 0, trolley: 0, beacon: false };
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment) {
    this.runtime = env.runtime;
  }

  update(dt: number): void {
    const phase = launchpadOf(this.runtime)?.state.phase ?? 'empty';
    const target = phase === 'assembling'
      ? { arm: 1, trolley: 0.65 }
      : phase === 'staged' || phase === 'ready'
        ? { arm: 0.4, trolley: 0.25 }
        : phase === 'launching'
          ? { arm: 0, trolley: 0 }
          : { arm: 0, trolley: 0 };
    const blend = Math.min(1, dt * 6);
    const sway = phase === 'assembling' ? Math.sin(this.runtime.time * 5) * 0.12 : 0;
    this.state.phase = phase;
    this.state.arm += (target.arm - this.state.arm) * blend;
    this.state.trolley += (target.trolley + sway - this.state.trolley) * blend;
    this.state.beacon = phase === 'launching';
  }

  command(name: string, payload?: unknown): unknown {
    if (name === 'setArm') {
      const value = (payload as { arm?: number })?.arm;
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      this.state.arm = Math.max(0, Math.min(1, value));
      return this.state.arm;
    }
    return undefined;
  }

  snapshot(): LaunchTowerState {
    return cloneState(this.state);
  }
}

export const LaunchTowerAnimation: SceneComponentDefinition<LaunchTowerState> = {
  name: 'LaunchTowerAnimation',
  mechanics: ['rocket-assembly'],
  description: 'Service tower arm, trolley and beacon driven by the launchpad phase.',
  create: (env) => new LaunchTowerComponent(env),
};

// ── LaunchStandState ────────────────────────────────────────────────────

export type LaunchStandPhase = 'lowered' | 'raised' | 'clamped' | 'released';

export interface LaunchStandState {
  state: LaunchStandPhase;
  rocketId: string | null;
}

class LaunchStandComponent implements SceneComponent<LaunchStandState> {
  readonly name = 'LaunchStandState';
  readonly state: LaunchStandState = { state: 'lowered', rocketId: null };
  private readonly runtime: SceneRuntimeLike;
  private readonly autoSync: boolean;

  constructor(env: SceneComponentEnvironment<{ autoSync?: boolean }>) {
    this.runtime = env.runtime;
    this.autoSync = env.config.autoSync ?? true;
  }

  update(_dt: number): void {
    if (!this.autoSync) return;
    const pad = launchpadOf(this.runtime)?.state;
    if (!pad) return;
    this.state.rocketId = pad.rocketId;
    if (pad.phase === 'launching') this.state.state = 'released';
    else if (pad.phase === 'staged' || pad.phase === 'ready') this.state.state = 'clamped';
    else if (pad.phase === 'assembling') this.state.state = 'raised';
    else this.state.state = 'lowered';
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { rocketId?: string };
    switch (name) {
      case 'mount':
        this.state.state = 'clamped';
        this.state.rocketId = data.rocketId ?? 'rocket';
        return true;
      case 'raise':
        this.state.state = 'raised';
        return true;
      case 'release':
        this.state.state = 'released';
        return true;
      case 'reset':
        this.state.state = 'lowered';
        this.state.rocketId = null;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): LaunchStandState {
    return cloneState(this.state);
  }
}

export const LaunchStandState: SceneComponentDefinition<LaunchStandState, { autoSync?: boolean }> = {
  name: 'LaunchStandState',
  mechanics: ['rocket-assembly'],
  description: 'Launch stand clamps and hold state synced with the launchpad or driven by command.',
  create: (env) => new LaunchStandComponent(env),
};

// ── LaunchSequence ──────────────────────────────────────────────────────

export type LaunchSequencePhase = 'idle' | 'countdown' | 'ignition' | 'liftoff' | 'ascent' | 'orbit';

export interface LaunchSequenceState {
  phase: LaunchSequencePhase;
  elapsed: number;
  countdown: number;
  duration: number;
  progress: number;
}

export interface LaunchSequenceConfig {
  countdown: number;
  duration: number;
  autoStart: boolean;
}

class LaunchSequenceComponent implements SceneComponent<LaunchSequenceState> {
  readonly name = 'LaunchSequence';
  readonly state: LaunchSequenceState;
  private readonly runtime: SceneRuntimeLike;
  private finished = false;

  constructor(env: SceneComponentEnvironment<Partial<LaunchSequenceConfig>>) {
    this.runtime = env.runtime;
    const countdown = Math.max(0, env.config.countdown ?? 3);
    const duration = Math.max(0.1, env.config.duration ?? 12);
    this.state = {
      phase: env.config.autoStart ? 'countdown' : 'idle',
      elapsed: 0,
      countdown,
      duration,
      progress: 0,
    };
  }

  update(dt: number): void {
    const state = this.state;
    if (state.phase === 'idle' || state.phase === 'orbit') return;
    state.elapsed += dt;
    if (state.elapsed < state.countdown) {
      state.phase = 'countdown';
      state.progress = 0;
      return;
    }
    const flightTime = state.elapsed - state.countdown;
    state.progress = Math.min(1, flightTime / state.duration);
    if (state.progress <= 0.08) state.phase = 'ignition';
    else if (state.progress <= 0.55) state.phase = 'liftoff';
    else if (state.progress < 1) state.phase = 'ascent';
            else {
          const overshoot = Math.max(0, flightTime - state.duration);
          state.phase = 'orbit';
          state.progress = 1;
          if (!this.finished) {
            this.finished = true;
            const pad = launchpadOf(this.runtime);
            pad?.command?.('finishLaunch');
            // The launchpad updated earlier in this tick; carry the overshoot
            // into its cooldown so a large frame does not lose cooldown time.
            if (overshoot > 0) pad?.update?.(overshoot);
          }
        }
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { countdown?: number; duration?: number };
    switch (name) {
      case 'start': {
        if (typeof data.countdown === 'number' && data.countdown >= 0) this.state.countdown = data.countdown;
        if (typeof data.duration === 'number' && data.duration > 0) this.state.duration = data.duration;
        this.state.elapsed = 0;
        this.state.progress = 0;
        this.state.phase = 'countdown';
        this.finished = false;
        return true;
      }
      case 'advance': {
        const seconds = (payload as { seconds?: number })?.seconds ?? 0;
        if (typeof seconds === 'number' && seconds > 0) this.update(seconds);
        return { ...this.state };
      }
      case 'finish': {
        this.state.elapsed = this.state.countdown + this.state.duration;
        this.state.progress = 1;
        this.state.phase = 'orbit';
        if (!this.finished) {
          this.finished = true;
          launchpadOf(this.runtime)?.command?.('finishLaunch');
        }
        return true;
      }
      case 'reset':
        this.state.phase = 'idle';
        this.state.elapsed = 0;
        this.state.progress = 0;
        this.finished = false;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): LaunchSequenceState {
    return cloneState(this.state);
  }
}

export const LaunchSequence: SceneComponentDefinition<LaunchSequenceState, Partial<LaunchSequenceConfig>> = {
  name: 'LaunchSequence',
  mechanics: ['rocket-assembly'],
  description: 'Countdown, ignition, liftoff, ascent and orbit timeline; finishes the launchpad on orbit.',
  create: (env) => new LaunchSequenceComponent(env),
};

// ── MissionSelector ─────────────────────────────────────────────────────

export interface MissionSelectorState {
  missions: MissionOption[];
  selectedId: string | null;
  error: string | null;
}

export interface MissionSelectorConfig {
  missions: MissionOption[];
  selectedId: string | null;
}

class MissionSelectorComponent implements SceneComponent<MissionSelectorState> {
  readonly name = 'MissionSelector';
  readonly state: MissionSelectorState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<MissionSelectorConfig>>) {
    this.runtime = env.runtime;
    this.state = {
      missions: (env.config.missions ?? DEFAULT_MISSION_OPTIONS).map((mission) => cloneState(mission)),
      selectedId: env.config.selectedId ?? null,
      error: null,
    };
  }

  private board(): SceneComponent<MissionBoardState> | undefined {
    return this.runtime.find<MissionBoardState>('MissionBoard');
  }

  private catalog(): MissionOption[] {
    return this.board()?.state.missions ?? this.state.missions;
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { id?: string; mission?: MissionOption };
    switch (name) {
      case 'select': {
        const mission = this.catalog().find((item) => item.id === data.id);
        if (!mission) {
          this.state.error = `Unknown mission: ${data.id ?? ''}`;
          return false;
        }
        const board = this.board();
        if (board) {
          if (!board.command?.('eligible', { id: mission.id })) {
            this.state.error = `Mission locked: ${mission.id}`;
            return false;
          }
          if (!board.command?.('select', { id: mission.id })) {
            this.state.error = board.state.error ?? `Mission locked: ${mission.id}`;
            return false;
          }
        } else if (mission.locked) {
          this.state.error = `Mission locked: ${mission.id}`;
          return false;
        }
        this.state.selectedId = mission.id;
        this.state.error = null;
        return true;
      }
      case 'options': {
        const selected = selectedMission(this.runtime);
        return this.catalog().map((mission) => ({
          ...mission,
          selected: mission.id === selected?.id,
        }));
      }
      case 'selected':
        return cloneState(selectedMission(this.runtime));
      case 'setMissions': {
        if (!data.mission) return false;
        const index = this.state.missions.findIndex((item) => item.id === data.mission?.id);
        if (index >= 0) this.state.missions[index] = cloneState(data.mission);
        else this.state.missions.push(cloneState(data.mission));
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): MissionSelectorState {
    return cloneState(this.state);
  }
}

/** The mission selected by the board when one is mounted, otherwise the selector. */
export function selectedMission(runtime: SceneRuntimeLike): MissionOption | null {
  const board = runtime.find<MissionBoardState>('MissionBoard');
  const selector = runtime.find<MissionSelectorState>('MissionSelector');
  const catalog = board?.state.missions ?? selector?.state.missions ?? [];
  const id = board?.state.selectedId ?? selector?.state.selectedId ?? null;
  return catalog.find((mission) => mission.id === id) ?? null;
}

export const MissionSelector: SceneComponentDefinition<MissionSelectorState, Partial<MissionSelectorConfig>> = {
  name: 'MissionSelector',
  mechanics: ['mission-planning', 'rocket-assembly'],
  description: 'Selectable mission list with locked/unknown checks and the current mission id.',
  create: (env) => new MissionSelectorComponent(env),
};

// ── Launch eligibility shared by status, control and action ──────────────

export interface LaunchEvaluation {
  ready: boolean;
  blockers: string[];
  phase: LaunchpadPhase | 'missing';
  mission: MissionOption | null;
  rocket: StagedRocketStats | null;
}

export function evaluateLaunch(runtime: SceneRuntimeLike): LaunchEvaluation {
  const blockers: string[] = [];
  const pad = launchpadOf(runtime);
  const phase = pad?.state.phase ?? 'missing';
  if (!pad) blockers.push('No launchpad');
  else if (phase !== 'ready') blockers.push(`Launchpad is ${phase}`);

  const hasCatalog = Boolean(runtime.find('MissionBoard') || runtime.find('MissionSelector'));
  const mission = selectedMission(runtime);
  if (hasCatalog && !mission) blockers.push('No mission selected');
  if (!hasCatalog) blockers.push('No mission selector');

  const rocket = runtime.find<StagedRocketState>('StagedRocket');
  let stats: StagedRocketStats | null = null;
  if (!rocket) blockers.push('No staged rocket');
  else {
    const rocketBlockers = (rocket.command?.('blockers') as string[] | undefined) ?? [];
    blockers.push(...rocketBlockers);
    stats = (rocket.command?.('stats') as StagedRocketStats | undefined) ?? null;
    if (stats && mission?.requires) {
      const req = mission.requires;
      if (typeof req.maxOrbit === 'number' && stats.range < req.maxOrbit) {
        blockers.push(`Range ${stats.range} < required ${req.maxOrbit}`);
      }
      const cargoNeeded = Math.max(
        req.cargoMin ?? 0,
        Object.values(req.minerals ?? {}).reduce((sum, amount) => sum + amount, 0),
      );
      if (stats.capacity < cargoNeeded) {
        blockers.push(`Capacity ${stats.capacity} < required ${cargoNeeded}`);
      }
    }
  }
  return { ready: blockers.length === 0, blockers, phase, mission, rocket: stats };
}

// ── LaunchpadStatus ─────────────────────────────────────────────────────

export interface LaunchpadStatusState {
  ready: boolean;
  blockers: string[];
  phase: LaunchpadPhase | 'missing';
  missionId: string | null;
  missionTitle: string | null;
  capacity: number;
  range: number;
  laser: number;
}

class LaunchpadStatusComponent implements SceneComponent<LaunchpadStatusState> {
  readonly name = 'LaunchpadStatus';
  readonly state: LaunchpadStatusState = {
    ready: false,
    blockers: [],
    phase: 'missing',
    missionId: null,
    missionTitle: null,
    capacity: 0,
    range: 0,
    laser: 0,
  };
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment) {
    this.runtime = env.runtime;
  }

  refresh(): LaunchpadStatusState {
    const evaluation = evaluateLaunch(this.runtime);
    this.state.ready = evaluation.ready;
    this.state.blockers = [...evaluation.blockers];
    this.state.phase = evaluation.phase;
    this.state.missionId = evaluation.mission?.id ?? null;
    this.state.missionTitle = evaluation.mission?.title ?? null;
    this.state.capacity = evaluation.rocket?.capacity ?? 0;
    this.state.range = evaluation.rocket?.range ?? 0;
    this.state.laser = evaluation.rocket?.laser ?? 0;
    return this.state;
  }

  command(name: string): unknown {
    if (name === 'refresh' || name === 'status') return cloneState(this.refresh());
    if (name === 'blockers') return [...evaluateLaunch(this.runtime).blockers];
    return undefined;
  }

  snapshot(): LaunchpadStatusState {
    this.refresh();
    return cloneState(this.state);
  }
}

export const LaunchpadStatus: SceneComponentDefinition<LaunchpadStatusState> = {
  name: 'LaunchpadStatus',
  mechanics: ['rocket-assembly', 'mission-planning'],
  description: 'Read-only launchpad status panel: rocket stats, selected mission and launch blockers.',
  create: (env) => new LaunchpadStatusComponent(env),
};

// ── MissionLaunchControl ────────────────────────────────────────────────

export interface MissionLaunchControlState {
  launchCount: number;
  lastError: string | null;
}

class MissionLaunchControlComponent implements SceneComponent<MissionLaunchControlState> {
  readonly name = 'MissionLaunchControl';
  readonly state: MissionLaunchControlState = { launchCount: 0, lastError: null };
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment) {
    this.runtime = env.runtime;
  }

  canLaunch(): LaunchEvaluation {
    return evaluateLaunch(this.runtime);
  }

  command(name: string, payload?: unknown): unknown {
    switch (name) {
      case 'canLaunch': {
        const result = this.canLaunch();
        return { ok: result.ready, blockers: result.blockers };
      }
      case 'prepare': {
        const pad = launchpadOf(this.runtime);
        const mission = selectedMission(this.runtime);
        if (!pad || pad.state.phase !== 'staged' || !mission) return false;
        return pad.command?.('ready', { missionId: mission.id }) ?? false;
      }
      case 'launch': {
        const evaluation = this.canLaunch();
        if (!evaluation.ready) {
          this.state.lastError = evaluation.blockers.join('; ');
          return { ok: false, blockers: evaluation.blockers };
        }
        const pad = launchpadOf(this.runtime);
        const started = pad?.command?.('launch');
        if (!started) return { ok: false, blockers: ['Launchpad refused launch'] };
        this.runtime.find('LaunchSequence')?.command?.('start', payload);
        this.state.launchCount += 1;
        this.state.lastError = null;
        return { ok: true };
      }
      case 'reset': {
        this.state.lastError = null;
        launchpadOf(this.runtime)?.command?.('reset');
        this.runtime.find('LaunchSequence')?.command?.('reset');
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): MissionLaunchControlState {
    return cloneState(this.state);
  }
}

export const MissionLaunchControl: SceneComponentDefinition<MissionLaunchControlState> = {
  name: 'MissionLaunchControl',
  mechanics: ['rocket-assembly', 'mission-planning'],
  description: 'Launch gate that validates rocket, mission and launchpad, then starts launch and sequence.',
  create: (env) => new MissionLaunchControlComponent(env),
};

// ── MissionLaunchAction ─────────────────────────────────────────────────

export interface MissionLaunchActionState {
  label: string;
  enabled: boolean;
  reason: string | null;
}

class MissionLaunchActionComponent implements SceneComponent<MissionLaunchActionState> {
  readonly name = 'MissionLaunchAction';
  readonly state: MissionLaunchActionState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<{ label?: string }>) {
    this.runtime = env.runtime;
    this.state = {
      label: env.config.label ?? env.object.label ?? 'Launch',
      enabled: false,
      reason: null,
    };
  }

  refresh(): MissionLaunchActionState {
    const evaluation = evaluateLaunch(this.runtime);
    this.state.enabled = evaluation.ready;
    this.state.reason = evaluation.ready ? null : evaluation.blockers[0] ?? null;
    return this.state;
  }

  command(name: string): unknown {
    if (name === 'state') return cloneState(this.refresh());
    if (name === 'click') {
      const evaluation = evaluateLaunch(this.runtime);
      if (!evaluation.ready) {
        this.refresh();
        return { ok: false, blockers: evaluation.blockers };
      }
      const control = this.runtime.find<MissionLaunchControlState>('MissionLaunchControl');
      if (!control) return { ok: false, blockers: ['No launch control'] };
      const result = control.command?.('launch') as { ok?: boolean; blockers?: string[] } | undefined;
      this.refresh();
      return result ?? { ok: false, blockers: ['Launch failed'] };
    }
    return undefined;
  }

  snapshot(): MissionLaunchActionState {
    this.refresh();
    return cloneState(this.state);
  }
}

export const MissionLaunchAction: SceneComponentDefinition<MissionLaunchActionState, { label?: string }> = {
  name: 'MissionLaunchAction',
  mechanics: ['rocket-assembly', 'mission-planning'],
  description: 'Launch button state (label, enabled, reason) wired to MissionLaunchControl.',
  create: (env) => new MissionLaunchActionComponent(env),
};
