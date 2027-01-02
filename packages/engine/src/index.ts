/**
 * @takeon/engine — isometric voxel rover game engine.
 *
 * Standalone usage:
 *   const game = createRoverGame({ canvas, body: getBody('mars')!, spec });
 *   game.resize(800, 600, devicePixelRatio);
 *   game.start();
 *
 * Embedding into PixiJS (Landnam etc.): see @takeon/pixi.
 */

export * from './types.js';
export { EventBus } from './util/events.js';
export { RoverGame, createRoverGame, type RoverGameOptions, type RoverOrder } from './core/game.js';
export { RUNTIME_VERSION, createHostRuntime, type HostInbound, type HostOutbound, type HostRuntime, type HostRuntimeOptions, type RuntimeClock, type RuntimeGame } from './core/host.js';
export { mount as mountRuntime, findBridge, RuntimeConfigError, type RuntimeConfig, type BridgeSend } from './runtime/mount.js';
export {
  PROTOCOL_VERSION,
  applyCommand,
  parseCommand,
  handleCommandMessage,
  streamEvents,
  type TakeOnCommand,
  type TakeOnCommandType,
  type CommandTarget,
  type CommandResult,
  type CommandMessage,
  type CommandReply,
  type EventMessage,
  type StreamEventsOptions,
} from './core/protocol.js';
export { GameAudio, type GameAudioOptions } from './audio/audio.js';

export {
  Simulation,
  TICK_RATE,
  TICK_DT,
  DRIVE_SPEED_MULTIPLIER,
  DIRS,
  type SimOptions,
} from './sim/simulation.js';
export {
  STRUCTURES,
  registerStructure,
  unregisterStructure,
  listStructures,
  SOLAR_ARRAY_RANGE,
  LAUNCH_COOLDOWN,
  MAX_MOBILITY_UPGRADE,
  MOBILITY_UPGRADE_COST,
  nextMobilityUpgradeCost,
  POWER_RANGE,
  AUTO_LAUNCH_THRESHOLD,
  HABITAT_SERVICE_RANGE,
} from './sim/structures.js';
export { RECIPES, getRecipe } from './sim/recipes.js';
export { WEATHER_INFO } from './sim/weather.js';

export { VoxelWorld } from './world/world.js';
export {
  bodyFrame,
  resizeFrame,
  tileToPoint,
  pointToTile,
  pointToTileIndex,
  pointOffset,
  pointToCoord,
  coordToPoint,
  tileToCoord,
  coordToTile,
  distanceKm,
  wrapLongitude,
  clampLatitude,
  createSceneWindow,
  windowContains,
  bodyToWindow,
  windowToBody,
  DEFAULT_TILE_KM,
  DEFAULT_BODY_RADIUS_KM,
  type BodyFrame,
  type BodyFrameOptions,
  type BodyPoint,
  type BodyCoord,
  type SceneWindow,
  type SceneWindowOptions,
  type ScenePerspective,
} from './world/frame.js';
export {
  worldToSurfaceView,
  surfaceViewToWorld,
  surfaceHeightAtView,
  smoothedSurfaceCorners,
  type SurfaceRotation,
} from './world/surface-view.js';
export {
  registerWorldLayer,
  unregisterWorldLayer,
  listWorldLayerIds,
  type LayerGenerator,
} from './world/layers.js';
export { generateTerrain, findLandingSite, skinBiome } from './world/terrain.js';
export {
  CHUNK_SIZE,
  registerBiome,
  unregisterBiome,
  getBiome,
  listBiomes,
  chunkCoords,
  chunkBiome,
  biomeAt,
  pickBiomeMaterial,
  type Biome,
} from './world/biomes.js';
export { generateAnomalies } from './world/anomalies.js';
export {
  MATERIALS,
  RESOURCE_NAMES,
  registerMaterial,
  unregisterMaterial,
  listMaterials,
  registerResource,
} from './world/materials.js';
export { BODIES } from './world/bodies.js';
export {
  registerBodyKind,
  unregisterBodyKind,
  getBodyKind,
  listBodyKinds,
  bodyKindChain,
  resolveBodyKind,
  allowedBiomesForKind,
  type BodyKind,
  type BodyKindDefaults,
} from './world/kinds.js';
export {
  getBody,
  listBodies,
  registerBody,
  registerBodies,
  unregisterBody,
  clearRegisteredBodies,
  isRegisteredBody,
  registeredBodies,
} from './world/registry.js';

