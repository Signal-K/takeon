# TakeOn as a game engine

TakeOn started as one game and grew into the engine underneath it. This is the
map: what the layers are, which concept owns what, and where to add things.

Everything below is in `packages/engine` unless stated otherwise. The layering
is enforced in CI by `test/layering.test.ts` — lower layers may never import
upward.

```
util ──► world ──► sim ──► scene ──► render ──► input          go ──► flight (space flight · orbit)
 │        │         │        │          │
 │        │         │        │          └── iso diorama · flat 2D map · entity parts
 │        │         │        └── renderer-agnostic frame description
 │        │         └── the rules: deterministic, fixed 10 Hz
 │        └── voxels, terrain generation, analysis, authoring
 └── rng · noise (value · perlin · simplex · worley · blue) · events

                    core ──► RoverGame (the facade everything embeds)
        net ──► SyncAdapter          parts ──► catalogue + stats maths
        @takeon/ui ──► React shell   @takeon/editor ──► authoring tool
```

## The concepts

| Concept | Where | What it owns |
|---|---|---|
| **World** | `world/world.ts` | Dense voxel storage, column heights, player edits |
| **Terrain** | `world/terrain.ts` | Deterministic generation from `(BodyDef, seed)` |
| **Simulation** | `sim/simulation.ts` | Every rule: driving, power, mining, weather, structures. Fixed 10 Hz, renderer-free |
| **Scene** | `scene/` | One frame flattened into entities — positions, facings, variants, flags. Pure data |
| **View** | `render/view.ts` | The `SceneView` contract: draw, pick, resize, rotate, photo, minimap |
| **Entity parts** | `render/rover.ts`, `render/flat-painters.ts` | How an entity is *drawn*, as registered components |
| **Game** | `core/game.ts` | `RoverGame`: loop, input, audio, view switching, save |
| **Authoring** | `world/authoring.ts`, `world/analysis.ts`, `world/registry.ts` | Drafts, validation, the inspector schema, terrain measurement, the runtime catalogue |

The rule that keeps this honest: **gameplay lives in `sim/` and `parts/`**.
Views and UI observe state and call actions; they never decide outcomes. A game
that replaces every pixel of the presentation still plays identical missions.

## Scenes, in 2D and 3D

A scene is the renderer-agnostic description of a frame:

```ts
const scene = game.scene();
// { id, name, view, size, time, daylight, home, entities: [
//   { id: 'rover', kind: 'rover', pos: {x, y}, z, facing, data: {...}, ref },
//   { id: 'st_3', kind: 'structure', variant: 'refinery', data: { powered: true } },
// ] }
```

Two views ship, and both draw the same world:

- **`iso`** — the isometric voxel diorama: smoothed surfaces, cliffs, strata,
  ambient life. The default, and what "3D" means here (2.5D projection over
  Canvas 2D — there is no GL dependency).
- **`flat`** — the top-down 2D map: hillshaded heightfield, grid, contour
  shading, entity glyphs, scanner reach and the home pin. Rasterised once per
  world change, so a frame is one scaled blit plus entities.

```ts
game.setView('flat');   // or game.toggleView()
game.view;              // 'flat'
game.camera;            // shared by both views — switching keeps your place
```

In the game, the HUD's `⬔ / ▦` button toggles them. In the editor, the scene
card's `3D / 2D` button does. Some screens simply read better flat — route
planning, outpost layout, ore surveying — and a UI-heavy scene in a game built
on TakeOn may want no diorama at all.

To add a third view (WebGL, Pixi, SVG…), implement `SceneView` and draw from
`buildScene(sim)`; nothing else needs to know.

## Space flight and orbit

`flight/` is a second kind of scene beside the surface: a craft travelling
between bodies, then circling one. Its rules run in the Go core
(`go/flight.go`), like every other rule; the TypeScript side is the handle,
the view and the embed.

Control is limited on purpose. The craft keeps its course and its speed. The
player can only:

- **nudge** it inside a corridor (each axis -1..1) to avoid debris and fly
  through boost cells and samples;
- **boost**, spending one whole charge to go faster for a moment;
- in orbit, **trim** the lap (x) and the height (y), and **mark** the site
  passing underneath.

