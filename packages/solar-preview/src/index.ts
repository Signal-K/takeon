export type SolarTransport = (request: string) => string;

export interface SolarRuntimeOptions {
  /** Raw Go WASM bytes for Node, embedded hosts, or test harnesses. */
  wasmBytes?: BufferSource;
  /** URL of `solar.wasm`; browser hosts can serve this from their own origin. */
  wasmURL?: string | URL;
  /** URL of the `wasm_exec.js` shim built with the same Go toolchain. */
  wasmExecURL?: string | URL;
}

interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

type SolarGlobals = typeof globalThis & {
  Go?: new () => GoRuntime;
  takeonSolarCore?: SolarTransport;
};

let loading: Promise<SolarTransport> | undefined;

/**
 * Load the solar-only Go/WASM runtime once and return its JSON transport.
 * This package contains no rover engine, renderer, planetary imagery, or UI.
 */
export function loadSolarRuntime(options: SolarRuntimeOptions = {}): Promise<SolarTransport> {
  if (!loading) {
    loading = (async () => {
      const globals = globalThis as SolarGlobals;
      const shim = options.wasmExecURL ?? new URL('./wasm_exec.js', import.meta.url);
      if (typeof document !== 'undefined') {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement('script');
          script.src = String(shim);
          script.onload = () => resolve();
          script.onerror = () => { script.remove(); reject(new Error('takeon-solar: WASM shim failed to load')); };
          document.head.appendChild(script);
        });
      } else {
        await import(/* @vite-ignore webpackIgnore: true */ String(shim));
      }
      if (!globals.Go) throw new Error('takeon-solar: WASM shim did not install Go');
      const go = new globals.Go();
      const bytes = options.wasmBytes ?? await (async () => {
        const response = await fetch(options.wasmURL ?? new URL('./solar.wasm', import.meta.url));
        if (!response.ok) throw new Error(`takeon-solar: WASM fetch failed (${response.status})`);
        return response.arrayBuffer();
      })();
      const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
      const previous = globals.takeonSolarCore;
      const running = go.run(instance);
      const transport = globals.takeonSolarCore;
      if (!transport || transport === previous) {
        await Promise.race([running, Promise.resolve()]);
        throw new Error('takeon-solar: Go did not install its bridge');
      }
      void running.catch((error: unknown) => console.error('takeon-solar runtime stopped', error));
      return transport;
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}
