import { shade } from './sprites.js';
import { SpriteSheet, type SheetBounds } from './sheet.js';

/**
 * The rover rig: one body space, one projection, one sheet per module.
 *
 * Every solid part of the rover is a box or an axis-aligned shape placed in
 * the same body space:
 *
 *   f  forward, towards the nose      (+f is screen right and slightly down)
 *   s  starboard, the far side        (+s is screen up and right)
 *   z  up, from the ground line       (+z is screen up)
 *
 * Because every module goes through `proj`, all of them share one camera.
 * Nothing can drift into a second view: a wheel, the deck and the mast always
 * agree on which way is forward and where the ground is.
 *
 * Each module bakes its own sheet at `ROVER_DENSITY` pixels per body unit.
 * A sheet is a set of frames in the same art space, so composing the rover
 * is a sequence of `drawImage` calls with no per-part skew or rotation.
 *
 * Plan view, in body units — the proportions that make it read as a rover:
 *
 *   length 17.6   width 8.2   deck height 4.4   wheel diameter 4.4
 */

/** Sheet pixels per body unit. Every rover sheet uses this. */
export const ROVER_DENSITY = 12;

/** Screen y of the ground under the body origin. */
export const ROVER_GROUND_Y = 2.6;

export const TAU = Math.PI * 2;

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  f0: number;
  f1: number;
  s0: number;
  s1: number;
  z0: number;
  z1: number;
}

// ── The one projection ───────────────────────────────────────────────────
// One camera for every module: 30° above the horizon, 30° off the heading.
//
//   F  ground heading          (cos 30, sin 30 · sin 30) = (0.866, 0.250)
//   S  starboard, the far side (sin 30, -cos 30 · sin 30) = (0.500, -0.433)
//   U  straight up             (0, -cos 30) = (0, -0.866)
//
// A round wheel stays round, the deck shows a little more than the flank, and
// every module uses these same three axes. Nothing gets its own scale.

const AXIS_F = { x: 0.866, y: 0.25 } as const;
const AXIS_S = { x: 0.5, y: -0.433 } as const;
const AXIS_U = { x: 0, y: -0.866 } as const;

/**
 * Rig heading, in 90° steps. The body space turns inside the fixed camera, so
 * a heading of 1 shows the rover's other side: that is what makes it face the
 * way it drives. Every sheet is baked for one heading, so `cached` keys
 * include it.
 */
let rigHeading = 0;

/** Set the rig heading (0..3, same values as `RoverState.facing`). */
export function setRigHeading(heading: number): void {
  rigHeading = ((Math.round(heading) % 4) + 4) % 4;
}

export function getRigHeading(): number {
  return rigHeading;
}

/** Rotate a body point about z into the heading frame. */
function headingPoint(f: number, s: number): { f: number; s: number } {
  switch (rigHeading) {
    case 1:
      return { f: s, s: -f };
    case 2:
      return { f: -f, s: -s };
    case 3:
      return { f: -s, s: f };
    default:
      return { f, s };
  }
}

/** Project a body point to sheet/screen units, in the current rig heading. */
export function proj(f: number, s: number, z: number): Point {
  const h = headingPoint(f, s);
  return {
    x: h.f * AXIS_F.x + h.s * AXIS_S.x + z * AXIS_U.x,
    y: ROVER_GROUND_Y + h.f * AXIS_F.y + h.s * AXIS_S.y + z * AXIS_U.y,
  };
}

