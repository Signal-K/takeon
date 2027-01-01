// Canonical destination: Signal-K/takeon/pocketbase/pb_migrations. Spoke stores delegated hub identity as text.
// Additive only. The original shared classifications and its consensus hooks remain untouched.
migrate((app) => {
 const relation={name:"userId",type:"text",required:true,max:80};
 const txt=(name,max=128)=>({name,type:"text",required:true,max});
 app.save(new Collection({name:"ss_minii_classifications",type:"base",listRule:null,viewRule:null,
   createRule:null,updateRule:null,deleteRule:null,fields:[
    relation,txt("challengeId"),txt("requestId",32),txt("commandDigest",64),
    txt("adapter",32),txt("datasetVersion"),txt("subjectId"),txt("decision",32),txt("assessment",64),
    {name:"practice",type:"bool"},{name:"reviewOnly",type:"bool"},
    {name:"scienceValidated",type:"bool"},{name:"partnerSubmitted",type:"bool"},
    {name:"campaignCredit",type:"bool"},
    {name:"provenance",type:"json",required:true,maxSize:32768},
    {name:"annotations",type:"json",required:true,maxSize:32768},
    {name:"sourceManifest",type:"json",required:true,maxSize:32768},
    {name:"renderManifest",type:"json",required:true,maxSize:32768},
    {name:"outcome",type:"json",required:true,maxSize:8192},
    {name:"sourceImages",type:"file",maxSelect:4,maxSize:4000000,mimeTypes:["image/png"],protected:true,required:true},
    {name:"annotatedImages",type:"file",maxSelect:4,maxSize:4000000,mimeTypes:["image/png"],protected:true,required:true},
    {name:"created",type:"autodate",onCreate:true}
   ],indexes:["CREATE UNIQUE INDEX ss_minii_class_owner_request ON ss_minii_classifications (userId,requestId)",
    "CREATE INDEX ss_minii_class_owner_challenge ON ss_minii_classifications (userId,challengeId)"]}));
 app.save(new Collection({name:"ss_minii_observation_sessions",type:"base",fields:[
  relation,{name:"state",type:"json",required:true,maxSize:262144,hidden:true},
  {name:"updated",type:"autodate",onUpdate:true,onCreate:true}
 ],indexes:["CREATE UNIQUE INDEX ss_minii_observation_session_owner ON ss_minii_observation_sessions (userId)"]}));
}, (app)=>{
 const names=["ss_minii_classifications","ss_minii_observation_sessions"];
 for(const n of names)if(app.countRecords(app.findCollectionByNameOrId(n))>0)throw new Error("Refusing to discard stored Minii observations.");
 for(const n of names)app.delete(app.findCollectionByNameOrId(n));
});
