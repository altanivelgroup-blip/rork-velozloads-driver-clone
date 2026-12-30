// Free preflight: public configuration only. No credentials or paid EAS operation.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const fieldOrigin='https://rork-hauldirect.vercel.app';
export const fieldApiVersion=1;
const source=readFileSync(new URL('../hauldirect/connection.ts',import.meta.url),'utf8');
const key=/apiKey:\s*'([^']+)'/.exec(source)?.[1];
export function fieldBackendIssues(config,expectedKey=key){
  const issues=[];
  if(!config||config.mode!=='live')issues.push('Backend is not live');
  if(config?.firebase?.projectId!=='hauldirect-16e5a'||config?.firebase?.authDomain!=='hauldirect-16e5a.firebaseapp.com'||!expectedKey||config?.firebase?.apiKey!==expectedKey)issues.push('Firebase project or client registration does not match the field app');
  if(config?.fieldApiVersion!==fieldApiVersion)issues.push('Production backend does not contain the audited field API release');
  return issues;
}
export async function verifyFieldBackend(request=fetch){
  const url=fieldOrigin+'/api/config';
  try{
    const response=await request(url,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok||response.redirected||(response.url&&response.url!==url))return ['Production configuration unavailable or redirected'];
    return fieldBackendIssues(await response.json());
  }catch{return ['Production configuration could not be verified'];}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const issues=await verifyFieldBackend();
  if(issues.length){console.error('HaulDirect field build NO-GO:');issues.forEach(s=>console.error('- '+s));process.exitCode=1;}
  else console.log('HaulDirect production field API and Firebase registration verified. This is not an authenticated device test.');
}
