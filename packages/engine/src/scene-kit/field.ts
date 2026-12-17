import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment } from './types.js';

// ── LaserMining ─────────────────────────────────────────────────────────

export interface LaserMiningState {
  charges: number;
  maxCharges: number;
  recharge: number;
  chargeSeconds: number;
  range: number;
  cargo: Record<string, number>;
  capacity: number;
  lastHit: string | null;
}

export interface LaserMiningConfig {
  charges: number;
  maxCharges: number;
  chargeSeconds: number;
  range: number;
  capacity: number;
  cargo: Record<string, number>;
}

function cargoUsed(cargo: Record<string, number>): number {
  return Object.values(cargo).reduce((sum, amount) => sum + amount, 0);
}

class LaserMiningComponent implements SceneComponent<LaserMiningState> {
  readonly name = 'LaserMining';
  readonly state: LaserMiningState;

  constructor(env: SceneComponentEnvironment<Partial<LaserMiningConfig>>) {
    const maxCharges = Math.max(1, env.config.maxCharges ?? 3);
    this.state = {
      charges: Math.max(0, Math.min(maxCharges, env.config.charges ?? maxCharges)),
      maxCharges,
      recharge: 0,
      chargeSeconds: Math.max(0.05, env.config.chargeSeconds ?? 2),
      range: Math.max(0, env.config.range ?? 12),
      cargo: { ...(env.config.cargo ?? {}) },
      capacity: Math.max(0, env.config.capacity ?? 6),
      lastHit: null,
    };
  }

  update(dt: number): void {
    const state = this.state;
    if (state.charges >= state.maxCharges) {
      state.recharge = 0;
      return;
    }
    state.recharge += dt;
    while (state.recharge >= state.chargeSeconds && state.charges < state.maxCharges) {
      state.recharge -= state.chargeSeconds;
      state.charges += 1;
    }
    if (state.charges >= state.maxCharges) state.recharge = 0;
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { resource?: string; qty?: number; distance?: number };
    switch (name) {
      case 'fire': {
        if (!data.resource || state.charges <= 0) return 0;
        if (typeof data.distance === 'number' && (data.distance < 0 || data.distance > state.range)) return 0;
        const qty = data.qty ?? 1;
        if (!Number.isFinite(qty) || qty <= 0) return 0;
        const free = state.capacity - cargoUsed(state.cargo);
        const cut = Math.min(qty, free);
        if (cut <= 0) return 0;
        state.charges -= 1;
        state.cargo[data.resource] = (state.cargo[data.resource] ?? 0) + cut;
        state.lastHit = data.resource;
        return cut;
      }
      case 'reload':
        state.charges = state.maxCharges;
        state.recharge = 0;
        return true;
      case 'unload': {
        const cargo = cloneState(state.cargo);
        state.cargo = {};
        state.lastHit = null;
        return cargo;
      }
      case 'freeSpace':
        return Math.max(0, state.capacity - cargoUsed(state.cargo));
      default:
        return undefined;
    }
  }

  snapshot(): LaserMiningState {
    return cloneState(this.state);
  }
}

export const LaserMining: SceneComponentDefinition<LaserMiningState, Partial<LaserMiningConfig>> = {
  name: 'LaserMining',
  mechanics: ['laser-mining'],
  description: 'Ship laser charges, recharge, range and ore cargo hold shared by mining and timed events.',
  create: (env) => new LaserMiningComponent(env),
};

// ── TimedCapture ────────────────────────────────────────────────────────

export interface TimedCaptureState {
  targetId: string;
  kind: 'asteroid' | 'comet';
  windowStartsAt: number;
  windowEndsAt: number;
  now: number;
  active: boolean;
  scanned: boolean;
  scanProgress: number;
  scanSeconds: number;
  scanning: boolean;
  hits: number;
  collected: number;
}

export interface TimedCaptureConfig {
  targetId: string;
  kind: 'asteroid' | 'comet';
  startsAt: number;
  windowSeconds: number;
  scanSeconds: number;
  minScanSeconds: number;
}

class TimedCaptureComponent implements SceneComponent<TimedCaptureState> {
  readonly name = 'TimedCapture';
  readonly state: TimedCaptureState;

  constructor(env: SceneComponentEnvironment<Partial<TimedCaptureConfig>>) {
    const config = env.config;
    const startsAt = config.startsAt ?? 0;
    const windowSeconds = Math.max(0.1, config.windowSeconds ?? 60);
    const now = env.runtime.time;
    this.state = {
      targetId: config.targetId ?? 'timed-target',
      kind: config.kind ?? 'asteroid',
      windowStartsAt: startsAt,
      windowEndsAt: startsAt + windowSeconds,
      now,
      active: now >= startsAt && now <= startsAt + windowSeconds,
      scanned: false,
      scanProgress: 0,
      scanSeconds: Math.max(0.1, config.scanSeconds ?? 2),
      scanning: false,
      hits: 0,
      collected: 0,
    };
  }

  private sync(now: number): void {
    const state = this.state;
    state.now = now;
    state.active = now >= state.windowStartsAt && now <= state.windowEndsAt;
    if (!state.active) state.scanning = false;
  }

  update(dt: number): void {
    const state = this.state;
    this.sync(state.now + dt);
    if (state.scanning && state.active && !state.scanned) {
      state.scanProgress = Math.min(1, state.scanProgress + dt / state.scanSeconds);
      if (state.scanProgress >= 1) {
        state.scanned = true;
        state.scanning = false;
      }
    }
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { now?: number; qty?: number };
    switch (name) {
      case 'sync': {
        this.sync(data.now ?? state.now);
        return cloneState(state);
      }
      case 'scan': {
        this.sync(data.now ?? state.now);
        if (!state.active || state.scanned) return false;
        state.scanning = true;
        return true;
      }
      case 'capture': {
        this.sync(data.now ?? state.now);
        if (!state.active || !state.scanned) return null;
        const qty = data.qty ?? 1;
        if (!Number.isFinite(qty) || qty <= 0) return null;
        state.hits += 1;
        state.collected += qty;
        return { targetId: state.targetId, hits: state.hits, collected: state.collected, at: state.now };
      }
      case 'status':
        return cloneState(state);
      case 'reset': {
        state.scanned = false;
        state.scanProgress = 0;
        state.scanning = false;
        state.hits = 0;
        state.collected = 0;
        this.sync(state.now);
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): TimedCaptureState {
    return cloneState(this.state);
  }
}

export const TimedCapture: SceneComponentDefinition<TimedCaptureState, Partial<TimedCaptureConfig>> = {
  name: 'TimedCapture',
  mechanics: ['mission-planning', 'instruments', 'laser-mining'],
  description: 'Timed asteroid/comet window: active check, scan progress and capture tally.',
  create: (env) => new TimedCaptureComponent(env),
};
