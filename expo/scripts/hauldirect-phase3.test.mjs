// Offline/native-independent contract tests. No real auth, credentials, or data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAULDIRECT_PROJECT_ID, HAULDIRECT_FIREBASE_CONFIG, APPROVED_PHASE3_PREVIEW_ORIGINS, resolvePhase3Origin, readPhase3Assignments, decodePhase3Snapshot } from '../hauldirect/connection.ts';
const origin=APPROVED_PHASE3_PREVIEW_ORIGINS[0];
const identity={uid:"uid-a",email:"driver@example.invalid",token:"test-token-never-sent",claims:{aud:HAULDIRECT_PROJECT_ID,iss:"https://securetoken.google.com/hauldirect-16e5a",sub:"uid-a",email:"driver@example.invalid"}};
const config=()=>({mode:"live",firebase:{projectId:HAULDIRECT_PROJECT_ID,authDomain:HAULDIRECT_FIREBASE_CONFIG.authDomain}});
const empty=()=>({photoCount:0,signatureRecorded:false,complete:false});
const assignment=()=>({id:"load-a",driverId:"driver-a",reference:"FL-TEST",status:"booked",shipmentKind:"auto",cargo:"2024 Fixture Truck",originCity:"Fixture Pickup",originState:"NV",destCity:"Fixture Delivery",destState:"CA",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",pickup:empty(),delivery:empty()});
const snapshot=()=>({ok:true,version:1,mode:"phase3_read_only",projectId:HAULDIRECT_PROJECT_ID,driver:{id:"driver-a",uid:"uid-a",email:"driver@example.invalid",name:"TEST Driver",active:true},assignments:[assignment()]});
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});
const code=c=>error=>error?.code===c;
function mock(...responses){const calls=[];return {calls,request:async(url,init)=>{calls.push({url,init});assert.ok(responses.length);const r=responses.shift();if(r instanceof Error)throw r;return r;}};}
const run=(m,overrides={})=>readPhase3Assignments({apiOrigin:origin,identity,...overrides},m.request);

