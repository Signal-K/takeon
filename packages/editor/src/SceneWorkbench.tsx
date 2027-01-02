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
}
export function SceneWorkbench({ session, initialScene, renderScene, onChange, suggestion }: SceneWorkbenchProps) {
  const [path, setPath] = useState(initialScene);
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
  const scene = session.inspect(path);
  const selected = scene.nodes.find(n => n.id === nodeId);
  const proposal = sourceDraft ? undefined : pending ?? (suggestion !== dismissed ? suggestion : undefined);
  const source = session.source(path);
  const sourceMode=Boolean(sourceDraft);
  const sourceCapable=Boolean(session.proposeSource && session.previewSource && session.applySource);
  let preview = scene;
  try { if (session.preview && proposal?.path===path && proposal.baseRevision===session.revision) preview=session.preview(proposal); } catch { /* invalid external suggestion stays uncommitted */ }
  try{if(sourceProposal && session.previewSource && sourceProposal.baseRevision===session.revision)preview=session.previewSource(sourceProposal);}catch{/* review remains inert */}
  const displayed = (p: AuthoringProperty) => proposal?.path===path && proposal.nodeId===nodeId && proposal.key===p.key ? proposal.value : p.value;
  const attempt = (fn: () => void) => { try { fn(); setError(''); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } };
  const select = (id: string) => attempt(() => {
    session.select(path,id); setNodeId(id); setInspectorOpen(true); setSelectionTick(n=>n+1);
    const ancestors = new Set<string>();
    let parent=scene.nodes.find(n=>n.id===id)?.parent;
    while(parent && !ancestors.has(parent)){ancestors.add(parent);parent=scene.nodes.find(n=>n.id===parent)?.parent;}
    setCollapsed(previous=>new Set([...previous].filter(key=>!ancestors.has(key))));
  });
  useEffect(()=>{
    const marker=sourcePanel.current?.querySelector<HTMLElement>('[data-source-start]');
    if(marker&&sourcePanel.current) sourcePanel.current.scrollTop+=marker.getBoundingClientRect().top-sourcePanel.current.getBoundingClientRect().top-32;
    const item=treePanel.current?.querySelector<HTMLElement>('[aria-current=true]');
    if(item&&treePanel.current){
      const viewport=treePanel.current.getBoundingClientRect(), row=item.getBoundingClientRect();
      if(row.top<viewport.top||row.bottom>viewport.bottom)treePanel.current.scrollTop+=row.top-viewport.top-32;
    }
  },[nodeId,path,treeOpen,primary,session.revision,selectionTick]);
  const toggle=(id:string)=>setCollapsed(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const syntax=(text:string,start=0,end=text.length,markRange=true):ReactNode=>{
    const range=markRange?selected?.sourceRange:null;
    return tokenizeSSJSON(text).filter(t=>t.start<end&&t.end>start).flatMap(t=>{
      const from=Math.max(t.start,start),to=Math.min(t.end,end);
      const cuts=[from,...[range?.start,range?.end].filter((n):n is number=>n!==undefined&&n>from&&n<to),to];
      return cuts.slice(0,-1).map((a,i)=><span key={a} className={'tka-token-'+t.kind+(range&&a>=range.start&&a<range.end?' tka-selected-source':'')} data-source-start={range?.start===a?true:undefined}>{text.slice(a,cuts[i+1])}</span>);
    });
  };
  const beginSource=()=>{setPrimary("source");setPending(null);setDismissed(suggestion);setError('');setSourceProposal(null);setSourceDraft({text:source,baseRevision:session.revision});};
  const rejectSource=()=>{setSourceDraft(null);setSourceProposal(null);setError('');};
  const reviewSource=()=>attempt(()=>{if(sourceDraft&&session.proposeSource)setSourceProposal(session.proposeSource({path,text:sourceDraft.text,baseRevision:sourceDraft.baseRevision}));});
  const changeText=(text:string)=>{setSourceDraft(d=>d?{...d,text}:d);setSourceProposal(null);setError('');};
  const choose = (p: AuthoringProperty, value: Primitive) => attempt(() => setPending(session.propose({ path, nodeId: nodeId!, key: p.key, value, baseRevision: session.revision })));
  const sourceFile=(next:string)=>{setPath(next);setNodeId(null);setPending(null);setCollapsed(new Set());setPrimary("source");setTreeOpen(false);};
  const tab=(next:"source"|"scene")=>{setPrimary(next);setTreeOpen(false);};
  const selectTree=(id:string)=>{select(id);if(window.matchMedia("(max-width:760px), (max-width:950px) and (max-height:500px)").matches){setPrimary("source");setTreeOpen(false);}};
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
  return <div className="tka-workbench" data-primary={primary} data-tree={treeOpen}>
    <div className="tka-layout">
      <div className="tka-activitus" aria-label="Workspace navigation">
        <button className="tka-activity-tree" title="Toggle file and object tree" aria-label="Toggle file and object tree" aria-pressed={treeOpen} onClick={()=>setTreeOpen(v=>!v)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zm10 10h6v6h-6zM4 14h6v6H4zm3-4v4m3 3h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg></button>
        <div className="tka-mobile-tabs"><button aria-pressed={!treeOpen&&primary==="source"} onClick={()=>tab("source")}>Code{(proposal||sourceProposal)&&<span className="tka-dot" aria-label="draft pending"/>}</button><button aria-pressed={!treeOpen&&primary==="scene"} onClick={()=>tab("scene")}>Scene</button></div>
      </div>
      <div className="tka-columns" data-tree={treeOpen}>
      {treeOpen && <nav ref={treePanel} aria-label="Game object tree"><strong>Explorer</strong><div className="tka-files" aria-label="Scene files">{session.files.filter(f=>f.kind==="scene").map(f=><button disabled={sourceMode} key={f.path} aria-pressed={f.path===path} onClick={()=>sourceFile(f.path)}><span aria-hidden="true">▤</span> {f.path}</button>)}</div><div className="tka-scene-root"><span aria-hidden="true">◫</span> {scene.sceneId}<small>{scene.nodes.length} objects</small></div><ul>{children(null)}</ul></nav>}
      <section className="tka-source"><div className="tka-file tka-source-heading"><span title={path}>{path.split("/").pop()}</span><div className="tka-file-actions"><small>rev {session.revision}</small><button title="Undo" aria-label="Undo" disabled={sourceMode} onClick={()=>history(false)}>↶</button><button title="Redo" aria-label="Redo" disabled={sourceMode} onClick={()=>history(true)}>↷</button>{sourceCapable&&!sourceMode&&<button onClick={beginSource}>Edit source</button>}</div></div>
        {sourceMode&&!sourceProposal?<div className="tka-source-input">
          <pre ref={editorMirror} aria-hidden="true"><code>{syntax(sourceDraft!.text,0,sourceDraft!.text.length,false)}{'\n'}</code></pre>
          <textarea autoFocus ref={editorInput} aria-label="Edit SSJSON draft" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={sourceDraft!.text} onChange={e=>changeText(e.currentTarget.value)}
            onScroll={e=>{if(editorMirror.current){editorMirror.current.scrollTop=e.currentTarget.scrollTop;editorMirror.current.scrollLeft=e.currentTarget.scrollLeft;}}}
            onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();const t=e.currentTarget;t.setRangeText('  ',t.selectionStart,t.selectionEnd,'end');changeText(t.value);}if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();reviewSource();}}}/>
        </div>:
        <pre ref={sourcePanel} tabIndex={0} aria-label="Game-owned SSJSON source"><code>{proposal?.path === path && proposal.before === source ? <>{syntax(source,0,proposal.range.start)}<del>{syntax(source,proposal.range.start,proposal.range.end,false)}</del><ins>{syntax(proposal.after,proposal.range.start,proposal.range.start+proposal.added.length,false)}</ins>{syntax(source,proposal.range.end)}</> : sourceProposal ? <>{syntax(source,0,sourceProposal.range.start)}<del>{syntax(source,sourceProposal.range.start,sourceProposal.range.end,false)}</del><ins>{syntax(sourceProposal.after,sourceProposal.range.start,sourceProposal.range.start+sourceProposal.added.length,false)}</ins>{syntax(source,sourceProposal.range.end)}</> : syntax(source)}</code></pre>}
        {sourceMode&&<div className="tka-review"><strong>{sourceProposal?'Review source draft':'Unsaved source draft'}</strong>
          {sourceProposal?<><button onClick={()=>attempt(()=>{session.applySource!(sourceProposal);rejectSource();afterChange(path);})}>Accept source</button><button onClick={()=>setSourceProposal(null)}>Continue editing</button></>:<button onClick={reviewSource}>Review source</button>}
          <button onClick={rejectSource}>Discard source draft</button>
        </div>}
        {selected&&!selected.sourceRange&&<small className="tka-file">No local authored span for {selected.id} (inherited or unmapped).</small>}
        {proposal && !sourceMode && <div className="tka-review"><strong>Proposed change</strong> <small>{proposal.nodeId} / {proposal.key}</small>
          <button onClick={() => attempt(() => { session.apply(proposal); afterChange(proposal.path); })}>Accept</button>
          <button onClick={() => { setPending(null); setDismissed(suggestion); }}>Reject draft</button>
        </div>}
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="tka-preview"><div className="tka-file tka-scene-heading">Scene {preview !== scene && <small>· draft</small>}{selected&&!inspectorOpen&&<button onClick={()=>setInspectorOpen(true)}>Inspect {selected.id}</button>}</div><div className="tka-scene-stage">{renderScene(preview, nodeId, select)}</div>
      {inspectorOpen && selected && <aside aria-label="Selected object inspector"><div className="tka-inspector-heading"><strong>{selected.title} <small>{selected.id}</small></strong><button title="Hide inspector" aria-label="Hide inspector" onClick={()=>setInspectorOpen(false)}>×</button></div><small>{selected.definition}</small><fieldset disabled={sourceMode} className="tka-inspector-fields">
        {selected.properties.map(p => <label key={p.key}>{p.key} <small>{p.origin}</small>
          {p.rule.type === 'boolean' ? <input type="checkbox" checked={Boolean(displayed(p))} onChange={e => choose(p, e.currentTarget.checked)} />
            : p.rule.type === 'enum' ? <select value={String(displayed(p) ?? '')} onChange={e => { const option = p.rule.values?.find(v => String(v) === e.currentTarget.value); if (option !== undefined) choose(p, option); }}>{p.rule.values?.map(v => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</select>
            : p.rule.type === 'integer' || p.rule.type === 'number' ? <input type="number" min={p.rule.min} max={p.rule.max} step={p.rule.type === 'integer' ? 1 : 'any'} value={Number(displayed(p) ?? 0)} onChange={e => { if (e.currentTarget.value !== '') choose(p, e.currentTarget.valueAsNumber); }} />
            : <input key={String(p.value)} defaultValue={String(displayed(p) ?? '')} maxLength={p.rule.maxLength} onBlur={e => choose(p, e.currentTarget.value)} />}
        </label>)}</fieldset></aside>}</section>
    </div>
    </div>
  </div>;
}
