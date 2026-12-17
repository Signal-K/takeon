# Landnám × TakeOn component coverage

This is the gap matrix for the request that every Landnám mission, mechanic and
scene is built from TakeOn components first. It pairs Landnám's
`shared/engine/mechanics.json`, `shared/engine/authored-scenes.json` and
`shared/missions/authored-missions.json` with the TakeOn component that now
provides the default implementation.

Two layers cover the work:

- **Scene kit (`@takeon/engine` → `scene-kit`)** — a registry and runtime for
  authored scene objects. It resolves slots, rects and parents, instantiates
  TakeOn components, routes commands and clicks, advances time and snapshots
  plain state. `compileAuthoredScene` adds TakeOn component defaults for any
  mechanic the scene does not already cover. A host declares objects and
  TakeOn supplies behaviour.
- **Existing TakeOn renderers and packages** — base scene, field, flight and
  their React shells. These were on other TakeOn lines or branches and are now
  in the active line beside the scene kit. `FieldScene` and `FlightScene`
  scene-kit components wrap the real field renderer and Go flight simulation.

### Wiring status (read this first)

- The scene kit components are **headless state/behaviour**: they do not draw
  DOM or canvas pixels. `@takeon/base-scene`, `field/`, `flight/` and the
  `@takeon/ui` shells provide the shipped renderers for base, field, flight,
  mission and survey screens. Other scene-kit components need a host renderer.
- **Landnám's web screens are not rewired in this change.** The Landnám app
  still vendors its older TakeOn tarballs and does not import `scene-kit`.
  Every one of its 16 authored scenes compiles with TakeOn components through
  `compileAuthoredScene` (verified against the real scene objects in
  `packages/engine/test/fixtures/landnam-scenes.json`), but mounting the
  runtime in Landnám screens remains host integration work.
- Review verdict screens (`TessReview`, `AsteroidReview`, `SaturnReview`),
  `EconomyMarket` pricing and progression are baseline implementations. They
  cover the state and commands needed by the mechanics, not every visual or
  balance detail of the host UI; hosts can extend config or wrap them.

## What was missing and what was added

| Area | Gap on the active TakeOn line | Added |
|---|---|---|
| Earth base / hub / launchpad terrain | `@takeon/base-scene` only existed on `codex/kes-562-earth-base-assets`; base sim, camera, build sites and click regions had no TakeOn component | `packages/base-scene` added to the workspace; scene kit `BaseWorldSimulation`, `BaseCamera`, `BuildSiteInteraction`, `Clickable` |
| Surface field and rover | `field/` existed only on `main`; mining and rover scenes used Landnám custom code | `@takeon/engine` `field/` module (`FieldTerrain`, `FieldVehicle`, `FieldPlanner`, `FieldMiner`, `FieldOrbiter`, `FieldRenderer`, `mountFieldScene`, DEM patches) + `FieldHud` UI + scene kit `LaserMining` |
| Space flight and transit | Active line had no flight module or Go flight rules | `@takeon/engine` `flight/` module and Go `flight.go`/`flight_draw.go` (`FlightSim`, `createFlightScene`, `FlightView`, `BodyRaster`, `FlightCraftLook`) + `TakeOnFlight` UI + scene kit `FlightProgress` |
| Rocket assembly / launchpad | Active line had none of the nine named components | Scene kit `StagedRocket`, `LaunchpadState`, `LaunchTowerAnimation`, `LaunchStandState`, `LaunchSequence`, `MissionLaunchControl`, `MissionSelector`, `LaunchpadStatus`, `MissionLaunchAction` |
| Mission planning / lifecycle | Only the offline objective module and rover mission shell existed | Scene kit `MissionBoard`, `MissionPlanner`, `MissionRun`, `MissionDebrief`, `MissionHistory` |
| Landing and redocking | Lander art existed; no sequence component | Scene kit `LandingSequence` |
| Delivery and home settlement | None | Scene kit `Delivery`, `HomeDelivery` |
| Economy, progression, training, instruments | None | Scene kit `EconomyMarket`, `ProgressionTrack`, `TrainingCoach`, `InstrumentFeed` |
| TESS, asteroid and Saturn review | None | Scene kit `TessReview`, `AsteroidReview`, `SaturnReview` |
| Timed asteroid / comet captures | None | Scene kit `TimedCapture` (window, scan progress, capture tally) |
| Persistence, community research, sky events | None | Scene kit `PersistenceOutbox`, `ResearchLedger`, `SkyCalendar` |

