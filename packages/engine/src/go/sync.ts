// The Go core ships as a compiled asset, not as a base64 string in the JS
// bundle. `preloadCore()` fetches and compiles it once; every call after that
// is synchronous, so the rest of the engine keeps its existing API.
import { installGoShim } from './artifacts.js';
import type { CoreCapabilities, CoreTransport } from './index.js';

interface GoRuntime {
  readonly importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}
type GoConstructor = new () => GoRuntime;

export interface PreloadCoreOptions {
  /** Raw module bytes, for Node hosts, tests and embedded builds. */
  wasmBytes?: BufferSource;
  /** Where to fetch takeon.wasm. Defaults to the copy shipped next to this module. */
  wasmUrl?: string | URL;
}

interface Prepared {
  shim: GoConstructor;
  module: WebAssembly.Module;
}

let prepared: Prepared | undefined;
let loading: Promise<void> | undefined;
let transport: CoreTransport | undefined;

/** True once `preloadCore()` has finished. */
export function isCoreReady(): boolean {
  return prepared !== undefined;
}

/**
 * The URL the engine looks for takeon.wasm by default: next to this module,
 * or — where `import.meta` is empty, such as a bundled IIFE — next to the page.
 */
export function coreWasmUrl(): URL {
  const metaUrl = (import.meta as { url?: string }).url;
  const doc = (globalThis as { document?: { baseURI?: string } }).document;
  // Bundlers inline `import.meta.url` as a file path. In a browser that path
  // is unreachable, so prefer the page origin before falling back to it.
  if (metaUrl && /^https?:/.test(metaUrl)) return new URL('./takeon.wasm', metaUrl);
  if (doc?.baseURI) return new URL('takeon.wasm', doc.baseURI);
  if (metaUrl) return new URL('./takeon.wasm', metaUrl);
  throw new Error('takeon: no module or page URL. Pass preloadCore({ wasmUrl }) or preloadCore({ wasmBytes }).');
}

/**
 * Fetch and compile the Go core. Call this once, before the first mission.
 * Safe to call more than once: later calls reuse the same module.
 *
 * ```ts
 * await preloadCore();                    // browser: fetches the shipped .wasm
 * await preloadCore({ wasmBytes });       // Node/embedders: pass the bytes
 * ```
 */
export function preloadCore(options: PreloadCoreOptions = {}): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const shim = installGoShim() as GoConstructor;
      const bytes = await readBytes(options.wasmUrl ?? coreWasmUrl(), options.wasmBytes);
      const module = await WebAssembly.compile(bytes);
      prepared = { shim, module };
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

async function readBytes(
  url: string | URL,
  given: BufferSource | undefined,
): Promise<BufferSource> {
  if (given) return given;
  const isFile = typeof url !== 'string' && url.protocol === 'file:';
  if (!isFile && typeof fetch === 'function') {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`takeon: wasm fetch failed (${response.status})`);
    return await response.arrayBuffer();
  }
  // Node reads file:// itself; fetch does not support it.
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  const fs = proc?.getBuiltinModule?.('node:fs/promises') as
    | { readFile: (target: URL) => Promise<Uint8Array> }
    | undefined;
  if (fs) return (await fs.readFile(url as URL)) as unknown as BufferSource;
  throw new Error(
    'takeon: cannot read this wasm URL here. Pass preloadCore({ wasmBytes }) or preloadCore({ wasmUrl }).',
  );
}

function initialize(): CoreTransport {
  if (transport) return transport;
  if (!prepared) {
    throw new Error(
      'takeon: the core is not loaded. Await preloadCore() before creating a Simulation or a game.',
    );
  }
  const go = new prepared.shim();
  const instance = new WebAssembly.Instance(prepared.module, go.importObject);
  const previous = (globalThis as typeof globalThis & { takeonCore?: CoreTransport }).takeonCore;
  void go.run(instance).catch((error: unknown) => console.error('takeon-core stopped', error));
  transport = (globalThis as typeof globalThis & { takeonCore: CoreTransport }).takeonCore;
  if (!transport || transport === previous) {
    transport = undefined;
    throw new Error('takeon-core: Go did not install its bridge');
  }
  return transport;
}

export function coreCall<T>(op: string, args: Record<string, unknown> = {}): T {
  const response = JSON.parse(initialize()(JSON.stringify({ ...args, op })));
  if (!response.ok) throw new Error(`takeon-core ${op}: ${response.error}`);
  return response.value as T;
}

export function coreCapabilities(): CoreCapabilities {
  return coreCall('capabilities');
}
