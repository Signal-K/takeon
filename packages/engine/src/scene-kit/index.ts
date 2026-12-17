import type { SceneComponentDefinition } from './types.js';
import { registerSceneComponent } from './runtime.js';
import { BaseCamera, BaseWorldSimulation, BuildSiteInteraction, Clickable } from './base.js';
import {
  LaunchSequence,
  LaunchStandState,
  LaunchTowerAnimation,
  LaunchpadState,
  LaunchpadStatus,
  MissionLaunchAction,
  MissionLaunchControl,
  MissionSelector,
  StagedRocket,
} from './rocket.js';
import {
  MissionBoard,
  MissionDebrief,
  MissionHistory,
  MissionPlanner,
  MissionRun,
} from './missions.js';
import { FlightProgress, LandingSequence } from './travel.js';
import { Delivery, HomeDelivery } from './delivery.js';
import { LaserMining, TimedCapture } from './field.js';
import { EconomyMarket, ProgressionTrack, TrainingCoach } from './economy.js';
import { AsteroidReview, InstrumentFeed, ResearchLedger, SaturnReview, TessReview } from './science.js';
import { PersistenceOutbox } from './persistence.js';
import { SkyCalendar } from './sky.js';
import { FieldScene, FlightScene } from './renderers.js';

export * from './types.js';
export * from './runtime.js';
export * from './base.js';
export * from './rocket.js';
export * from './mission-types.js';
export * from './missions.js';
export * from './travel.js';
export * from './delivery.js';
export * from './field.js';
export * from './economy.js';
export * from './science.js';
export * from './persistence.js';
export * from './sky.js';
export * from './authored.js';
export * from './renderers.js';

/** Every built-in component, in registration order. */
export const BUILTIN_SCENE_COMPONENTS: readonly SceneComponentDefinition[] = [
  BaseWorldSimulation,
  BaseCamera,
  BuildSiteInteraction,
  Clickable,
  StagedRocket,
  LaunchpadState,
  LaunchTowerAnimation,
  LaunchStandState,
  LaunchSequence,
  MissionSelector,
  LaunchpadStatus,
  MissionLaunchControl,
  MissionLaunchAction,
  MissionBoard,
  MissionPlanner,
  MissionRun,
  MissionDebrief,
  MissionHistory,
  FlightProgress,
  LandingSequence,
  Delivery,
  HomeDelivery,
  LaserMining,
  TimedCapture,
  EconomyMarket,
  ProgressionTrack,
  TrainingCoach,
  InstrumentFeed,
  TessReview,
  AsteroidReview,
  SaturnReview,
  PersistenceOutbox,
  ResearchLedger,
  SkyCalendar,
  FieldScene,
  FlightScene,
] as SceneComponentDefinition[];

/** Re-register the built-ins after `clearSceneComponents()` or in a fresh worker. */
export function registerBuiltinSceneComponents(): void {
  for (const definition of BUILTIN_SCENE_COMPONENTS) registerSceneComponent(definition);
}

registerBuiltinSceneComponents();
