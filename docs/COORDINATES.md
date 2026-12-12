# One place, many scenes

A location in TakeOn is not a screen. It is a place with one coordinate
system, and each scene is a view of that place. This document explains the
coordinate spine and shows the Moon example: orbit, landing, top-down outpost,
side-scroll slice, 3D.

## The model

```
body                 the Moon, Mars, a 1000 km region
 └ body frame        metres east/north/up from a datum + lat/lon on the sphere
    └ scene window   a rectangular slice of the body (centre, span, height)
       └ projection  orbit · top-down · oblique · side-scroll · perspective
          └ objects  anything placed by body coordinates
```

- **Body frame** (`world/frame.ts`) is the source of truth. A grid tile maps to
  metres east/north/up, and those metres map to latitude/longitude on the
  body's sphere. A tile is only an index into one grid; the body point is the
  identity of a place.
- **Scene window** is a crop of the body: a centre, a horizontal span and a
  vertical span. A window does not know which perspective draws it, so two
  scenes of the same window agree about geography.
- **Projection** (`render/projections.ts`) turns a body point into normalised
  screen coordinates, depth and scale. It is renderer-agnostic. Canvas 2D, a
  Pixi sprite, WebGL or a DOM marker all use the same number.
- **Objects** are placed by body coordinates (`FrameObject`). Culling and paint
  order come from the projection, so a host can hand every known object to
  every scene.

All of it is pure and DOM-free. Nothing here changes terrain generation or a
save: `radiusKm` and `spanKm` only scale existing grid coordinates.

## The Moon example

```ts
import {
  bodyFrame, tileToPoint, pointToTile, createSceneWindow, makeProjection,
  projectObjects, getBody,
} from '@takeon/engine';

const moon = getBody('moon')!;              // 96 tiles, maxHeight 14
const frame = bodyFrame(moon);              // 960 km across, 10 km per tile

// A crater at grid tile (40, 30), four voxels up.
const crater = tileToPoint(frame, { x: 40, y: 30 }, 4);

// 1. From orbit: the whole body as a disc.
const orbit = makeProjection('orbit', { yawDeg: 20, pitchDeg: 10 });
orbit.project(frame, createSceneWindow(frame), crater);

// 2. The landing: a 1000 km surface slice centred on the crater.
const slice = createSceneWindow(frame, {
  centre: crater, spanKm: 1000, heightKm: 250,
});
makeProjection('side-scroll').project(frame, slice, crater);
makeProjection('top-down').project(frame, slice, crater);
makeProjection('oblique').project(frame, slice, crater);

// 3. Rovers and structures, placed once, drawn by any of them.
const objects = [
  { id: 'rover-1', kind: 'rover', point: crater },
  { id: 'crater-1', kind: 'crater', point: crater, radiusM: 4000 },
];
projectObjects(objects, { frame, window: slice, projection: makeProjection('top-down') });
```

The crater's `point` is the same value in every call. Its grid tile is not:
a 200 km landing scene uses a different frame resolution for the same place.

```ts
const landingFrame = bodyFrame(moon, { spanKm: 200 });   // 96 tiles over 200 km
const landingTile = pointToTile(landingFrame, crater);   // ~ (…) near the middle
```

## The five perspectives

| Kind | Screen x | Screen y | Depth | Good for |
|---|---|---|---|---|
| `orbit` | sphere longitude | sphere latitude | distance along view | planet overview, site selection |
| `top-down` | east | north | elevation | outposts, route planning, ore maps |
| `oblique` | iso x | iso x + y − z | grid x + y | the shipping rover diorama |
| `side-scroll` | east | height | north | a 1000 km lunar slice, cross-sections |
| `perspective` | yaw/pitch/FOV | yaw/pitch/FOV | camera z | 3D scenes, a host's WebGL view |

`ProjectedPoint` carries `x`, `y` (0..1, y down), `depth` (metres, larger is
farther), `scale` (frame fraction per metre) and `visible`. Sorting by
`depth` descending paints far to near.

## Current scenes

`buildScene` now attaches the frame and body point to every entity:

```ts
const scene = game.scene();
scene.frame;        // BodyFrame for the body and grid
scene.perspective;  // 'oblique' for iso, 'top-down' for flat
scene.entities[0].point; // metres east/north/up — identical in both views
```

So the existing iso diorama and flat map already share one coordinate system.
A host that adds a view only implements `SceneView` and draws from
`buildScene`; a host that adds a *representation* (orbit, side-scroll, 3D)
uses the same objects with a different projection.

## Notes and limits

- Latitude/longitude use a sphere and a local east/north plane at the grid
  centre. That is accurate for regional scenes (hundreds to a couple of
  thousand km). A whole-planet atlas needs a proper map projection; the frame
  can carry one later without changing the object coordinates.
- `BodyDef.radiusKm` defaults to the Moon's radius and `BodyDef.spanKm` to
  10 km per tile. Both are optional, host-supplied hints. Neither affects
  terrain generation, so saves stay valid.
- The grid stays a square voxel volume. Irregular bodies (Bennu) keep void
  columns; coordinates for void columns still exist and are simply empty.
- Views are not built here. The engine supplies coordinates, windows and
  projections; a renderer decides how to draw them.
