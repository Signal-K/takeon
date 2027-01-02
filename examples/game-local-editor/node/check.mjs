// Local game host test. Run from an independent copied game project with a
// version-pinned @takeon/engine package and the native editor CLI installed.
import {loadGoCore} from '@takeon/engine/go';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const [binary,wasm,shim] = process.argv.slice(2), sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=readFileSync(wasm), project=JSON.parse(readFileSync('project.takeon.json'));
// This review fixture uses the actual local artifact digest, not placeholder pin.
project.module.integrity=sha(bytes);writeFileSync('project.takeon.json',JSON.stringify(project));
const prefix=[process.cwd(),project.module.revision,project.module.integrity];
const cli=(args,input)=>JSON.parse(execFileSync(binary,[...prefix,...args],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}));
const scan=cli(['scan']), file=cli(['read','content/levels/first-haul.json']);
assert.equal(scan.files.length,7);assert.equal(scan.manifest.levels[0].actions[0].parameters.quota,2);
const core=await loadGoCore({wasmBytes:bytes,wasmExecURL:pathToFileURL(shim)});
assert.equal(core.validateGameManifest(scan.manifest,scan.registry).length,64);
const preview=cli(['preview',scan.revision,'moon-field','3','3','1']);
const recomputed=core.sharedWorld({site:preview.world.site,view:preview.world.view,width:3,height:3,stepDegrees:1});
const equal=(a,b)=>{if(typeof a==='number'&&typeof b==='number'){assert.ok(Math.abs(a-b)<1e-9);return;}if(a&&b&&typeof a==='object'&&typeof b==='object'){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());for(const k of Object.keys(a))equal(a[k],b[k]);return;}assert.deepEqual(a,b);};equal(preview.world,recomputed);
const changed=structuredClone(file.content);changed.actions[0].parameters.quota=3;
const draftRequest={baseRevision:scan.revision,path:file.file.path,fileSHA256:file.file.sha256,content:changed};
const serialized=JSON.stringify(draftRequest), before=sha(readFileSync(file.file.path));
const draft=cli(['draft'],serialized);assert.equal(sha(readFileSync(file.file.path)),before);
assert.throws(()=>cli(['apply','unapproved'],serialized));assert.equal(sha(readFileSync(file.file.path)),before);
const applied=cli(['apply',draft.draftDigest],serialized);assert.equal(applied.revision,draft.previewRevision);assert.equal(applied.manifest.levels[0].actions[0].parameters.quota,3);
assert.equal(core.validateGameManifest(applied.manifest,applied.registry).length,64);
assert.throws(()=>cli(['apply',draft.draftDigest],serialized));
assert.throws(()=>cli(['read','../secret.json']));
for (const old of scan.files) if(old.path!==file.file.path) assert.equal(applied.files.find(x=>x.path===old.path).sha256,old.sha256);
console.log('Independent game-local project: module integrity pin, scan/read, native vs real Go WASM preview, exact approval apply, stale replay/path guards, all other file hashes unchanged');
