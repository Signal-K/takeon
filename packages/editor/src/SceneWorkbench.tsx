import { useState, type ReactNode } from 'react';

/** A structural host interface: the editor package does not assume a storage system, parser,
 * a particular game's renderer, or an AI provider. The SSJSON SceneAuthoringSession implements it. */
type Primitive = string | number | boolean;
export type AuthoringProperty = {
  key: string;
  rule: { type: 'number' | 'integer' | 'boolean' | 'string' | 'enum'; min?: number; max?: number; values?: Primitive[]; maxLength?: number };
  value: Primitive | undefined;
  origin: 'instance' | 'definition' | 'unset';
};
export type AuthoringNode = { id: string; parent: string | null; definition: string; title: string; parameters: Record<string, unknown>; properties: AuthoringProperty[] };
export type AuthoringScene = { sceneId: string; nodes: AuthoringNode[] };
export type AuthoringRequest = { path: string; nodeId: string; key: string; value: Primitive; baseRevision: number };
export type AuthoringProposal = AuthoringRequest & { kind: 'property'; before: string; after: string; removed: string; added: string; range: { start: number; end: number } };
export interface SceneWorkbenchSession {
  readonly revision: number;
  readonly files: { path: string; id: string; kind: string }[];
  source(path: string): string;
  inspect(path: string): AuthoringScene;
  select(path: string, nodeId: string): { path: string; nodeId: string };
  propose(request: AuthoringRequest): AuthoringProposal;
  preview?(proposal: AuthoringProposal): AuthoringScene;
  apply(proposal: AuthoringProposal): number;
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
  const [treeOpen, setTreeOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const scene = session.inspect(path);
  const selected = scene.nodes.find(n => n.id === nodeId);
  const proposal = pending ?? (suggestion !== dismissed ? suggestion : undefined);
  const source = session.source(path);
  let preview = scene;
  try { if (session.preview && proposal?.path===path && proposal.baseRevision===session.revision) preview=session.preview(proposal); } catch { /* invalid external suggestion stays uncommitted */ }
  const displayed = (p: AuthoringProperty) => proposal?.path===path && proposal.nodeId===nodeId && proposal.key===p.key ? proposal.value : p.value;
  const attempt = (fn: () => void) => { try { fn(); setError(''); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } };
  const select = (id: string) => attempt(() => { session.select(path, id); setNodeId(id); setInspectorOpen(true); });
  const choose = (p: AuthoringProperty, value: Primitive) => attempt(() => setPending(session.propose({ path, nodeId: nodeId!, key: p.key, value, baseRevision: session.revision })));
  const afterChange = (target: string) => { setPending(null); setDismissed(suggestion); refresh(n => n + 1); onChange?.(target, session.source(target)); };
  const history = (redo: boolean) => attempt(() => {
    const before = new Map(session.files.filter(f=>f.kind==='scene').map(f=>[f.path, session.source(f.path)]));
    if (redo ? session.redo() : session.undo()) {
      // History can cross scene selection; persist only a changed file.
      for (const [p, source] of before) if(session.source(p)!==source) onChange?.(p, session.source(p));
      setPending(null); setDismissed(suggestion); refresh(n => n + 1);
    }
  });
  const children = (parent: string | null): ReactNode => scene.nodes.filter(n => n.parent === parent).map(n => (
    <li key={n.id}><button className="tka-node" aria-pressed={n.id === nodeId} onClick={() => select(n.id)}>{n.title} <small>{n.id}</small></button>{scene.nodes.some(c => c.parent === n.id) && <ul>{children(n.id)}</ul>}</li>
  ));
  return <div className="tka-workbench">
    <header className="tka-toolbar">
      <button aria-pressed={treeOpen} onClick={() => setTreeOpen(v => !v)}>Tree</button>
      <select aria-label="Scene file" value={path} onChange={e => { setPath(e.currentTarget.value); setNodeId(null); setPending(null); }}>
        {session.files.filter(f => f.kind === 'scene').map(f => <option key={f.path}>{f.path}</option>)}
      </select>
      <span>rev {session.revision}</span>
      <button onClick={() => history(false)}>Undo</button><button onClick={() => history(true)}>Redo</button>
      <button aria-pressed={inspectorOpen} onClick={() => setInspectorOpen(v => !v)}>Inspector</button>
    </header>
    <div className="tka-columns" data-tree={treeOpen} data-inspector={inspectorOpen}>
      {treeOpen && <nav aria-label="Game object tree"><strong>Scene objects</strong><ul>{children(null)}</ul></nav>}
      <section className="tka-source"><div className="tka-file">{path}</div>
        <pre aria-label="Game-owned SSJSON source"><code>{proposal?.path === path && proposal.before === source ? <>{source.slice(0, proposal.range.start)}<del>{proposal.removed}</del><ins>{proposal.added}</ins>{source.slice(proposal.range.end)}</> : source}</code></pre>
        {proposal && <div className="tka-review"><strong>Proposed change</strong> <small>{proposal.nodeId} / {proposal.key}</small>
          <button onClick={() => attempt(() => { session.apply(proposal); afterChange(proposal.path); })}>Accept</button>
          <button onClick={() => { setPending(null); setDismissed(suggestion); }}>Reject draft</button>
        </div>}
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="tka-preview"><div className="tka-file">Scene preview {preview !== scene && <small>· draft</small>}</div>{renderScene(preview, nodeId, select)}</section>
      {inspectorOpen && <aside aria-label="Selected object inspector"><strong>{selected?.title ?? 'Select an object'}</strong>{selected && <><small>{selected.definition}</small>
        {selected.properties.map(p => <label key={p.key}>{p.key} <small>{p.origin}</small>
          {p.rule.type === 'boolean' ? <input type="checkbox" checked={Boolean(displayed(p))} onChange={e => choose(p, e.currentTarget.checked)} />
            : p.rule.type === 'enum' ? <select value={String(displayed(p) ?? '')} onChange={e => { const option = p.rule.values?.find(v => String(v) === e.currentTarget.value); if (option !== undefined) choose(p, option); }}>{p.rule.values?.map(v => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</select>
            : p.rule.type === 'integer' || p.rule.type === 'number' ? <input type="number" min={p.rule.min} max={p.rule.max} step={p.rule.type === 'integer' ? 1 : 'any'} value={Number(displayed(p) ?? 0)} onChange={e => { if (e.currentTarget.value !== '') choose(p, e.currentTarget.valueAsNumber); }} />
            : <input key={String(p.value)} defaultValue={String(displayed(p) ?? '')} maxLength={p.rule.maxLength} onBlur={e => choose(p, e.currentTarget.value)} />}
        </label>)}</>}</aside>}
    </div>
  </div>;
}
