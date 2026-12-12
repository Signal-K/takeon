import { describe, expect, it } from 'vitest';
import {
  bodyFrame,
  bodyToWindow,
  coordToPoint,
  coordToTile,
  createSceneWindow,
  defaultSpec,
  distanceKm,
  EventBus,
  getBody,
  makeProjection,
  pointToCoord,
  pointToTile,
  project,
  projectObjects,
  Simulation,
  TILE_W,
  tileToCoord,
  tileToPoint,
  buildScene,
  windowContains,
  windowToBody,
  type FrameObject,
} from '../src/index.js';

const moon = getBody('moon')!;

function makeSim() {
  return new Simulation({ body: moon, spec: { ...defaultSpec(), id: 'r1' }, events: new EventBus() });
}

describe('body frame', () => {
  it('anchors a grid to real distances', () => {
    const frame = bodyFrame(moon);
    expect(frame.bodyId).toBe('moon');
    expect(frame.size).toBe(96);
    expect(frame.spanM).toBe(960_000);
    expect(frame.tileM).toBe(10_000);
    expect(frame.radiusM).toBeCloseTo(1_737_400, 0);
  });

  it('puts the grid centre at the origin and honours a custom span', () => {
    const frame = bodyFrame(moon, { spanKm: 1000 });
    expect(tileToPoint(frame, { x: 47.5, y: 47.5 })).toEqual({ x: 0, y: 0, z: 0 });
    const corner = tileToPoint(frame, { x: 0, y: 0 });
    expect(corner.x).toBeCloseTo(-500_000 + frame.tileM / 2, 6);
    expect(corner.y).toBeCloseTo(500_000 - frame.tileM / 2, 6);
  });

  it('round-trips tiles through metres', () => {
    const frame = bodyFrame(moon);
    for (const tile of [{ x: 0, y: 0 }, { x: 12.25, y: 83.5 }, { x: 95, y: 95 }]) {
      expect(pointToTile(frame, tileToPoint(frame, tile))).toEqual(tile);
    }
  });

  it('round-trips tiles through latitude and longitude', () => {
    const frame = bodyFrame(moon, { originLat: 8.5, originLon: 31.2 });
    for (const tile of [{ x: 3, y: 90 }, { x: 44, y: 21 }, { x: 95, y: 0 }]) {
      const back = coordToTile(frame, tileToCoord(frame, tile));
      expect(back.x).toBeCloseTo(tile.x, 6);
      expect(back.y).toBeCloseTo(tile.y, 6);
    }
  });

  it('gives the grid centre the frame origin', () => {
    const frame = bodyFrame(moon, { originLat: -4, originLon: 120 });
    const coord = pointToCoord(frame, tileToPoint(frame, { x: 47.5, y: 47.5 }));
    expect(coord.lat).toBeCloseTo(-4, 9);
    expect(coord.lon).toBeCloseTo(120, 9);
  });

  it('measures surface distance', () => {
    const frame = bodyFrame(moon);
    const a = tileToPoint(frame, { x: 10, y: 10 });
    const b = tileToPoint(frame, { x: 11, y: 10 });
    // A flat east/north plane bent onto the sphere keeps distances within a
    // few percent at regional offsets; it is not an atlas projection.
    expect(distanceKm(frame, a, b)).toBeGreaterThan(9.5);
    expect(distanceKm(frame, a, b)).toBeLessThan(10.5);
  });

  it('keeps altitude on the point', () => {
    const frame = bodyFrame(moon);
    const coord = pointToCoord(frame, tileToPoint(frame, { x: 10, y: 10 }, 7));
    expect(coord.altitude).toBeCloseTo(70_000, 6);
  });
});