`samples` sets how many pickups are samples rather than boost cells (0 for a
host with no use for them) and `boostGain` how much charge a cell adds.

A flight cannot be lost: a hit slows the craft and wears the hull, which never
falls below 0.1. What a hit costs is the host's decision.

```ts
import { createFlightScene, getBody } from '@takeon/engine';

const flight = createFlightScene({
  canvas,
  destination: getBody('mars')!,            // or a FlightBodyLook of your own
  config: { seed: 7, duration: 60, debris: 0.4, pickups: 0.4, boostCharges: 1,
            sites: [{ id: 'basin', label: 'North basin', angle: 1.2 }] },
  onEvent: (e) => { /* phase · hit · pickup · sample · boost · lap · overhead · site */ },
});
flight.start();
flight.snapshot(); // FlightHUD from Go: { phase, percent, boosts, canMark, prompt, … }
```

| Piece | Where | What it owns |
|---|---|---|
| Rules | `go/flight.go` | Corridor, collisions, boost, phases, orbit, sites, snapshot. Fixed 60 Hz |
| Layout, HUD, touch | `go/flight_draw.go` | `FlightStage.Draw` → `FlightDraw`: every frame as screen-space shapes in paint order (camera, projection, craft lathe, fades, shake). `FlightHUDOf` words the HUD; `FlightTouchSteer` maps a finger to a nudge |
| `FlightSim` | `flight/sim.ts` | Synchronous handle over the Go flight: `step`, `draw`, `hud`, `setCraft` |
| `FlightBodyLook`, `bodyTexture`, `BodyRaster` | `flight/look.ts` | What a body looks like from space, as data and pixels. DOM-free |
| `FlightCraftLook` | `flight/craft.ts` | The craft as sections along an axis (data; Go lays it out as a lathe) |
| `FlightView` | `flight/view.ts` | Paints a `FlightDraw` on Canvas 2D, plus the sky, globe and limb textures |
| `createFlightScene` | `flight/scene.ts` | Canvas embed: loop, keyboard and pointer steering, HUD |
| iOS | `swift/Sources/TakeonCore/GoTakeonFlight.swift`, `TakeonFlightCanvas.swift` | `GoTakeonFlight` over `mobile.Flight`; `takeonPaintFlight` paints a `FlightDraw` into a SwiftUI `GraphicsContext` |
| Android | `go/android/takeon-kotlin/.../TakeonFlight.kt`, `TakeonFlightPainter.kt` | `TakeonFlight` over `mobile.Flight`; `TakeonFlightPainter` paints a `FlightDraw` on an Android `Canvas` |

**One picture on every platform.** The web, SwiftUI and Android views of a
flight paint the same Go draw list, so they cannot drift apart. A native host
is four calls a frame: feed input (`steer`, `steerToward` for a finger,
`boost`, `mark`), `step(dt)`, `draw(width, height, dt)`, paint it; `hud()` gives
the counts and the one line to show. Shapes are `ellipse`, `poly`, `line`,
`glow` and `text`, plus `vignette` and three host textures placed by the list:
`sky` (starfield, seeded by `skySeed`), `globe` (the destination ahead) and
`limb` (the destination from orbit). A filled shape with `lit` is shaded across
`lit` with the fill scaled 1.12, 0.92 and 0.42; that is how the craft and the
debris read as solid.

```swift
let flight = try GoTakeonFlight(configJSON: #"{"seed":7,"duration":60,"debris":0.4,"pickups":0.4}"#)
TakeonFlightCanvas(step: { dt, size in
    try? flight.step(dt)
    return try? flight.draw(width: size.width, height: size.height, dt: dt)
}, touch: { flight.steerToward(tx: $0, ty: $1) }, release: { flight.steer(x: 0, y: 0) })
```

```kotlin
val flight = TakeonFlight("""{"seed":7,"duration":60,"debris":0.4,"pickups":0.4}""")
val painter = TakeonFlightPainter()
// in onDraw(canvas): flight.step(dt); painter.paint(canvas, flight.draw(widthDp, heightDp, dt), density)
```

**Phases.** `departure → cruise → approach → orbit`, by course progress (0.08,
0.86 and 1). The corridor only holds objects during cruise. `startPhase`
mounts part of a flight: `'orbit'` is an in-orbit scene with no trip at all.

