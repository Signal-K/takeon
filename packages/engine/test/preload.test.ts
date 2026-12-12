import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';

/**
 * The core is a fetched asset, so the preload contract is part of the public
 * API. These tests use a fresh module instance: the global setup has already
 * loaded the core for every other test file.
 */
const wasmUrl = new URL('../dist/go/takeon.wasm', import.meta.url);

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