test("accepts approved exact preview",()=>assert.equal(resolvePhase3Origin(origin),origin));
for(const url of ["https://rork-hauldirect.vercel.app","https://rork-hauldirect-roberts-projects-13dd17d9.vercel.app","https://evil.example","http://"+origin.slice(8),origin+"/api",origin+".evil.example",origin+"?x=1","https://user@"+origin.slice(8)]){
  test("refuses non-pilot origin "+url,async()=>{const m=mock();await assert.rejects(run(m,{apiOrigin:url}),code("wrong-backend"));assert.equal(m.calls.length,0);});
}
test("blank pilot origin fails before network",async()=>{const m=mock();await assert.rejects(run(m,{apiOrigin:""}),code("backend-not-configured"));assert.equal(m.calls.length,0);});
test("wrong Firebase identity fails before network",async()=>{const m=mock();await assert.rejects(run(m,{identity:{...identity,claims:{...identity.claims,aud:"veloz-os"}}}),code("identity-mismatch"));assert.equal(m.calls.length,0);});
test("reads config without token then uses exact native pilot GET",async()=>{
  const m=mock(response(config()),response(snapshot()));const result=await run(m);
  assert.equal(result.driver.id,"driver-a");assert.equal(result.assignments[0].id,"load-a");
  assert.deepEqual(m.calls.map(c=>c.url),[origin+"/api/config",origin+"/api/driver/phase3"]);
  assert.ok(!m.calls[0].init.headers.Authorization);
  assert.equal(m.calls[1].init.headers.Authorization,"Bearer "+identity.token);
  assert.ok(m.calls.every(c=>c.init.method==="GET"&&c.init.redirect==="error"&&c.init.cache==="no-store"&&c.init.credentials==="omit"));
});
for(const [name,value] of [["demo",{mode:"demo",firebase:null}],["wrong project",{...config(),firebase:{...config().firebase,projectId:"veloz-os"}}],["wrong auth domain",{...config(),firebase:{...config().firebase,authDomain:"veloz-os.firebaseapp.com"}}]]){
  test("refuses "+name+" before bearer",async()=>{const m=mock(response(value));await assert.rejects(run(m),code("wrong-backend"));assert.equal(m.calls.length,1);});
}
test("refuses expired pilot",async()=>{const m=mock(response(config()),response({},401));await assert.rejects(run(m),code("session-expired"));});
test("refuses unauthorized pilot",async()=>{const m=mock(response(config()),response({},403));await assert.rejects(run(m),code("driver-not-active"));});
test("refuses disabled pilot; no fallback to old endpoints",async()=>{const m=mock(response(config()),response({},404));await assert.rejects(run(m),code("backend-offline"));assert.equal(m.calls.length,2);});
test("refuses redirected response",async()=>{const m=mock(response(config()),{ok:true,redirected:true,url:"https://evil.invalid"});await assert.rejects(run(m),code("wrong-backend"));});
test("fails closed on network error",async()=>{const m=mock(response(config()),new Error("offline"));await assert.rejects(run(m),code("backend-offline"));});
for(const [name,change] of [
  ["bad project",s=>s.projectId="veloz-os"],["wrong version",s=>s.version=2],["wrong mode",s=>s.mode="live"],["not ok",s=>s.ok=false],
  ["inactive",s=>s.driver.active=false],["wrong UID",s=>s.driver.uid="uid-b"],["wrong email",s=>s.driver.email="other@example.invalid"],
  ["owner placeholder",s=>s.driver.id="owner"],["not test profile",s=>s.driver.name="Driver"],["missing profile",s=>s.driver=null],
  ["foreign assignment",s=>s.assignments.push({...assignment(),id:"load-b",driverId:"driver-b"})],
  ["duplicate assignment",s=>s.assignments.push(assignment())],["invalid id",s=>s.assignments[0].id="../private"],
  ["invalid status",s=>s.assignments[0].status="accepted"],["invalid shipment kind",s=>s.assignments[0].shipmentKind="passenger"],
  ["missing origin",s=>s.assignments[0].originCity=""],["invalid count",s=>s.assignments[0].pickup.photoCount=-1],
  ["contradictory evidence",s=>s.assignments[0].pickup.complete=true],["nonboolean signature",s=>s.assignments[0].pickup.signatureRecorded="true"],
  ["too many assignments",s=>s.assignments=Array.from({length:21},(_,i)=>({...assignment(),id:"load-"+i}))],
]){
  test("rejects "+name,()=>{const s=snapshot();change(s);assert.throws(()=>decodePhase3Snapshot(s,identity),code("invalid-profile"));});
}
test("does not persist extra response fields",()=>{
  const s=snapshot();s.driver.phone="PRIVATE PHONE";s.assignments[0].contactEmail="PRIVATE CONTACT";s.assignments[0].invoiceId="PRIVATE INVOICE";s.assignments[0].pickup.signatureKey="PRIVATE KEY";
  const result=decodePhase3Snapshot(s,identity);assert.doesNotMatch(JSON.stringify(result),/PRIVATE|email|uid|signatureKey|invoiceId/);
});
test("empty assignments are valid, not demo filled",()=>{const s=snapshot();s.assignments=[];assert.deepEqual(decodePhase3Snapshot(s,identity),{driver:{id:"driver-a",name:"TEST Driver"},assignments:[]});});
test("both evidence phases retain server-reported state",()=>{const s=snapshot();s.assignments[0].pickup={photoCount:2,signatureRecorded:true,complete:true};s.assignments[0].status="in_transit";const a=decodePhase3Snapshot(s,identity).assignments[0];assert.deepEqual(a.pickup,s.assignments[0].pickup);assert.deepEqual(a.delivery,empty());});
