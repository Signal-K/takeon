/** Game-owned, source-linked authoring transactions. No I/O, eval or remote write. */
import {inspectSSJSONSource,parseSSJSON,resolveSSJSON} from './index.mjs';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=msg=>{throw new TypeError(msg)};
const safeKey=/^[a-zA-Z][a-zA-Z0-9_-]*$/;
const blocked=new Set(['__proto__','prototype','constructor']);
const primitive=x=>typeof x==='boolean'||typeof x==='string'||(typeof x==='number'&&Number.isFinite(x));
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const merge=(base,override)=>Object.fromEntries([...new Set([...Object.keys(base??{}),...Object.keys(override??{})])].map(k=>[k,own(override??{},k)?(obj(base?.[k])&&obj(override[k])?merge(base[k],override[k]):clone(override[k])):clone(base[k])]));
function validateRule(rule,value){
 if(!rule||!['number','integer','boolean','string','enum'].includes(rule.type))fail('No registered property');
 if(!primitive(value))fail('Property must be a finite primitive');
 if(rule.type==='number'||rule.type==='integer'){
  if(typeof value!=='number'||(rule.type==='integer'&&!Number.isSafeInteger(value))||(rule.min!==undefined&&value<rule.min)||(rule.max!==undefined&&value>rule.max))fail('Property outside registered numeric range');
 }else if(rule.type==='boolean'&&typeof value!=='boolean')fail('Expected boolean');
 else if(rule.type==='string'&&(typeof value!=='string'||value.length>(rule.maxLength??256)))fail('Expected bounded string');
 else if(rule.type==='enum'&&(!Array.isArray(rule.values)||!rule.values.includes(value)))fail('Invalid registered enum');
}
const spanAt=(spans,path)=>spans.get(JSON.stringify(path));
function insertProperty(source,span,entries,key,value){
 // Inserting immediately after the opening brace preserves every old
 // comment and trailing token; the comma belongs to the new element.
 if(!span||source[span.start]!=='{')fail('Expected editable authored object');
 const prefix=JSON.stringify(key)+': '+JSON.stringify(value)+(entries? ', ': '');
 return {start:span.start+1,end:span.start+1,text:prefix};
}
export class SceneAuthoringSession {
 #sources; #namespace; #schemas; #selection=null; #revision=0; #undo=[]; #redo=[]; #sandbox=null;
 constructor({namespace,sources,schemas}){
  if(!Array.isArray(sources)||sources.length>1024||!obj(schemas))fail('Invalid authored project');
  this.#namespace=namespace;this.#schemas=clone(schemas);
  this.#sources=new Map;
  for(const entry of sources){
   if(typeof entry.path!=='string'||!entry.path.endsWith('.ssjson')||entry.path.startsWith('/')||entry.path.includes('\\')||entry.path.split('/').some(p=>!p||p==='.'||p==='..')||this.#sources.has(entry.path))fail('Invalid source path');
   const document=parseSSJSON(entry.source);this.#sources.set(entry.path,{namespace:entry.namespace??namespace,source:entry.source,document});
  }
  this.#validate(this.#sources);
 }
 #catalog(sources=this.#sources){return [...sources.values()].map(({namespace,document})=>({namespace,document}));}
 #validate(sources){const c=this.#catalog(sources);if(c.length)resolveSSJSON(c,c[0].namespace+'/'+c[0].document.id);}
 get revision(){return this.#revision}
 get files(){return [...this.#sources].map(([path,x])=>({path,id:x.document.id,kind:x.document.kind}));}
 source(path){const f=this.#sources.get(path);if(!f)fail('Unknown source');return f.source;}
 inspect(path){return this.#inspect(path,this.#sources);}
 #inspect(path,sources){
  const f=sources.get(path);if(!f||f.document.kind!=='scene')fail('Select a scene file');
  const catalog=this.#catalog(sources);const scene=resolveSSJSON(catalog,f.namespace+'/'+f.document.id);
  const {document,spans}=inspectSSJSONSource(f.source);
  const authored=new Map((document.nodes??[]).map((node,i)=>[node.id,spanAt(spans,['nodes',i])]));
  return {sceneId:f.namespace+'/'+scene.id,nodes:(scene.nodes??[]).map(node=>{
    const definition=resolveSSJSON(catalog,node.definition);const defaults=definition.parameters??{};
    const parameters=merge(defaults,node.parameters??{});
    const schema=own(this.#schemas,node.definition)?this.#schemas[node.definition]:{};
    const properties=Object.entries(schema).filter(([key])=>safeKey.test(key)&&!blocked.has(key)).map(([key,rule])=>({key,rule:clone(rule),value:parameters[key],origin:own(node.parameters??{},key)?'instance':own(defaults,key)?'definition':'unset'}));
    return {id:node.id,parent:node.parent,sourceRange:authored.get(node.id)??null,definition:node.definition,title:definition.title??definition.id,transform:clone(node.transform??{}),parameters,properties};
  })};
 }
 select(path,nodeId){const scene=this.inspect(path);if(!scene.nodes.some(x=>x.id===nodeId))fail('Unknown scene node');this.#selection={path,nodeId};return this.selection();}
 selection(){return this.#selection?{...this.#selection}:null}
 /** Create a detached authored scene draft with an explicit source identity.
  * It has no repo write, session mutation, gameplay status or automatic renderer binding. */
 draftSceneFromTemplate({templatePath,path,id}){
  const source=this.#sources.get(templatePath);
  if(!source||source.document.kind!=='scene'||own(source.document,'runtime'))fail('Choose an authored scene template');
  if(typeof path!=='string'||!path.endsWith('.ssjson')||path.startsWith('/')||path.includes('\\')||path.split('/').some(p=>!p||p==='.'||p==='..')||this.#sources.has(path))fail('Invalid or existing draft path');
  if(typeof id!=='string'||id===source.document.id)fail('New scene identity is required');
  const {spans}=inspectSSJSONSource(source.source),range=spanAt(spans,['id']);
  if(!range)fail('Template identity has no authored source span');
  const text=source.source.slice(0,range.start)+JSON.stringify(id)+source.source.slice(range.end);
  const document=parseSSJSON(text),candidate=new Map(this.#sources);
  candidate.set(path,{namespace:source.namespace,source:text,document});this.#validate(candidate);
  const scene=this.#inspect(path,candidate);
  for(const node of scene.nodes)for(const property of node.properties)if(property.value!==undefined)validateRule(property.rule,property.value);
  return {kind:'scene-draft',path,id,source:text,templatePath,templateSceneId:source.namespace+'/'+source.document.id,sceneId:scene.sceneId,previewStatus:'requires-host-binding',scene};
 }
 /** Runtime IDs must be supplied by trusted host, never inferred from display text. */
 diagnostics(path,snapshot,bindings){
  const scene=this.inspect(path);if(!Array.isArray(snapshot?.entities)||!Array.isArray(bindings))fail('Invalid runtime snapshot/bindings');
  if(bindings.length>1024||snapshot.entities.length>4096)fail('Runtime snapshot exceeds limits');
  const byNode=new Map,byRuntime=new Map;
  for(const e of snapshot.entities){if(typeof e.id!=='string'||byRuntime.has(e.id))fail('Duplicate runtime identity');byRuntime.set(e.id,e);}
  const bound=new Set;
  for(const b of bindings){if(!scene.nodes.some(x=>x.id===b.nodeId)||byNode.has(b.nodeId)||bound.has(b.runtimeId)||typeof b.runtimeId!=='string')fail('Invalid/duplicate binding');byNode.set(b.nodeId,b.runtimeId);bound.add(b.runtimeId);}
  return {sceneId:scene.sceneId,nodes:scene.nodes.map(n=>{
   const id=byNode.get(n.id),live=byRuntime.get(id);
   return {nodeId:n.id,runtimeId:id??null,status:!id?'unbound':!live?'not-present':'present',runtime:live?clone(live):null};
  }),unmappedRuntimeIds:[...byRuntime.keys()].filter(id=>!bound.has(id))};
 }
 selectRuntime(path,runtimeId,snapshot,bindings){
  const match=this.diagnostics(path,snapshot,bindings).nodes.find(n=>n.runtimeId===runtimeId&&n.status==='present');
  if(!match)fail('Runtime object has no authored binding');return this.select(path,match.nodeId);
 }
 propose({path,nodeId,key,value,baseRevision}){
  if(baseRevision!==this.#revision)fail('Stale source revision');
  if(!safeKey.test(key)||blocked.has(key))fail('Invalid property key');
  const file=this.#sources.get(path);if(!file)fail('Unknown file');
  const node=this.inspect(path).nodes.find(n=>n.id===nodeId);if(!node)fail('Unknown node');
  const property=node.properties.find(p=>p.key===key);validateRule(property?.rule,value);
  const {document,spans}=inspectSSJSONSource(file.source);
  const index=(document.nodes??[]).findIndex(n=>n.id===nodeId);
  if(index<0)fail('Inherited scene membership is read-only; edit its source scene');
  const authored=document.nodes[index], root=['nodes',index];
  let edit;const paramSpan=spanAt(spans,[...root,'parameters']);
  if(own(authored.parameters??{},key)){
   const span=spanAt(spans,[...root,'parameters',key]);
   if(!primitive(authored.parameters[key]))fail('Nonprimitive authored property is read-only');
   edit={...span,text:JSON.stringify(value)};
  }else if(paramSpan)edit=insertProperty(file.source,paramSpan,Object.keys(authored.parameters).length,key,value);
  else edit=insertProperty(file.source,spanAt(spans,root),Object.keys(authored).length,'parameters',{[key]:value});
  const after=file.source.slice(0,edit.start)+edit.text+file.source.slice(edit.end);
  const candidate=new Map(this.#sources);candidate.set(path,{...file,source:after,document:parseSSJSON(after)});this.#validate(candidate);
  return {kind:'property',path,nodeId,key,value,baseRevision,before:file.source,after,range:{start:edit.start,end:edit.end},removed:file.source.slice(edit.start,edit.end),added:edit.text};
 }
 /** Recompute a candidate scene from exact, validated draft text without
  * changing authored source, revision, host state, or undo history. */
 preview(proposal){
  const expected=this.propose(proposal);
  for(const key of ['before','after','removed','added'])if(proposal[key]!==expected[key])fail('Proposal differs from exact preview');
  const f=this.#sources.get(expected.path);const sources=new Map(this.#sources);
  sources.set(expected.path,{...f,source:expected.after,document:parseSSJSON(expected.after)});
  return this.#inspect(expected.path,sources);
 }
 /** Opt-in source draft for a scene's registered parameters and notes. Keep
  * legacy wrappers, identities, scene membership and unrelated metadata immutable. */
 proposeSource({path,text,baseRevision}){
  if(baseRevision!==this.#revision)fail('Stale source revision');
  const file=this.#sources.get(path);if(!file||file.document.kind!=='scene'||own(file.document,'runtime'))fail('Only authored scenes support source editing');
  const doc=parseSSJSON(text),old=file.document;
  const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
  const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
  const fixed=d=>Object.fromEntries(Object.entries(d).filter(([k])=>!['nodes','title','description'].includes(k)));
  if(!same(fixed(doc),fixed(old)))fail('Source mode cannot change scene identity or unrelated metadata');
  const a=old.nodes??[],b=doc.nodes??[];
  if(a.length!==b.length)fail('Structural scene edits require a registered game adapter');
  for(let i=0;i<a.length;i++){
   const x=a[i],y=b[i];const metadata=n=>Object.fromEntries(Object.entries(n).filter(([k])=>k!=='parameters'));
   if(!same(metadata(x),metadata(y)))fail('Structural scene edits require a registered game adapter');
   const rules=own(this.#schemas,x.definition)?this.#schemas[x.definition]:{};
   for(const k of new Set([...Object.keys(x.parameters??{}),...Object.keys(y.parameters??{})])){
    if(same(x.parameters?.[k],y.parameters?.[k]))continue;
    if(!own(rules,k)||!safeKey.test(k)||blocked.has(k))fail('Unregistered editable property: '+k);
    if(own(y.parameters??{},k))validateRule(rules[k],y.parameters[k]);
   }
  }
  const candidate=new Map(this.#sources);candidate.set(path,{...file,source:text,document:doc});this.#validate(candidate);
  const resolved=this.#inspect(path,candidate);
  for(const node of resolved.nodes)for(const p of node.properties)if(p.value!==undefined)validateRule(p.rule,p.value);
  let start=0,end=file.source.length,other=text.length;
  while(start<end&&start<other&&file.source[start]===text[start])start++;
  while(end>start&&other>start&&file.source[end-1]===text[other-1]){end--;other--;}
  return {kind:'source',path,baseRevision,before:file.source,after:text,range:{start,end},removed:file.source.slice(start,end),added:text.slice(start,other)};
 }
 #verifySource(proposal){
  if(proposal.kind!=='source')fail('Expected source proposal');
  const expected=this.proposeSource({path:proposal.path,text:proposal.after,baseRevision:proposal.baseRevision});
  for(const key of ['before','after','removed','added'])if(proposal[key]!==expected[key])fail('Source proposal differs from exact preview');
  if(proposal.range?.start!==expected.range.start||proposal.range?.end!==expected.range.end)fail('Source proposal range differs');
  return expected;
 }
 previewSource(proposal){
  const expected=this.#verifySource(proposal),f=this.#sources.get(expected.path),sources=new Map(this.#sources);
  sources.set(expected.path,{...f,source:expected.after,document:parseSSJSON(expected.after)});
  return this.#inspect(expected.path,sources);
 }
 applySource(proposal){
  const expected=this.#verifySource(proposal);
  if(expected.before===expected.after)return this.#revision;
  this.#replace(expected.path,expected.after);this.#undo.push({path:expected.path,before:expected.before,after:expected.after});this.#redo=[];return this.#revision;
 }
 /** A proposal is inert; the trusted caller must pass back the exact accepted edit. */
 apply(proposal){
  const expected=this.propose(proposal);
  for(const key of ['before','after','removed','added'])if(proposal[key]!==expected[key])fail('Proposal differs from exact preview');
  if(expected.before===expected.after)return this.#revision;
  this.#replace(expected.path,expected.after);this.#undo.push({path:expected.path,before:expected.before,after:expected.after});this.#redo=[];return this.#revision;
 }
 #replace(path,source){const f=this.#sources.get(path);const candidate=new Map(this.#sources);candidate.set(path,{...f,source,document:parseSSJSON(source)});this.#validate(candidate);this.#sources=candidate;this.#revision++;}
 undo(){const edit=this.#undo.pop();if(!edit)return false;this.#replace(edit.path,edit.before);this.#redo.push(edit);return true;}
 redo(){const edit=this.#redo.pop();if(!edit)return false;this.#replace(edit.path,edit.after);this.#undo.push(edit);return true;}
 /** Disposable sandbox state: this never mutates source, accepted diffs or saves. */
 beginSandbox(seed,initial){
  if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)fail('Invalid sandbox seed');
  this.#sandbox={seed,sourceRevision:this.#revision,state:clone(initial)};return this.sandbox();
 }
 sandbox(){return this.#sandbox?clone(this.#sandbox):null}
 updateSandbox(state){if(!this.#sandbox||this.#sandbox.sourceRevision!==this.#revision)fail('Sandbox needs restart after source change');this.#sandbox.state=clone(state);return this.sandbox();}
 discardSandbox(){this.#sandbox=null;}
}

/** Game-specific compatibility adapter for an existing real level wrapper.
 * Only the trusted host's explicit field registry supplies the path and rule;
 * the existing game compiler must validate the complete candidate runtime.
 * This is deliberately not an arbitrary JSON pointer editor. */
export function proposeRuntimeProperty({source,field,value,adapter}){
 const {document,spans}=inspectSSJSONSource(source);
 if(document.kind!=='level'||!document.runtime||document.id!==adapter.id||document.runtime.id!==adapter.id||document.runtime.sceneId!==adapter.sceneId)fail('Runtime identity differs from registered adapter');
 if(!own(adapter.fields,field))fail('Unknown runtime field');
 const spec=adapter.fields[field];validateRule(spec.rule,value);
 const path=spec.path;
 if(!Array.isArray(path)||!path.length||path.length>32||path.some(k=>!(Number.isSafeInteger(k)&&k>=0)&&!(typeof k==='string'&&safeKey.test(k)&&!blocked.has(k))))fail('Invalid registered runtime path');
 let current=document.runtime;for(const key of path){if(current===null||!own(current,key))fail('Bound runtime field missing');current=current[key];}
 if(!primitive(current))fail('Runtime field must be primitive');
 const span=spanAt(spans,['runtime',...path]);if(!span)fail('No source binding');
 const added=JSON.stringify(value),after=source.slice(0,span.start)+added+source.slice(span.end);
 const next=parseSSJSON(after);if(next.runtime.id!==adapter.id||next.runtime.sceneId!==adapter.sceneId)fail('Identity changed');
 const compiled=adapter.compile(clone(next.runtime)); // trusted game-owned compiler, not source code
 return {kind:'runtime-property',id:adapter.id,sceneId:adapter.sceneId,field,value,before:source,after,range:span,removed:source.slice(span.start,span.end),added,compiled};
}
export function acceptRuntimeProperty({currentSource,proposal,adapter}){
 if(currentSource!==proposal.before)fail('Runtime source changed');
 const expected=proposeRuntimeProperty({source:currentSource,field:proposal.field,value:proposal.value,adapter});
 for(const key of ['id','sceneId','after','removed','added'])if(expected[key]!==proposal[key])fail('Runtime proposal differs from exact preview');
 return {source:expected.after,compiled:expected.compiled};
}
