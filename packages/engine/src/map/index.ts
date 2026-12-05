/** Body catalogs and globe rendering for map and atlas consumers. */
export { BODIES } from '../world/bodies.js';
export {
  getBody,
  listBodies,
  registerBody,
  registerBodies,
  unregisterBody,
} from '../world/registry.js';
export type { BodyDef, MaterialDef } from '../types.js';
export {
  FLIGHT_LOOKS,
  flightLookForBody,
  bodyTexture,
  BodyRaster,
  type FlightBodyKind,
  type FlightBodyLook,
  type BodyTexture,
  type BodyRasterOptions,
} from '../flight/look.js';
