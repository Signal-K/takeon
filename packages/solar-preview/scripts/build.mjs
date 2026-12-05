import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const dist = join(packageRoot, 'dist');
if (process.argv.includes('--clean')) rmSync(dist, { recursive: true, force: true });

execFileSync('bash', ['go/scripts/build.sh', 'solar'], { cwd: repoRoot, stdio: 'inherit' });
execFileSync(process.execPath, [join(repoRoot, 'node_modules/typescript/bin/tsc'), '-p', join(packageRoot, 'tsconfig.json')], {
  cwd: repoRoot,
  stdio: 'inherit',
});
mkdirSync(dist, { recursive: true });
for (const name of ['solar.wasm', 'wasm_exec.js']) {
  cpSync(join(repoRoot, 'go/dist', name), join(dist, name));
}
