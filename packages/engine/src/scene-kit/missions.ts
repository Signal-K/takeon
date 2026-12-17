import {
  cloneState,
  type SceneComponent,
  type SceneComponentDefinition,
  type SceneComponentEnvironment,
  type SceneRuntimeLike,
} from './types.js';
import { DEFAULT_MISSION_OPTIONS, type MissionOption, type MissionRequirements } from './mission-types.js';

// ── MissionBoard ────────────────────────────────────────────────────────

export interface MissionDefinition extends MissionOption {
  /** Completed-mission count needed before this mission unlocks. */
  unlockAfter?: number;
}

export interface MissionBoardState {
  missions: MissionDefinition[];
  selectedId: string | null;
  completedCount: number;
  error: string | null;
}

export interface MissionBoardConfig {
  missions: MissionDefinition[];
  selectedId: string | null;
  completedCount: number;
}

export function missionEligible(mission: MissionDefinition, completedCount: number): boolean {
  if (mission.locked) return false;
  return mission.unlockAfter === undefined || completedCount >= mission.unlockAfter;
}

class MissionBoardComponent implements SceneComponent<MissionBoardState> {
  readonly name = 'MissionBoard';
  readonly state: MissionBoardState;

  constructor(env: SceneComponentEnvironment<Partial<MissionBoardConfig>>) {
    this.state = {
      missions: (env.config.missions ?? DEFAULT_MISSION_OPTIONS).map((mission) => cloneState(mission)),
      selectedId: env.config.selectedId ?? null,
      completedCount: env.config.completedCount ?? 0,
      error: null,
    };
  }

