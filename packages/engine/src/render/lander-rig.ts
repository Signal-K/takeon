import type { Structure } from '../types.js';
import { shade } from './sprites.js';
import { SpriteSheet, type SheetBounds } from './sheet.js';
import {
  ROVER_DENSITY,
  ROVER_GROUND_Y,
  TAU,
  boundsOf,
  drawBox,
  proj,
  setRigHeading,
  type Box,
} from './rover-rig.js';
import {
  landerDeploy,
  landerLevel,
  landerModules,
  moduleLevel,
  type LanderKit,
  type LanderModuleId,
} from '../world/lander-kits.js';

/**
 * Lander rig: the art half of a lander kit.
 *
 * Landers use the rover's body space and camera (`proj` from `rover-rig`):
 * `f` forward, `s` starboard, `z` up. So a lander and a rover on the same
 * tile stand in the same light, at the same angle.
 *
 * Every module has its own sheet, exactly like the rover:
 *
 *   stage, legs, nozzles, bus, airbags, petals, ramp, mast, solar, dish,
 *   boom, RTG, beacon
 *
 * A module appears at its level and unfolds over the deploy fraction of that
 * level, so upgrades rise and open instead of popping in.
 */

/**
 * Art scale: one lander body unit is this many structure art units.
 * A lander is the craft that carries a rover down, so it is drawn larger
 * than the rover, not smaller.
 */
export const LANDER_SCALE = 6.2;

const LEG_FRAMES = 6;
const PETAL_FRAMES = 6;
const AIRBAG_FRAMES = 4;
const RAMP_FRAMES = 6;
const MAST_FRAMES = 6;
const SOLAR_FRAMES = 4;
const DISH_FRAMES = 8;
const BOOM_FRAMES = 6;

interface Vec {
  f: number;
  s: number;
}

interface LanderShape {
  bus: Box;
  stage?: Box;
  deckZ: number;
  /** Footpad positions. */
  feet: Vec[];
  mast: { f: number; s: number; top: number; headF: number };
  dish: { f: number; s: number; z: number; r: number };
  solar: Box;
  boom: { f: number; s: number; z: number; reach: number; drop: number };
  rtg?: Box;
  beacon: Vec;
  airbags?: { r: number };
  ramp?: { f0: number; f1: number };
}

const VIKING: LanderShape = {
  bus: { f0: -3.6, f1: 3.6, s0: -3.0, s1: 3.0, z0: 3.4, z1: 5.6 },
  stage: { f0: -2.9, f1: 2.9, s0: -2.3, s1: 2.3, z0: 1.1, z1: 3.4 },
  deckZ: 5.6,
  // Four feet splay well outside the bus, so each leg reads as a leg.
  feet: [
    { f: 3.9, s: -4.7 },
    { f: 3.9, s: 4.7 },
    { f: -4.3, s: -4.5 },
    { f: -4.3, s: 4.5 },
  ],
  mast: { f: -0.2, s: -2.2, top: 9.4, headF: 0.7 },
  dish: { f: -3.4, s: 1.4, z: 8.2, r: 1.85 },
  solar: { f0: -2.6, f1: 2.8, s0: -2.4, s1: 2.4, z0: 5.6, z1: 5.92 },
  boom: { f: 3.6, s: -2.0, z: 4.9, reach: 3.0, drop: 3.4 },
  rtg: { f0: 1.4, f1: 2.8, s0: 0.6, s1: 2.0, z0: 5.6, z1: 7.0 },
  beacon: { f: -0.2, s: -2.8 },
};

const PATHFINDER: LanderShape = {
  bus: { f0: -2.6, f1: 2.6, s0: -2.6, s1: 2.6, z0: 2.2, z1: 4.6 },
  deckZ: 4.6,
  feet: [
    { f: 3.4, s: -4.1 },
    { f: 3.4, s: 4.1 },
    { f: -4.0, s: -4.0 },
    { f: -4.0, s: 4.0 },
  ],
  mast: { f: -1.0, s: -1.5, top: 8.2, headF: 0.6 },
  dish: { f: -2.0, s: 1.2, z: 6.6, r: 1.0 },
  solar: { f0: -2.2, f1: 2.2, s0: -2.2, s1: 2.2, z0: 4.6, z1: 4.9 },
  boom: { f: 2.6, s: -1.6, z: 4.1, reach: 2.6, drop: 2.6 },
  beacon: { f: -0.2, s: -2.4 },
  airbags: { r: 3.6 },
  ramp: { f0: 2.6, f1: 6.2 },
};

