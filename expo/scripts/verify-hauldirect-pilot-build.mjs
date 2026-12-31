// EAS pre-install safety interlock. Public read-only backend preflight; no project creation or submission.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {verifyFieldBackend} from './verify-hauldirect-field-readiness.mjs';
export const approvedPilotOrigin='https://us-central1-hauldirect-16e5a.cloudfunctions.net';
export function pilotBuildIssues(app,eas,env){
  const issues=[];
  const internalField=env.EAS_BUILD_PROFILE==='hauldirect-field';
  const store=env.EAS_BUILD_PROFILE==='hauldirect-store';
  const field=internalField||store;
  if(env.HD_APPROVED_EAS_PROJECT_ID!=='d11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b')issues.push('Unexpected HaulDirect project');
  if(field && (env.EXPO_PUBLIC_HAULDIRECT_FIELD!=='1'||env.EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT)) issues.push('Invalid live field configuration');
  if(internalField && (env.EAS_BUILD_PLATFORM!=='android'||app.android?.versionCode<14)) issues.push('Invalid Android field configuration');
  if(store && (!['android','ios'].includes(env.EAS_BUILD_PLATFORM)||eas.cli?.appVersionSource!=='local'||
      (env.EAS_BUILD_PLATFORM==='android'&&(!Number.isInteger(app.android?.versionCode)||app.android.versionCode<15))||
      (env.EAS_BUILD_PLATFORM==='ios'&&(!/^\d+$/.test(String(app.ios?.buildNumber))||Number(app.ios.buildNumber)<13)))) issues.push('Invalid store platform or build version');
  if(!field && env.EXPO_PUBLIC_HAULDIRECT_FIELD)issues.push('Field mode cannot run in pilot');
  const project=app.extra?.eas?.projectId,approved=env.HD_APPROVED_EAS_PROJECT_ID;
  if(app.name!=='HaulDirect Driver'||app.slug!=='hauldirect-driver'||app.ios?.bundleIdentifier!=='com.altanivelgroup.hauldirect.driver'||app.android?.package!=='com.altanivelgroup.hauldirect.driver'||app.scheme!=='hauldirect-driver')issues.push('App identity mismatch');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project??'')||project!==approved)issues.push('Dedicated HaulDirect EAS project has not been explicitly linked and approved');
  if(app.updates?.url||app.ios?.infoPlist?.UIBackgroundModes?.length||app.android?.permissions?.some(p=>/BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION/.test(p)))issues.push('Inherited updates or background capability detected');
  const profiles=Object.keys(eas.build??{});
  const storeProfile=eas.build?.['hauldirect-store'];
  if(profiles.length!==3||!['hauldirect-pilot','hauldirect-field'].every(key=>{
    const profile=eas.build[key];
    return profile?.distribution==='internal'&&profile.android?.buildType==='apk'&&profile.env?.HD_APPROVED_EAS_PROJECT_ID===project;
  })||storeProfile?.distribution!=='store'||storeProfile.android?.buildType!=='app-bundle'||
      storeProfile.ios?.simulator!==false||storeProfile.env?.HD_APPROVED_EAS_PROJECT_ID!==project||
      storeProfile.env?.EXPO_PUBLIC_HAULDIRECT_FIELD!=='1'||storeProfile.env?.EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT||
      eas.submit)issues.push('Only dedicated HaulDirect internal and store build profiles are permitted (no automatic submission)');
  if(!field && env.EAS_BUILD_PROFILE!=='hauldirect-pilot')issues.push('Unexpected EAS build profile');
  if(eas.build['hauldirect-field']?.env?.EXPO_PUBLIC_HAULDIRECT_FIELD!=='1'||
    eas.build['hauldirect-pilot']?.env?.EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT!=='1'||
    (!field && env.EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT!=='1'))issues.push('Missing distribution selection');
  if(['EXPO_PUBLIC_HAULDIRECT_API_ORIGIN','EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN','EXPO_PUBLIC_HAULDIRECT_PHASE4_API_ORIGIN','EXPO_PUBLIC_HAULDIRECT_PHASE5_API_ORIGIN'].some(k=>!!env[k]?.trim()))issues.push('Remove all obsolete Vercel preview origins: the Firebase pilot uses fixed HTTPS functions');
  if(!Number.isInteger(app.android?.versionCode)||app.android.versionCode<13)issues.push('Use Android versionCode 13 or later for the corrected pilot APK');
  if(Object.keys(env).some(k=>/^(EXPO_PUBLIC_RORK_|VELOZ_)/i.test(k)&&env[k]))issues.push('Legacy runtime environment detected');
  return issues;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const app=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo,eas=JSON.parse(readFileSync(new URL('../eas.json',import.meta.url),'utf8'));
  const issues=pilotBuildIssues(app,eas,process.env);
  if(!issues.length&&['hauldirect-field','hauldirect-store'].includes(process.env.EAS_BUILD_PROFILE))issues.push(...await verifyFieldBackend());
  if(issues.length){console.error('HaulDirect build blocked:');issues.forEach(s=>console.error('- '+s));process.exitCode=1;}
  else console.log('HaulDirect isolated build configuration checks passed. Authenticated device tests remain required.');
}
