import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APPROVED_PHASE4_PREVIEW_ORIGINS,APPROVED_PHASE5_PREVIEW_ORIGINS,APPROVED_PHASE3_PREVIEW_ORIGINS,resolveIntegratedPreview,readPhase3Assignments,readPhase4Assignments,HAULDIRECT_PROJECT_ID,HAULDIRECT_FIREBASE_CONFIG} from '../hauldirect/connection.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const config=()=>({mode:'live',firebase:{projectId:HAULDIRECT_PROJECT_ID,authDomain:HAULDIRECT_FIREBASE_CONFIG.authDomain}});
const identity={uid:'uid-a',email:'fixture@example.invalid',token:'never-transmit',claims:{aud:HAULDIRECT_PROJECT_ID,iss:'https://securetoken.google.com/hauldirect-16e5a',sub:'uid-a',email:'fixture@example.invalid'}};
test('dedicated internal profiles and explicit live store profile; no legacy or automatic submission',()=>{
  const eas=JSON.parse(read('eas.json'));
  assert.deepEqual(Object.keys(eas.build),['hauldirect-pilot','hauldirect-field','hauldirect-store']);
  assert.equal(eas.build['hauldirect-pilot'].distribution,'internal');
  assert.equal(eas.build['hauldirect-pilot'].android.buildType,'apk');
  assert.equal(eas.build['hauldirect-pilot'].ios.simulator,false);
  assert.equal(eas.submit,undefined);
  assert.doesNotMatch(JSON.stringify(eas),/veloz|rork|production|projectId/i);
  assert.equal(eas.cli.appVersionSource,'local');
  assert.deepEqual(eas.build['hauldirect-store'],{distribution:'store',android:{buildType:'app-bundle'},ios:{simulator:false},env:{EXPO_PUBLIC_HAULDIRECT_FIELD:'1',HD_APPROVED_EAS_PROJECT_ID:'d11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b'}});
  assert.deepEqual(eas.build['hauldirect-pilot'].env,{APP_ENV:'preview',EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1',HD_APPROVED_EAS_PROJECT_ID:'d11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b'});
});
test('unique HaulDirect identifiers, dedicated EAS project, background location or push declarations',()=>{
  const app=JSON.parse(read('app.json')).expo;
  assert.equal(app.slug,'hauldirect-driver');assert.equal(app.name,'HaulDirect Driver');assert.equal(app.ios.bundleIdentifier,'com.altanivelgroup.hauldirect.driver');assert.equal(app.android.package,'com.hauldirect.driver');assert.equal(app.scheme,'hauldirect-driver');
  assert.equal(app.extra?.eas?.projectId,'d11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b');assert.equal(app.updates?.url,undefined);
  assert.doesNotMatch(JSON.stringify({...app,android:{...app.android,blockedPermissions:undefined}}),/veloz|rork|remote-notification|ACCESS_BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION|expo-task-manager|expo-notifications/i);
  for(const permission of ['RECORD_AUDIO','ACCESS_BACKGROUND_LOCATION','FOREGROUND_SERVICE_LOCATION','POST_NOTIFICATIONS','SYSTEM_ALERT_WINDOW'])assert.ok(app.android.blockedPermissions.includes('android.permission.'+permission));
  assert.match(app.ios.infoPlist.NSCameraUsageDescription,/HaulDirect/);assert.equal(app.plugins.find(x=>Array.isArray(x)&&x[0]==='expo-image-picker')[1].microphonePermission,false);
});
test('unset Phase 5 preserves standalone checkpoints, mismatched/unapproved integrated origin fails closed',()=>{
  const pinned=APPROVED_PHASE5_PREVIEW_ORIGINS[0];assert.ok(APPROVED_PHASE4_PREVIEW_ORIGINS.includes(pinned));
  assert.equal(resolveIntegratedPreview(pinned,pinned),pinned);assert.equal(resolveIntegratedPreview(undefined,undefined),null);
  for(const pair of [[undefined,pinned],[APPROVED_PHASE4_PREVIEW_ORIGINS[0],pinned],[pinned,'https://rork-hauldirect.vercel.app'],['https://evil.invalid','https://evil.invalid'],[pinned,pinned+'/path']])assert.throws(()=>resolveIntegratedPreview(...pair),e=>e.code==='wrong-backend');
  const app=read('hauldirect/ConnectionApp.tsx');assert.match(app,/if\(phase5ConfigurationInvalid\)\{setError/);assert.match(app,/disabled=\{busy\|\|phase5ConfigurationInvalid\|\|firebasePilotConfigurationInvalid\|\|!!error&&!password\}/);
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
  const project='d11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b',linked={...app,android:{...app.android,versionCode:13},extra:{eas:{projectId:project}}};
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


import {liveFleet,decodeFleet} from '../hauldirect/connection.ts';
const empty={photos:[],signedAt:'',signatureKey:'',signerName:''};
const photo={...empty,photos:[{id:'picture',key:'fleet/load1/pickup/picture.jpg'}]};
const confirmed={...photo,photoConfirmedAt:'2026-12-29T10:00:00Z',photoConfirmedBy:'driver@example.invalid'};
const signed={...confirmed,signedAt:'2026-12-29',signatureKey:'signature',signerName:'Shipper'};
const load={id:'load1',reference:'FL-12',driverId:'d1',status:'en_route',shipmentKind:'freight',commodity:'Tools',pickup:empty,delivery:empty};
const fleet=(row=load)=>({me:{role:'driver',driverId:'d1',name:'Driver'},loads:[row]});
const decode=row=>decodeFleet(fleet(row),identity).assignments[0];
const live={mode:'live',firebase:HAULDIRECT_FIREBASE_CONFIG,fieldApiVersion:1};
function responses(...values){
  const calls=[];
  const request=async(url,init)=>{
    calls.push({url,init});
    const v=values.shift();
    return v instanceof Response?v:Response.json(v);
  };
  return {calls,request};
}
test('internal Android field distribution is isolated from the identity test profile',async()=>{
 const {pilotBuildIssues}=await import('./verify-hauldirect-pilot-build.mjs');
 const app=JSON.parse(read('app.json')).expo,eas=JSON.parse(read('eas.json'));
 const env={...eas.build['hauldirect-field'].env,EAS_BUILD_PROFILE:'hauldirect-field',EAS_BUILD_PLATFORM:'android'};
 assert.deepEqual(pilotBuildIssues(app,eas,env),[]);
 for(const bad of [{EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1'},{EAS_BUILD_PLATFORM:'ios'},{EXPO_PUBLIC_HAULDIRECT_FIELD:'0'},{EXPO_PUBLIC_HAULDIRECT_API_ORIGIN:'https://example.invalid'}])
   assert.ok(pilotBuildIssues(app,eas,{...env,...bad}).length);
});
test('owner sees only own runs, active driver rejects foreign loads and duplicates',()=>{
 const me={role:'owner',driverId:'owner',name:identity.email};
 const owner={...load,id:'self',driverId:'owner'};
 assert.deepEqual(decodeFleet({me,loads:[load,owner]},identity).assignments.map(a=>a.id),['self']);
 assert.throws(()=>decodeFleet({me:{...me,name:'other@example.invalid'},loads:[]},identity));
 assert.throws(()=>decodeFleet(fleet(owner),identity));
 assert.throws(()=>decodeFleet({...fleet(),loads:[load,load]},identity));
});
test('live preflight stops demo, wrong project, redirected response and denied account',async()=>{
 for(const v of [{mode:'demo'}, {...live,firebase:{...live.firebase,projectId:'other'}}]){
  const m=responses(v);
  await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},undefined,m.request));
  assert.equal(m.calls.length,1);
  assert.equal(m.calls[0].init.headers.Authorization,undefined);
 }
 for(const status of [401,403,404])await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},undefined,responses(live,new Response(null,{status})).request));
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},undefined,async()=>({redirected:true,ok:true})));
});
test('pickup and delivery require separate evidence',()=>{
 assert.equal(decode(load).controls.advanceTo,null);
 assert.equal(decode({...load,pickup:photo}).controls.canSign,false);
 assert.equal(decode({...load,pickup:photo}).controls.canConfirm,true);
 assert.equal(decode({...load,pickup:confirmed}).controls.canSign,true);
 assert.equal(decode({...load,pickup:confirmed}).controls.canPhoto,false);
 assert.equal(decode({...load,pickup:signed}).controls.advanceTo,'in_transit');
 const transit={...load,status:'in_transit',pickup:signed};
 assert.equal(decode(transit).controls.advanceTo,null);
 assert.equal(decode({...transit,delivery:photo}).controls.advanceTo,null);
 assert.equal(decode({...transit,delivery:signed}).controls.advanceTo,'delivered');
 assert.equal(decode({...transit,status:'delivered',delivery:signed}).controls.phase,null);
});
test('real dispatch paths, authenticated photo and signature forms, advance confirmation',async()=>{
 for(const kind of ['photo','signature']){
   const before={...load,pickup:kind==='photo'?empty:confirmed},after={...load,pickup:kind==='photo'?photo:signed};
   const file=new Blob(['abc'],{type:kind==='photo'?'image/jpeg':'image/png'});
   const upload={kind,file,phase:'pickup',size:3,signerName:kind==='photo'?'':'Shipper'};
   const m=responses(live,fleet(before),fleet(after));
   await liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(before),upload},m.request);
   assert.deepEqual(m.calls.map(c=>c.url),['config','fleet','fleet/file'].map(path=>'https://rork-hauldirect.vercel.app/api/'+path));
   assert.equal(m.calls[2].init.body.get('kind'),kind);
   assert.equal(m.calls[2].init.body.get('id'),load.id);
   assert.equal(m.calls[2].init.headers.Authorization,'Bearer '+identity.token);
 }
 const ready={...load,pickup:signed};
 const m=responses(live,fleet(ready),fleet({...ready,status:'in_transit'}));
 await liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(ready)},m.request);
 assert.deepEqual(JSON.parse(m.calls[2].init.body),{action:'advance',id:load.id,from:'en_route'});
});
test('reassigned and stale shipments never submit a write',async()=>{
 for(const current of [{...load,driverId:'d2'},{...load,status:'delivered'},load]){
  const m=responses(live,fleet(current));
  await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode({...load,pickup:signed})},m.request));
  assert.equal(m.calls.length,2);
 }
});

