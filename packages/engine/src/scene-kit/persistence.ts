import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment, type SceneRuntimeLike } from './types.js';

// ── PersistenceOutbox ───────────────────────────────────────────────────

export interface OutboxEntry {
  id: string;
  kind: string;
  payload: unknown;
  at: number;
}

export interface PersistenceOutboxState {
  version: number;
  value: unknown;
  outbox: OutboxEntry[];
  nextId: number;
  key: string | null;
}

export interface PersistenceOutboxConfig {
  key: string | null;
  value: unknown;
  version: number;
}

class PersistenceOutboxComponent implements SceneComponent<PersistenceOutboxState> {
  readonly name = 'PersistenceOutbox';
  readonly state: PersistenceOutboxState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<PersistenceOutboxConfig>>) {
    this.runtime = env.runtime;
    this.state = {
      version: env.config.version ?? 1,
      value: cloneState(env.config.value ?? null),
      outbox: [],
      nextId: 1,
      key: env.config.key ?? null,
    };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as {
      value?: unknown; kind?: string; payload?: unknown; id?: string;
      send?: (entry: OutboxEntry) => boolean | void;
      snapshot?: Partial<PersistenceOutboxState>;
    };
    switch (name) {
      case 'save':
        state.value = cloneState(data.value ?? null);
        state.version += 1;
        return { version: state.version, key: state.key };
      case 'load':
        return cloneState(state.value);
      case 'enqueue': {
        if (!data.kind) return null;
        const entry: OutboxEntry = {
          id: `out-${state.nextId++}`,
          kind: data.kind,
          payload: cloneState(data.payload ?? null),
          at: this.runtime.time,
        };
        state.outbox.push(entry);
        return cloneState(entry);
      }
      case 'flush': {
        if (typeof data.send !== 'function') return false;
        const sent: string[] = [];
        const left: OutboxEntry[] = [];
        for (const entry of state.outbox) {
          let ok = true;
          try {
            ok = data.send(cloneState(entry)) !== false;
          } catch {
            ok = false;
          }
          if (ok) sent.push(entry.id);
          else left.push(entry);
        }
        state.outbox = left;
        return { sent, remaining: left.length };
      }
      case 'pending':
        return cloneState(state.outbox);
      case 'restore': {
        const snapshot = data.snapshot;
        if (!snapshot) return false;
        if (typeof snapshot.version === 'number') state.version = snapshot.version;
        if ('value' in snapshot) state.value = cloneState(snapshot.value);
        if (Array.isArray(snapshot.outbox)) state.outbox = cloneState(snapshot.outbox);
        if (typeof snapshot.nextId === 'number') state.nextId = snapshot.nextId;
        if (snapshot.key !== undefined) state.key = snapshot.key;
        return true;
      }
      default:
        return undefined;
    }
  }

  snapshot(): PersistenceOutboxState {
    return cloneState(this.state);
  }
}

export const PersistenceOutbox: SceneComponentDefinition<PersistenceOutboxState, Partial<PersistenceOutboxConfig>> = {
  name: 'PersistenceOutbox',
  mechanics: ['persistence'],
  description: 'Offline-first save value plus a durable outbox that flushes idempotently to any sender.',
  create: (env) => new PersistenceOutboxComponent(env),
};
