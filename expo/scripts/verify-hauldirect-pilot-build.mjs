// EAS pre-install safety interlock. No network or automatic project creation.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const approvedPilotOrigin='https://rork-hauldirect-g1u4lndms-roberts-projects-13dd17d9.vercel.app';
export function pilotBuildIssues(app,eas,env){
  const issues=[];
  const project=app.extra?.eas?.projectId,approved=env.HD_APPROVED_EAS_PROJECT_ID;
  if(app.name!=='HaulDirect Driver'||app.slug!=='hauldirect-driver'||app.ios?.bundleIdentifier!=='com.hauldirect.driver'||app.android?.package!=='com.hauldirect.driver'||app.scheme!=='hauldirect-driver')issues.push('App identity mismatch');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project??'')||project!==approved)issues.push('Dedicated HaulDirect EAS project has not been explicitly linked and approved');
  if(app.updates?.url||app.ios?.infoPlist?.UIBackgroundModes?.length||app.android?.permissions?.some(p=>/BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION/.test(p)))issues.push('Inherited updates or background capability detected');
  const profiles=Object.keys(eas.build??{});
  if(profiles.length!==1||profiles[0]!=='hauldirect-pilot'||eas.build['hauldirect-pilot']?.distribution!=='internal'||eas.build['hauldirect-pilot']?.android?.buildType!=='apk'||eas.submit)issues.push('Only the internal HaulDirect pilot profile is permitted');
  if(env.EAS_BUILD_PROFILE!=='hauldirect-pilot')issues.push('Unexpected EAS build profile');
  if(env.EXPO_PUBLIC_HAULDIRECT_PHASE4_API_ORIGIN!==approvedPilotOrigin||env.EXPO_PUBLIC_HAULDIRECT_PHASE5_API_ORIGIN!==approvedPilotOrigin)issues.push('Both evidence and communications must use the exact approved integrated preview');
  if(env.EXPO_PUBLIC_HAULDIRECT_API_ORIGIN||env.EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN&&env.EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN!==approvedPilotOrigin)issues.push('Unapproved secondary backend configured');
  if(Object.keys(env).some(k=>/^(EXPO_PUBLIC_RORK_|VELOZ_)/i.test(k)&&env[k]))issues.push('Legacy runtime environment detected');
  return issues;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const app=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo,eas=JSON.parse(readFileSync(new URL('../eas.json',import.meta.url),'utf8'));
  const issues=pilotBuildIssues(app,eas,process.env);
  if(issues.length){console.error('HaulDirect internal build blocked:');issues.forEach(s=>console.error('- '+s));process.exitCode=1;}
  else console.log('HaulDirect isolated pilot build configuration checks passed. No live connectivity implied.');
}
