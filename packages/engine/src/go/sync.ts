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

export interface PreloadImageryOptions {
  /** Raw zip bytes, for Node hosts, tests and embedded builds. */
  imageryBytes?: BufferSource;
  /** Where to fetch takeon-imagery.zip. Defaults to the copy shipped next to this module. */
  imageryUrl?: string | URL;
}

/** What the optional globe imagery contains. */
export interface ImageryStatus {
  loaded: boolean;
  images?: string[];
  /** Size of the zip, in bytes. */
  bytes: number;
}

interface Prepared {
  shim: GoConstructor;
  module: WebAssembly.Module;
}

let prepared: Prepared | undefined;
let loading: Promise<void> | undefined;
/** The URL the host loaded the core from, so the imagery zip is found next to it. */
let wasmOrigin: URL | undefined;
let imageryLoading: Promise<ImageryStatus> | undefined;
let transport: CoreTransport | undefined;

/** True once `preloadCore()` has finished. */
export function isCoreReady(): boolean {
  return prepared !== undefined;
}

/**
 * The URL the engine looks for takeon.wasm by default: next to this module,
 * or — in the single-file IIFE runtime, where `import.meta` is empty — next
 * to the page.
 */
export function coreWasmUrl(): URL {
  const metaUrl = (import.meta as { url?: string }).url;
  if (metaUrl) return new URL('./takeon.wasm', metaUrl);
  const doc = (globalThis as { document?: { baseURI?: string } }).document;
  if (doc?.baseURI) return new URL('takeon.wasm', doc.baseURI);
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
      const url = options.wasmBytes ? undefined : absoluteUrl(options.wasmUrl ?? coreWasmUrl());
      const bytes = await readBytes(url ?? coreWasmUrl(), options.wasmBytes);
      const module = await WebAssembly.compile(bytes);
      prepared = { shim, module };
      if (url) wasmOrigin = url;
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

/**
 * The URL the engine looks for takeon-imagery.zip by default: next to the
 * takeon.wasm that `preloadCore()` loaded, else next to this module, else — in
 * the single-file IIFE runtime — next to the page. The packaged runtime loads
 * the core from `../go/takeon.wasm`, so its imagery comes from
 * `../go/takeon-imagery.zip` and not from the page folder.
 */
export function imageryAssetUrl(): URL {
  if (wasmOrigin) return new URL('takeon-imagery.zip', wasmOrigin);
  const metaUrl = (import.meta as { url?: string }).url;
  if (metaUrl) return new URL('./takeon-imagery.zip', metaUrl);
  const doc = (globalThis as { document?: { baseURI?: string } }).document;
  if (doc?.baseURI) return new URL('takeon-imagery.zip', doc.baseURI);
  throw new Error(
    'takeon: no module or page URL. Pass preloadImagery({ imageryUrl }) or preloadImagery({ imageryBytes }).',
  );
}

function absoluteUrl(url: string | URL): URL {
  if (typeof url !== 'string') return url;
  const doc = (globalThis as { document?: { baseURI?: string } }).document;
  return new URL(url, doc?.baseURI ?? undefined);
}

/** True once the optional globe imagery is decoded and ready. */
export function isImageryReady(): boolean {
  if (!prepared) return false;
  try {
    return coreCall<ImageryStatus>('imageryStatus').loaded;
  } catch {
    return false;
  }
}

/**
 * Fetch and decode the optional globe imagery. Call it only if you render a
 * globe: the rover game never needs it, so hosts that stay on the surface
 * should not download it. Safe to call more than once; later calls reuse the
 * same load.
 *
 * ```ts
 * await preloadCore();
 * await preloadImagery();                  // browser: fetches the shipped zip
 * await preloadImagery({ imageryBytes });  // Node/embedders: pass the bytes
 * ```
 */
export function preloadImagery(options: PreloadImageryOptions = {}): Promise<ImageryStatus> {
  if (!imageryLoading) {
    imageryLoading = (async () => {
      if (!prepared) {
        throw new Error(
          'takeon: the core is not loaded. Await preloadCore() before preloadImagery().',
        );
      }
      const current = coreCall<ImageryStatus>('imageryStatus');
      if (current.loaded) return current;
      const bytes = await readBytes(options.imageryUrl ?? imageryAssetUrl(), options.imageryBytes);
      return coreCall<ImageryStatus>('loadImagery', { imageryBase64: toBase64(bytes) });
    })().catch((error) => {
      imageryLoading = undefined;
      throw error;
    });
  }
  return imageryLoading;
}

function toBase64(bytes: BufferSource): string {
  const view =
    bytes instanceof ArrayBuffer
      ? new Uint8Array(bytes)
      : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nodeBuffer = (globalThis as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } })
    .Buffer;
  if (nodeBuffer) return nodeBuffer.from(view).toString('base64');
  // Browser: build the binary string in chunks so the call stack stays small.
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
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
    'takeon: cannot read this URL here. Pass the bytes directly (preloadCore({ wasmBytes }) or preloadImagery({ imageryBytes })).',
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
