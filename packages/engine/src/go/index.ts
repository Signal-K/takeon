/** Additive Go-backed entry. The default engine/Pixi simulation stays unchanged
 * until the capability gaps tracked in SSL-778 are closed. No gameplay rules
 * live here: this module only loads WASM and translates its JSON boundary. */
export interface CoreCapabilities {
  protocolVersion: 1;
  /** Absent on older engine artifacts. */
  sharedContractVersion?: number;
  authoringVersion?: number;
  sourceHash: string;
  orders: string[];
  commands: string[];
  unsupported: string[];
  snapshotFormat: 'takeon-go/v1';
}
export interface CoreEvent {
  kind: string;
  x?: number;
  y?: number;
  detail?: string;
  amount?: number;
}
export interface CoreWindow {
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  heights: number[];
  mats: number[];
  ore: number[];
}
export interface SolarProfile {
  id: string; name: string; type: string; parent: string;
  temperatureC: number; climate: string; relief: number; landable: boolean;
}
export interface StyledSolarSample {
  radius: number; biome: string; observedElevation: boolean;
}
export interface SolarPoint {
  id: string; seed: number; latitude: number; longitude: number;
}
export interface VersionedSolarPoint extends SolarPoint {
  /** Persist this version with the seed and coordinates for future restoration. */
  styleVersion: number;
}
export interface SolarLandingRequest extends VersionedSolarPoint {
  step: number; width: number; height: number;
}
export interface SolarLanding {
  styleVersion: number; bodyId: string; seed: number;
  latitude: number; longitude: number; center: StyledSolarSample;
  up: [number, number, number]; east: [number, number, number]; north: [number, number, number];
  stepDegrees: number; width: number; height: number; patch: StyledSolarSample[];
}
export interface SharedSite {
  version: 1; universeId: string; siteId: string; bodyId: string;
  loreRevision: string; styleVersion: number; seed: number; latitude: number; longitude: number;
}
export interface SharedWorldRequest {
  site: SharedSite; stepDegrees: number; width: number; height: number; view: 'surface' | 'orbit';
}
export interface SharedWorldManifest {
  version: 1; site: SharedSite; profile: SolarProfile; view: 'surface' | 'orbit';
  dataKind: 'stylized-game-field'; patch: SolarLanding;
}
export interface ScienceProvenance {
  provider: string; datasetId: string; subjectId: string; revision: string;
  attribution: string; license: string; dataKind: 'observed' | 'synthetic-training';
}
export interface ScienceAsset { id: string; mediaType: string; sha256: string }
export interface ScienceChallenge {
  version: 1; challengeId: string; gameId: string; siteId: string; evidenceKind: string;
  training: boolean; provenance: ScienceProvenance; assets: ScienceAsset[];
}
export interface ScienceSubmission {
  version: 1; challengeId: string; requestId: string; decision: string;
  marks: Array<{assetId: string; x: number; y: number}>;
}
export interface ScienceReceipt {
  version: 1; receiptId: string; challengeId: string; requestId: string; status: string; training: boolean;
}
/** Authenticated application transport only; validation/receipts stay server-side. */
export interface ScienceDelivery {
  challenge(request: {gameId: string; siteId: string; evidenceKind: string}): Promise<ScienceChallenge>;
  submit(submission: ScienceSubmission): Promise<ScienceReceipt>;
  receipt(requestId: string): Promise<ScienceReceipt>;
}
export interface SystemRequest { version: 1; universeId: string; systemId: string; loreRevision: string; seed: number; kind: 'known-solar' | 'fictional'; planetCount: number }
export interface SystemManifest { version: 1; request: SystemRequest; dataKind: string; bodies: Array<{id:string; parentId:string; name:string; kind:string; templateId:string; seed:number; landable:boolean}> }
export type AuthoredParams = Record<string, string | number | boolean>;
export interface AuthoredObject { id:string; template:string; position:{x:number;y:number;z:number}; parameters:AuthoredParams }
export interface AuthoredScene { id:string; template:string; siteId:string; camera:string; style:string; parameters:AuthoredParams; objects:AuthoredObject[] }
export interface AuthoredLevel { id:string; sceneId:string; actions:Array<{operation:string;parameters:AuthoredParams}> }
export interface GameManifest { schemaVersion:1; gameId:string; moduleRevision:string; registryVersion:string; system:SystemRequest; sites:Array<{bodyId:string;site:SharedSite}>; scenes:AuthoredScene[]; levels:AuthoredLevel[] }
export interface AuthoringProposal { schemaVersion:1; baseDigest:string; addScenes:AuthoredScene[]; addLevels:AuthoredLevel[]; replaceLevels:AuthoredLevel[] }
export interface ParameterSpec { kind:'number'|'integer'|'boolean'|'enum'|'object'|'dataset'; min?:number; max?:number; choices?:string[] }
type ParameterRegistry=Record<string,ParameterSpec>;
/** Trusted, game-owned registry: never accept this from the AI/model. */
export interface GameRegistry { gameId:string;version:string;moduleRevision:string;templates:Record<string,{params:ParameterRegistry;cameras:string[];styles:string[];allowedActions:string[];allowedObjects:string[];view:'surface'|'orbit'}>;objects:Record<string,ParameterRegistry>;actions:Record<string,ParameterRegistry>;scienceDatasets:Record<string,ScienceProvenance>|null }
export interface GoEngine {
  step(dtSeconds: number): CoreEvent[];
  order(kind: string, arg?: number): boolean;
  orderMine(x: number, y: number): boolean;
  command<T = unknown>(kind: string, text?: string): T;
  bank(): boolean;
  seedCache(): void;
  seedCargo(cargo: Record<string, number>): void;
  deposit(): number;
  state<T = unknown>(): T;
  mission<T = unknown>(): T;
  window(x: number, y: number, w: number, h: number): CoreWindow;
  snapshot(): string;
  restore(snapshot: string): void;
  dispose(): void;
}
export interface GoCore {
  readonly capabilities: CoreCapabilities;
  createEngine(seed: number, bodyId: string): GoEngine;
  solarProfiles(): SolarProfile[];
  sharedWorld(request: SharedWorldRequest): SharedWorldManifest;
  systemManifest(request:SystemRequest):SystemManifest;
  validateGameManifest(manifest:GameManifest,registry:GameRegistry):string;
  previewProposal(manifest:GameManifest,registry:GameRegistry,proposal:AuthoringProposal):GameManifest;
  proposalSchema(manifest:GameManifest,registry:GameRegistry):Record<string,unknown>;
  styledSolarSample(point: VersionedSolarPoint): StyledSolarSample;
  solarLanding(request: SolarLandingRequest): SolarLanding;
}
export interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}
export interface GoConstructor {
  new (): GoRuntime;
}
export type CoreTransport = (request: string) => string;

