import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment } from './types.js';

// ── Delivery ────────────────────────────────────────────────────────────

export type DeliveryStage = 'idle' | 'unloading' | 'ready' | 'returning' | 'home';

export interface DeliveryState {
  stage: DeliveryStage;
  cargo: Record<string, number>;
  unloaded: Record<string, number>;
  unloadElapsed: number;
  unloadSeconds: number;
  settled: boolean;
  settlement: Record<string, number> | null;
}

export interface DeliveryConfig {
  cargo: Record<string, number>;
  unloadSeconds: number;
  autoStart: boolean;
}

class DeliveryComponent implements SceneComponent<DeliveryState> {
  readonly name = 'Delivery';
  readonly state: DeliveryState;
  private initial: Record<string, number>;

  constructor(env: SceneComponentEnvironment<Partial<DeliveryConfig>>) {
    const cargo = { ...(env.config.cargo ?? {}) };
    const autoStart = env.config.autoStart ?? false;
    this.initial = cloneState(cargo);
    this.state = {
      stage: autoStart && Object.keys(cargo).length ? 'unloading' : 'idle',
      cargo: { ...cargo },
      unloaded: {},
      unloadElapsed: 0,
      unloadSeconds: Math.max(0, env.config.unloadSeconds ?? 3),
      settled: false,
      settlement: null,
    };
  }

  private applyUnload(fraction: number): void {
    const state = this.state;
    const t = Math.max(0, Math.min(1, fraction));
    const unloaded: Record<string, number> = {};
    const cargo: Record<string, number> = {};
    for (const [resource, amount] of Object.entries(this.initial)) {
      const moved = Math.round(amount * t * 1000) / 1000;
      if (moved > 0) unloaded[resource] = moved;
      const left = Math.round((amount - moved) * 1000) / 1000;
      if (left > 0) cargo[resource] = left;
    }
    state.unloaded = unloaded;
    state.cargo = cargo;
    if (t >= 1) {
      state.stage = 'ready';
      state.cargo = {};
      state.unloaded = cloneState(this.initial);
    }
  }

