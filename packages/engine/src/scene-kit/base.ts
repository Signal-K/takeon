import {
  cloneState,
  type SceneComponent,
  type SceneComponentDefinition,
  type SceneComponentEnvironment,
  type SceneRect,
} from './types.js';

// ── BaseWorldSimulation ─────────────────────────────────────────────────

export interface BaseFacility {
  site: string;
  type: string;
  level: number;
  builtAt: number;
}

export interface BaseWorldState {
  seed: number;
  time: number;
  day: number;
  dayLength: number;
  daylight: number;
  facilities: BaseFacility[];
}

export interface BaseWorldConfig {
  seed: number;
  startDay: number;
  dayLength: number;
  maxLevel: number;
  facilities: BaseFacility[];
}

class BaseWorldComponent implements SceneComponent<BaseWorldState> {
  readonly name = 'BaseWorldSimulation';
  readonly state: BaseWorldState;
  private readonly maxLevel: number;
  private readonly startDay: number;

  constructor(env: SceneComponentEnvironment<Partial<BaseWorldConfig>>) {
    const config = env.config;
    this.maxLevel = config.maxLevel ?? 5;
    this.startDay = config.startDay ?? 1;
    this.state = {
      seed: config.seed ?? 12612,
      time: 0,
      day: this.startDay,
      dayLength: config.dayLength ?? 600,
      daylight: 0.5,
      facilities: (config.facilities ?? []).map((facility) => ({ ...facility })),
    };
  }

  update(dt: number): void {
    const state = this.state;
    state.time += dt;
    state.day = Math.floor(state.time / state.dayLength) + this.startDay;
    const phase = (state.time % state.dayLength) / state.dayLength;
    state.daylight = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as { site?: string; type?: string; time?: number };
    switch (name) {
      case 'build': {
        if (!data.site || !data.type) return null;
        const existing = state.facilities.find((facility) => facility.site === data.site);
        if (existing) return null;
        const facility: BaseFacility = {
          site: data.site,
          type: data.type,
          level: 1,
          builtAt: state.time,
        };
        state.facilities.push(facility);
        return { ...facility };
      }
      case 'upgrade': {
        const facility = state.facilities.find((item) => item.site === data.site);
        if (!facility || facility.level >= this.maxLevel) return null;
        facility.level += 1;
        return { ...facility };
      }
      case 'demolish': {
        const index = state.facilities.findIndex((item) => item.site === data.site);
        if (index < 0) return false;
        state.facilities.splice(index, 1);
        return true;
      }
      case 'setTime': {
        if (typeof data.time !== 'number' || !Number.isFinite(data.time) || data.time < 0) return false;
        state.time = data.time;
        const phase = (state.time % state.dayLength) / state.dayLength;
        state.day = Math.floor(state.time / state.dayLength) + this.startDay;
        state.daylight = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
        return true;
      }
      case 'facility':
        return state.facilities.find((item) => item.site === data.site) ?? null;
      default:
        return undefined;
    }
  }

  snapshot(): BaseWorldState {
    return cloneState(this.state);
  }
}

export const BaseWorldSimulation: SceneComponentDefinition<BaseWorldState, Partial<BaseWorldConfig>> = {
  name: 'BaseWorldSimulation',
  mechanics: ['world'],
  description: 'Fixed-site base world: clock, daylight and facilities that can be built, upgraded and removed.',
  create: (env) => new BaseWorldComponent(env),
};

// ── BaseCamera ──────────────────────────────────────────────────────────

export interface BaseCameraState {
  width: number;
  height: number;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  panX: number;
  panZ: number;
  portrait: boolean;
}

export interface BaseCameraConfig extends BaseCameraState {
  seed: number;
}

export interface BaseCameraPoint {
  x: number;
  y: number;
}

class BaseCameraComponent implements SceneComponent<BaseCameraState> {
  readonly name = 'BaseCamera';
  readonly state: BaseCameraState;

  constructor(env: SceneComponentEnvironment<Partial<BaseCameraConfig>>) {
    const config = env.config;
    const width = Math.max(1, config.width ?? 960);
    const height = Math.max(1, config.height ?? 540);
    this.state = {
      width,
      height,
      zoom: config.zoom ?? 1,
      minZoom: config.minZoom ?? 0.5,
      maxZoom: config.maxZoom ?? 2.5,
      panX: config.panX ?? 0,
      panZ: config.panZ ?? 0,
      portrait: width < height * 0.78,
    };
  }

  private bounds(): { minX: number; maxX: number; minZ: number; maxZ: number; verticalScale: number; scale: number } {
    const { width, height, portrait, zoom } = this.state;
    const bounds = portrait
      ? { minX: -52, maxX: 52, minZ: -10, maxZ: 10 }
      : { minX: -58, maxX: 58, minZ: -30, maxZ: 30 };
    const verticalScale = portrait ? 1 : 0.66;
    const rangeX = bounds.maxX - bounds.minX;
    const rangeY = (bounds.maxZ - bounds.minZ) * verticalScale;
    const scale = Math.min(
      (width * (portrait ? 0.9 : 0.86)) / rangeX,
      (height * (portrait ? 0.54 : 0.36)) / rangeY,
    ) * zoom;
    return { ...bounds, verticalScale, scale };
  }

