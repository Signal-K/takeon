export type Primitive=string|number|boolean;
export type Rule={type:'number'|'integer'|'boolean'|'string'|'enum';min?:number;max?:number;maxLength?:number;values?:Primitive[]};
export type Property={key:string;rule:Rule;value:Primitive|undefined;origin:'instance'|'definition'|'unset'};
export type Node={id:string;parent:string|null;definition:string;title:string;transform:Record<string,number[]>;parameters:Record<string,unknown>;properties:Property[]};
export type Scene={sceneId:string;nodes:Node[]};
export type Selection={path:string;nodeId:string};
export type EditRequest={path:string;nodeId:string;key:string;value:Primitive;baseRevision:number};
export type Proposal=EditRequest&{kind:'property';before:string;after:string;range:{start:number;end:number};removed:string;added:string};
export type RuntimeEntity={id:string;kind?:string;[key:string]:unknown};
export type RuntimeSnapshot={entities:RuntimeEntity[]};
export type Binding={nodeId:string;runtimeId:string};
export type Diagnostics={sceneId:string;nodes:{nodeId:string;runtimeId:string|null;status:'unbound'|'not-present'|'present';runtime:RuntimeEntity|null}[];unmappedRuntimeIds:string[]};
export class SceneAuthoringSession {
 constructor(config:{namespace:string;sources:{path:string;source:string;namespace?:string}[];schemas:Record<string,Record<string,Rule>>});
 readonly revision:number;
 readonly files:{path:string;id:string;kind:string}[];
 source(path:string):string;
 inspect(path:string):Scene;
 select(path:string,nodeId:string):Selection;
 selection():Selection|null;
 diagnostics(path:string,snapshot:RuntimeSnapshot,bindings:Binding[]):Diagnostics;
 selectRuntime(path:string,runtimeId:string,snapshot:RuntimeSnapshot,bindings:Binding[]):Selection;
 propose(request:EditRequest):Proposal;
 preview(proposal:Proposal):Scene;
 apply(proposal:Proposal):number;
 undo():boolean;redo():boolean;
 beginSandbox(seed:number,initial:unknown):unknown; sandbox():unknown; updateSandbox(state:unknown):unknown; discardSandbox():void;
}