**Who owns the clock.** By default the sim paces the trip over `duration`
seconds. A host with its own persisted trip clock sets `hostPaced: true` and
calls `setProgress(0..1)`; the corridor still scrolls and plays, and boosts and
hits come back as events for the host to turn into time.

**The corridor is endless and stored nowhere.** Objects are generated per
60-unit segment from the seed, so a save holds only which ones were used.
`snapshot()` / `resume` round-trip a flight exactly.

**The view** is perspective drawn on Canvas 2D, with no GL dependency:

- the destination is a real globe: an equirectangular surface map painted from
  the look (seamless noise sampled on the sphere), rastered once into
  per-pixel latitude, longitude and light, then looked up at a new rotation
  each frame. Asteroids get an uneven outline, atmospheres a limb glow, gas
  giants bands and rings;
- corridor frames, dust streaks, debris and pickups are projected through one
  camera and depth-sorted around the craft;
- the craft is a lathe: every section is a run of lit rings along the axis, so
  one description reads from behind in flight and from the side in orbit.
  Describe a vehicle as `sections` (tail first), `fins` and `boosters`;
- in orbit only the visible limb of a very large globe is rastered, and it
  turns with the craft's angle.

The view draws the world only. Text, buttons and meters belong to the host;
`@takeon/ui` ships `<TakeOnFlight>` with a `FlightScreen` slot as stock chrome.

Native hosts bind the same rules through `mobile.NewFlight(configJSON)`
(`Steer`, `Boost`, `Mark`, `SetProgress`, `Step`, `Snapshot`) and draw with
their own renderer.

## One place, many scenes

A scene is one representation of a place, not the place itself. Every body has
one coordinate frame: grid tiles map to metres east/north/up, and those map to
latitude/longitude on the body's sphere (`world/frame.ts`). Scene windows crop
that frame at any span, and projections (`render/projections.ts`) draw it from
orbit, top-down, oblique (the iso diorama), side-scroll or a 3D camera. Every
scene entity carries its body point, so the same crater keeps one coordinate
whether you see it from orbit, in a 1000 km side-scroll slice or in the 3D
diorama. See [COORDINATES.md](COORDINATES.md).

## The rover is modules, and each module has a sheet

The rover is not one painter and not one drawing. It is a set of modules —
chassis, six wheels, rocker-bogie arms, solar deck, RTG, dish, camera mast,
sampling arm, crates, charge strip, scanner, beacon, damage. Every module has
its own sprite sheet in `render/rover-rig.ts`, built once at 12 pixels per
body unit and drawn as a cell.

All modules live in the same body space: `f` forward, `s` starboard, `z` up.
One camera (30° elevation, 30° yaw) projects that space, so no part can drift
into a different angle. The wheel, the deck and the mast always agree.

```ts
import { registerRoverPart, roverProj } from '@takeon/engine';

registerRoverPart({
  id: 'my-game/pennant',
  order: 76,
  sprung: true,
  when: (p) => p.has.scanner,          // build-driven
  draw: (ctx, p) => {
    const at = roverProj(-4, 0, 6);    // body space -> sprite space
    // draw a host part at `at`, or compose your own sprite sheet
  },
});
```

A sheet holds frames in one art space, so animating a module means picking a
frame: 12 wheel spin frames, 8 dish sweep frames, 6 arm swing frames, 6 charge
levels, 4 damage levels, 2 beacon states, 3 crate loads, 8 track scrolls.

## Landers are kits too

`lander-viking` and `lander-pathfinder` are buildable landers. Each is a kit:
base modules it lands with, then one module group per upgrade level.

- **Viking** lands as a gold-foil descent stage on three legs. It builds out
  with a camera mast, then a dish and solar deck, then a sample boom and RTG.
- **Pathfinder** lands inside airbags with its four petals folded. It opens
  the petals and lowers a ramp, then raises a mast and solar panels, then fits
  a comms dish and instrument boom.

Every module has its own sprite sheet (`render/lander-rig.ts`), drawn in the
rover's body space, so a lander and a rover share one camera.

A lander's level lives in `Structure.progress`, which the core already saves:
`0..0.25` level 0, `0.5` level 2, and so on. The fraction inside a level is
its deploy animation, so a mast rises instead of popping.

