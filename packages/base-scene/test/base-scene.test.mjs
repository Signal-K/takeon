import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_WORLD_COORDINATES,
  createBaseCamera,
  createBaseSite,
  drawBaseScene,
  layoutBaseFacilities,
  layoutBaseObjects,
  sampleBaseTerrain,
} from '../src/index.js';

test('createBaseSite clones objects and bumps revision on changes', () => {
  const site = createBaseSite({
    id: 'earth-base',
    seed: 12612,
    objects: [
      { id: 'pad', kind: 'launchpad', worldX: -45, worldZ: 0 },
      { id: 'part', kind: 'rocket-part', fitted: false },
    ],
  });
  assert.equal(site.seed, 12612);
  assert.equal(site.revision, 0);
  const before = site.snapshot();

  const pad = site.get('pad');
  pad.worldX = 999;
  assert.equal(site.get('pad').worldX, -45, 'get returns a clone');

  const updated = site.update('part', { fitted: true, id: 'ignored' });
  assert.equal(updated.id, 'part');
  assert.equal(updated.fitted, true);
  assert.equal(site.get('part').fitted, true);
  assert.equal(site.revision, 1);
  assert.equal(site.update('missing', { fitted: true }), undefined);
  assert.equal(site.revision, 1);

  assert.equal(site.snapshot().revision, 1);
  assert.notDeepEqual(site.snapshot(), before);
  assert.equal(site.place({ id: 'room', kind: 'room', worldX: -15, worldZ: 0 }).id, 'room');
  assert.equal(site.remove('room'), true);
  assert.equal(site.remove('room'), false);
  assert.equal(site.revision, 3);
  assert.throws(() => createBaseSite({}), /id required/);
  assert.throws(() => createBaseSite({ id: 'x', objects: [{ id: 'a' }, { id: 'a' }] }), /duplicate/);
});

test('view crops the camera without moving world coordinates', () => {
  const base = createBaseCamera(1280, 800);
  assert.deepEqual(base.view, { focusX: 0, focusZ: 0, zoom: 1, anchorX: 0.5, anchorY: 0.635 });
  const pad = BASE_WORLD_COORDINATES.launchpad;
  const facilities = [{ id: 'launchpad', type: 'launchpad', worldX: pad.x, worldZ: pad.z }];
  const whole = layoutBaseFacilities(1280, 800, facilities, { seed: 12612 });
  const view = { focusX: pad.x, focusZ: pad.z, zoom: 2, anchorX: 0.25, anchorY: 0.5 };
  const cropped = layoutBaseFacilities(1280, 800, facilities, { seed: 12612, view });
  assert.equal(cropped[0].worldX, whole[0].worldX);
  assert.equal(cropped[0].worldZ, whole[0].worldZ);
  assert.ok(Math.abs(cropped[0].width / whole[0].width - 2) < 1e-9, 'zoom scales pixels only');
  const point = createBaseCamera(1280, 800, view).project(pad.x, pad.z, 0);
  assert.ok(Math.abs(point.x - 1280 * 0.25) < 1e-9);
  assert.ok(Math.abs(point.y - 800 * 0.5) < 1e-9);
});

test('placed objects project, elevate, sort and paint over their facilities', () => {
  const drawn = [];
  const objects = [
    {
      id: 'rocket',
      worldX: -45,
      worldZ: 0,
      elevation: 4,
      draw: (ctx, at) => drawn.push({ id: at.item.id, x: at.x, y: at.y, scale: at.scale }),
    },
    { id: 'hidden', worldX: 0, worldZ: 0, visible: false },
    { id: 'front', worldX: 10, worldZ: 5 },
    { id: 'back', worldX: 10, worldZ: -5 },
  ];
  const camera = createBaseCamera(1280, 800);
  const layout = layoutBaseObjects(1280, 800, objects, { seed: 12612 });
  assert.deepEqual(layout.map(object => object.id), ['back', 'rocket', 'front']);
  const rocket = layout.find(object => object.id === 'rocket');
  const expected = camera.project(-45, 0, sampleBaseTerrain(-45, 0, 12612) + 4);
  assert.ok(Math.abs(rocket.x - expected.x) < 1e-9 && Math.abs(rocket.y - expected.y) < 1e-9);

  const log = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
      if (prop === 'measureText') return () => ({ width: 0 });
      return (...args) => { log.push([String(prop), ...args]); };
    },
    set() { return true; },
  });
  const placed = drawBaseScene(ctx, 1280, 800, {
    seed: 12612,
    environment: false,
    facilities: [{ id: 'launchpad', type: 'launchpad', worldX: -45, worldZ: 0 }],
    objects: [objects[0]],
    assets: {},
  });
  assert.equal(placed[0].id, 'launchpad');
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].id, 'rocket');
  assert.equal(drawn[0].scale, camera.scale);
  assert.ok(Math.abs(drawn[0].y - expected.y) < 1e-9);
  assert.equal(log.filter(([name]) => name === 'scale').length, 1, 'scene scales once for dpr');
});
