import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment, type SceneRuntimeLike } from './types.js';

// ── FlightProgress ──────────────────────────────────────────────────────

export type FlightProgressPhase = 'grounded' | 'departure' | 'cruise' | 'approach' | 'orbit';

export interface FlightProgressState {
  departureAt: number | null;
  arrivalAt: number | null;
  duration: number;
  now: number;
  progress: number;
  phase: FlightProgressPhase;
}

export interface FlightProgressConfig {
  duration: number;
  departureAt: number | null;
  arrivalAt: number | null;
}

class FlightProgressComponent implements SceneComponent<FlightProgressState> {
  readonly name = 'FlightProgress';
  readonly state: FlightProgressState;
  private readonly runtime: SceneRuntimeLike;
  private readonly autoClock: boolean;

  constructor(env: SceneComponentEnvironment<Partial<FlightProgressConfig> & { autoClock?: boolean }>) {
    this.runtime = env.runtime;
    this.autoClock = env.config.autoClock ?? true;
    const duration = Math.max(0.001, env.config.duration ?? 60);
    const departureAt = env.config.departureAt ?? null;
    this.state = {
      departureAt,
      arrivalAt: env.config.arrivalAt ?? (departureAt !== null ? departureAt + duration : null),
      duration,
      now: departureAt ?? 0,
      progress: 0,
      phase: departureAt === null ? 'grounded' : 'departure',
    };
  }

  private apply(progress: number): void {
    const clamped = Math.max(0, Math.min(1, progress));
    this.state.progress = clamped;
    if (this.state.departureAt === null) this.state.phase = 'grounded';
    else if (clamped < 0.12) this.state.phase = 'departure';
    else if (clamped < 0.86) this.state.phase = 'cruise';
    else if (clamped < 1) this.state.phase = 'approach';
    else this.state.phase = 'orbit';
  }

  private sync(now: number): void {
    const state = this.state;
    if (state.departureAt === null) {
      state.now = now;
      this.apply(0);
      return;
    }
    state.now = now;
    const duration = state.arrivalAt !== null ? state.arrivalAt - state.departureAt : state.duration;
    this.apply(duration <= 0 ? 1 : (now - state.departureAt) / duration);
  }