`solar-preview` remains a separate package on its own branch; it is a host
planetary-preview loader, not a scene or mission component. Landing and body
cover scenes use `FlightProgress`, `LandingSequence`, `InstrumentFeed` and the
`BodyRaster` / body view exports; hosts can still add the solar package on top.

## Mechanics (19 of 19 covered)

| Mechanic | TakeOn component(s) | Module |
|---|---|---|
| `world` | `BaseWorldSimulation`, `BaseCamera`, `SkyCalendar`, `FieldScene` | scene kit, `packages/base-scene`, `packages/engine/src/field` |
| `construction` | `BuildSiteInteraction` (+ `BaseWorldSimulation`) | scene kit |
| `mission-planning` | `Clickable`, `MissionBoard`, `MissionPlanner`, `MissionRun`, `MissionDebrief`, `MissionHistory` | scene kit |
| `rocket-assembly` | `StagedRocket`, `LaunchpadState`, `LaunchTowerAnimation`, `LaunchStandState`, `LaunchSequence`, `MissionLaunchControl`, `MissionSelector`, `LaunchpadStatus`, `MissionLaunchAction` | scene kit |
| `flight` | `FlightProgress`, `FlightScene`; `FlightSim`, `createFlightScene`, `FlightView`, `TakeOnFlight` | scene kit, `packages/engine/src/flight`, `packages/ui` |
| `landing` | `LandingSequence`; `FlightProgress`; `drawLander` | scene kit, engine renderer |
| `laser-mining` | `LaserMining`, `TimedCapture`, `FieldScene`; `FieldMiner`, `FieldOrbiter`, `mountFieldScene` | scene kit, `packages/engine/src/field` |
| `delivery` | `Delivery`, `HomeDelivery`, `MissionRun` | scene kit |
| `economy` | `EconomyMarket` | scene kit |
| `progression` | `ProgressionTrack` | scene kit |
| `training` | `TrainingCoach` | scene kit |
| `instruments` | `InstrumentFeed` | scene kit |
| `tess` | `TessReview` | scene kit |
| `asteroid-review` | `AsteroidReview` | scene kit |
| `saturn-review` | `SaturnReview` | scene kit |
| `records` | `MissionHistory`, `ResearchLedger` | scene kit |
| `persistence` | `PersistenceOutbox` | scene kit |
| `community-research` | `ResearchLedger` | scene kit |
| `sky-events` | `SkyCalendar` | scene kit |

## Scenes (16 of 16 covered)

| Landnám scene | Type | TakeOn components |
|---|---|---|
| `hub` | base | `BaseWorldSimulation`, `BaseCamera`, `BuildSiteInteraction`, `Clickable`, `SkyCalendar`, `MissionBoard`, `drawBaseScene` |
| `rocket-pad` | base | All 13 named components above, plus `BaseWorldSimulation`, `BaseCamera`, `BuildSiteInteraction`, `MissionBoard`, `MissionPlanner`, `MissionRun` |
| `fab` | travel/build | `StagedRocket`, `MissionPlanner`, `MissionLaunchControl`, `MissionLaunchAction`, `LaunchpadStatus`, `MissionSelector` |
| `hangar` | build | `StagedRocket`, `EconomyMarket`, `Clickable` |
| `rocket-buy` | build | `StagedRocket`, `EconomyMarket`, `MissionSelector`, `Clickable` |
| `targets` | menu | `MissionPlanner`, `MissionBoard`, `LaunchpadStatus`, `Clickable` |
| `missions` | menu | `MissionBoard`, `MissionPlanner`, `Clickable` |
| `transit` | travel | `FlightProgress`, `MissionRun`, `Clickable`; `TakeOnFlight` / `createFlightScene` |
| `landing` | travel | `LandingSequence`, `FlightProgress`, `MissionRun`, `Clickable` |
| `mining` | field | `LaserMining`, `InstrumentFeed`, `MissionRun`, `Clickable`; `mountFieldScene` |
| `timed-asteroid` | menu/field | `MissionPlanner`, `InstrumentFeed`, `LaserMining`, `TimedCapture` |
| `timed-comet` | menu/field | `MissionPlanner`, `InstrumentFeed`, `LaserMining`, `TimedCapture` |
| `delivery` | travel | `Delivery`, `HomeDelivery`, `MissionRun`, `Clickable` |
| `debrief` | travel | `MissionDebrief`, `HomeDelivery`, `ProgressionTrack`, `PersistenceOutbox`, `MissionHistory` |
| `mission-history` | menu | `MissionHistory`, `ResearchLedger` |
| `surface-silo` | base | `HomeDelivery`, `Delivery`, `EconomyMarket`, `Clickable` |