import {verifyLiveFleetIdentity} from '../hauldirect/connection.ts';
test('field identity verifies owner without accessing shipments',async()=>{
 const m=responses(live,{ok:true,email:identity.email});
 assert.deepEqual(await verifyLiveFleetIdentity({identity},m.request),{id:'owner',name:identity.email});
 assert.deepEqual(m.calls.map(c=>c.url),['config','operator/me'].map(x=>'https://rork-hauldirect.vercel.app/api/'+x));
 assert.equal(m.calls[0].init.headers.Authorization,undefined);
 assert.equal(m.calls[1].init.headers.Authorization,'Bearer '+identity.token);
});
test('active driver sign-in uses existing role endpoints and exact email',async()=>{
 const driver={id:'d1',name:'Driver',email:identity.email,active:true};
 const m=responses(live,new Response(null,{status:403}),{ok:true,email:identity.email,driver});
 assert.deepEqual(await verifyLiveFleetIdentity({identity},m.request),{id:'d1',name:'Driver'});
 assert.deepEqual(m.calls.map(c=>c.url),['config','operator/me','driver/me'].map(x=>'https://rork-hauldirect.vercel.app/api/'+x));
 for(const bad of [{...driver,active:false},{...driver,email:'wrong@example.invalid'},{...driver,id:'owner'}]){
  await assert.rejects(verifyLiveFleetIdentity({identity},responses(live,new Response(null,{status:403}),{ok:true,email:identity.email,driver:bad}).request),e=>e.code==='invalid-profile');
 }
});
test('identity rejects wrong backend, expired session, unlisted account and mismatched owner',async()=>{
 const wrong=responses({...live,firebase:{...live.firebase,projectId:'other'}});
 await assert.rejects(verifyLiveFleetIdentity({identity},wrong.request),e=>e.code==='wrong-backend');
 assert.equal(wrong.calls.length,1);
 for(const status of [401,500]){
  const m=responses(live,new Response(null,{status}));
  await assert.rejects(verifyLiveFleetIdentity({identity},m.request));
  assert.equal(m.calls.length,2);
 }
 await assert.rejects(verifyLiveFleetIdentity({identity},responses(live,{ok:true,email:'wrong@example.invalid'}).request),e=>e.code==='identity-mismatch');
 await assert.rejects(verifyLiveFleetIdentity({identity},responses(live,new Response(null,{status:403}),new Response(null,{status:403})).request),e=>e.code==='driver-not-active');
});
test('field screen distinguishes authorized sign-in from transient board failure',()=>{
 const screen=read('hauldirect/ConnectionApp.tsx');
 assert.match(screen,/driver=await checkFieldIdentity\(identity\)/);
 assert.match(screen,/if\(pilot.driver.id!==driver.id\)throw new ConnectionError\('identity-mismatch'\)/);
 assert.match(screen,/if\(!\(err instanceof ConnectionError\)\|\|err.code!=='backend-offline'\)throw err;/);
});

