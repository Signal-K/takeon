# TakeOn — rover missions

A modular, isometric **voxel rover game**: build a rover from parts, launch it
at a planet, moon or asteroid, then drive it on a procedurally generated voxel
surface — mine resources, take photos, scan for anomalies, make discoveries
and construct ground infrastructure. Battery, fuel and durability all matter.

TakeOn is designed to run **standalone** (this repo ships a Next.js app) and to
**embed as a module** inside other games — in particular PixiJS-based hosts
like [Landnam](https://github.com/Signal-K/planet-hunters-experiment-1) — via
`@takeon/pixi`.

<p>
<img alt="mission" src="docs/screenshot-mission.png" width="49%"> <img alt="bennu" src="docs/screenshot-bennu.png" width="24%">
</p>

## Repository layout

| Path | What it is |
|---|---|
| `packages/engine` | `@takeon/engine` — the whole game as a zero-dependency TypeScript library: voxel worlds, terrain gen, isometric renderer (Canvas 2D, chunk-cached), rover simulation, parts/customiser maths, actions, persistence adapters |
| `packages/pixi-adapter` | `@takeon/pixi` — mounts a mission inside an existing PixiJS stage (v7/v8) |
| `packages/ui` | `@takeon/ui` — React mission shell and HUD. Every component is replaceable by the parent app ([docs/UI.md](docs/UI.md)) |
| `packages/editor` | `@takeon/editor` — mountable world editor: inspector, scene view, terrain/noise maps, analysis, play mode ([docs/EDITOR.md](docs/EDITOR.md)) |
| `web` | Standalone Next.js app: garage, customiser, destination picker, mission HUD, `/editor`. Mobile-friendly (touch d-pad, pinch zoom, tap-to-drive) |
| `desktop` | Optional Electron shell to run the editor as a Mac/Windows/Linux app (not an npm workspace) |
| `pocketbase` | Go PocketBase **spoke** backend (port 8094) following the Star Sailors hub-and-spoke pattern: JS `pb_migrations`, custom `/api/takeon/*` routes, auth delegated to the shared backend, discovery cross-post hook |
| `docs/ENGINE.md` | How the engine is structured: layers, scenes, views, entity parts, noise, registries |
| `docs/INTEGRATION.md` | How to embed TakeOn in Landnam / any PixiJS game, or behind your own storage |
| `docs/CROSS_PLATFORM.md` | Canonical runtime, shared terrain presentation, host boundary, and web/native parity plan |
| `docs/UI.md` | Adapting/replacing the UI from a game built on TakeOn |
| `docs/EDITOR.md` | The world editor: terrain, noise, maps, analysis, play mode |

## Quick start (no backend needed)

```bash
npm install
npm run build          # engine → pixi adapter → ui → editor → web
npm run dev            # http://localhost:3400  (editor at /editor)
```

Hosts load the core once before the first mission:

```ts
import { preloadCore } from '@takeon/engine';
await preloadCore();      // fetches and compiles takeon.wasm
```

Globe imagery is a separate, optional asset. Call `await preloadImagery()`
only if you draw a planet or moon. The rover game never needs it.

The web app persists to `localStorage` when no backend is configured — fully
playable offline.

## Installing the packages

`@takeon/engine`, `@takeon/pixi`, `@takeon/ui` and `@takeon/editor` publish to **npmjs.org** (not GitHub
Packages — its npm registry only hosts scopes matching the repo owner, i.e.
`@signal-k/*`, and requires auth even for public installs):

```bash
npm install @takeon/engine        # the whole game as a library
npm install @takeon/pixi          # + the PixiJS mount adapter
npm install @takeon/ui            # + the React HUD (overridable component registry)
npm install @takeon/editor        # + the world editor component
```

Releases are tag-driven: bump the package versions (lockstep), add a
`CHANGELOG.md` entry, and push a `v*` tag — CI builds, tests, and publishes
anything not already on the registry. The repo needs an `NPM_TOKEN` secret
(npm automation token with publish rights on the `@takeon` scope).

## Gameplay

- **Customiser** — chassis, drivetrain, power source and battery are required;
  chassis slots hold optional modules: mining tool, camera, scanner, extra
  cargo, fuel tank. Every part changes derived stats (mass slows you and raises
  per-tile drive cost; tracks climb 3 voxels but crawl; RTG charges at night
  where solar dies). Parts cost credits; missions earn them back.
- **Destinations** — Moon, Mars, Europa, Ceres, Bennu, Io. Real relative
  gravity, sunlight and delta-v: your fuel capacity gates what you can reach,
  gravity scales fall damage, solar flux scales charging, day length drives the
  day/night cycle. Bennu is an irregular rubble pile with map-edge cliffs.
- **Two views** — the isometric voxel diorama, or a top-down 2D map with
  hillshading, contours, scanner reach and entity glyphs. Toggle from the HUD
  (`⬔ / ▦`) or the editor; both draw the same scene, share one camera, and
  support tap-to-drive and tile picking.
- **On the surface** — drive (keys, touch d-pad, or tap-to-drive), rotate the
  perspective in 90° steps (R), mine the voxel terrain (materials
  have hardness and yields; ores live in veins), photograph anomalies to
  document discoveries, scan to reveal them, build structures from cargo
  (solar array, nav beacon, auto-drill rig, supply cache, refinery, habitat
  frame), place stone blocks to terraform ramps and bridges (B), and repair
  with stone+iron.
- **Crafting & refining** — refine iron into plates, silica into glass, ice
  into water on the rover; park beside a built refinery to smelt Ti-alloy.
  Refined goods outvalue their inputs and gate the habitat frame.
- **Mission end** — banked cache deposits, cargo, photos and documented
  discoveries convert to credits. A rover that runs out of battery with no way
  to recharge — or breaks its chassis — is lost.

The rover is drawn from **parts** rather than a fixed sprite: fitted modules,
cargo load, charge level, hull damage, drilling and nightfall each add or
change hardware on screen, and a host game can register its own parts.

Worlds are generated deterministically from `(body, seed)`, so saves only
persist voxel *edits* plus rover/structure state; resume is byte-faithful.

## Noise and terrain fields

Elevation can come from any of several fields — value, Perlin, simplex, Worley
(craters or fractures) — stacked as fBm, ridged or billow, with domain warping,
all described by one `NoiseConfig` on the body. Blue noise (Poisson-disk) is
available for *placement*: evenly spread scatter with no clumps. The editor
edits the config, previews the exact field the generator will use, and shows a
blue-noise scatter preview.

Bodies without a `noise` block keep the original field byte-for-byte, so
existing saves stay valid. See [docs/ENGINE.md](docs/ENGINE.md).

## Real planetary data

Two data channels feed generation:

- **Topography** — Mars and the Moon reference embedded DEM patches sampled
  from real elevation models (NASA MGS **MOLA** for Mars/Jezero, LRO **LOLA**
  for Mare Imbrium). Run `node scripts/fetch-dem.mjs` (needs network access to
  trek.nasa.gov, then rebuild the engine) to populate
  `packages/engine/src/world/dem/generated.ts`; without the data the engine
  falls back to procedural relief, so nothing breaks in sandboxes/CI. The
  script also writes a manifest (`dem/expected.ts`) that `test/dem.test.ts`
  checks, so once fetched the data can't silently regress to the fallback.
- **Globe imagery** — the NASA maps the solar renderer samples (Mars MOLA
  height, Mercury/Mars/Venus/Earth mosaics, lunar LOLA/LROC) are not embedded
  in the core. `go/scripts/build.sh wasm` packs them into
  `go/dist/takeon-imagery.zip` (4.6 MB), and a host that shows a globe calls
  `await preloadImagery()` once. Surface-only hosts never download it. The
  30 MB of full-resolution sources are resampled to the limits of the 1024×512
  render mesh (Mars height 1440×720, colour maps 2048×1024); `go run
  ./cmd/shrink-imagery` regenerates them. `SampleObservedSurface` and
  `SampleLunarSurface` return a clear "imagery is not loaded" error until then.
- **Spectroscopy-informed mineralogy** — each body carries `minerals` vein
  weights derived from published surveys: TES/GRS hematite abundance makes
  Mars iron-dominated; Clementine UVVIS / M3 TiO₂ maps make the lunar maria
  titanium-rich. Any body row in `takeon_bodies` can override them.

## Backend (optional): PocketBase spoke

```bash
cd pocketbase
TAKEON_ALLOW_ANON=true go run . serve --http 0.0.0.0:8094
```

| Env | Meaning |
|---|---|
| `SHARED_PB_URL` | Shared Star Sailors backend (identity hub, default `http://127.0.0.1:8090`) |
| `TAKEON_ALLOW_ANON=true` | Accept unauthenticated players as `anon` (dev/standalone) |
| `SAILY_PB_URL` + `SAILY_INTERNAL_API_KEY` | Enable discovery cross-posting (idempotent, keyed by `userId:anomalyId`) |

Auth follows the ecosystem pattern: the client logs into the **shared**
backend; this spoke verifies the JWT by delegating to
`/api/collections/users/auth-refresh` (cached 5 min). All gameplay writes go
through `/api/takeon/*` routes; collections stay superuser-locked. Collections
are created by JS migrations in `pb_migrations/` (Landnam convention); the
part/body catalog is seeded from `seed/*.json`, regenerated from the engine via
`node scripts/export-catalog.mjs`.

Point the web app at it with:

```bash
NEXT_PUBLIC_TAKEON_PB_URL=http://127.0.0.1:8094 npm run build -w takeon-web
```

Or run everything with Docker: `docker compose up`.

## Embedding in a PixiJS game (Landnam)

```ts
import * as PIXI from 'pixi.js';
import { getBody, preloadCore } from '@takeon/engine';
import { mountRoverGame } from '@takeon/pixi';

await preloadCore();          // fetch + compile takeon.wasm once

const mounted = mountRoverGame({
  pixi: PIXI,
  stage: app.stage,
  ticker: app.ticker,
  view: app.canvas,          // host canvas: wires keyboard/touch/tap input
  width: 800, height: 600,
  body: getBody('mars')!,
  spec: playerRover,         // a RoverSpec, e.g. from your own DB
});
mounted.start();
mounted.game.events.on('anomalyDocumented', ({ anomaly }) => { /* award XP */ });
// later: mounted.pause(); // hidden tab/panel — removes the ticker callback
// finally: mounted.destroy();
```

See [docs/INTEGRATION.md](docs/INTEGRATION.md) for the event catalogue and how
to supply a custom `SyncAdapter` so mission data lands in *your* database.

## Editing worlds

TakeOn ships a small game editor — project tree, scene view, inspector,
terrain instruments and a play button — for designing destinations instead of
hand-editing `bodies.ts`:

```bash
npm run dev            # http://localhost:3400/editor
```

Or as a desktop app on macOS:

```bash
npm run build && npm run start -w takeon-web
cd desktop && npm install && npm start
```

One grid of uniform cards — scene, inspector, maps, analysis, rover,
destinations, events — with light chrome by default (☾ toggles dark). Edit
terrain, noise and mineral parameters with live regeneration; read the
elevation / slope / surface / ore / drivability maps and a vertical
cross-section; check the analysis numbers (relief, cliff fraction, drivable
percentage, recoverable resources); then press ▶ Play to drive the world with
the real HUD, in the same card. Drafts are published to the engine's body registry, so an edited
world is immediately launchable from the garage. Export as `BodyDef` JSON or as
a TypeScript literal for `world/bodies.ts`. Full guide:
[docs/EDITOR.md](docs/EDITOR.md).

## Building a game on top of TakeOn

The HUD is a package (`@takeon/ui`) styled as pulp sci-fi instrumentation —
hex cells, notched panel frames, segmented gauges, no web fonts or images — and
every component in it is resolved through a registry, so a host game can
replace, wrap, restyle or extend any part of the interface:

```tsx
<TakeOnMission
  body={getBody('mars')!}
  spec={playerRover}
  sync={myAdapter}
  ui={{
    components: { ActionBar: MyActionBar },   // replace a component
    labels: { 'action.mine': 'Dig' },         // reskin the words
    slots: { 'hudBar.end': <MyQuestChip /> }, // inject extra chrome
    theme: { accent: '#ff8a3d' },             // recolour via CSS variables
  }}
/>
```

`MissionProvider` owns the engine loop, HUD state, toasts and persistence and
exposes them through hooks, so a game can also drop the stock HUD entirely and
build its own from `useMission()`. Gameplay rules stay in the engine either
way. See [docs/UI.md](docs/UI.md).

## Tests

```bash
npm test               # engine unit tests (terrain determinism, sim, economy,
                       # authoring/registry/analysis) + @takeon/ui registry tests
```

## Performance notes

- Terrain is composited from cached per-chunk canvases; a frame is ~30 blits +
  entities, comfortably 60 fps on mid-range phones. Chunks rebuild only when a
  voxel changes.
- The sim runs at a fixed 10 Hz decoupled from rendering; rover movement is
  interpolated.
- Presentation reads that the core owns (daylight, weather multipliers) are
  memoised against the state that decides them, so a frame does not cross the
  core bridge; before, each view asked several times per frame at ~1 ms each.
- The Go core ships as its own file (`dist/go/takeon.wasm`, 6.2 MB, ~1.7 MB
  gzipped) instead of base64 inside the JS bundle, which is now ~26 kB for the
  shim. `await preloadCore()` fetches and compiles it once (~20 ms warm, a few
  hundred ms on a cold cache); after that the API is synchronous as before.
  `@takeon/ui` and `@takeon/editor` call it for you, so the stock screens just
  show their loading state a moment longer. See [docs/go-runtime.md](docs/go-runtime.md).
  The NASA globe maps used to add 30 MB to that file; they are now a 4.6 MB
  asset that only globe views fetch.