## Missions

| Mission | Default TakeOn component chain |
|---|---|
| `lnm_m3_relay_bennu_vesta` — Belt Courier Run (transport, Bennu → Vesta) | `MissionBoard` → `MissionPlanner` → `StagedRocket` → `LaunchpadState` / `LaunchTowerAnimation` / `LaunchStandState` → `MissionLaunchControl` / `MissionLaunchAction` → `LaunchSequence` → `FlightProgress` + `FlightSim` → `LandingSequence` → `LaserMining` + `FieldMiner` → `MissionRun.advance('delivery')` → `Delivery` (unload + return leg) → `MissionDebrief.settle` (credits, XP) → `HomeDelivery.settle` (exactly once) → `ProgressionTrack` / `MissionHistory` |
| `freeops-self-directed-mining` — Mining trip (free ops) | `MissionBoard` (free-ops entry) → `MissionPlanner` → rocket assembly and launch components → `FlightProgress` + `FlightSim` → `LandingSequence` → `LaserMining` / `mountFieldScene` → `MissionRun` (stage `return`) → `MissionDebrief` → `HomeDelivery` → `MissionHistory` |

Generated client contracts, free-ops offers and transport jobs use the same
chain: a host passes its generated mission definitions to `MissionBoard` and
`MissionSelector`, and the rocket, flight, landing, mining, delivery, debrief
and record components handle the rest. `MissionSelector` and
`MissionLaunchControl` read the selected mission from `MissionBoard` when one
is in the scene, so unlock and eligibility checks stay consistent.

## Using it in a scene

```ts
import { compileAuthoredScene, createSceneRuntime, type SceneDocumentSpec } from '@takeon/engine';

const scene: SceneDocumentSpec = {
  id: 'rocket-pad',
  slots: { primaryAction: { x: 0.62, y: 0.82, w: 0.36, h: 0.14, layer: 'controls' } },
  objects: [
    { id: 'pad', kind: 'structure', components: ['LaunchpadState'], config: { startPhase: 'staged' } },
    { id: 'rocket', kind: 'vehicle', components: ['StagedRocket'] },
    { id: 'selector', kind: 'panel', components: ['MissionSelector'], config: { selectedId: 'free-mining' } },
    { id: 'status', kind: 'panel', components: ['LaunchpadStatus'] },
    { id: 'control', kind: 'object', components: ['MissionLaunchControl'] },
    { id: 'sequence', kind: 'object', components: ['LaunchSequence'] },
    { id: 'launch', kind: 'button', slot: 'primaryAction', components: ['Clickable', 'MissionLaunchAction'] },
  ],
};

// Or start from authored objects with mechanics and let TakeOn fill component defaults:
const compiled = compileAuthoredScene(scene);
const runtime = createSceneRuntime(compiled, { width: 390, height: 844 });
runtime.invoke('control', 'MissionLaunchControl', 'prepare');
runtime.click(0.8, 0.89); // Clickable → MissionLaunchAction
runtime.update(1 / 60);
```

## Verification and limits

- `packages/engine/test/scene-kit.test.ts` checks the registry, all 13 named
  Landnám components, all 19 mechanics, 16 synthetic scene compositions and
  all 16 real Landnám scene object lists (using
  `test/fixtures/landnam-scenes.json` + `compileAuthoredScene`).
- The fixture test uses the real scene geometry, object ids, kinds, mechanics
  and explicit components; it does not run Landnám's React screens.
- Base-scene has its own JS smoke check and no test script. `solar-preview` is
  not consolidated: it stays on its branch as a host planetary-preview loader.
- See [SCENE_KIT.md](SCENE_KIT.md) for the API and component reference.