test('field reads and mutations are bound to previously authorized driver id',async()=>{
 const other={...fleet(),me:{role:'driver',driverId:'d2',name:'Other'},loads:[{...load,driverId:'d2'}]};
 const m=responses(live,other);
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(load)},m.request),e=>e.code==='identity-mismatch');
 assert.equal(m.calls.length,2);
 const n=responses(live,other);
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},undefined,n.request),e=>e.code==='identity-mismatch');
 assert.equal(n.calls.length,2);
});
test('live freight assignment preserves actual pickup, delivery, timing, instructions and weight',()=>{
 const row={...load,originBusiness:'Warehouse',originStreet:'100 Test Street',originCity:'Las Vegas',originState:'NV',originZip:'89030',originContactName:'Dock',originContactPhone:'5550100000',pickupStart:'08:00',pickupEnd:'10:00',destStreet:'200 Test Street',destCity:'Henderson',destState:'NV',deliveryStart:'14:00',transportNotes:'Use dock 2',freightWeightLbs:500,freightPieces:2,freightPallets:1};
 const result=decode(row);
 assert.equal(result.originCity,'Las Vegas');
 assert.equal(result.liveDetails.pickup.street,'100 Test Street');
 assert.equal(result.liveDetails.pickup.start,'08:00');
 assert.equal(result.liveDetails.delivery.street,'200 Test Street');
 assert.equal(result.liveDetails.delivery.start,'14:00');
 assert.equal(result.liveDetails.notes,'Use dock 2');
 assert.equal(result.liveDetails.freightWeightLbs,500);
 assert.equal(result.liveDetails.freightPieces,2);
 assert.equal(decode({...row,freightWeightLbs:0}).liveDetails.freightWeightLbs,null);
});
test('active shipments precede completed history and zero assignments are a verified response',()=>{
 const result=decodeFleet({...fleet(),loads:[{...load,id:'done',status:'delivered',deliveryDate:'2026-12-30'},{...load,id:'active',status:'booked',pickupDate:'2026-12-31'}]},identity);
 assert.deepEqual(result.assignments.map(a=>a.id),['active','done']);
 assert.deepEqual(decodeFleet({...fleet(),loads:[]},identity).assignments,[]);
});
test('native board shows unavailable rather than empty when no verified snapshot exists',()=>{
 const board=read('hauldirect/AssignmentBoard.tsx');
 assert.match(board,/Assignments unavailable/);
 assert.match(board,/snapshot\.assignments\.length===0/);
 assert.match(board,/item\.liveDetails\?\.notes/);
});

