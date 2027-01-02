/** Versioned authoring contracts. These operate on the existing SSJSON grammar
 * and inheritance resolver; they never write inventory, issue receipts, validate
 * scientific evidence, or grant rewards. */
import { resolveSSJSON } from './index.mjs';
export const CRAFT_CONTRACT = 'takeon/crafting/1';
export const COMMUNITY_CONTRACT = 'takeon/community/1';
const TYPES = new Map([
 ['craft-item','component'], ['craft-station','entity'], ['craft-recipe','workflow'],
 ['community-event','mission'], ['community-mission','mission']
]);
const GAME = new Set(['landnam','minii']);
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const QUALIFIED = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const opaque = x=>typeof x==='string'&&x.length>0&&x.length<=200&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/.test(x);
const fail=(where,message)=>{throw new TypeError(where+': '+message)};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,required,where)=>{
 if(!object(x)||required.some(k=>!Object.hasOwn(x,k))||Object.keys(x).some(k=>!required.includes(k)))fail(where,'expected only '+required.join(', '));
};
const positive=(x,where)=>{if(!Number.isSafeInteger(x)||x<1||x>1_000_000)fail(where,'expected positive whole count ≤ 1,000,000')};
const count=(x,where)=>{if(!Number.isSafeInteger(x)||x<0||x>1_000_000)fail(where,'expected whole count from 0 to 1,000,000')};
const qualified=(x,where)=>{if(typeof x!=='string'||!QUALIFIED.test(x))fail(where,'expected namespace/id')};
const token=(x,where)=>{if(typeof x!=='string'||!ID.test(x))fail(where,'expected stable lower-case kebab ID')};
const games=(x,where)=>{
 if(!Array.isArray(x)||x.length===0||x.some(v=>!GAME.has(v))||new Set(x).size!==x.length)fail(where,'expected unique nonempty game list (landnam/minii)');
};
const refList=(x,where,min=1,max=32)=>{
 if(!Array.isArray(x)||x.length<min||x.length>max||new Set(x).size!==x.length)fail(where,'expected '+min+'–'+max+' unique references');
 x.forEach(v=>qualified(v,where));
};
const utc=(x,where)=>{
 if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().replace('.000Z','Z')!==x)fail(where,'expected exact UTC timestamp');
};
const gameSetWithin=(child,parent,where)=>{if(child.some(x=>!parent.includes(x)))fail(where,'definition unavailable in a requested game')};
const contract=(p,expected,where)=>{if(p.contract!==expected)fail(where+'.contract','unsupported contract version; expected '+expected)};
function stack(x,where){exact(x,['item','quantity'],where);qualified(x.item,where+'.item');positive(x.quantity,where+'.quantity')}
function stacks(x,where){if(!Array.isArray(x)||x.length<2||x.length>4)fail(where,'recipes require 2–4 distinct inputs');x.forEach((a,i)=>stack(a,where+'['+i+']'));if(new Set(x.map(a=>a.item)).size!==x.length)fail(where,'duplicate ingredient')}
function validateType(id,doc){
 const type=doc.type,p=doc.parameters;
 if(doc.kind!==TYPES.get(type)||doc.runtime!==undefined)fail(id,'wrong SSJSON kind or legacy runtime on content definition');
 if(!object(p))fail(id+'.parameters','expected parameters');
 if(type==='craft-item'){
  exact(p,['contract','games','unit'],id);contract(p,CRAFT_CONTRACT,id);games(p.games,id+'.games');if(p.unit!=='count')fail(id+'.unit','craft inventory uses an explicit count unit');
 }else if(type==='craft-station'){
  exact(p,['contract','games','inventoryOwner'],id);contract(p,CRAFT_CONTRACT,id);games(p.games,id+'.games');if(p.inventoryOwner!=='game')fail(id+'.inventoryOwner','inventory must remain game-owned');
 }else if(type==='craft-recipe'){
  exact(p,['contract','games','station','inputs','output'],id);contract(p,CRAFT_CONTRACT,id);games(p.games,id+'.games');qualified(p.station,id+'.station');stacks(p.inputs,id+'.inputs');stack(p.output,id+'.output');
  if(p.inputs.some(x=>x.item===p.output.item))fail(id+'.output','output must differ from inputs');
 }else if(type==='community-event'){
  exact(p,['contract','revision','games','missionIds','targets'],id);contract(p,COMMUNITY_CONTRACT,id);positive(p.revision,id+'.revision');games(p.games,id+'.games');refList(p.missionIds,id+'.missionIds');
  exact(p.targets,['game','science'],id+'.targets');count(p.targets.game,id+'.targets.game');count(p.targets.science,id+'.targets.science');if(!p.targets.game&&!p.targets.science)fail(id+'.targets','at least one target must be positive');
  exact(doc.availability,['startsAt','endsAt'],id+'.availability');utc(doc.availability.startsAt,id+'.startsAt');utc(doc.availability.endsAt,id+'.endsAt');
  if(doc.availability.endsAt<=doc.availability.startsAt)fail(id+'.availability','end must follow start');
 }else if(type==='community-mission'){
  exact(p,['contract','revision','games','campaignId','evidence'],id);contract(p,COMMUNITY_CONTRACT,id);positive(p.revision,id+'.revision');games(p.games,id+'.games');qualified(p.campaignId,id+'.campaignId');
  const e=p.evidence;if(!object(e))fail(id+'.evidence','expected typed evidence');
  if(e.kind==='game'){exact(e,['kind','activityId'],id+'.evidence');token(e.activityId,id+'.activityId')}
  else if(e.kind==='science'){exact(e,['kind','evidenceKind'],id+'.evidence');token(e.evidenceKind,id+'.evidenceKind')}
  else fail(id+'.evidence.kind','game or science only');
 }
}
/** Validate the supplied full authoring catalog, including inherited defaults.
 * Result is a fresh map of only these contracts, not a registry migration. */
