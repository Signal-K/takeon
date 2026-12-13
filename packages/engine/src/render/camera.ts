import { project } from './sprites.js';

/**
 * The zoom range of the isometric view runs from orbit to just above the
 * ground, so one continuous control takes you from the whole body down to a
 * single tile. Every zoom level shares one coordinate system: projected world
 * units. `cx/cy` never change meaning, so a tile keeps its place on screen
 * while you zoom.
 */
export const ORBIT_ZOOM = 0.12;
export const SURFACE_MAX_ZOOM = 12;

/** Below this zoom the whole body is drawn as a planet disc. */
export const BAND_ORBIT_MAX = 0.55;
/** From this zoom up the ground is drawn as the surface. */
export const BAND_ATMOSPHERE_MAX = 1.6;

export type ZoomBand = 'orbit' | 'atmosphere' | 'surface';

/**
 * Which band a zoom level belongs to. The thresholds have no gaps: every
 * value from `ORBIT_ZOOM` to `SURFACE_MAX_ZOOM` lands in exactly one band.
 */
export function zoomBand(zoom: number): ZoomBand {
  if (zoom < BAND_ORBIT_MAX) return 'orbit';
  if (zoom < BAND_ATMOSPHERE_MAX) return 'atmosphere';
  return 'surface';
}

/**
 * Smooth 0..1 ramp between two zoom levels, used to cross-fade the bands so
 * a zoom sweep never pops from one layer to the next. Returns 0 at or below
 * `to` and 1 at or above `from` when `from > to` (zoom-out direction).
 */
export function zoomFade(from: number, to: number, zoom: number): number {
  if (from === to) return zoom >= from ? 1 : 0;
  const t = Math.max(0, Math.min(1, (zoom - to) / (from - to)));
  return t * t * (3 - 2 * t);
}

/** Where the camera is allowed to pan, in projected units. */
export interface CameraBounds {
  cx: number;
  cy: number;
  r: number;
}

/**
 * 2D camera over the projected iso plane.
 * `cx/cy` are the projected-space coordinates at the viewport centre.
 */
export class Camera {
  cx = 0;
  cy = 0;
  /** Closer three-quarter framing: the rover reads large, with a pocket of
   * ice and rock around it. Hosts can still zoom out. */
  zoom = 3.2;
  /** Where a smooth zoom is heading. `smooth()` eases `zoom` toward it. */
  zoomTarget = 3.2;
  minZoom = ORBIT_ZOOM;
  maxZoom = SURFACE_MAX_ZOOM;
  viewW = 800;
  viewH = 600;
  follow = true;
  /** Optional circular pan limit, set by a view that knows its world disc. */
  bounds: CameraBounds | null = null;

  /** Zoom set from outside, applied at the previous frame. */
  private lastZoom = this.zoom;
  /** A projected point kept under a screen point while a zoom animates. */
  private focus: { px: number; py: number; sx: number; sy: number } | null = null;

  centerOnTile(x: number, y: number, z: number): void {
    const p = project(x, y, z);
    this.cx = p.sx;
    this.cy = p.sy;
  }

  panBy(dxScreen: number, dyScreen: number): void {
    this.cx -= dxScreen / this.zoom;
    this.cy -= dyScreen / this.zoom;
    this.follow = false;
    this.focus = null;
    this.clamp();
  }

  /**
   * Hard zoom, used when a save is restored or a view wants an exact level.
   * No animation: `zoom` changes now.
   */
  setZoom(z: number, pivotX?: number, pivotY?: number): void {
    const nz = this.clampZoomValue(z);
    if (pivotX !== undefined && pivotY !== undefined) {
      const wx = this.cx + (pivotX - this.viewW / 2) / this.zoom;
      const wy = this.cy + (pivotY - this.viewH / 2) / this.zoom;
      this.cx = wx - (pivotX - this.viewW / 2) / nz;
      this.cy = wy - (pivotY - this.viewH / 2) / nz;
    }
    this.zoom = nz;
    this.zoomTarget = nz;
    this.lastZoom = nz;
    this.focus = null;
    this.clamp();
  }

