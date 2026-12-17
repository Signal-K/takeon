# TakeOn procedural Earth base scene

The scene draws a procedural sky, ridge line, and low-poly terrain mesh. The
terrain uses seeded value noise sampled on fixed world-space tile coordinates;
it needs no terrain texture or network request. Facility art is supplied by the
host application, which can keep using the production v7 structures while the
scene coordinates and generated terrain evolve independently.

`BASE_SCENE_ASSET_MANIFEST` maps scene roles to same-origin production v7 art.
Load the image URLs from the host application's static asset root and pass
them to `drawBaseScene(..., { assets })`. Landnam's service worker caches these
same-origin `/game/` assets after first use for subsequent offline visits.

Facility X/Z anchors live in `BASE_WORLD_COORDINATES`. `layoutBaseFacilities`
returns those persistent `worldX`/`worldZ` values alongside viewport pixels.
Changing the camera for portrait or landscape changes the projection and zoom,
not the world coordinates. Use `drawBaseScene(..., { debugCoordinates: true })`
to draw the 10-unit world grid and label each facility. Landnam enables this
debug overlay with `?terrainDebug=1`.

## One site, several views (0.1.20)

`createBaseSite({ id, seed, objects })` holds persistent placed objects as
plain data with stable ids. Views read `site.list()` / `site.get(id)` and never
regenerate the site. `site.place`, `site.update` and `site.remove` mutate
state and bump `site.revision`; switching a view leaves it unchanged.
`site.snapshot()` returns the full id, seed, revision and object list for
persistence or checks.

`drawBaseScene` accepts two additive options:

- `objects`: individually placed objects in the same world coordinates as
  facilities. Each object has `id`, `worldX`/`worldZ` (or `world`), optional
  `elevation` above terrain, optional `bias` for draw order, and a
  `draw(ctx, at)` painter. `at` gives `{ x, y, scale, camera, seed, item }`.
  `layoutBaseObjects(width, height, objects, options)` projects them without
  drawing.
- `view`: a camera crop onto the same site, `{ focusX, focusZ, zoom,
  anchorX, anchorY }`. `createBaseCamera(width, height, view)` exposes the same
  projection to hosts. With no `view`, output is identical to 0.1.19.

A small example: one Earth site at seed 12612 with a workshop window and a
launchpad view of the same site is in `demo/landnam-base/` (run
`npm run demo:landnam` from the repository root).