  project(x: number, z: number, elevation = 0): BaseCameraPoint {
    const { width, height, panX, panZ } = this.state;
    const { verticalScale, scale } = this.bounds();
    return {
      x: width / 2 + (x - panX) * scale,
      y: height * 0.635 + (z - panZ) * verticalScale * scale - elevation * scale,
    };
  }

  unproject(px: number, py: number, elevation = 0): { x: number; z: number } {
    const { width, height, panX, panZ } = this.state;
    const { verticalScale, scale } = this.bounds();
    return {
      x: (px - width / 2) / scale + panX,
      z: (py + elevation * scale - height * 0.635) / (verticalScale * scale) + panZ,
    };
  }

  command(name: string, payload?: unknown): unknown {
    const state = this.state;
    const data = (payload ?? {}) as {
      x?: number; y?: number; z?: number; dx?: number; dz?: number; elevation?: number;
      factor?: number; width?: number; height?: number;
    };
    switch (name) {
      case 'project':
        return this.project(data.x ?? 0, data.z ?? 0, data.elevation ?? 0);
      case 'unproject':
        return this.unproject(data.x ?? 0, data.y ?? data.z ?? 0, data.elevation ?? 0);
      case 'pan':
        state.panX += data.dx ?? 0;
        state.panZ += data.dz ?? 0;
        return { panX: state.panX, panZ: state.panZ };
      case 'focus':
        state.panX = data.x ?? state.panX;
        state.panZ = data.z ?? state.panZ;
        return { panX: state.panX, panZ: state.panZ };
      case 'zoomBy': {
        const factor = data.factor ?? 1;
        if (!Number.isFinite(factor) || factor <= 0) return state.zoom;
        state.zoom = Math.min(state.maxZoom, Math.max(state.minZoom, state.zoom * factor));
        return state.zoom;
      }
      case 'setViewport': {
        if (typeof data.width === 'number' && data.width > 0) state.width = data.width;
        if (typeof data.height === 'number' && data.height > 0) state.height = data.height;
        state.portrait = state.width < state.height * 0.78;
        return { width: state.width, height: state.height, portrait: state.portrait };
      }
      case 'worldAt': {
        return this.unproject(data.x ?? 0, data.y ?? 0, data.elevation ?? 0);
      }
      default:
        return undefined;
    }
  }

  snapshot(): BaseCameraState {
    return cloneState(this.state);
  }
}

export const BaseCamera: SceneComponentDefinition<BaseCameraState, Partial<BaseCameraConfig>> = {
  name: 'BaseCamera',
  mechanics: ['world'],
  description: 'Responsive base camera that projects persistent world anchors to screen pixels and back.',
  create: (env) => new BaseCameraComponent(env),
};

// ── BuildSiteInteraction ────────────────────────────────────────────────

export interface BuildSiteState {
  id: string;
  label: string;
  type: string | null;
  occupied: boolean;
  level: number;
}

export interface BuildSiteComponentState {
  sites: BuildSiteState[];
  selected: string | null;
  lastAction: string | null;
}

export interface BuildSiteConfig {
  sites: (string | Partial<BuildSiteState>)[];
  selected: string | null;
}

type WorldCommand = (name: string, payload?: unknown) => unknown;

class BuildSiteComponent implements SceneComponent<BuildSiteComponentState> {
  readonly name = 'BuildSiteInteraction';
  readonly state: BuildSiteComponentState;
  private readonly runtime: SceneComponentEnvironment['runtime'];

  constructor(env: SceneComponentEnvironment<Partial<BuildSiteConfig>>) {
    this.runtime = env.runtime;
    const raw = env.config.sites ?? ['hall', 'pad', 'ops', 'exchange', 'shaft'];
    this.state = {
      sites: raw.map((item, index) => {
        if (typeof item === 'string') {
          return { id: item, label: item, type: null, occupied: false, level: 0 };
        }
        const id = item.id ?? `site-${index + 1}`;
        return {
          id,
          label: item.label ?? id,
          type: item.type ?? null,
          occupied: item.occupied ?? Boolean(item.type),
          level: item.level ?? (item.type ? 1 : 0),
        };
      }),
      selected: env.config.selected ?? null,
      lastAction: null,
    };
  }

  private world(): WorldCommand | undefined {
    const component = this.runtime.find('BaseWorldSimulation');
    return component?.command ? component.command.bind(component) : undefined;
  }

