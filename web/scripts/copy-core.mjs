// Serve the compiled Go core from the web app's public folder.
//
// `@takeon/engine` ships `dist/go/takeon.wasm` next to the JS module. Next
// cannot serve a file from node_modules, so copy it to `public/` where
// `preloadCore({ wasmUrl: '/takeon.wasm' })` can fetch it.
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../packages/engine/dist/go/takeon.wasm', import.meta.url));
const target = fileURLToPath(new URL('../public/takeon.wasm', import.meta.url));

await mkdir(new URL('../public/', import.meta.url), { recursive: true });
await copyFile(source, target);
console.log('takeon: copied core to web/public/takeon.wasm');
