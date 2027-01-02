import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseSSJSON,readAuthoringJSON,resolveSSJSON,validateSSJSON,isReference} from '../index.mjs';
const root=new URL('../',import.meta.url);
const catalog=JSON.parse(fs.readFileSync(new URL('registry.json',root)));
const source=id=>fs.readFileSync(new URL(catalog.entries.find(e=>e.namespace+'/'+e.id===id).path,root),'utf8');
const documents=catalog.entries.map(e=>({namespace:e.namespace,document:parseSSJSON(fs.readFileSync(new URL(e.path,root),'utf8'))}));
const format='$format';
const doc=(id,fields={})=>({[format]:'ssjson/0.1',id,kind:'mission',...fields});
const wrap=(namespace,document)=>({namespace,document});
test('owner approved exact draft intent and comments preserved',()=>{
 const parent=parseSSJSON(source('landnam/mining-base')), child=parseSSJSON(source('landnam/mining-starter'));
 assert.deepEqual(parent,doc('mining-base',{type:'mining',playable:false,sceneId:'mining-base',repeatable:true,locationRules:{exclude:['Earth']},actions:{mining:{$ref:'spawns.deposits'},navigation:['steering','dodging']},cargo:{ore:{$ref:'result.minedOre'}},nextScene:{$ref:'context.route'}}));
 assert.deepEqual(child,doc('mining-starter',{extends:'mining-base',type:'mining-base-solid-surface',playable:true,repeatable:false,locations:['Moon'],spawns:{deposits:['iron','aluminium','copper'],hazards:{dustDevils:false,impactMeteors:true}},vehicles:{type:'rocket',model:'explorer'},goal:{material:'iron',quantity:2},nextScene:[{scene:'transit',to:{$ref:'context.origin'}},{scene:{$ref:'context.homeScene'},location:{$ref:'context.origin'}}]}));
 assert.ok(source('landnam/mining-starter').includes('#'));
 assert.equal(JSON.stringify(child).includes('context.origin'),true);
});
test('literal # in strings, escaped strings, refs are inert; strict syntax rejects deviations',()=>{
 const d=parseSSJSON('{"$format":"ssjson/0.1","id":"one","kind":"mission",# comment\n"title":"Hash # and \\"quoted\\"","nextScene":$context.route}');
 assert.equal(d.title,'Hash # and "quoted"');assert.ok(isReference(d.nextScene));
 assert.equal(parseSSJSON(JSON.stringify(doc('one',{description:'$context.origin'}))).description,'$context.origin');
 for(const bad of ['{"$format":"ssjson/0.1","id":"x","kind":"mission",}','{"$format":"ssjson/0.1","id":"x","kind":"mission","id":"x"}','{"$format":"ssjson/0.1","id":"x","kind":"mission","unknown":true}','{"$format":"ssjson/0.2","id":"x","kind":"mission"}','{"$format":"ssjson/0.1","id":"x","kind":"mission","nextScene":$evil.run}','{"$format":"ssjson/0.1","id":"x","kind":"mission","nextScene":$context.route()}','{"$format":"ssjson/0.1","id":"x","kind":"mission","nextScene":{"$ref":"context.route"}}','{"$format":"ssjson/0.1","id":"x","kind":"mission","goal":{"quantity":9007199254740993}}','{"$format":"ssjson/0.1","id":"x","kind":"mission","actions":{"__proto__":{}}}'])assert.throws(()=>parseSSJSON(bad));
});
test('deterministic inheritance, nested defaults, array replacement, null and explicit child identity',()=>{
 const parent=doc('base',{playable:false,repeatable:true,locationRules:{exclude:['Earth'],include:['Moon']},actions:{x:{a:1,b:2},y:[1,2]},cargo:{ore:'ore'}});
 const child=doc('child',{extends:'shared/base',playable:true,repeatable:false,locationRules:{include:['Mars']},actions:{x:{a:3},y:[9]},cargo:null});
 const result=resolveSSJSON([wrap('shared',parent),wrap('landnam',child)],'landnam/child');
 assert.deepEqual(result,doc('child',{playable:true,repeatable:false,locationRules:{exclude:['Earth'],include:['Mars']},actions:{x:{a:3,b:2},y:[9]},cargo:null}));
 assert.equal(parent.actions.x.a,1);
 for(const ds of [[wrap('landnam',doc('child',{extends:'missing'}))],[wrap('landnam',doc('a',{extends:'b'})),wrap('landnam',doc('b',{extends:'a'}))],[wrap('landnam',doc('a')),wrap('landnam',doc('a'))],[wrap('landnam',doc('p',{kind:'scene'})),wrap('landnam',doc('a',{extends:'p'}))]])assert.throws(()=>resolveSSJSON(ds,'landnam/a'));
});
test('availability vs timer independent',()=>{
 const d=validateSSJSON(doc('timed',{repeatable:false,availability:{startsAt:'2027-01-01T00:00:00Z',endsAt:'2027-01-02T00:00:00Z'},timer:{durationSeconds:60}}));
 assert.equal(d.timer.durationSeconds,60);
 assert.throws(()=>validateSSJSON(doc('bad',{availability:{startsAt:'2027-01-02T00:00:00Z',endsAt:'2027-01-01T00:00:00Z'}})));
 assert.throws(()=>validateSSJSON(doc('bad',{timer:{durationSeconds:0}})));
});
test('runtime adapter preserves legacy JSON exactly or explicit inert wrapper, never compiles standard intent',()=>{
 const legacy={id:'level-one',sceneId:'scene',actions:[{operation:'two',parameters:{number:1.0,tag:'#text'}}]};
 assert.deepEqual(readAuthoringJSON(JSON.stringify(legacy),{namespace:'landnam',expectedKind:'level'}),legacy);
 const wrapped=doc('level-one',{kind:'level',runtime:legacy});
 assert.deepEqual(readAuthoringJSON('# migrated\n'+JSON.stringify(wrapped),{namespace:'landnam',expectedKind:'level'}),legacy);
 assert.throws(()=>readAuthoringJSON(source('landnam/mining-starter'),{namespace:'landnam',expectedKind:'mission'}),/not executable/);
 assert.throws(()=>readAuthoringJSON(JSON.stringify(doc('other',{kind:'level',runtime:legacy}))),/wrapper id/);
 assert.throws(()=>parseSSJSON('{"$format":"ssjson/0.1","id":"x","kind":"level","runtime":{"x":$context.origin}}'),/runtime payload/);
});
test('typed scene membership references definition not inheritance, validates bounds/parent cycles',()=>{
 const root=doc('sample',{kind:'scene',nodes:[{id:'rover',definition:'hm/rover',parent:null},{id:'wheel',definition:'hm/wheel',parent:'rover',transform:{position:[1,0,0],rotation:[0,0,0],scale:[1,1,1]},parameters:{gridX:1}}]});
 const defs=[wrap('hm',doc('rover',{kind:'entity'})),wrap('hm',doc('wheel',{kind:'component'})),wrap('hm',root)];
 assert.deepEqual(resolveSSJSON(defs,'hm/sample'),root);
 assert.throws(()=>resolveSSJSON([wrap('hm',root)],'hm/sample'),/missing entity/);
 for(const nodes of [[{id:'x',definition:'hm/wheel',parent:'x'}],[{id:'x',definition:'hm/wheel',parent:'missing'}],[{id:'x',definition:'hm/wheel',parent:null},{id:'x',definition:'hm/wheel',parent:null}],[{id:'x',definition:'hm/wheel',parent:null,transform:{scale:[1,0,1]}}]])assert.throws(()=>validateSSJSON(doc('bad',{kind:'scene',nodes})));
});
test('all registry docs resolve, asset and tree links match, no scientific answers embedded',()=>{
 const assets=new Set(catalog.assets.map(a=>a.id));assert.equal(assets.size,catalog.assets.length);
 for(const e of catalog.entries){
  const d=documents.find(x=>x.namespace===e.namespace&&x.document.id===e.id).document;
  assert.equal(d.kind,e.kind);assert.ok(e.category.length);assert.ok(['planned','standard'].includes(e.status));
  const resolved=resolveSSJSON(documents,e.namespace+'/'+e.id);
  if(resolved.assetId)assert.ok(assets.has(resolved.assetId));
  for(const node of resolved.nodes??[])if(node.assetId)assert.ok(assets.has(node.assetId));
  if(e.namespace==='minii')assert.ok(!JSON.stringify(d).includes('answer'));
 }
 const hm=resolveSSJSON(documents,'hm/starter-rover-reference');
 assert.equal(hm.nodes.filter(n=>n.parent==='starter-rover').length,6);
 const landnam=resolveSSJSON(documents,'landnam/earth-launchpad-reference');
 assert.equal(landnam.nodes.find(n=>n.id==='upper').parent,'explorer');
 for(const file of ['schema/ssjson-0.1.schema.json','editor/ssjson.tmLanguage.json','editor/language-configuration.json','editor/ssjson-dark.json','editor/ssjson-light.json','editor/package.json'])assert.ok(JSON.parse(fs.readFileSync(new URL(file,root),'utf8')));
});
