// Run inside each game repository; imports installed, version-pinned TakeOn.
import {loadGoCore} from '@takeon/engine/go';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [wasm,shim] = process.argv.slice(2);
const read = p => JSON.parse(readFileSync(p,'utf8'));
const m=read('scene.json'), registry=read('registry.json');
const core=await loadGoCore({wasmBytes:readFileSync(wasm),wasmExecURL:pathToFileURL(shim)});
const digest=core.validateGameManifest(m,registry);
assert.equal(digest.length,64);
assert.equal(core.systemManifest(m.system).bodies.length,37);
let denied=false;const bad=structuredClone(m);bad.levels[0].actions[0].operation='shell';
try {core.validateGameManifest(bad,registry)} catch {denied=true};assert.ok(denied);
const schema=core.proposalSchema(m,registry);assert.equal(schema.additionalProperties,false);
if(m.gameId==='landnam') {
 const p=read('proposal.json'), next=core.previewProposal(m,registry,p);
 assert.equal(next.levels[0].actions[0].parameters.quota,3);
 assert.equal(m.levels[0].actions[0].parameters.quota,2);
 p.baseDigest='stale';assert.throws(()=>core.previewProposal(m,registry,p));
}
console.log(`${m.gameId}: imported TakeOn module; validated game-owned manifest, system catalogue and allowed operations; digest ${digest}`);
