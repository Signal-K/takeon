import test from 'node:test';
import assert from 'node:assert/strict';
import {SceneAuthoringSession} from '../workbench.mjs';
import {inspectSSJSONSource,parseSSJSON} from '../index.mjs';
const def=(id,fields)=>JSON.stringify({$format:'ssjson/0.1',id,kind:'component',...fields});
const original=`# user source comment
{
 "$format": "ssjson/0.1",
 "id": "course",
 "kind": "scene",
 "nodes": [
  {"id":"body","definition":"demo/chassis","parent":null},
  {"id":"mast","definition":"demo/mast","parent":"body", "parameters": {
    # keep this note
    "height": 2
  }}
 ]
}
`;
const make=()=>new SceneAuthoringSession({namespace:'demo',sources:[
 {path:'base.ssjson',source:def('chassis',{parameters:{enabled:true}})},
 {path:'mast-base.ssjson',source:def('mast-base',{parameters:{height:1,color:'white',mode:'off'}})},
 {path:'mast.ssjson',source:def('mast',{extends:'mast-base',parameters:{height:2}})},
 {path:'course.ssjson',source:original}
],schemas:{'demo/chassis':{enabled:{type:'boolean'}},'demo/mast':{height:{type:'integer',min:1,max:5},color:{type:'enum',values:['white','red']},mode:{type:'string',maxLength:16}}}});
const scene='course.ssjson';
test('exact source spans, inheritance, stable scene and node identity',()=>{
 const {spans}=inspectSSJSONSource(original);const v=spans.get(JSON.stringify(['nodes',1,'parameters','height']));assert.equal(original.slice(v.start,v.end),'2');
 const s=make();assert.deepEqual(s.inspect(scene).nodes.map(x=>[x.id,x.parent]),[['body',null],['mast','body']]);
 const n=s.inspect(scene).nodes[1];assert.match(original.slice(n.sourceRange.start,n.sourceRange.end),/^\{"id":"mast"/);const p=n.properties;assert.equal(p.find(x=>x.key==='color').origin,'definition');assert.equal(p.find(x=>x.key==='color').value,'white');
});
test('inline exact diff, comments unchanged, guarded apply, undo and redo',()=>{
 const s=make();const draft=s.propose({path:scene,nodeId:'mast',key:'height',value:3,baseRevision:0});
 assert.equal(draft.removed,'2');assert.equal(draft.added,'3');assert.equal(s.source(scene),original);
 assert.equal(s.preview(draft).nodes[1].parameters.height,3);assert.equal(s.inspect(scene).nodes[1].parameters.height,2);assert.equal(s.revision,0);assert.throws(()=>s.preview({...draft,after:'{}'}));
 assert.throws(()=>s.apply({...draft,after:'{}'}));s.apply(draft);
 assert.equal(s.source(scene),original.replace('"height": 2','"height": 3'));
 assert.throws(()=>s.apply(draft),/Stale/);assert.equal(s.inspect(scene).nodes[1].parameters.height,3);
 assert.equal(s.undo(),true);assert.equal(s.source(scene),original);assert.equal(s.redo(),true);assert.equal(s.inspect(scene).nodes[1].parameters.height,3);
});
test('inherited field becomes instance override and does not change definition',()=>{
 const s=make();const definition=s.source('mast-base.ssjson');
 const p=s.propose({path:scene,nodeId:'mast',key:'color',value:'red',baseRevision:0});s.apply(p);
 assert.equal(s.inspect(scene).nodes[1].parameters.color,'red');assert.equal(s.source('mast-base.ssjson'),definition);assert.ok(s.source(scene).includes('# keep this note'));
 const b=s.propose({path:scene,nodeId:'body',key:'enabled',value:false,baseRevision:1});s.apply(b);
 assert.equal(parseSSJSON(s.source(scene)).nodes[0].parameters.enabled,false);
 assert.throws(()=>s.propose({path:scene,nodeId:'mast',key:'height',value:999,baseRevision:2}));
 assert.throws(()=>s.propose({path:scene,nodeId:'mast',key:'unknown',value:1,baseRevision:2}));
});
test('runtime selection uses explicit IDs and reports absent/unmapped objects; independent state',()=>{
 const s=make();const snapshot={entities:[{id:'r-1',kind:'structure',pos:{x:0,y:0},z:2},{id:'transient',kind:'marker'}]};
 const bindings=[{nodeId:'mast',runtimeId:'r-1'}];const d=s.diagnostics(scene,snapshot,bindings);
 assert.equal(d.nodes[1].status,'present');assert.deepEqual(d.unmappedRuntimeIds,['transient']);assert.equal(d.nodes[0].status,'unbound');
 assert.deepEqual(s.selectRuntime(scene,'r-1',snapshot,bindings),{path:scene,nodeId:'mast'});assert.throws(()=>s.selectRuntime(scene,'transient',snapshot,bindings));
 assert.throws(()=>s.diagnostics(scene,snapshot,[...bindings,{nodeId:'body',runtimeId:'r-1'}]));
 const initial={items:2};s.beginSandbox(43,initial);s.updateSandbox({items:1});assert.equal(initial.items,2);assert.equal(s.source(scene),original);
 s.apply(s.propose({path:scene,nodeId:'mast',key:'height',value:4,baseRevision:0}));assert.throws(()=>s.updateSandbox({items:0}));s.discardSandbox();assert.equal(s.sandbox(),null);
});

test('bound existing level field uses game compiler; exact source and scene identity required',async()=>{
 const {proposeRuntimeProperty,acceptRuntimeProperty}=await import('../workbench.mjs');
 const source='# retain\n{"$format":"ssjson/0.1","id":"haul","kind":"level","runtime":{"id":"haul","sceneId":"moon-mining","quota":2,"charges":4}}';
 const adapter={id:'haul',sceneId:'moon-mining',fields:{quota:{path:['quota'],rule:{type:'integer',min:1,max:10}}},compile:runtime=>{if(runtime.quota>=runtime.charges)throw Error('Insufficient charges');return {goal:runtime.quota}}};
 const draft=proposeRuntimeProperty({source,field:'quota',value:3,adapter});assert.deepEqual(draft.compiled,{goal:3});
 assert.equal(draft.removed,'2');assert.equal(draft.added,'3');assert.equal(draft.after,source.replace('"quota":2','"quota":3'));
 assert.throws(()=>proposeRuntimeProperty({source,field:'charges',value:100,adapter}));
 assert.throws(()=>proposeRuntimeProperty({source,field:'quota',value:9,adapter}),/Insufficient/);
 assert.throws(()=>acceptRuntimeProperty({currentSource:source+' ',proposal:draft,adapter}),/changed/);
 assert.throws(()=>acceptRuntimeProperty({currentSource:source,proposal:{...draft,after:'{}'},adapter}),/differs/);
 assert.equal(acceptRuntimeProperty({currentSource:source,proposal:draft,adapter}).source,draft.after);
});

test('free-text scene proposal validates exact bytes, ranges and registered types; no source mutation until accept',()=>{
 const s=make(),text=original.replace('# keep this note','# revised note').replace('"height": 2','"height": 4');
 assert.throws(()=>s.proposeSource({path:scene,text:original+'}',baseRevision:0}));
 assert.throws(()=>s.proposeSource({path:scene,text:original.replace('"height": 2','"height": 999'),baseRevision:0}));
 assert.throws(()=>s.proposeSource({path:scene,text:original.replace('"height": 2','"height": 2, "unregistered": 3'),baseRevision:0}));
 assert.throws(()=>s.proposeSource({path:scene,text:original.replace('"parent":"body"','"parent":null'),baseRevision:0}));
 const p=s.proposeSource({path:scene,text,baseRevision:0});
 assert.equal(s.source(scene),original);assert.equal(s.previewSource(p).nodes[1].parameters.height,4);
 assert.throws(()=>s.applySource({...p,range:{start:1,end:2}}));s.applySource(p);assert.equal(s.source(scene),text);
 assert.throws(()=>s.applySource(p),/Stale/);assert.equal(s.undo(),true);assert.equal(s.source(scene),original);
 assert.equal(s.redo(),true);assert.equal(s.source(scene),text);
});

test('template scene draft preserves comments and exact source except new identity; no mutation or automatic renderer',()=>{
 const s=make(),draft=s.draftSceneFromTemplate({templatePath:scene,path:'draft/course-night.ssjson',id:'course-night'});
 assert.equal(draft.source,original.replace('"id": "course"','"id": "course-night"'));
 assert.equal(draft.previewStatus,'requires-host-binding');assert.equal(draft.templateSceneId,'demo/course');
 assert.equal(draft.scene.sceneId,'demo/course-night');assert.equal(draft.scene.nodes.length,2);
 assert.equal(s.source(scene),original);assert.equal(s.revision,0);assert.throws(()=>s.source(draft.path));
 assert.throws(()=>s.draftSceneFromTemplate({templatePath:scene,path:scene,id:'another'}));
 assert.throws(()=>s.draftSceneFromTemplate({templatePath:scene,path:'draft.ssjson',id:'course'}));
 assert.throws(()=>s.draftSceneFromTemplate({templatePath:'base.ssjson',path:'draft.ssjson',id:'new-course'}));
});
