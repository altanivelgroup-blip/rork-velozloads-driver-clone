import {test} from 'node:test';
import assert from 'node:assert/strict';
import { HAULDIRECT_PROJECT_ID,HAULDIRECT_FIREBASE_CONFIG,APPROVED_PHASE4_PREVIEW_ORIGINS,resolvePhase4Origin,decodePhase4Snapshot,readPhase4Assignments,advancePhase4,uploadPhase4,downloadPhase4Document,MAX_PHASE4_CLIENT_FILE_BYTES } from '../hauldirect/connection.ts';
const origin=APPROVED_PHASE4_PREVIEW_ORIGINS[0];
const identity={uid:"uid-a",email:"test@example.invalid",token:"synthetic-never-sent",claims:{aud:HAULDIRECT_PROJECT_ID,iss:"https://securetoken.google.com/hauldirect-16e5a",sub:"uid-a",email:"test@example.invalid"}};
const input={apiOrigin:origin,identity};
const empty=()=>({photoCount:0,signatureRecorded:false,complete:false});
const complete=()=>({photoCount:1,signatureRecorded:true,complete:true});
const controls=(status)=>({phase:status==="en_route"?"pickup":status==="in_transit"?"delivery":null,advanceTo:status==="booked"?"en_route":null,canPhoto:status==="en_route"||status==="in_transit",canSign:false,bolReady:status==="in_transit"||status==="delivered",podReady:status==="delivered",held:false});
const packet=(status="booked")=>({ok:true,version:1,mode:"phase4_evidence_pilot",projectId:HAULDIRECT_PROJECT_ID,driver:{id:"driver-a",name:"TEST Driver",uid:"uid-a",email:identity.email,active:true},assignments:[{id:"load-a",driverId:"driver-a",reference:"FL-TEST",status,shipmentKind:"auto",cargo:"Fixture truck",originCity:"Fixture pickup",originState:"NV",destCity:"Fixture delivery",destState:"CA",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",pickup:status==="in_transit"||status==="delivered"?complete():empty(),delivery:status==="delivered"?complete():empty(),revision:"rev-1",controls:controls(status)}]});
const a=(status="booked")=>decodePhase4Snapshot(packet(status),identity).assignments[0];
const config=()=>({mode:"live",firebase:{projectId:HAULDIRECT_PROJECT_ID,authDomain:HAULDIRECT_FIREBASE_CONFIG.authDomain}});
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});
const code=c=>e=>e?.code===c;
function mock(...res){const calls=[];return {calls,request:async(url,init)=>{calls.push({url,init});assert.ok(res.length);const r=res.shift();if(r instanceof Error)throw r;return r;}};}
const pdf=()=>new Response(new TextEncoder().encode("%PDF-1.7\n%Test"),{headers:{"content-type":"application/pdf","cache-control":"private, no-store"}});
test("phase4 exact preview only",()=>assert.equal(resolvePhase4Origin(origin),origin));
for(const url of ["https://rork-hauldirect.vercel.app","https://rork-hauldirect-roberts-projects-13dd17d9.vercel.app",origin+".evil.invalid",origin+"/api","http://"+origin.slice(8),"https://user@"+origin.slice(8)]){
  test("blocks unapproved origin "+url,async()=>{const m=mock();await assert.rejects(readPhase4Assignments({...input,apiOrigin:url},m.request),code("wrong-backend"));assert.equal(m.calls.length,0);});
}
test("wrong-project token goes nowhere",async()=>{const m=mock();await assert.rejects(readPhase4Assignments({...input,identity:{...identity,claims:{...identity.claims,aud:"veloz-os"}}},m.request),code("identity-mismatch"));assert.equal(m.calls.length,0);});
test("demo config never receives bearer",async()=>{const m=mock(response({mode:"demo",firebase:null}));await assert.rejects(readPhase4Assignments(input,m.request),code("wrong-backend"));assert.equal(m.calls.length,1);assert.equal(m.calls[0].init.headers.Authorization,undefined);});
test("only new endpoint is accessed after config preflight",async()=>{
 const m=mock(response(config()),response(packet()));const r=await readPhase4Assignments(input,m.request);
 assert.equal(r.mode,"phase4");assert.deepEqual(m.calls.map(c=>c.url),[origin+"/api/config",origin+"/api/driver/phase4"]);assert.ok(!m.calls[0].init.headers.Authorization);assert.equal(m.calls[1].init.headers.Authorization,"Bearer "+identity.token);
});
test("no disabled endpoint fallback",async()=>{const m=mock(response(config()),response({code:"pilot_disabled"},404));await assert.rejects(readPhase4Assignments(input,m.request),code("pilot_disabled"));assert.equal(m.calls.length,2);});
test("server error exposes only known codes, not arbitrary text",async()=>{const m=mock(response(config()),response({code:"SECRET PASSWORD"},503));await assert.rejects(readPhase4Assignments(input,m.request),code("pilot_unavailable"));});
test("blocks redirected response",async()=>{const m=mock(response(config()),{ok:true,redirected:true,url:"https://evil.invalid"});await assert.rejects(readPhase4Assignments(input,m.request),code("wrong-backend"));});
for(const [name,change] of [
 ["wrong mode",s=>s.mode="phase3_read_only"],["wrong version",s=>s.version=2],["wrong UID",s=>s.driver.uid="uid-b"],["owner",s=>s.driver.id="owner"],["foreign assignment",s=>s.assignments[0].driverId="driver-b"],
 ["missing revision",s=>s.assignments[0].revision=""],["skipped status",s=>s.assignments[0].controls.advanceTo="delivered"],["photo on booked",s=>s.assignments[0].controls.canPhoto=true],["signature on booked",s=>s.assignments[0].controls.canSign=true],["BOL too early",s=>s.assignments[0].controls.bolReady=true],["POD too early",s=>s.assignments[0].controls.podReady=true],["wrong phase",s=>s.assignments[0].controls.phase="delivery"],["held action",s=>s.assignments[0].controls.held=true],["nonboolean",s=>s.assignments[0].controls.canSign="yes"],
]){
 test("rejects "+name,()=>{const p=packet();change(p);assert.throws(()=>decodePhase4Snapshot(p,identity));});
}
test("retains minimized assignment and no raw evidence fields",()=>{const p=packet();p.assignments[0].signatureKey="SECRET";p.assignments[0].pickup.downloadURL="SECRET";p.assignments[0].invoiceId="SECRET";assert.doesNotMatch(JSON.stringify(decodePhase4Snapshot(p,identity)),/SECRET|signatureKey|invoiceId|downloadURL/);});
test("cannot sign before photos",()=>{const p=packet("en_route");p.assignments[0].controls.canSign=true;assert.throws(()=>decodePhase4Snapshot(p,identity),code("invalid_snapshot"));});
test("cannot advance without recorded pickup evidence",()=>{const p=packet("en_route");p.assignments[0].controls.advanceTo="in_transit";assert.throws(()=>decodePhase4Snapshot(p,identity),code("invalid_snapshot"));});
test("advances only current stage via POST with revision",async()=>{
 const m=mock(response(config()),response(packet("en_route")));const result=await advancePhase4(input,a(),m.request);
 assert.equal(result.assignments[0].status,"en_route");assert.equal(m.calls[1].init.method,"POST");assert.deepEqual(JSON.parse(m.calls[1].init.body),{action:"advance",id:"load-a",revision:"rev-1",from:"booked"});assert.equal(m.calls[1].init.redirect,"error");
});
test("locked stage cannot send request",async()=>{const m=mock();await assert.rejects(advancePhase4(input,a("en_route"),m.request),code("evidence_locked"));assert.equal(m.calls.length,0);});
test("uses exact multipart phase, revision, image, without manual content type",async()=>{
 const m=mock(response(config()),response(packet("en_route")));const file=new Blob(["jpeg fixture"],{type:"image/jpeg"});
 await uploadPhase4(input,a("en_route"),{phase:"pickup",kind:"photo",signerName:"",file,size:file.size},m.request);
 const body=m.calls[1].init.body;assert.equal(body.get("action"),"evidence");assert.equal(body.get("id"),"load-a");assert.equal(body.get("revision"),"rev-1");assert.equal(body.get("phase"),"pickup");assert.equal(body.get("file").type,"image/jpeg");assert.equal(m.calls[1].init.headers["Content-Type"],undefined);
});
test("blocks wrong phase",async()=>{const m=mock(),file=new Blob(["x"],{type:"image/jpeg"});await assert.rejects(uploadPhase4(input,a("en_route"),{phase:"delivery",kind:"photo",signerName:"",file,size:1},m.request),code("evidence_locked"));assert.equal(m.calls.length,0);});
test("blocks oversized, wrong MIME",async()=>{const m=mock(),file=new Blob(["x"],{type:"image/png"});await assert.rejects(uploadPhase4(input,a("en_route"),{phase:"pickup",kind:"photo",signerName:"",file,size:MAX_PHASE4_CLIENT_FILE_BYTES+1},m.request),code("image_too_large"));await assert.rejects(uploadPhase4(input,a("en_route"),{phase:"pickup",kind:"photo",signerName:"",file,size:1},m.request),code("invalid_image"));assert.equal(m.calls.length,0);});
test("blocks remote URI file",async()=>{const m=mock();await assert.rejects(uploadPhase4(input,a("en_route"),{phase:"pickup",kind:"photo",signerName:"",file:{uri:"https://evil.invalid/photo.jpg",name:"x.jpg",type:"image/jpeg"},size:100},m.request),code("invalid_image"));assert.equal(m.calls.length,0);});
test("signature requires photo and name",async()=>{
 const p=packet("en_route");p.assignments[0].pickup.photoCount=1;p.assignments[0].controls.canSign=true;
 const assignment=decodePhase4Snapshot(p,identity).assignments[0],file=new Blob(["x"],{type:"image/png"}),m=mock();
 await assert.rejects(uploadPhase4(input,assignment,{phase:"pickup",kind:"signature",signerName:"",file,size:1},m.request),code("signer_required"));
});
test("gets only assigned ready BOL",async()=>{const m=mock(response(config()),pdf());const result=await downloadPhase4Document(input,a("in_transit"),"pickup",m.request);assert.equal(new TextDecoder().decode(result).slice(0,5),"%PDF-");assert.equal(m.calls[1].url,origin+"/api/driver/phase4?id=load-a&document=pickup");});
test("POD requires delivered stage",async()=>{const m=mock();await assert.rejects(downloadPhase4Document(input,a("in_transit"),"delivery",m.request),code("document_locked"));assert.equal(m.calls.length,0);});
test("refuses invalid document MIME or bytes",async()=>{const m=mock(response(config()),response({data:"not-pdf"}));await assert.rejects(downloadPhase4Document(input,a("delivered"),"delivery",m.request),code("document_unavailable"));const n=mock(response(config()),new Response("invalid",{headers:{"content-type":"application/pdf"}}));await assert.rejects(downloadPhase4Document(input,a("delivered"),"delivery",n.request),code("document_unavailable"));});
test("rejects an expired session and never retries a mutation",async()=>{const m=mock(response(config()),response({code:"session_expired"},401));await assert.rejects(advancePhase4(input,a(),m.request),code("session-expired"));assert.equal(m.calls.length,2);});
test("stale mutation must be refreshed manually, not retried",async()=>{const m=mock(response(config()),response({code:"stale"},409));await assert.rejects(advancePhase4(input,a(),m.request),code("stale"));assert.equal(m.calls.length,2);});