  update(_dt: number): void {
    if (this.autoClock && this.state.departureAt !== null) this.sync(this.runtime.time);
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { at?: number; duration?: number; now?: number; progress?: number };
    switch (name) {
      case 'depart': {
        const at = data.at ?? this.runtime.time;
        if (!Number.isFinite(at)) return false;
        if (typeof data.duration === 'number' && data.duration > 0) state.duration = data.duration;
        state.departureAt = at;
        state.arrivalAt = at + state.duration;
        state.now = at;
        this.apply(0);
        return { departureAt: state.departureAt, arrivalAt: state.arrivalAt };
      }
      case 'sync': {
        const now = data.now ?? this.runtime.time;
        this.sync(now);
        return { progress: state.progress, phase: state.phase, now: state.now };
      }
      case 'setProgress': {
        if (typeof data.progress !== 'number' || !Number.isFinite(data.progress)) return false;
        if (state.departureAt === null) state.departureAt = this.runtime.time;
        this.apply(data.progress);
        state.now = (state.departureAt ?? 0) + state.progress * state.duration;
        return { progress: state.progress, phase: state.phase };
      }
      case 'remaining':
        if (state.departureAt === null) return state.duration;
        if (state.arrivalAt !== null) return Math.max(0, state.arrivalAt - state.now);
        return state.duration * (1 - state.progress);
      case 'reset': {
        state.departureAt = null;
        state.arrivalAt = null;
        state.now = 0;
        this.apply(0);
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): FlightProgressState {
    return cloneState(this.state);
  }
}

export const FlightProgress: SceneComponentDefinition<FlightProgressState, Partial<FlightProgressConfig>> = {
  name: 'FlightProgress',
  mechanics: ['flight'],
  description: 'Persisted departure/arrival clock for host-paced transit, mapped to flight phases.',
  create: (env) => new FlightProgressComponent(env),
};

// ── LandingSequence ─────────────────────────────────────────────────────

export type LandingPhase = 'idle' | 'approach' | 'descent' | 'touchdown' | 'redocking' | 'complete';

export interface LandingSequenceState {
  phase: LandingPhase;
  mode: 'landing' | 'redocking';
  startedAt: number | null;
  duration: number;
  elapsed: number;
  paused: boolean;
  progress: number;
}

export interface LandingSequenceConfig {
  duration: number;
  mode: 'landing' | 'redocking';
  startAt: number | null;
  autoClock: boolean;
}

class LandingSequenceComponent implements SceneComponent<LandingSequenceState> {
  readonly name = 'LandingSequence';
  readonly state: LandingSequenceState;
  private readonly runtime: SceneRuntimeLike;
  private readonly autoClock: boolean;

  constructor(env: SceneComponentEnvironment<Partial<LandingSequenceConfig>>) {
    this.runtime = env.runtime;
    this.autoClock = env.config.autoClock ?? true;
    const duration = Math.max(0.1, env.config.duration ?? 8);
    const mode = env.config.mode ?? 'landing';
    const startedAt = env.config.startAt ?? null;
    this.state = {
      phase: startedAt === null ? 'idle' : 'approach',
      mode,
      startedAt,
      duration,
      elapsed: 0,
      paused: false,
      progress: 0,
    };
    if (startedAt !== null) this.sync(startedAt);
  }

  private apply(elapsed: number): void {
    const state = this.state;
    state.elapsed = Math.max(0, elapsed);
    state.progress = Math.min(1, state.elapsed / state.duration);
    if (state.startedAt === null) state.phase = 'idle';
    else if (state.progress < 0.25) state.phase = 'approach';
    else if (state.progress < 0.7) state.phase = 'descent';
    else if (state.progress < 0.92) state.phase = 'touchdown';
    else if (state.progress < 1) state.phase = state.mode === 'redocking' ? 'redocking' : 'touchdown';
    else state.phase = 'complete';
  }

  private sync(now: number): void {
    const state = this.state;
    if (state.startedAt === null) {
      this.apply(0);
      return;
    }
    this.apply(state.paused ? state.elapsed : now - state.startedAt);
  }

  update(dt: number): void {
    const state = this.state;
    if (state.startedAt === null || state.paused) return;
    if (this.autoClock) this.apply(this.runtime.time - state.startedAt);
    else this.apply(state.elapsed + dt);
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { at?: number; now?: number; duration?: number };
    switch (name) {
      case 'start': {
        const at = data.at ?? this.runtime.time;
        if (!Number.isFinite(at)) return false;
        if (typeof data.duration === 'number' && data.duration > 0) state.duration = data.duration;
        state.startedAt = at;
        state.elapsed = 0;
        state.paused = false;
        this.apply(0);
        return true;
      }
      case 'sync': {
        const now = data.now ?? this.runtime.time;
        this.sync(now);
        return { progress: state.progress, phase: state.phase };
      }
      case 'pause':
        if (state.startedAt === null) return false;
        state.paused = true;
        return true;
      case 'resume':
        if (state.startedAt === null) return false;
        // Shift the start so the paused elapsed time is preserved.
        state.startedAt = this.runtime.time - state.elapsed;
        state.paused = false;
        return true;
      case 'complete':
        if (state.startedAt === null) return false;
        state.paused = false;
        this.apply(state.duration);
        return true;
      case 'reset':
        state.startedAt = null;
        state.paused = false;
        this.apply(0);
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): LandingSequenceState {
    return cloneState(this.state);
  }
}

export const LandingSequence: SceneComponentDefinition<LandingSequenceState, Partial<LandingSequenceConfig>> = {
  name: 'LandingSequence',
  mechanics: ['landing'],
  description: 'Timestamp-based descent or redocking sequence with pause, resume and completion.',
  create: (env) => new LandingSequenceComponent(env),
};
