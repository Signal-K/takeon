# Embedding TakeOn

TakeOn's engine is a plain TypeScript library with no framework or asset
dependencies — everything (terrain sprites, rover, structures, anomalies) is
drawn procedurally into a canvas it owns. That makes several integration levels
possible: a bare canvas, a PixiJS stage, or — if your game is React —
`@takeon/ui`, whose every component the host can replace ([UI.md](UI.md)).
Worlds themselves are authored in `@takeon/editor` ([EDITOR.md](EDITOR.md)),
and the engine's own structure — layers, scenes, views, entity parts, noise —
is mapped in [ENGINE.md](ENGINE.md). For the Star Sailors ecosystem
specifically, [LANDNAM.md](LANDNAM.md) maps Landnam's construction,
underground and settlement/exploration scenes onto this API.

Missions render in two built-in views: the isometric diorama and a top-down 2D
map (`game.setView('flat')`). If neither suits your game, take
`game.scene()` — a renderer-agnostic list of entities — and draw it yourself.

## 1. Drop-in canvas (any host)

```ts
import { createRoverGame, getBody, defaultSpec, preloadCore } from '@takeon/engine';

await preloadCore();   // fetches and compiles takeon.wasm once

const game = createRoverGame({
  canvas: myCanvasElement,
  body: getBody('moon')!,
  spec: { ...defaultSpec(), id: 'r1' },
  // resume: savedMissionState,   // to continue a mission
});
game.resize(width, height, devicePixelRatio);
game.start();
```

Built-in controls (attached to the canvas): arrows/WASD drive, E/Space mine,
P photo, X scan, drag pans, wheel/pinch zooms, tap = tap-to-drive. Pass
`controls: false` to drive everything through the API instead:
`game.move(dir)`, `game.mine()`, `game.photo()`, `game.scan()`,
`game.build(type)`, `game.craft(id)`, `game.placeBlock()`, `game.repair()`,
`game.deposit()`, `game.launchCargo()`, `game.upgradeMobility()` and `game.upgradeArm()` (core commands too: the hold
is charged in Go),
`game.upgradeStructure(id)` (fits the next lander module),
`game.walkTo(x, y)`, `game.orderMine(x, y)`, `game.rotateView()`,
`game.save()`.

Buildable structures include `solar-array`, `beacon`, `drill-rig`, `cache`,
`refinery`, `habitat-frame`, `launch-pad`, `generator` and `pylon`; a powered
`habitat-frame` finishes into a `habitat` on its own (not placed directly).

## 2. Inside PixiJS (Landnam)

`@takeon/pixi` renders the mission into a texture on your stage, so TakeOn can
live inside a Pixi scene (a building interior, a minigame window, a tab):

```ts
import * as PIXI from 'pixi.js';
import { mountRoverGame, preloadCore } from '@takeon/pixi';

await preloadCore();   // once, before the first mount

const mounted = mountRoverGame({
  pixi: PIXI, stage: app.stage, ticker: app.ticker, view: app.canvas,
  width: 800, height: 600, x: 40, y: 60,
  body: getBody('ceres')!, spec: rover,
});
mounted.start();
```

Works against pixi v7 and v8 (structural typing; no hard dependency). `view`
is optional — omit it and drive the game purely through the API (e.g. from
your own Pixi UI buttons).

`mountRoverGame` touches only a tiny structural slice of Pixi —
`Texture.from(canvas)`, `new Sprite(texture)` with mutable `x/y/width/height`,
`stage.addChild/removeChild`, and `ticker.add/remove`. `mounted.start()`
attaches its presentation callback and starts the game; `pause()` / `stop()`
stop the simulation and remove that callback completely. While active, canvas
uploads default to 30 fps (configurable with `presentationFps`) while the
simulation remains fixed at 10 Hz. It handles v7 `texture.update()`, v8
`texture.source.update()` and `baseTexture.update()`. Because that's the whole
contract, the mount is verifiable with a **mock** Pixi namespace — no WebGL
needed.

Returned handle: `{ game, sprite, resize(w, h), start(), pause(), resume(), stop(), isRunning(), destroy() }`.

### Survey scene

The field survey is a framed slice of the same engine: a 60° three-quarter camera that follows the rover, no ambient creatures or grass, and a scanner parked beside the nearest crystal spire. Hosts embed that scene instead of assembling it themselves.

React (Landnam web):

```tsx
import { TakeOnSurvey } from '@takeon/ui';

<TakeOnSurvey onHub={() => router.push('/hub')} />;
```

The stock chrome is a bottom-left d-pad (touch, plus WASD/arrows), one large SCAN button, and SCAN / HUB / LASER as small pills. Replace `SurveyScreen` through `TakeOnUIProvider` if the host draws its own controls.