  private refresh(): void {
    const component = this.runtime.find<BaseWorldState>('BaseWorldSimulation');
    if (!component) return;
    for (const site of this.state.sites) {
      const facility = component.state.facilities.find((item) => item.site === site.id);
      site.type = facility?.type ?? null;
      site.occupied = Boolean(facility);
      site.level = facility?.level ?? 0;
    }
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { site?: string; type?: string; id?: string };
    const siteId = data.site ?? data.id;
    const site = this.state.sites.find((item) => item.id === siteId);
    const world = this.world();
    switch (name) {
      case 'select': {
        if (!site) return false;
        this.state.selected = site.id;
        return true;
      }
      case 'canBuild': {
        if (!site || site.occupied || !data.type) return false;
        if (world && world('facility', { site: site.id })) return false;
        return true;
      }
      case 'build': {
        if (!site || !data.type) return null;
        const built = world
          ? world('build', { site: site.id, type: data.type })
          : { site: site.id, type: data.type, level: 1, builtAt: 0 };
        if (!built) return null;
        site.type = data.type;
        site.occupied = true;
        site.level = 1;
        this.state.lastAction = `build:${site.id}`;
        return built;
      }
      case 'upgrade': {
        if (!site || !site.occupied) return null;
        const upgraded = world ? world('upgrade', { site: site.id }) : null;
        if (world && !upgraded) return null;
        site.level += 1;
        this.state.lastAction = `upgrade:${site.id}`;
        return { site: site.id, level: site.level };
      }
      case 'demolish': {
        if (!site || !site.occupied) return false;
        if (world && !world('demolish', { site: site.id })) return false;
        site.type = null;
        site.occupied = false;
        site.level = 0;
        this.state.lastAction = `demolish:${site.id}`;
        return true;
      }
      case 'refresh':
        this.refresh();
        return cloneState(this.state);
      default:
        return undefined;
    }
  }

  snapshot(): BuildSiteComponentState {
    this.refresh();
    return cloneState(this.state);
  }
}

export const BuildSiteInteraction: SceneComponentDefinition<BuildSiteComponentState, Partial<BuildSiteConfig>> = {
  name: 'BuildSiteInteraction',
  mechanics: ['construction'],
  description: 'Fixed base building sites wired to BaseWorldSimulation for build, upgrade and demolish verbs.',
  create: (env) => new BuildSiteComponent(env),
};

// ── Clickable ───────────────────────────────────────────────────────────

export interface ClickableState {
  x: number;
  y: number;
  w: number;
  h: number;
  enabled: boolean;
  label: string | null;
  clicks: number;
  lastPointer: { x: number; y: number } | null;
}

export interface ClickableConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  enabled: boolean;
  label: string | null;
}

function rectFallback(env: SceneComponentEnvironment<Partial<ClickableConfig>>, config: Partial<ClickableConfig>): SceneRect {
  const object = env.object;
  const slot = object.slot ? env.scene.slots?.[object.slot] : undefined;
  return {
    x: config.x ?? object.rect?.x ?? slot?.x ?? 0,
    y: config.y ?? object.rect?.y ?? slot?.y ?? 0,
    w: config.w ?? object.rect?.w ?? slot?.w ?? 1,
    h: config.h ?? object.rect?.h ?? slot?.h ?? 1,
  };
}

class ClickableComponent implements SceneComponent<ClickableState> {
  readonly name = 'Clickable';
  readonly state: ClickableState;

  constructor(env: SceneComponentEnvironment<Partial<ClickableConfig>>) {
    const rect = rectFallback(env, env.config);
    this.state = {
      ...rect,
      enabled: env.config.enabled ?? true,
      label: env.config.label ?? env.object.label ?? null,
      clicks: 0,
      lastPointer: null,
    };
  }

  private contains(x: number, y: number): boolean {
    const state = this.state;
    return state.enabled && x >= state.x && x <= state.x + state.w && y >= state.y && y <= state.y + state.h;
  }

  command(name: string, payload?: unknown): unknown {
    const data = (payload ?? {}) as { x?: number; y?: number; enabled?: boolean; label?: string | null };
    switch (name) {
      case 'contains':
        return this.contains(data.x ?? 0, data.y ?? 0);
      case 'click': {
        const x = data.x ?? 0;
        const y = data.y ?? 0;
        if (!this.contains(x, y)) return false;
        this.state.clicks += 1;
        this.state.lastPointer = { x, y };
        return true;
      }
      case 'setEnabled':
        this.state.enabled = data.enabled ?? !this.state.enabled;
        return this.state.enabled;
      case 'setLabel':
        this.state.label = data.label ?? null;
        return this.state.label;
      case 'rect':
        return { x: this.state.x, y: this.state.y, w: this.state.w, h: this.state.h };
      default:
        return undefined;
    }
  }

  snapshot(): ClickableState {
    return cloneState(this.state);
  }
}

export const Clickable: SceneComponentDefinition<ClickableState, Partial<ClickableConfig>> = {
  name: 'Clickable',
  mechanics: ['mission-planning', 'construction'],
  description: 'Rect hit target and click counter for buttons and tappable scene objects.',
  create: (env) => new ClickableComponent(env),
};
