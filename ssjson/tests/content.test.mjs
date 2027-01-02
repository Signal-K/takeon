import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSSJSON} from '../index.mjs';
import {validateContentCatalog,planCraft,projectCommunityReceipts,CRAFT_CONTRACT,COMMUNITY_CONTRACT} from '../content.mjs';
const base=new URL('../examples/shared-content/',import.meta.url);
const fixtures=()=>JSON.parse(readFileSync(new URL('catalog.json',base),'utf8')).map(e=>({namespace:e.namespace,document:parseSSJSON(readFileSync(new URL(e.path,base),'utf8'))}));
const get=(rows,id)=>rows.find(x=>x.namespace+'/'+x.document.id===id)?.document;
const clone=x=>structuredClone(x);
const event='shared/research-fixture-week';
const makeRecord=(gameId,missionId,evidence,over={})=>({version:1,campaignId:event,campaignRevision:1,missionId,missionRevision:1,gameId,ownerId:'owner-1',occurredAt:'2020-01-05T00:00:00Z',evidence,...over});
const game=(receiptId,activityId)=>({kind:'game',receiptId,activityId});
const science=(receiptId='receipt-1',training=false,status='accepted')=>({kind:'science',evidenceKind:'asteroid-track',receipt:{version:1,receiptId,challengeId:'challenge-1',requestId:'request-1',status,training}});
const verified={verifyGameReceipt:r=>r.ownerId==='owner-1',verifyScienceReceipt:r=>r.ownerId==='owner-1'&&r.evidence.receipt.status==='accepted'};

test('shared SSJSON crafting fixture resolves and produces only a game-scoped read-only plan',()=>{
 const docs=fixtures(),before=JSON.stringify(docs),catalog=validateContentCatalog(docs);
 assert.equal(catalog.size,10);assert.equal(catalog.get('shared/scanner').parameters.contract,CRAFT_CONTRACT);
 const inventory={gameId:'landnam',items:{'shared/housing':1,'shared/sensor':2,'shared/circuit':1}};
 const invBefore=clone(inventory),plan=planCraft(catalog,{gameId:'landnam',recipeId:'shared/scanner-recipe',inventory});
 assert.deepEqual(plan,{gameId:'landnam',recipeId:'shared/scanner-recipe',stationId:'shared/workbench',delta:{'shared/housing':-1,'shared/sensor':-1,'shared/circuit':-1,'shared/scanner':1}});
 assert.deepEqual(inventory,invBefore);assert.equal(JSON.stringify(docs),before);
 assert.throws(()=>planCraft(catalog,{gameId:'minii',recipeId:'shared/scanner-recipe',inventory}),/different game/);
 const mini=clone(inventory);mini.gameId='minii';assert.equal(planCraft(catalog,{gameId:'minii',recipeId:'shared/scanner-recipe',inventory:mini}).gameId,'minii');
 assert.throws(()=>planCraft(catalog,{gameId:'landnam',recipeId:'shared/scanner-recipe',inventory:{gameId:'landnam',items:{'shared/housing':1}}}),/insufficient/);
 assert.throws(()=>planCraft(catalog,{gameId:'landnam',recipeId:'shared/scanner-recipe',inventory:{gameId:'landnam',items:{...inventory.items,'shared/scanner':Number.MAX_SAFE_INTEGER}}}),/overflow/);
});

test('existing SSJSON inheritance supplies shared item defaults without a second schema',()=>{
 const docs=fixtures();
 docs.push({namespace:'minii',document:parseSSJSON('{"$format":"ssjson/0.1","id":"sensor-v2","kind":"component","extends":"shared/sensor","title":"Sensor variant"}')});
 const catalog=validateContentCatalog(docs);assert.deepEqual(catalog.get('minii/sensor-v2').parameters,{contract:CRAFT_CONTRACT,games:['landnam','minii'],unit:'count'});
 const bad=clone(docs);get(bad,'minii/sensor-v2').extends='shared/unknown';assert.throws(()=>validateContentCatalog(bad),/missing document/);
 const cycle=clone(docs);get(cycle,'shared/sensor').extends='minii/sensor-v2';assert.throws(()=>validateContentCatalog(cycle),/cycle/);
 const duplicate=clone(docs);duplicate.push(clone(duplicate[0]));assert.throws(()=>validateContentCatalog(duplicate),/duplicate document id/);
});