```ts
import { game, getLanderKit, landerLevel, nextLanderTier } from '@takeon/engine';

const kit = getLanderKit('lander-viking')!;
const level = landerLevel(structure);          // 0..3
const next = nextLanderTier(kit, level);       // { level, name, cost } | null
game.upgradeStructure(structure.id);            // fit it, paid from the hold
```

The core owns the upgrade. `upgradeStructure` is a core command: the Go core
finds the structure, checks the one-tile reach, charges the hold and moves
progress to the start of the new level. The tier costs live in
`go/data/rules.json` under `landerKits`, so a host that changes the catalog
changes what the core charges. A refusal raises `upgradeFailed` with a reason.

In the mission view, tap the lander's tile to fit the next module from the
context menu.

`upgradeArm` is a core command in the same way: three tiers paid from the
hold, costs read from `armCosts` in `rules.json`, capped at tier 3. The host
draws the longer arm and its tool head.

`upgradeMobility` is a core command in the same way. The core checks the hold,
charges the tier cost from `mobilityCosts` in the same `rules.json`, and stops
at tier 3. The rover has no target structure, so no reach check applies.

A kit can be added or replaced at runtime with `registerLanderKit`, once its
structure type exists in the build catalog.

The built-in set reacts to the build *and* the live state: drivetrain (wheels
or tracks, upgraded by mobility kits), solar deck with a daylight glint, an
RTG that glows at night, camera mast, sweeping dish, scanner whip with a pulse,
tool arm that swings and throws chips while drilling, crates that stack as the
hold fills, a five-LED charge strip, scorch marks and sparks as the hull wears,
a status strobe that goes red in trouble, and headlights after dusk.

The flat view has its own painter per entity kind
(`registerFlatPainter('rover', …)`), so a host can add entity types to either
view without forking a renderer.

## Noise

`util/noise/` is a small field library rather than one hard-coded function:

| Sampler | Character |
|---|---|
| `valueNoise2` | The original TakeOn field. Soft, lumpy. Cheapest |
| `perlin2` | Gradient noise — flowing dunes and ridges |
| `simplex2` | Isotropic gradient noise, no grid artefacts |
| `worley2` | Cellular: craters/pans (`f1`), fractures (`f2f1`), plates (`cells`) |
| `blueNoiseMask` / `poissonDisk` / `scatterPoints` | Evenly spread randomness for *placement* — boulders, flora, sample sites, dithering |

Fractal stacking (`fbm`, `ridged`, `billow`), domain warping and frequency all
come from one config:

```ts
const field = makeNoise(
  { type: 'simplex', fractal: 'ridged', frequency: 0.06, octaves: 5, warp: 4 },
  seed,
);
field(x, y); // [0,1]
```

A destination opts in by carrying that config:

```ts
terrain: { roughness: 0.6, craters: 4, iceCaps: 0, oreRichness: 0.5,
           noise: { type: 'perlin', fractal: 'billow', frequency: 0.05 } }
```

**Bodies without a `noise` block keep the original field exactly** — the
shipped worlds regenerate byte-for-byte, which matters because saves store only
voxel edits. A test asserts it.

The editor exposes all of this: a *Noise field* group in the inspector, a live
preview of the exact field the generator will use, and a blue-noise **Scatter**
preview.

## Kinds, chunked biomes and world layers

Three related, independently opt-in systems for landscapes that vary by more
than one noise config:

**Kinds** (`world/kinds.ts`) are an inheritable preset tree above `BodyDef` —
`body` → `planet` → `rocky-planet` / `earth-like`, `body` → `moon` →
`ice-moon` / `rocky-moon`, `body` → `asteroid` → `c/m/s-type-asteroid`,
`body` → `gaseous`. `BodyType` ('planet'/'moon'/'asteroid'/'gaseous') is the
coarse category gameplay branches on; a *kind* bundles the physics/palette/
weather/climate defaults for a flavour of it, inheriting from its parent so
you only override what's different:

```ts
import { instantiateBody } from '@takeon/engine';

// A host's own solar-system sim hands in the one thing it actually knows —
// this body's real temperature — and gets back a concrete, generatable body.
const body = instantiateBody('rocky-planet', {
  id: 'kepler-186f', name: 'Kepler-186f', seed: 42,
  climate: { temperature: -63 },
});
```

