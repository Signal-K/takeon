import { describe, expect, it } from 'vitest';
import {
  BAND_ATMOSPHERE_MAX,
  BAND_ORBIT_MAX,
  Camera,
  ORBIT_ZOOM,
  SURFACE_MAX_ZOOM,
  zoomBand,
  zoomFade,
} from '../src/render/camera.js';

/**
 * The zoom range is one continuous control from orbit to the surface. These
 * tests cover the pure maths only: no canvas, no renderer.
 */

function makeCamera(): Camera {
  const cam = new Camera();
  cam.viewW = 400;
  cam.viewH = 300;
  cam.zoom = 3.2;
  cam.zoomTarget = 3.2;
  cam.follow = false;
  return cam;
}

function run(cam: Camera, frames: number): void {
  for (let i = 0; i < frames; i++) cam.smooth(1 / 60);
}

describe('zoom bands', () => {
  it('reports surface, atmosphere and orbit at the documented edges', () => {
    expect(zoomBand(ORBIT_ZOOM)).toBe('orbit');
    expect(zoomBand(BAND_ORBIT_MAX - 0.01)).toBe('orbit');
    expect(zoomBand(BAND_ORBIT_MAX)).toBe('atmosphere');
    expect(zoomBand(1.0)).toBe('atmosphere');
    expect(zoomBand(BAND_ATMOSPHERE_MAX - 0.01)).toBe('atmosphere');
    expect(zoomBand(BAND_ATMOSPHERE_MAX)).toBe('surface');
    expect(zoomBand(SURFACE_MAX_ZOOM)).toBe('surface');
  });

  it('has no gap over a full sweep', () => {
    const seen = new Set<string>();
    for (let z = ORBIT_ZOOM; z <= SURFACE_MAX_ZOOM; z += 0.01) {
      const band = zoomBand(z);
      expect(['orbit', 'atmosphere', 'surface']).toContain(band);
      seen.add(band);
    }
    expect(seen.size).toBe(3);
  });

  it('fades monotonically across a band edge', () => {
    expect(zoomFade(0.95, BAND_ORBIT_MAX, BAND_ORBIT_MAX)).toBe(0);
    expect(zoomFade(0.95, BAND_ORBIT_MAX, 0.95)).toBe(1);
    expect(zoomFade(0.95, BAND_ORBIT_MAX, 0.3)).toBe(0);
    expect(zoomFade(0.95, BAND_ORBIT_MAX, 1.4)).toBe(1);
    let last = -1;
    for (let z = BAND_ORBIT_MAX; z <= 0.95; z += 0.01) {
      const v = zoomFade(0.95, BAND_ORBIT_MAX, z);
      expect(v).toBeGreaterThanOrEqual(last - 1e-9);
      last = v;
    }
  });
});

describe('zoom easing', () => {
  it('reaches the target without overshooting', () => {
    const cam = makeCamera();
    cam.zoomTo(ORBIT_ZOOM);
    let prev = cam.zoom;
    for (let i = 0; i < 400; i++) {
      cam.smooth(1 / 60);
      expect(cam.zoom).toBeLessThanOrEqual(prev + 1e-9);
      expect(cam.zoom).toBeGreaterThanOrEqual(ORBIT_ZOOM - 1e-9);
      prev = cam.zoom;
    }
    expect(cam.zoom).toBeCloseTo(ORBIT_ZOOM, 4);
    expect(cam.zoomTarget).toBeCloseTo(ORBIT_ZOOM, 6);
  });

  it('never leaves the range, even with a wild target', () => {
    const cam = makeCamera();
    cam.zoomTo(500);
    run(cam, 200);
    expect(cam.zoom).toBeCloseTo(SURFACE_MAX_ZOOM, 4);
    cam.zoomTo(-3);
    run(cam, 200);
    expect(cam.zoom).toBeCloseTo(ORBIT_ZOOM, 4);
  });

  it('accumulates wheel notches on the target, not the live zoom', () => {
    const cam = makeCamera();
    const start = cam.zoomTarget;
    cam.zoomBy(1.12);
    cam.zoomBy(1.12);
    expect(cam.zoom).toBe(start); // not moved yet
    expect(cam.zoomTarget).toBeCloseTo(start * 1.12 * 1.12, 6);
    run(cam, 300);
    expect(cam.zoom).toBeCloseTo(start * 1.12 * 1.12, 4);
  });

  it('respects a hard zoom write and a changed range', () => {
    const cam = makeCamera();
    cam.zoomTo(ORBIT_ZOOM);
    cam.zoom = 2.5; // a host restores a save
    cam.smooth(1 / 60);
    expect(cam.zoomTarget).toBeCloseTo(2.5, 6);
    expect(cam.zoom).toBeCloseTo(2.5, 6);

    // A view that narrows the range pulls the camera back inside it.
    cam.minZoom = 1.6;
    cam.zoomTarget = 0.3;
    cam.smooth(1 / 60);
    expect(cam.zoom).toBeGreaterThanOrEqual(1.6 - 1e-9);
  });
});

describe('one coordinate system', () => {
  it('keeps the point under the cursor fixed through a full sweep', () => {
    const cam = makeCamera();
    const px = 140;
    const py = 95;
    const anchor = cam.toScreen(px, py);
    cam.zoomTo(ORBIT_ZOOM, anchor.x, anchor.y);
    for (let i = 0; i < 200; i++) {
      cam.smooth(1 / 60);
      const now = cam.toScreen(px, py);
      expect(now.x).toBeCloseTo(anchor.x, 2);
      expect(now.y).toBeCloseTo(anchor.y, 2);
    }
    expect(cam.zoom).toBeCloseTo(ORBIT_ZOOM, 4);

    // And back in again.
    const again = cam.toScreen(px, py);
    cam.zoomTo(6, again.x, again.y);
    for (let i = 0; i < 200; i++) cam.smooth(1 / 60);
    const after = cam.toScreen(px, py);
    expect(after.x).toBeCloseTo(again.x, 1);
    expect(after.y).toBeCloseTo(again.y, 1);
  });

  it('keeps the camera on the body when zoomed to orbit', () => {
    const cam = makeCamera();
    cam.centerOnTile(10, 10, 0);
    cam.bounds = { cx: cam.cx, cy: cam.cy, r: 50 };
    cam.zoom = ORBIT_ZOOM;
    cam.panBy(-4000, -4000);
    const d = Math.hypot(cam.cx - cam.bounds.cx, cam.cy - cam.bounds.cy);
    expect(d).toBeLessThanOrEqual(50 + 1e-6);
    expect(cam.follow).toBe(false);
  });
});
