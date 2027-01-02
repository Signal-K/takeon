import { useEffect, useRef, useState, type ReactNode } from 'react';
import { tokenizeSSJSON } from './ssjsonTokens.js';

/** A structural host interface: the editor package does not assume a storage system, parser,
 * a particular game's renderer, or an AI provider. The SSJSON SceneAuthoringSession implements it. */
type Primitive = string | number | boolean;
export type AuthoringProperty = {
  key: string;
  rule: { type: 'number' | 'integer' | 'boolean' | 'string' | 'enum'; min?: number; max?: number; values?: Primitive[]; maxLength?: number };
  value: Primitive | undefined;
  origin: 'instance' | 'definition' | 'unset';
};
export type AuthoringNode = { id: string; parent: string | null; sourceRange?: { start: number; end: number } | null; definition: string; title: string; parameters: Record<string, unknown>; properties: AuthoringProperty[] };
export type AuthoringScene = { sceneId: string; nodes: AuthoringNode[] };
export type AuthoringRequest = { path: string; nodeId: string; key: string; value: Primitive; baseRevision: number };
export type AuthoringProposal = AuthoringRequest & { kind: 'property'; before: string; after: string; removed: string; added: string; range: { start: number; end: number } };
export type AuthoringSourceProposal = {kind:'source';path:string;baseRevision:number;before:string;after:string;range:{start:number;end:number};removed:string;added:string};
export interface SceneWorkbenchSession {
  readonly revision: number;
  readonly files: { path: string; id: string; kind: string }[];
  source(path: string): string;
  inspect(path: string): AuthoringScene;
  select(path: string, nodeId: string): { path: string; nodeId: string };
  propose(request: AuthoringRequest): AuthoringProposal;
  preview?(proposal: AuthoringProposal): AuthoringScene;
  apply(proposal: AuthoringProposal): number;
  proposeSource?(request:{path:string;text:string;baseRevision:number}): AuthoringSourceProposal;
  previewSource?(proposal:AuthoringSourceProposal): AuthoringScene;
  applySource?(proposal:AuthoringSourceProposal): number;
  undo(): boolean;
  redo(): boolean;
}
export type AuthoringAssistantMessage={id:string;role:'user'|'assistant'|'system';text:string};
export type AuthoringAssistantContext={path:string;sceneId:string;nodeId:string|null;revision:number};
export interface AuthoringAssistantAdapter {
  readonly messages: readonly AuthoringAssistantMessage[];
  readonly status?: string;
  send(text:string,context:AuthoringAssistantContext):void|Promise<void>;
}
export interface SceneWorkbenchProps {
  session: SceneWorkbenchSession;
  initialScene: string;
  /** Real game hosts use their renderer here; selections must be mapped to authored IDs
   * via the runtime binding contract, not labels. No terrain-only fallback. */
  renderScene: (scene: AuthoringScene, selected: string | null, selectNode: (id: string) => void) => ReactNode;
  /** Called only after accepting or undoing a validated edit; persistence belongs to the host. */
  onChange?: (path: string, exactSource: string) => void;
  /** Optional already-validated suggestion from a host agent. No simulated model call. */
  suggestion?: AuthoringProposal;
  /** Host-scoped conversation transport. Never grants write or execution capability. */
  assistant?: AuthoringAssistantAdapter;
  workspaceName?: string;
}
export function SceneWorkbench({ session, initialScene, renderScene, onChange, suggestion, assistant, workspaceName="TakeOn" }: SceneWorkbenchProps) {
  const [path, setPath] = useState(initialScene);
  const [scenePath,setScenePath]=useState(initialScene);
  const [tabs,setTabs]=useState([initialScene]);
  const [sceneOpen,setSceneOpen]=useState(false);
  const [assistantOpen,setAssistantOpen]=useState(false);
  useEffect(()=>{setAssistantOpen(window.matchMedia("(min-width:741px) and (min-height:501px)").matches)},[]);
  const [note,setNote]=useState("");
  const [localNotes,setLocalNotes]=useState<AuthoringAssistantMessage[]>([]);
  const [sending,setSending]=useState(false);
  const [cursorOffset,setCursorOffset]=useState(0);
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [, refresh] = useState(0);
  const [pending, setPending] = useState<AuthoringProposal | null>(null);
  const [dismissed, setDismissed] = useState<AuthoringProposal>();
  const [error, setError] = useState('');
  const [sourceDraft,setSourceDraft] = useState<{text:string;baseRevision:number}|null>(null);
  const [sourceProposal,setSourceProposal] = useState<AuthoringSourceProposal|null>(null);
  const editorInput=useRef<HTMLTextAreaElement>(null);
  const editorMirror=useRef<HTMLPreElement>(null);
  const [treeOpen, setTreeOpen] = useState(false);
  const [primary,setPrimary]=useState<"source"|"scene">("source");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selectionTick,setSelectionTick]=useState(0);
  const sourcePanel = useRef<HTMLPreElement>(null);
  const treePanel = useRef<HTMLElement>(null);
  const activeFile=session.files.find(f=>f.path===path);
  const isScene=activeFile?.kind==="scene";
  const scene = session.inspect(scenePath);
  const selected = scene.nodes.find(n => n.id === nodeId);
  const proposal = sourceDraft ? undefined : pending ?? (suggestion !== dismissed ? suggestion : undefined);
  const source = session.source(path);
  const sourceMode=Boolean(sourceDraft);
  const sourceCapable=Boolean(isScene && session.proposeSource && session.previewSource && session.applySource);
  let preview = scene;
  try { if (session.preview && proposal?.path===scenePath && proposal.baseRevision===session.revision) preview=session.preview(proposal); } catch { /* invalid external suggestion stays uncommitted */ }
  try{if(sourceProposal && session.previewSource && sourceProposal.baseRevision===session.revision)preview=session.previewSource(sourceProposal);}catch{/* review remains inert */}
  const displayed = (p: AuthoringProperty) => proposal?.path===path && proposal.nodeId===nodeId && proposal.key===p.key ? proposal.value : p.value;
  const attempt = (fn: () => void) => { try { fn(); setError(''); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } };
  const select = (id: string) => attempt(() => {
    session.select(scenePath,id); setNodeId(id); setInspectorOpen(true); setSceneOpen(true); setSelectionTick(n=>n+1);
    if(!sourceDraft&&path!==scenePath){setPath(scenePath);setTabs(previous=>previous.includes(scenePath)?previous:[...previous,scenePath]);}
    const local=scene.nodes.find(n=>n.id===id)?.sourceRange;
    if(local&&!sourceDraft)setCursorOffset(local.start);
    const ancestors = new Set<string>();
    let parent=scene.nodes.find(n=>n.id===id)?.parent;
    while(parent && !ancestors.has(parent)){ancestors.add(parent);parent=scene.nodes.find(n=>n.id===parent)?.parent;}
    setCollapsed(previous=>new Set([...previous].filter(key=>!ancestors.has(key))));
  });
  useEffect(()=>{
    const marker=sourcePanel.current?.querySelector<HTMLElement>('[data-source-start]');
    if(marker&&sourcePanel.current) sourcePanel.current.scrollTop+=marker.getBoundingClientRect().top-sourcePanel.current.getBoundingClientRect().top-32;
    if(!sourceDraft&&path===scenePath&&selected?.sourceRange&&editorInput.current){
      const t=editorInput.current,offset=selected.sourceRange.start;
      t.setSelectionRange(offset,offset);t.scrollTop=Math.max(0,(source.slice(0,offset).split("\n").length-5)*22);
      if(editorMirror.current)editorMirror.current.scrollTop=t.scrollTop;
    }
    const item=treePanel.current?.querySelector<HTMLElement>('[aria-current=true]');
    if(item&&treePanel.current){
      const viewport=treePanel.current.getBoundingClientRect(), row=item.getBoundingClientRect();
      if(row.top<viewport.top||row.bottom>viewport.bottom)treePanel.current.scrollTop+=row.top-viewport.top-32;
    }
  },[nodeId,path,treeOpen,primary,session.revision,selectionTick]);
  const toggle=(id:string)=>setCollapsed(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const syntax=(text:string,start=0,end=text.length,markRange=true):ReactNode=>{
    const range=markRange&&path===scenePath?selected?.sourceRange:null;
    return tokenizeSSJSON(text).filter(t=>t.start<end&&t.end>start).flatMap(t=>{
      const from=Math.max(t.start,start),to=Math.min(t.end,end);
      const cuts=[from,...[range?.start,range?.end].filter((n):n is number=>n!==undefined&&n>from&&n<to),to];
      return cuts.slice(0,-1).map((a,i)=><span key={a} className={'tka-token-'+t.kind+(range&&a>=range.start&&a<range.end?' tka-selected-source':'')} data-source-start={range?.start===a?true:undefined}>{text.slice(a,cuts[i+1])}</span>);
    });
  };
  const rejectSource=()=>{setSourceDraft(null);setSourceProposal(null);setError('');};
  const reviewSource=()=>attempt(()=>{if(sourceDraft&&session.proposeSource)setSourceProposal(session.proposeSource({path,text:sourceDraft.text,baseRevision:sourceDraft.baseRevision}));});
  const changeText=(text:string)=>{setPending(null);setDismissed(suggestion);setSourceDraft(d=>d?{...d,text}:{text,baseRevision:session.revision});setSourceProposal(null);setError('');};
  const choose = (p: AuthoringProperty, value: Primitive) => attempt(() => {
    setPath(scenePath);setTabs(old=>old.includes(scenePath)?old:[...old,scenePath]);
    setPending(session.propose({ path:scenePath,nodeId:nodeId!,key:p.key,value,baseRevision:session.revision }));
  });
  const sourceFile=(next:string)=>{if(sourceMode||pending)return;const file=session.files.find(f=>f.path===next);if(!file)return;
    setPath(next);setTabs(old=>old.includes(next)?old:[...old,next]);setCursorOffset(0);setPrimary("source");
    if(file.kind==="scene"&&scenePath!==next){setScenePath(next);setNodeId(null);setInspectorOpen(false);setCollapsed(new Set());}
    if(window.matchMedia("(max-width:740px), (max-width:950px) and (max-height:500px)").matches)setTreeOpen(false);
  };
  const closeTab=(target:string)=>{if(sourceMode||pending||tabs.length<2)return;const remaining=tabs.filter(f=>f!==target);setTabs(remaining);if(path===target)sourceFile(remaining[0]);};
  const sendNote=async()=>{const text=note.trim();if(!text||sending)return;setSending(true);
    try{if(assistant)await assistant.send(text,{path,sceneId:scene.sceneId,nodeId,revision:session.revision});else setLocalNotes(old=>[...old,{id:String(old.length),role:"user",text}]);setNote("");}
    catch(e){setError(e instanceof Error?e.message:String(e));}finally{setSending(false);}
  };
  const tab=(next:"source"|"scene")=>{setPrimary(next);setTreeOpen(false);};
  const selectTree=(id:string)=>{select(id);if(window.matchMedia("(max-width:740px), (max-width:950px) and (max-height:500px)").matches){setPrimary("source");setTreeOpen(false);}};
  const afterChange = (target: string) => { setPending(null); setDismissed(suggestion); refresh(n => n + 1); onChange?.(target, session.source(target)); };
  const history = (redo: boolean) => attempt(() => {
    const before = new Map(session.files.filter(f=>f.kind==='scene').map(f=>[f.path, session.source(f.path)]));
    if (redo ? session.redo() : session.undo()) {
      // History can cross scene selection; persist only a changed file.
      for (const [p, source] of before) if(session.source(p)!==source) onChange?.(p, session.source(p));
      setPending(null); setDismissed(suggestion); refresh(n => n + 1);
    }
  });
  const children = (parent: string | null): ReactNode => scene.nodes.filter(n => n.parent === parent).map(n => {
    const branch=scene.nodes.some(c=>c.parent===n.id), open=!collapsed.has(n.id);
    return <li key={n.id}><div className="tka-tree-row" aria-current={n.id===nodeId?true:undefined}>
      {branch?<button className="tka-tree-toggle" aria-label={(open?'Collapse ':'Expand ')+n.id} aria-expanded={open} onClick={()=>toggle(n.id)}>{open?'▾':'▸'}</button>:<span className="tka-tree-spacer"/>}
      <button className="tka-node" aria-pressed={n.id===nodeId} onClick={()=>selectTree(n.id)} onKeyDown={e=>{if(branch&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();setCollapsed(previous=>{const next=new Set(previous);if(e.key==='ArrowLeft')next.add(n.id);else next.delete(n.id);return next;});}}}><span aria-hidden="true" className="tka-node-icon">{branch?'◇':'◈'}</span><span>{n.title}<small>{n.id}</small></span></button>
      </div>{branch&&open&&<ul>{children(n.id)}</ul>}</li>;
  });
  const fileTree=(prefix=""):ReactNode=>{
    const entries=session.files.filter(f=>f.path.startsWith(prefix));
    const folders=[...new Set(entries.map(f=>f.path.slice(prefix.length)).filter(f=>f.includes("/")).map(f=>f.split("/")[0]))].sort();
    return <>{folders.map(folder=><details key={prefix+folder} open><summary>{folder}</summary><div className="tka-folder">{fileTree(prefix+folder+"/")}</div></details>)}{entries.filter(f=>!f.path.slice(prefix.length).includes("/")).map(f=><button className="tka-file-row" disabled={sourceMode||Boolean(pending)} key={f.path} aria-pressed={f.path===path} onClick={()=>sourceFile(f.path)}><span className="tka-file-icon" aria-hidden="true">{'{}'}</span>{f.path.split("/").pop()}</button>)}</>;
  };
  const activeProposal=proposal?.path===path&&proposal.before===source?proposal:null;
  const shownProposal=sourceProposal??activeProposal;
  const shownText=sourceDraft&&!sourceProposal?sourceDraft.text:source;
  const line=shownText.slice(0,cursorOffset).split("\n").length;
  const col=cursorOffset-(shownText.lastIndexOf("\n",cursorOffset-1)+1)+1;
  const gutter=(text:string)=> <span className="tka-gutter" aria-hidden="true">{text.split("\n").map((_,i)=><span key={i} className={i+1===line?"active":""}>{i+1}</span>)}</span>;
  const sourceCode=(text:string,mark=true)=> <><span className="tka-active-line" style={{top:13+(line-1)*22}} aria-hidden="true"/>{gutter(text)}<code>{syntax(text,0,text.length,mark)}{'\n'}</code></>;
  const readCode=()=> <>{gutter(shownProposal?shownProposal.before.slice(0,shownProposal.range.end)+shownProposal.added+shownProposal.before.slice(shownProposal.range.end):source)}<code>{shownProposal?<>{syntax(source,0,shownProposal.range.start)}<del>{syntax(source,shownProposal.range.start,shownProposal.range.end,false)}</del><ins>{syntax(shownProposal.after,shownProposal.range.start,shownProposal.range.start+shownProposal.added.length,false)}</ins>{syntax(source,shownProposal.range.end)}</>:syntax(source)}</code></>;
  return <div className="tka-workbench" data-primary={primary} data-tree={treeOpen} data-scene={sceneOpen} data-assistant={assistantOpen}>
    <header className="tka-title"><span className="tka-brand-icon" aria-hidden="true">◇</span><strong>{workspaceName}</strong><small> / &nbsp;workspace</small><div className="tka-title-actions">
      <button title="Toggle scene editor" aria-label="Toggle scene editor" aria-pressed={sceneOpen} onClick={()=>{setSceneOpen(v=>!v);setPrimary(sceneOpen?"source":"scene");setTreeOpen(false);}}>◫ &nbsp;Scene</button>
      <button title="Toggle assistant panel" aria-label="Toggle assistant panel" aria-pressed={assistantOpen} onClick={()=>setAssistantOpen(v=>!v)}>▣</button>
    </div></header>
    <div className="tka-columns" data-tree={treeOpen}>
      {treeOpen&&<nav ref={treePanel} aria-label="Game object tree"><div className="tka-sidehead">Explorer<button aria-label="Close Explorer" onClick={()=>setTreeOpen(false)}>×</button></div><div className="tka-project-root">FILES</div>{fileTree()}<div className="tka-scene-root">◫ &nbsp;{scene.sceneId}<small>{scene.nodes.length} objects</small></div><ul>{children(null)}</ul></nav>}
      <section className="tka-source">
        <div className="tka-tabs" aria-label="Editor tabs">{tabs.map(file=><div key={file} className="tka-tab" data-active={file===path}><button aria-label={"Open "+file} disabled={sourceMode||Boolean(pending)} onClick={()=>sourceFile(file)}><span className="tka-file-icon">{'{}'}</span>{file.split("/").pop()}</button><button className="tka-tab-close" aria-label={"Close "+file} disabled={sourceMode||Boolean(pending)||tabs.length<2} onClick={()=>closeTab(file)}>×</button></div>)}<div className="tka-tab-actions"><button title="Undo" aria-label="Undo" disabled={sourceMode} onClick={()=>history(false)}>↶</button><button title="Redo" aria-label="Redo" disabled={sourceMode} onClick={()=>history(true)}>↷</button></div></div>
        <div className="tka-crumb">{path.split("/").map((part,i)=><span key={i}>{i>0&&<i>›</i>}{part}</span>)}{!sourceCapable&&<small>read-only</small>}</div>
        {sourceCapable&&!shownProposal?<div className="tka-source-input">
          <pre ref={editorMirror} aria-hidden="true">{sourceCode(shownText,!sourceDraft)}</pre>
          <textarea ref={editorInput} aria-label="Edit SSJSON draft" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={shownText} onChange={e=>changeText(e.currentTarget.value)}
            onSelect={e=>setCursorOffset(e.currentTarget.selectionStart)}
            onScroll={e=>{if(editorMirror.current){editorMirror.current.scrollTop=e.currentTarget.scrollTop;editorMirror.current.scrollLeft=e.currentTarget.scrollLeft;}}}
            onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();const t=e.currentTarget;t.setRangeText('  ',t.selectionStart,t.selectionEnd,'end');changeText(t.value);}if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&sourceDraft){e.preventDefault();reviewSource();}}}/>
        </div>:<pre ref={sourcePanel} tabIndex={0} aria-label="Game-owned SSJSON source">{readCode()}</pre>}
        {sourceMode&&<div className="tka-review"><span>{sourceProposal?'Review source draft':'Unsaved source draft'}</span>
          {sourceProposal?<><button className="tka-primary" onClick={()=>attempt(()=>{session.applySource!(sourceProposal);rejectSource();afterChange(path);})}>Accept source</button><button onClick={()=>setSourceProposal(null)}>Continue editing</button></>:<button className="tka-primary" onClick={reviewSource}>Review source</button>}
          <button onClick={rejectSource}>Discard source draft</button></div>}
        {activeProposal&&!sourceMode&&<div className="tka-review"><span>Proposed change · {activeProposal.nodeId} / {activeProposal.key}</span><button onClick={()=>{setPending(null);setDismissed(suggestion);}}>Discard</button><button className="tka-primary" onClick={()=>attempt(()=>{session.apply(activeProposal);afterChange(activeProposal.path);})}>Accept</button></div>}
        {selected&&!selected.sourceRange&&<small className="tka-info">No local authored span for {selected.id}.</small>}
        {error&&<p role="alert" className="tka-info">{error}</p>}
      </section>
      {sceneOpen&&<section className="tka-preview"><div className="tka-tabs"><div className="tka-tab" data-active="true"><span className="tka-scene-icon">◫</span>{scene.sceneId.split("/").pop()}</div><button className="tka-tab-close" aria-label="Close scene" onClick={()=>{setSceneOpen(false);setPrimary("source");}}>×</button></div><div className="tka-crumb">Scene <i>›</i> {scene.sceneId}{preview!==scene&&<small>draft</small>}{selected&&!inspectorOpen&&<button aria-label="Show inspector" onClick={()=>setInspectorOpen(true)}>⌘</button>}</div>
        <div className="tka-scene-stage">{renderScene(preview,nodeId,select)}</div>
        {inspectorOpen&&selected&&<aside className="tka-inspector" aria-label="Selected object inspector"><div className="tka-inspector-heading"><strong>{selected.title}</strong><small>{selected.id} · {selected.definition}</small><button aria-label="Hide inspector" onClick={()=>setInspectorOpen(false)}>×</button></div><fieldset disabled={sourceMode} className="tka-inspector-fields">
        {selected.properties.map(p => <label key={p.key}>{p.key} <small>{p.origin}</small>
          {p.rule.type === 'boolean' ? <input type="checkbox" checked={Boolean(displayed(p))} onChange={e => choose(p, e.currentTarget.checked)} />
            : p.rule.type === 'enum' ? <select value={String(displayed(p) ?? '')} onChange={e => { const option = p.rule.values?.find(v => String(v) === e.currentTarget.value); if (option !== undefined) choose(p, option); }}>{p.rule.values?.map(v => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</select>
            : p.rule.type === 'integer' || p.rule.type === 'number' ? <input type="number" min={p.rule.min} max={p.rule.max} step={p.rule.type === 'integer' ? 1 : 'any'} value={Number(displayed(p) ?? 0)} onChange={e => { if (e.currentTarget.value !== '') choose(p, e.currentTarget.valueAsNumber); }} />
            : <input key={String(p.value)} defaultValue={String(displayed(p) ?? '')} maxLength={p.rule.maxLength} onBlur={e => choose(p, e.currentTarget.value)} />}
        </label>)}</fieldset></aside>}</section>}
      {assistantOpen&&<aside className="tka-assistant" aria-label="Assistant conversation"><div className="tka-sidehead">New chat<button aria-label="Close assistant" onClick={()=>setAssistantOpen(false)}>×</button></div><div className="tka-conversation"><div className="tka-agent"><span aria-hidden="true">◈</span><div><strong>{assistant?"Assistant":"Local workspace"}</strong><small>{assistant?.status??"Assistant not connected"}</small></div></div><p>{assistant?"Discuss or propose changes for the selected file.":"Leave a local note for a future agent session."}</p><span className="tka-chip">{'{}'} &nbsp;{path.split("/").pop()}</span>{(assistant?.messages??localNotes).map(m=><div className="tka-chat-message" key={m.id}><small>{m.role==="user"?"You":m.role==="assistant"?"Assistant":"System"}</small>{m.text}</div>)}</div><form className="tka-composer" onSubmit={e=>{e.preventDefault();void sendNote();}}><textarea aria-label="Assistant message" placeholder="Ask about the selected file…" value={note} onChange={e=>setNote(e.currentTarget.value)}/><div><small>{assistant?"Host-connected":"Local draft"}</small><button disabled={!note.trim()||sending} aria-label={assistant?"Send message":"Save local note"}>↑</button></div></form></aside>}
    </div>
    <footer className="tka-status"><button title="Toggle Explorer" aria-label="Toggle file and object tree" aria-pressed={treeOpen} onClick={()=>setTreeOpen(v=>!v)}>▦</button><span>SSJSON</span><span>{sourceMode||activeProposal?'Draft pending':'rev '+session.revision}</span><div className="tka-status-spacer"/><span className="tka-coordinate">Ln {line}, Col {col}</span><span className="tka-coordinate">Spaces: 2</span><span className="tka-coordinate">UTF-8</span><div className="tka-mobile-tabs"><button aria-pressed={!treeOpen&&primary==="source"} onClick={()=>tab("source")}>Code</button><button aria-pressed={!treeOpen&&primary==="scene"} onClick={()=>{setSceneOpen(true);tab("scene");}}>Scene</button></div></footer>
  </div>;
}