Canvas, or Pixi for native:

```ts
import { createSurveyScene } from '@takeon/engine';
import { mountSurveyScene } from '@takeon/pixi';

const scene = createSurveyScene({ canvas, onHub: openHub });
scene.start();
scene.move(3);          // screen-up
scene.scan();
scene.snapshot();       // clock, fuel, formationInRange

const mounted = mountSurveyScene({
  pixi: PIXI, stage: app.stage, ticker: app.ticker, view: app.canvas,
  width: 402, height: 874, onHub: openHub,
});
mounted.start();
```

`mountSurveyScene` returns the rover mount plus `move`, `scan`, `laser`, `hub` and `snapshot`. Pass `body` / `spec` to survey a world other than Europa.

## 3. Inside a React app (`@takeon/ui`)

```tsx
import { TakeOnMission } from '@takeon/ui';
import '@takeon/ui/styles.css';

<TakeOnMission
  body={getBody('mars')!}
  spec={playerRover}
  sync={myAdapter}
  ui={{ components: { ActionBar: MyActionBar }, theme: { accent: '#ff8a3d' } }}
  onEnd={({ credits }) => award(credits)}
/>;
```

`MissionProvider` owns the engine loop, HUD state, toasts and persistence;
every HUD component is resolved through a registry, so a host game can replace,
wrap, restyle or extend any of them — or drop the stock HUD entirely and build
its own from `useMission()`. Full guide: [UI.md](UI.md).

### One HUD per vehicle

Every chassis class has its own HUD profile: a Scout, a Field Lab and a Hauler
show different console keys, different gauges and their own accent colour, on
one shared layout. The profile is `hud.vehicle` in `useMission()`, and
`vehicleHud(spec)` / `listVehicleHudProfiles()` return the same data outside
React. `ActionBar` reads `console` and `tray`; `HudBar` reads `name`, `tag`,
`accent` and `meters`. A custom chassis falls back to the Scout profile until
the host registers its own.

### Ground friction and zoom

Every material has a bulk density. The tile the rover enters sets its move
cost: `friction = clamp(0.72 + density/6500, 0.8, 1.45)`, so fine dust rolls
(×0.92) and titanium ore drags (×1.41). Read it without the core through
`surfaceFriction(world, x, y)`; the tile menu shows it as a grip factor and an
energy-per-tile figure.

The iso view is one continuous zoom on one tile coordinate system: orbit below
0.55, atmosphere from 0.55 to 1.6, surface above. `camera.zoomTo(z)` eases to a
level, wheel and pinch set the target, and `-`/`+` step it. At orbit zoom the
body is drawn as one disc with the landing site, rover and anomalies at their
true tiles, so a tile keeps its place from orbit down to the ground.

### Landing and unpacking

`MissionProvider` starts a new mission with the lander parked two tiles from
the rover and plays an unpack: the rover rests packed on the deck, rolls out
folded, and unfolds on its own tile. It is presentation only —
`startRoverDeploy(from, to)`, `updateRoverDeploy(dt)` and `roverDeployState()`
are exported for a host that wants its own trigger, and the simulation rover is
on its tile from the first tick either way.

Custom destinations authored in the editor (or fetched from your backend) are
published with `registerBody(def)`; `getBody`/`listBodies` then resolve them
everywhere, including in the launch screen and in saved missions.

## Events

`game.events.on(name, handler)` — the full host-integration surface:

| Event | Payload | Fires when |
|---|---|---|
| `tick` | `{time, daylight}` | every sim tick (10 Hz) |
| `moved` | `{pos, energyUsed}` | a tile move starts |
| `blocked` | `{reason: 'cliff'\|'battery'\|'edge'\|'busy'}` | a move is refused |
| `miningStarted` / `mined` | `{pos, resource, amount}` | mining begins / completes |
| `cargoFull` | `{}` | yield didn't fit |
| `photo` | `{photo, dataUrl}` | photo taken (dataUrl is a JPEG) |
| `scan` | `{found, energyUsed}` | scanner sweep |
| `anomalyDocumented` | `{anomaly}` | first photo of an anomaly — a discovery |
| `built` / `buildFailed` | `{structure}` / `{reason}` | construction |
| `crafted` / `craftFailed` | `{recipe, resource, amount}` / `{reason}` | refining |
| `blockPlaced` | `{pos}` | a stone block was placed |
| `cargoLaunched` / `launchFailed` | `{pos, manifest, total, auto}` / `{reason}` | a cargo rocket ships home (`auto` = a self-shipping pad) |
| `upgraded` / `upgradeFailed` | `{kind, level}` / `{reason}` | field mobility upgrade |
| `habitatComplete` | `{pos}` | a habitat frame finished building |
| `weather` / `meteorImpact` | `{type, phase, intensity}` / `{pos, distance}` | environment events |
| `damaged` / `repaired` | `{amount, reason}` / `{amount}` | durability changes |
| `batteryEmpty` | `{}` | an action failed for lack of charge |
| `roverLost` | `{reason}` | mission over: dead battery with no recharge, or chassis destroyed |
| `stateChanged` | `{}` | banked yield / structure change worth re-persisting |

