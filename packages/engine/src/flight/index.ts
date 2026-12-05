/** Flight-only entry point for hosts that do not need the rover renderer. */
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
} from './sim.js';
export {
  FLIGHT_LOOKS,
  flightLookForBody,
  bodyTexture,
  BodyRaster,
  type FlightBodyKind,
  type FlightBodyLook,
  type BodyTexture,
  type BodyRasterOptions,
} from './look.js';
export {
  defaultCraftLook,
  type CraftSection,
  type FlightCraftLook,
  type FlightCamera,
} from './craft.js';
export {
  FlightView,
  CORRIDOR,
  CRAFT_DEPTH,
  type FlightViewOptions,
} from './view.js';
export {
  flightSnapshot,
  createFlightScene,
  type FlightSnapshot,
  type FlightSceneOptions,
  type FlightSceneHandle,
} from './scene.js';
export { createFlightSceneAsync } from './async.js';
