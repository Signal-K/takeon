# Changelog

`@takeon/engine`, `@takeon/pixi`, `@takeon/ui` and `@takeon/editor` are
versioned **in lockstep** and released by tagging: pushing a `v*` tag (e.g. `v0.2.0`) runs the CI publish job, which
builds, tests, and publishes any package whose version isn't already on
npmjs.org. Bump every `package.json` version + add an entry here in the same
change. Semver: breaking engine/adapter API → major (minor while pre-1.0),
additive → minor, fixes → patch.

## 0.3.0 — the core ships as an asset (breaking)

All four packages move to 0.3.0 together (pre-1.0 breaking changes take a minor
bump). The dependency ranges are raised to match: `@takeon/ui` and
`@takeon/editor` require `@takeon/engine@^0.3.0`, `@takeon/editor` also requires
`@takeon/ui@^0.3.0`, and `@takeon/pixi` requires `@takeon/engine@^0.3.0`.

### repository

- Stop committing build products: the 42 MB `pocketbase/pocketbase` binary and
  five `*.tgz` package tarballs are removed and gitignored (`*.tgz`,
  `pocketbase/pocketbase`, `go/dist/`). Run `npm pack` / the PocketBase build
  when you need them.

### @takeon/engine, @takeon/pixi, @takeon/ui, @takeon/editor

- **The core is an asset, not a bundle string.** `dist/go/takeon.wasm` ships as
  its own file (4.9 MB); the embedded base64 is gone, so `dist/go/artifacts.js`
  falls from 6.6 MB to 26 kB. Hosts call `await preloadCore()` once before the
  first mission; it fetches and compiles the module, then the existing
  synchronous API works unchanged.
- **Breaking:** `new Simulation`, `createRoverGame`, `mountRoverGame`,
  `mountSurveyScene`, `generateTerrain`, `generateAnomalies` and any other core
  call now throw a clear error if `preloadCore()` has not finished. `preloadCore`
  and `isCoreReady` are exported from `@takeon/engine` and re-exported from
  `@takeon/pixi`.
- `@takeon/ui` (`MissionProvider`, `TakeOnMission`, `TakeOnSurvey`) and
  `@takeon/editor` preload the core themselves and keep their loading state
  until it resolves, so the stock screens need no host change. The standalone
  web app's `/mission` route first-load JS drops from ~6.7 MB to 162 kB.
- Node hosts and tests pass bytes: `preloadCore({ wasmBytes })`. Browser hosts
  can pass `wasmUrl`; the default is the copy shipped next to the module.

### @takeon/engine

- **Binary core buffers.** `world` and `terrain` now ship the voxel buffer as
  one base64 byte per voxel (172 kB for a Moon world, was ~600 kB of JSON
  numbers), and `VoxelWorld.loadRaw()` copies it in one pass instead of making
  ~130k `setRaw` calls. Fetching that world fell from 44 ms to 1.2 ms. The
  `anomalies` call sends the same base64 buffer.
- The per-call core reply is a typed struct (`HostStateView`) instead of
  `map[string]any`, and the host edit log is fingerprinted so an unchanged log
  is not re-parsed through `world.applyEdits` on every tick.
- `Simulation.daylight()` and the three weather multipliers are memoised
  against the state that decides them. Both views ask for these every frame;
  each uncached answer cost a full JSON round trip through the core (~1 ms),
  so `buildScene` fell from ~0.4 ms to ~0.03 ms per frame in a headless bench.
  Direct writes to `sim.time` or `sim.weather` still invalidate the answer.
- The Go core is built with `-ldflags '-s -w'`, so the shipped
  `takeon.wasm`/`artifacts` pair is ~90 kB smaller.

### globe imagery is an optional asset

- **The NASA maps leave the core.** `takeon.wasm` was 36.5 MB, mostly because it
  embedded 30 MB of planet and moon imagery. The maps are now one separate
  asset, `dist/go/takeon-imagery.zip` (4.6 MB), and the WASM falls to 6.2 MB
  (1.7 MB gzipped). The published engine tarball drops from 31 MB to 6.4 MB.
- `preloadImagery()` fetches and decodes the zip once; `isImageryReady()`
  reports the state. Both are exported from `@takeon/engine` and re-exported
  from `@takeon/pixi`. Pass `imageryBytes` for Node/embedded hosts. Hosts that
  stay on the surface never download it. The default URL is the zip next to the
  `takeon.wasm` that `preloadCore()` loaded, so a host that passes `wasmUrl`
  gets the matching imagery path; the packaged runtime finds
  `../go/takeon-imagery.zip`.