test('invalid recipe references, type, count units and 2–4 input policy reject',()=>{
 const checks=[
  [x=>{get(x,'shared/scanner-recipe').parameters.inputs.pop();get(x,'shared/scanner-recipe').parameters.inputs.pop()},/2–4/],
  [x=>{const p=get(x,'shared/scanner-recipe').parameters;p.inputs.push(clone(p.inputs[0]))},/duplicate ingredient/],
  [x=>{get(x,'shared/scanner-recipe').parameters.inputs[0].item='shared/missing'},/unknown or wrong type/],
  [x=>{get(x,'shared/scanner-recipe').parameters.inputs[0].quantity=0},/positive whole count/],
  [x=>{get(x,'shared/scanner-recipe').parameters.inputs[0].quantity=1.5},/positive whole count/],
  [x=>{get(x,'shared/scanner-recipe').parameters.output.item='shared/housing'},/output must differ/],
  [x=>{get(x,'shared/scanner-recipe').parameters.station='shared/sensor'},/unknown or wrong type/],
  [x=>{get(x,'shared/sensor').parameters.unit='kg'},/count unit/],
  [x=>{get(x,'shared/sensor').parameters.games=['minii']},/unavailable in a requested game/],
  [x=>{get(x,'shared/scanner-recipe').parameters.contract='takeon/crafting/2'},/unsupported contract version/],
  [x=>{get(x,'shared/workbench').parameters.inventoryOwner='shared'},/game-owned/],
  [x=>{get(x,'shared/sensor').kind='scene'},/wrong SSJSON kind/],
  [x=>{get(x,'shared/sensor').type='craft-itme'},/unknown content contract type/]
 ];
 for(const [mutate,pattern] of checks){const docs=fixtures();mutate(docs);assert.throws(()=>validateContentCatalog(docs),pattern)}
});

test('event and mission type, IDs, window and game binding are strict',()=>{
 const catalog=validateContentCatalog(fixtures());assert.equal(catalog.get(event).parameters.contract,COMMUNITY_CONTRACT);
 for(const [change,pattern] of [
  [x=>{get(x,event).availability.endsAt='2020-01-04T00:00:00Z'},/end must follow start/],
  [x=>{delete get(x,event).availability.endsAt},/expected only/],
  [x=>{get(x,event).parameters.missionIds.push('shared/missing')},/unknown or wrong type/],
  [x=>{get(x,event).parameters.missionIds.push('shared/track-fixture')},/unique/],
  [x=>{get(x,event).parameters.games=['landnam']},/unavailable/],
  [x=>{get(x,'shared/track-fixture').parameters.campaignId='shared/other'},/another campaign|unknown/],
  [x=>{get(x,'shared/track-fixture').parameters.evidence={kind:'game',activityId:'not-science'}},/separate game and real-science/],
  [x=>{get(x,'minii/route-fixture').availability={startsAt:'2020-01-04T00:00:00Z'}},/outside campaign/],
  [x=>{get(x,'shared/track-fixture').parameters.evidence={kind:'science',evidenceKind:'asteroid-track',answer:'true'}},/expected only/]
 ]){const docs=fixtures();change(docs);assert.throws(()=>validateContentCatalog(docs),pattern)}
});