import {readLiveEvidencePhoto} from '../hauldirect/connection.ts';
test('carrier confirms exact stored photo ids, signature opens only after acknowledged confirmation',async()=>{
 const behind={...load,pickup:photo},after={...load,pickup:confirmed};
 const m=responses(live,fleet(behind),fleet(after));
 const next=await liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(behind),confirmPhase:'pickup'},m.request);
 assert.equal(next.assignments[0].controls.canSign,true);
 assert.deepEqual(JSON.parse(m.calls[2].init.body),{action:'confirmEvidence',id:load.id,phase:'pickup',photoIds:['picture']});
 const stale=responses(live,fleet({...behind,pickup:{...photo,photos:[...photo.photos,{id:'other',key:'fleet/load1/pickup/other.jpg'}]}}));
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(behind),confirmPhase:'pickup'},stale.request),e=>e.code==='stale');
 assert.equal(stale.calls.length,2);
 const notConfirmed=responses(live,fleet(behind),fleet(behind));
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(behind),confirmPhase:'pickup'},notConfirmed.request),e=>e.code==='stale');
});
test('unsigned photo set rejects direct signature, confirmation cannot unlock delivery early',async()=>{
 const behind={...load,pickup:photo};
 const m=responses(live,fleet(behind));
 const upload={kind:'signature',phase:'pickup',signerName:'Shipper',size:3,file:new Blob(['abc'],{type:'image/png'})};
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(behind),upload},m.request),e=>e.code==='evidence_locked');
 assert.equal(m.calls.length,2);
 const n=responses(live,fleet(behind));
 await assert.rejects(liveFleet({identity,expectedDriverId:'d1'},{assignment:decode(behind),confirmPhase:'delivery'},n.request));
 assert.equal(n.calls.length,2);
});
test('photo review fetches only the private matching evidence image and verifies content',async()=>{
 const behind={...load,pickup:photo};
 const m=responses(live,fleet(behind),new Response(new Uint8Array([255,216,255,0]),{headers:{'content-type':'image/jpeg'}}));
 const bytes=await readLiveEvidencePhoto({identity,expectedDriverId:'d1'},decode(behind),'pickup','picture',m.request);
 assert.equal(bytes.byteLength,4);
 assert.match(m.calls[2].url,/\/api\/fleet\/file\?id=load1&key=fleet%2Fload1%2Fpickup%2Fpicture.jpg$/);
 assert.equal(m.calls[2].init.headers.Authorization,'Bearer '+identity.token);
 const n=responses(live,fleet(behind));
 await assert.rejects(readLiveEvidencePhoto({identity,expectedDriverId:'d1'},decode(behind),'pickup','foreign',n.request));
 assert.equal(n.calls.length,2);
});
test('native review panel requires loaded photos before confirmation and opens verified signature',()=>{
 const board=read('hauldirect/Phase4Board.tsx');
 assert.match(board,/review\.loaded/);
 assert.match(board,/onConfirmEvidence\(review.assignment,review.phase\)/);
 assert.match(board,/setSigning\(\{assignment:fresh,phase:review.phase\}\)/);
});