- **Behaviour change for globe hosts:** `SampleObservedSurface` and
  `SampleLunarSurface` (and the styled globe samples built on them) return a
  clear "imagery is not loaded" error until the asset is loaded. The voxel
  game, terrain generation and all other core calls are unchanged.
- **Textures cut to what the renderer can show.** The 5760×2880 Mars MOLA map
  becomes 1440×720 16-bit (17.5 MB → 1.3 MB); the 6132×3066 Mercury mosaic
  becomes 2048×1024 JPEG (6.6 MB → 0.5 MB); the remaining colour maps are
  capped at 2048 wide. Height error against the full map is 56 m mean, 248 m
  95th percentile — below the 15 km cell the downsample creates. Regenerate
  with `go run ./cmd/shrink-imagery -in <full-res maps>`.
- The build packs the asset (`go/scripts/build.sh wasm` runs
  `cmd/pack-imagery`), and the engine package publishes it next to the wasm.

### @takeon/engine: solid art (KES-530)

- `render/solid.ts`: entities modelled as boxes, discs and frustums in world units and drawn through the terrain projection, so they keep the ground's perspective at any camera elevation. `roverModel` (a one-tile rover that follows the build) and `structureModel` (pad, habitat, frame, solar, beacon, rig, cache, refinery, generator, pylon).
- Solid launches: the pad's rocket climbs out of its flame and smoke as a model (`rocketModel`, `launchArc`; `drawLaunch(..., bodyless)` draws only the plume).
- Cliff faces end on the neighbour's smoothed surface instead of its flat column height, so stepped terrain at low elevations no longer shows black notches under each step.
- `IsoRenderer.art: 'sprite' | 'solid'` (default `sprite`, so existing views are unchanged). Minimal scenes use `solid`; `MINIMAL_ROVER_SCALE` is now 1.35 tiles.

### @takeon/engine 0.3.0, @takeon/pixi 0.3.0 (breaking), Go core, Swift, Kotlin

- **Flights draw the same on web, iOS and Android.** The Go core now lays out every flight frame (`go/flight_draw.go`): camera, projection, the craft lathe, corridor gates, dust, debris, pickups, the orbit limb and sites, fades, shake and the hit flash, as a flat list of screen-space shapes (`FlightDraw`). It also words the HUD (`FlightHUD`) and maps a finger to a nudge (`FlightTouchSteer`). `FlightView` is now only a painter of that list; `FlightSim` gains `draw`, `hud` and `setCraft`; `flightHud` and `flightTouchSteer` are exported.
- Swift: `GoTakeonFlight` (over `mobile.Flight`), the `TakeonFlight*` models and `takeonPaintFlight` / `TakeonFlightCanvas` for SwiftUI. Kotlin: `TakeonFlight` and `TakeonFlightPainter` for an Android `Canvas`. `mobile.Flight` gains `SteerToward`, `SetCraftJSON`, `DrawJSON` and `HudJSON`.
- Breaking: `drawCraft` and `CraftPose` are removed (Go draws the craft); `FlightView` no longer takes `craft` or `sites`, and `draw(state)` / `react(events)` are replaced by `paint(draw)`. `FlightSnapshot` is now an alias of `FlightHUD`.
- Hosts pick how many pickups are samples (`samples`, default 0.4) and how much charge a boost cell adds (`boostGain`, default 0.34).

### @takeon/engine 0.2.5, @takeon/ui

- **Space flight and in-orbit scenes** (`flight/`, rules in `go/flight.go`). A flight is a craft on a fixed course with limited control: the player nudges it inside a corridor to avoid debris and fly through boost cells and samples, spends boost, and in orbit trims the lap and marks the sites it passes over. Phases are departure, cruise, approach and orbit; a host can mount any one of them (`startPhase: 'orbit'` is an in-orbit scene) and can own the trip clock (`hostPaced` + `setProgress`). `FlightSim` is the handle over Go, `FlightView` the 3D view on Canvas 2D (perspective corridor, a lit turning globe generated from a `FlightBodyLook`, the craft as a lathe of sections), and `createFlightScene` the embed with keyboard and pointer steering and a `snapshot()` for HUDs. `bodyTexture`, `BodyRaster` and `flightLookForBody` are exported for hosts that want the globes elsewhere. Swift and Kotlin get the same rules through `mobile.NewFlight`.
- `@takeon/ui`: `<TakeOnFlight>` and the `FlightScreen` slot.

