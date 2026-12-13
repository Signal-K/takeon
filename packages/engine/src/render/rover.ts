import type { ResourceKey, RoverState } from '../types.js';
import { shade } from './sprites.js';
import {
  DISH_FRAMES,
  TAU,
  TRACK_FRAMES,
  ROVER_RIG,
  ROVER_GROUND_Y,
  WHEEL_FRAMES,
  DAMAGE_FRAMES,
  beaconSheet,
  bogieSheet,
  chargeSheet,
  crateSheet,
  damageSheet,
  dishSheet,
  drawArm,
  getArmPose,
  getArmTool,
  hullSheet,
  mastSheet,
  proj,
  rtgSheet,
  scannerSheet,
  setRigHeading,
  solarSheet,
  tracksSheet,
  wheelSheet,
} from './rover-rig.js';

/**
 * The rover is a set of **modules**, and every module has its own sprite
 * sheet.
 *
 * A module is a part of the vehicle with one footprint in body space: the
 * chassis, a wheel, the solar deck, the dish, the mast, the arm, a crate,
 * the charge strip. Each one bakes its frames into a sheet (see
 * `rover-rig.ts`) and the painter only places those sheets. All modules use
 * one projection, so a wheel, the deck and the mast always agree on the
 * camera angle and on where the ground is.
 *
 * The part list is still the extension point: a part declares when it
 * applies, where it sits in the painter order and whether it rides the
 * suspension, so a host can add hardware with `registerRoverPart` without
 * forking the painter.
 */

export interface RoverPaintContext {
  rover: RoverState;
  /** Hull colour, guaranteed #rrggbb. */
  body: string;
  /** Screen-space facing after view rotation. */
  facing: 0 | 1 | 2 | 3;
  /** -1 when the sprite is mirrored (facing left). */
  flip: 1 | -1;
  /** Smooth render clock in seconds. */
  time: number;
  /** 0 = night, 1 = noon. */
  daylight: number;
  moving: boolean;
  mining: boolean;
  /** Wheel rotation angle. */
  spin: number;
  /** In-field mobility kit level, 0..3. */
  mobility: number;
  /** Manipulator arm level, 0..3 (longer arm with each fit). */
  armLevel: number;
  tracks: boolean;
  /** Battery / durability / hold as 0..1 fractions. */
  charge: number;
  integrity: number;
  load: number;
  /** Heaviest resource in the hold, for crate colour. */
  cargoTop: ResourceKey | null;
  has: { solar: boolean; rtg: boolean; camera: boolean; scanner: boolean; tool: boolean };
  /** 1 = fully unfolded. Tall hardware folds toward the deck below 1. */
  stow: number;
}

export interface RoverPart {
  id: string;
  /** Painter order; lower draws first. Defaults to 50. */
  order?: number;
  /** Sprung parts ride the suspension bob/tilt; the wheels and shadow do not. */
  sprung?: boolean;
  /**
   * Which body side the part sits on (+1 starboard, -1 near). A side part is
   * drawn behind the hull or in front of it, whichever side faces the camera
   * after the rig heading turns.
   */
  side?: 1 | -1;
  /**
   * Tall hardware (mast, dish, scanner, arm). When the rover is unpacked
   * folded, these fold down onto the deck instead of standing up.
   */
  tall?: boolean;
  when?(p: RoverPaintContext): boolean;
  draw(ctx: CanvasRenderingContext2D, p: RoverPaintContext): void;
}

/** Painter order for a part once the rig heading is applied. */
function orderFor(part: RoverPart, facing: 0 | 1 | 2 | 3): number {
  if (part.side) {
    // Headings 1 and 2 put the starboard side toward the camera.
    const nearSide = facing === 1 || facing === 2 ? 1 : -1;
    return part.side === nearSide ? 56 : 10;
  }
  if (part.id === 'tool-arm') {
    // The arm is on the near flank at headings 0 and 1. On the other two it
    // is round the back, so it goes behind the hull.
    return facing === 0 || facing === 1 ? 60 : 15;
  }
  return part.order ?? 50;
}

/** Rover render scale relative to a tile. */
export const ROVER_SCALE = 3.0;

const parts: RoverPart[] = [];

/** Add or replace a rover part (same id replaces). */
export function registerRoverPart(part: RoverPart): void {
  const i = parts.findIndex((p) => p.id === part.id);
  if (i >= 0) parts[i] = part;
  else parts.push(part);
}