// Authoring: measure a world, and build/validate destinations from a tool.
export {
  heightField,
  slopeField,
  reachableMask,
  crossSection,
  analyzeTerrain,
  type TerrainAnalysis,
  type AnalyzeTerrainOptions,
} from './world/analysis.js';
export {
  createBodyDraft,
  cloneBody,
  forkBody,
  instantiateBody,
  validateBody,
  builtinBodyIds,
  parseBodyJson,
  bodyToJson,
  bodyToTypeScript,
  getBodyField,
  setBodyField,
  BODY_FIELDS,
  BODY_FIELD_GROUPS,
  BODY_TYPES,
  WEATHER_TYPES,
  MIN_BODY_SIZE,
  MAX_BODY_SIZE,
  MAX_BODY_HEIGHT,
  type BodyField,
  type BodyFieldKind,
  type BodyFieldGroup,
  type BodyValidation,
} from './world/authoring.js';

export { PARTS, getPart } from './parts/catalog.js';
export { computeStats, canReach, defaultSpec } from './parts/assembly.js';

export { IsoRenderer } from './render/renderer.js';
export {
  IsoTerrainLayer,
  ISO_TERRAIN_CHUNK_SIZE,
  type TerrainColumnPainter,
  type TerrainProjector,
} from './render/iso-terrain-layer.js';
export {
  makeProjection,
  orbitProjection,
  topDownProjection,
  obliqueProjection,
  sideScrollProjection,
  perspectiveProjection,
  projectObjects,
  toPixels,
  type Projection,
  type ProjectionOptions,
  type ProjectedPoint,
  type ProjectedObject,
  type ProjectObjectsOptions,
  type FrameObject,
} from './render/projections.js';
export { FlatRenderer, FLAT_TILE } from './render/flat.js';
export { rasterizeFlatTerrain, type FlatTerrainPixels } from './render/flat-terrain.js';
export {
  crossSectionImage,
  renderCrossSection,
  type CrossSectionImage,
  type CrossSectionPaintOptions,
} from './render/cross-section.js';
export { type SceneView, type ViewRotation } from './render/view.js';
export {
  registerFlatPainter,
  getFlatPainter,
  listFlatPainterKinds,
  type FlatPainter,
  type FlatPaintContext,
} from './render/flat-painters.js';
export {
  drawRover,
  registerRoverPart,
  unregisterRoverPart,
  listRoverParts,
  roverPaintContext,
  ROVER_SCALE,
  type RoverPart,
  type RoverPaintContext,
} from './render/rover.js';
export { explorationRoverPart, type ExplorationRoverOptions } from './render/exploration-rover.js';
export {
  LANDER_LEVELS,
  registerLanderKit,
  unregisterLanderKit,
  getLanderKit,
  listLanderKits,
  landerLevel,
  landerDeploy,
  landerModules,
  moduleLevel,
  nextLanderTier,
  landerProgressFor,
  landerSettled,
  type LanderKit,
  type LanderTier,
  type LanderModuleId,
} from './world/lander-kits.js';
export {
  drawLander,
  drawLanderGlyph,
  clearLanderSheets,
  clearLanderKitSheets,
  LANDER_SCALE,
} from './render/lander-rig.js';
export {
  SpriteSheet,
  createCanvas,
  type CellPainter,
  type SheetBounds,
  type SheetCanvas,
} from './render/sheet.js';
export {
  ROVER_DENSITY,
  ROVER_GROUND_Y,
  ROVER_RIG,
  WHEEL_FRAMES,
  clearRoverSheets,
  proj as roverProj,
  drawBox as drawRoverBox,
  hullSheet,
  wheelSheet,
  bogieSheet,
  solarSheet,
  rtgSheet,
  dishSheet,
  mastSheet,
  drawArm,
  ARM_TOOLS,
  setArmPose,
  getArmPose,
  setArmTool,
  getArmTool,
  type ArmTool,
  type ArmPose,
  crateSheet,
  chargeSheet,
  scannerSheet,
  damageSheet,
  beaconSheet,
  tracksSheet,
  topSheet,
  type Box as RoverBox,
  type Point as RoverPoint,
} from './render/rover-rig.js';

// Scene model: the renderer-agnostic description of a frame.
export { buildScene, type BuildSceneOptions } from './scene/build.js';
export { createSceneSnapshot, snapshotScene, type SceneSnapshotInput } from './scene/snapshot.js';
export type { SceneSource } from './scene/source.js';
export {
  entitiesOfKind,
  type Scene,
  type SceneEntity,
  type SceneEntitySnapshot,
  type SceneEntityKind,
  type SceneSnapshot,
  type ViewKind,
} from './scene/types.js';
export { registerDem, getDem, sampleDem, type DemPatch } from './world/dem/index.js';
export { Camera } from './render/camera.js';
export { TILE_W, TILE_H, TILE_Z, CAMERA_ELEVATION_DEG, DEFAULT_CAMERA_ELEVATION_DEG, setCameraElevation, project } from './render/sprites.js';
export { Controls, type ControlCallbacks } from './input/controls.js';

