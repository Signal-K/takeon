import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment, type SceneRuntimeLike } from './types.js';

// ── InstrumentFeed ──────────────────────────────────────────────────────

export interface InstrumentScan {
  id: string;
  bodyId: string;
  kind: string;
  title: string;
  at: number;
  data: Record<string, unknown>;
}

export interface InstrumentFeedState {
  entries: InstrumentScan[];
  activeId: string | null;
}

export interface InstrumentFeedConfig {
  entries: InstrumentScan[];
  activeId: string | null;
}

class InstrumentFeedComponent implements SceneComponent<InstrumentFeedState> {
  readonly name = 'InstrumentFeed';
  readonly state: InstrumentFeedState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<InstrumentFeedConfig>>) {
    this.runtime = env.runtime;
    this.state = {
      entries: (env.config.entries ?? []).map((entry) => cloneState(entry)),
      activeId: env.config.activeId ?? null,
    };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as Partial<InstrumentScan> & { id?: string };
    switch (name) {
      case 'record': {
        if (!data.bodyId) return null;
        const id = data.id ?? `${data.bodyId}:${state.entries.length}`;
        const existing = state.entries.find((entry) => entry.id === id);
        if (existing) return cloneState(existing);
        const entry: InstrumentScan = {
          id,
          bodyId: data.bodyId,
          kind: data.kind ?? 'survey',
          title: data.title ?? data.bodyId,
          at: data.at ?? this.runtime.time,
          data: cloneState(data.data ?? {}),
        };
        state.entries.push(entry);
        state.activeId = entry.id;
        return cloneState(entry);
      }
      case 'select': {
        const entry = state.entries.find((item) => item.id === data.id);
        if (!entry) return false;
        state.activeId = entry.id;
        return true;
      }
      case 'active':
        return cloneState(state.entries.find((entry) => entry.id === state.activeId) ?? null);
      case 'latest':
        return cloneState(state.entries[state.entries.length - 1] ?? null);
      case 'list':
        return cloneState(state.entries);
      default:
        return undefined;
    }
  }

  snapshot(): InstrumentFeedState {
    return cloneState(this.state);
  }
}

export const InstrumentFeed: SceneComponentDefinition<InstrumentFeedState, Partial<InstrumentFeedConfig>> = {
  name: 'InstrumentFeed',
  mechanics: ['instruments'],
  description: 'Survey scan feed: record readings, select an active scan and read the latest.',
  create: (env) => new InstrumentFeedComponent(env),
};

// ── ClassificationReview (TESS, asteroids, Saturn storms) ───────────────

export interface ReviewSubject {
  id: string;
  label?: string;
  kind?: string;
  data?: Record<string, unknown>;
}

export interface ClassificationReviewState {
  mechanic: string;
  subjects: ReviewSubject[];
  verdicts: Record<string, string>;
  required: number;
  completedAt: number | null;
}

export interface ClassificationReviewConfig {
  subjects: ReviewSubject[];
  required: number;
  verdicts: Record<string, string>;
}

class ClassificationReviewComponent implements SceneComponent<ClassificationReviewState> {
  readonly name: string;
  readonly state: ClassificationReviewState;
  private readonly runtime: SceneRuntimeLike;

  constructor(
    name: string,
    mechanic: string,
    env: SceneComponentEnvironment<Partial<ClassificationReviewConfig>>,
  ) {
    this.name = name;
    this.runtime = env.runtime;
    this.state = {
      mechanic,
      subjects: (env.config.subjects ?? []).map((subject) => cloneState(subject)),
      verdicts: { ...(env.config.verdicts ?? {}) },
      required: Math.max(1, env.config.required ?? (env.config.subjects?.length ?? 1)),
      completedAt: null,
    };
  }

