import { Material, type Vec2 } from '../types.js';
import type { Simulation } from '../sim/simulation.js';
import { DIRS } from '../sim/simulation.js';
import { POWER_RANGE } from '../sim/structures.js';
import { BAND_ATMOSPHERE_MAX, BAND_ORBIT_MAX, Camera, ORBIT_ZOOM, SURFACE_MAX_ZOOM, zoomFade } from './camera.js';
import type { SceneView, ViewRotation } from './view.js';
import { drawAnomaly, drawLaunch, drawStructure } from './entities.js';
import { roverDeployPose, roverDeployState, updateRoverDeploy } from './deploy.js';
import { getLanderKit } from '../world/lander-kits.js';
import { drawRover } from './rover.js';
import { project, TILE_H, TILE_W, TILE_Z, shade } from './sprites.js';
import { MATERIALS } from '../world/materials.js';
import { skinBiome } from '../world/terrain.js';
import { hash2, hash3 } from '../util/rng.js';
import { fbm2 } from '../util/noise/index.js';
import { smoothedSurfaceCorners, surfaceHeightAtView, surfaceViewToWorld, worldToSurfaceView } from '../world/surface-view.js';
import { IsoTerrainLayer, type TerrainProjector } from './iso-terrain-layer.js';

interface Particle {
  x: number;
  y: number;
  h: number;
  tw: number;
  alpha: number;
}

interface Critter {
  x: number;
  y: number;
  tx: number;
  ty: number;
  hx: number;
  hy: number;
  wait: number;
  hue: number;
  bob: number;
  /** 0 = grazer (rounder), 1 = hopper (taller, springier). */
  kind: 0 | 1;
  /** Body scale. */
  scale: number;
}

/** Static sway-in-the-wind surface flora. */
interface Flora {
  x: number;
  y: number;
  phase: number;
  h: number;
  hue: number;
  /** 0 = grass tuft, 1 = bulb/pod. */
  kind: 0 | 1;
}

/** A creature circling overhead — pure atmosphere, drawn above the scene. */
interface Flyer {
  a: number;
  r: number;
  cx: number;
  cy: number;
  z: number;
  speed: number;
  flap: number;
}

interface AmbientProfile {
  count: number;
  color: string;
  wind: { x: number; y: number };
  size: number;
  sparkle?: boolean;
  /** Number of wandering ground critters. */
  life: number;
  /** Number of swaying flora tufts. */
  flora: number;
  /** Whether a flyer circles overhead. */
  flyer: boolean;
}

/** Height deltas up to this blend into smooth slopes; larger become cliffs. */
const SMOOTH_STEP = 1.01;

/**
 * Above this zoom the ground is drawn as live vector columns instead of the
 * cached one-pixel-per-unit chunk bitmaps.
 */
const LIVE_TERRAIN_ZOOM = 2.0;
/**
 * How far the visible geological cutaway extends below a world edge. This is
 * presentation-only: the simulation still owns the playable boundary, while
 * the renderer makes that boundary read as a solid planetary shelf rather
 * than a paper-thin map that a rover could fall from.
 */
export const WORLD_EDGE_CUTAWAY_DEPTH = 4;

/**
 * The bottom elevation for an exposed world edge. Kept as a pure helper so
 * the edge profile remains covered without coupling renderer tests to Canvas.
 */
export function edgeFaceBottom(neighbourHeight: number): number {
  return neighbourHeight < 0 ? -WORLD_EDGE_CUTAWAY_DEPTH : neighbourHeight;
}
/** Sub-tile offsets sampled for scalloped biome-edge blending. */
const BIOME_SAMPLES: [number, number][] = [
  [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3],
  [0.22, 0.22], [-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22],
];

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export type { ViewRotation } from './view.js';

/**
 * Isometric renderer over Canvas 2D with a *smoothed* voxel surface:
 * tile tops are polygons whose corner heights blend with neighbours
 * (≤1 voxel apart), so gentle terrain reads as rolling slopes and ramps;
 * bigger height jumps stay as cliffs rendered with geological strata.
 *
 * Terrain is composited from cached per-chunk canvases (rebuilt only when
 * voxels change). The camera rotates in 90° steps via a rotated view layer.
 */
export class IsoRenderer implements SceneView {
  readonly kind = 'iso' as const;
  readonly camera: Camera;
  rotation: ViewRotation = 0;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sim: Simulation;
  private terrainLayer: IsoTerrainLayer;
  private stars: { x: number; y: number; r: number; a: number }[] = [];
  private dpr = 1;
  /** Body-tinted material colours, cached as hex. Key: material*4 + faceIdx. */
  private tintCache = new Map<number, string>();
  /** Render-only ambient life (not simulated, not saved). */
  private particles: Particle[] = [];
  private critters: Critter[] = [];
  private flora: Flora[] = [];
  private flyers: Flyer[] = [];
  private ambient!: AmbientProfile;
  private lastDrawMs = 0;
  /** Smooth per-frame clock for animation (sim.time only ticks at 10 Hz). */
  private renderTime = 0;
  /** Host-planned route, drawn as a presentation-only surface overlay. */
  private route: readonly Vec2[] = [];
  /** Draw the rover. Off until the game turns it on: a landscape has no vehicle in it unless one is brought. */
  showRover = false;
  /** Smoothed visual heading; simulation heading remains discrete/deterministic. */
  private visualFacing = 0;
  /**
   * Smoothed draw position in view space. The sim resolves one tile at a time
   * at 10 Hz, so drawing its raw position shows jumps. This glides between
   * them without touching simulation state or the save.
   */
  private visualPos: { x: number; y: number } | null = null;
  // ── Adaptive resolution ───────────────────────────────────────────────
  private cssW = 800;
  private cssH = 600;
  private reqDpr = 1;
  /** Backing-store multiplier auto-tuned to hold a smooth frame rate. */
  private renderScale = 1;
  private frameEma = 16;
  private lastQualityMs = 0;

  constructor(canvas: HTMLCanvasElement, sim: Simulation, camera: Camera = new Camera()) {
    this.canvas = canvas;
    this.sim = sim;
    this.camera = camera;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('takeon: could not acquire 2d context');
    this.ctx = ctx;
    this.terrainLayer = new IsoTerrainLayer(sim.world, (g, u, v, proj) => this.drawColumnV(g, u, v, proj, 1));
    this.initStars();
    this.activate();
    const r = sim.rover;
    const v = this.toView(r.pos.x, r.pos.y);
    this.camera.centerOnTile(v.x, v.y, sim.world.height(r.pos.x, r.pos.y));
    this.ambient = this.ambientProfile();
    this.spawnCritters();
    this.spawnFlora();
    this.spawnFlyers();
    this.lastDrawMs = nowMs();
    this.visualFacing = sim.rover.facing;
  }

  /** Show a host-planned route without storing it in world state or a save. */
  setRoute(route: readonly Vec2[]): void {
    this.route = route;
  }

