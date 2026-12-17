# Scene kit (`@takeon/engine`)

The scene kit gives authored scenes a first-party TakeOn component vocabulary.
Host scene files own structure and placement; TakeOn components own behaviour
and state. The kit is pure TypeScript, DOM-free and framework-neutral, and every
state object is plain data that can be snapshotted, persisted or moved across a
worker boundary.

## Declaring a scene

A scene is an object list with slots. Frames resolve the same way as Landnám's
scene graph: explicit `rect`, then named `slot`, then parent frame, then the
safe area. Without `width` / `height`, frames stay normalized `0..1`.

```ts
const doc: SceneDocumentSpec = {
  id: 'hub',
  slots: { primaryAction: { x: 0.62, y: 0.82, w: 0.36, h: 0.14, layer: 'controls' } },
  objects: [
    { id: 'world', kind: 'world', components: ['BaseWorldSimulation', 'BaseCamera'] },
    { id: 'sites', kind: 'collection', components: ['BuildSiteInteraction'] },
    { id: 'sky', kind: 'layer', components: ['SkyCalendar'] },
    { id: 'action', kind: 'button', slot: 'primaryAction', components: ['Clickable'], label: 'Launch' },
  ],
};

const runtime = createSceneRuntime(doc, { width: 390, height: 844 });
```

Per-object component configuration lives in `object.config` (one flat object, or
keyed by component name; keyed config for one component is not passed to its
siblings). Per-runtime overrides go in
`createSceneRuntime(doc, { config: { objectId: { ComponentName: {...} } } })`.

`compileAuthoredScene(doc)` turns an authored scene (with object `mechanics`)
into a component-complete document: existing `components` stay, and every
mechanic not yet covered gets its default TakeOn component(s) attached once to
the first object declaring that mechanic. Defaults are in
`DEFAULT_COMPONENTS_BY_MECHANIC` and can be overridden per call (`defaults`,
`ensure`). `sceneMechanics(doc)` lists the mechanics declared by the scene.

## Runtime API

| Method | Purpose |
|---|---|
| `get(objectId, name)` / `state(objectId, name)` | Read a component instance or its state |
| `find(name)` | First component with this name in the scene |
| `invoke(objectId, name, command, payload)` | Send a command to a component |
| `update(dt)` | Advance the scene clock and every component by `dt` seconds |
| `click(x, y)` | Click in normalized coordinates: deepest enabled `Clickable` receives it, then other components on that object receive `click`. A disabled `MissionLaunchAction` on the object blocks the hit target. |
| `snapshot()` | Plain-data snapshot of frames and every component state |
| `objectsWith(name)` | Objects carrying a component |
| `resolveSceneObjects(doc, w, h, insets)` | Pure frame resolution |
| `validateSceneDocument(doc)` | Check ids, parents, slots and component names |

Registry helpers: `registerSceneComponent`, `unregisterSceneComponent`,
`getSceneComponent`, `listSceneComponents`, `sceneComponentNames`,
`componentsForMechanic`, `BUILTIN_SCENE_COMPONENTS`,
`registerBuiltinSceneComponents`.

36 built-in components are registered. They are headless state/behaviour
components; `FieldScene` and `FlightScene` wrap the real renderers (below),
and the host renders objects, panels and buttons.

## Built-in components

### Base and construction

| Component | State and verbs |
|---|---|
| `BaseWorldSimulation` | Clock, day, daylight and fixed-site facilities. `build`, `upgrade`, `demolish`, `setTime`, `facility` |
| `BaseCamera` | Portrait/landscape projection with pan, zoom and world/screen round trip. `project`, `unproject`, `pan`, `focus`, `zoomBy`, `setViewport` |
| `BuildSiteInteraction` | Fixed sites wired to `BaseWorldSimulation`. `select`, `canBuild`, `build`, `upgrade`, `demolish` |
| `Clickable` | Rect hit target with `contains`, `click`, `setEnabled`, `setLabel` |

### Rocket assembly and launchpad

| Component | State and verbs |
|---|---|
| `StagedRocket` | Loadout slots and part catalog; `stats()` gives capacity, range and laser; `install`, `uninstall`, `next`, `setFuel`, `blockers` |
| `LaunchpadState` | `empty → assembling → staged → ready → launching → cooldown`; `assemble`, `stage`, `ready`, `launch`, `finishLaunch`, `reset` |
| `LaunchTowerAnimation` | Arm, trolley and beacon driven by the launchpad phase |
| `LaunchStandState` | `lowered | raised | clamped | released`, synced to the launchpad |
| `LaunchSequence` | `countdown → ignition → liftoff → ascent → orbit`; finishes the launchpad on orbit |
| `MissionSelector` | Mission list, locked checks and selection; mirrors `MissionBoard` when a board exists |
| `LaunchpadStatus` | Read-only status panel: mission, rocket stats and blockers |
| `MissionLaunchControl` | Launch gate using the selected mission; `canLaunch`, `prepare`, `launch`, `reset` |
| `MissionLaunchAction` | Button state and click wiring to `MissionLaunchControl` |