## Audio

`RoverGame` owns a synthesised `GameAudio` (no asset files — every sound is
generated at runtime). It stays silent until `game.audio.unlock()` is called
**from a user gesture** (browser autoplay policy); after that a per-body
ambient bed and event SFX play automatically.

```ts
hostCanvas.addEventListener('pointerdown', () => game.audio.unlock(), { once: true });
muteButton.onclick = () => game.audio.toggle();   // also setEnabled / setVolume
createRoverGame({ /* … */, audio: false });        // opt out entirely
```

With no Web Audio (SSR/tests) every audio call is a silent no-op.

## Objectives: the module contract

For an objective-driven loop without touching the deep sim, the engine ships a
small, pure, offline-first world model a host can persist and render:

```ts
import {
  createWorldState, explore, returnToBase, resetWorld,
  deriveMissionProgress, serializeWorldState, parseWorldState,
} from '@takeon/engine';

let world = parseWorldState(localStorage.getItem('takeon.world.v2')); // v1-safe, never throws
world = explore(world, { x: 3, y: 1 }, { data: 4, samples: 1 });      // yield is held in the field
world = returnToBase(world);                                          // banks held → counts

const p = deriveMissionProgress(world); // { name, objectives:[{label,current,target,complete}], complete }
localStorage.setItem('takeon.world.v2', serializeWorldState(world));
```

`deriveMissionProgress` is the single source of truth for a progress UI. The
bundled demo mission is *Field Survey* (survey 3 sites, bank 8 data, bank 3
samples); pass your own `TakeonMission` to `createWorldState`. All functions
are pure — trivially unit-testable.

## Persistence: bring your own database

The UI talks to a small `SyncAdapter` interface (profiles, rovers, missions,
photos, discoveries, credits). Two implementations ship:

- `LocalSync` — localStorage; zero setup.
- `PocketBaseSync` — the `pocketbase/` spoke in this repo (hub-and-spoke JWT
  delegation, `/api/takeon/*` routes).

A host game embeds TakeOn against its own storage by implementing the
interface once:

```ts
import type { SyncAdapter } from '@takeon/engine';

class LandnamSync implements SyncAdapter { /* write to Landnam's PB */ }
```

Mission saves are compact: the world regenerates deterministically from
`(bodyId, seed)`, so `MissionState` carries only voxel `edits`, rover state,
structures, anomaly flags and photo metadata.

## Internal layering (and the finer package split)

A finer split of `@takeon/engine` (into world / entities / rover / sync
packages) has been evaluated against the measured import graph and **deferred**
— three of the four proposed boundaries straddle today's code:

```
util ← world ← net           world ← sim → parts        render → {sim, world}
                                    core → {sim, render, input, audio}
```

- `render → sim`: the renderer draws the *mission* (rover, structures,
  mining highlights, power links), not just terrain — a `@takeon/world`
  containing the renderer would depend on the rover sim, inverting the
  required direction.
- The generic "entities" verbs (build/craft/damage/repair) execute inside
  `Simulation` methods that read rover cargo/facing/durability; there is no
  rover-free verb layer to extract without rewriting the sim.
- `types.ts` is a single shared module used by every folder.

Only `net/sync.ts` (the would-be `@takeon/sync`) nearly cleaves. What *is*
enforced now: `test/layering.test.ts` pins the folder-level dependency matrix
(acyclic, checked in CI), so the graph can't degrade and a future split stays
mechanical once the straddles above are untangled. Consumers who want a slice
of the engine can rely on ESM tree-shaking — the full playable demo bundles to
~87 KB minified.

## Extending content

- **Bodies**: any `BodyDef` renders and simulates — add rows to
  `takeon_bodies` (or pass your own array); gravity/solarFlux/dayLength/
  deltaV/terrain knobs are all data.
- **Parts**: same for `PartDef` via `takeon_parts`; `computeStats` is pure
  data-driven maths.
- **Balance constants** (`RESOURCE_VALUE`, `DISCOVERY_CREDITS`,
  `STARTING_CREDITS`, `PHOTO_CREDITS_PER_QUALITY`) are exported from the engine
  and mirrored in `pocketbase/routes.go` — change both together. A parity test
  (`economy-parity.test.ts`) reads the Go source and fails CI if they drift.