  /** Material colour with the body's identity tint applied (grey Moon,
   * rusty Mars, blue Europa...). */
  private tinted(material: Material, faceIdx: 0 | 1 | 2): string {
    const key = (material as number) * 4 + faceIdx;
    let hex = this.tintCache.get(key);
    if (!hex) {
      const base = MATERIALS[material].colors[faceIdx];
      const t = this.sim.body.palette.tint ?? [1, 1, 1];
      const n = parseInt(base.slice(1), 16);
      const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * t[0])));
      const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * t[1])));
      const b = Math.max(0, Math.min(255, Math.round((n & 255) * t[2])));
      hex = `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
      this.tintCache.set(key, hex);
    }
    return hex;
  }

  // ── View rotation ─────────────────────────────────────────────────────

  toView(x: number, y: number): Vec2 {
    return worldToSurfaceView({ x, y }, this.sim.world.size, this.rotation);
  }

  toWorld(u: number, v: number): Vec2 {
    return surfaceViewToWorld({ x: u, y: v }, this.sim.world.size, this.rotation);
  }

  private heightV(u: number, v: number): number {
    return surfaceHeightAtView(this.sim.world, u, v, this.rotation);
  }

  setRotation(rotation: ViewRotation): void {
    if (rotation === this.rotation) return;
    this.rotation = rotation;
    this.visualPos = null;
    this.terrainLayer.invalidateAll();
    const r = this.sim.rover;
    const v = this.toView(r.renderPos.x, r.renderPos.y);
    this.camera.centerOnTile(v.x, v.y, this.sim.world.height(r.pos.x, r.pos.y));
    this.camera.follow = true;
  }

  rotateClockwise(): void {
    this.setRotation(((this.rotation + 1) % 4) as ViewRotation);
  }

  // ── Smoothed surface geometry ─────────────────────────────────────────

  /**
   * The four smoothed corner heights of tile (u,v) in screen order
   * [top, right, bottom, left] = corners (u-.5,v-.5) (u+.5,v-.5)
   * (u+.5,v+.5) (u-.5,v+.5). Corners that belong to a far-lower
   * neighbourhood clamp back to the tile's own height (cliff edge).
   */
  private tileCorners(u: number, v: number, h: number): [number, number, number, number] {
    return smoothedSurfaceCorners(this.sim.world, u, v, h, this.rotation, SMOOTH_STEP);
  }

  /** Smoothed surface height at a tile centre (world coords), for entities. */
  surfaceZ(x: number, y: number): number {
    const vv = this.toView(Math.round(x), Math.round(y));
    const u = Math.round(vv.x);
    const v = Math.round(vv.y);
    const h = this.heightV(u, v);
    if (h < 0) return 0;
    const cs = this.tileCorners(u, v, h);
    return (cs[0] + cs[1] + cs[2] + cs[3]) / 4;
  }

  // ── Setup ─────────────────────────────────────────────────────────────

  resize(cssW: number, cssH: number, dpr = 1): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.reqDpr = dpr;
    this.camera.viewW = cssW;
    this.camera.viewH = cssH;
    this.applyBacking();
  }

  /**
   * Set the backing-store size from CSS size × effective DPR. The device
   * pixel ratio is capped at 1.5 (past that the extra pixels cost fill rate
   * with no visible payoff on a smoothed iso scene) and further scaled by
   * `renderScale`, which the frame-rate governor tunes down on slow devices.
   */
  private applyBacking(): void {
    this.dpr = Math.min(this.reqDpr, 1.5) * this.renderScale;
    this.canvas.width = Math.max(1, Math.round(this.cssW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.cssH * this.dpr));
  }

  /**
   * Frame-rate governor: nudge the backing resolution to keep frames smooth.
   * Devices that can't push the pixels drop toward 60% scale; fast ones climb
   * back to full. Adjusts at most ~once a second to avoid thrashing.
   */
  private tuneQuality(frameMs: number, nowMsVal: number): void {
    this.frameEma = this.frameEma * 0.9 + frameMs * 0.1;
    if (nowMsVal - this.lastQualityMs < 900) return;
    let next = this.renderScale;
    // Never drop below the display's pixel density: a soft scene reads as
    // low-res far more than a slow one reads as lag.
    if (this.frameEma > 26 && this.renderScale > 0.9) next = Math.max(0.9, this.renderScale - 0.06);
    else if (this.frameEma < 15 && this.renderScale < 1) next = Math.min(1, this.renderScale + 0.08);
    if (next !== this.renderScale) {
      this.renderScale = next;
      this.applyBacking();
    }
    this.lastQualityMs = nowMsVal;
  }

  private initStars(): void {
    const seed = this.sim.seed ^ 0x57a5;
    for (let i = 0; i < 140; i++) {
      this.stars.push({
        x: hash2(i, 1, seed),
        y: hash2(i, 2, seed),
        r: 0.5 + hash2(i, 3, seed) * 1.2,
        a: 0.3 + hash2(i, 4, seed) * 0.7,
      });
    }
  }

  // ── Column drawing (shared by chunk builds and the occluder pass) ─────

  /**
   * Draw one column: smoothed top polygon + cliff faces with strata.
   * `proj` maps continuous view coords to output pixels; `scale` is the
   * output scale (for line widths and texture density).
   */
  private drawColumnV(g: CanvasRenderingContext2D, u: number, v: number, proj: TerrainProjector, scale: number, cheap = false): void {
    const h = this.heightV(u, v);
    if (h < 0) return;
    const w = this.toWorld(u, v);
    const world = this.sim.world;
    const cs = this.tileCorners(u, v, h);

    // Screen-order corner positions: top, right, bottom, left.
    const pT = proj(u - 0.5, v - 0.5, cs[0]);
    const pR = proj(u + 0.5, v - 0.5, cs[1]);
    const pB = proj(u + 0.5, v + 0.5, cs[2]);
    const pL = proj(u - 0.5, v + 0.5, cs[3]);

    // ── Cliff faces first (they sit behind/below the top) ──────────────
    const hSE = this.heightV(u + 1, v);
    const hSW = this.heightV(u, v + 1);
    if (cs[1] > hSE + 0.01 || cs[2] > hSE + 0.01 || hSE < 0) {
      this.drawFace(g, proj, scale, w.x, w.y, u + 0.5, v - 0.5, cs[1], u + 0.5, v + 0.5, cs[2], hSE, 2);
    }
    if (cs[2] > hSW + 0.01 || cs[3] > hSW + 0.01 || hSW < 0) {
      this.drawFace(g, proj, scale, w.x, w.y, u + 0.5, v + 0.5, cs[2], u - 0.5, v + 0.5, cs[3], hSW, 1);
    }

    // ── Top polygon ─────────────────────────────────────────────────────
    const m = world.get(w.x, w.y, h) || Material.Regolith;
    const def = MATERIALS[m];
    const topColor = this.tinted(m, 0);
    // Lighting: sun from screen top-left; slope toward it brightens.
    // Ground tone varies in smooth organic blobs (low-frequency noise) plus
    // a whisper of per-tile grain — no checkerboard, Crashlands-style patches.
    const slope = (cs[0] - cs[2]) * 0.16 + (cs[3] - cs[1]) * 0.07;
    const blob = (fbm2(w.x * 0.11, w.y * 0.11, this.sim.seed ^ 0x600d, 3) - 0.5) * 0.34;
    const grain = (hash2(w.x, w.y, 0xf00d) - 0.5) * def.jitter * 0.6;
    const bright = Math.max(0.62, Math.min(1.36, 1 + slope + blob + grain));

    g.beginPath();
    g.moveTo(pT.x, pT.y);
    g.lineTo(pR.x, pR.y);
    g.lineTo(pB.x, pB.y);
    g.lineTo(pL.x, pL.y);
    g.closePath();
    g.fillStyle = shade(topColor, bright);
    g.fill();
    // Faint field grid, re-projected with the tile so the higher camera
    // still reads as a surveyed surface rather than a painted blob.
    g.strokeStyle = 'rgba(186, 214, 230, 0.24)';
    g.lineWidth = Math.max(0.6, 0.7 * Math.sqrt(scale));
    g.stroke();

    // Soil texture: clipped speckles, grain streaks and occasional pebbles.
    // A caller may request just the stable base polygon for a low-detail
    // thumbnail. There is no saved canvas state yet, so do not restore here.
    if (cheap) return;

    g.save();
    g.clip();

    // Scalloped biome edges: where a neighbouring surface biome's noise
    // reaches into this tile, paint soft intrusions of its colour. Interior
    // tiles (all samples agree) get none and stay clean, so only boundaries
    // pick up the organic, interlocking patch look.
    if (m === Material.Regolith || m === Material.Dust || m === Material.Silica) {
      const cz = (cs[0] + cs[1] + cs[2] + cs[3]) / 4;
      for (const [du, dv] of BIOME_SAMPLES) {
        const ws = this.toWorld(u + du, v + dv);
        const bm = skinBiome(ws.x, ws.y, this.sim.seed);
        if (bm === m) continue;
        const sp = proj(u + du, v + dv, cz);
        g.fillStyle = shade(this.tinted(bm, 0), bright);
        g.beginPath();
        g.ellipse(sp.x, sp.y, TILE_W * 0.25 * scale, TILE_H * 0.28 * scale, 0, 0, Math.PI * 2);
        g.fill();
      }
    }

    const cxm = (pT.x + pB.x) / 2;
    const bilerp = (a: number, b: number): { x: number; y: number } => {
      // a: along T->R / L->B, b: along T->L / R->B (0..1)
      const x1 = pT.x + (pR.x - pT.x) * a;
      const y1 = pT.y + (pR.y - pT.y) * a;
      const x2 = pL.x + (pB.x - pL.x) * a;
      const y2 = pL.y + (pB.y - pL.y) * a;
      return { x: x1 + (x2 - x1) * b, y: y1 + (y2 - y1) * b };
    };
    // Detail is scaled by the square root of the zoom: detail that grows
    // with zoom reads as grain, not texture.
    const detail = Math.sqrt(scale);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const r1 = hash3(w.x, w.y, i, 0xcafe);
      const r2 = hash3(w.x, w.y, i, 0xdead);
      const r3 = hash3(w.x, w.y, i, 0xbeef);
      const p = bilerp(0.08 + r1 * 0.84, 0.08 + r2 * 0.84);
      if (r3 < 0.16) {
        // Pebble with a hint of shadow.
        const pr = (0.9 + r3 * 4) * detail;
        g.fillStyle = 'rgba(15,10,25,0.18)';
        g.beginPath();
        g.ellipse(p.x + pr * 0.3, p.y + pr * 0.35, pr, pr * 0.55, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = shade(topColor, bright * (r2 > 0.5 ? 1.18 : 0.8));
        g.beginPath();
        g.ellipse(p.x, p.y, pr, pr * 0.6, 0, 0, Math.PI * 2);
        g.fill();
      } else if (r3 < 0.6) {
        // Grain fleck.
        g.fillStyle = shade(topColor, bright * (r1 > 0.5 ? 1.14 : 0.84));
        g.fillRect(p.x, p.y, 1.3 * detail, 0.9 * detail);
      } else {
        // Wind streak along the diamond axis.
        g.strokeStyle = shade(topColor, bright * 0.9);
        g.lineWidth = 0.5 * detail;
        g.beginPath();
        g.moveTo(p.x - 3 * detail, p.y + 1.2 * detail);
        g.lineTo(p.x + 3 * detail, p.y - 0.6 * detail);
        g.stroke();
      }
    }
    // Soft ambient occlusion where a higher neighbour looms (screen-top edges).
    const hNE = this.heightV(u, v - 1);
    const hNW = this.heightV(u - 1, v);
    if (hNE > h + SMOOTH_STEP) {
      const ao = g.createLinearGradient(pR.x, pR.y, cxm, (pT.y + pB.y) / 2);
      ao.addColorStop(0, 'rgba(12,8,26,0.30)');
      ao.addColorStop(1, 'rgba(12,8,26,0)');
      g.fillStyle = ao;
      g.fill();
    }
    if (hNW > h + SMOOTH_STEP) {
      const ao = g.createLinearGradient(pL.x, pL.y, cxm, (pT.y + pB.y) / 2);
      ao.addColorStop(0, 'rgba(12,8,26,0.30)');
      ao.addColorStop(1, 'rgba(12,8,26,0)');
      g.fillStyle = ao;
      g.fill();
    }
    g.restore();

    // Decorative scatter: tufts, rock clusters and shards on ~1 in 14 open
    // tiles. Part of the cached chunk, so it costs nothing per frame.
    const doodadRoll = hash2(w.x, w.y, 0xd00d);
    if (doodadRoll < 0.07 && m !== Material.Basalt && m !== Material.Rock) {
      const cz = (cs[0] + cs[1] + cs[2] + cs[3]) / 4;
      const c = proj(u, v, cz);
      const ox = (hash2(w.x, w.y, 0xa11) - 0.5) * 10 * scale;
      const oy = (hash2(w.x, w.y, 0xb22) - 0.5) * 5 * scale;
      this.drawDoodad(g, c.x + ox, c.y + oy, scale, w.x, w.y, m, bright);
    }
  }

  /** Small hand-placed-looking props with chunky outlines. */
  private drawDoodad(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    wx: number,
    wy: number,
    m: Material,
    bright: number,
  ): void {
    const kind = Math.floor(hash2(wx, wy, 0xdaa) * 3);
    const size = (0.7 + hash2(wx, wy, 0xebb) * 0.6) * s;
    const outline = 'rgba(20,12,32,0.55)';
    g.save();
    g.translate(x, y);
    g.lineJoin = 'round';

    if (m === Material.Ice || kind === 2) {
      // Ice/crystal shards — pale spires, same soft shading as the terrain.
      const tint = m === Material.Ice ? this.tinted(Material.Ice, 0) : this.tinted(m, 0);
      for (const [dx, h] of [[-3, 6], [0.5, 9], [3.5, 5]] as [number, number][]) {
        g.fillStyle = shade(tint, 1.15 + h * 0.01);
        g.strokeStyle = outline;
        g.lineWidth = 0.8 * s;
        g.beginPath();
        g.moveTo((dx - 1.6) * size, 1.5 * size);
        g.lineTo(dx * size, (1.5 - h) * size);
        g.lineTo((dx + 1.6) * size, 1.5 * size);
        g.closePath();
        g.fill();
        g.stroke();
      }
    } else {
      // Rounded rock cluster.
      const rockHex = this.tinted(Material.Rock, 0);
      for (const [dx, dy, r] of [[-2.5, 0.5, 3.2], [2, 1, 2.4], [0.2, -1.2, 2.1]] as [number, number, number][]) {
        g.fillStyle = shade(rockHex, bright * (1.05 - Math.abs(dx) * 0.05));
        g.strokeStyle = outline;
        g.lineWidth = 0.9 * s;
        g.beginPath();
        g.ellipse(dx * size, dy * size, r * size, r * 0.72 * size, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
    g.restore();
  }

  /** A cliff face between two corners, banded by the strata materials. */
  private drawFace(
    g: CanvasRenderingContext2D,
    proj: TerrainProjector,
    scale: number,
    wx: number,
    wy: number,
    ua: number,
    va: number,
    za: number,
    ub: number,
    vb: number,
    zb: number,
    neighbourH: number,
    colorIdx: 1 | 2,
  ): void {
    const world = this.sim.world;
    // An absent neighbour is the true rim of the world, not empty map space.
    // Give it a substantial stratified cutaway so an asteroid/planet feels
    // like a contained chunk of geology in the diorama. Interior cliffs keep
    // their exact simulation-derived height.
    const bottom = Math.min(edgeFaceBottom(neighbourH), Math.min(za, zb));
    const top = Math.max(za, zb);
    if (top <= bottom + 0.01) return;

    const pa = proj(ua, va, za);
    const pb = proj(ub, vb, zb);
    const pa0 = proj(ua, va, bottom);
    const pb0 = proj(ub, vb, bottom);

    g.beginPath();
    g.moveTo(pa.x, pa.y);
    g.lineTo(pb.x, pb.y);
    g.lineTo(pb0.x, pb0.y);
    g.lineTo(pa0.x, pa0.y);
    g.closePath();
    g.save();
    g.clip();

    // Strata bands: each z level filled with that voxel's material colour.
    for (let z = Math.floor(bottom); z <= Math.ceil(top); z++) {
      const mz = world.get(wx, wy, Math.max(0, Math.min(world.maxHeight - 1, z)));
      const band = 1 + (hash3(wx, wy, z, 0x50a1) - 0.5) * 0.12;
      g.fillStyle = shade(this.tinted(mz === Material.Air ? Material.Rock : mz, colorIdx), band);
      const t1 = proj(ua, va, z + 1);
      const t2 = proj(ub, vb, z + 1);
      const b1 = proj(ua, va, z);
      const b2 = proj(ub, vb, z);
      g.beginPath();
      g.moveTo(t1.x, t1.y);
      g.lineTo(t2.x, t2.y);
      g.lineTo(b2.x, b2.y);
      g.lineTo(b1.x, b1.y);
      g.closePath();
      g.fill();
      // Sediment seam.
      g.strokeStyle = 'rgba(12,8,26,0.22)';
      g.lineWidth = 0.6 * scale;
      g.beginPath();
      g.moveTo(b1.x, b1.y);
      g.lineTo(b2.x, b2.y);
      g.stroke();
    }
    // Contact-shadow gradient toward the base of the cliff.
    const gr = g.createLinearGradient(0, Math.min(pa.y, pb.y), 0, Math.max(pa0.y, pb0.y));
    gr.addColorStop(0, 'rgba(12,8,26,0)');
    gr.addColorStop(1, 'rgba(12,8,26,0.38)');
    g.fillStyle = gr;
    g.fillRect(
      Math.min(pa.x, pb.x, pa0.x, pb0.x),
      Math.min(pa.y, pb.y),
      Math.abs(pb.x - pa.x) + 2,
      Math.max(pa0.y, pb0.y) - Math.min(pa.y, pb.y) + 2,
    );
    g.restore();
  }

  /**
   * Draw the ground columns inside the viewport, far to near, at screen
   * resolution. The cached chunk bitmaps are one projected pixel per pixel,
   * so at a close zoom they magnify into mush; these columns are redrawn as
   * vector art every frame and stay sharp.
   */
  private drawLiveTerrain(): void {
    const { ctx, camera } = this;
    const world = this.sim.world;
    const halfW = camera.viewW / 2 / camera.zoom;
    const halfH = camera.viewH / 2 / camera.zoom;
    const left = camera.cx - halfW;
    const right = camera.cx + halfW;
    const top = camera.cy - halfH;
    // A tall column rises above its base tile, so the band of bases that can
    // reach the viewport extends further down-screen than the viewport does.
    const bottom = camera.cy + halfH + world.maxHeight * TILE_Z;
    const toUV = (sx: number, sy: number) => {
      const a = sx / (TILE_W / 2);
      const b = sy / (TILE_H / 2);
      return { u: (a + b) / 2, v: (b - a) / 2 };
    };
    const corners = [toUV(left, top), toUV(right, top), toUV(left, bottom), toUV(right, bottom)];
    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    for (const c of corners) {
      uMin = Math.min(uMin, c.u);
      uMax = Math.max(uMax, c.u);
      vMin = Math.min(vMin, c.v);
      vMax = Math.max(vMax, c.v);
    }
    const u0 = Math.max(0, Math.floor(uMin) - 1);
    const u1 = Math.min(world.size - 1, Math.ceil(uMax) + 1);
    const v0 = Math.max(0, Math.floor(vMin) - 1);
    const v1 = Math.min(world.size - 1, Math.ceil(vMax) + 1);
    // A very wide band is cheaper from the cached bitmaps.
    if (u1 < u0 || v1 < v0 || (u1 - u0) * (v1 - v0) > 5200) {
      this.terrainLayer.draw(ctx, camera);
      return;
    }
    const projector: TerrainProjector = (x, y, z) => {
      const p = project(x, y, z);
      return camera.toScreen(p.sx, p.sy);
    };
    const scale = camera.zoom;
    for (let sum = u0 + v0; sum <= u1 + v1; sum++) {
      for (let u = Math.max(u0, sum - v1); u <= Math.min(u1, sum - v0); u++) {
        this.drawColumnV(ctx, u, sum - u, projector, scale);
      }
    }
  }

  // ── Orbit band ─────────────────────────────────────────────────────────

  /**
   * The body on screen. The disc keeps a readable size instead of following
   * the world's pixel size, so a small asteroid and a big planet both read
   * as a world at orbit zoom. It grows as you dive in, so the planet you
   * leave becomes the ground you land on.
   */
  private orbitDisc(): { p: { x: number; y: number }; r: number } {
    const s = this.sim.world.size;
    const mid = this.toView(s / 2, s / 2);
    const p = this.camera.toScreen(...projXY(mid.x, mid.y, 0));
    const t = Math.max(
      0,
      Math.min(1, (this.camera.zoom - ORBIT_ZOOM) / (BAND_ORBIT_MAX - ORBIT_ZOOM)),
    );
    const r = Math.min(this.camera.viewW, this.camera.viewH) * (0.24 + 0.3 * t);
    return { p, r };
  }

  /**
   * The body as one planet: lit hemisphere, terminator, air rim and a few
   * mottled patches. A handful of arcs and gradients, so it stays cheap.
   */
  private drawOrbitBody(alpha: number, daylight: number): void {
    const { ctx, sim } = this;
    const { p, r } = this.orbitDisc();
    if (r < 6) return;

    const base = this.tinted(Material.Regolith, 0);
    const sky = mixColor(sim.body.palette.skyNight, sim.body.palette.sky, daylight);
    const light = 0.62 + 0.38 * daylight;
    const lit = mixColor(base, '#ffffff', 0.12 * light);
    const mid = mixColor(base, '#000000', 0.28 / light);
    const deep = mixColor(base, '#000000', 0.62);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Air rim: a few soft strokes just outside the disc.
    ctx.strokeStyle = sky;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = alpha * (0.16 - i * 0.045);
      ctx.lineWidth = r * (0.05 + i * 0.03);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (1.005 + i * 0.028), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;

    // Body, lit from the upper left.
    const body = ctx.createRadialGradient(
      p.x - r * 0.34,
      p.y - r * 0.4,
      r * 0.08,
      p.x,
      p.y,
      r * 1.02,
    );
    body.addColorStop(0, lit);
    body.addColorStop(0.52, mixColor(base, '#000000', 0.16));
    body.addColorStop(1, deep);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();

    // Surface patches, clipped to the disc, seeded by nothing so they are
    // stable frame to frame.
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < 7; i++) {
      const a = hash2(i, 11, 0x9e37) * Math.PI * 2;
      const rr = r * (0.12 + hash2(i, 23, 0x51ed) * 0.6);
      const px = p.x + Math.cos(a) * rr;
      const py = p.y + Math.sin(a) * rr * 0.92;
      const rad = r * (0.08 + hash2(i, 31, 0x27d4) * 0.2);
      // Soft-edged patches: a hard circle reads as a sticker, not terrain.
      ctx.globalAlpha = alpha * 0.2;
      const patch = ctx.createRadialGradient(px, py, 0, px, py, rad);
      patch.addColorStop(0, i % 2 ? mid : mixColor(lit, '#ffffff', 0.3));
      patch.addColorStop(0.6, i % 2 ? mid : mixColor(lit, '#ffffff', 0.3));
      patch.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = patch;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    // Terminator: the night side falls away toward the lower right.
    ctx.globalAlpha = alpha;
    const term = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
    term.addColorStop(0, 'rgba(0,0,0,0)');
    term.addColorStop(0.5, 'rgba(0,0,0,0.1)');
    term.addColorStop(1, `rgba(0,0,0,${0.62 - daylight * 0.1})`);
    ctx.fillStyle = term;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    ctx.restore();

    // Crisp rim, so the disc does not melt into space.
    ctx.globalAlpha = alpha * 0.45;
    ctx.strokeStyle = mixColor(sky, '#ffffff', 0.3);
    ctx.lineWidth = Math.max(1, r * 0.006);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Rover, landing site and structures as dots on the disc, at true tiles. */
  private drawOrbitMarkers(alpha: number): void {
    const { ctx, sim } = this;
    const { p: centre, r } = this.orbitDisc();
    const size = sim.world.size;
    // One tile maps to the same spot on the disc at every zoom: the same
    // world coordinates, seen from further away.
    const at = (x: number, y: number): { x: number; y: number } => ({
      x: centre.x + (x / size - 0.5) * r * 1.84,
      y: centre.y + (y / size - 0.5) * r * 1.84,
    });
    const dot = (x: number, y: number, colour: string, s: number): void => {
      const q = at(x, y);
      ctx.beginPath();
      ctx.arc(q.x, q.y, s, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
    };

    ctx.save();
    ctx.globalAlpha = alpha;
    // Landing site: a small open ring, so home is findable.
    const hp = at(sim.landingSite.x, sim.landingSite.y);
    ctx.strokeStyle = 'rgba(255,217,138,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hp.x, hp.y, 5, 0, Math.PI * 2);
    ctx.stroke();

    for (const st of sim.structures) dot(st.pos.x, st.pos.y, 'rgba(125,214,232,0.9)', 2.4);
    for (const a of sim.anomalies) dot(a.pos.x, a.pos.y, 'rgba(255,138,61,0.85)', 2);

    // The rover, with a soft pulse so it is easy to spot.
    const rp = at(sim.rover.renderPos.x, sim.rover.renderPos.y);
    const pulse = 0.55 + 0.45 * Math.sin(this.renderTime * 3);
    const glow = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, 12);
    glow.addColorStop(0, `rgba(255,255,255,${0.55 * pulse})`);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Draw one full frame of the mission scene. */
  draw(): void {
    const { ctx, camera, sim } = this;
    const world = sim.world;
    const daylight = sim.daylight();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;

    // Advance render-only ambient life (particles + critters) and adapt the
    // backing resolution to the real frame interval.
    const _now = nowMs();
    const frameMs = _now - this.lastDrawMs;
    this.updateAmbient(Math.min(0.05, frameMs / 1000));
    if (this.lastDrawMs > 0) this.tuneQuality(frameMs, _now);
    this.lastDrawMs = _now;

    // ── Zoom bands ──────────────────────────────────────────────────────
    // Orbit, atmosphere and surface are three layers of one zoom range, not
    // three scenes. Each fades into the next over the band edge, so a wheel
    // or pinch sweep from the body to the ground has no pop.
    camera.smooth(Math.min(0.05, frameMs / 1000));
    // 1 in orbit, 0 at the atmosphere edge: the planet disc cross-fades in.
    const discA = 1 - zoomFade(0.95, BAND_ORBIT_MAX, camera.zoom);
    const terrainA = 1 - discA;
    // Looking down through air: strongest just above orbit, gone at the top.
    const hazeA = (1 - zoomFade(BAND_ATMOSPHERE_MAX, BAND_ORBIT_MAX, camera.zoom)) * terrainA;
    const showEntities = discA < 0.6;

    // Sky: vertical gradient from deep space down to the horizon tint. In
    // orbit the sky becomes space, so the body reads as a world, not a map.
    let horizon = mixColor(sim.body.palette.skyNight, sim.body.palette.sky, daylight);
    if (discA > 0) horizon = mixColor(horizon, '#07060f', discA);
    const zenith = shadeCss2(horizon, 0.38);
    const grad = ctx.createLinearGradient(0, 0, 0, camera.viewH);
    grad.addColorStop(0, zenith);
    grad.addColorStop(1, horizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, camera.viewW, camera.viewH);
    const starAlpha = 0.25 + (1 - daylight) * 0.75;
    for (const st of this.stars) {
      ctx.globalAlpha = st.a * starAlpha;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(st.x * camera.viewW, st.y * camera.viewH * 0.9, st.r, st.r);
    }
    ctx.globalAlpha = 1;

    // The whole body, as one disc, behind the ground layer.
    if (discA > 0.01) this.drawOrbitBody(discA, daylight);

    // Camera follow (in view space, on the smoothed surface).
    const rover = sim.rover;
    const rz = this.roverZ();
    const rv = this.toView(rover.renderPos.x, rover.renderPos.y);
    // Glide the drawn position toward the simulated one. A 10 Hz tile step
    // arrives here as one jump; this spreads it over the frames in between.
    if (!this.visualPos) this.visualPos = { x: rv.x, y: rv.y };
    const glide = Math.min(1, Math.max(0.2, frameMs / 40));
    this.visualPos.x += (rv.x - this.visualPos.x) * glide;
    this.visualPos.y += (rv.y - this.visualPos.y) * glide;
    const vp = this.visualPos;
    // A fresh landing unpacks the rover from the lander deck. The timeline is
    // presentation only; the simulation rover is already on its tile.
    updateRoverDeploy(Math.min(0.05, frameMs / 1000));
    const unpacking = roverDeployState();
    let drawV = vp;
    let drawZ = rz;
    let stow = 1;
    if (unpacking) {
      const pose = roverDeployPose(unpacking);
      drawV = this.toView(pose.x, pose.y);
      drawZ = this.surfaceZ(pose.x, pose.y) + pose.lift / TILE_Z;
      stow = pose.stow;
    }
    if (camera.follow) {
      const p = project(drawV.x, drawV.y, drawZ);
      camera.cx += (p.sx - camera.cx) * 0.2;
      camera.cy += (p.sy - camera.cy) * 0.2;
    }

    // Keep the camera on the body while zoomed out, then draw the ground.
    if (discA > 0.01) {
      const s = sim.world.size;
      const mid = this.toView(s / 2, s / 2);
      const c = project(mid.x, mid.y, 0);
      const a = project(0, 0, 0);
      const b = project(s, s, 0);
      const r = Math.max(Math.abs(b.sx - a.sx), Math.abs(b.sy - a.sy)) / 2;
      camera.bounds = { cx: c.sx, cy: c.sy, r: Math.max(24, r * 1.2) };
    } else if (camera.bounds) {
      camera.bounds = null;
    }
    camera.clamp();

    // Terrain in painter order. Cached chunk bitmaps are baked at one
    // projected pixel each, so the default zoom magnifies them 3x and the
    // ground turns to mush. Close in, draw only the visible columns instead:
    // they are vector art, so every tile stays sharp at any zoom.
    if (camera.zoom >= LIVE_TERRAIN_ZOOM) {
      this.drawLiveTerrain();
    } else if (terrainA > 0.01) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = terrainA;
      this.terrainLayer.draw(ctx, camera);
      ctx.globalAlpha = prevAlpha;
    }

    // Atmosphere: a soft haze over the ground while we look down through it.
    if (hazeA > 0.01) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = 0.16 * hazeA;
      ctx.fillStyle = horizon;
      ctx.fillRect(0, 0, camera.viewW, camera.viewH);
      ctx.globalAlpha = prevAlpha;
    }

    // Power grid: faint energised links from sources out to what they feed.
    this.drawPowerLinks(daylight);

    // Facing-tile / mining highlights on the smoothed surface.
    const d = DIRS[rover.facing];
    const fx = rover.pos.x + d.x;
    const fy = rover.pos.y + d.y;
    if (world.isSolid(fx, fy)) {
      this.strokeTilePolygon(fx, fy, 'rgba(255,255,255,0.35)');
    }
    if (rover.mining) {
      const pulse = 0.35 + (Math.sin(sim.time * 10) + 1) * 0.2;
      this.strokeTilePolygon(rover.mining.pos.x, rover.mining.pos.y, `rgba(125,214,232,${pulse})`);
    }
    this.drawRoute(rover.renderPos);
    this.drawFormationRing();

    // Entities in view-space diagonal order.
    type Ent = { s: number; draw: () => void };
    const ents: Ent[] = [];
    for (const a of showEntities ? sim.anomalies : []) {
      if (world.height(a.pos.x, a.pos.y) < 0) continue;
      const av = this.toView(a.pos.x, a.pos.y);
      const az = this.surfaceZ(a.pos.x, a.pos.y);
      const p = camera.toScreen(...projXY(av.x, av.y, az + 0.55));
      ents.push({
        s: av.x + av.y,
        draw: () => drawAnomaly(ctx, p.x, p.y, camera.zoom, a, sim.time),
      });
    }
    for (const st of showEntities ? sim.structures : []) {
      const sv = this.toView(st.pos.x, st.pos.y);
      const sz = this.surfaceZ(st.pos.x, st.pos.y);
      // Lander rigs put their feet on their own ground line, so they stand on
      // the tile itself. Vector structures are drawn from a raised baseline.
      const lift = getLanderKit(st.type) ? 0 : 0.55;
      const p = camera.toScreen(...projXY(sv.x, sv.y, sz + lift));
      const powered = sim.powered.has(st.id);
      ents.push({
        s: sv.x + sv.y,
        draw: () => drawStructure(ctx, p.x, p.y, camera.zoom, st, sim.time, daylight, powered),
      });
    }
    if (this.showRover && showEntities) {
      const p = camera.toScreen(...projXY(drawV.x, drawV.y, drawZ));
      const screenFacing = (((rover.facing - this.rotation) % 4) + 4) % 4;
      const shortestTurn = ((screenFacing - this.visualFacing + 6) % 4) - 2;
      // Snap the drawn heading around in about 130 ms, then lean through the
      // turn, so a tap on the pad reads as a real turn, not a slide.
      this.visualFacing += shortestTurn * Math.min(1, Math.max(0.12, frameMs / 60));
      const shown = ((Math.round(this.visualFacing) % 4) + 4) % 4;
      const turnLean = Math.max(-0.22, Math.min(0.22, (this.visualFacing - shown) * 0.26));
      ents.push({
        s: drawV.x + drawV.y,
        draw: () => drawRover(ctx, p.x, p.y, camera.zoom, rover, daylight, shown as 0 | 1 | 2 | 3, this.renderTime, turnLean, stow),
      });
    }
    // Wind strength for flora sway — stiffens in dust weather.
    const windMag = Math.hypot(this.ambient.wind.x, this.ambient.wind.y);
    const stormy = sim.weather != null && (sim.weather.type === 'dust-storm' || sim.weather.type === 'dust-devil');
    const sway = (0.5 + windMag * 2.4) * (stormy ? 2.6 : 1);
    // Swaying flora — depth-sorted, biased just behind same-tile creatures.
    for (const f of showEntities ? this.flora : []) {
      const fv = this.toView(f.x, f.y);
      const fz = this.surfaceZ(f.x, f.y);
      const p = camera.toScreen(...projXY(fv.x, fv.y, fz + 0.5));
      ents.push({ s: fv.x + fv.y - 0.01, draw: () => this.drawFlora(ctx, p.x, p.y, camera.zoom, f, this.renderTime, sway) });
    }
    // Ambient critters wander the surface — depth-sorted with everything else.
    for (const c of showEntities ? this.critters : []) {
      const cv = this.toView(c.x, c.y);
      const cz = this.surfaceZ(c.x, c.y);
      const p = camera.toScreen(...projXY(cv.x, cv.y, cz + 0.5));
      ents.push({ s: cv.x + cv.y, draw: () => this.drawCritter(ctx, p.x, p.y, camera.zoom, c, this.renderTime) });
    }
    ents.sort((a, b) => a.s - b.s);
    for (const e of ents) e.draw();

    // In orbit the vehicle is a dot on the body, at its true coordinates.
    if (discA > 0.05) this.drawOrbitMarkers(discA);

    // Chunks are the authoritative terrain image. Do not redraw a second,
    // moving terrain layer over the rover: that made slopes pop in/out while
    // the camera followed, which read as voxels appearing and disappearing.
    // Hosts that need true occlusion can opt into a depth-aware renderer;
    // the lightweight canvas path keeps the playable rover consistently clear.

    // Airborne motes, weather and flyers belong to the surface band.
    if (discA < 0.5) {
      this.drawParticles();
      this.drawWeather(daylight);
    }

    // Flyers wheel overhead, above the scene (dimmed by night with the rest).
    for (const fl of showEntities ? this.flyers : []) {
      const fx = fl.cx + Math.cos(fl.a) * fl.r;
      const fy = fl.cy + Math.sin(fl.a) * fl.r;
      const fvw = this.toView(fx, fy);
      const fz = this.surfaceZ(fl.cx, fl.cy) + fl.z;
      const p = camera.toScreen(...projXY(fvw.x, fvw.y, fz));
      this.drawFlyer(ctx, p.x, p.y, camera.zoom, fl, this.renderTime);
    }

    // Night tint. The orbit disc brings its own terminator.
    if (daylight < 1 && discA < 0.5) {
      ctx.fillStyle = `rgba(10,8,30,${(1 - daylight) * 0.45})`;
      ctx.fillRect(0, 0, camera.viewW, camera.viewH);
    }

    // Cargo rockets climb over everything — their flame lights the night.
    for (const l of showEntities ? this.sim.launches : []) {
      const lv = this.toView(l.pos.x, l.pos.y);
      const lz = this.surfaceZ(l.pos.x, l.pos.y);
      const p = camera.toScreen(...projXY(lv.x, lv.y, lz + 0.55));
      drawLaunch(ctx, p.x, p.y, camera.zoom, sim.time - l.t);
    }
  }

  /** Weather rendering: vortices, haze, aurora, meteor strikes, fog. */
  private drawWeather(daylight: number): void {
    const { ctx, camera, sim } = this;
    const t = sim.time;

    // Meteor strike flashes + incoming streaks (recent impacts on the sim).
    for (const imp of sim.impacts) {
      const age = t - imp.t;
      const a = Math.max(0, 1 - age / 1.1);
      const iv = this.toView(imp.pos.x, imp.pos.y);
      const iz = this.surfaceZ(imp.pos.x, imp.pos.y);
      const p = camera.toScreen(...projXY(iv.x, iv.y, iz));
      if (age < 0.35) {
        // Incoming streak from the upper right.
        ctx.strokeStyle = `rgba(210,236,255,${a})`;
        ctx.lineWidth = 2 * camera.zoom * (1 - age * 2);
        ctx.beginPath();
        ctx.moveTo(p.x + 80 * camera.zoom * (0.35 - age) * 4, p.y - 130 * camera.zoom * (0.35 - age) * 4);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      // Flash + dust ring.
      const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 22 * camera.zoom * (0.4 + age));
      g.addColorStop(0, `rgba(232,246,255,${a * 0.8})`);
      g.addColorStop(0.4, `rgba(150,196,220,${a * 0.35})`);
      g.addColorStop(1, 'rgba(150,196,220,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 24 * camera.zoom * (0.4 + age), 0, Math.PI * 2);
      ctx.fill();
    }

    const w = sim.weather;
    if (!w) return;
    const i = w.intensity;

    switch (w.type) {
      case 'dust-devil': {
        if (!w.pos) break;
        const dv = this.toView(w.pos.x, w.pos.y);
        const dz = this.surfaceZ(w.pos.x, w.pos.y);
        const p = camera.toScreen(...projXY(dv.x, dv.y, dz));
        const s = camera.zoom;
        // Swirling stacked ellipses, wider toward the top.
        for (let k = 0; k < 7; k++) {
          const frac = k / 6;
          const wob = Math.sin(t * 7 + k * 1.7) * 3 * s;
          const rx = (5 + frac * 13) * s;
          ctx.strokeStyle = `rgba(226,190,140,${0.5 - frac * 0.32})`;
          ctx.lineWidth = 2.2 * s * (1 - frac * 0.4);
          ctx.beginPath();
          ctx.ellipse(p.x + wob, p.y - (6 + frac * 44) * s, rx, rx * 0.38, 0, t * 5 + k, t * 5 + k + Math.PI * 1.4);
          ctx.stroke();
        }
        // Kicked-up dust at the base.
        ctx.fillStyle = 'rgba(226,190,140,0.30)';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 2 * s, 10 * s, 4 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'dust-storm': {
        // Moving haze bands + a global sandy tint.
        ctx.fillStyle = `rgba(214,150,80,${0.16 * i})`;
        ctx.fillRect(0, 0, camera.viewW, camera.viewH);
        for (let k = 0; k < 3; k++) {
          const y = ((t * (26 + k * 14) + k * 220) % (camera.viewH + 240)) - 120;
          const g = ctx.createLinearGradient(0, y - 70, 0, y + 70);
          g.addColorStop(0, 'rgba(222,160,92,0)');
          g.addColorStop(0.5, `rgba(222,160,92,${0.14 * i})`);
          g.addColorStop(1, 'rgba(222,160,92,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, y - 70, camera.viewW, 140);
        }
        break;
      }
      case 'solar-storm': {
        // Aurora curtains at the top of the frame + a faint flicker.
        for (let k = 0; k < 3; k++) {
          const x0 = camera.viewW * (0.12 + k * 0.3) + Math.sin(t * 0.8 + k * 2) * 40;
          const flick = 0.5 + Math.sin(t * (6 + k)) * 0.3;
          const g = ctx.createLinearGradient(x0, 0, x0 + 30, camera.viewH * 0.45);
          g.addColorStop(0, `rgba(120,255,200,${0.20 * i * flick})`);
          g.addColorStop(0.6, `rgba(150,120,255,${0.10 * i * flick})`);
          g.addColorStop(1, 'rgba(150,120,255,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(x0 - 45, 0);
          ctx.lineTo(x0 + 65, 0);
          ctx.lineTo(x0 + 25, camera.viewH * 0.45);
          ctx.lineTo(x0 - 15, camera.viewH * 0.45);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }
      case 'cryo-fog': {
        // Low drifting fog banks.
        for (let k = 0; k < 3; k++) {
          const y = camera.viewH * (0.45 + k * 0.18) + Math.sin(t * 0.5 + k * 2.4) * 14;
          const g = ctx.createLinearGradient(0, y - 40, 0, y + 40);
          g.addColorStop(0, 'rgba(205,230,252,0)');
          g.addColorStop(0.5, `rgba(205,230,252,${0.13 * i})`);
          g.addColorStop(1, 'rgba(205,230,252,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, y - 40, camera.viewW, 80);
        }
        ctx.fillStyle = `rgba(200,225,250,${0.08 * i * (0.5 + daylight * 0.5)})`;
        ctx.fillRect(0, 0, camera.viewW, camera.viewH);
        break;
      }
      default:
        break;
    }
  }

  // ── Ambient life (render-only) ────────────────────────────────────────

  private ambientProfile(): AmbientProfile {
    // The survey field keeps wind-borne motes. Wandering creatures and
    // grass tufts are not part of this scene.
    const profile = this.ambientForBody();
    return { ...profile, life: 0, flora: 0, flyer: false };
  }

  private ambientForBody(): AmbientProfile {
    switch (this.sim.body.id) {
      case 'mars':
        return { count: 32, color: '#e6b070', wind: { x: 0.4, y: 0.14 }, size: 1.6, life: 6, flora: 8, flyer: true };
      case 'io':
        return { count: 28, color: '#f0d24a', wind: { x: 0.22, y: 0.3 }, size: 1.5, life: 5, flora: 4, flyer: true };
      case 'bennu':
        return { count: 20, color: '#b0a898', wind: { x: 0.12, y: 0.06 }, size: 1.3, life: 3, flora: 0, flyer: false };
      case 'europa':
        return { count: 26, color: '#dff0ff', wind: { x: 0.06, y: 0.04 }, size: 1.4, sparkle: true, life: 4, flora: 4, flyer: false };
      case 'ceres':
        return { count: 22, color: '#e6ddff', wind: { x: 0.08, y: 0.05 }, size: 1.3, sparkle: true, life: 4, flora: 3, flyer: false };
      case 'moon':
        return { count: 14, color: '#d8d2e0', wind: { x: 0.05, y: 0.03 }, size: 1.2, life: 3, flora: 0, flyer: false };
      default:
        return { count: 20, color: '#d8ccb0', wind: { x: 0.2, y: 0.1 }, size: 1.4, life: 5, flora: 5, flyer: true };
    }
  }

  private spawnCritters(): void {
    const world = this.sim.world;
    const r = this.sim.rover.pos;
    let placed = 0;
    let tries = 0;
    const want = this.ambient.life;
    while (placed < want && tries < 400) {
      tries++;
      const a = Math.random() * Math.PI * 2;
      const d = 4 + Math.random() * 10;
      const x = Math.round(r.x + Math.cos(a) * d);
      const y = Math.round(r.y + Math.sin(a) * d);
      if (!world.isSolid(x, y)) continue;
      const kind: 0 | 1 = Math.random() < 0.5 ? 0 : 1;
      this.critters.push({
        x, y, tx: x, ty: y, hx: x, hy: y,
        wait: 0.5 + Math.random() * 2,
        hue: 90 + Math.random() * 65,
        bob: Math.random() * 6.28,
        kind,
        scale: 0.8 + Math.random() * 0.5,
      });
      placed++;
    }
  }

  private spawnFlora(): void {
    const world = this.sim.world;
    const r = this.sim.rover.pos;
    const want = this.ambient.flora;
    let placed = 0;
    let tries = 0;
    while (placed < want && tries < 500) {
      tries++;
      this.flora.push(this.makeFloraNear(r));
      // makeFloraNear may reuse the rover tile if no better spot; accept it.
      placed++;
      if (tries > world.size * 4) break;
    }
  }

  private makeFloraNear(r: { x: number; y: number }): Flora {
    const world = this.sim.world;
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 2 + Math.random() * 12;
      const x = Math.round(r.x + Math.cos(a) * d);
      const y = Math.round(r.y + Math.sin(a) * d);
      if (!world.isSolid(x, y)) continue;
      return {
        x, y,
        phase: Math.random() * 6.28,
        h: 0.7 + Math.random() * 0.6,
        hue: this.ambient.sparkle ? 190 + Math.random() * 30 : 95 + Math.random() * 55,
        kind: Math.random() < 0.7 ? 0 : 1,
      };
    }
    return { x: r.x, y: r.y, phase: 0, h: 1, hue: 110, kind: 0 };
  }

  private spawnFlyers(): void {
    if (!this.ambient.flyer) return;
    const r = this.sim.rover.pos;
    const n = 1 + (Math.random() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      this.flyers.push({
        a: Math.random() * Math.PI * 2,
        r: 7 + Math.random() * 6,
        cx: r.x,
        cy: r.y,
        z: 6 + Math.random() * 4,
        speed: 0.3 + Math.random() * 0.25,
        flap: Math.random() * 6.28,
      });
    }
  }

  private spawnParticle(rover: { x: number; y: number }, wind: { x: number; y: number }, R: number): Particle {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * R;
    return {
      x: rover.x + Math.cos(a) * d - wind.x * R * 0.35,
      y: rover.y + Math.sin(a) * d - wind.y * R * 0.35,
      h: 0.3 + Math.random() * 2.6,
      tw: Math.random() * 6.28,
      alpha: 0.22 + Math.random() * 0.4,
    };
  }

  private updateAmbient(dt: number): void {
    this.renderTime += dt;
    const world = this.sim.world;
    const rover = this.sim.rover.renderPos;
    const prof = this.ambient;
    const w = this.sim.weather;
    const storm = w != null && (w.type === 'dust-storm' || w.type === 'dust-devil');
    const target = Math.round(prof.count * (storm ? 2 : 1));
    const R = 16;
    const wind = { x: prof.wind.x * (storm ? 2.4 : 1), y: prof.wind.y * (storm ? 2.4 : 1) };

    while (this.particles.length < target) this.particles.push(this.spawnParticle(rover, wind, R));
    if (this.particles.length > target) this.particles.length = target;
    for (const p of this.particles) {
      p.x += wind.x * dt;
      p.y += wind.y * dt;
      p.h += Math.sin((p.tw + this.sim.time) * 1.5) * dt * 0.4;
      if (p.h < 0.2) p.h = 0.2;
      const dx = p.x - rover.x;
      const dy = p.y - rover.y;
      if (dx * dx + dy * dy > (R + 3) * (R + 3)) Object.assign(p, this.spawnParticle(rover, wind, R));
    }

    for (const c of this.critters) {
      const dxx = c.tx - c.x;
      const dyy = c.ty - c.y;
      if (Math.abs(dxx) < 0.03 && Math.abs(dyy) < 0.03) {
        c.x = c.tx;
        c.y = c.ty;
        c.wait -= dt;
        if (c.wait <= 0) {
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => Math.random() - 0.5);
          // Skittish: when the rover crowds in, bolt away from it and roam
          // a little further from home; otherwise amble at random.
          const near = Math.hypot(rover.x - c.tx, rover.y - c.ty) < 3.5;
          if (near) {
            dirs.sort(
              (a, b) =>
                Math.hypot(rover.x - (c.tx + b[0]), rover.y - (c.ty + b[1])) -
                Math.hypot(rover.x - (c.tx + a[0]), rover.y - (c.ty + a[1])),
            );
          }
          c.wait = 1 + Math.random();
          const reach = near ? 8 : 5;
          for (const [ex, ey] of dirs) {
            const nx = c.tx + ex;
            const ny = c.ty + ey;
            if (!world.isSolid(nx, ny)) continue;
            if (Math.abs(nx - c.hx) + Math.abs(ny - c.hy) > reach) continue;
            if (Math.abs(world.height(nx, ny) - world.height(c.tx, c.ty)) > 2) continue;
            c.tx = nx;
            c.ty = ny;
            c.wait = near ? 0.15 + Math.random() * 0.4 : 0.6 + Math.random() * 2.4;
            break;
          }
        }
      } else {
        const sp = (this.critters.length && Math.hypot(rover.x - c.tx, rover.y - c.ty) < 3.5 ? 3.4 : 1.7) * dt;
        c.x += Math.sign(dxx) * Math.min(Math.abs(dxx), sp);
        c.y += Math.sign(dyy) * Math.min(Math.abs(dyy), sp);
      }
    }

    // Flora stays put but recycles to hug the rover as it roams.
    for (const f of this.flora) {
      if (Math.hypot(f.x - rover.x, f.y - rover.y) > 20) {
        Object.assign(f, this.makeFloraNear(rover));
      }
    }

    // Flyers wheel around a point that lazily tracks the rover.
    for (const fl of this.flyers) {
      fl.a += fl.speed * dt;
      fl.cx += (rover.x - fl.cx) * 0.4 * dt;
      fl.cy += (rover.y - fl.cy) * 0.4 * dt;
    }
  }

  /** Cyan ground ring on the nearest crystal spire inside scanner range. */
  private drawFormationRing(): void {
    const { ctx, camera, sim } = this;
    const rover = sim.rover;
    const reach = rover.stats.scanRadius;
    if (reach <= 0) return;
    let best: { x: number; y: number; d: number } | null = null;
    for (const a of sim.anomalies) {
      if (a.type !== 'crystal-formation') continue;
      const d = Math.hypot(a.pos.x - rover.renderPos.x, a.pos.y - rover.renderPos.y);
      if (d > reach) continue;
      if (!best || d < best.d) best = { x: a.pos.x, y: a.pos.y, d };
    }
    if (!best) return;
    const av = this.toView(best.x, best.y);
    const az = this.surfaceZ(best.x, best.y);
    const p = camera.toScreen(...projXY(av.x, av.y, az + 0.04));
    const pulse = 0.62 + 0.38 * Math.sin(this.renderTime * 2.6);
    const rx = TILE_W * camera.zoom * 0.58;
    const ry = TILE_H * camera.zoom * 0.58;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(110, 224, 240, ${0.9 * pulse})`;
    ctx.lineWidth = Math.max(2.2, camera.zoom * 0.85);
    ctx.shadowColor = 'rgba(120, 230, 245, 0.85)';
    ctx.shadowBlur = 16;
    ctx.stroke();
    ctx.restore();
  }

  private drawParticles(): void {
    const { ctx, camera } = this;
    const prof = this.ambient;
    const t = this.renderTime;
    // Motes are airborne — one surface reference for the whole field is
    // visually indistinguishable from sampling each and far cheaper.
    const rover = this.sim.rover.renderPos;
    const baseZ = this.surfaceZ(rover.x, rover.y);
    for (const p of this.particles) {
      const pv = this.toView(p.x, p.y);
      const s = camera.toScreen(...projXY(pv.x, pv.y, baseZ + p.h));
      if (s.x < -20 || s.y < -20 || s.x > camera.viewW + 20 || s.y > camera.viewH + 20) continue;
      const flick = 0.55 + 0.45 * Math.sin(p.tw + t * 3);
      ctx.globalAlpha = p.alpha * flick;
      ctx.fillStyle = prof.color;
      const r = prof.size * camera.zoom * 0.6;
      if (prof.sparkle) {
        ctx.fillRect(s.x - r, s.y - 0.4 * r, 2 * r, 0.8 * r);
        ctx.fillRect(s.x - 0.4 * r, s.y - r, 0.8 * r, 2 * r);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** A small wandering critter: chunky blob with eyes, antennae and a hop. */
  private drawCritter(g: CanvasRenderingContext2D, x: number, y: number, s: number, c: Critter, time: number): void {
    const moving = Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) > 0.03;
    // Hoppers (kind 1) spring higher and faster than grazers (kind 0).
    const rate = c.kind === 1 ? 9 : 6.5;
    const lift = c.kind === 1 ? 4.4 : 2.6;
    const hop = moving ? Math.abs(Math.sin(time * rate + c.bob)) : 0;
    const hue = c.hue | 0;
    g.save();
    g.translate(x, y - hop * lift * s * c.scale);
    g.scale(s * c.scale, s * c.scale);
    g.lineJoin = 'round';
    g.fillStyle = 'rgba(10,6,20,0.28)';
    g.beginPath();
    g.ellipse(0, 3.6 + hop * 3, 4.2, 1.8, 0, 0, Math.PI * 2);
    g.fill();
    const body = `hsl(${hue} 55% 58%)`;
    const dark = `hsl(${hue} 55% 40%)`;
    const squash = 1 + hop * 0.14;
    g.strokeStyle = 'rgba(20,12,32,0.5)';
    g.lineWidth = 0.7;
    // Antennae.
    g.strokeStyle = dark;
    g.beginPath();
    g.moveTo(-1.4, -3); g.lineTo(-2.2, -5.4);
    g.moveTo(1.4, -3); g.lineTo(2.2, -5.4);
    g.stroke();
    g.fillStyle = body;
    g.beginPath();
    g.arc(-2.2, -5.6, 0.7, 0, Math.PI * 2);
    g.arc(2.2, -5.6, 0.7, 0, Math.PI * 2);
    g.fill();
    // Body — grazers are round, hoppers taller.
    const bw = c.kind === 1 ? 3.6 : 4.4;
    const bh = c.kind === 1 ? 4.7 : 4.0;
    g.fillStyle = body;
    g.strokeStyle = 'rgba(20,12,32,0.5)';
    g.beginPath();
    g.ellipse(0, 0, bw, bh / squash, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Feet.
    g.fillStyle = dark;
    g.beginPath();
    g.ellipse(-1.9, 3.4, 1, 0.7, 0, 0, Math.PI * 2);
    g.ellipse(1.9, 3.4, 1, 0.7, 0, 0, Math.PI * 2);
    g.fill();
    // Eyes with a glance toward travel direction.
    const look = moving ? Math.sign(c.tx - c.x) * 0.45 : 0;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-1.4, -0.4, 1.3, 0, Math.PI * 2);
    g.arc(1.4, -0.4, 1.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#101018';
    g.beginPath();
    g.arc(-1.4 + look, -0.2, 0.6, 0, Math.PI * 2);
    g.arc(1.4 + look, -0.2, 0.6, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** A wind-swayed tuft of surface growth (or frost sprig on icy worlds). */
  private drawFlora(g: CanvasRenderingContext2D, x: number, y: number, s: number, f: Flora, time: number, sway: number): void {
    const bend = Math.sin(time * 1.3 + f.phase) * sway;
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const stalk = `hsl(${f.hue | 0} 45% 42%)`;
    const tip = `hsl(${f.hue | 0} 55% 60%)`;
    if (f.kind === 0) {
      // Blade cluster fanning out and bending downwind.
      g.strokeStyle = stalk;
      g.lineWidth = 0.6;
      for (const off of [-1.4, -0.5, 0.4, 1.3]) {
        const hh = (3.4 + f.h * 2) * (1 - Math.abs(off) * 0.12);
        g.beginPath();
        g.moveTo(off, 0);
        g.quadraticCurveTo(off + bend * 0.6, -hh * 0.6, off + off * 0.3 + bend, -hh);
        g.stroke();
      }
    } else {
      // Bulb on a stem — sways as one.
      const hh = 3.2 + f.h * 2;
      g.strokeStyle = stalk;
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(bend * 0.6, -hh * 0.6, bend, -hh);
      g.stroke();
      g.fillStyle = tip;
      g.beginPath();
      g.ellipse(bend, -hh - 0.6, 1.5, 1.9, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  /** A small silhouetted flyer with flapping wings, seen from below. */
  private drawFlyer(g: CanvasRenderingContext2D, x: number, y: number, s: number, fl: Flyer, time: number): void {
    const flap = Math.sin(time * 6 + fl.flap);
    const dir = Math.cos(fl.a) >= 0 ? 1 : -1; // face travel direction
    g.save();
    g.translate(x, y);
    g.scale(s * dir, s);
    g.fillStyle = 'rgba(30,26,40,0.62)';
    const span = 5;
    const droop = flap * 2.4;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(-span * 0.6, -1 - droop, -span, 1 - droop * 0.4);
    g.quadraticCurveTo(-span * 0.5, 0.6, 0, 1.1);
    g.quadraticCurveTo(span * 0.5, 0.6, span, 1 - droop * 0.4);
    g.quadraticCurveTo(span * 0.6, -1 - droop, 0, 0);
    g.fill();
    // Body.
    g.beginPath();
    g.ellipse(0, 0.4, 0.9, 1.6, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** Faint energised lines from power sources to the structures they feed. */
  private drawPowerLinks(daylight: number): void {
    const { ctx, camera, sim } = this;
    const structs = sim.structures;
    if (structs.length < 2) return;
    const emitters = structs.filter(
      (s) =>
        s.type === 'generator' ||
        (s.type === 'solar-array' && daylight > 0) ||
        (s.type === 'pylon' && sim.powered.has(s.id)),
    );
    if (emitters.length === 0) return;
    const screenOf = (st: { pos: Vec2 }): { x: number; y: number } => {
      const v = this.toView(st.pos.x, st.pos.y);
      const z = this.surfaceZ(st.pos.x, st.pos.y);
      return camera.toScreen(...projXY(v.x, v.y, z + 0.35));
    };
    const t = this.renderTime;
    const lw = Math.max(0.6, camera.zoom * 0.7);
    ctx.save();
    ctx.lineCap = 'round';
    for (const s of structs) {
      if (!sim.powered.has(s.id)) continue;
      let best: (typeof structs)[number] | null = null;
      let bestD = Infinity;
      for (const e of emitters) {
        if (e.id === s.id) continue;
        const dd = Math.max(Math.abs(e.pos.x - s.pos.x), Math.abs(e.pos.y - s.pos.y));
        if (dd <= POWER_RANGE && dd < bestD) {
          bestD = dd;
          best = e;
        }
      }
      if (!best) continue;
      const a = screenOf(best);
      const b = screenOf(s);
      const flow = 0.4 + 0.35 * Math.sin(t * 3 - bestD);
      ctx.strokeStyle = `rgba(120,225,255,${0.16 + flow * 0.12})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      // Travelling spark hints at the direction of flow.
      const f = (t * 0.6 + s.pos.x * 0.13) % 1;
      ctx.fillStyle = 'rgba(190,240,255,0.85)';
      ctx.beginPath();
      ctx.arc(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, lw, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Rover z on the smoothed surface, interpolated during tile moves. */
  private roverZ(): number {
    const r = this.sim.rover;
    if (r.moveFrom) {
      const z0 = this.surfaceZ(r.moveFrom.x, r.moveFrom.y);
      const z1 = this.surfaceZ(r.pos.x, r.pos.y);
      return z0 + (z1 - z0) * r.moveT;
    }
    return this.surfaceZ(r.pos.x, r.pos.y);
  }

  private redrawOccluders(posV: Vec2, z: number): void {
    const { ctx, camera } = this;
    const eu = Math.round(posV.x);
    const ev = Math.round(posV.y);
    const s0 = eu + ev;
    const R = 7;
    const proj: TerrainProjector = (x, y, zz) => {
      const p = project(x, y, zz);
      return camera.toScreen(p.sx, p.sy);
    };
    for (let s = s0 + 1; s <= s0 + R; s++) {
      for (let u = eu - R; u <= eu + R; u++) {
        const v = s - u;
        if (Math.abs(v - ev) > R) continue;
        const h = this.heightV(u, v);
        if (h <= z + 0.5) continue; // cannot occlude the entity
        this.drawColumnV(ctx, u, v, proj, camera.zoom, true);
      }
    }
  }

  /** Dashed route and waypoint markers, projected onto the current surface. */
  private drawRoute(from: Vec2): void {
    if (this.route.length === 0) return;
    const { ctx, camera } = this;
    const points = [from, ...this.route].map(pos => {
      const v = this.toView(pos.x, pos.y);
      const z = this.surfaceZ(pos.x, pos.y) + 0.58;
      return camera.toScreen(...projXY(v.x, v.y, z));
    });
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(175,255,219,0.92)';
    ctx.lineWidth = Math.max(1.3, camera.zoom * 1.15);
    ctx.setLineDash([5 * camera.zoom, 5 * camera.zoom]);
    ctx.lineDashOffset = -this.renderTime * 16;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      const final = i === points.length - 1;
      ctx.fillStyle = final ? '#f6c96a' : '#a9f6d7';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2.6, camera.zoom * (final ? 3.5 : 2.6)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private strokeTilePolygon(x: number, y: number, style: string): void {
    const { ctx, camera } = this;
    const vv = this.toView(x, y);
    const u = Math.round(vv.x);
    const v = Math.round(vv.y);
    const h = this.heightV(u, v);
    if (h < 0) return;
    const cs = this.tileCorners(u, v, h);
    const pts = [
      project(u - 0.5, v - 0.5, cs[0]),
      project(u + 0.5, v - 0.5, cs[1]),
      project(u + 0.5, v + 0.5, cs[2]),
      project(u - 0.5, v + 0.5, cs[3]),
    ].map((p) => camera.toScreen(p.sx, p.sy));
    ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(1, camera.zoom);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();
  }

  /** World tile under a canvas-space point (front-most surface wins). */
  pickTile(canvasX: number, canvasY: number): Vec2 | null {
    const { camera } = this;
    const world = this.sim.world;
    const pr = camera.toProjected(canvasX, canvasY);
    const bx = pr.px / (TILE_W / 2);
    const by = pr.py / (TILE_H / 2);
    const u0 = Math.round((by + bx) / 2);
    const v0 = Math.round((by - bx) / 2);
    for (let k = world.maxHeight; k >= 0; k--) {
      const shift = (k * TILE_Z) / TILE_H;
      const cand = [
        { u: Math.round(u0 + shift), v: Math.round(v0 + shift) },
        { u: Math.floor(u0 + shift), v: Math.ceil(v0 + shift) },
        { u: Math.ceil(u0 + shift), v: Math.floor(v0 + shift) },
      ];
      for (const c of cand) {
        const h = this.heightV(c.u, c.v);
        if (h < 0) continue;
        const p = project(c.u, c.v, h);
        if (Math.abs(p.sx - pr.px) <= TILE_W / 2 && Math.abs(p.sy - pr.py) <= TILE_H / 2 + 2) {
          return this.toWorld(c.u, c.v);
        }
      }
    }
    return null;
  }

  /** Render a photo of the area around the rover; returns a JPEG data URL. */
  /** Claim world invalidation and rebuild caches; see `SceneView`. */
  activate(): void {
    this.sim.world.onColumnChange = (x, y) => {
      const v = this.toView(x, y);
      this.terrainLayer.invalidateViewColumn(Math.round(v.x), Math.round(v.y));
    };
    this.terrainLayer.invalidateAll();
    // One continuous range: the whole body in orbit up to a single tile.
    this.camera.minZoom = ORBIT_ZOOM;
    this.camera.maxZoom = SURFACE_MAX_ZOOM;
    this.camera.zoom = this.camera.clampZoomValue(this.camera.zoom);
    this.camera.zoomTarget = this.camera.zoom;
  }

  deactivate(): void {
    if (this.sim.world.onColumnChange) this.sim.world.onColumnChange = null;
  }

  /** The world tile at the centre of the viewport. */
  centreTile(): Vec2 {
    const centre = this.pickTile(this.cssW / 2, this.cssH / 2);
    if (centre) return centre;
    const r = this.sim.rover;
    return { x: r.pos.x, y: r.pos.y };
  }

  /** Point the camera at a tile in iso projection. */
  focusTile(tile: Vec2): void {
    const v = this.toView(tile.x, tile.y);
    this.camera.centerOnTile(v.x, v.y, Math.max(0, this.sim.world.height(tile.x, tile.y)));
  }

  capturePhoto(): string | null {
    if (typeof document === 'undefined') return null;
    const w = 480;
    const h = 320;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const saved = {
      cx: this.camera.cx,
      cy: this.camera.cy,
      zoom: this.camera.zoom,
      vw: this.camera.viewW,
      vh: this.camera.viewH,
      follow: this.camera.follow,
    };
    const savedCanvas = this.canvas;
    const savedCtx = this.ctx;
    const savedDpr = this.dpr;
    try {
      this.canvas = tmp;
      this.ctx = tmp.getContext('2d')!;
      this.dpr = 1;
      this.camera.viewW = w;
      this.camera.viewH = h;
      this.camera.zoom = 2.4;
      this.camera.follow = false;
      const r = this.sim.rover;
      const rv = this.toView(r.pos.x, r.pos.y);
      this.camera.centerOnTile(rv.x, rv.y, this.sim.world.height(r.pos.x, r.pos.y));
      this.draw();
      const c = this.ctx;
      const g = c.createRadialGradient(w / 2, h / 2, h / 3, w / 2, h / 2, h);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.45)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.font = '10px monospace';
      c.fillText(
        `${this.sim.body.name.toUpperCase()}  T+${this.sim.time.toFixed(0)}s  [${r.pos.x},${r.pos.y}]`,
        8,
        h - 8,
      );
      return tmp.toDataURL('image/jpeg', 0.85);
    } finally {
      this.canvas = savedCanvas;
      this.ctx = savedCtx;
      this.dpr = savedDpr;
      this.camera.cx = saved.cx;
      this.camera.cy = saved.cy;
      this.camera.zoom = saved.zoom;
      this.camera.viewW = saved.vw;
      this.camera.viewH = saved.vh;
      this.camera.follow = saved.follow;
    }
  }

  /** Paint a minimap of the whole body onto the given canvas (world-north up). */
  renderMinimap(target: HTMLCanvasElement): void {
    const world = this.sim.world;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(1, Math.floor(Math.min(target.width, target.height) / world.size));
    ctx.fillStyle = '#100b2c';
    ctx.fillRect(0, 0, target.width, target.height);
    for (let y = 0; y < world.size; y++) {
      for (let x = 0; x < world.size; x++) {
        const h = world.height(x, y);
        if (h < 0) continue;
        const m = world.surfaceMaterial(x, y);
        ctx.fillStyle = shade(this.tinted(m, 0), 0.5 + (h / world.maxHeight) * 0.7);
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    for (const a of this.sim.anomalies) {
      if (!a.scanned) continue;
      ctx.fillStyle = a.documented ? '#7bd88f' : '#7fd4ea';
      ctx.fillRect(a.pos.x * scale - 1, a.pos.y * scale - 1, scale + 2, scale + 2);
    }
    for (const st of this.sim.structures) {
      ctx.fillStyle = '#7ab8ff';
      ctx.fillRect(st.pos.x * scale - 1, st.pos.y * scale - 1, scale + 2, scale + 2);
    }
    const r = this.sim.rover;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(r.pos.x * scale - 1, r.pos.y * scale - 1, scale + 2, scale + 2);
  }
}

function projXY(x: number, y: number, z: number): [number, number] {
  const p = project(x, y, z);
  return [p.sx, p.sy];
}

function mixColor(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}

function shadeCss2(rgb: string, f: number): string {
  const m = rgb.match(/rgb\((\d+),(\d+),(\d+)\)/);
  if (!m) return rgb;
  return `rgb(${Math.round(+m[1] * f)},${Math.round(+m[2] * f)},${Math.round(+m[3] * f)})`;
}
