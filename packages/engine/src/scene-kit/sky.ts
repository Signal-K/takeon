import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment, type SceneRuntimeLike } from './types.js';

// ── SkyCalendar ─────────────────────────────────────────────────────────

export interface SkyEventDef {
  id: string;
  kind: 'planet' | 'meteor' | 'orionids' | 'comet' | string;
  label?: string;
  /** Start time in scene seconds. */
  start: number;
  /** Optional end; open-ended when omitted. */
  end?: number;
  /** Fragments awarded by one catch when the event is catchable. */
  fragments?: number;
}

export interface SkyCatch {
  id: string;
  eventId: string;
  at: number;
  fragments: number;
}

export interface SkyCalendarState {
  time: number;
  events: SkyEventDef[];
  catches: SkyCatch[];
  fragments: Record<string, number>;
}

export interface SkyCalendarConfig {
  time: number;
  events: SkyEventDef[];
  catches: SkyCatch[];
  fragments: Record<string, number>;
}

class SkyCalendarComponent implements SceneComponent<SkyCalendarState> {
  readonly name = 'SkyCalendar';
  readonly state: SkyCalendarState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<SkyCalendarConfig>>) {
    this.runtime = env.runtime;
    this.state = {
      time: env.config.time ?? 0,
      events: (env.config.events ?? []).map((event) => cloneState(event)),
      catches: (env.config.catches ?? []).map((item) => cloneState(item)),
      fragments: { ...(env.config.fragments ?? {}) },
    };
  }

  private visibleAt(at: number): SkyEventDef[] {
    return this.state.events.filter((event) => at >= event.start && (event.end === undefined || at <= event.end));
  }

  update(dt: number): void {
    this.state.time += dt;
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as {
      at?: number; time?: number; eventId?: string; fragments?: number; id?: string;
      event?: SkyEventDef; events?: SkyEventDef[];
    };
    switch (name) {
      case 'visible': {
        const at = data.at ?? state.time;
        return cloneState(this.visibleAt(at));
      }
      case 'setTime':
        if (typeof data.time !== 'number' || !Number.isFinite(data.time) || data.time < 0) return false;
        state.time = data.time;
        return true;
      case 'catch': {
        if (!data.eventId) return null;
        const event = state.events.find((item) => item.id === data.eventId);
        if (!event) return null;
        const at = data.at ?? state.time;
        if (at < event.start || (event.end !== undefined && at > event.end)) return null;
        const fragments = data.fragments ?? event.fragments ?? 1;
        if (!Number.isFinite(fragments) || fragments < 0) return null;
        const record: SkyCatch = {
          id: data.id ?? `${event.id}:${state.catches.length}`,
          eventId: event.id,
          at,
          fragments,
        };
        state.catches.push(record);
        state.fragments[event.id] = (state.fragments[event.id] ?? 0) + fragments;
        return cloneState(record);
      }
      case 'ledger':
        return {
          catches: cloneState(state.catches),
          fragments: { ...state.fragments },
          total: Object.values(state.fragments).reduce((sum, amount) => sum + amount, 0),
        };
      case 'upsertEvent': {
        const event = data.event;
        if (!event?.id || typeof event.start !== 'number') return false;
        const index = state.events.findIndex((item) => item.id === event.id);
        if (index >= 0) state.events[index] = cloneState(event);
        else state.events.push(cloneState(event));
        return true;
      }
      case 'setEvents': {
        if (!Array.isArray(data.events)) return false;
        state.events = data.events.map((event) => cloneState(event));
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): SkyCalendarState {
    return cloneState(this.state);
  }
}

export const SkyCalendar: SceneComponentDefinition<SkyCalendarState, Partial<SkyCalendarConfig>> = {
  name: 'SkyCalendar',
  mechanics: ['sky-events'],
  description: 'Sky events visible at a time plus an Orionids catch and fragment ledger.',
  create: (env) => new SkyCalendarComponent(env),
};
