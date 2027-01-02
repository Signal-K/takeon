'use client';
import { useMemo } from 'react';
import { SceneWorkbench, type AuthoringScene } from '@takeon/editor';
import '@takeon/editor/styles.css';
import { SceneAuthoringSession } from '../../../../ssjson/workbench.mjs';

const definition = (id: string, type: string, parameters: Record<string,unknown>, base?:string) => JSON.stringify({
  $format:'ssjson/0.1',id,kind:'component',title:type,parameters,...(base?{extends:base}:{})
},null,2);
const scene = `# Reproducible authoring fixture — not a shipped HM level.
{
  "$format":"ssjson/0.1",
  "id":"lunar-rover",
  "kind":"scene",
  "nodes":[
    {"id":"sky","definition":"demo/sky","parent":null},
    {"id":"ground","definition":"demo/ground","parent":null},
    {"id":"rover","definition":"demo/chassis","parent":null},
    {"id":"wheel-a","definition":"demo/wheel","parent":"rover","parameters":{"x":32}},
    {"id":"wheel-b","definition":"demo/wheel","parent":"rover","parameters":{"x":68}},
    {"id":"mast","definition":"demo/mast","parent":"rover","parameters":{
      # Height override in this scene
      "height":24
    }}
  ]
}
`;
const create=()=>new SceneAuthoringSession({namespace:'demo',sources:[
 {path:'components/sky.ssjson',source:definition('sky','Sky',{})},
 {path:'components/ground.ssjson',source:definition('ground','Ground',{})},
 {path:'components/chassis.ssjson',source:definition('chassis','Rover',{})},
 {path:'components/wheel.ssjson',source:definition('wheel','Wheel',{x:32})},
 {path:'components/mast-base.ssjson',source:definition('mast-base','Mast base',{height:15})},
 {path:'components/mast.ssjson',source:definition('mast','Navcam mast',{color:'teal'},'mast-base')},
 {path:'scenes/lunar-rover.ssjson',source:scene}
],schemas:{'demo/wheel':{x:{type:'integer',min:20,max:80}},'demo/mast':{height:{type:'integer',min:10,max:36},color:{type:'enum',values:['teal','amber']}}}});
function Preview({value,selected,choose}:{value:AuthoringScene;selected:string|null;choose:(id:string)=>void}){
 const stroke=(id:string)=>id===selected?'#ad93ff':'#39495f';
 function select(id:string){return{tabIndex:0,role:'button','aria-label':id,onClick:()=>choose(id),onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(id)}}};}
 return <svg viewBox="0 0 100 70" role="img" aria-label="Authored lunar rover fixture">
  <rect width="100" height="70" fill="#272d50" stroke={stroke('sky')} {...select('sky')}/>
  {[7,12,23,48,65,77,91].map((x,i)=><circle key={x} cx={x} cy={6+(i*7)%23} r=".35" fill="#deddef" pointerEvents="none"/>)}
  <path d="M0 39 L18 31 30 39 45 34 62 39 80 29 100 37V70H0Z" fill="#637187" pointerEvents="none"/>
  <path d="M0 51 Q28 44 50 49T100 51V70H0Z" fill="#a5a0aa" stroke={stroke('ground')} {...select('ground')}/>
  <rect x="25" y="38" width="50" height="10" rx="2" fill="#a68669" stroke={stroke('rover')} {...select('rover')}/>
  {value.nodes.filter(n=>n.definition==='demo/wheel').map(n=><g key={n.id} {...select(n.id)}><circle cx={Number(n.parameters.x)} cy="49" r="5.5" fill="#202b3c" stroke={stroke(n.id)}/><circle cx={Number(n.parameters.x)} cy="49" r="2" fill="#b8a7a0"/></g>)}
  {value.nodes.filter(n=>n.definition==='demo/mast').map(n=><g key={n.id} {...select(n.id)}><rect x="48" y={38-Number(n.parameters.height)} width="4" height={Number(n.parameters.height)} rx="1" fill="#c0b1a1" stroke={stroke(n.id)}/><rect x="45" y={35-Number(n.parameters.height)} width="10" height="5" rx="1" fill={n.parameters.color==='amber'?'#d7a14a':'#63c4c4'} stroke={stroke(n.id)}/></g>)}
 </svg>;
}
export default function AuthoringPage(){const session=useMemo(create,[]);return <main style={{padding:12,background:'#141925',minHeight:'100vh'}}><p style={{color:'#d9e0e8',fontSize:13,margin:'0 0 8px'}}>TakeOn authoring fixture · full scene, no gameplay or AI call</p><SceneWorkbench session={session} initialScene="scenes/lunar-rover.ssjson" renderScene={(value,selected,choose)=><Preview value={value} selected={selected} choose={choose}/>} /></main>}
