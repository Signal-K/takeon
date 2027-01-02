#!/usr/bin/env node
import fs from 'node:fs';
import {parseSSJSON,readAuthoringJSON} from './index.mjs';
const [command,file,namespace,expectedKind]=process.argv.slice(2);
try{
  if(!file||!['validate','runtime'].includes(command))throw Error('Usage: validate FILE | runtime FILE NAMESPACE KIND');
  const source=fs.readFileSync(file,'utf8');
  const result=command==='validate'?parseSSJSON(source):readAuthoringJSON(source,{namespace,expectedKind});
  process.stdout.write(JSON.stringify(result));
}catch(error){console.error(error.message);process.exitCode=1;}