  update(dt: number): void {
    const state = this.state;
    if (state.stage !== 'unloading') return;
    state.unloadElapsed = Math.min(state.unloadSeconds, state.unloadElapsed + dt);
    const fraction = state.unloadSeconds <= 0 ? 1 : state.unloadElapsed / state.unloadSeconds;
    this.applyUnload(fraction);
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { cargo?: Record<string, number>; unloadSeconds?: number };
    switch (name) {
      case 'startUnload': {
        const cargo = cloneState(data.cargo ?? state.cargo);
        if (typeof data.unloadSeconds === 'number' && data.unloadSeconds >= 0) state.unloadSeconds = data.unloadSeconds;
        this.initial = cloneState(cargo);
        state.cargo = cloneState(cargo);
        state.unloaded = {};
        state.unloadElapsed = 0;
        state.settled = false;
        state.settlement = null;
        state.stage = 'unloading';
        return true;
      }
      case 'finishUnload':
      case 'unloadNow': {
        if (state.stage !== 'unloading') return false;
        state.unloadElapsed = state.unloadSeconds;
        this.applyUnload(1);
        return true;
      }
      case 'startReturn': {
        if (state.stage !== 'ready') return false;
        state.stage = 'returning';
        return true;
      }
      case 'arriveHome': {
        if (state.stage !== 'returning') return false;
        state.stage = 'home';
        return true;
      }
      case 'settle': {
        if (state.settled && state.settlement) return cloneState(state.settlement);
        if (state.stage !== 'ready' && state.stage !== 'returning' && state.stage !== 'home') return null;
        state.settled = true;
        state.settlement = cloneState(state.unloaded);
        return cloneState(state.settlement);
      }
      case 'reset': {
        state.stage = 'idle';
        state.cargo = {};
        state.unloaded = {};
        state.unloadElapsed = 0;
        state.settled = false;
        state.settlement = null;
        this.initial = {};
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): DeliveryState {
    return cloneState(this.state);
  }
}

export const Delivery: SceneComponentDefinition<DeliveryState, Partial<DeliveryConfig>> = {
  name: 'Delivery',
  mechanics: ['delivery'],
  description: 'Destination unloading with a persisted timer, return leg and exactly-once settlement.',
  create: (env) => new DeliveryComponent(env),
};

// ── HomeDelivery ────────────────────────────────────────────────────────

export interface HomeDeliveryAllocation {
  client: Record<string, number>;
  storage: Record<string, number>;
  exchange: Record<string, number>;
}

export interface HomeDeliveryState {
  capacity: number;
  used: number;
  silo: Record<string, number>;
  overflow: Record<string, number>;
  settled: boolean;
  calls: number;
  allocation: HomeDeliveryAllocation | null;
}

class HomeDeliveryComponent implements SceneComponent<HomeDeliveryState> {
  readonly name = 'HomeDelivery';
  readonly state: HomeDeliveryState;

  constructor(env: SceneComponentEnvironment<{ capacity?: number }>) {
    this.state = {
      capacity: Math.max(0, env.config.capacity ?? 40),
      used: 0,
      silo: {},
      overflow: {},
      settled: false,
      calls: 0,
      allocation: null,
    };
  }

  private settle(cargo: Record<string, number>, allocation: Partial<HomeDeliveryAllocation>): HomeDeliveryAllocation | null {
    const state = this.state;
    if (state.settled && state.allocation) return state.allocation;
    const client = { ...(allocation.client ?? {}) };
    const storage = { ...(allocation.storage ?? {}) };
    const exchange = { ...(allocation.exchange ?? {}) };
    const resources = new Set([...Object.keys(cargo), ...Object.keys(client), ...Object.keys(storage), ...Object.keys(exchange)]);
    for (const resource of resources) {
      const available = cargo[resource] ?? 0;
      const clientQty = client[resource] ?? 0;
      const storageQty = storage[resource] ?? 0;
      const exchangeQty = exchange[resource] ?? 0;
      if ([clientQty, storageQty, exchangeQty].some((value) => !Number.isFinite(value) || value < 0)) return null;
      if (Math.abs(clientQty + storageQty + exchangeQty - available) > 1e-9) return null;
      if (clientQty === 0) delete client[resource];
      if (storageQty === 0) delete storage[resource];
      if (exchangeQty === 0) delete exchange[resource];
    }
    const silo = { ...state.silo };
    const overflow = { ...state.overflow };
    let used = state.used;
    for (const [resource, amount] of Object.entries(storage)) {
      const room = Math.max(0, state.capacity - used);
      const inSilo = Math.min(room, amount);
      const spilled = amount - inSilo;
      if (inSilo > 0) {
        silo[resource] = (silo[resource] ?? 0) + inSilo;
        used += inSilo;
      }
      if (spilled > 0) overflow[resource] = (overflow[resource] ?? 0) + spilled;
    }
    const result: HomeDeliveryAllocation = { client, storage, exchange };
    state.silo = silo;
    state.overflow = overflow;
    state.used = used;
    state.settled = true;
    state.allocation = result;
    return result;
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as {
      cargo?: Record<string, number>;
      allocation?: Partial<HomeDeliveryAllocation>;
      client?: Record<string, number>;
      storage?: Record<string, number>;
      exchange?: Record<string, number>;
    };
    switch (name) {
      case 'settle': {
        this.state.calls += 1;
        const allocation = data.allocation ?? { client: data.client, storage: data.storage, exchange: data.exchange };
        const result = this.settle(data.cargo ?? {}, allocation);
        return result ? cloneState(result) : null;
      }
      case 'contents':
        return {
          capacity: this.state.capacity,
          used: this.state.used,
          free: Math.max(0, this.state.capacity - this.state.used),
          silo: cloneState(this.state.silo),
          overflow: cloneState(this.state.overflow),
        };
      case 'reset':
        this.state.used = 0;
        this.state.silo = {};
        this.state.overflow = {};
        this.state.settled = false;
        this.state.calls = 0;
        this.state.allocation = null;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): HomeDeliveryState {
    return cloneState(this.state);
  }
}

export const HomeDelivery: SceneComponentDefinition<HomeDeliveryState, { capacity?: number }> = {
  name: 'HomeDelivery',
  mechanics: ['delivery', 'construction'],
  description: 'Home cargo allocation into client/exchange/silo and overflow, settled exactly once.',
  create: (env) => new HomeDeliveryComponent(env),
};