describe('scene windows', () => {
  it('slices 1000 km out of a body and maps the same crater into it', () => {
    const frame = bodyFrame(moon);
    const crater = tileToPoint(frame, { x: 40, y: 30 }, 4);
    const window = createSceneWindow(frame, { centreTile: { x: 40, y: 30 }, spanKm: 1000 });
    expect(window.spanM).toBe(1_000_000);
    expect(window.heightM).toBe(250_000);
    expect(bodyToWindow(window, crater).u).toBeCloseTo(0.5, 9);
    expect(bodyToWindow(window, crater).v).toBeCloseTo(0.5, 9);
    expect(windowContains(window, crater, true)).toBe(true);
  });

  it('maps window edges back to body metres', () => {
    const frame = bodyFrame(moon);
    const window = createSceneWindow(frame, { centreTile: { x: 40, y: 30 }, spanKm: 1000 });
    const east = windowToBody(window, { u: 1, v: 0.5, w: 0.5 });
    expect(east.x - window.centre.x).toBeCloseTo(500_000, 6);
    const north = windowToBody(window, { u: 0.5, v: 0.75, w: 0.5 });
    expect(north.y - window.centre.y).toBeCloseTo(250_000, 6);
    const up = windowToBody(window, { u: 0.5, v: 0.5, w: 1 });
    expect(up.z - window.centre.z).toBeCloseTo(125_000, 6);
  });

  it('culls points outside the slice', () => {
    const frame = bodyFrame(moon);
    const window = createSceneWindow(frame, { centreTile: { x: 40, y: 30 }, spanKm: 200 });
    const far = tileToPoint(frame, { x: 40, y: 60 });
    expect(windowContains(window, far)).toBe(false);
  });
});

describe('perspectives', () => {
  const frame = bodyFrame(moon);
  const crater = tileToPoint(frame, { x: 40, y: 30 });
  const window = createSceneWindow(frame, { centre: crater, spanKm: 1000, heightKm: 250 });

  it('draws the same object at the centre of every perspective', () => {
    for (const kind of ['top-down', 'oblique', 'side-scroll', 'perspective'] as const) {
      const p = makeProjection(kind).project(frame, window, crater);
      expect(p.visible, kind).toBe(true);
      expect(p.x, kind).toBeCloseTo(0.5, 9);
      expect(p.y, kind).toBeCloseTo(0.5, 9);
    }
  });

  it('puts the orbit camera over the frame origin', () => {
    const p = makeProjection('orbit').project(frame, window, tileToPoint(frame, { x: 47.5, y: 47.5 }));
    expect(p.visible).toBe(true);
    expect(p.x).toBeCloseTo(0.5, 9);
    expect(p.y).toBeCloseTo(0.5, 9);
  });

  it('culls the far side of the body in orbit', () => {
    const opposite = coordToPoint(frame, { lat: 0, lon: 180, altitude: 0 });
    expect(makeProjection('orbit').project(frame, window, opposite).visible).toBe(false);
  });

  it('agrees with the shipping iso projection', () => {
    const oblique = makeProjection('oblique', { elevationDeg: 60 }).project(frame, window, {
      x: crater.x + 10 * frame.tileM,
      y: crater.y,
      z: 0,
    });
    const expected = project(10, 0, 0);
    const spanPx = (window.spanM / frame.tileM) * TILE_W;
    expect(oblique.x - 0.5).toBeCloseTo(expected.sx / spanPx, 9);
    expect(oblique.y - 0.5).toBeCloseTo(expected.sy / spanPx, 9);
    // Scale is frame-fraction per metre, like every other perspective.
    expect(oblique.scale).toBeCloseTo(1 / window.spanM, 12);
  });

  it('draws a side-scroll slice with east across and height up', () => {
    const side = makeProjection('side-scroll');
    const east = side.project(frame, window, { ...crater, x: crater.x + 250_000 });
    const peak = side.project(frame, window, { ...crater, z: 125_000 });
    expect(east.x).toBeCloseTo(0.75, 9);
    expect(east.y).toBeCloseTo(0.5, 9);
    expect(peak.y).toBeCloseTo(0, 9);
    const west = side.project(frame, window, { ...crater, x: crater.x - 600_000 });
    expect(west.visible).toBe(false);
  });

  it('keeps the plan x shared between top-down and side-scroll', () => {
    const north = { ...crater, y: crater.y + 250_000, z: 40_000 };
    const top = makeProjection('top-down').project(frame, window, north);
    const side = makeProjection('side-scroll').project(frame, window, north);
    expect(top.x).toBeCloseTo(side.x, 9);
    expect(top.y).toBeCloseTo(0.25, 9);
    expect(side.y).toBeCloseTo(0.34, 9);
  });

  it('sorts 3D points by distance', () => {
    const p = makeProjection('perspective', { yawDeg: 0, pitchDeg: 0, distanceM: 500_000 });
    const near = p.project(frame, window, { ...crater, x: crater.x + 300_000 });
    const far = p.project(frame, window, { ...crater, x: crater.x - 300_000 });
    expect(near.depth).toBeLessThan(far.depth);
    expect(near.scale).toBeGreaterThan(far.scale);
  });
});