/** Art-space bounds of a body box, with padding for outlines and shadows. */
export function boundsOf(b: Box, pad = 0.35): SheetBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of [b.f0, b.f1]) {
    for (const s of [b.s0, b.s1]) {
      for (const z of [b.z0, b.z1]) {
        const p = proj(f, s, z);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

// ── Face transforms ─────────────────────────────────────────────────────
// Each face of the body is a flat plane, so a 2D affine transform maps art
// drawn in face coordinates onto the sheet with the one projection.

/** Art on a side face: local x = forward, local y = down. */
function faceFu(ctx: CanvasRenderingContext2D, f: number, s: number, z: number): void {
  const o = proj(f, s, z);
  ctx.transform(AXIS_F.x, AXIS_F.y, 0, -AXIS_U.y, o.x, o.y);
}

/** Art on a horizontal face: local x = forward, local y = starboard. */
function faceFs(ctx: CanvasRenderingContext2D, f: number, s: number, z: number): void {
  const o = proj(f, s, z);
  ctx.transform(AXIS_F.x, AXIS_F.y, AXIS_S.x, AXIS_S.y, o.x, o.y);
}

/** Art on a front/rear face: local x = starboard, local y = down. */
function faceSu(ctx: CanvasRenderingContext2D, f: number, s: number, z: number): void {
  const o = proj(f, s, z);
  ctx.transform(AXIS_S.x, AXIS_S.y, 0, -AXIS_U.y, o.x, o.y);
}

function quad(ctx: CanvasRenderingContext2D, pts: Point[], fill: string, outline?: string, lw = 0.12): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

const EDGE = 'rgba(12,16,24,0.4)';

/**
 * A body box: near flank, nose end and deck. Draw order is far to near, so
 * a box stacks correctly under the one in front of it.
 */
export function drawBox(
  ctx: CanvasRenderingContext2D,
  b: Box,
  top: string,
  flank: string,
  nose: string,
  outline = EDGE,
): void {
  const { f0, f1, s0, s1, z0, z1 } = b;
  quad(ctx, [proj(f0, s0, z1), proj(f1, s0, z1), proj(f1, s0, z0), proj(f0, s0, z0)], flank, outline);
  quad(ctx, [proj(f1, s0, z1), proj(f1, s1, z1), proj(f1, s1, z0), proj(f1, s0, z0)], nose, outline);
  quad(ctx, [proj(f0, s0, z1), proj(f1, s0, z1), proj(f1, s1, z1), proj(f0, s1, z1)], top, outline);
}

/** A box lit from the same sun as every other module. */
export function drawShadedBox(ctx: CanvasRenderingContext2D, b: Box, base: string, lift = 1): void {
  drawBox(ctx, b, shade(base, 1.14 * lift), shade(base, 0.78 * lift), shade(base, 0.56 * lift));
}

// ── Rig layout ──────────────────────────────────────────────────────────
// One place for every module's footprint. Change a number here and the
// whole vehicle moves; no module reads another module's art.

/** Deck height: top of the chassis, where the deck hardware sits. */
const DECK = 4.4;

export const ROVER_RIG = {
  // The wheels sit outboard of the hull, on a wide stance, so the whole
  // tyre reads and the rocker arm is visible between hull and wheel.
  wheel: { r: 1.8, halfWidth: 0.8, s: 4.9 },
  /** Axle positions, front to rear. Six wheels on three axles. */
  axles: [5.8, 0, -5.8] as const,
  hull: { f0: -8.4, f1: 7.0, s0: -4.1, s1: 4.1, z0: 1.3, z1: DECK } as Box,
  belly: { f0: -8.0, f1: 6.6, s0: -3.8, s1: 3.8, z0: 0.9, z1: 1.3 } as Box,
  nose: { f0: 7.0, f1: 8.6, s0: -3.4, s1: 3.4, z0: 1.4, z1: 3.9 } as Box,
  deckZ: DECK,
  solar: { f0: -7.4, f1: -2.6, s0: -2.9, s1: 2.9, z0: DECK, z1: DECK + 0.45 } as Box,
  rtg: { f0: -1.2, f1: 0.6, s0: 1.6, s1: 3.4, z0: DECK, z1: DECK + 1.7 } as Box,
  mast: { f0: 3.2, f1: 6.4, s0: -1.3, s1: 0.4, z0: DECK, z1: 10.6 } as Box,
  dish: { f0: -10.2, f1: -7.4, s0: -1.4, s1: 3.0, z0: DECK, z1: 8.2 } as Box,
  scanner: { f0: -9.6, f1: -7.6, s0: -3.0, s1: -1.6, z0: DECK, z1: 10.0 } as Box,
  arm: { f0: 6.9, f1: 14.2, s0: -5.0, s1: -4.0, z0: 0, z1: 9.4 } as Box,
  crates: { f0: -1.4, f1: 4.4, s0: -3.2, s1: 3.2, z0: DECK, z1: DECK + 3.4 } as Box,
  beacon: { f0: 1.8, f1: 3.4, s0: -3.6, s1: -2.0, z0: DECK, z1: DECK + 1.2 } as Box,
  charge: { f0: 0.2, f1: 3.6, s0: -0.4, s1: 0.4, z0: DECK, z1: DECK + 0.1 } as Box,
  tracks: { f0: -9.0, f1: 7.8, s0: -5.0, s1: 5.0, z0: 0.2, z1: 4.0 } as Box,
  bogie: { f0: -8.6, f1: 5.6, s0: -4.4, s1: 4.4, z0: 0.8, z1: 4.9 } as Box,
  damage: { f0: -6.0, f1: 3.6, s0: -3.7, s1: 3.7, z0: DECK - 0.02, z1: DECK + 0.12 } as Box,
} as const;

/** Frame counts, so callers can map a clock to a sheet frame. */
export const WHEEL_FRAMES = 12;
export const TRACK_FRAMES = 8;
export const DISH_FRAMES = 8;
export const ARM_FRAMES = 6;
export const DAMAGE_FRAMES = 4;

// ── Sheet registry ──────────────────────────────────────────────────────

const sheets = new Map<string, SpriteSheet>();

function cached(key: string, bounds: SheetBounds, build: (s: SpriteSheet) => void, cols = 8): SpriteSheet {
  // One sheet set per heading: four headings, so the guard is four times wider.
  const full = `h${rigHeading}/${key}`;
  const found = sheets.get(full);
  if (found) return found;
  // Guard against a host that recolours the rover in a loop.
  if (sheets.size > 192) sheets.clear();
  const s = new SpriteSheet(full, bounds, ROVER_DENSITY, cols);
  build(s);
  sheets.set(full, s);
  return s;
}

/** Clear every built sheet (after a colour change or in a hot reload). */
export function clearRoverSheets(): void {
  sheets.clear();
}

// ── Wheels ──────────────────────────────────────────────────────────────
// A wide cylinder seen from the side: a dark tyre, a bright tread rim with
// grousers, and a plain hub cap. No wagon spokes.

function paintWheel(ctx: CanvasRenderingContext2D, spin: number, far: boolean): void {
  const r = ROVER_RIG.wheel.r;
  ctx.save();
  faceFu(ctx, 0, 0, r);

  // Tyre body.
  const tyre = ctx.createLinearGradient(0, -r, 0, r);
  tyre.addColorStop(0, far ? '#3a3f49' : '#4a505c');
  tyre.addColorStop(0.55, far ? '#1d2027' : '#2a2e37');
  tyre.addColorStop(1, '#101318');
  ctx.fillStyle = tyre;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // Tread rim: a lighter band with grousers that turn with the wheel.
  ctx.save();
  ctx.rotate(spin);
  ctx.strokeStyle = far ? '#4a515d' : '#626b78';
  ctx.lineWidth = 0.34;
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.2, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = far ? '#22262e' : '#31363f';
  for (let a = 0; a < TAU; a += TAU / 16) {
    ctx.save();
    ctx.rotate(a);
    ctx.fillRect(r - 0.62, -0.3, 0.65, 0.6);
    ctx.restore();
  }
  ctx.restore();

  // Hub cap, with a ring of six bolts and a centre mark.
  ctx.fillStyle = far ? '#6b7480' : '#a2abb7';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.36, 0, TAU);
  ctx.fill();
  ctx.fillStyle = far ? '#424954' : '#5c6672';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, TAU);
  ctx.fill();
  ctx.fillStyle = far ? '#8d96a2' : '#c3ccd7';
  for (let a = 0; a < TAU; a += TAU / 6) {
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27, 0.11, 0, TAU);
    ctx.fill();
  }

  // Dark underside on the near wheel, so the tyre sits on the ground.
  if (!far) {
    const ao = ctx.createLinearGradient(0, r * 0.2, 0, r);
    ao.addColorStop(0, 'rgba(8,10,16,0)');
    ao.addColorStop(1, 'rgba(8,10,16,0.45)');
    ctx.fillStyle = ao;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function wheelSheet(far: boolean): SpriteSheet {
  const r = ROVER_RIG.wheel.r;
  const w = ROVER_RIG.wheel.halfWidth;
  const bounds = boundsOf({ f0: -r, f1: r, s0: -w, s1: w, z0: 0, z1: r * 2 }, 0.3);
  return cached(`rover/wheel:${far ? 'far' : 'near'}`, bounds, (s) => {
    for (let i = 0; i < WHEEL_FRAMES; i++) {
      s.add(String(i), (ctx) => paintWheel(ctx, (i / WHEEL_FRAMES) * TAU, far));
    }
  }, 6);
}

// ── Rocker-bogie suspension ─────────────────────────────────────────────

function paintBogie(ctx: CanvasRenderingContext2D, far: boolean): void {
  const r = ROVER_RIG.wheel.r;
  // The arm runs just outside the hull, inboard of the tyres.
  const s = far ? 4.1 : -4.1;
  ctx.save();
  faceFu(ctx, 0, s, r);
  // Local y is down from hub height, so a raised joint has a negative y.
  const pivot = { x: 3.6, y: -0.75 };
  const diff = { x: -4.2, y: -0.35 };
  const hubs = ROVER_RIG.axles.map((f) => ({ x: f, y: 0 }));

  ctx.strokeStyle = far ? 'rgba(46,54,66,0.5)' : '#4a525f';
  ctx.lineWidth = far ? 0.13 : 0.15;
  ctx.beginPath();
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(hubs[0].x, hubs[0].y);
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(diff.x, diff.y);
  ctx.moveTo(diff.x, diff.y);
  ctx.lineTo(hubs[1].x, hubs[1].y);
  ctx.moveTo(diff.x, diff.y);
  ctx.lineTo(hubs[2].x, hubs[2].y);
  ctx.stroke();

  ctx.fillStyle = far ? 'rgba(84,94,108,0.55)' : '#7f8996';
  for (const j of [pivot, diff, ...hubs]) {
    ctx.beginPath();
    ctx.arc(j.x, j.y, far ? 0.18 : 0.24, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function bogieSheet(far: boolean): SpriteSheet {
  const bounds = boundsOf(ROVER_RIG.bogie, 0.3);
  return cached(`rover/bogie:${far ? 'far' : 'near'}`, bounds, (s) => {
    s.add('bogie', (ctx) => paintBogie(ctx, far));
  });
}

// ── Mobility tracks ─────────────────────────────────────────────────────

function paintTracks(ctx: CanvasRenderingContext2D, scroll: number, far: boolean): void {
  const b = ROVER_RIG.tracks;
  const s = far ? 4.2 : -4.2;
  const h = 3.4;
  ctx.save();
  faceFu(ctx, 0, s, 0.2 + h / 2);
  ctx.fillStyle = far ? '#191b22' : '#2a2d35';
  rounded(ctx, b.f0 + 0.8, -h / 2, b.f1 - b.f0 - 1.6, h, 1.3);
  ctx.fill();
  ctx.strokeStyle = far ? '#2f343e' : '#434a56';
  ctx.lineWidth = 0.12;
  ctx.stroke();
  // Cleats scroll with the wheel clock.
  ctx.fillStyle = far ? '#23262e' : '#373c46';
  for (let x = b.f0 + 1.2 + scroll; x < b.f1 - 1.2; x += 2.0) {
    ctx.fillRect(x, -h / 2 + 0.26, 0.7, h - 0.52);
  }
  for (const f of ROVER_RIG.axles) {
    ctx.fillStyle = far ? '#3f4652' : '#5d6672';
    ctx.beginPath();
    ctx.arc(f, 0.3, 1.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#98a1ad';
    ctx.beginPath();
    ctx.arc(f, 0.3, 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function tracksSheet(far: boolean): SpriteSheet {
  const bounds = boundsOf(ROVER_RIG.tracks, 0.4);
  return cached(`rover/tracks:${far ? 'far' : 'near'}`, bounds, (s) => {
    for (let i = 0; i < TRACK_FRAMES; i++) {
      s.add(String(i), (ctx) => paintTracks(ctx, (i / TRACK_FRAMES) * 2.0, far));
    }
  });
}

// ── Hull: chassis, nose and deck plate in one module ────────────────────

export function hullSheet(colour: string): SpriteSheet {
  const base = shade(colour, 1);
  const h = ROVER_RIG.hull;
  const n = ROVER_RIG.nose;
  const bounds = boundsOf(
    { f0: h.f0 - 0.4, f1: n.f1 + 0.4, s0: h.s0 - 0.4, s1: h.s1 + 0.4, z0: 0.7, z1: DECK + 0.4 },
    0.4,
  );
  return cached(`rover/hull:${colour}`, bounds, (s) => {
    s.add('body', (ctx) => {
      // Belly pan, so the hull does not melt into the ground.
      drawBox(ctx, ROVER_RIG.belly, shade(base, 0.34), shade(base, 0.32), shade(base, 0.28));
      // Main hull. The deck is the brightest face: one sun, one angle.
      drawBox(ctx, h, shade(base, 1.02), shade(base, 0.62), shade(base, 0.44));
      // Tapered nose block, narrower and lower than the hull.
      drawBox(ctx, n, shade(base, 0.96), shade(base, 0.56), shade(base, 0.38));

      // Dark skirt along the belly of the near flank, plus a painted band.
      ctx.save();
      faceFu(ctx, h.f0 + 0.4, h.s0, h.z1);
      const hh = h.z1 - h.z0;
      const len = h.f1 - h.f0 - 0.8;
      ctx.fillStyle = 'rgba(24,32,44,0.34)';
      ctx.fillRect(0, hh - 0.8, len, 0.8);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(0, hh * 0.4, len, 0.16);
      // Vent grilles and a service hatch on the flank, so it is not a slab.
      ctx.fillStyle = 'rgba(28,38,52,0.5)';
      for (let i = 0; i < 3; i++) ctx.fillRect(len * 0.42, hh * 0.5 + i * 0.3, len * 0.3, 0.16);
      ctx.strokeStyle = 'rgba(24,32,44,0.4)';
      ctx.lineWidth = 0.1;
      ctx.strokeRect(len * 0.04, hh * 0.34, len * 0.3, hh * 0.34);
      ctx.restore();

      // Equipment bay in the middle of the deck.
      ctx.save();
      faceFs(ctx, -1.2, -2.4, DECK + 0.02);
      ctx.fillStyle = 'rgba(34,44,58,0.4)';
      rounded(ctx, 0, 0, 3.6, 4.8, 0.35);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 0.08;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(16,24,34,0.3)';
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0.3, i * 1.2);
        ctx.lineTo(3.3, i * 1.2);
        ctx.stroke();
      }
      ctx.restore();

      // Deck seams and a lit far lip.
      ctx.save();
      faceFs(ctx, 0, 0, DECK + 0.01);
      ctx.strokeStyle = 'rgba(36,50,66,0.16)';
      ctx.lineWidth = 0.08;
      for (const fx of [-5.4, 3.0]) {
        ctx.beginPath();
        ctx.moveTo(fx, h.s0 + 0.3);
        ctx.lineTo(fx, h.s1 - 0.3);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.moveTo(h.f0 + 0.4, h.s1 - 0.35);
      ctx.lineTo(h.f1 - 0.4, h.s1 - 0.35);
      ctx.stroke();
      ctx.restore();

      // Bumper strip across the nose end.
      ctx.save();
      faceSu(ctx, n.f1, n.s0, n.z0 + 0.5);
      ctx.fillStyle = '#333d48';
      rounded(ctx, 0.15, 0, n.s1 - n.s0 - 0.3, 0.9, 0.2);
      ctx.fill();
      // Two lamps on the nose face. The beams are light, drawn later.
      for (const sx of [2.2, 4.3]) {
        ctx.fillStyle = '#232a33';
        ctx.beginPath();
        ctx.arc(sx, 0.55, 0.52, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(226,240,252,0.8)';
        ctx.beginPath();
        ctx.arc(sx, 0.55, 0.24, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    });
  });
}

// ── Solar array ─────────────────────────────────────────────────────────

export function solarSheet(): SpriteSheet {
  const b = ROVER_RIG.solar;
  const bounds = boundsOf(b, 0.35);
  return cached('rover/solar', bounds, (s) => {
    s.add('array', (ctx) => {
      drawBox(ctx, b, '#6d7885', '#4e5764', '#414a56');
      // Two panels on the deck plane, with a cell grid.
      ctx.save();
      faceFs(ctx, b.f0 + 0.4, b.s0 + 0.4, b.z1 + 0.02);
      const w = (b.f1 - b.f0 - 0.8) / 2 - 0.35;
      const d = b.s1 - b.s0 - 0.8;
      // A dark spine between the two panels, so they read as two.
      ctx.fillStyle = '#39414c';
      ctx.fillRect(w, 0, 0.7, d);
      for (const ox of [0, w + 0.7]) {
        const panel = ctx.createLinearGradient(ox, 0, ox + w, d);
        panel.addColorStop(0, '#1b3a6b');
        panel.addColorStop(0.55, '#2d5b9e');
        panel.addColorStop(1, '#17305a');
        ctx.fillStyle = panel;
        ctx.fillRect(ox, 0, w, d);
        ctx.strokeStyle = 'rgba(160,200,255,0.3)';
        ctx.lineWidth = 0.07;
        for (let i = 1; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(ox + (i * w) / 4, 0);
          ctx.lineTo(ox + (i * w) / 4, d);
          ctx.stroke();
        }
        for (let i = 1; i < 5; i++) {
          ctx.beginPath();
          ctx.moveTo(ox, (i * d) / 5);
          ctx.lineTo(ox + w, (i * d) / 5);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(226,240,255,0.34)';
        ctx.lineWidth = 0.08;
        ctx.strokeRect(ox, 0, w, d);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath();
      ctx.moveTo(0.5, 0.1);
      ctx.lineTo(2.0, 0.1);
      ctx.lineTo(0.6, d - 0.1);
      ctx.lineTo(0.1, d - 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
  });
}

// ── RTG canister ────────────────────────────────────────────────────────

export function rtgSheet(): SpriteSheet {
  const b = ROVER_RIG.rtg;
  const bounds = boundsOf(b, 0.7);
  return cached('rover/rtg', bounds, (s) => {
    s.add('canister', (ctx) => {
      drawBox(ctx, b, '#8a919c', '#4a4f58', '#3d424b');
      ctx.save();
      faceFu(ctx, b.f0, b.s0, b.z1 - 0.25);
      ctx.strokeStyle = '#a4abb6';
      ctx.lineWidth = 0.1;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0.15, i * 0.42 + 0.1);
        ctx.lineTo(b.f1 - b.f0 - 0.15, i * 0.42 + 0.1);
        ctx.stroke();
      }
      ctx.restore();
    });
  });
}

// ── High-gain dish ──────────────────────────────────────────────────────

export function dishSheet(): SpriteSheet {
  const b = ROVER_RIG.dish;
  const bounds = boundsOf(b, 0.4);
  return cached('rover/dish', bounds, (s) => {
    for (let i = 0; i < DISH_FRAMES; i++) {
      const a = (i / DISH_FRAMES) * TAU;
      s.add(String(i), (ctx) => {
        // Post up from the rear deck, behind the solar array.
        drawBox(ctx, { f0: -8.3, f1: -7.9, s0: 0.4, s1: 0.8, z0: DECK, z1: 6.6 }, '#a7b0bc', '#7f8895', '#6b7480');
        // Dish faces forward; its width changes as it sweeps.
        ctx.save();
        faceSu(ctx, -8.1, 0.6, 7.0);
        const rx = 1.35 * (0.72 + 0.28 * Math.abs(Math.cos(a)));
        const bowl = ctx.createLinearGradient(0, -1.35, 0, 1.35);
        bowl.addColorStop(0, '#f0f4f9');
        bowl.addColorStop(1, '#9aa4b1');
        ctx.fillStyle = bowl;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, 1.35, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(96,108,124,0.55)';
        ctx.beginPath();
        ctx.ellipse(0, 0.14, rx * 0.72, 0.95, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#6f7885';
        ctx.lineWidth = 0.12;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, 1.35, 0, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = '#7d8794';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -1.0);
        ctx.stroke();
        ctx.fillStyle = '#4f5662';
        ctx.beginPath();
        ctx.arc(0, -1.1, 0.26, 0, TAU);
        ctx.fill();
        ctx.restore();
      });
    }
  });
}

// ── Camera mast ─────────────────────────────────────────────────────────

export function mastSheet(): SpriteSheet {
  const bounds = boundsOf(ROVER_RIG.mast, 0.5);
  return cached('rover/mast', bounds, (s) => {
    s.add('mast', (ctx) => {
      // Post: one cylinder, thick enough to read at world zoom.
      drawBox(ctx, { f0: 4.1, f1: 4.9, s0: -0.9, s1: -0.1, z0: DECK, z1: 9.2 }, '#c6ceda', '#9aa4b1', '#7f8894');
      // Pan/tilt collar.
      drawBox(ctx, { f0: 3.9, f1: 5.1, s0: -1.1, s1: 0.2, z0: 9.0, z1: 9.6 }, '#6d7682', '#565f6b', '#49515c');
      // Stereo head: compact, so it reads as a camera, not a box on a pole.
      drawBox(ctx, { f0: 3.6, f1: 6.0, s0: -1.1, s1: 0.2, z0: 9.6, z1: 10.5 }, '#e8eef6', '#c3ccd8', '#a2acb9');
      // Lenses on the forward face.
      ctx.save();
      faceSu(ctx, 6.01, -1.1, 10.42);
      ctx.fillStyle = '#161b24';
      ctx.beginPath();
      ctx.arc(0.62, 0.36, 0.32, 0, TAU);
      ctx.arc(1.16, 0.36, 0.22, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#8fd0ff';
      ctx.beginPath();
      ctx.arc(0.62, 0.36, 0.16, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#e05555';
      ctx.beginPath();
      ctx.arc(1.32, 0.14, 0.09, 0, TAU);
      ctx.fill();
      ctx.restore();
      // Sun shield over the head.
      ctx.save();
      faceFs(ctx, 3.6, -1.15, 10.58);
      ctx.fillStyle = '#4d5561';
      ctx.fillRect(0, 0, 2.4, 1.3);
      ctx.restore();
    });
  });
}

// ── Manipulator arm ─────────────────────────────────────────────────────
// The arm is pose-driven, not frame-baked: swing and lift are continuous, so
// it is solved as a short chain each frame and then projected with `proj`.
// The near side plane (s = -3.9) is the same one the sampling art used.

export type ArmTool = 'tool-scoop' | 'tool-drill' | 'tool-gripper' | 'tool-cam';

/** Every tool a manipulator can carry. */
export const ARM_TOOLS: ArmTool[] = ['tool-scoop', 'tool-drill', 'tool-gripper', 'tool-cam'];

export interface ArmPose {
  /** -1 = swung aft, 1 = swung forward. */
  swing: number;
  /** 0 = stowed low, 1 = raised. */
  lift: number;
}

const ARM_PLANE_S = -4.5;

function clampUnit(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

let armPose: ArmPose = { swing: 0, lift: 0.35 };
let armTool: ArmTool = 'tool-scoop';

/** Set the presentation pose. Values are clamped, no core state changes. */
export function setArmPose(next: Partial<ArmPose>): void {
  armPose = {
    swing: clampUnit(next.swing ?? armPose.swing, -1, 1),
    lift: clampUnit(next.lift ?? armPose.lift, 0, 1),
  };
}

export function getArmPose(): ArmPose {
  return { ...armPose };
}

/** Choose which tool head the arm carries (one of `ARM_TOOLS`). */
export function setArmTool(id: ArmTool | string): void {
  if ((ARM_TOOLS as string[]).includes(id)) armTool = id as ArmTool;
}

export function getArmTool(): ArmTool {
  return armTool;
}

/** A point on the arm plane, given forward and height in body units. */
function armPoint(f: number, z: number): Point {
  return proj(f, ARM_PLANE_S, z);
}

interface Joint {
  f: number;
  z: number;
}

/** Solve the arm chain for the current pose. Local units, forward/up. */
function armChain(level: number, pose: ArmPose, mining: boolean): Joint[] {
  const lv = clampUnit(level, 0, 3);
  const len = 3.6 + lv * 0.6;
  const swing = clampUnit(pose.swing, -1, 1);
  const lift = mining ? 0 : clampUnit(pose.lift, 0, 1);
  const shoulder: Joint = { f: 6.9 + lv * 0.15, z: 4.6 };
  // Shoulder angle above horizontal; mining drops the whole arm to the ground.
  const a1 = (mining ? -0.68 : -0.2 + lift * 1.15) + swing * 0.5;
  const elbow: Joint = { f: shoulder.f + Math.cos(a1) * len, z: shoulder.z + Math.sin(a1) * len };
  // The forearm keeps the same bend, so lift sweeps the tip up in one arc.
  const a2 = (mining ? -0.68 : a1 - 1.0) + swing * 0.15;
  let wrist: Joint = { f: elbow.f + Math.cos(a2) * len, z: elbow.z + Math.sin(a2) * len };
  const joints = [shoulder, elbow];
  if (lv >= 2) {
    // A third segment folds out only on longer arms.
    const a3 = a2 + 0.55;
    joints.push(wrist);
    wrist = { f: wrist.f + Math.cos(a3) * len * 0.75, z: wrist.z + Math.sin(a3) * len * 0.75 };
  }
  joints.push(wrist);
  return joints;
}

/** Draw the manipulator. Called from the rover part in body space. */
export function drawArm(
  ctx: CanvasRenderingContext2D,
  level: number,
  tool: ArmTool,
  pose: ArmPose,
  mining: boolean,
  time: number,
): void {
  const joints = armChain(level, pose, mining);
  const px = joints.map((j) => armPoint(j.f, j.z));
  const lv = clampUnit(level, 0, 3);
  const thickness = 0.58 + lv * 0.1;

  // Dark outline, then the metal run, then a highlight on the upper edge.
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const pass of [
    { w: thickness + 0.42, c: 'rgba(20,26,36,0.6)' },
    { w: thickness, c: mining ? '#d8e2ec' : '#c2cbd6' },
  ]) {
    ctx.strokeStyle = pass.c;
    ctx.lineWidth = pass.w;
    ctx.beginPath();
    ctx.moveTo(px[0].x, px[0].y);
    for (let i = 1; i < px.length; i++) ctx.lineTo(px[i].x, px[i].y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(246,250,255,0.65)';
  ctx.lineWidth = 0.11;
  ctx.beginPath();
  for (let i = 1; i < px.length; i++) {
    ctx.moveTo(px[i - 1].x - 0.1, px[i - 1].y - thickness * 0.5);
    ctx.lineTo(px[i].x - 0.1, px[i].y - thickness * 0.5);
  }
  ctx.stroke();

  const r = 0.44 + lv * 0.05;
  for (const j of px) {
    ctx.fillStyle = '#4f5661';
    ctx.beginPath();
    ctx.arc(j.x, j.y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#98a2ae';
    ctx.beginPath();
    ctx.arc(j.x, j.y, r * 0.42, 0, TAU);
    ctx.fill();
  }

  const tip = px[px.length - 1];
  const prev = px[px.length - 2] ?? tip;
  const dir = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(dir);
  drawArmTool(ctx, tool, thickness, mining, time, lv);
  ctx.restore();
  ctx.restore();
}

/** A tool head, drawn at the wrist pointing along local +x. */
function drawArmTool(
  ctx: CanvasRenderingContext2D,
  tool: ArmTool,
  t: number,
  mining: boolean,
  time: number,
  level: number,
): void {
  const body = 1.15 + level * 0.15;
  ctx.fillStyle = '#7b838e';
  rounded(ctx, -body * 0.5, -body * 0.5, body, body, 0.16);
  ctx.fill();
  ctx.strokeStyle = '#3f4650';
  ctx.lineWidth = 0.09;
  ctx.stroke();

  if (tool === 'tool-drill') {
    const spin = mining ? time * 26 : 0;
    ctx.fillStyle = '#c3ccd7';
    ctx.beginPath();
    ctx.moveTo(body * 0.5, -t * 0.55);
    ctx.lineTo(body * 0.5 + 1.5, 0);
    ctx.lineTo(body * 0.5, t * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#5a636e';
    ctx.lineWidth = 0.08;
    for (let i = 0; i < 3; i++) {
      const f = ((spin + i / 3) % 1) * Math.PI;
      ctx.beginPath();
      ctx.ellipse(body * 0.5 + 0.5 + i * 0.3, 0, 0.08, t * 0.4 * Math.abs(Math.cos(f)), 0, 0, TAU);
      ctx.stroke();
    }
    return;
  }
  if (tool === 'tool-gripper') {
    const open = mining ? 0.12 : 0.22 + Math.sin(time * 1.6) * 0.1;
    ctx.strokeStyle = '#c3ccd7';
    ctx.lineWidth = 0.22;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(body * 0.5, side * 0.14);
      ctx.lineTo(body * 0.5 + 0.7, side * (0.2 + open));
      ctx.stroke();
    }
    return;
  }
  if (tool === 'tool-cam') {
    ctx.fillStyle = '#2b323d';
    rounded(ctx, body * 0.5, -0.32, 0.55, 0.64, 0.12);
    ctx.fill();
    ctx.fillStyle = '#8fd0ff';
    ctx.beginPath();
    ctx.arc(body * 0.5 + 0.3, 0, 0.16, 0, TAU);
    ctx.fill();
    return;
  }
  // Scoop: an open bucket that tips forward while mining.
  const tip = mining ? 0.5 : 0.15;
  ctx.fillStyle = '#b9c3cf';
  ctx.beginPath();
  ctx.moveTo(body * 0.4, -t * 0.75);
  ctx.lineTo(body * 0.4 + 1.15, -t * 0.9 - tip * 0.3);
  ctx.lineTo(body * 0.4 + 1.15, t * 0.9 - tip * 0.3);
  ctx.lineTo(body * 0.4, t * 0.75);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#4a525d';
  ctx.lineWidth = 0.1;
  ctx.stroke();
}

// ── Crates ──────────────────────────────────────────────────────────────

export function crateSheet(colour: string): SpriteSheet {
  const b = ROVER_RIG.crates;
  const bounds = boundsOf(b, 0.35);
  return cached(`rover/crate:${colour}`, bounds, (s) => {
    const slots: [number, number, number][] = [
      [-0.4, -2.7, 0],
      [2.4, -1.6, 0],
      [1.2, 1.4, 0],
    ];
    for (let n = 1; n <= 3; n++) {
      s.add(String(n), (ctx) => {
        for (let i = 0; i < n; i++) {
          const [f, ss, level] = slots[i];
          const box: Box = {
            f0: f,
            f1: f + 1.9,
            s0: ss,
            s1: ss + 1.9,
            z0: DECK + 0.04 + level * 1.7,
            z1: DECK + 1.6 + level * 1.7,
          };
          drawBox(ctx, box, shade(colour, 1.08), shade(colour, 0.78), shade(colour, 0.6));
          ctx.save();
          faceSu(ctx, box.f1 + 0.01, box.s0, box.z1);
          ctx.fillStyle = 'rgba(255,255,255,0.24)';
          ctx.fillRect(0.25, 0.2, box.s1 - box.s0 - 0.5, 0.26);
          ctx.restore();
        }
      });
    }
  }, 3);
}

// ── Beacon ──────────────────────────────────────────────────────────────

export function beaconSheet(): SpriteSheet {
  const bounds = boundsOf(ROVER_RIG.beacon, 0.6);
  const lamp = (ctx: CanvasRenderingContext2D, colour: string, glow: string): void => {
    drawBox(ctx, { f0: 2.0, f1: 3.2, s0: -3.4, s1: -2.3, z0: DECK, z1: DECK + 0.4 }, '#3a434e', '#2c343e', '#242b34');
    ctx.save();
    faceFs(ctx, 2.2, -3.15, DECK + 0.42);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(0.5, 0.5, 0.7, 0.7, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(0.5, 0.5, 0.36, 0, TAU);
    ctx.fill();
    ctx.restore();
  };
  return cached('rover/beacon', bounds, (s) => {
    s.add('idle', (ctx) => lamp(ctx, '#7ee0ee', 'rgba(126,216,232,0.4)'));
    s.add('urgent', (ctx) => lamp(ctx, '#ff5a5a', 'rgba(255,90,90,0.5)'));
  }, 2);
}

// ── Charge strip ────────────────────────────────────────────────────────

export function chargeSheet(): SpriteSheet {
  const b = ROVER_RIG.charge;
  const bounds = boundsOf(b, 0.3);
  return cached('rover/charge', bounds, (s) => {
    for (let lit = 0; lit <= 5; lit++) {
      s.add(String(lit), (ctx) => {
        const low = lit <= 1;
        ctx.save();
        // Laid flat on the front deck, where the high camera sees it.
        faceFs(ctx, b.f0, b.s0, b.z1);
        for (let i = 0; i < 5; i++) {
          const on = i < lit;
          ctx.fillStyle = on ? (low ? '#ff6b6b' : '#6fdc8c') : 'rgba(18,22,30,0.8)';
          ctx.fillRect(i * 0.62, 0.15, 0.44, b.s1 - b.s0 - 0.3);
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.lineWidth = 0.06;
          ctx.strokeRect(i * 0.62, 0.15, 0.44, b.s1 - b.s0 - 0.3);
        }
        ctx.restore();
      });
    }
  }, 6);
}

// ── Scanner whip ────────────────────────────────────────────────────────

export function scannerSheet(): SpriteSheet {
  const bounds = boundsOf(ROVER_RIG.scanner, 0.5);
  return cached('rover/scanner', bounds, (s) => {
    s.add('whip', (ctx) => {
      ctx.save();
      faceFu(ctx, -8.4, -2.3, DECK);
      ctx.strokeStyle = '#9aa3ad';
      ctx.lineWidth = 0.13;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-0.8, -2.6, -0.9, -4.8);
      ctx.stroke();
      ctx.fillStyle = '#4a525e';
      ctx.beginPath();
      ctx.arc(0, 0, 0.28, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(126,220,236,0.9)';
      ctx.beginPath();
      ctx.arc(-0.9, -4.95, 0.3, 0, TAU);
      ctx.fill();
      ctx.restore();
    });
  });
}

// ── Damage overlay ──────────────────────────────────────────────────────

export function damageSheet(): SpriteSheet {
  const b = ROVER_RIG.damage;
  const bounds = boundsOf(b, 0.3);
  return cached('rover/damage', bounds, (s) => {
    for (let i = 1; i <= DAMAGE_FRAMES; i++) {
      const w = i / DAMAGE_FRAMES;
      s.add(String(i), (ctx) => {
        ctx.save();
        faceFs(ctx, 0, 0, b.z1);
        ctx.fillStyle = `rgba(28,22,26,${0.2 + w * 0.4})`;
        ctx.beginPath();
        ctx.ellipse(-3.6, 0.2, 1.4 + w * 1.6, 0.5 + w * 0.7, 0.5, 0, TAU);
        ctx.ellipse(2.2, -0.4, 1.0 + w * 1.2, 0.4 + w * 0.55, -0.7, 0, TAU);
        ctx.fill();
        if (i >= 3) {
          ctx.strokeStyle = 'rgba(58,48,50,0.7)';
          ctx.lineWidth = 0.13;
          ctx.beginPath();
          ctx.moveTo(-0.4, -1.4);
          ctx.lineTo(0.5, 0.4);
          ctx.lineTo(-0.6, 1.8);
          ctx.stroke();
        }
        ctx.restore();
      });
    }
  }, 4);
}

// ── Flat (top-down) glyph modules ───────────────────────────────────────
// The 2D view is a different camera, so it has its own sheet. It is still
// module based: wheels, hull, solar and mast. Forward is +x, starboard +y.

export const TOP_BOUNDS: SheetBounds = { x: -9.8, y: -5.2, w: 24.6, h: 10.4 };

export function topSheet(colour: string): SpriteSheet {
  return cached(`rover/top:${colour}`, TOP_BOUNDS, (s) => {
    // Six wheel nubs, outside the hull on both sides.
    s.add('wheels', (ctx) => {
      ctx.fillStyle = 'rgba(16,20,28,0.92)';
      for (const f of ROVER_RIG.axles) {
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(f, side * 4.9, 2.1, 1.35, 0, 0, TAU);
          ctx.fill();
        }
      }
    });
    // Long, low hull with a tapered nose.
    s.add('hull', (ctx) => {
      ctx.beginPath();
      ctx.moveTo(8.7, 0);
      ctx.quadraticCurveTo(8.0, -3.3, 6.2, -3.3);
      ctx.lineTo(-7.6, -4.1);
      ctx.quadraticCurveTo(-8.4, -4.1, -8.4, -2.8);
      ctx.lineTo(-8.4, 2.8);
      ctx.quadraticCurveTo(-8.4, 4.1, -7.6, 4.1);
      ctx.lineTo(6.2, 3.3);
      ctx.quadraticCurveTo(8.0, 3.3, 8.7, 0);
      ctx.closePath();
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,14,24,0.8)';
      ctx.lineWidth = 0.28;
      ctx.stroke();
    });
    s.add('solar', (ctx) => {
      ctx.fillStyle = 'rgba(37,72,132,0.95)';
      rounded(ctx, -7.6, -3.3, 5.9, 6.6, 0.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,190,255,0.4)';
      ctx.lineWidth = 0.14;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-7.6 + (i * 5.9) / 4, -3.3);
        ctx.lineTo(-7.6 + (i * 5.9) / 4, 3.3);
        ctx.stroke();
      }
    });
    s.add('mast', (ctx) => {
      ctx.fillStyle = '#e8eef6';
      ctx.beginPath();
      ctx.arc(4.6, -0.5, 1.1, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#28303d';
      ctx.beginPath();
      ctx.arc(4.6, -0.5, 0.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#c3ccd8';
      ctx.beginPath();
      ctx.arc(-8.1, 0.6, 0.8, 0, TAU);
      ctx.fill();
    });
  }, 4);
}

/** A rounded rectangle in face space. */
export function rounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