import {decodeLiveEquipment,liveEquipmentPayload,liveEquipment} from '../hauldirect/connection.ts';
const eqUnit={id:'unit1',kind:'truck',unitNumber:'01',specs:'Test truck',status:'available',driverId:'d1',onLoad:false,revision:'2026-12-30T10:00:00Z',details:{make:'Chevrolet',mpgEmpty:'15.7',vin:'1GC4YTEY6RF123456'}};
const eqDriver={...fleet(),loads:[{...load,truckId:'unit1'}],equipmentVersion:1,units:[eqUnit],drivers:[{id:'d1',name:'Driver'}]};
const eqOwner={...eqDriver,me:{role:'owner',driverId:'owner',name:identity.email},loads:[],drivers:[{id:'d1',name:'Driver',active:true}]};
test('equipment uses actual fleet units, active assigned access, and read-only driver role',()=>{
 const driver=decodeLiveEquipment(eqDriver,identity,'d1');
 assert.equal(driver.canEdit,false);
 assert.equal(driver.units[0].details.mpgEmpty,'15.7');
 assert.throws(()=>decodeLiveEquipment({...eqDriver,loads:[],units:[{...eqUnit,driverId:'other'}]},identity,'d1'),e=>e.code==='identity-mismatch');
 assert.throws(()=>decodeLiveEquipment({...eqDriver,loads:[{...load,truckId:'unit1',status:'delivered'}],units:[{...eqUnit,driverId:'other'}]},identity,'d1'),e=>e.code==='identity-mismatch');
 assert.equal(decodeLiveEquipment(eqOwner,identity,'owner').canEdit,true);
 assert.equal(decodeLiveEquipment({...eqOwner,equipmentVersion:undefined},identity,'owner').canEdit,false);
});
const draftUnit={kind:'trailer',unitNumber:'02',specs:'Open carrier',driverId:'owner',details:{trailerType:'Open Car Hauler',carCapacity:'1'}};
test('equipment rejects driver writes, old backend, duplicate units and stale revisions',()=>{
 const owner=decodeLiveEquipment(eqOwner,identity,'owner');
 assert.throws(()=>liveEquipmentPayload({draft:draftUnit},decodeLiveEquipment(eqDriver,identity,'d1')),e=>e.code==='owner_required');
 assert.throws(()=>liveEquipmentPayload({draft:draftUnit},{...owner,canEdit:false}),e=>e.code==='backend_update_required');
 assert.throws(()=>liveEquipmentPayload({draft:{...draftUnit,kind:'truck',unitNumber:'01'}},owner),e=>e.code==='duplicate_unit');
 const old={...eqUnit,revision:'old'};
 assert.throws(()=>liveEquipmentPayload({draft:{...draftUnit,kind:'truck'},existing:old},owner),e=>e.code==='stale_equipment');
 assert.equal(liveEquipmentPayload({draft:{...draftUnit,kind:'truck'},existing:eqUnit},owner).expectedRevision,eqUnit.revision);
});
test('owner equipment add uses current authenticated fleet API and confirms persisted details',async()=>{
 const newUnit={id:'unit2',kind:'trailer',unitNumber:'02',specs:'Open carrier',driverId:'owner',status:'available',onLoad:false,revision:'2026-12-30T10:05:00Z',details:draftUnit.details};
 const m=responses(live,eqOwner,{...eqOwner,units:[eqUnit,newUnit]});
 const next=await liveEquipment({identity,expectedDriverId:'owner'},{draft:draftUnit},m.request);
 assert.equal(next.units.length,2);
 assert.equal(m.calls[2].url,'https://rork-hauldirect.vercel.app/api/fleet');
 assert.equal(m.calls[2].init.headers.Authorization,'Bearer '+identity.token);
 assert.deepEqual(JSON.parse(m.calls[2].init.body),{action:'addUnit',kind:'trailer',unitNumber:'02',specs:'Open carrier',driverId:'owner',trailerType:'Open Car Hauler',carCapacity:'1'});
 const n=responses(live,eqOwner,{...eqOwner,units:[eqUnit,{...newUnit,details:{}}]});
 await assert.rejects(liveEquipment({identity,expectedDriverId:'owner'},{draft:draftUnit},n.request),e=>e.code==='save_unconfirmed');
 const d=responses(live,eqDriver);
 await assert.rejects(liveEquipment({identity,expectedDriverId:'d1'},{draft:draftUnit},d.request),e=>e.code==='owner_required');
 assert.equal(d.calls.length,2);
});
test('native equipment screen is reachable only from live authenticated profile',()=>{
 const screen=read('hauldirect/ConnectionApp.tsx'),profile=read('hauldirect/EquipmentProfile.tsx');
 assert.match(screen,/field&&session\?\.driver&&profileOpen&&isForeground/);
 assert.match(profile,/data\.canEdit/);assert.match(profile,/data\.role==='driver'/);
 assert.doesNotMatch(profile,/firebase\/firestore|veloz-os/);
});

