// The core is a fetched asset now. Tests load the same file the package ships.
import { readFile } from 'node:fs/promises';
import { preloadCore } from '../src/index.js';

const wasm = await readFile(new URL('../dist/go/takeon.wasm', import.meta.url));
await preloadCore({ wasmBytes: wasm });