  progress(): { classified: number; total: number; required: number; complete: boolean; remaining: number } {
    const state = this.state;
    const classified = state.subjects.filter((subject) => Boolean(state.verdicts[subject.id])).length;
    return {
      classified,
      total: state.subjects.length,
      required: state.required,
      complete: classified >= state.required,
      remaining: Math.max(0, state.required - classified),
    };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { id?: string; verdict?: string; subjects?: ReviewSubject[] };
    switch (name) {
      case 'classify': {
        if (!data.id || !data.verdict) return null;
        const subject = state.subjects.find((item) => item.id === data.id);
        if (!subject) return null;
        state.verdicts[subject.id] = String(data.verdict);
        const progress = this.progress();
        if (progress.complete && state.completedAt === null) state.completedAt = this.runtime.time;
        return { subjectId: subject.id, verdict: state.verdicts[subject.id], ...progress };
      }
      case 'verdict':
        return data.id ? state.verdicts[data.id] ?? null : cloneState(state.verdicts);
      case 'progress':
        return this.progress();
      case 'subjects':
        return state.subjects.map((subject) => ({
          ...cloneState(subject),
          verdict: state.verdicts[subject.id] ?? null,
        }));
      case 'setSubjects': {
        if (!Array.isArray(data.subjects)) return false;
        state.subjects = data.subjects.map((subject) => cloneState(subject));
        state.required = Math.max(1, Math.min(state.required, state.subjects.length || 1));
        return true;
      }
      case 'reset':
        state.verdicts = {};
        state.completedAt = null;
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): ClassificationReviewState {
    return cloneState(this.state);
  }
}

function reviewDefinition(
  name: string,
  mechanic: string,
  description: string,
): SceneComponentDefinition<ClassificationReviewState, Partial<ClassificationReviewConfig>> {
  return {
    name,
    mechanics: [mechanic],
    description,
    create: (env) => new ClassificationReviewComponent(name, mechanic, env),
  };
}

export const TessReview = reviewDefinition(
  'TessReview',
  'tess',
  'Transit photometry subjects, verdicts and completion count.',
);
export const AsteroidReview = reviewDefinition(
  'AsteroidReview',
  'asteroid-review',
  'Asteroid candidate frames, verdicts and completion count.',
);
export const SaturnReview = reviewDefinition(
  'SaturnReview',
  'saturn-review',
  'Saturn storm annotations, verdicts and completion count.',
);

// ── ResearchLedger ──────────────────────────────────────────────────────

export interface ResearchContribution {
  id: string;
  kind: string;
  subjectId: string | null;
  at: number;
  meta: Record<string, unknown>;
}

export interface ResearchLedgerState {
  contributions: ResearchContribution[];
}

export interface ResearchLedgerConfig {
  contributions: ResearchContribution[];
}

class ResearchLedgerComponent implements SceneComponent<ResearchLedgerState> {
  readonly name = 'ResearchLedger';
  readonly state: ResearchLedgerState;
  private readonly runtime: SceneRuntimeLike;

  constructor(env: SceneComponentEnvironment<Partial<ResearchLedgerConfig>>) {
    this.runtime = env.runtime;
    this.state = { contributions: (env.config.contributions ?? []).map((item) => cloneState(item)) };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as {
      id?: string; kind?: string; subjectId?: string; at?: number; meta?: Record<string, unknown>;
    };
    switch (name) {
      case 'record': {
        if (!data.kind) return null;
        const at = data.at ?? this.runtime.time;
        const id = data.id ?? `${data.kind}:${data.subjectId ?? 'general'}:${at}`;
        const existing = state.contributions.find((item) => item.id === id);
        if (existing) return cloneState(existing);
        const contribution: ResearchContribution = {
          id,
          kind: data.kind,
          subjectId: data.subjectId ?? null,
          at,
          meta: cloneState(data.meta ?? {}),
        };
        state.contributions.push(contribution);
        return cloneState(contribution);
      }
      case 'summary': {
        const byKind: Record<string, number> = {};
        for (const item of state.contributions) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
        return { total: state.contributions.length, byKind };
      }
      case 'history':
        return cloneState(state.contributions);
      case 'has':
        return Boolean(data.id && state.contributions.some((item) => item.id === data.id));
      default:
        return undefined;
    }
  }

  snapshot(): ResearchLedgerState {
    return cloneState(this.state);
  }
}

export const ResearchLedger: SceneComponentDefinition<ResearchLedgerState, Partial<ResearchLedgerConfig>> = {
  name: 'ResearchLedger',
  mechanics: ['community-research', 'records'],
  description: 'Idempotent contribution history for classifications, surveys, discoveries and qualifying events.',
  create: (env) => new ResearchLedgerComponent(env),
};