function shapeFor(kit: LanderKit): LanderShape {
  return kit.type === 'lander-pathfinder' ? PATHFINDER : VIKING;
}

// ── Sheet cache ─────────────────────────────────────────────────────────

const sheets = new Map<string, SpriteSheet>();

function cached(key: string, bounds: SheetBounds, build: (s: SpriteSheet) => void, cols = 8): SpriteSheet {
  const found = sheets.get(key);
  if (found) return found;
  if (sheets.size > 60) sheets.clear();
  const s = new SpriteSheet(key, bounds, ROVER_DENSITY, cols);
  build(s);
  sheets.set(key, s);
  return s;
}

export function clearLanderSheets(): void {
  sheets.clear();
}

function stamp(
  ctx: CanvasRenderingContext2D,
  sheet: SpriteSheet,
  frame: string,
  f = 0,
  s = 0,
  z = 0,
): void {
  const p = proj(f, s, z);
  ctx.save();
  ctx.translate(p.x, p.y);
  sheet.draw(ctx, frame);
  ctx.restore();
}

function frameIndex(a: number, frames: number): string {
  return String(Math.max(0, Math.min(frames - 1, Math.round(a * (frames - 1)))));
}

// ── Shared helpers ──────────────────────────────────────────────────────

/** Art on a side face: local x = forward, local y = down from `z`. */
function faceFu(ctx: CanvasRenderingContext2D, f: number, s: number, z: number): void {
  const o = proj(f, s, z);
  ctx.transform(0.866, 0.25, 0, 0.866, o.x, o.y);
}

/** Art on a horizontal face: local x = forward, local y = starboard. */
function faceFs(ctx: CanvasRenderingContext2D, f: number, s: number, z: number): void {
  const o = proj(f, s, z);
  ctx.transform(0.866, 0.25, 0.5, -0.433, o.x, o.y);
}

function foil(ctx: CanvasRenderingContext2D, b: Box, colour: string): void {
  ctx.save();
  faceFu(ctx, b.f0, b.s0, b.z1);
  const h = b.z1 - b.z0;
  ctx.fillStyle = colour;
  ctx.fillRect(0.2, h * 0.28, b.f1 - b.f0 - 0.4, h * 0.34);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(0.2, h * 0.28, b.f1 - b.f0 - 0.4, 0.12);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0.2, h * 0.56, b.f1 - b.f0 - 0.4, 0.1);
  ctx.restore();
}

// ── Bus and descent stage ───────────────────────────────────────────────

function busSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const b = sh.bus;
  const bounds = boundsOf({ ...b, f0: b.f0 - 0.5, f1: b.f1 + 0.5, s0: b.s0 - 0.5, s1: b.s1 + 0.5 }, 0.4);
  return cached(`lander/${kit.type}/bus`, bounds, (s) => {
    s.add('bus', (ctx) => {
      const base = shade(kit.body, 1);
      // Stepped hull: a narrower lower deck under the bus, so the silhouette
      // is not one flat slab and the leg hips have something to bolt to.
      drawBox(
        ctx,
        { f0: b.f0 + 0.55, f1: b.f1 - 0.55, s0: b.s0 + 0.5, s1: b.s1 - 0.5, z0: b.z0 - 1.1, z1: b.z0 + 0.15 },
        shade(base, 0.82),
        shade(base, 0.54),
        shade(base, 0.4),
      );
      drawBox(ctx, b, shade(base, 1.08), shade(base, 0.68), shade(base, 0.5));
      foil(ctx, b, kit.accent);
      // Ribs and a dark band along the near flank, so the bus reads as a hull.
      ctx.save();
      faceFu(ctx, b.f0 + 0.3, b.s0, b.z1);
      const len = b.f1 - b.f0 - 0.6;
      const hgt = b.z1 - b.z0;
      ctx.fillStyle = 'rgba(24,32,44,0.22)';
      ctx.fillRect(0, hgt - 0.9, len, 0.9);
      ctx.strokeStyle = 'rgba(30,40,54,0.28)';
      ctx.lineWidth = 0.14;
      for (let i = 1; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo((i * len) / 6, hgt * 0.3);
        ctx.lineTo((i * len) / 6, hgt - 0.95);
        ctx.stroke();
      }
      ctx.restore();
      // Deck plate and hatch.
      ctx.save();
      faceFs(ctx, b.f0 + 0.6, b.s0 + 0.6, sh.deckZ + 0.01);
      ctx.fillStyle = 'rgba(30,38,50,0.28)';
      ctx.fillRect(0, 0, b.f1 - b.f0 - 1.2, b.s1 - b.s0 - 1.2);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(0.3, 0.3, b.f1 - b.f0 - 1.8, b.s1 - b.s0 - 1.8);
      ctx.restore();
    });
  }, 2);
}

function stageSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const st = sh.stage;
  if (!st) {
    const empty = boundsOf(VIKING.bus, 0.2);
    return cached(`lander/${kit.type}/stage`, empty, (s) => s.add('none', () => undefined));
  }
  const bounds = boundsOf(st, 0.4);
  return cached(`lander/${kit.type}/stage`, bounds, (s) => {
    s.add('stage', (ctx) => {
      // Gold foil over a metal drum — the descent stage, not a crate.
      const base = shade('#bfae86', 1);
      drawBox(ctx, st, shade(base, 1.1), shade(base, 0.72), shade(base, 0.5));
      ctx.save();
      faceFu(ctx, st.f0, st.s0, st.z1);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 0.1;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0.3, (i * (st.z1 - st.z0)) / 4);
        ctx.lineTo(st.f1 - st.f0 - 0.3, (i * (st.z1 - st.z0)) / 4);
        ctx.stroke();
      }
      ctx.restore();
    });
  }, 2);
}

function nozzleSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const st = sh.stage ?? sh.bus;
  const bounds = boundsOf({ ...st, z0: 0.2, z1: st.z0 }, 0.5);
  return cached(`lander/${kit.type}/nozzles`, bounds, (s) => {
    s.add('nozzles', (ctx) => {
      for (const v of [{ f: 1.9, s: 0 }, { f: -1.4, s: 1.5 }, { f: -1.4, s: -1.5 }]) {
        const a = proj(v.f, v.s, st.z0 + 0.2);
        const b = proj(v.f, v.s, 0.6);
        ctx.fillStyle = '#4a515c';
        ctx.beginPath();
        ctx.moveTo(a.x - 0.42, a.y);
        ctx.lineTo(a.x + 0.42, a.y);
        ctx.lineTo(b.x + 0.24, b.y);
        ctx.lineTo(b.x - 0.24, b.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2a3038';
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, 0.26, 0.12, 0, 0, TAU);
        ctx.fill();
      }
    });
  }, 2);
}

// ── Legs ────────────────────────────────────────────────────────────────

/**
 * Bounds for a leg sheet: the bus plus every foot.
 *
 * A sheet cell is a fixed rectangle, so art outside the bounds is cut off.
 * Bounds taken from the bus alone clipped the feet and left a slab.
 */
function legBounds(sh: LanderShape): SheetBounds {
  let f0 = sh.bus.f0;
  let f1 = sh.bus.f1;
  let s0 = sh.bus.s0;
  let s1 = sh.bus.s1;
  for (const foot of sh.feet) {
    f0 = Math.min(f0, foot.f);
    f1 = Math.max(f1, foot.f);
    s0 = Math.min(s0, foot.s);
    s1 = Math.max(s1, foot.s);
  }
  return boundsOf({ f0, f1, s0, s1, z0: -0.5, z1: sh.bus.z1 + 0.4 }, 1.1);
}