**Chunked biomes** (`world/biomes.ts`, opt in with `terrain.biomes: true`)
divide the surface into a `CHUNK_SIZE` (16) grid, each chunk independently
seeded and rolling one `Biome` — a small surface/subsurface material list,
gated by the body's `kind` (`allowedBiomesForKind`) and, if set, `climate`
(a per-chunk temperature sampled around `climate.temperature`, swung by
`climate.tempVariance`). Ore veins stay `OreBand`'s job — a biome only
dresses the top couple of surface voxels, so the "skin" and the "mineral
economy underneath" stay independent, composable layers. Absent the flag, a
body keeps the original single-skin generation byte-for-byte.

**World layers** (`world/layers.ts`) are the seam for a second grid
alongside the surface world — a cave layer, a sky layer — for a *module*
built on top of TakeOn, not core itself: core registers none, so mining
stays exactly what it is today (top-down, deposits and ice). A module calls
`registerWorldLayer(id, (body, seed, world) => yourData)`; `generateTerrain`
runs every registered generator and attaches the result to
`world.layers[id]`, opaque to core. Deterministic like the rest of
generation, so it needs no persistence of its own.

See [LANDNAM.md](LANDNAM.md) for how this maps onto a specific host game's
scenes.

## Registries — the extension points

| Registry | Add with | Used for |
|---|---|---|
| Destinations | `registerBody(def)` | Editor drafts, backend rows, host worlds |
| Body kinds | `registerBodyKind(kind)` | New planet/moon/asteroid presets to `instantiateBody()` |
| Biomes | `registerBiome(biome)` | New chunk-scale surface skins |
| World layers | `registerWorldLayer(id, fn)` | A module adding an underground/sky grid |
| Materials/resources | `registerMaterial`/`registerResource` | New voxel materials and cargo keys |
| Structures | `registerStructure(def)` | New buildable structures |
| Rover parts | `registerRoverPart(part)` | New hardware on the rover sprite |
| Flat painters | `registerFlatPainter(kind, fn)` | Drawing new entity kinds in 2D |
| UI components | `<TakeOnUIProvider components={…}>` | Replacing any HUD component ([UI.md](UI.md)) |
| Editor panels | same registry, `Editor*` keys | Replacing tool panels ([EDITOR.md](EDITOR.md)) |
| Inspector fields | `BODY_FIELDS` + `extraFields` | New authorable properties |
| Persistence | `SyncAdapter` | Putting mission data in your database |
| Events | `game.events` / `GAME_EVENT_KEYS` | Quests, XP, analytics — every event is enumerable |

## Determinism rules

1. A world is a pure function of `(BodyDef, seed)`. Never persist voxels; persist
   edits (`MissionState`).
2. Anything that changes generation output changes every existing save of that
   body. New generation features must be opt-in per body (that is why
   `terrain.noise` exists rather than a global switch).
3. The sim uses seeded RNG only — no `Math.random` in `sim/` or `world/`.
4. Renderer-only randomness (ambient life, particles) never feeds back into the
   sim, and is not saved.

## Adding things

- **A destination** — author it in the editor, export the TS literal into
  `world/bodies.ts`, or `registerBody()` it at runtime.
- **A noise type** — add the sampler in `util/noise/`, list it in `NOISE_TYPES`,
  and it appears in the config factory, the inspector and the previews.
- **A body property** — add the field to `BodyDef`, describe it in
  `BODY_FIELDS`, validate it in `validateBody`. The inspector picks it up.
- **A rover component** — `registerRoverPart`.
- **A view** — implement `SceneView`, draw from `buildScene`.
- **A HUD component** — add a slot key in `@takeon/ui` and register the default.
- **A gameplay rule** — it goes in `sim/`, with a test. Nowhere else.

## Field module (KES-541)

`src/field/` is a self-contained, opt-in model for mobile scenes. It sits apart from the voxel world and the isometric renderer, which are unchanged.

- **`FieldTerrain`** is a continuous height function in metres, deterministic from `(recipe, seed)`.
  - The five styles are `regolith`, `rust`, `carbon`, `metal` and `ice`.
  - The landing area is always flat and clear, and the first deposits sit a short drive from it. `terrain.sources` holds full attribution for any real data, and `terrain.credits` holds a short HUD credit.