/** A transport is also useful for native/headless hosts and contract tests. */
export function connectGoCore(transport: CoreTransport): GoCore {
  const call = <T>(op: string, args: Record<string, unknown> = {}): T => {
    const response = JSON.parse(transport(JSON.stringify({ ...args, op }))) as {
      ok: boolean;
      value?: T;
      error?: string;
    };
    if (!response.ok) throw new Error(`takeon-core ${op}: ${response.error ?? 'request failed'}`);
    return response.value as T;
  };
  const capabilities = call<CoreCapabilities>('capabilities');
  if (capabilities.protocolVersion !== 1)
    throw new Error('takeon-core: unsupported bridge protocol');
  // JSON serializes NaN and Infinity as null; reject them before the Go bridge
  // can interpret null as zero and silently select a different landing site.
  const validatePoint = (point: SolarPoint) => {
    if (!Number.isInteger(point.seed) || point.seed < 0 || point.seed > 0xffffffff ||
        !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude))
      throw new Error('takeon-core: invalid solar seed or coordinates');
  };
  return {
    capabilities,
    solarProfiles: () => call('solarProfiles'),
    sharedWorld(request) {
      if (capabilities.sharedContractVersion !== 1) throw new Error('takeon-core: shared world contract unavailable');
      validatePoint({id: request.site.bodyId, seed: request.site.seed,
        latitude: request.site.latitude, longitude: request.site.longitude});
      if (!Number.isSafeInteger(request.site.styleVersion) || !Number.isSafeInteger(request.site.version) ||
          !Number.isFinite(request.stepDegrees) || !Number.isSafeInteger(request.width) || !Number.isSafeInteger(request.height))
        throw new Error('takeon-core: invalid shared world parameters');
      return call('sharedWorld', {sharedWorld: request});
    },
    styledSolarSample(point) {
      validatePoint(point);
      if (!Number.isSafeInteger(point.styleVersion))
        throw new Error('takeon-core: invalid solar style version');
      return call('styledSolarSample', { solar: point });
    },
    solarLanding(request) {
      validatePoint(request);
      if (!Number.isSafeInteger(request.styleVersion) || !Number.isFinite(request.step) ||
          !Number.isSafeInteger(request.width) || !Number.isSafeInteger(request.height))
        throw new Error('takeon-core: invalid solar landing parameters');
      return call('solarLanding', { solar: request });
    },
    systemManifest(request) {
      if(capabilities.authoringVersion!==1) throw new Error('takeon-core: authoring contract unavailable');
      if(!Number.isInteger(request.seed)||request.seed<0||request.seed>0xffffffff||!Number.isInteger(request.planetCount)) throw new Error('takeon-core: invalid system parameters');
      return call('systemManifest',{system:request});
    },
    validateGameManifest(manifest,registry) {
      if(capabilities.authoringVersion!==1) throw new Error('takeon-core: authoring contract unavailable');
      return call('authoringValidate',{authoring:{manifest,registry,proposal:null}});
    },
    previewProposal(manifest,registry,proposal) {
      if(capabilities.authoringVersion!==1) throw new Error('takeon-core: authoring contract unavailable');
      return call('authoringCandidate',{authoring:{manifest,registry,proposal}});
    },
    proposalSchema(manifest,registry) {
      if(capabilities.authoringVersion!==1) throw new Error('takeon-core: authoring contract unavailable');
      return call('authoringSchema',{authoring:{manifest,registry,proposal:null}});
    },
    createEngine(seed, bodyId) {
      if (!Number.isSafeInteger(seed)) throw new Error('takeon-core: seed must be a safe integer');
      const engineId = call<number>('create', { seed: seed >>> 0, bodyId });
      let disposed = false;
      const invoke = <T>(op: string, args: Record<string, unknown> = {}): T => {
        if (disposed) throw new Error('takeon-core: engine is disposed');
        return call<T>(op, { ...args, engineId });
      };
      return {
        step: (dt) => {
          if (!Number.isFinite(dt) || dt < 0 || dt > 60)
            throw new Error('takeon-core: dt must be between 0 and 60 seconds');
          return invoke<CoreEvent[]>('step', { dt });
        },
        order: (kind, arg = 0) => invoke('order', { kind, arg }),
        orderMine: (x, y) => invoke('orderMine', { x, y }),
        command: <T>(kind: string, text = '') => invoke<T>('command', { kind, text }),
        bank: () => invoke('bank'),
        seedCache: () => {
          invoke('seedCache');
        },
        seedCargo: (cargo) => {
          if (Object.values(cargo).some((v) => !Number.isFinite(v) || v < 0))
            throw new Error('takeon-core: cargo must be finite and nonnegative');
          invoke('seedCargo', { cargo });
        },
        deposit: () => invoke('deposit'),
        state: <T>() => invoke<T>('state'),
        mission: <T>() => invoke<T>('mission'),
        window: (x, y, w, h) => invoke('window', { x, y, w, h }),
        snapshot: () => invoke('snapshot'),
        restore: (snapshot) => {
          invoke('restore', { snapshot });
        },
        dispose: () => {
          if (!disposed) {
            invoke('dispose');
            disposed = true;
          }
        },
      };
    },
  };
}