export {
  type SyncAdapter,
  type TakeonProfile,
  type MissionSummary,
  type PocketBaseSyncOptions,
  LocalSync,
  PocketBaseSync,
  missionCredits,
  RESOURCE_VALUE,
  registerResourceValue,
  DISCOVERY_CREDITS,
  PHOTO_CREDITS_PER_QUALITY,
  STARTING_CREDITS,
} from './net/sync.js';

export { mulberry32, hash2, hash3, makeId } from './util/rng.js';
export {
  valueNoise2,
  fbm2,
  perlin2,
  simplex2,
  worley2,
  poissonDisk,
  scatterPoints,
  blueNoiseMask,
  blueNoise2,
  clearBlueNoiseCache,
  makeNoise,
  fractal2,
  describeNoise,
  DEFAULT_NOISE,
  NOISE_TYPES,
  FRACTAL_KINDS,
  type NoiseConfig,
  type NoiseType,
  type FractalKind,
  type WorleyMode,
} from './util/noise/index.js';

// Framework-agnostic objective/mission module contract (offline-first).
export {
  TAKEON_SCHEMA_VERSION,
  TAKEON_WORLD_KEY,
  type TakeonObjectiveKind,
  type TakeonObjective,
  type TakeonMission,
  type TakeonWorldState,
  type TakeonObjectiveProgress,
  type TakeonMissionProgress,
} from './module/types.js';
export {
  tileKey,
  createDemoMission,
  createWorldState,
  type TakeonGain,
  explore,
  returnToBase,
  resetWorld,
  deriveMissionProgress,
  serializeWorldState,
  parseWorldState,
} from './module/state.js';

export {
  preloadCore,
  isCoreReady,
  coreWasmUrl,
  coreCapabilities,
  type PreloadCoreOptions,
} from './go/sync.js';

export {
  SURVEY_ZOOM,
  SURVEY_CHROME,
  surveySpec,
  defaultSurveyBody,
  formatSurveyClock,
  surveySnapshot,
  formationStand,
  applySurveyFraming,
  createSurveyScene,
  type SurveyFormation,
  type SurveySnapshot,
  type SurveyFramingOptions,
  type SurveySceneOptions,
  type SurveySceneHandle,
} from './survey/scene.js';

// Minimal scenes (KES-530): read-only dioramas (deposit, outpost, launch) for hosts like Landnam Minimal.
export {
  MINIMAL_ZOOM,
  MINIMAL_ELEVATION,
  MINIMAL_ROVER_SCALE,
  findMinimalDeposit,
  outpostProps,
  createMinimalScene,
  type MinimalSceneKind,
  type MinimalDeposit,
  type MinimalSceneOptions,
  type MinimalSceneHandle,
} from './minimal/scene.js';

// Field: continuous top-down terrain and rover for mobile scenes (KES-541).
export * from './field/index.js';

export { explorationRoverPart, type ExplorationRoverOptions } from './render/exploration-rover.js';

export {
  FlightSim,
  type FlightPhase,
  type FlightSite,
  type FlightConfig,
  type FlightObject,
  type FlightEvent,
  type FlightState,
  type FlightDraw,
  type FlightShape,
  type FlightStop,
  type FlightHUD,
  flightHud,
  flightTouchSteer,
} from './flight/sim.js';
export {
  FLIGHT_LOOKS,
  flightLookForBody,
  bodyTexture,
  BodyRaster,
  type FlightBodyKind,
  type FlightBodyLook,
  type BodyTexture,
  type BodyRasterOptions,
} from './flight/look.js';
export {
  defaultCraftLook,
  type CraftSection,
  type FlightCraftLook,
  type FlightCamera,
} from './flight/craft.js';
export { FlightView, CORRIDOR, CRAFT_DEPTH, type FlightViewOptions } from './flight/view.js';
export {
  flightSnapshot,
  createFlightScene,
  type FlightSnapshot,
  type FlightSceneOptions,
  type FlightSceneHandle,
} from './flight/scene.js';

// Scene kit: TakeOn components for authored scenes, missions and mechanics.
export * from './scene-kit/index.js';
