import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APPROVED_PHASE4_PREVIEW_ORIGINS,APPROVED_PHASE5_PREVIEW_ORIGINS,APPROVED_PHASE3_PREVIEW_ORIGINS,resolveIntegratedPreview,readPhase3Assignments,readPhase4Assignments,HAULDIRECT_PROJECT_ID,HAULDIRECT_FIREBASE_CONFIG} from '../hauldirect/connection.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const config=()=>({mode:'live',firebase:{projectId:HAULDIRECT_PROJECT_ID,authDomain:HAULDIRECT_FIREBASE_CONFIG.authDomain}});
const identity={uid:'uid-a',email:'fixture@example.invalid',token:'never-transmit',claims:{aud:HAULDIRECT_PROJECT_ID,iss:'https://securetoken.google.com/hauldirect-16e5a',sub:'uid-a',email:'fixture@example.invalid'}};
test('separate internal pilot profile; never references legacy or production release',()=>{
  const eas=JSON.parse(read('eas.json'));
  assert.deepEqual(Object.keys(eas.build),['hauldirect-pilot']);
  assert.equal(eas.build['hauldirect-pilot'].distribution,'internal');
  assert.equal(eas.build['hauldirect-pilot'].android.buildType,'apk');
  assert.equal(eas.build['hauldirect-pilot'].ios.simulator,false);
  assert.equal(eas.submit,undefined);
  assert.doesNotMatch(JSON.stringify(eas),/veloz|rork|production|projectId|app-bundle/i);
  assert.deepEqual(eas.build['hauldirect-pilot'].env,{APP_ENV:'preview',EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1'});
});
test('unique HaulDirect identifiers, no inherited EAS project, background location or push declarations',()=>{
  const app=JSON.parse(read('app.json')).expo;
  assert.equal(app.slug,'hauldirect-driver');assert.equal(app.name,'HaulDirect Driver');assert.equal(app.ios.bundleIdentifier,'com.hauldirect.driver');assert.equal(app.android.package,'com.hauldirect.driver');assert.equal(app.scheme,'hauldirect-driver');
  assert.equal(app.extra?.eas?.projectId,undefined);assert.equal(app.updates?.url,undefined);
  assert.doesNotMatch(JSON.stringify(app),/veloz|rork|remote-notification|ACCESS_BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION|expo-task-manager|expo-notifications/i);
  assert.match(app.ios.infoPlist.NSCameraUsageDescription,/HaulDirect/);assert.equal(app.plugins.find(x=>Array.isArray(x)&&x[0]==='expo-image-picker')[1].microphonePermission,false);
});
test('unset Phase 5 preserves standalone checkpoints, mismatched/unapproved integrated origin fails closed',()=>{
  const pinned=APPROVED_PHASE5_PREVIEW_ORIGINS[0];assert.ok(APPROVED_PHASE4_PREVIEW_ORIGINS.includes(pinned));
  assert.equal(resolveIntegratedPreview(pinned,pinned),pinned);assert.equal(resolveIntegratedPreview(undefined,undefined),null);
  for(const pair of [[undefined,pinned],[APPROVED_PHASE4_PREVIEW_ORIGINS[0],pinned],[pinned,'https://rork-hauldirect.vercel.app'],['https://evil.invalid','https://evil.invalid'],[pinned,pinned+'/path']])assert.throws(()=>resolveIntegratedPreview(...pair),e=>e.code==='wrong-backend');
  const app=read('hauldirect/ConnectionApp.tsx');assert.match(app,/if\(phase5ConfigurationInvalid\)\{setError/);assert.match(app,/disabled=\{busy\|\|phase5ConfigurationInvalid\|\|firebasePilotConfigurationInvalid\}/);
});
test('aborted Phase 3/4 preflight cannot transmit credentials',async()=>{
  for(const [client,origin] of [[readPhase3Assignments,APPROVED_PHASE3_PREVIEW_ORIGINS[0]],[readPhase4Assignments,APPROVED_PHASE4_PREVIEW_ORIGINS[0]]]){
    const controller=new AbortController(),calls=[];
    const request=async(url,init)=>{calls.push({url,init});controller.abort();return Response.json(config());};
    await assert.rejects(client({apiOrigin:origin,identity,signal:controller.signal},request),e=>e.code==='backend-offline');assert.equal(calls.length,1);assert.equal(calls[0].init.headers.Authorization,undefined);
  }
});
test('committed environment examples are blank and all application operations remain on standalone entry',()=>{
  const env=read('.env.example').split(/\r?\n/).filter(x=>x&&!x.startsWith('#'));
  assert.ok(env.every(x=>/^EXPO_PUBLIC_HAULDIRECT_[A-Z0-9_]+=$/.test(x)));
  const entry=read('hauldirect-entry.js');assert.match(entry,/import ConnectionApp from '.\/hauldirect\/ConnectionApp'/);assert.doesNotMatch(entry,/import .*expo-router\/entry|LocationTracking|Veloz/);
});
test('EAS interlock requires explicit project approval, stable Firebase pilot, internal build and no obsolete preview environment',async()=>{
  const {pilotBuildIssues,approvedPilotOrigin}=await import('./verify-hauldirect-pilot-build.mjs');
  assert.equal(approvedPilotOrigin,'https://us-central1-hauldirect-16e5a.cloudfunctions.net');
  const app=JSON.parse(read('app.json')).expo,eas=JSON.parse(read('eas.json'));
  assert.match(pilotBuildIssues(app,eas,{}).join(';'),/not been explicitly linked and approved/);
  const project='11111111-2222-3333-4444-555555555555',linked={...app,android:{...app.android,versionCode:13},extra:{eas:{projectId:project}}};
  const env={EAS_BUILD_PROFILE:'hauldirect-pilot',HD_APPROVED_EAS_PROJECT_ID:project,EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1'};
  assert.deepEqual(pilotBuildIssues(linked,eas,env),[]);
  for(const override of [{EAS_BUILD_PROFILE:'production'},{EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'0'},{HD_APPROVED_EAS_PROJECT_ID:'other'},{EXPO_PUBLIC_HAULDIRECT_PHASE4_API_ORIGIN:'https://rork-hauldirect.vercel.app'},{EXPO_PUBLIC_RORK_FUNCTIONS_URL:'legacy'},{EXPO_PUBLIC_HAULDIRECT_API_ORIGIN:'https://rork-hauldirect.vercel.app'}])assert.notEqual(pilotBuildIssues(linked,eas,{...env,...override}).length,0);
  assert.equal(JSON.parse(read('package.json')).scripts['eas-build-pre-install'],'node scripts/verify-hauldirect-pilot-build.mjs');
});
test('dynamic Expo config can no longer switch the clone into the old signature-test app',async()=>{
  const {createRequire}=await import('node:module');
  const configure=createRequire(import.meta.url)('../app.config.js');
  const config=JSON.parse(read('app.json')).expo;
  const old=process.env.VELOZ_SIGNATURE_TEST;
  try{delete process.env.VELOZ_SIGNATURE_TEST;assert.equal(configure({config}),config);process.env.VELOZ_SIGNATURE_TEST='1';assert.throws(()=>configure({config}),/Legacy runtime/);}
  finally{if(old===undefined)delete process.env.VELOZ_SIGNATURE_TEST;else process.env.VELOZ_SIGNATURE_TEST=old;}
  assert.throws(()=>configure({config:{...config,slug:'other'}}),/identity mismatch/);
});


test('stable Firebase driver identity and assignment functions use only scoped bearer-auth GETs', async () => {
  const {verifyFirebaseDriverIdentity,readFirebaseDriverAssignments,HAULDIRECT_DRIVER_FUNCTIONS}=await import('../hauldirect/connection.ts');
  const driver={id:'driver-a',uid:identity.uid,email:identity.email,name:'TEST Driver',active:true};
  const response={ok:true,version:1,mode:'identity_only_pilot',projectId:HAULDIRECT_PROJECT_ID,role:'driver',operationsEnabled:false,driver};
  const calls=[];
  const request=async(url,init)=>{calls.push({url,init});return Response.json(url.endsWith('hauldirectDriverIdentity')?response:{ok:true,version:1,mode:'phase3_read_only',projectId:HAULDIRECT_PROJECT_ID,driver,assignments:[]});};
  const checked=await verifyFirebaseDriverIdentity({identity},request);
  assert.deepEqual(checked,{id:driver.id,name:driver.name});
  assert.deepEqual(await readFirebaseDriverAssignments({identity},checked,request),{driver:checked,assignments:[]});
  assert.deepEqual(calls.map(c=>c.url),[HAULDIRECT_DRIVER_FUNCTIONS+'/hauldirectDriverIdentity',HAULDIRECT_DRIVER_FUNCTIONS+'/hauldirectDriverAssignments']);
  assert.ok(calls.every(c=>c.init.method==='GET'&&c.init.headers.Authorization==='Bearer never-transmit'));
  for(const bad of [{...response,operationsEnabled:true},{...response,projectId:'veloz-os'},{...response,driver:{...driver,uid:'foreign'}},{...response,driver:{...driver,active:false}}]) {
    await assert.rejects(verifyFirebaseDriverIdentity({identity},async()=>Response.json(bad)),e=>e.code==='invalid-profile');
  }
  await assert.rejects(readFirebaseDriverAssignments({identity},checked,async()=>Response.json({ok:false,code:'pilot_disabled'},{status:404})),e=>e.code==='backend-offline');
  const screen=read('hauldirect/ConnectionApp.tsx');
  assert.match(screen,/driver = await checkFirebasePilotIdentity\(identity\)/);
  assert.match(screen,/catch \{ setError\(assignmentUnavailable\); \}/);
});