  /**
   * Smooth zoom: set the level to reach, and the camera eases toward it in
   * `smooth()`. With a pivot, the point under the cursor stays under the
   * cursor for the whole sweep.
   */
  zoomTo(z: number, pivotX?: number, pivotY?: number): void {
    const nz = this.clampZoomValue(z);
    if (pivotX !== undefined && pivotY !== undefined) {
      const px = this.cx + (pivotX - this.viewW / 2) / this.zoom;
      const py = this.cy + (pivotY - this.viewH / 2) / this.zoom;
      this.focus = { px, py, sx: pivotX, sy: pivotY };
    } else if (Math.abs(nz - this.zoom) > 1e-6) {
      this.focus = null;
    }
    this.zoomTarget = nz;
  }

  /** Zoom by a factor around a screen point, e.g. one wheel notch. */
  zoomBy(factor: number, pivotX?: number, pivotY?: number): void {
    this.zoomTo(this.zoomTarget * factor, pivotX, pivotY);
  }

  /**
   * Ease the zoom toward `zoomTarget`. Frame-rate independent, and it never
   * overshoots past the target or the range limits.
   */
  smooth(dt: number): void {
    // A host may write `camera.zoom` directly (save restore, a view switch).
    // Treat that as a hard set, not something to fight.
    if (Math.abs(this.zoom - this.lastZoom) > 1e-6) {
      this.zoomTarget = this.clampZoomValue(this.zoom);
      this.focus = null;
    }
    this.zoomTarget = this.clampZoomValue(this.zoomTarget);

    const delta = this.zoomTarget - this.zoom;
    const settled = Math.abs(delta) < 0.002 * Math.max(0.1, this.zoomTarget);
    if (settled) {
      this.zoom = this.zoomTarget;
    } else {
      const k = 1 - Math.exp(-Math.max(0, dt) * 14);
      let next = this.zoom + delta * k;
      // Do not step past the target in a single frame.
      if ((delta > 0 && next > this.zoomTarget) || (delta < 0 && next < this.zoomTarget)) {
        next = this.zoomTarget;
      }
      this.zoom = this.clampZoomValue(next);
    }

    // Keep the pivot point pinned while the level changes. The last frame
    // still pins: the zoom jumps to the target there, so the centre must
    // move with it.
    if (this.focus && !this.follow) {
      this.cx = this.focus.px - (this.focus.sx - this.viewW / 2) / this.zoom;
      this.cy = this.focus.py - (this.focus.sy - this.viewH / 2) / this.zoom;
    }
    if (settled) this.focus = null;
    this.clamp();
    this.lastZoom = this.zoom;
  }

  /** Pull the centre back inside `bounds` if it has left them. */
  clamp(): void {
    const b = this.bounds;
    if (!b || b.r <= 0) return;
    const dx = this.cx - b.cx;
    const dy = this.cy - b.cy;
    const d = Math.hypot(dx, dy);
    if (d <= b.r) return;
    const k = b.r / d;
    this.cx = b.cx + dx * k;
    this.cy = b.cy + dy * k;
  }

  clampZoomValue(z: number): number {
    if (!Number.isFinite(z)) return this.zoom;
    return Math.max(this.minZoom, Math.min(this.maxZoom, z));
  }

  /** Projected-space -> canvas pixels. */
  toScreen(px: number, py: number): { x: number; y: number } {
    return {
      x: (px - this.cx) * this.zoom + this.viewW / 2,
      y: (py - this.cy) * this.zoom + this.viewH / 2,
    };
  }

  /** Canvas pixels -> projected-space. */
  toProjected(x: number, y: number): { px: number; py: number } {
    return {
      px: this.cx + (x - this.viewW / 2) / this.zoom,
      py: this.cy + (y - this.viewH / 2) / this.zoom,
    };
  }
}
