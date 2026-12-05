import { coreCapabilities } from '../go/sync.js';
import {
  FlightSim as CoreFlightSim,
  flightHud as coreFlightHud,
  flightTouchSteer as coreFlightTouchSteer,
  type FlightConfig,
  type FlightHUD,
  type FlightState,
} from './sim.js';
import {
  flightSnapshot as coreFlightSnapshot,
  createFlightScene as coreCreateFlightScene,
  type FlightSnapshot,
  type FlightSceneHandle,
  type FlightSceneOptions,
} from './scene.js';

/** Backwards-compatible synchronous flight APIs for the all-in-one entry. */
export class FlightSim extends CoreFlightSim {
  constructor(config: FlightConfig, options: { resume?: string } = {}) {
    coreCapabilities();
    super(config, options);
  }
}

export function flightHud(state: FlightState, sites = 0): FlightHUD {
  coreCapabilities();
  return coreFlightHud(state, sites);
}

export function flightTouchSteer(state: FlightState, tx: number, ty: number): [number, number] {
  coreCapabilities();
  return coreFlightTouchSteer(state, tx, ty);
}

export function flightSnapshot(state: FlightState, sites = 0): FlightSnapshot {
  coreCapabilities();
  return coreFlightSnapshot(state, sites);
}

export function createFlightScene(options: FlightSceneOptions): FlightSceneHandle {
  coreCapabilities();
  return coreCreateFlightScene(options);
}