function legSheet(kit: LanderKit, far: boolean): SpriteSheet {
  const sh = shapeFor(kit);
  const bounds = legBounds(sh);
  return cached(`lander/${kit.type}/legs:${far ? 'far' : 'near'}`, bounds, (s) => {
    for (let i = 0; i < LEG_FRAMES; i++) {
      const a = i / (LEG_FRAMES - 1);
      s.add(String(i), (ctx) => {
        const feet = sh.feet.filter((v) => (far ? v.s > 0 : v.s <= 0));
        for (const foot of feet) {
          // Hip on the bus edge, foot on the ground. `a` swings the leg down
          // and out, so the lander settles onto its pads instead of popping.
          const side = foot.s < 0 ? -1 : 1;
          const hipS = side * (sh.bus.s1 - 0.12);
          // Hips sit on the lower edge of the hull, so the strut leaves from
          // the base instead of crossing the flank like a pipe.
          const hip = { f: foot.f * 0.5, s: hipS, z: sh.bus.z0 + 0.35 };
          const brace = { f: hip.f, s: hipS * 0.9, z: sh.bus.z0 + 1.3 };
          const open = 0.35 + a * 0.65;
          const land = {
            f: hip.f + (foot.f - hip.f) * open,
            s: hip.s + (foot.s - hip.s) * open,
            z: 0.25,
          };
          const knee = {
            f: hip.f + (land.f - hip.f) * 0.62,
            s: hip.s + (land.s - hip.s) * 0.62,
            z: hip.z * 0.45 + land.z * 0.55,
          };
          const hp = proj(hip.f, hip.s, hip.z);
          const bp = proj(brace.f, brace.s, brace.z);
          const kp = proj(knee.f, knee.s, knee.z);
          const lp = proj(land.f, land.s, land.z);
          const width = far ? 0.46 : 0.66;

          // Dark outline, then the strut, then the accent sleeve.
          ctx.strokeStyle = 'rgba(16,22,30,0.55)';
          ctx.lineWidth = width + 0.34;
          ctx.beginPath();
          ctx.moveTo(hp.x, hp.y);
          ctx.lineTo(kp.x, kp.y);
          ctx.lineTo(lp.x, lp.y);
          ctx.moveTo(bp.x, bp.y);
          ctx.lineTo(kp.x, kp.y);
          ctx.stroke();

          ctx.strokeStyle = shade(kit.body, far ? 0.66 : 0.96);
          ctx.lineWidth = width;
          ctx.stroke();

          // Piston sleeve on the upper leg: short, so it reads as a joint
          // rather than a band across the hull.
          ctx.strokeStyle = shade(kit.accent, far ? 0.68 : 0.92);
          ctx.lineWidth = width * 0.95;
          ctx.beginPath();
          ctx.moveTo(hp.x, hp.y);
          ctx.lineTo(hp.x + (kp.x - hp.x) * 0.32, hp.y + (kp.y - hp.y) * 0.32);
          ctx.stroke();

          // Knee joint and ankle.
          ctx.fillStyle = far ? '#4e5560' : '#6a727d';
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, width * 0.55, 0, TAU);
          ctx.fill();

          // Footpad: a wide pad that sits on the ground.
          ctx.fillStyle = far ? '#5b636e' : '#6d7580';
          ctx.beginPath();
          ctx.ellipse(lp.x, lp.y + 0.08, far ? 0.82 : 1.05, far ? 0.34 : 0.44, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = far ? '#87909b' : '#a3acb7';
          ctx.beginPath();
          ctx.ellipse(lp.x, lp.y - 0.02, far ? 0.5 : 0.64, far ? 0.2 : 0.26, 0, 0, TAU);
          ctx.fill();
        }
      });
    }
  }, 6);
}

// ── Airbags and petals (Pathfinder) ─────────────────────────────────────

function airbagSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const r = sh.airbags?.r ?? 3.4;
  const bounds = boundsOf({ f0: -r - 1, f1: r + 1, s0: -r - 1, s1: r + 1, z0: -0.6, z1: r * 2 }, 0.5);
  return cached(`lander/${kit.type}/airbags`, bounds, (s) => {
    for (let i = 0; i < AIRBAG_FRAMES; i++) {
      const a = 1 - i / (AIRBAG_FRAMES - 1);
      s.add(String(i), (ctx) => {
        const lobes = [
          { f: 0, s: 0, r: r * a },
          { f: r * 0.7 * a, s: -r * 0.45 * a, r: r * 0.62 * a },
          { f: -r * 0.6 * a, s: r * 0.5 * a, r: r * 0.58 * a },
          { f: -r * 0.5 * a, s: -r * 0.55 * a, r: r * 0.5 * a },
        ];
        for (const lobe of lobes) {
          if (lobe.r < 0.2) continue;
          const c = proj(lobe.f, lobe.s, lobe.r * 0.85);
          const g = ctx.createRadialGradient(c.x - lobe.r * 0.4, c.y - lobe.r * 0.5, 0.4, c.x, c.y, lobe.r * 1.3);
          g.addColorStop(0, 'rgba(238,232,214,0.96)');
          g.addColorStop(0.7, 'rgba(214,206,184,0.96)');
          g.addColorStop(1, 'rgba(168,160,140,0.96)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(c.x, c.y, lobe.r, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = 'rgba(120,112,96,0.4)';
          ctx.lineWidth = 0.1;
          ctx.stroke();
        }
      });
    }
  }, 4);
}

function petalSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const b = sh.bus;
  const reach = 3.0;
  const bounds = boundsOf(
    { f0: b.f0 - reach, f1: b.f1 + reach, s0: b.s0 - reach, s1: b.s1 + reach, z0: -0.4, z1: b.z1 + 3.4 },
    0.4,
  );
  return cached(`lander/${kit.type}/petals`, bounds, (s) => {
    for (let i = 0; i < PETAL_FRAMES; i++) {
      const a = i / (PETAL_FRAMES - 1);
      s.add(String(i), (ctx) => {
        // Four panels hinge on the body's top edges and swing out and down.
        const sides: { h0: Vec; h1: Vec; out: Vec }[] = [
          { h0: { f: b.f1, s: b.s0 }, h1: { f: b.f1, s: b.s1 }, out: { f: 1, s: 0 } },
          { h0: { f: b.f0, s: b.s0 }, h1: { f: b.f0, s: b.s1 }, out: { f: -1, s: 0 } },
          { h0: { f: b.f0, s: b.s1 }, h1: { f: b.f1, s: b.s1 }, out: { f: 0, s: 1 } },
          { h0: { f: b.f0, s: b.s0 }, h1: { f: b.f1, s: b.s0 }, out: { f: 0, s: -1 } },
        ];
        for (const side of sides) {
          // Folded: panels stand up like sails. Open: they lie out as a low
          // platform the ramp can reach the ground from.
          const edgeZ = b.z1 + (1 - a) * 2.2 - a * 1.5;
          const push = a * reach;
          const p0 = proj(side.h0.f, side.h0.s, b.z1);
          const p1 = proj(side.h1.f, side.h1.s, b.z1);
          const q0 = proj(
            side.h0.f + side.out.f * push,
            side.h0.s + side.out.s * push,
            edgeZ,
          );
          const q1 = proj(
            side.h1.f + side.out.f * push,
            side.h1.s + side.out.s * push,
            edgeZ,
          );
          ctx.fillStyle = a > 0.85 ? shade(kit.body, 1.02) : shade(kit.body, 0.88);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(q1.x, q1.y);
          ctx.lineTo(q0.x, q0.y);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(40,48,60,0.4)';
          ctx.lineWidth = 0.1;
          ctx.stroke();
        }
      });
    }
  }, 6);
}

function rampSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const r = sh.ramp ?? { f0: 2.6, f1: 5.6 };
  const bounds = boundsOf({ f0: r.f0 - 0.5, f1: r.f1 + 1.0, s0: -2.0, s1: 2.0, z0: -0.4, z1: sh.bus.z1 }, 0.4);
  return cached(`lander/${kit.type}/ramp`, bounds, (s) => {
    for (let i = 0; i < RAMP_FRAMES; i++) {
      const a = i / (RAMP_FRAMES - 1);
      s.add(String(i), (ctx) => {
        const inner = proj(r.f0, 0, sh.bus.z1 - 0.6);
        const tipF = r.f0 + (r.f1 - r.f0) * a;
        const tipZ = sh.bus.z1 - 0.6 - (sh.bus.z1 - 0.4) * a;
        const tip = proj(tipF, 0, tipZ);
        ctx.strokeStyle = shade(kit.body, 0.7);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.stroke();
        ctx.strokeStyle = shade(kit.body, 1.06);
        ctx.lineWidth = 1.0;
        ctx.stroke();
        // Side rails give the ramp some thickness.
        ctx.strokeStyle = shade(kit.accent, 1.1);
        ctx.lineWidth = 0.14;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y - 0.5);
        ctx.lineTo(tip.x, tip.y - 0.5);
        ctx.stroke();
      });
    }
  }, 6);
}

// ── Instruments ─────────────────────────────────────────────────────────

function mastSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const m = sh.mast;
  const bounds = boundsOf(
    { f0: m.f - 1.4, f1: m.f + 1.6, s0: m.s - 0.7, s1: m.s + 0.7, z0: sh.deckZ, z1: m.top + 1.4 },
    0.5,
  );
  return cached(`lander/${kit.type}/mast`, bounds, (s) => {
    for (let i = 0; i < MAST_FRAMES; i++) {
      const a = i / (MAST_FRAMES - 1);
      s.add(String(i), (ctx) => {
        const top = sh.deckZ + (m.top - sh.deckZ) * (0.25 + a * 0.75);
        drawBox(
          ctx,
          { f0: m.f - 0.24, f1: m.f + 0.24, s0: m.s - 0.24, s1: m.s + 0.24, z0: sh.deckZ, z1: top },
          '#cfd6e0',
          '#9ba5b2',
          '#7f8894',
        );
        // Sensor head: a small stereo box on a short cross-arm.
        drawBox(
          ctx,
          { f0: m.f - 0.5, f1: m.f + m.headF, s0: m.s - 0.55, s1: m.s + 0.3, z0: top, z1: top + 0.95 },
          '#eef2f7',
          '#c6cfda',
          '#a6b0bd',
        );
        const lens = proj(m.f + m.headF + 0.01, m.s - 0.4, top + 0.55);
        ctx.fillStyle = '#161b24';
        ctx.beginPath();
        ctx.arc(lens.x - 0.18, lens.y, 0.17, 0, TAU);
        ctx.arc(lens.x + 0.16, lens.y, 0.13, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#8fd0ff';
        ctx.beginPath();
        ctx.arc(lens.x - 0.18, lens.y, 0.08, 0, TAU);
        ctx.fill();
      });
    }
  }, 6);
}

function solarSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const b = sh.solar;
  const bounds = boundsOf(b, 0.35);
  return cached(`lander/${kit.type}/solar`, bounds, (s) => {
    for (let i = 0; i < SOLAR_FRAMES; i++) {
      const a = i / (SOLAR_FRAMES - 1);
      s.add(String(i), (ctx) => {
        const w = (b.f1 - b.f0) * a;
        if (w < 0.2) return;
        drawBox(ctx, { ...b, f1: b.f0 + w }, '#6d7885', '#4e5764', '#414a56');
        ctx.save();
        faceFs(ctx, b.f0 + 0.25, b.s0 + 0.25, b.z1 + 0.02);
        const pw = w - 0.5;
        const pd = b.s1 - b.s0 - 0.5;
        if (pw <= 0) {
          ctx.restore();
          return;
        }
        const panel = ctx.createLinearGradient(0, 0, pw, pd);
        panel.addColorStop(0, '#1b3a6b');
        panel.addColorStop(0.55, '#2d5b9e');
        panel.addColorStop(1, '#17305a');
        ctx.fillStyle = panel;
        ctx.fillRect(0, 0, pw, pd);
        ctx.strokeStyle = 'rgba(160,200,255,0.3)';
        ctx.lineWidth = 0.07;
        for (let k = 1; k < 5; k++) {
          ctx.beginPath();
          ctx.moveTo((k * pw) / 5, 0);
          ctx.lineTo((k * pw) / 5, pd);
          ctx.stroke();
        }
        for (let k = 1; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(0, (k * pd) / 4);
          ctx.lineTo(pw, (k * pd) / 4);
          ctx.stroke();
        }
        ctx.restore();
      });
    }
  }, 4);
}

function dishSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const d = sh.dish;
  const bounds = boundsOf(
    { f0: d.f - 0.9, f1: d.f + 0.9, s0: d.s - d.r - 0.4, s1: d.s + d.r + 0.4, z0: sh.deckZ, z1: d.z + d.r + 0.4 },
    0.4,
  );
  return cached(`lander/${kit.type}/dish`, bounds, (s) => {
    for (let i = 0; i < DISH_FRAMES; i++) {
      const ang = (i / DISH_FRAMES) * TAU;
      s.add(String(i), (ctx) => {
        drawBox(
          ctx,
          { f0: d.f - 0.18, f1: d.f + 0.18, s0: d.s - 0.18, s1: d.s + 0.18, z0: sh.deckZ, z1: d.z - 0.2 },
          '#b6bec9',
          '#8b94a1',
          '#737c88',
        );
        const c = proj(d.f, d.s, d.z);
        const rx = d.r * (0.7 + 0.3 * Math.abs(Math.cos(ang)));
        const g = ctx.createLinearGradient(c.x, c.y - d.r, c.x, c.y + d.r);
        g.addColorStop(0, '#f0f4f9');
        g.addColorStop(1, '#9aa4b1');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, rx, d.r, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(96,108,124,0.5)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 0.12, rx * 0.72, d.r * 0.72, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#6f7885';
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, rx, d.r, 0, 0, TAU);
        ctx.stroke();
      });
    }
  }, 8);
}

function boomSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const bm = sh.boom;
  const bounds = boundsOf(
    { f0: bm.f - 0.6, f1: bm.f + bm.reach + 1.2, s0: bm.s - 0.8, s1: bm.s + 0.8, z0: -0.4, z1: bm.z + 0.6 },
    0.4,
  );
  return cached(`lander/${kit.type}/boom`, bounds, (s) => {
    for (let i = 0; i < BOOM_FRAMES; i++) {
      const a = i / (BOOM_FRAMES - 1);
      s.add(String(i), (ctx) => {
        ctx.save();
        faceFu(ctx, 0, bm.s, 0);
        const hip = proj(bm.f, bm.s, bm.z);
        const elbow = proj(bm.f + bm.reach * 0.55 * a, bm.s, bm.z - 0.4);
        const tip = proj(bm.f + bm.reach * a, bm.s, bm.z - bm.drop * a);
        ctx.strokeStyle = 'rgba(16,22,30,0.5)';
        ctx.lineWidth = 0.34;
        ctx.beginPath();
        ctx.moveTo(hip.x, hip.y);
        ctx.lineTo(elbow.x, elbow.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.stroke();
        ctx.strokeStyle = '#b9c2cd';
        ctx.lineWidth = 0.18;
        ctx.stroke();
        for (const p of [hip, elbow]) {
          ctx.fillStyle = '#5a636e';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.2, 0, TAU);
          ctx.fill();
        }
        // Scoop on the end.
        ctx.fillStyle = '#8e97a3';
        ctx.beginPath();
        ctx.ellipse(tip.x, tip.y, 0.34, 0.22, 0.3, 0, TAU);
        ctx.fill();
        ctx.restore();
      });
    }
  }, 6);
}

function rtgSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const b = sh.rtg ?? VIKING.rtg!;
  const bounds = boundsOf(b, 0.6);
  return cached(`lander/${kit.type}/rtg`, bounds, (s) => {
    s.add('rtg', (ctx) => {
      drawBox(ctx, b, '#8a919c', '#4a4f58', '#3d424b');
      ctx.save();
      faceFu(ctx, b.f0, b.s0, b.z1 - 0.2);
      ctx.strokeStyle = '#a4abb6';
      ctx.lineWidth = 0.08;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0.12, i * 0.36 + 0.1);
        ctx.lineTo(b.f1 - b.f0 - 0.12, i * 0.36 + 0.1);
        ctx.stroke();
      }
      ctx.restore();
    });
  }, 2);
}

function beaconSheet(kit: LanderKit): SpriteSheet {
  const sh = shapeFor(kit);
  const v = sh.beacon;
  const bounds = boundsOf({ f0: v.f - 0.9, f1: v.f + 0.9, s0: v.s - 0.7, s1: v.s + 0.7, z0: sh.deckZ - 0.2, z1: sh.deckZ + 1.6 }, 0.4);
  return cached(`lander/${kit.type}/beacon`, bounds, (s) => {
    const lamp = (ctx: CanvasRenderingContext2D, colour: string, glow: string): void => {
      const c = proj(v.f, v.s, sh.deckZ + 0.55);
      ctx.fillStyle = '#39424d';
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.3, 0, TAU);
      ctx.fill();
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 0.2, 0, TAU);
      ctx.fill();
    };
    s.add('idle', (ctx) => lamp(ctx, '#7ee0ee', 'rgba(126,216,232,0.35)'));
    s.add('urgent', (ctx) => lamp(ctx, '#ffb45a', 'rgba(255,180,90,0.4)'));
  }, 2);
}

interface LanderSheets {
  bus: SpriteSheet;
  stage: SpriteSheet;
  nozzles: SpriteSheet;
  legsFar: SpriteSheet;
  legsNear: SpriteSheet;
  airbags: SpriteSheet;
  petals: SpriteSheet;
  ramp: SpriteSheet;
  mast: SpriteSheet;
  solar: SpriteSheet;
  dish: SpriteSheet;
  boom: SpriteSheet;
  rtg: SpriteSheet;
  beacon: SpriteSheet;
}

const kitSheets = new Map<string, LanderSheets>();

function sheetsFor(kit: LanderKit): LanderSheets {
  const found = kitSheets.get(kit.type);
  if (found) return found;
  const built: LanderSheets = {
    bus: busSheet(kit),
    stage: stageSheet(kit),
    nozzles: nozzleSheet(kit),
    legsFar: legSheet(kit, true),
    legsNear: legSheet(kit, false),
    airbags: airbagSheet(kit),
    petals: petalSheet(kit),
    ramp: rampSheet(kit),
    mast: mastSheet(kit),
    solar: solarSheet(kit),
    dish: dishSheet(kit),
    boom: boomSheet(kit),
    rtg: rtgSheet(kit),
    beacon: beaconSheet(kit),
  };
  kitSheets.set(kit.type, built);
  return built;
}

/** Clear every lander sheet (hot reload, or after editing a kit). */
export function clearLanderKitSheets(): void {
  kitSheets.clear();
  sheets.clear();
}

// ── Compose ─────────────────────────────────────────────────────────────

