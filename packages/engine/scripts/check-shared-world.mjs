// Real Go WASM + Node entrypoint vs the same native CLI and pinned fixture.
// Node 24+ strips TypeScript directly; normal npm builds also compile the API.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {loadGoCore} from '../src/go/index.ts';
const [binary, wasm, shim] = process.argv.slice(2);
const url = new URL('../../../golden/shared/moon-site-request.json',import.meta.url);
const input = readFileSync(url,'utf8');
const request = JSON.parse(input);
const native = JSON.parse(execFileSync(binary,{input,encoding:'utf8'}));
const golden = JSON.parse(readFileSync(new URL('../../../golden/shared/moon-site-manifest.json',import.meta.url),'utf8'));
const core = await loadGoCore({wasmBytes:readFileSync(wasm),wasmExecURL:pathToFileURL(shim)});
const web = core.sharedWorld(request);
function equal(a,b,path='') {
  if(typeof a === 'number' && typeof b === 'number') {assert.ok(Math.abs(a-b) < 1e-9,`${path}: ${a} vs ${b}`);return;}
  if(a && typeof a==='object' && b && typeof b==='object') {
    assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),path);
    for(const k of Object.keys(a)) equal(a[k],b[k],`${path}.${k}`);
    return;
  }
  assert.deepEqual(a,b,path);
}
equal(native,golden);equal(web,golden);
assert.throws(()=>core.sharedWorld({...request,site:{...request.site,latitude:NaN}}));
assert.throws(()=>core.sharedWorld({...request,site:{...request.site,bodyId:'jupiter'}}));
const orbit = core.sharedWorld({...request,view:'orbit'});equal(orbit.patch,web.patch);
console.log('Native CLI, Node real WASM and golden manifest agree; invalid coordinates / gas surfaces rejected; orbit/surface continuous');