type Globals = typeof globalThis & { Go?: GoConstructor; takeonCore?: CoreTransport };
export interface LoadGoCoreOptions {
  /** Node hosts pass readFile(import.meta.resolve('@takeon/engine/go/takeon.wasm')). */
  wasmBytes?: BufferSource;
  /** Browser hosts can serve the build artifacts from their own static origin. */
  wasmURL?: string | URL;
  wasmExecURL?: string | URL;
}
let loading: Promise<GoCore> | undefined;

/** One Go VM can host many independent games. Failed loads can be retried.
 * Load the shim and WASM produced by the same Go toolchain together. */
export function loadGoCore(options: LoadGoCoreOptions = {}): Promise<GoCore> {
  if (!loading) {
    loading = (async () => {
      const globals = globalThis as Globals;
      // Import this artifact even if another Go version's shim is installed.
      const shim = options.wasmExecURL ?? new URL('./wasm_exec.js', import.meta.url);
      await import(/* @vite-ignore */ String(shim));
      if (!globals.Go) throw new Error('takeon-core: WASM shim did not install Go');
      const go = new globals.Go();
      const bytes =
        options.wasmBytes ??
        (await (async () => {
          const response = await fetch(
            options.wasmURL ?? new URL('./takeon.wasm', import.meta.url),
          );
          if (!response.ok) throw new Error(`takeon-core: WASM fetch failed (${response.status})`);
          return response.arrayBuffer();
        })());
      const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
      const previous = globals.takeonCore;
      // Go installs its synchronous boundary before blocking in main/select.
      // Observe startup rejection so failures cannot become unhandled promises.
      const running = go.run(instance);
      if (!globals.takeonCore || globals.takeonCore === previous) {
        await Promise.race([running, Promise.resolve()]);
        throw new Error('takeon-core: Go did not install its bridge');
      }
      void running.catch((error) => {
        console.error('takeon-core runtime stopped', error);
      });
      return connectGoCore(globals.takeonCore);
    })().catch((error) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}
