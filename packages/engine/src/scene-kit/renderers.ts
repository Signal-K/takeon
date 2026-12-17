import { cloneState, type SceneComponent, type SceneComponentDefinition, type SceneComponentEnvironment } from './types.js';
import {
  FieldTerrain,
  FieldVehicle,
  type FieldInput,
  type FieldOptions,
  type FieldStyleId,
} from '../field/index.js';
import { FlightSim, type FlightConfig, type FlightEvent, type FlightPhase } from '../flight/sim.js';
import type { Vec2 } from '../types.js';

// ── FieldScene ──────────────────────────────────────────────────────────

export interface FieldSceneState {
  style: string;
  seed: number;
  size: number;
  landing: Vec2;
  deposits: number;
  boulders: number;
  craters: number;
  rover: {
    x: number;
    y: number;
    heading: number;
    speed: number;
    odometer: number;
    blocked: boolean;
    pitch: number;
    roll: number;
  };
}

export interface FieldSceneConfig extends FieldOptions {
  style?: FieldStyleId;
  seed?: number;
  heading?: number;
}

class FieldSceneComponent implements SceneComponent<FieldSceneState> {
  readonly name = 'FieldScene';
  readonly terrain: FieldTerrain;
  readonly vehicle: FieldVehicle;
  readonly state: FieldSceneState;
  private readonly heading: number;

  constructor(env: SceneComponentEnvironment<Partial<FieldSceneConfig>>) {
    const config = env.config;
    this.terrain = new FieldTerrain({
      ...(config.style ? { style: config.style } : {}),
      ...(config.seed !== undefined ? { seed: config.seed } : {}),
      ...(config.size !== undefined ? { size: config.size } : {}),
      ...(config.deposits !== undefined ? { deposits: config.deposits } : {}),
      ...(config.depositScale !== undefined ? { depositScale: config.depositScale } : {}),
      ...(config.resources ? { resources: config.resources } : {}),
      ...(config.landing ? { landing: config.landing } : {}),
      ...(config.recipe ? { recipe: config.recipe } : {}),
    });
    this.heading = Number.isFinite(config.heading) ? (config.heading as number) : -Math.PI / 2;
    this.vehicle = new FieldVehicle(this.terrain, this.terrain.landing, this.heading);
    this.state = this.read();
  }

  private read(): FieldSceneState {
    const { terrain, vehicle } = this;
    return {
      style: terrain.style.id,
      seed: terrain.seed,
      size: terrain.size,
      landing: { x: terrain.landing.x, y: terrain.landing.y },
      deposits: terrain.deposits.length,
      boulders: terrain.boulders.length,
      craters: terrain.craters.length,
      rover: {
        x: vehicle.x,
        y: vehicle.y,
        heading: vehicle.heading,
        speed: vehicle.speed,
        odometer: vehicle.odometer,
        blocked: vehicle.blocked,
        pitch: vehicle.pitch,
        roll: vehicle.roll,
      },
    };
  }

  private sync(): void {
    Object.assign(this.state, this.read());
  }

  update(dt: number): void {
    if (Number.isFinite(dt) && dt >= 0) this.vehicle.update(dt);
    this.sync();
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as Partial<FieldInput> & { route?: Vec2[] };
    switch (name) {
      case 'drive':
        this.vehicle.setInput({
          x: Number.isFinite(data.x) ? (data.x as number) : 0,
          y: Number.isFinite(data.y) ? (data.y as number) : 0,
        });
        return true;
      case 'stop':
        this.vehicle.setInput({ x: 0, y: 0 });
        return true;
      case 'follow':
        if (!Array.isArray(data.route) || data.route.length === 0) return false;
        this.vehicle.follow(data.route);
        return true;
      case 'teleport':
        if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return false;
        this.vehicle.x = data.x as number;
        this.vehicle.y = data.y as number;
        this.sync();
        return true;
      case 'status':
      case 'snapshot':
        this.sync();
        return cloneState(this.state);
      case 'reset':
        this.vehicle.x = this.terrain.landing.x;
        this.vehicle.y = this.terrain.landing.y;
        this.vehicle.heading = this.heading;
        this.vehicle.speed = 0;
        this.vehicle.setInput({ x: 0, y: 0 });
        this.sync();
        return true;
      default:
        return undefined;
    }
  }