export function validateContentCatalog(documents){
 if(!Array.isArray(documents)||documents.length>512)fail('catalog','expected at most 512 documents in this bounded content catalog');
 const content=new Map();
 for(const entry of documents){
  const id=entry?.namespace+'/'+entry?.document?.id,doc=resolveSSJSON(documents,id);
  if(!TYPES.has(doc.type)){if(typeof doc.parameters?.contract==='string'&&/^(takeon\/crafting|takeon\/community)\//.test(doc.parameters.contract)||typeof doc.type==='string'&&/^(craft-|community-)/.test(doc.type))fail(id,'unknown content contract type '+doc.type);continue}
  validateType(id,doc);content.set(id,doc);
 }
 const find=(id,type,where)=>{
  const d=content.get(id);if(!d||d.type!==type)fail(where,'unknown or wrong type reference '+id);return d;
 };
 for(const [id,doc] of content){
  const p=doc.parameters;
  if(doc.type==='craft-recipe'){
   gameSetWithin(p.games,find(p.station,'craft-station',id+'.station').parameters.games,id+'.station');
   for(const x of [...p.inputs,p.output])gameSetWithin(p.games,find(x.item,'craft-item',id+'.item').parameters.games,id+'.item');
  }else if(doc.type==='community-event'){
   const kinds=new Set();
   for(const missionId of p.missionIds){
    const m=find(missionId,'community-mission',id+'.missionIds'),q=m.parameters;
    if(q.campaignId!==id)fail(id+'.missionIds','mission belongs to another campaign');
    gameSetWithin(q.games,p.games,id+'.missionIds');kinds.add(q.evidence.kind);
    if(m.availability){const a=m.availability;
     if((a.startsAt&&a.startsAt<doc.availability.startsAt)||(a.endsAt&&a.endsAt>doc.availability.endsAt))fail(missionId+'.availability','mission window outside campaign');
    }
   }
   if(p.targets.game&&!kinds.has('game')||p.targets.science&&!kinds.has('science'))fail(id+'.missionIds','positive targets require separate game and real-science mission definitions');
  }else if(doc.type==='community-mission'){
   const event=find(p.campaignId,'community-event',id+'.campaignId');
   if(!event.parameters.missionIds.includes(id))fail(id+'.campaignId','campaign does not list this mission');
  }
 }
 return content;
}
/** Pure illustrative delta, not an inventory API. Host must apply atomically to
 * its own inventory, verify unlocks/station use and prevent concurrent spends. */
export function planCraft(catalog,{gameId,recipeId,inventory}){
 if(!GAME.has(gameId)||inventory?.gameId!==gameId||!object(inventory.items))fail('inventory','inventory belongs to a different game');
 const recipe=catalog.get(recipeId);if(recipe?.type!=='craft-recipe'||!recipe.parameters.games.includes(gameId))fail('recipe','not available in this game');
 for(const [id,n] of Object.entries(inventory.items)){
  const item=catalog.get(id);if(item?.type!=='craft-item'||!item.parameters.games.includes(gameId)||!Number.isSafeInteger(n)||n<0)fail('inventory.'+id,'unknown game item or invalid count');
 }
 const p=recipe.parameters,delta={};for(const input of p.inputs){
  if((inventory.items[input.item]??0)<input.quantity)fail('inventory.'+input.item,'insufficient count');delta[input.item]=-input.quantity;
 }
 if(!Number.isSafeInteger((inventory.items[p.output.item]??0)+p.output.quantity))fail('inventory.'+p.output.item,'output count overflow');
 delta[p.output.item]=p.output.quantity;
 return {gameId,recipeId,stationId:p.station,delta};
}
/** Pure trusted-record projection; not an authorization, receipt issuance,
 * science decision or reward ledger. The authenticated backend supplies the
 * resolvers; absent/failed resolvers never count evidence. */
export function projectCommunityReceipts(catalog,records,{verifyGameReceipt,verifyScienceReceipt}={}){
 const accepted=[],rejected=[],seen=new Map(),seenScienceRequests=new Map(),totals={};
 if(!Array.isArray(records)||records.length>10000)fail('receipts','expected at most 10,000 trusted candidate records');
 for(const [i,r] of records.entries()){
  try{
   exact(r,['version','campaignId','campaignRevision','missionId','missionRevision','gameId','ownerId','occurredAt','evidence'],'receipt');
   if(r.version!==1||!opaque(r.ownerId)||!GAME.has(r.gameId))fail('receipt','invalid version, owner or game');
   utc(r.occurredAt,'receipt.occurredAt');
   const event=catalog.get(r.campaignId),mission=catalog.get(r.missionId);
   if(event?.type!=='community-event'||mission?.type!=='community-mission')fail('receipt','unknown event or mission');
   const a=event.availability,p=event.parameters,m=mission.parameters;
   if(r.campaignRevision!==p.revision||r.missionRevision!==m.revision||m.campaignId!==r.campaignId||!p.missionIds.includes(r.missionId)||!m.games.includes(r.gameId))fail('receipt','mismatched campaign/mission revision, binding or game');
   if(r.occurredAt<a.startsAt||r.occurredAt>=a.endsAt||mission.availability?.startsAt&&r.occurredAt<mission.availability.startsAt||mission.availability?.endsAt&&r.occurredAt>=mission.availability.endsAt)fail('receipt','outside UTC event window');
   const e=r.evidence;if(!object(e)||e.kind!==m.evidence.kind)fail('evidence','does not match mission evidence type');
   let key,proof,scienceRequestKey;
   if(e.kind==='game'){
    exact(e,['kind','receiptId','activityId'],'evidence');if(!opaque(e.receiptId)||e.activityId!==m.evidence.activityId)fail('evidence','invalid game receipt or activity');
    // Game IDs namespace fictional activity receipts. Authenticated verifier
    // establishes owner, issuance, activity and occurrence; not this module.
    key='game:'+r.gameId+':'+e.receiptId;
    proof=verifyGameReceipt?.(r);
   }else{
    exact(e,['kind','receipt','evidenceKind'],'evidence');
    // Existing public ScienceReceipt shape from go/shared_contract.go. Status
    // is backend-authored and not interpreted locally.
    const x=e.receipt;exact(x,['version','receiptId','challengeId','requestId','status','training'],'scienceReceipt');
    if(x.version!==1||![x.receiptId,x.challengeId,x.requestId,x.status].every(opaque)||x.training!==false||e.evidenceKind!==m.evidence.evidenceKind)fail('scienceReceipt','invalid or training science receipt');
    key='science:'+x.receiptId;scienceRequestKey=JSON.stringify([r.ownerId,x.requestId]);
    proof=verifyScienceReceipt?.(r);
   }
   // Require a synchronous affirmative authenticated-verifier decision. Science
   // verifier checks observed (not synthetic), private validation and ownership.
   if(proof!==true){if(proof&&typeof proof.then==='function')Promise.resolve(proof).catch(()=>{});fail('receipt','trusted evidence verification unavailable or denied')}
   const prior=seen.get(key);
   if(prior){
    if(prior.ownerId!==r.ownerId||prior.campaignId!==r.campaignId||prior.missionId!==r.missionId||
       prior.campaignRevision!==r.campaignRevision||prior.missionRevision!==r.missionRevision||
       (e.kind==='science'&&(prior.evidence.receipt.challengeId!==e.receipt.challengeId||prior.evidence.receipt.requestId!==e.receipt.requestId||prior.evidence.evidenceKind!==e.evidenceKind)))fail('receipt','conflicting replay');
    fail('receipt','duplicate receipt');
   }
   if(scienceRequestKey&&seenScienceRequests.has(scienceRequestKey))fail('receipt','conflicting science request replay');
   seen.set(key,r);if(scienceRequestKey)seenScienceRequests.set(scienceRequestKey,key);accepted.push({key,...r});
   const count=totals[r.campaignId]??={game:0,science:0};count[e.kind]++;
  }catch(error){rejected.push({index:i,reason:String(error.message)})}
 }
 return {accepted,rejected,totals};
}
