'use client';

import { isCoreReady, preloadCore } from '@takeon/engine';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * Mounts its children only after the engine core has loaded. Screens that ask
 * the core for numbers during render (rover stats, biome lookup) must sit
 * behind this gate, because the core is a fetched asset now.
 */
export function CoreGate({ children, label = 'Loading…' }: { children: ReactNode; label?: string }) {
  const [ready, setReady] = useState(isCoreReady());
  const [error, setError] = useState('');

  useEffect(() => {
    if (ready) return;
    let live = true;
    void preloadCore({ wasmUrl: '/takeon.wasm' })
      .then(() => {
        if (live) setReady(true);
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      live = false;
    };
  }, [ready]);

  if (error) {
    return (
      <main className="shell">
        <h1>Could not load the game core</h1>
        <p className="lede">{error}</p>
      </main>
    );
  }
  if (!ready) return <main className="shell">{label}</main>;
  return <>{children}</>;
}
