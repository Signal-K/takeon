# TakeOn as a game engine

TakeOn started as one game and grew into the engine underneath it. This is the
map: what the layers are, which concept owns what, and where to add things.

Everything below is in `packages/engine` unless stated otherwise. The layering
is enforced in CI by `test/layering.test.ts` — lower layers may never import
upward.

```
util ──► world ──► sim ──► scene ──► render ──► input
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
