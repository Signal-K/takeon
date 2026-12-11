import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';

/**
 * The core is a fetched asset, so the preload contract is part of the public
 * API. These tests use a fresh module instance: the global setup has already
 * loaded the core for every other test file.
 */
const wasmUrl = new URL('../dist/go/takeon.wasm', import.meta.url);
const imageryUrl = new URL('../dist/go/takeon-imagery.zip', import.meta.url);

describe('core preload', () => {
  it('a synchronous call before preload throws a clear error', async () => {
    vi.resetModules();
    const engine = await import('../src/index.js');

    expect(engine.isCoreReady()).toBe(false);
    expect(() => engine.coreCapabilities()).toThrow(/preloadCore/);
    expect(
      () =>
        new engine.Simulation({
          body: engine.getBody('moon')!,
          spec: engine.defaultSpec(),
          events: new engine.EventBus(),
        }),
    ).toThrow(/preloadCore/);
  });

  it('preload is idempotent: one load, ready afterwards, usable', async () => {
    vi.resetModules();
    const engine = await import('../src/index.js');
    const wasmBytes = await readFile(wasmUrl);

    const first = engine.preloadCore({ wasmBytes });
    const second = engine.preloadCore({ wasmBytes });
    // Same promise, so a second caller never compiles the module again.
    expect(second).toBe(first);

    await Promise.all([first, second]);
    expect(engine.isCoreReady()).toBe(true);

    // A third call after it is ready resolves and leaves the core usable.
    await engine.preloadCore({ wasmBytes });
    expect(engine.coreCapabilities().protocolVersion).toBe(1);

    const sim = new engine.Simulation({
      body: engine.getBody('moon')!,
      spec: engine.defaultSpec(),
      events: new engine.EventBus(),
    });
    sim.tick();
    expect(sim.time).toBeGreaterThan(0);
    sim.dispose();
  });
});

describe('imagery preload', () => {
  it('needs the core first and stays off until asked', async () => {
    vi.resetModules();
    const engine = await import('../src/index.js');

    expect(engine.isImageryReady()).toBe(false);
    await expect(
      engine.preloadImagery({ imageryBytes: new Uint8Array() }),
    ).rejects.toThrow(/preloadCore/);
  });

  it('loads the optional zip once and reports what it holds', async () => {
    vi.resetModules();
    const engine = await import('../src/index.js');
    await engine.preloadCore({ wasmBytes: await readFile(wasmUrl) });

    const imageryBytes = await readFile(imageryUrl);
    const first = engine.preloadImagery({ imageryBytes });
    const second = engine.preloadImagery({ imageryBytes });
    expect(second).toBe(first);

    const status = await first;
    expect(status.loaded).toBe(true);
    expect(status.images).toContain('planetary/mars_mola.png');
    expect(status.bytes).toBeGreaterThan(0);

    // A second call after it is ready resolves without loading again.
    await engine.preloadImagery({ imageryBytes });
    expect(engine.isImageryReady()).toBe(true);
  });

  it('finds the zip next to the core the host loaded', async () => {
    vi.resetModules();
    const engine = await import('../src/index.js');

    // The packaged runtime loads the core from ../go/takeon.wasm, so imagery
    // must come from the same folder, not from the page folder.
    await engine.preloadCore({ wasmUrl });
    expect(engine.imageryAssetUrl().href).toBe(imageryUrl.href);
  });
});