- **Field PCG** (`pcg.ts`, KES-543) builds the surface from a recipe of layers, `{ kind, ...params }`. Each registered `FieldLayer` can have up to three passes:
  - `prepare` places features before the grid is built.
  - `shape` adds height and tone to each sample.
  - `place` runs on the finished surface and can read height and slope.

  Hosts add kinds with `registerFieldLayer` and pass `recipe` to compose their own; `recipeForStyle` gives the defaults. The built-in kinds are:
  - `dem`: a seeded window of a real DTM in true metres. If the field is wider than the patch, the patch is stretched and its heights are scaled by the same factor, so slopes stay true. The landing moves to the flattest open ground.
  - `craters`: a measured size–frequency power law, N(≥D) = a·D^-b. The default is the lunar small-crater equilibrium, a = 0.0794, b = 2.
  - `boulders`: the Golombek–Rapp rock-abundance model, F(D) = k·e^(−qD).
  - `dunes`, `relief`, `ridges` and `grain`: procedural shape and detail.
  - `deposits`: ore in hollows.

  Which recipe each body gets by default:
  - The Moon starts from Kaguya Taurus-Littrow.
  - Mars starts from HiRISE Jezero or Gale.
  - Bodies with no surface data are procedural.
- **Real DTM patches** (`dem.ts`, `dems.generated.ts`) are windows cut from USGS analysis-ready DTMs (CC0) by `scripts/fetch-field-dems.py`. The script uses rasterio and range-reads cloud-optimised GeoTIFFs. It picks the roughest window a rover can still drive and stores heights in decimetres. Hosts add their own with `registerFieldDem`.
- **`FieldPlanner`** (`path.ts`) does tap-to-drive routing. It runs A* on a 1 m grid. Cells steeper than the rover can climb, or under a boulder (grown by the rover's half width), are closed. Open cells cost more the steeper they are. The path is then pulled tight into a few straight legs.
- **`FieldVehicle`** is a skid-steer rover in continuous space.
  - `follow(route)` drives a planned route by itself. Manual input drops the route. If the rover is held up for more than 1.2 s it gives up and calls `onStuck`.
  - Manual input is a screen direction. The camera is north-up, so the screen direction is also the world direction.
  - It turns toward the input and drives once it faces it.
  - Slopes push back with the body's gravity, grades over `maxGrade` stop it, and boulders block it.
  - It runs on a fixed 60 Hz step.
- **`FieldRenderer`** (KES-543) is a WebGL2 3D view. It replaced the top-down canvas view, which read as tiny and upside-down on a phone.
  - The camera is built for a phone held upright. It never turns, and it looks north and steeply down, about 60° on the surface and 62° in orbit, like a top-down action game. A low chase camera wasted half of a portrait screen on sky and squeezed the ground into a strip.
  - It frames a fixed ground width across the narrow side of the screen (18 m on the surface, wide enough to see where to send the rover, and 26 m in orbit), so the rover is the same size on every phone. It leads the way the vehicle is moving, so the rover sits a little below centre with room ahead.
  - The terrain is one mesh: 0.5 m inside the field, with a coarse apron out to the horizon.
  - Shading is per pixel: a south-west sun, baked self-shadows, a tiling grain texture, wheel tracks, the vehicle's shadow, ore glow and the laser hit point.
  - Boulders, ore crystals, the rover (wheels spin with the odometer) and the ship are low-poly meshes from `meshes.ts`.
  - The laser beam, sparks and engine flares are additive billboards.
  - The look is painted and inked, in the Out There: Omega manner. Lighting falls in cel bands, shadows lean plum and distance fades into a coloured haze. The scene renders off-screen into colour, normal and depth targets. A comic pass then draws navy ink lines where depth creases or normals break, adds hatching to the deepest shade, and applies a warm/plum grade, paper grain and a vignette. Lines fade with distance so the horizon stays painted.
  - The sky is painted per style: saturated nebulae, stars and a banded, inked planet for airless bodies, and a lilac sky with warm cloud banks for rust. The steep camera rarely shows it.
  - Models are outlined wherever they meet the ground, however far away the camera is. Fog and line fade scale with the camera distance.
  - Over a crater rim, the camera tilts steeper rather than lose the rover behind it.
  - The rover is the Landnam/TakeOn rover in 3D, part for part with the iso painter (`render/rover.ts`). Pass `rover` as a `RoverSpec` and `roverLookFromSpec` reads its fit-out:
    - hull colour and chassis (scout, a longer hauler, a taller lab);
    - six dark spoked wheels, or tracks;
    - blue solar wings out to the sides, or an RTG;
    - a camera mast with a white head and stereo eyes;
    - a scanner whip with a cyan tip;
    - a jointed tool arm, where the laser leaves;
    - a cargo bed.

    Every build also has the ribbed blue-grey aft tank, the white dish, the green charge strip and the amber beacon. There is no orange, as on the iso rover. Vertex colours are weathered at build time (`MeshBuilder.weather`).
  - The mining ship is Landnam's (`laser/ship.png`, the minimal mine pass): a cream hull with a pointed nose, blue side and spine stripes, a blue-framed cockpit, a dorsal fin, a grey nozzle, landing legs and a ventral laser.
  - Call `project()` to turn a world point into CSS pixels, and `pick()` to turn CSS pixels into a ground point.
- **`FieldOrbiter`** is the mining ship on a low pass. It drifts north at orbital speed, the stick slides it east and west and trims the drift, and it comes round again at the south edge.
- **`FieldMiner`** is the laser. It locks only onto surveyed ore within range (rover 7 m, orbit 45 m) and cuts until the deposit is empty. `depositScale` (opt-in) makes the bigger veins that orbit fields use.
- **`mountFieldScene(canvas, opts)`** wires these together.
  - `mode` is `surface` or `orbit`.
  - On the surface the rover takes commands. Tap the ground and it plans a route and drives there. Tap surveyed ore and it drives into laser range and mines the ore until it is empty. Arrows and WASD steer by hand and cancel the order.
  - Hosts can call `command(x, y)`, read `order` and listen on `onOrder`. The overlay draws the dotted route, a marker at the goal, and a red cross where a tap has no way through.
  - In orbit, drag to steer, and a quick tap on surveyed ore aims the laser.
  - Rockets and rovers never scan: a survey probe mapped the site before the ship was built. The seams it found (`surveyed`, every seam by default, or a list of ids) are on the ground from the first frame; `surveyed()` lists them and `reveal(ids)` adds a probe map that comes in mid-run.
  - The host owns the HUD and calls `laser(on)`.
  - Pass an `overlay` canvas to get the route, the drag ring (orbit) and pointers to off-screen ore. The pointers stay clear of the top gauge panel and the bottom thumb buttons.

### Hosting the field (`@takeon/engine/field`)

The 3D field (KES-541, KES-543) is its own entry point, `import { mountFieldScene } from '@takeon/engine/field'`, so a host can load it on demand without the iso engine. It only depends on `util/rng`, `util/noise` and `types`. For a host running a mining order:

- `resources` lists ore by likelihood; the first one is always the seam nearest the landing, so list what the order wants first.
- `capacity` is the hold size: the laser stops at it and a rover with a cargo bed shows a crate per quarter full.
- `ship` picks the rocket on the orbit pass, one of Landnam's rocket types: `explorer` (default), `prospector` or `surveyor` (`FIELD_SHIP_KINDS`).
- The rover is built from blocks on a 1 m grid, Haphazard Martians style: hex nodes, braced girders, wheels on the end columns, a blue Navcam mast at the front, one fitted part per bay. It is 1.8 m over the wheels.
- `ORE_COLOURS` is mutable; write the host's mineral colours into it before mounting.
- `terrain.credits` names the real DTM under Mars and Moon fields; show it.
- Surveyed ore off screen, or hidden under the host's gauge panel (top left) or thumb buttons (bottom right), gets an edge pointer with its distance. Seams that point the same way (within 96 px) share one pointer, and pointers stay below the host's gauge panel and hint (at least 124 px from the top), labelled with the nearest distance and a count of the rest (`70 m +2`), so labels never overlap.

Landnam mounts it in `FieldMiningScreen` for mining contracts (vendored as a 0.2.5 repack).