### @takeon/engine, @takeon/pixi

- Minimal scenes (KES-530): `createMinimalScene({ kind })` gives hosts read-only dioramas, pictures of a place rather than a field to drive (Landnam Minimal). `deposit` (default) parks the rover a few tiles from the nearest shallow deposit of a wanted resource, with a dashed route to a pulsing gold goal ring. `outpost` sets a small settlement (pad, habitat, solar, drill rig, beacon) on the flattest ground near the landing site, with the rover parked beside it. `launch` frames that outpost on its pad, with a rocket lifting off every few seconds. The camera drifts slowly; reduced-motion hosts pass `drift: false`, which also stops the rockets. Hosts set `focus` and `zoom` per layout. Minimal scenes use a near-isometric camera (`elevation`, default 40°, via the new module-wide `setCameraElevation`; the survey default stays 60°) and draw the rover at `roverScale` 0.62, so ground, cliffs and entity art share one perspective. `handle.launch()` fires a rocket on demand (`autoLaunch: false` turns off the automatic ones) and `handle.props` exposes the outpost for a host to restyle (a build rising). Supporting presentation-only API: `IsoRenderer.roverScale` and `IsoRenderer.facingHint`, plus `RoverGame.showRoute(route)` (a route the rover does not drive), `RoverGame.showProps(structures)` and `RoverGame.showLaunch(pos)` (buildings and rockets that are drawn, never simulated or saved), `IsoRenderer.fieldGrid` (default on) and `IsoRenderer.showAnomalies` (default on). No new rules; generation output unchanged.
- A scene only has a rover when it brings one. `spec` is now optional on `RoverGameOptions` / `mountRoverGame` / `Simulation`: with a spec the rover is drawn (as before), without one the ground is drawn with no rover (a landing, a flyover). `showRover` overrides it. Both views.

### @takeon/pixi

- `MountedRoverGame` now exposes `start`, `stop`, `pause`, `resume`, and
  `isRunning`. Presentation is detached altogether while paused, and active
  canvas-to-Pixi uploads default to 30 fps (configurable with
  `presentationFps`) to keep embedded missions lightweight.

### @takeon/engine

- **Runtime body registry** (`world/registry.ts`): `registerBody`,
  `registerBodies`, `unregisterBody`, `listBodies`, `isRegisteredBody`.
  `getBody` now resolves registered bodies first, so an editor draft or a
  backend row can shadow a built-in without patching the catalog.
- **Terrain analysis** (`world/analysis.ts`): `heightField`, `slopeField`,
  `reachableMask`, `crossSection` and `analyzeTerrain` — relief, slope
  distribution, drivable fraction for a given climb limit, surface/material
  mix and total recoverable resources. Pure and DOM-free.
- **Authoring** (`world/authoring.ts`): `createBodyDraft`, `cloneBody`,
  `forkBody`, `validateBody` (errors + playability warnings), the
  `BODY_FIELDS` inspector schema with `getBodyField`/`setBodyField`, and
  `bodyToJson` / `bodyToTypeScript` / `parseBodyJson`.
- `GAME_EVENT_KEYS` lists every event key at runtime (with a compile-time
  exhaustiveness guard) so hosts can subscribe to everything.
- `skinBiome` is exported for tools that need the surface-patch field.

### @takeon/ui (new)

- React mission shell: `MissionProvider` (engine lifecycle, HUD snapshot,
  toasts, autosave, persistence via `SyncAdapter`), `MissionScreen` and the
  full HUD component set, plus `TakeOnMission` for one-line embedding.
- Component registry: every component is registered through `createSlot` and
  resolved via `TakeOnUIProvider`, so a parent app can replace, wrap, restyle
  (`classNames`, `theme`), relabel (`labels`) or extend (`slots`) any part of
  the interface. See `docs/UI.md`.

### @takeon/engine — engine structure

- **Scene layer** (`scene/`): `buildScene(sim)` flattens a running mission into
  renderer-agnostic entities (position, height, facing, variant, flags), so a
  host can draw TakeOn with its own technology. Enforced in the layering test.
- **View abstraction** (`render/view.ts`): `SceneView` — draw, pick, resize,
  rotate, photo, minimap — implemented by the isometric renderer and by a new
  **`FlatRenderer`**: a top-down 2D map with hillshading, contour shading, grid,
  scanner reach, home pin and entity glyphs, rasterised once per world change.
  `RoverGame.setView('iso' | 'flat')` / `toggleView()` switch at runtime on a
  shared camera; `startView` picks the initial one.