### Missions, travel and delivery

| Component | State and verbs |
|---|---|
| `MissionBoard` | Definitions, completed count, unlock/eligibility, `select`, `complete`, `refresh` |
| `MissionPlanner` | Mission, target, zone, launchpad; `chooseMission`, `setTarget`, `setZone`, `validate`, `begin` (configures `MissionRun`) |
| `MissionRun` | Stage timeline, cargo, delivered cargo and objective progress; `load`, `unload`, `advance`, `objective`, `configure` |
| `MissionDebrief` | Exactly-once settlement of credits, XP, cargo value and result; `settle` is idempotent |
| `MissionHistory` | Append-only, idempotent ledger; `record`, `list`, `get`, `count`, `restore` |
| `FlightProgress` | Persisted departure/arrival clock mapped to flight phases; `depart`, `sync`, `setProgress`, `remaining` |
| `LandingSequence` | Timestamp descent or redocking with pause, resume and completion |
| `Delivery` | Timed destination unloading, return leg and exactly-once settlement |
| `HomeDelivery` | Client/exchange/silo allocation with silo capacity and overflow, settled once |
| `LaserMining` | Laser charges, recharge, range, cargo hold; `fire`, `reload`, `unload` |
| `TimedCapture` | Active window, timed scan progress and capture tally; `sync`, `scan`, `capture`, `reset` |

### Systems

| Component | Mechanic | State and verbs |
|---|---|---|
| `EconomyMarket` | `economy` | Credits, prices, quotes, sales and purchases |
| `ProgressionTrack` | `progression` | XP, level and unlocks; `award`, `unlock`, `progress` |
| `TrainingCoach` | `training` | Optional steps; `complete`, `skip`, `progress` |
| `InstrumentFeed` | `instruments` | Survey scan feed; `record`, `select`, `active`, `latest` |
| `TessReview` | `tess` | Classification subjects, verdicts and completion |
| `AsteroidReview` | `asteroid-review` | Asteroid candidate review |
| `SaturnReview` | `saturn-review` | Saturn storm annotation review |
| `PersistenceOutbox` | `persistence` | Save value and durable outbox; `save`, `load`, `enqueue`, `flush`, `restore` |
| `ResearchLedger` | `community-research` | Idempotent contribution history and summary |
| `SkyCalendar` | `sky-events` | Visible events, catches and fragment ledger |
| `FieldScene` | `world`, `laser-mining` | Real `FieldTerrain` + `FieldVehicle` wrapper; `drive`, `stop`, `follow`, `teleport`, `reset`, `status` |
| `FlightScene` | `flight`, `landing` | Real Go-backed `FlightSim` wrapper; `steer`, `boost`, `mark`, `setProgress`, `save`, `dispose`, `status` |

## Wiring status

The scene kit is a first-party component layer, not a replacement for the host
UI. Landnám's web screens are not rewired to mount it in this change; their
16 authored scenes compile against it via `compileAuthoredScene`, and the
host adapter still has to attach renders and mount the runtime. The existing
TakeOn React shells (`TakeOnMission`, `TakeOnSurvey`, `TakeOnFlight`, mission
HUD, `FieldHud`) cover the mission, survey, flight and field screens only.
Review screens and market pricing are baseline state/commands that a host can
extend or wrap.

## Related TakeOn scene modules

- `@takeon/base-scene` — procedural Earth base canvas, shared world anchors and
  facility layout (`drawBaseScene`, `layoutBaseFacilities`).
- `@takeon/engine` `field/` — continuous field terrain, rover, planner, orbit
  laser mining and WebGL renderer (`mountFieldScene`); `FieldScene` exposes
  terrain + rover to the scene runtime.
- `@takeon/engine` `flight/` — Go-backed flight rules and `createFlightScene`,
  plus body rasters and craft looks; `FlightScene` exposes `FlightSim` to the
  scene runtime; `@takeon/ui` exports `TakeOnFlight` and `FieldHud`.
- `@takeon/ui` — `TakeOnMission`, `TakeOnSurvey`, `TakeOnFlight`, mission HUD
  and field HUD components; every UI component remains replaceable.

For the Landnám-specific mapping, see
[LANDNAM_COMPONENTS.md](LANDNAM_COMPONENTS.md).
