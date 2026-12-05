import { loadGoFlight } from '../go/flight.js';
import type { LoadGoCoreOptions } from '../go/index.js';
import { createFlightScene, type FlightSceneOptions, type FlightSceneHandle } from './scene.js';

/**
 * Load the Go runtime from its standalone WASM asset, then create a flight.
 * This keeps the Go binary out of the JavaScript chunk for flight-only hosts.
 */
export async function createFlightSceneAsync(
  options: FlightSceneOptions,
  runtime?: LoadGoCoreOptions,
): Promise<FlightSceneHandle> {
  await loadGoFlight(runtime);
  return createFlightScene(options);
}
