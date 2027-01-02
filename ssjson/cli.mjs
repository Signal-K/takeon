#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {validateContentCatalog} from './content.mjs';
import {parseSSJSON,readAuthoringJSON} from './index.mjs';
const [command,file,namespace,expectedKind]=process.argv.slice(2);
try{
  if(!file||!['validate','runtime','content-catalog'].includes(command))throw Error('Usage: validate FILE | runtime FILE NAMESPACE KIND | content-catalog CATALOG.json');
  if(command==='content-catalog'){
    const root=fs.realpathSync(path.dirname(path.resolve(file))),index=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!Array.isArray(index)||index.length>512||index.some(e=>!e||typeof e.namespace!=='string'||typeof e.path!=='string'||Object.keys(e).some(k=>!['namespace','path'].includes(k))))throw Error('Expected an array of {namespace,path} entries');
    const docs=index.map(e=>{if(path.isAbsolute(e.path))throw Error('Catalog paths must be relative');const source=fs.realpathSync(path.resolve(root,e.path));if(!source.startsWith(root+path.sep))throw Error('Catalog path outside its directory');return {namespace:e.namespace,document:parseSSJSON(fs.readFileSync(source,'utf8'))}});
    const catalog=validateContentCatalog(docs);process.stdout.write(JSON.stringify([...catalog.keys()]));
  }else{
  const source=fs.readFileSync(file,'utf8');
  const result=command==='validate'?parseSSJSON(source):readAuthoringJSON(source,{namespace,expectedKind});
  process.stdout.write(JSON.stringify(result));
  }
}catch(error){console.error(error.message);process.exitCode=1;}
