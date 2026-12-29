import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSignedTransportDocument,assertDocumentAccess} from './signedTransportDocument.ts';
const stamp={toMillis:()=>Date.UTC(2026,11,20,23,25)};
const s={driverId:'d1',driverAcceptance:{driverId:'d1',shipmentId:'s1',receiptId:'r1',driverName:'Robert G',carrierName:'Moving Cars',acceptedAt:stamp},loadNumber:'VL-34410',bolNumber:'BOL-689819',status:'In Transit',pickupEvidenceComplete:true,pickup:{address:'Pickup <street>',city:'Las Vegas',state:'NV'},delivery:{address:'Delivery street',city:'Las Vegas',state:'NV'},freight:{commodityDescription:'Power tools',weightLbs:100,pieceCount:3},carrierPay:999999,gateCode:'SECRET-GATE',trackingToken:'SECRET-TOKEN'};
const signature=(phase)=>({shipmentId:'s1',driverId:'d1',phase,type:phase==='pickup'?'dealer':'customer',status:'uploaded',storagePath:'PRIVATE-SIGNATURE-PATH',downloadURL:'https://example.com/PRIVATE-SIGNATURE-TOKEN',signerName:phase==='pickup'?'Jeff <Johnson>':'Dave G',createdAt:stamp,paths:['M 1 2 L 7 8'],width:100,height:50});
const pickup=signature('pickup'),delivery=signature('delivery');
const build=(shipment=s,kind='bol',a=pickup,b=delivery)=>buildSignedTransportDocument(shipment,'s1','d1',kind,a,b,[{phase:'pickup',driverId:'d1',attachment:{storagePath:'private-photo'}},{phase:'delivery',driverId:'d1',attachment:{storagePath:'private-delivery-photo'}}],[{kind:'pickup_complete',driverId:'d1',createdAt:stamp}],[],true);
test('pickup document contains actual signer, carrier, cargo, load and signature, with no private price, URLs or delivery signature',()=>{
 const r=build(); assert.equal(r.filename,'BOL-689819.pdf'); for(const v of ['Robert G','Moving Cars','Power tools','VL-34410','Jeff &lt;Johnson&gt;','M 1 2 L 7 8','Pickup &lt;street&gt;','2026-12-20T23:25:00.000Z']) assert.ok(r.html.includes(v),v);
 for(const v of ['999999','SECRET-GATE','SECRET-TOKEN','PRIVATE-SIGNATURE','private-photo','Dave G','Delivery photos']) assert.ok(!r.html.includes(v),v);
});
test('requires accepted assignment and committed phase, rejects cancelled and reassigned',()=>{
 for(const v of [{...s,driverId:'other'},{...s,driverAcceptance:{...s.driverAcceptance,shipmentId:'other'}},{...s,pickupEvidenceComplete:false},{...s,status:'Pickup'},{...s,status:'cancelled'}]) assert.throws(()=>assertDocumentAccess(v,'s1','d1','bol'));
});
test('delivery document is unavailable before delivery and contains both recorded signatures afterwards',()=>{
 assert.throws(()=>build(s,'pod'));
 const r=build({...s,status:'Delivered',deliveryEvidenceComplete:true},'pod'); assert.ok(r.html.includes('Dave G')); assert.ok(r.html.includes('Jeff &lt;Johnson&gt;')); assert.match(r.html,/SIGNED PROOF OF DELIVERY/);
});
test('missing, incorrect, uncommitted or malformed signature cannot produce signed document',()=>{
 for(const v of [undefined,{...pickup,driverId:'other'},{...pickup,shipmentId:'other'},{...pickup,phase:'delivery'},{...pickup,createdAt:'2026-12-20'},{...pickup,paths:['M 1 2"/><script>bad</script>'] }]) assert.throws(()=>build(s,'bol',v??{}));
});
test('auto cargo includes all recorded VINs without inferring condition or leaking payment',()=>{
 const r=buildSignedTransportDocument(s,'s1','d1','bol',pickup,null,[],[],[{vin:'VIN-ONE',year:2024,make:'Toyota',model:'Camry'},{vin:'VIN-TWO'}],false); assert.match(r.html,/VIN-ONE/);assert.match(r.html,/VIN-TWO/);assert.doesNotMatch(r.html,/999999/);
});
