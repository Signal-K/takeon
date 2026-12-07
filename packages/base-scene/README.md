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