describe('objects placed by body coordinates', () => {
  it('projects, culls and paints far to near', () => {
    const frame = bodyFrame(moon);
    const centre = tileToPoint(frame, { x: 40, y: 30 });
    const window = createSceneWindow(frame, { centre, spanKm: 1000 });
    const objects: FrameObject[] = [
      { id: 'rover', kind: 'rover', point: { ...centre, z: 50_000 } },
      { id: 'crater', kind: 'crater', point: { ...centre, z: 0, x: centre.x + 100_000 } },
      { id: 'far', kind: 'crater', point: { ...centre, x: centre.x + 900_000 } },
    ];
    const projected = projectObjects(objects, { frame, window, projection: makeProjection('top-down') });
    expect(projected.map((o) => o.id)).toEqual(['crater', 'rover']);
    // Higher ground is nearer the top-down camera, so it paints last.
    expect(projected[0].point.z).toBe(0);
    expect(projected[1].point.z).toBe(50_000);
  });

  it('shows the same object in an orbit scene', () => {
    const frame = bodyFrame(moon);
    const crater = tileToPoint(frame, { x: 40, y: 30 });
    const window = createSceneWindow(frame, { centre: crater, spanKm: 10 });
    const projected = projectObjects(
      [{ id: 'crater', kind: 'crater', point: crater }],
      { frame, window, projection: makeProjection('orbit') },
    );
    expect(projected).toHaveLength(1);
    expect(projected[0].projected.visible).toBe(true);
  });
});

describe('scenes carry body coordinates', () => {
  it('gives every entity the same body point in iso and flat views', () => {
    const sim = makeSim();
    const iso = buildScene(sim);
    const flat = buildScene(sim, { view: 'flat' });
    expect(iso.frame?.bodyId).toBe('moon');
    expect(iso.perspective).toBe('oblique');
    expect(flat.perspective).toBe('top-down');

    const rover = iso.entities.find((e) => e.kind === 'rover')!;
    expect(rover.point).toBeDefined();
    expect(rover.point).toEqual(
      tileToPoint(
        iso.frame!,
        sim.rover.renderPos,
        sim.world.height(sim.rover.pos.x, sim.rover.pos.y),
      ),
    );
    const flatRover = flat.entities.find((e) => e.kind === 'rover')!;
    expect(flatRover.point).toEqual(rover.point);
  });

  it('places a crater at one coordinate in orbit and in a surface slice', () => {
    const sim = makeSim();
    const scene = buildScene(sim, { includeHidden: true });
    const anomaly = scene.entities.find((e) => e.kind === 'anomaly')!;
    const frame = scene.frame!;
    const window = createSceneWindow(frame, { centreTile: anomaly.pos, spanKm: 1000, heightKm: 400 });

    const inOrbit = makeProjection('orbit').project(frame, createSceneWindow(frame), anomaly.point!);
    const inSlice = makeProjection('side-scroll').project(frame, window, anomaly.point!);
    expect(inOrbit.visible).toBe(true);
    expect(inSlice.visible).toBe(true);
    expect(bodyToWindow(window, anomaly.point!).u).toBeCloseTo(0.5, 9);
    expect(tileToCoord(frame, anomaly.pos).lat).toBeCloseTo(pointToCoord(frame, anomaly.point!).lat, 9);
  });
});