/** Draw one lander at screen (x, y) with camera zoom `s`. */
export function drawLander(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  kit: LanderKit,
  st: Structure,
  time: number,
  daylight: number,
  powered = false,
): void {
  const level = landerLevel(st);
  const deploy = landerDeploy(st);
  // Landers always stand at heading 0; only the rover turns.
  setRigHeading(0);
  const sheet = sheetsFor(kit);
  const fitted = new Set(landerModules(kit, level));

  /** 0..1 unfold for a module; hidden modules return null. */
  const progressOf = (id: LanderModuleId): number | null => {
    if (!fitted.has(id)) return null;
    const at = moduleLevel(kit, id);
    if (at < level) return 1;
    if (at > level) return null;
    return at === 0 ? 1 : deploy;
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * LANDER_SCALE, s * LANDER_SCALE);
  // Put the footpads on the anchor point, so the feet stand on the tile.
  ctx.translate(0, -ROVER_GROUND_Y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Ground shadow.
  const g = proj(0, 0, 0);
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.scale(1, 0.5);
  const shadow = ctx.createRadialGradient(0, 0, 1.2, 0, 0, 7.4);
  shadow.addColorStop(0, 'rgba(14,24,36,0.42)');
  shadow.addColorStop(1, 'rgba(14,24,36,0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(0, 0, 7.4, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Airbags are the first thing a Pathfinder lands in.
  // Airbags are inflated while it sits on them, then gone once it is up.
  // Only kits that land on bags have them.
  if (shapeFor(kit).airbags) {
    if (level === 0) stamp(ctx, sheet.airbags, '0');
    else if (level === 1) stamp(ctx, sheet.airbags, frameIndex(deploy, AIRBAG_FRAMES));
  }

  stamp(ctx, sheet.legsFar, frameIndex(progressOf('legs') ?? 0, LEG_FRAMES));
  if (progressOf('stage') != null) stamp(ctx, sheet.stage, 'stage');
  if (progressOf('nozzles') != null) stamp(ctx, sheet.nozzles, 'nozzles');
  stamp(ctx, sheet.bus, 'bus');

  if (progressOf('petals') != null) {
    stamp(ctx, sheet.petals, frameIndex(progressOf('petals') ?? 1, PETAL_FRAMES));
  }
  const ramp = progressOf('ramp');
  if (ramp != null) stamp(ctx, sheet.ramp, frameIndex(ramp, RAMP_FRAMES));
  const solar = progressOf('solar');
  if (solar != null) stamp(ctx, sheet.solar, frameIndex(solar, SOLAR_FRAMES));
  if (progressOf('rtg') != null) stamp(ctx, sheet.rtg, 'rtg');
  const dish = progressOf('dish');
  if (dish != null) {
    const sweep = Math.floor((((time * 0.35) % 1) + 1) % 1 * DISH_FRAMES) % DISH_FRAMES;
    stamp(ctx, sheet.dish, String(sweep));
  }
  const mast = progressOf('mast');
  if (mast != null) stamp(ctx, sheet.mast, frameIndex(mast, MAST_FRAMES));
  const boom = progressOf('boom');
  if (boom != null) stamp(ctx, sheet.boom, frameIndex(boom, BOOM_FRAMES));
  stamp(ctx, sheet.legsNear, frameIndex(progressOf('legs') ?? 0, LEG_FRAMES));

  const lamp = progressOf('beacon');
  if (lamp != null) {
    const on = (time % 1.6) / 1.6 < 0.35;
    if (on) stamp(ctx, sheet.beacon, powered ? 'idle' : 'urgent');
  }

  // Night work lights: a soft pool under the bus.
  if (daylight < 0.4) {
    const c = proj(0, 0, 0.4);
    const glow = ctx.createRadialGradient(c.x, c.y, 0.5, c.x, c.y, 7);
    glow.addColorStop(0, `rgba(255,236,190,${0.16 * (1 - daylight)})`);
    glow.addColorStop(1, 'rgba(255,236,190,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 7, 3.4, 0, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

/** Flat (top-down) glyph for a lander, drawn in entity units. */
export function drawLanderGlyph(
  ctx: CanvasRenderingContext2D,
  kit: LanderKit,
  level: number,
  r: number,
  facing: 0 | 1 | 2 | 3,
): void {
  const u = r / 9;
  const sh = shapeFor(kit);
  ctx.save();
  ctx.rotate((facing * Math.PI) / 2);
  ctx.scale(u, u);
  if (kit.type === 'lander-pathfinder') {
    const open = level > 0;
    ctx.fillStyle = open ? kit.body : 'rgba(226,220,200,0.95)';
    if (open) {
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(2.2, -2.6, 3.4, 5.2);
        ctx.restore();
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = shade(kit.body, 0.8);
    ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
  } else {
    ctx.fillStyle = shade(kit.accent, 1);
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = kit.body;
    ctx.fillRect(-3.4, -3, 6.8, 6);
    ctx.strokeStyle = 'rgba(10,14,24,0.7)';
    ctx.lineWidth = 0.3;
    for (const foot of sh.feet) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(foot.f, foot.s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(foot.f, foot.s, 0.6, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}