import {downloadLiveFleetDocument} from '../hauldirect/connection.ts';
const actualSigned=(phase)=>({...signed,signatureKey:'fleet/load1/'+phase+'/signature.png',photos:[{id:'picture',key:'fleet/load1/'+phase+'/picture.jpg',at:'2026-12-29T10:00:00Z'}]});
const docRow={...load,status:'in_transit',pickup:actualSigned('pickup')};
const docFleet=(row=docRow)=>({...fleet(row),documentsVersion:1});
const docAssignment=(row=docRow)=>decodeFleet(docFleet(row),identity).assignments[0];
test('real document availability follows signed evidence, status and backend capability',()=>{
 assert.equal(docAssignment().controls.bolReady,true);
 assert.equal(docAssignment().controls.podReady,false);
 assert.equal(decodeFleet(fleet(docRow),identity).assignments[0].controls.bolReady,false);
 assert.equal(docAssignment({...docRow,status:'en_route'}).controls.bolReady,false);
 assert.equal(docAssignment({...docRow,pickup:{...docRow.pickup,signatureKey:'foreign'}}).controls.bolReady,false);
 assert.equal(docAssignment({...docRow,status:'delivered',delivery:actualSigned('delivery')}).controls.podReady,true);
 assert.equal(docAssignment({...docRow,status:'delivered'}).controls.podReady,false);
});
test('live BOL downloads only from private fleet endpoint with validated PDF',async()=>{
 const m=responses(live,docFleet(),new Response('%PDF-1.7',{headers:{'content-type':'application/pdf'}}));
 const bytes=await downloadLiveFleetDocument({identity,expectedDriverId:'d1'},docAssignment(),'pickup',m.request);
 assert.equal(new TextDecoder().decode(bytes),'%PDF-1.7');
 assert.equal(m.calls[2].url,'https://rork-hauldirect.vercel.app/api/fleet/file?id=load1&document=pickup');
 assert.equal(m.calls[2].init.headers.Authorization,'Bearer '+identity.token);
 const d=responses(live,docFleet());
 await assert.rejects(downloadLiveFleetDocument({identity,expectedDriverId:'d1'},docAssignment(),'delivery',d.request),e=>e.code==='document_locked');
 assert.equal(d.calls.length,0);
});
test('live document fails closed for reassignment, old backend, invalid PDF and oversized response',async()=>{
 for(const state of [fleet(docRow),docFleet({...docRow,pickup:empty}),{...docFleet(),loads:[]}]){
  const m=responses(live,state);
  await assert.rejects(downloadLiveFleetDocument({identity,expectedDriverId:'d1'},docAssignment(),'pickup',m.request));
  assert.equal(m.calls.length,2);
 }
 for(const response of [new Response('html',{headers:{'content-type':'application/pdf'}}),new Response('%PDF-', {headers:{'content-type':'application/pdf','content-length':'3800001'}}),new Response('%PDF-',{headers:{'content-type':'text/html'}})]){
  const m=responses(live,docFleet(),response);
  await assert.rejects(downloadLiveFleetDocument({identity,expectedDriverId:'d1'},docAssignment(),'pickup',m.request));
 }
});
test('field board uses live document actions without pilot fallback',()=>{
 assert.match(read('hauldirect/ConnectionApp.tsx'),/field\?downloadLiveFleetDocument\(input,a,p\):downloadPhase4Document/);
 assert.match(read('hauldirect/Phase4Board.tsx'),/props.live\?tr\('Open BOL'/);
});

import {decodeLiveMessageList,decodeLiveMessageThread,liveMessageClient} from '../hauldirect/connection.ts';
const chat={source:'fleet',id:'load1',driverId:'d1',key:'fleet:load1',reference:'FL-12',vehicle:'Cargo',driver:'Driver',status:'en_route',closed:false,lastMessage:'',lastAt:'',unread:false};
const chatList={version:1,role:'driver',driverId:'d1',conversations:[chat]};
const chatThread={version:1,role:'driver',driverId:'d1',conversation:chat,messages:[],limited:false};
const chatInput={identity,expectedDriverId:'d1'};
const chatNonce='12345678-1234-4abc-8abc-123456789abc',msgId='a'.repeat(64);
const storedMsg={id:msgId,body:'At pickup',sender:'driver',author:'Driver',at:'2026-12-30T10:00:00Z',read:false};
test('live messages enforce backend version, identity, source and unique assignment scope',()=>{
 assert.equal(decodeLiveMessageList(chatList,'d1').conversations[0].id,'load1');
 for(const value of [{...chatList,version:undefined},{...chatList,driverId:'other'},{...chatList,role:'owner'},{...chatList,conversations:[{...chat,driverId:'other'}]},{...chatList,conversations:[chat,chat]}])assert.throws(()=>decodeLiveMessageList(value,'d1'));
 assert.equal(decodeLiveMessageList({...chatList,role:'owner',driverId:'owner'},'owner').conversations[0].driverId,'d1');
 assert.throws(()=>decodeLiveMessageThread({...chatThread,conversation:{...chat,id:'load2',key:'fleet:load2'}},'d1',chat));
});
test('live driver sends to actual shared message center and confirms stored message',async()=>{
 const m=responses(live,chatThread,{ok:true,messageId:msgId},{...chatThread,messages:[storedMsg]});
 const result=await liveMessageClient.mutate(chatInput,chat,{action:'send',body:' At pickup ',nonce:chatNonce},m.request);
 assert.deepEqual(result.messages,[storedMsg]);
 assert.equal(m.calls[0].init.headers.Authorization,undefined);
 assert.equal(m.calls[1].url,'https://rork-hauldirect.vercel.app/api/fleet/messages?source=fleet&id=load1&expectedDriverId=d1');
 assert.equal(m.calls[2].url,'https://rork-hauldirect.vercel.app/api/fleet/messages');
 assert.equal(m.calls[2].init.headers.Authorization,'Bearer '+identity.token);
 assert.deepEqual(JSON.parse(m.calls[2].init.body),{action:'send',body:'At pickup',nonce:chatNonce,source:'fleet',id:'load1',expectedDriverId:'d1'});
});
test('owner receives and reads actual assigned driver message, then replies using same thread',async()=>{
 const ownerInput={identity,expectedDriverId:'owner'},ownerThread={...chatThread,role:'owner',driverId:'owner',messages:[storedMsg]};
 const read=responses(live,ownerThread,{ok:true},ownerThread);
 await liveMessageClient.mutate(ownerInput,chat,{action:'read',seenAt:storedMsg.at},read.request);
 assert.deepEqual(JSON.parse(read.calls[2].init.body),{action:'read',seenAt:storedMsg.at,source:'fleet',id:'load1',expectedDriverId:'d1'});
 const reply={...storedMsg,id:'b'.repeat(64),sender:'owner',author:'Dispatch',body:'Received'};
 const send=responses(live,ownerThread,{ok:true,messageId:reply.id},{...ownerThread,messages:[storedMsg,reply]});
 assert.equal((await liveMessageClient.mutate(ownerInput,chat,{action:'send',body:'Received',nonce:chatNonce},send.request)).messages[1].body,'Received');
});
test('message send fails closed on delivered transport, reassignment, unverified acknowledgement or wrong backend',async()=>{
 const sent={action:'send',body:'At pickup',nonce:chatNonce};
 const closed={...chat,status:'delivered',closed:true};
 const m=responses(live,{...chatThread,conversation:closed});
 await assert.rejects(liveMessageClient.mutate(chatInput,closed,sent,m.request),e=>e.code==='message_locked');assert.equal(m.calls.length,2);
 const foreign=responses(live,{...chatThread,conversation:{...chat,driverId:'other'}});
 await assert.rejects(liveMessageClient.mutate(chatInput,chat,sent,foreign.request));assert.equal(foreign.calls.length,2);
 const unconfirmed=responses(live,chatThread,{ok:true,messageId:msgId},chatThread);
 await assert.rejects(liveMessageClient.mutate(chatInput,chat,sent,unconfirmed.request),e=>e.code==='message_unconfirmed');
 const wrong=responses({...live,firebase:{...live.firebase,projectId:'other'}});
 await assert.rejects(liveMessageClient.list(chatInput,wrong.request),e=>e.code==='wrong-backend');assert.equal(wrong.calls.length,1);
});
test('read receipt cannot mark unseen message or cross into another shipment',async()=>{
 const m=responses(live,chatThread);
 await assert.rejects(liveMessageClient.mutate(chatInput,chat,{action:'read',seenAt:storedMsg.at},m.request));assert.equal(m.calls.length,2);
 const req={...chat,source:'request',key:'request:load1',status:'confirmed'};
 const r=responses(live,{...chatThread,conversation:req});
 await liveMessageClient.thread(chatInput,req,r.request);assert.match(r.calls[1].url,/source=request&/);
});
test('field message center is independently mounted and does not use pilot or GPS',()=>{
 const app=read('hauldirect/ConnectionApp.tsx'),ui=read('hauldirect/LiveMessageCenter.tsx');
 assert.match(app,/field&&session\?\.driver&&messagesOpen&&isForeground/);
 assert.match(ui,/job\.current\?\.abort\(\)/);
 assert.match(ui,/liveMessageClient\.mutate/);
 assert.doesNotMatch(ui,/phase5Client|expo-location|veloz-os|firebase\/firestore/);
});

import {decodeLiveTracking,validLiveGpsPoint,liveTrackingClient} from '../hauldirect/connection.ts';
const gpsInput={identity,expectedDriverId:'d1'};
const gpsRow={source:'fleet',id:'load1',key:'fleet:load1',assignmentId:'d1',reference:'FL-12',vehicle:'Cargo',status:'en_route',canShare:true,sharing:false,leaseExpiresAt:0};
const gpsSnapshot={version:1,role:'driver',driverId:'d1',rows:[gpsRow]};
const gpsSession='12345678-1234-4abc-8abc-123456789abc';
const gpsPoint={lat:36.123,lng:-115.123,timestampMs:Date.now(),speedMph:0,headingDegrees:90};
const gpsAck=(action,extra={})=>({version:1,ok:true,action,session:gpsSession,source:'fleet',id:'load1',assignmentId:'d1',applied:true,expiresAt:action==='stop'?0:Date.now()+120000,timestampMs:action==='location'?gpsPoint.timestampMs:null,...extra});
test('live GPS accepts only shareable current driver assignments and verified actor',()=>{
 assert.equal(decodeLiveTracking(gpsSnapshot,gpsInput)[0].id,'load1');
 assert.deepEqual(decodeLiveTracking({...gpsSnapshot,rows:[{...gpsRow,canShare:false,status:'booked'}]},gpsInput),[]);
 for(const value of [{...gpsSnapshot,version:undefined},{...gpsSnapshot,driverId:'other'},{...gpsSnapshot,rows:[{...gpsRow,assignmentId:'other'}]},{...gpsSnapshot,rows:[{...gpsRow,status:'booked'}]},{...gpsSnapshot,rows:[gpsRow,gpsRow]}])assert.throws(()=>decodeLiveTracking(value,gpsInput));
 const owner={identity,expectedDriverId:'owner'},ownerRows=[{...gpsRow,canShare:false},{...gpsRow,id:'load2',key:'fleet:load2',assignmentId:'owner'}];
 assert.equal(decodeLiveTracking({version:1,role:'owner',driverId:'owner',rows:ownerRows},owner)[0].id,'load2');
});
test('live GPS validates current coordinates without inventing speed or heading',()=>{
 assert.equal(validLiveGpsPoint(gpsPoint),true);
 for(const p of [{...gpsPoint,lat:91},{...gpsPoint,lng:-181},{...gpsPoint,lat:0,lng:0},{...gpsPoint,timestampMs:Date.now()-130000},{...gpsPoint,speedMph:-1},{...gpsPoint,headingDegrees:360}])assert.equal(validLiveGpsPoint(p),false);
 assert.equal(validLiveGpsPoint({...gpsPoint,speedMph:undefined,headingDegrees:undefined}),true);
});
test('native starts, writes and stops the actual shipment GPS endpoint with matching receipts',async()=>{
 for(const action of [{action:'start'},{action:'location',...gpsPoint},{action:'stop'}]){
  const m=responses(live,gpsAck(action.action));
  const result=await liveTrackingClient.command(gpsInput,gpsRow,gpsSession,action,m.request);
  assert.equal(result.applied,true);
  assert.equal(m.calls[0].init.headers.Authorization,undefined);
  assert.equal(m.calls[1].url,'https://rork-hauldirect.vercel.app/api/fleet/tracking');
  assert.equal(m.calls[1].init.headers.Authorization,'Bearer '+identity.token);
  assert.deepEqual(JSON.parse(m.calls[1].init.body),{source:'fleet',id:'load1',session:gpsSession,...action});
 }
});
test('GPS refuses old backend, invalid points, foreign assignments and unconfirmed or stale writes',async()=>{
 const invalid=responses();
 await assert.rejects(liveTrackingClient.command(gpsInput,{...gpsRow,assignmentId:'other'},gpsSession,{action:'start'},invalid.request));assert.equal(invalid.calls.length,0);
 await assert.rejects(liveTrackingClient.command(gpsInput,gpsRow,gpsSession,{action:'location',...gpsPoint,lat:99},invalid.request));assert.equal(invalid.calls.length,0);
 for(const ack of [gpsAck('location',{applied:false}),gpsAck('location',{timestampMs:1}),gpsAck('location',{session:'foreign'}),{ok:true}]){
  const m=responses(live,ack);await assert.rejects(liveTrackingClient.command(gpsInput,gpsRow,gpsSession,{action:'location',...gpsPoint},m.request));
 }
 const stale=responses(live,new Response('{}',{status:409}));
 await assert.rejects(liveTrackingClient.command(gpsInput,gpsRow,gpsSession,{action:'location',...gpsPoint},stale.request),e=>e.code==='tracking_session_ended');
});
test('tracking stays foreground-only and uses actual live GPS client rather than pilot or SOS',()=>{
 const app=read('hauldirect/ConnectionApp.tsx'),ui=read('hauldirect/LiveTrackingBoard.tsx');
 assert.match(app,/field&&session\?\.driver&&<LiveTrackingBoard/);
 assert.match(ui,/requestForegroundPermissionsAsync/);assert.match(ui,/getCurrentPositionAsync/);
 assert.match(ui,/job\.current\?\.abort\(\)/);assert.match(ui,/liveTrackingClient\.command/);
 assert.doesNotMatch(ui,/phase5Client|startLocationUpdatesAsync|TaskManager|veloz-os|SOS/);
});

import {FIELD_API_VERSION} from '../hauldirect/connection.ts';
import {fieldBackendIssues,verifyFieldBackend,fieldApiVersion,fieldOrigin} from './verify-hauldirect-field-readiness.mjs';
test('field release gate rejects outdated backend before sending any credentials',async()=>{
 assert.equal(fieldApiVersion,FIELD_API_VERSION);
 const old=responses({...live,fieldApiVersion:undefined});
 await assert.rejects(verifyLiveFleetIdentity({identity},old.request),e=>e.code==='backend-update-required');
 assert.equal(old.calls.length,1);
 assert.equal(old.calls[0].init.headers.Authorization,undefined);
 assert.deepEqual(fieldBackendIssues(live),[]);
 assert.ok(fieldBackendIssues({...live,fieldApiVersion:undefined}).length);
 assert.ok(fieldBackendIssues({...live,firebase:{...live.firebase,apiKey:'other'}}).length);
 const m=responses(live);
 assert.deepEqual(await verifyFieldBackend(m.request),[]);
 assert.equal(m.calls[0].url,fieldOrigin+'/api/config');
 assert.equal(m.calls[0].init.headers.Authorization,undefined);
 assert.ok((await verifyFieldBackend(responses({...live,fieldApiVersion:0}).request)).length);
});

test('store release uses live field mode on real Android and iOS without weakening existing gates',async()=>{
 const {pilotBuildIssues}=await import('./verify-hauldirect-pilot-build.mjs');
 const app=JSON.parse(read('app.json')).expo,eas=JSON.parse(read('eas.json'));
 assert.equal(app.android.versionCode,15);
 assert.equal(app.ios.buildNumber,'13');
 const env={...eas.build['hauldirect-store'].env,EAS_BUILD_PROFILE:'hauldirect-store'};
 for(const platform of ['android','ios']){
  const active={...env,EAS_BUILD_PLATFORM:platform};
  assert.deepEqual(pilotBuildIssues(app,eas,active),[]);
  for(const bad of [{EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1'},{EXPO_PUBLIC_HAULDIRECT_FIELD:'0'},{HD_APPROVED_EAS_PROJECT_ID:'foreign'},{EXPO_PUBLIC_HAULDIRECT_API_ORIGIN:'https://example.invalid'},{EXPO_PUBLIC_RORK_FUNCTIONS_URL:'legacy'},{EAS_BUILD_PLATFORM:'web'},{EAS_BUILD_PROFILE:'production'}])
   assert.ok(pilotBuildIssues(app,eas,{...active,...bad}).length);
  for(const bad of [{distribution:'internal'},{android:{buildType:'apk'}},{ios:{simulator:true}},{env:{...eas.build['hauldirect-store'].env,EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT:'1'}}]){
   const invalid={...eas,build:{...eas.build,'hauldirect-store':{...eas.build['hauldirect-store'],...bad}}};
   assert.ok(pilotBuildIssues(app,invalid,active).length);
  }
  assert.ok(pilotBuildIssues(app,{...eas,submit:{}},active).length);
  assert.ok(pilotBuildIssues(app,{...eas,cli:{...eas.cli,appVersionSource:'remote'}},active).length);
 }
 assert.ok(pilotBuildIssues({...app,android:{...app.android,versionCode:14}},eas,{...env,EAS_BUILD_PLATFORM:'android'}).length);
 assert.ok(pilotBuildIssues({...app,ios:{...app.ios,buildNumber:'12'}},eas,{...env,EAS_BUILD_PLATFORM:'ios'}).length);
 assert.ok(pilotBuildIssues({...app,ios:{...app.ios,bundleIdentifier:'com.hauldirect.driver'}},eas,{...env,EAS_BUILD_PLATFORM:'ios'}).length);
 assert.ok(pilotBuildIssues({...app,android:{...app.android,package:'com.altanivelgroup.hauldirect.driver'}},eas,{...env,EAS_BUILD_PLATFORM:'android'}).length);
});
