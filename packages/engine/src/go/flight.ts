import type { GoConstructor, LoadGoCoreOptions } from './index.js';
import type { FlightCoreTransport } from './flight-call.js';

type FlightGlobals = typeof globalThis & {
  Go?: GoConstructor;
  takeonFlightCore?: FlightCoreTransport;
};

let loadingFlight: Promise<void> | undefined;

/** Load the compact Go flight runtime once; it is separate from the rover core. */
export function loadGoFlight(options: LoadGoCoreOptions = {}): Promise<void> {
  if (!loadingFlight) {
    loadingFlight = (async () => {
      const globals = globalThis as FlightGlobals;
      const shim = options.wasmExecURL ?? new URL('./wasm_exec.js', import.meta.url);
      await import(/* @vite-ignore */ String(shim));
      if (!globals.Go) throw new Error('takeon-flight: WASM shim did not install Go');
      const go = new globals.Go();
      const bytes =
        options.wasmBytes ??
        (await (async () => {
          const response = await fetch(options.wasmURL ?? new URL('./flight.wasm', import.meta.url));
          if (!response.ok) throw new Error(`takeon-flight: WASM fetch failed (${response.status})`);
          return response.arrayBuffer();
        })());
      const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
      const previous = globals.takeonFlightCore;
      const running = go.run(instance);
      if (!globals.takeonFlightCore || globals.takeonFlightCore === previous) {
        await Promise.race([running, Promise.resolve()]);
        throw new Error('takeon-flight: Go did not install its bridge');
      }
      void running.catch((error: unknown) => console.error('takeon-flight runtime stopped', error));
    })().catch((error) => {
      loadingFlight = undefined;
      throw error;
    });
  }
  return loadingFlight;
}
