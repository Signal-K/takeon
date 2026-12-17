import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment, type SceneRuntimeLike } from './types.js';

// ── EconomyMarket ───────────────────────────────────────────────────────

export interface EconomyTransaction {
  kind: 'sale' | 'purchase';
  label: string;
  amount: number;
  at: number;
}

export interface EconomyMarketState {
  credits: number;
  prices: Record<string, number>;
  history: EconomyTransaction[];
}

export interface EconomyMarketConfig {
  credits: number;
  prices: Record<string, number>;
}

class EconomyMarketComponent implements SceneComponent<EconomyMarketState> {
  readonly name = 'EconomyMarket';
  readonly state: EconomyMarketState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<EconomyMarketConfig>>) {
    this.runtime = env.runtime;
    this.state = {
      credits: env.config.credits ?? 0,
      prices: { iron: 10, carbon: 8, water: 12, crystal: 30, ...(env.config.prices ?? {}) },
      history: [],
    };
  }

  priceOf(resource: string): number {
    return this.state.prices[resource] ?? 5;
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { resource?: string; qty?: number; cost?: number; label?: string };
    switch (name) {
      case 'price':
        return data.resource ? this.priceOf(data.resource) : state.prices;
      case 'setPrice': {
        if (!data.resource || typeof data.qty !== 'number' || !Number.isFinite(data.qty) || data.qty < 0) return false;
        state.prices[data.resource] = data.qty;
        return true;
      }
      case 'quote': {
        if (!data.resource) return 0;
        return this.priceOf(data.resource) * Math.max(0, data.qty ?? 0);
      }
      case 'sell': {
        if (!data.resource || !data.qty || !Number.isFinite(data.qty) || data.qty <= 0) return 0;
        const earned = Math.round(this.priceOf(data.resource) * data.qty);
        state.credits += earned;
        state.history.push({ kind: 'sale', label: `${data.qty} ${data.resource}`, amount: earned, at: this.runtime.time });
        return earned;
      }
      case 'buy': {
        const cost = data.cost ?? 0;
        if (!Number.isFinite(cost) || cost < 0) return false;
        if (state.credits < cost) return false;
        state.credits -= cost;
        state.history.push({ kind: 'purchase', label: data.label ?? 'purchase', amount: -cost, at: this.runtime.time });
        return true;
      }
      case 'grant': {
        const amount = (payload as { amount?: number })?.amount ?? 0;
        if (!Number.isFinite(amount) || amount < 0) return false;
        state.credits += amount;
        return state.credits;
      }
      default:
        return undefined;
    }
  }

  snapshot(): EconomyMarketState {
    return cloneState(this.state);
  }
}

export const EconomyMarket: SceneComponentDefinition<EconomyMarketState, Partial<EconomyMarketConfig>> = {
  name: 'EconomyMarket',
  mechanics: ['economy', 'rocket-assembly'],
  description: 'Credits, resource prices, quotes and a transaction history for sales and purchases.',
  create: (env) => new EconomyMarketComponent(env),
};

// ── ProgressionTrack ────────────────────────────────────────────────────

export interface ProgressionState {
  xp: number;
  level: number;
  xpPerLevel: number;
  unlocks: string[];
}

export interface ProgressionConfig {
  xp: number;
  xpPerLevel: number;
  unlocks: string[];
}

class ProgressionComponent implements SceneComponent<ProgressionState> {
  readonly name = 'ProgressionTrack';
  readonly state: ProgressionState;

  constructor(env: SceneComponentEnvironment<Partial<ProgressionConfig>>) {
    const xpPerLevel = Math.max(1, env.config.xpPerLevel ?? 100);
    const xp = Math.max(0, env.config.xp ?? 0);
    this.state = {
      xp,
      xpPerLevel,
      level: Math.floor(xp / xpPerLevel) + 1,
      unlocks: [...(env.config.unlocks ?? [])],
    };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { amount?: number; id?: string };
    switch (name) {
      case 'award': {
        const amount = data.amount ?? 0;
        if (!Number.isFinite(amount) || amount <= 0) return { xp: state.xp, level: state.level, levelsGained: 0 };
        const previous = state.level;
        state.xp += amount;
        state.level = Math.floor(state.xp / state.xpPerLevel) + 1;
        return { xp: state.xp, level: state.level, levelsGained: state.level - previous };
      }
      case 'unlock': {
        if (!data.id) return false;
        if (!state.unlocks.includes(data.id)) state.unlocks.push(data.id);
        return true;
      }
      case 'has':
        return Boolean(data.id && state.unlocks.includes(data.id));
      case 'progress':
        return {
          level: state.level,
          xp: state.xp,
          intoLevel: state.xp % state.xpPerLevel,
          needed: state.xpPerLevel,
        };
      default:
        return undefined;
    }
  }

  snapshot(): ProgressionState {
    return cloneState(this.state);
  }
}

export const ProgressionTrack: SceneComponentDefinition<ProgressionState, Partial<ProgressionConfig>> = {
  name: 'ProgressionTrack',
  mechanics: ['progression'],
  description: 'Research XP, levels and blueprints/unlocks awarded by completed operations.',
  create: (env) => new ProgressionComponent(env),
};

// ── TrainingCoach ───────────────────────────────────────────────────────

export interface TrainingStep {
  id: string;
  label: string;
  done: boolean;
}

export interface TrainingCoachState {
  steps: TrainingStep[];
  activeIndex: number;
  skipped: boolean;
}

export interface TrainingCoachConfig {
  steps: (string | { id: string; label?: string })[];
}

class TrainingCoachComponent implements SceneComponent<TrainingCoachState> {
  readonly name = 'TrainingCoach';
  readonly state: TrainingCoachState;

  constructor(env: SceneComponentEnvironment<Partial<TrainingCoachConfig>>) {
    const raw = env.config.steps ?? ['open-missions', 'choose-flight', 'launch'];
    this.state = {
      steps: raw.map((step, index) => typeof step === 'string'
        ? { id: step, label: step, done: false }
        : { id: step.id, label: step.label ?? step.id, done: false }),
      activeIndex: 0,
      skipped: false,
    };
    if (raw.length === 0) this.state.activeIndex = -1;
  }

  private next(): void {
    this.state.activeIndex = this.state.steps.findIndex((step) => !step.done);
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { id?: string };
    switch (name) {
      case 'complete': {
        const index = data.id ? state.steps.findIndex((step) => step.id === data.id) : state.activeIndex;
        if (index < 0 || index >= state.steps.length) return this.command('progress');
        state.steps[index]!.done = true;
        this.next();
        return this.command('progress');
      }
      case 'skip':
        state.skipped = true;
        return true;
      case 'reset':
        for (const step of state.steps) step.done = false;
        state.skipped = false;
        state.activeIndex = state.steps.length ? 0 : -1;
        return true;
      case 'progress':
        return {
          done: state.steps.filter((step) => step.done).length,
          total: state.steps.length,
          complete: state.steps.every((step) => step.done),
          active: state.activeIndex >= 0 ? state.steps[state.activeIndex] ?? null : null,
          skipped: state.skipped,
        };
      default:
        return undefined;
    }
  }

  snapshot(): TrainingCoachState {
    return cloneState(this.state);
  }
}

export const TrainingCoach: SceneComponentDefinition<TrainingCoachState, Partial<TrainingCoachConfig>> = {
  name: 'TrainingCoach',
  mechanics: ['training'],
  description: 'Optional replayable training steps; never gates Free Ops or mission eligibility.',
  create: (env) => new TrainingCoachComponent(env),
};