  private find(id: string | undefined): MissionDefinition | undefined {
    return this.state.missions.find((mission) => mission.id === id);
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { id?: string; count?: number; mission?: MissionDefinition };
    switch (name) {
      case 'list':
        return this.state.missions.map((mission) => ({
          ...mission,
          eligible: missionEligible(mission, this.state.completedCount),
          selected: mission.id === this.state.selectedId,
        }));
      case 'eligible': {
        const mission = this.find(data.id);
        return Boolean(mission && missionEligible(mission, this.state.completedCount));
      }
      case 'select': {
        const mission = this.find(data.id);
        if (!mission) {
          this.state.error = `Unknown mission: ${data.id ?? ''}`;
          return false;
        }
        if (!missionEligible(mission, this.state.completedCount)) {
          this.state.error = `Mission locked: ${mission.id}`;
          return false;
        }
        this.state.selectedId = mission.id;
        this.state.error = null;
        return true;
      }
      case 'selected':
        return this.find(this.state.selectedId ?? undefined) ?? null;
      case 'refresh': {
        if (typeof data.count === 'number' && Number.isFinite(data.count) && data.count >= 0) {
          this.state.completedCount = Math.floor(data.count);
          const selected = this.find(this.state.selectedId ?? undefined);
          if (selected && !missionEligible(selected, this.state.completedCount)) {
            this.state.selectedId = null;
          }
        }
        return this.command('list');
      }
      case 'complete': {
        this.state.completedCount += 1;
        this.state.error = null;
        return this.state.completedCount;
      }
      case 'upsert': {
        if (!data.mission?.id) return false;
        const index = this.state.missions.findIndex((mission) => mission.id === data.mission?.id);
        if (index >= 0) this.state.missions[index] = cloneState(data.mission);
        else this.state.missions.push(cloneState(data.mission));
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): MissionBoardState {
    return cloneState(this.state);
  }
}

export const MissionBoard: SceneComponentDefinition<MissionBoardState, Partial<MissionBoardConfig>> = {
  name: 'MissionBoard',
  mechanics: ['mission-planning'],
  description: 'Contract and Free Ops board with unlock/eligibility checks and selection.',
  create: (env) => new MissionBoardComponent(env),
};

// ── MissionPlanner ──────────────────────────────────────────────────────

export interface MissionPlan {
  missionId: string;
  target: string;
  deliveryTarget: string | null;
  zone: string | null;
  launchpadId: string | null;
}

export interface MissionPlannerState {
  missionId: string | null;
  target: string | null;
  deliveryTarget: string | null;
  zone: string | null;
  launchpadId: string | null;
  planned: boolean;
  error: string | null;
}

export interface MissionPlannerConfig {
  missionId: string | null;
  target: string | null;
  deliveryTarget: string | null;
  zone: string | null;
  launchpadId: string | null;
  requireZone: boolean;
}

class MissionPlannerComponent implements SceneComponent<MissionPlannerState> {
  readonly name = 'MissionPlanner';
  readonly state: MissionPlannerState;
  private readonly runtime: SceneRuntimeLike;
  private readonly requireZone: boolean;

  constructor(env: SceneComponentEnvironment<Partial<MissionPlannerConfig>>) {
    this.runtime = env.runtime;
    this.requireZone = env.config.requireZone ?? false;
    this.state = {
      missionId: env.config.missionId ?? null,
      target: env.config.target ?? null,
      deliveryTarget: env.config.deliveryTarget ?? null,
      zone: env.config.zone ?? null,
      launchpadId: env.config.launchpadId ?? null,
      planned: false,
      error: null,
    };
  }

  private mission(id: string | null): MissionDefinition | undefined {
    const board = this.runtime.find<MissionBoardState>('MissionBoard');
    const fromBoard = board?.state.missions.find((mission) => mission.id === id);
    if (fromBoard) return fromBoard;
    const selector = this.runtime.find<{ missions: MissionOption[] }>('MissionSelector');
    return selector?.state.missions.find((mission) => mission.id === id);
  }

  blockers(): string[] {
    const blockers: string[] = [];
    if (!this.state.missionId) blockers.push('No mission chosen');
    else {
      const mission = this.mission(this.state.missionId);
      if (!mission) blockers.push('Unknown mission');
      else if (mission.locked) blockers.push('Mission locked');
    }
    if (!this.state.target) blockers.push('No target chosen');
    if (
      this.state.deliveryTarget &&
      this.state.target &&
      this.state.deliveryTarget === this.state.target
    ) {
      blockers.push('Delivery target must differ from the mining target');
    }
    if (this.requireZone && !this.state.zone) blockers.push('No landing zone chosen');
    return blockers;
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { id?: string; target?: string | null; zone?: string | null; launchpadId?: string | null };
    switch (name) {
      case 'chooseMission': {
        const board = this.runtime.find<MissionBoardState>('MissionBoard');
        const id = data.id ?? board?.state.selectedId ?? this.state.missionId;
        const mission = this.mission(id ?? null);
        if (!mission || !id) {
          this.state.error = 'Choose an eligible mission first';
          return false;
        }
        this.state.missionId = id;
        this.state.target = mission.target ?? this.state.target;
        this.state.deliveryTarget = mission.deliveryTarget ?? null;
        this.state.planned = false;
        this.state.error = null;
        return true;
      }
      case 'setTarget':
        if (typeof data.target === 'string' && data.target.length > 0) {
          this.state.target = data.target;
          this.state.planned = false;
          this.state.error = null;
          return true;
        }
        return false;
      case 'setZone':
        this.state.zone = typeof data.zone === 'string' && data.zone.length ? data.zone : null;
        this.state.planned = false;
        return true;
      case 'setLaunchpad':
        this.state.launchpadId = data.launchpadId ?? null;
        return true;
      case 'validate': {
        const blockers = this.blockers();
        return { ok: blockers.length === 0, blockers };
      }
      case 'begin': {
        const blockers = this.blockers();
        if (blockers.length) {
          this.state.error = blockers.join('; ');
          this.state.planned = false;
          return false;
        }
        this.state.planned = true;
        this.state.error = null;
        const plan: MissionPlan = {
          missionId: this.state.missionId!,
          target: this.state.target!,
          deliveryTarget: this.state.deliveryTarget,
          zone: this.state.zone,
          launchpadId: this.state.launchpadId,
        };
        const mission = this.mission(this.state.missionId);
        this.runtime.find('MissionRun')?.command?.('configure', {
          missionId: plan.missionId,
          target: plan.target,
          deliveryTarget: plan.deliveryTarget,
          requirements: mission?.requires,
        });
        return plan;
      }
      case 'reset':
        this.state.planned = false;
        this.state.error = null;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): MissionPlannerState {
    return cloneState(this.state);
  }
}

export const MissionPlanner: SceneComponentDefinition<MissionPlannerState, Partial<MissionPlannerConfig>> = {
  name: 'MissionPlanner',
  mechanics: ['mission-planning'],
  description: 'Plans a chosen mission with target, optional delivery target and landing zone.',
  create: (env) => new MissionPlannerComponent(env),
};

// ── MissionRun ──────────────────────────────────────────────────────────

export type MissionStage = 'outbound' | 'working' | 'delivery' | 'return' | 'debrief' | 'done';

export const MISSION_STAGES: readonly MissionStage[] = ['outbound', 'working', 'delivery', 'return', 'debrief', 'done'];

export interface MissionObjectiveProgress {
  complete: boolean;
  cargoMin: { required: number; current: number; done: boolean };
  minerals: Record<string, { required: number; current: number; done: boolean }>;
}

export interface MissionRunState {
  missionId: string;
  target: string | null;
  deliveryTarget: string | null;
  stage: MissionStage;
  cargo: Record<string, number>;
  delivered: Record<string, number>;
  capacity: number;
  requirements: MissionRequirements;
  history: MissionStage[];
}

export interface MissionRunConfig {
  missionId: string;
  target: string | null;
  deliveryTarget: string | null;
  stage: MissionStage;
  cargoCapacity: number;
  requirements: MissionRequirements;
  cargo: Record<string, number>;
  delivered: Record<string, number>;
}

function totalCargo(cargo: Record<string, number>): number {
  return Object.values(cargo).reduce((sum, amount) => sum + amount, 0);
}

class MissionRunComponent implements SceneComponent<MissionRunState> {
  readonly name = 'MissionRun';
  readonly state: MissionRunState;

  constructor(env: SceneComponentEnvironment<Partial<MissionRunConfig>>) {
    const startStage = env.config.stage ?? 'outbound';
    this.state = {
      missionId: env.config.missionId ?? 'free-mining',
      target: env.config.target ?? null,
      deliveryTarget: env.config.deliveryTarget ?? null,
      stage: startStage,
      cargo: { ...(env.config.cargo ?? {}) },
      delivered: { ...(env.config.delivered ?? {}) },
      capacity: env.config.cargoCapacity ?? 4,
      requirements: cloneState(env.config.requirements ?? {}),
      history: [startStage],
    };
  }

  objective(): MissionObjectiveProgress {
    const state = this.state;
    const req = state.requirements;
    // A delivery mission counts only cargo unloaded at the destination; a
    // single-stop mission counts everything mined or carried.
    const count = (resource?: string): number => {
      if (state.deliveryTarget) {
        return resource
          ? state.delivered[resource] ?? 0
          : Object.values(state.delivered).reduce((sum, amount) => sum + amount, 0);
      }
      return resource
        ? (state.cargo[resource] ?? 0) + (state.delivered[resource] ?? 0)
        : totalCargo(state.cargo) + totalCargo(state.delivered);
    };
    const requiredCargo = req.cargoMin ?? 0;
    const cargoCurrent = count();
    const minerals: MissionObjectiveProgress['minerals'] = {};
    for (const [resource, required] of Object.entries(req.minerals ?? {})) {
      const current = count(resource);
      minerals[resource] = { required, current, done: current >= required };
    }
    const cargoMin = { required: requiredCargo, current: cargoCurrent, done: cargoCurrent >= requiredCargo };
    const complete = cargoMin.done && Object.values(minerals).every((entry) => entry.done);
    return { complete, cargoMin, minerals };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as {
      resource?: string; qty?: number; stage?: MissionStage; all?: boolean;
    };
    switch (name) {
      case 'load':
      case 'loadCargo': {
        if (!data.resource || !data.qty || !Number.isFinite(data.qty) || data.qty <= 0) return 0;
        const free = Math.max(0, state.capacity - totalCargo(state.cargo));
        const amount = Math.min(free, data.qty);
        if (amount <= 0) return 0;
        state.cargo[data.resource] = (state.cargo[data.resource] ?? 0) + amount;
        return amount;
      }
      case 'unload':
      case 'unloadCargo': {
        const resources = data.resource ? [data.resource] : Object.keys(state.cargo);
        let moved = 0;
        for (const resource of resources) {
          const held = state.cargo[resource] ?? 0;
          if (held <= 0) continue;
          const amount = data.all || data.qty === undefined ? held : Math.min(held, Math.max(0, data.qty));
          if (amount <= 0) continue;
          state.cargo[resource] = held - amount;
          state.delivered[resource] = (state.delivered[resource] ?? 0) + amount;
          if (state.cargo[resource] === 0) delete state.cargo[resource];
          moved += amount;
        }
        return moved;
      }
      case 'advance': {
        const target = data.stage;
        if (!target || !MISSION_STAGES.includes(target)) return false;
        const currentIndex = MISSION_STAGES.indexOf(state.stage);
        const nextIndex = MISSION_STAGES.indexOf(target);
        if (nextIndex < currentIndex) return false;
        if (nextIndex !== currentIndex) {
          state.stage = target;
          state.history.push(target);
        }
        return true;
      }
      case 'objective':
        return this.objective();
      case 'setRequirements': {
        const requirements = (payload as { requirements?: MissionRequirements })?.requirements;
        if (!requirements) return false;
        state.requirements = cloneState(requirements);
        return true;
      }
      case 'configure': {
        const data = payload as {
          missionId?: string; target?: string | null; deliveryTarget?: string | null;
          requirements?: MissionRequirements; cargoCapacity?: number;
        };
        if (data.missionId) state.missionId = data.missionId;
        if ('target' in data) state.target = data.target ?? null;
        if ('deliveryTarget' in data) state.deliveryTarget = data.deliveryTarget ?? null;
        if (data.requirements) state.requirements = cloneState(data.requirements);
        if (typeof data.cargoCapacity === 'number' && Number.isFinite(data.cargoCapacity) && data.cargoCapacity >= 0) {
          state.capacity = data.cargoCapacity;
        }
        state.stage = 'outbound';
        state.history = ['outbound'];
        state.cargo = {};
        state.delivered = {};
        return cloneState({ missionId: state.missionId, target: state.target, deliveryTarget: state.deliveryTarget });
      }
      default:
        return undefined;
    }
  }

  snapshot(): MissionRunState {
    return cloneState(this.state);
  }
}

export const MissionRun: SceneComponentDefinition<MissionRunState, Partial<MissionRunConfig>> = {
  name: 'MissionRun',
  mechanics: ['mission-planning'],
  description: 'Active mission state: stage timeline, cargo hold, delivered cargo and objective progress.',
  create: (env) => new MissionRunComponent(env),
};

// ── MissionDebrief ──────────────────────────────────────────────────────

export interface MissionDebriefResult {
  id: string;
  missionId: string;
  completedAt: number;
  objectiveComplete: boolean;
  delivered: Record<string, number>;
  cargo: Record<string, number>;
  resources: Record<string, number>;
  credits: number;
  xp: number;
}

export interface MissionDebriefState {
  settled: boolean;
  calls: number;
  result: MissionDebriefResult | null;
}

export interface MissionDebriefConfig {
  payout: { credits?: number; xp?: number };
  resourceValues: Record<string, number>;
}

export interface MissionSettlementInput {
  missionId?: string;
  delivered?: Record<string, number>;
  cargo?: Record<string, number>;
  objectiveComplete?: boolean;
  payout?: { credits?: number; xp?: number };
  credits?: number;
  xp?: number;
  completedAt?: number;
  id?: string;
}

class MissionDebriefComponent implements SceneComponent<MissionDebriefState> {
  readonly name = 'MissionDebrief';
  readonly state: MissionDebriefState = { settled: false, calls: 0, result: null };
  private readonly runtime: SceneRuntimeLike;
  private readonly config: MissionDebriefConfig;

  constructor(env: SceneComponentEnvironment<Partial<MissionDebriefConfig>>) {
    this.runtime = env.runtime;
    this.config = {
      payout: { ...(env.config.payout ?? {}) },
      resourceValues: { ...(env.config.resourceValues ?? {}) },
    };
  }

  private settle(input: MissionSettlementInput): MissionDebriefResult | null {
    const run = this.runtime.find<MissionRunState>('MissionRun');
    const missionId = input.missionId ?? run?.state.missionId;
    if (!missionId) return null;
    if (this.state.settled && this.state.result) return this.state.result;
    const delivered = { ...(input.delivered ?? run?.state.delivered ?? {}) };
    const cargo = { ...(input.cargo ?? run?.state.cargo ?? {}) };
    const objectiveComplete = input.objectiveComplete ?? (run?.command?.('objective') as MissionObjectiveProgress | undefined)?.complete ?? false;
    const resources: Record<string, number> = {};
    for (const source of [delivered, cargo]) {
      for (const [resource, amount] of Object.entries(source)) {
        resources[resource] = (resources[resource] ?? 0) + amount;
      }
    }
    const cargoValue = Object.entries(resources).reduce(
      (sum, [resource, amount]) => sum + amount * (this.config.resourceValues[resource] ?? 1),
      0,
    );
    const payout = input.payout ?? this.config.payout;
    const credits = input.credits ?? (
      payout.credits !== undefined
        ? (objectiveComplete ? payout.credits : 0)
        : cargoValue
    );
    const xp = input.xp ?? (objectiveComplete ? payout.xp ?? 10 : 0);
    const completedAt = input.completedAt ?? this.runtime.time;
    const result: MissionDebriefResult = {
      id: input.id ?? `${missionId}:${completedAt}`,
      missionId,
      completedAt,
      objectiveComplete,
      delivered,
      cargo,
      resources,
      credits,
      xp,
    };
    this.state.settled = true;
    this.state.result = result;
    return result;
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as MissionSettlementInput;
    switch (name) {
      case 'settle': {
        this.state.calls += 1;
        const result = this.settle(data);
        if (!result) return null;
        return cloneState(result);
      }
      case 'result':
        return this.state.result ? cloneState(this.state.result) : null;
      case 'reset':
        this.state.settled = false;
        this.state.calls = 0;
        this.state.result = null;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): MissionDebriefState {
    return cloneState(this.state);
  }
}

export const MissionDebrief: SceneComponentDefinition<MissionDebriefState, Partial<MissionDebriefConfig>> = {
  name: 'MissionDebrief',
  mechanics: ['mission-planning', 'delivery', 'economy', 'progression'],
  description: 'Exactly-once mission settlement: payouts, xp, cargo value and result record.',
  create: (env) => new MissionDebriefComponent(env),
};

// ── MissionHistory ──────────────────────────────────────────────────────

export interface MissionRecord extends MissionDebriefResult {
  recordedAt: number;
}

export interface MissionHistoryState {
  records: MissionRecord[];
}

export interface MissionHistoryConfig {
  records: MissionRecord[];
  limit: number;
}

class MissionHistoryComponent implements SceneComponent<MissionHistoryState> {
  readonly name = 'MissionHistory';
  readonly state: MissionHistoryState;
  private readonly runtime: SceneRuntimeLike;
  private readonly limit: number;

  constructor(env: SceneComponentEnvironment<Partial<MissionHistoryConfig>>) {
    this.runtime = env.runtime;
    this.limit = env.config.limit ?? 50;
    this.state = { records: (env.config.records ?? []).map((record) => cloneState(record)) };
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as Partial<MissionRecord> & { limit?: number };
    switch (name) {
      case 'record': {
        const record = data as MissionRecord;
        if (!record.id || !record.missionId) return null;
        const existing = this.state.records.find((item) => item.id === record.id);
        if (existing) return cloneState(existing);
        const stored: MissionRecord = {
          id: record.id,
          missionId: record.missionId,
          completedAt: record.completedAt ?? this.runtime.time,
          recordedAt: this.runtime.time,
          objectiveComplete: Boolean(record.objectiveComplete),
          delivered: { ...(record.delivered ?? {}) },
          cargo: { ...(record.cargo ?? {}) },
          resources: { ...(record.resources ?? {}) },
          credits: record.credits ?? 0,
          xp: record.xp ?? 0,
        };
        this.state.records.push(stored);
        if (this.state.records.length > this.limit) {
          this.state.records.splice(0, this.state.records.length - this.limit);
        }
        return cloneState(stored);
      }
      case 'list': {
        const max = typeof data.limit === 'number' && data.limit >= 0 ? data.limit : this.state.records.length;
        return this.state.records
          .slice()
          .sort((a, b) => b.completedAt - a.completedAt)
          .slice(0, max)
          .map((record) => cloneState(record));
      }
      case 'get':
        return cloneState(this.state.records.find((item) => item.id === data.id) ?? null);
      case 'count':
        return this.state.records.length;
      case 'restore': {
        const records = (payload as { records?: MissionRecord[] })?.records;
        if (!Array.isArray(records)) return false;
        this.state.records = records.map((record) => cloneState(record));
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): MissionHistoryState {
    return cloneState(this.state);
  }
}

export const MissionHistory: SceneComponentDefinition<MissionHistoryState, Partial<MissionHistoryConfig>> = {
  name: 'MissionHistory',
  mechanics: ['records', 'mission-planning'],
  description: 'Append-only, idempotent mission history ledger shared by debrief and history scenes.',
  create: (env) => new MissionHistoryComponent(env),
};