export function unregisterRoverPart(id: string): boolean {
  const i = parts.findIndex((p) => p.id === id);
  if (i < 0) return false;
  parts.splice(i, 1);
  return true;
}

/** Current parts in painter order. */
export function listRoverParts(): RoverPart[] {
  return [...parts].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

/** Compose the paint context from live rover state. */
export function roverPaintContext(
  rover: RoverState,
  daylight: number,
  screenFacing: 0 | 1 | 2 | 3 | undefined,
  time: number,
): RoverPaintContext {
  const { spec, stats } = rover;
  const facing = screenFacing ?? rover.facing;
  const tracks = stats.grip >= 0.8;
  const moving = rover.moveFrom != null;
  let cargoTop: ResourceKey | null = null;
  let most = 0;
  for (const [res, qty] of Object.entries(rover.cargo) as [ResourceKey, number][]) {
    if ((qty ?? 0) > most) {
      most = qty ?? 0;
      cargoTop = res;
    }
  }
  return {
    rover,
    body: cssHex(spec.color || '#c8d6e5'),
    facing,
    flip: facing === 1 || facing === 2 ? -1 : 1,
    time,
    daylight,
    moving,
    mining: !!rover.mining,
    spin: time * (tracks ? 5 : 7),
    mobility: rover.upgrades?.mobility ?? 0,
    armLevel: (rover.upgrades as { arm?: number } | undefined)?.arm ?? 0,
    tracks,
    charge: stats.batteryCapacity > 0 ? rover.battery / stats.batteryCapacity : 0,
    integrity: stats.durabilityMax > 0 ? rover.durability / stats.durabilityMax : 1,
    load: stats.cargoCapacity > 0 ? rover.cargoUsed / stats.cargoCapacity : 0,
    cargoTop,
    stow: 1,
    has: {
      solar: stats.solarRate > 0,
      rtg: stats.rtgRate > 0,
      camera: stats.photoQuality > 0,
      scanner: stats.scanRadius > 0,
      tool: stats.miningPower > 0,
    },
  };
}

/**
 * Draw the rover at screen position (x, y) with camera zoom `s`.
 * Every module is a stamped sheet cell; nothing is drawn at a second angle.
 */
export function drawRover(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  rover: RoverState,
  daylight: number,
  screenFacing?: 0 | 1 | 2 | 3,
  time = 0,
  /** Small presentation-only lean while the vehicle turns between directions. */
  turnLean = 0,
  /** 1 = unfolded. Below 1 the rover is still packed, e.g. on a lander. */
  stow = 1,
): void {
  const p = roverPaintContext(rover, daylight, screenFacing, time);
  p.stow = Math.max(0, Math.min(1, stow));
  const ordered = listRoverParts()
    .map((part) => ({ part, order: orderFor(part, p.facing) }))
    .sort((a, b) => a.order - b.order)
    .map((e) => e.part);

  // Turn the body space into the heading: the whole rig, every sheet, now
  // faces the way the rover drives.
  setRigHeading(p.facing);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turnLean);
  ctx.scale(s * ROVER_SCALE, s * ROVER_SCALE);
  // `proj` keeps the ground line this far down the art space. Bake it out,
  // so a wheel sits exactly on the tile point the host anchors to.
  ctx.translate(0, -ROVER_GROUND_Y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const bob = p.moving ? Math.sin(p.time * 16) * 0.45 : Math.sin(p.time * 1.8) * 0.12;
  const tilt = p.moving ? Math.sin(p.time * 16) * 0.015 : 0;
  // Fold tall hardware about the deck line, so a packed rover reads as
  // stowed instead of squashed into the ground.
  const deck = proj(0, 0, ROVER_RIG.deckZ);
  const deckY = deck.y - ROVER_GROUND_Y;

  // One pass in heading order. A sprung part gets the chassis bob and tilt
  // around its own draw, so drivetrain and hull can interleave correctly.
  for (const part of ordered) {
    if (part.when && !part.when(p)) continue;
    ctx.save();
    if (part.sprung) {
      ctx.translate(0, bob);
      ctx.transform(1, 0, tilt, 1, 0, 0);
    }
    if (part.tall && p.stow < 0.999) {
      ctx.translate(deck.x, deckY);
      ctx.scale(1, Math.max(0.04, p.stow));
      ctx.translate(-deck.x, -deckY);
      // Packed hardware fades out, so the folded mast and arm do not lie as
      // loose sticks beside a fold-down hull.
      ctx.globalAlpha *=
        0.08 + 0.92 * Math.max(0, Math.min(1, (p.stow - 0.28) / 0.45));
    }
    part.draw(ctx, p);
    ctx.restore();
  }

  ctx.restore();
  setRigHeading(0);
}

// ── Frame helpers ───────────────────────────────────────────────────────

/** Place a module sheet cell at a body point, with no extra skew. */
function stamp(
  ctx: CanvasRenderingContext2D,
  sheet: { draw(c: CanvasRenderingContext2D, name: string, alpha?: number): boolean },
  frame: string,
  f: number,
  s: number,
  z = 0,
): void {
  const p = proj(f, s, z);
  ctx.save();
  ctx.translate(p.x, p.y);
  sheet.draw(ctx, frame);
  ctx.restore();
}

function wheelFrame(spin: number): string {
  const u = ((spin / TAU) % 1 + 1) % 1;
  return String(Math.floor(u * WHEEL_FRAMES) % WHEEL_FRAMES);
}

function trackFrame(spin: number): string {
  const u = ((spin * 0.4) % 1 + 1) % 1;
  return String(Math.floor(u * TRACK_FRAMES) % TRACK_FRAMES);
}

function chargeFrame(charge: number): string {
  return String(Math.max(0, Math.min(5, Math.round(charge * 5))));
}

/** The wheel radius grows with a mobility kit, so wheels scale too. */
function wheelScale(p: RoverPaintContext): number {
  return 1 + p.mobility * 0.06;
}

// ── Ground shadow ───────────────────────────────────────────────────────

registerRoverPart({
  id: 'shadow',
  order: 0,
  draw(ctx) {
    // The shadow lies in the ground plane, so it squashes with the same
    // camera as the wheels: 0.67 for every unit of width.
    const g = proj(0, 0, 0);
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.scale(1, 0.5);
    const sh = ctx.createRadialGradient(0, 0, 2, 0, 0, 10.4);
    sh.addColorStop(0, 'rgba(14,24,36,0.5)');
    sh.addColorStop(0.6, 'rgba(14,24,36,0.24)');
    sh.addColorStop(1, 'rgba(14,24,36,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(0, 0, 10.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  },
});

// ── Drivetrain: far side first, behind the hull ─────────────────────────

registerRoverPart({
  id: 'tracks-far',
  order: 8,
  side: 1,
  when: (p) => p.tracks,
  draw(ctx, p) {
    stamp(ctx, tracksSheet(true), trackFrame(p.spin), 0, 0);
  },
});

registerRoverPart({
  id: 'wheels-far',
  order: 10,
  side: 1,
  when: (p) => !p.tracks,
  draw(ctx, p) {
    const k = wheelScale(p);
    ctx.save();
    ctx.scale(k, k);
    stamp(ctx, bogieSheet(true), 'bogie', 0, 0);
    for (const f of ROVER_RIG.axles) {
      stamp(ctx, wheelSheet(true), wheelFrame(p.spin), f, ROVER_RIG.wheel.s);
    }
    ctx.restore();
  },
});

// ── Chassis ─────────────────────────────────────────────────────────────

registerRoverPart({
  id: 'chassis',
  order: 20,
  sprung: true,
  draw(ctx, p) {
    stamp(ctx, hullSheet(p.body), 'body', 0, 0);
  },
});

// ── Deck hardware ───────────────────────────────────────────────────────

registerRoverPart({
  id: 'charge-strip',
  order: 27,
  sprung: true,
  draw(ctx, p) {
    stamp(ctx, chargeSheet(), chargeFrame(p.charge), 0, 0);
  },
});

registerRoverPart({
  id: 'cargo',
  order: 30,
  sprung: true,
  when: (p) => p.load > 0.02,
  draw(ctx, p) {
    const n = Math.min(3, Math.ceil(p.load * 3));
    const colour = CARGO_COLOURS[p.cargoTop ?? 'regolith'] ?? '#b08968';
    stamp(ctx, crateSheet(colour), String(n), 0, 0);
  },
});

const CARGO_COLOURS: Partial<Record<ResourceKey, string>> = {
  regolith: '#b7c3ce',
  stone: '#9aa8b4',
  ice: '#a8e8f0',
  iron: '#8aa0b0',
  silica: '#e4e7ea',
  copper: '#6a9eae',
  titanium: '#b9c7d6',
  crystal: '#c9dbe8',
  sulfur: '#d5d2c4',
  'iron-plate': '#9aabba',
  glass: '#cfeaf2',
  water: '#7fc7e8',
  alloy: '#dbe4ef',
};

registerRoverPart({
  id: 'solar',
  order: 40,
  sprung: true,
  when: (p) => p.has.solar,
  draw(ctx) {
    stamp(ctx, solarSheet(), 'array', 0, 0);
  },
});

registerRoverPart({
  id: 'solar-glint',
  order: 41,
  sprung: true,
  when: (p) => p.has.solar && p.daylight > 0.35,
  draw(ctx, p) {
    // The glint is light, not hardware, so it is drawn over the sheet.
    const b = ROVER_RIG.solar;
    const t = (p.time * 0.22) % 1;
    const f = b.f0 + 0.5 + t * (b.f1 - b.f0 - 1.0);
    const a = proj(f, b.s0 + 0.4, b.z1 + 0.03);
    const c = proj(f + 1.1, b.s1 - 0.4, b.z1 + 0.03);
    ctx.fillStyle = `rgba(255,255,255,${0.16 * p.daylight})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + 1.0, a.y - 0.35);
    ctx.lineTo(c.x + 0.4, c.y + 0.2);
    ctx.lineTo(c.x - 0.6, c.y + 0.55);
    ctx.closePath();
    ctx.fill();
  },
});

registerRoverPart({
  id: 'rtg',
  order: 42,
  sprung: true,
  when: (p) => p.has.rtg,
  draw(ctx, p) {
    if (p.daylight < 0.5) {
      const c = proj(-0.3, 2.5, 5.2);
      const glow = ctx.createRadialGradient(c.x, c.y, 0.5, c.x, c.y, 5.2);
      glow.addColorStop(0, `rgba(150,190,214,${0.3 * (1 - p.daylight)})`);
      glow.addColorStop(1, 'rgba(150,190,214,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 5.2, 0, TAU);
      ctx.fill();
    }
    stamp(ctx, rtgSheet(), 'canister', 0, 0);
  },
});

registerRoverPart({
  id: 'dish',
  order: 46,
  sprung: true,
  tall: true,
  draw(ctx, p) {
    const i = Math.floor(((p.time * 0.42) % 1 + 1) % 1 * DISH_FRAMES) % DISH_FRAMES;
    stamp(ctx, dishSheet(), String(i), 0, 0);
  },
});

registerRoverPart({
  id: 'camera-mast',
  order: 50,
  sprung: true,
  tall: true,
  when: (p) => p.has.camera,
  draw(ctx) {
    stamp(ctx, mastSheet(), 'mast', 0, 0);
  },
});

registerRoverPart({
  id: 'scanner',
  order: 52,
  sprung: true,
  tall: true,
  when: (p) => p.has.scanner,
  draw(ctx, p) {
    stamp(ctx, scannerSheet(), 'whip', 0, 0);
    const tip = proj(-9.3, -2.3, 9.35);
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(p.time * 2.2));
    ctx.fillStyle = `rgba(126,220,236,${pulse})`;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 0.55 + pulse * 0.25, 0, TAU);
    ctx.fill();
  },
});

// ── Near side: drawn last so it reads in front of the hull ──────────────

// The near drivetrain must sit in the body pass: it is drawn after the hull
// so the wheels read in front of the flank. It still does not bob much.
registerRoverPart({
  id: 'tracks-near',
  order: 54,
  side: -1,
  sprung: true,
  when: (p) => p.tracks,
  draw(ctx, p) {
    stamp(ctx, tracksSheet(false), trackFrame(p.spin), 0, 0);
  },
});

registerRoverPart({
  id: 'wheels-near',
  order: 56,
  side: -1,
  sprung: true,
  when: (p) => !p.tracks,
  draw(ctx, p) {
    const k = wheelScale(p);
    ctx.save();
    ctx.scale(k, k);
    stamp(ctx, bogieSheet(false), 'bogie', 0, 0);
    for (const f of ROVER_RIG.axles) {
      stamp(ctx, wheelSheet(false), wheelFrame(p.spin), f, -ROVER_RIG.wheel.s);
    }
    ctx.restore();
  },
});

registerRoverPart({
  id: 'wheel-dust',
  order: 58,
  when: (p) => p.moving,
  draw(ctx, p) {
    const g = proj(0, 0, 0);
    for (let i = 0; i < 3; i++) {
      const phase = (p.time * 6 + i * 0.7) % 1;
      const rad = 0.7 + phase * 2.4;
      ctx.fillStyle = `rgba(214,228,236,${0.22 * (1 - phase)})`;
      ctx.beginPath();
      ctx.arc(g.x - 10 - phase * 4.2, g.y + 0.4 - phase * 1.4, rad, 0, TAU);
      ctx.fill();
    }
  },
});

registerRoverPart({
  id: 'tool-arm',
  order: 60,
  sprung: true,
  tall: true,
  when: (p) => p.has.tool,
  draw(ctx, p) {
    drawArm(ctx, p.armLevel, getArmTool(), getArmPose(), p.mining, p.time);
    if (p.mining) {
      const tip = proj(12.9, -4.5, 0.5);
      for (let k = 0; k < 4; k++) {
        const t = (p.time * 5 + k * 0.25) % 1;
        ctx.fillStyle = `rgba(210,230,240,${0.7 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(tip.x + t * 3.2, tip.y - t * 2.6 + k * 0.35, 0.4, 0, TAU);
        ctx.fill();
      }
    }
  },
});

// ── Overlays ────────────────────────────────────────────────────────────

registerRoverPart({
  id: 'damage',
  order: 70,
  sprung: true,
  when: (p) => p.integrity < 0.7,
  draw(ctx, p) {
    const wear = 1 - p.integrity;
    const i = Math.max(1, Math.min(DAMAGE_FRAMES, Math.ceil(wear * DAMAGE_FRAMES)));
    stamp(ctx, damageSheet(), String(i), 0, 0);
    if (p.integrity < 0.35) {
      const spark = (p.time * 3) % 1;
      if (spark < 0.25) {
        const c = proj(0.4, 0, 4.9);
        ctx.fillStyle = `rgba(190,225,240,${1 - spark / 0.25})`;
        ctx.beginPath();
        ctx.arc(c.x + spark * 3, c.y + spark * 3, 0.45, 0, TAU);
        ctx.fill();
      }
    }
  },
});

registerRoverPart({
  id: 'beacon',
  order: 78,
  sprung: true,
  draw(ctx, p) {
    const urgent = p.integrity < 0.35 || p.charge < 0.15;
    const period = urgent ? 0.45 : 1.4;
    const on = (p.time % period) / period < 0.34;
    if (!on) return;
    stamp(ctx, beaconSheet(), urgent ? 'urgent' : 'idle', 0, 0);
  },
});

registerRoverPart({
  id: 'headlights',
  order: 80,
  sprung: true,
  when: (p) => p.daylight < 0.35,
  draw(ctx, p) {
    // Beam only: the lamp housings are part of the chassis sheet.
    const strength = 1 - p.daylight / 0.35;
    const a = proj(ROVER_RIG.nose.f1, -0.1, 3.0);
    ctx.fillStyle = `rgba(214,236,255,${0.13 * strength})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + 15.5, a.y + 4.6);
    ctx.lineTo(a.x + 15.5, a.y + 9.4);
    ctx.lineTo(a.x - 0.4, a.y + 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(255,241,210,${0.95 * strength})`;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 0.5, 0, TAU);
    ctx.fill();
  },
});

registerRoverPart({
  id: 'heading',
  order: 88,
  sprung: true,
  draw(ctx, p) {
    const c = proj(12.6, -1.6, 4.6);
    const bob = Math.sin(p.time * 2.4) * 0.3;
    ctx.fillStyle = 'rgba(110, 224, 240, 0.95)';
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - 2.2 + bob);
    ctx.lineTo(c.x + 3.8, c.y + bob);
    ctx.lineTo(c.x, c.y + 2.2 + bob);
    ctx.closePath();
    ctx.fill();
  },
});

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function cssHex(c: string): string {
  return c.startsWith('#') && c.length === 7 ? c : '#c8d6e5';
}

// Keep `shade` reachable for host parts that want the same light.
export { ROVER_GROUND_Y, shade };