- **Entity parts**: the rover moved to `render/rover.ts` and is now assembled
  from registered parts (`registerRoverPart`, `listRoverParts`) with
  build/state conditions, plus new detail — cargo crates that stack with the
  hold, a charge LED strip, hull scorch and sparks, a status strobe, drilling
  chips, a sweeping dish, a pulsing scanner tip, solar glint and RTG heat glow.
  The 2D view has a painter registry per entity kind (`registerFlatPainter`).
- **Noise library** (`util/noise/`): Perlin, simplex, Worley (F1 / F2−F1 /
  cells), white, and blue noise (void-and-cluster mask, Poisson-disk sampling,
  `scatterPoints`); `fbm`/`ridged`/`billow` fractals, domain warp, and a
  `NoiseConfig` + `makeNoise` factory. Bodies opt in via `terrain.noise`;
  without it the shipped worlds regenerate byte-for-byte.
- `Simulation.landingSite`, `BodyField.defaultValue` (so inspectors show the
  effective default instead of 0), and a `viewChanged` game event.

### @takeon/ui — visual direction

- New default skin: a pulp sci-fi homage (Out There: Ω). Hex cells for the
  action bank and drive pad, notched panel frames with hairline neon edges,
  segmented resource gauges, uppercase condensed type, comic-caption toasts and
  a scene vignette. Pure CSS — no web fonts, no images, nothing fetched.
- `Meter` gained `tone`, `Modal` gained a title bar with a close control, and
  `Chip` gained `tone`; all still overridable through the registry, and the
  whole palette is `--tk-*` variables.
- View toggle in the HUD bar; `hud.view`, `actions.setView`/`toggleView` and a
  `view` prop on `MissionProvider`.
- `ActionBar` decluttered: only capability-gated, frequent verbs (mine, photo,
  scan) sit on the hotbar. Occasional actions (build, craft, place, repair,
  deposit, hold) collapse behind a single "More" hex that opens `.tk-tray`, a
  pop-up list that closes itself on selection, outside click or Escape. New
  `ActionItem.menu` flag controls the split for custom action sets.

### @takeon/editor (new)

- `TakeOnEditor`: mountable world editor — project tree of built-ins and
  drafts, schema-generated inspector with live validation, isometric scene
  view with camera controls and a day/night scrub, elevation / slope /
  surface / ore / drivability maps, raw noise preview, vertical cross-section,
  terrain analysis, rover picker, undo/redo, JSON/TS import-export and an
  in-editor play mode wired to the real HUD. See `docs/EDITOR.md`.
- Layout is one grid of uniform cards (scene 2×2, everything else the same
  footprint, each scrolling internally) instead of sidebars, so panels stay in
  line at every width. Chrome is light by default with a dark toggle
  (remembered); the scene stays dark either way.
- Scene card switches between the 3D diorama and the 2D map; the inspector
  gained a *Noise field* group; Maps gained a live preview of the body's actual
  noise field and a blue-noise **Scatter** preview.

### web

- `/editor` route; the mission screen is now a thin host over `@takeon/ui`,
  and destination lists resolve through `listBodies()` so edited worlds are
  immediately launchable.

### desktop (new, not published)

- Optional Electron shell so the editor runs as a macOS/Windows/Linux app.

## 0.2.0 — first published release

### @takeon/engine

- The full game as a zero-runtime-dependency library: deterministic 10 Hz
  simulation (drive/mine/scan/photo/build/craft/repair, weather, anomalies),
  procedurally generated voxel worlds from `(BodyDef, seed)`, smoothed
  isometric Canvas 2D renderer with adaptive resolution, parts catalogue +
  customiser maths, cargo-launch rockets, in-field mobility upgrades, outpost
  automation (power grid, self-shipping pads, habitats), ambient life,
  synthesised audio (`GameAudio`), the `SyncAdapter` persistence boundary
  (`LocalSync`, `PocketBaseSync`), and the offline-first objective module
  (`createWorldState` / `deriveMissionProgress`).
- Save format carries `MISSION_SCHEMA_VERSION`; legacy saves resume cleanly.

### @takeon/pixi

- `mountRoverGame` — embed a mission in a PixiJS scene (v7 or v8) via
  structural typings. `pixi.js` is declared as an **optional** peer: the
  adapter never imports it (hosts pass the namespace in), so plain-canvas
  hosts aren't forced to install Pixi.

## 0.1.0

Internal workspace-only version; never published.