test('trusted projection deduplicates the same science receipt across games, while game inventories and activity receipts are separate',()=>{
 const catalog=validateContentCatalog(fixtures());
 const list=[
  makeRecord('landnam','landnam/survey-fixture',game('game-1','survey-completion')),
  makeRecord('minii','minii/route-fixture',game('game-1','route-completion')),
  makeRecord('landnam','shared/track-fixture',science()),
  makeRecord('minii','shared/track-fixture',science()),
  makeRecord('landnam','landnam/survey-fixture',game('game-1','survey-completion'))
 ];
 const before=clone(list),result=projectCommunityReceipts(catalog,list,verified);
 assert.deepEqual(result.totals,{[event]:{game:2,science:1}});
 assert.deepEqual(result.accepted.map(r=>r.key),['game:landnam:game-1','game:minii:game-1','science:receipt-1']);
 assert.equal(result.rejected.length,2);assert(result.rejected.every(r=>r.reason.includes('duplicate receipt')));
 assert.deepEqual(list,before);
});
test('unverified, training, pending, wrong evidence type, version, owner and UTC end boundary count nothing',()=>{
 const catalog=validateContentCatalog(fixtures()),ok=makeRecord('minii','shared/track-fixture',science());
 assert.equal(projectCommunityReceipts(catalog,[ok]).accepted.length,0);
 assert.equal(projectCommunityReceipts(catalog,[ok],{verifyScienceReceipt:()=>Promise.resolve(true)}).accepted.length,0);
 const bad=[
  makeRecord('landnam','shared/track-fixture',game('fiction','survey-completion')),
  makeRecord('minii','shared/track-fixture',science('training',true)),
  makeRecord('minii','shared/track-fixture',science('pending',false,'pending')),
  {...ok,occurredAt:'2020-01-12T00:00:00Z'},
  {...ok,occurredAt:'2020-01-04T23:59:59Z'},
  {...ok,campaignRevision:2},{...ok,missionRevision:2},{...ok,ownerId:'owner-2'},
  {...ok,gameId:'hm'},{...ok,version:2}
 ];
 const result=projectCommunityReceipts(catalog,bad,verified);assert.equal(result.accepted.length,0);assert.equal(result.rejected.length,bad.length);
});
test('conflicting replay with a verified differently bound owner or mission is rejected, not awarded',()=>{
 const c=validateContentCatalog(fixtures()),a=makeRecord('minii','shared/track-fixture',science()),b={...a,gameId:'landnam',ownerId:'other-verified-owner'};
 const r=projectCommunityReceipts(c,[a,b],{verifyScienceReceipt:()=>true});assert.equal(r.accepted.length,1);assert.match(r.rejected[0].reason,/conflicting replay/);
});
test('zero science target is allowed for game-only event without implying scientific progress or rewards',()=>{
 const docs=fixtures();get(docs,event).parameters.targets.science=0;
 get(docs,event).parameters.missionIds=get(docs,event).parameters.missionIds.filter(x=>x!=='shared/track-fixture');
 docs.splice(docs.findIndex(x=>x.document.id==='track-fixture'),1);
 assert.equal(validateContentCatalog(docs).get(event).parameters.targets.science,0);
});
test('the same observed receipt cannot be counted twice by relabeling it under another campaign',()=>{
 const docs=fixtures(),second='shared/research-another-week',mission2='shared/track-another-week';
 const e=clone(get(docs,event));e.id='research-another-week';e.parameters.missionIds=[mission2];e.parameters.targets.game=0;
 // A synthetic test overlap ensures the time check alone would not reject the replay.
 const m=clone(get(docs,'shared/track-fixture'));m.id='track-another-week';m.parameters.campaignId=second;
 docs.push({namespace:'shared',document:e},{namespace:'shared',document:m});const c=validateContentCatalog(docs);
 const a=makeRecord('minii','shared/track-fixture',science()),b=makeRecord('landnam',mission2,science(),{campaignId:second});
 const r=projectCommunityReceipts(c,[a,b],verified);assert.deepEqual(r.totals,{[event]:{game:0,science:1}});assert.match(r.rejected[0].reason,/conflicting replay/);
});
test('extension catalog composes with existing published standards',()=>{
 const index=JSON.parse(readFileSync(new URL('../registry.json',import.meta.url),'utf8'));
 const originals=index.entries.map(e=>({namespace:e.namespace,document:parseSSJSON(readFileSync(new URL('../'+e.path,import.meta.url),'utf8'))}));
 assert.equal(validateContentCatalog([...originals,...fixtures()]).size,10);
});
test('source challenge/request binding and request replay reject inconsistent science receipt IDs',()=>{
 const c=validateContentCatalog(fixtures()),a=makeRecord('minii','shared/track-fixture',science());
 const changedChallenge=clone(a);changedChallenge.gameId='landnam';changedChallenge.evidence.receipt.challengeId='other-challenge';
 const reissued=clone(a);reissued.gameId='landnam';reissued.evidence.receipt.receiptId='new-receipt-same-request';
 const result=projectCommunityReceipts(c,[a,changedChallenge,reissued],verified);
 assert.equal(result.accepted.length,1);assert.match(result.rejected[0].reason,/conflicting replay/);assert.match(result.rejected[1].reason,/conflicting science request replay/);
});