  snapshot(): FieldSceneState {
    this.sync();
    return cloneState(this.state);
  }
}

export const FieldScene: SceneComponentDefinition<FieldSceneState, Partial<FieldSceneConfig>> = {
  name: 'FieldScene',
  mechanics: ['world', 'laser-mining'],
  description: 'Field terrain + rover wrapper (FieldTerrain, FieldVehicle) with drive, follow and teleport commands.',
  create: (env) => new FieldSceneComponent(env as SceneComponentEnvironment<Partial<FieldSceneConfig>>),
};

// ── FlightScene ─────────────────────────────────────────────────────────

export interface FlightSceneConfig extends FlightConfig {
  resume?: string;
}

export interface FlightSceneSummary {
  phase: FlightPhase;
  time: number;
  progress: number;
  hull: number;
  hits: number;
  pickups: number;
  samples: number;
  marked: string[];
  events: FlightEvent[];
}

class FlightSceneComponent implements SceneComponent<FlightSceneSummary> {
  readonly name = 'FlightScene';
  private readonly sim: FlightSim;
  private readonly instanceId: string;
  private readonly events: FlightEvent[] = [];
  readonly state: FlightSceneSummary;

  constructor(env: SceneComponentEnvironment<Partial<FlightSceneConfig>>) {
    const { resume, ...rest } = env.config;
    const config: FlightConfig = { ...(rest as FlightConfig) };
    if (!Number.isSafeInteger(config.seed)) config.seed = 1;
    this.sim = new FlightSim(config, resume ? { resume } : {});
    this.instanceId = env.object.id;
    this.state = this.read();
  }

  private read(): FlightSceneSummary {
    const s = this.sim.state;
    return {
      phase: s.phase,
      time: s.time,
      progress: s.progress,
      hull: s.hull,
      hits: s.hits,
      pickups: s.pickups,
      samples: s.samples,
      marked: [...s.marked],
      events: [...this.events],
    };
  }

  private sync(): void {
    Object.assign(this.state, this.read());
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.events.push(...this.sim.step(Math.min(dt, 60)));
    this.sync();
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { x?: number; y?: number; progress?: number };
    const value = typeof payload === 'number' ? payload : undefined;
    switch (name) {
      case 'steer':
        this.sim.steer(data.x ?? 0, data.y ?? 0);
        return true;
      case 'boost':
        return this.sim.boost();
      case 'mark':
        return this.sim.mark();
      case 'setProgress':
        this.sim.setProgress(data.progress ?? value ?? 0);
        return true;
      case 'save':
        return this.sim.snapshot();
      case 'dispose':
        this.sim.dispose();
        return true;
      case 'status':
      case 'snapshot':
        this.sync();
        return cloneState(this.state);
      default:
        return undefined;
    }
  }

  snapshot(): FlightSceneSummary {
    this.sync();
    return cloneState(this.state);
  }
}

export const FlightScene: SceneComponentDefinition<FlightSceneSummary, Partial<FlightSceneConfig>> = {
  name: 'FlightScene',
  mechanics: ['flight', 'landing'],
  description: 'Go-backed corridor flight wrapper (FlightSim) with steer, boost, mark, save and progress commands.',
  create: (env) => new FlightSceneComponent(env as SceneComponentEnvironment<Partial<FlightSceneConfig>>),
};

/** Internal helper for hosts that need the raw flight instance key. */
export function flightSceneInstanceId(component: SceneComponent<FlightSceneSummary>): string {
  return (component as unknown as { instanceId?: string }).instanceId ?? '';
}
