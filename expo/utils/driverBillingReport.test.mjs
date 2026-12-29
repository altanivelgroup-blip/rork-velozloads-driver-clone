import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBilling,makeReport,amountInput,dateRange,summary} from './driverBillingReport.ts';
const ts=(v)=>({toMillis:()=>new Date(v).getTime()});
const s={shipmentId:'s1',driverId:'d1',loadNumber:'VL-1',status:'Delivered',deliveredAt:ts('2026-12-20T12:00:00'),pickedUpAt:ts('2026-12-20T09:00:00'),pricing:{carrierPay:125.25,fuelSurcharge:100},miles:100,deadhead:20,shipperName:'=bad<name>',freight:{commodityDescription:'Boxes'},pickupCity:'Las Vegas',carrierPay:999999};
const project=(rows=[s],entries={})=>projectBilling(rows,'d1',entries,'2026-12-20','2026-12-20','10','4',Date.parse('2026-12-21T12:00:00')).rows;
test('strict dates, actual delivery range, assigned owner, archived completed allowed and duplicate ignored',()=>{
 assert.equal(project([s,s,{...s,shipmentId:'s2',driverId:'d2'},{...s,shipmentId:'s3',status:'Cancelled'},{...s,shipmentId:'s4',deliveredAt:ts('2026-12-19T12:00:00')}]).length,1);
 assert.equal(project([{...s,archived:true}]).length,1);assert.throws(()=>dateRange('2026-02-30','2026-03-01'));
});
test('canonical cents, estimated fuel excludes surcharge, blank receipt is unknown',()=>{
 const r=project()[0];assert.equal(r.charge,12525);assert.equal(r.estimate,4800);assert.equal(r.received,null);assert.equal(r.balance,null);assert.equal(r.payment,'Not reconciled');
 assert.equal(project([{...s,pricing:{},carrierPay:100}])[0].charge,null);
});
test('manual actual costs and payment are separate, known zero and partial payment preserved',()=>{
 const r=project([s],{s1:{fuelCents:2000,tollCents:0,otherCents:null,receivedCents:2500}})[0];assert.equal(r.amounts.fuelCents,2000);assert.equal(r.balance,10025);assert.equal(summary([r]).balance.cents,10025);assert.equal(amountInput('0'),0);assert.equal(amountInput(''),null);assert.throws(()=>amountInput('-2'));
});
test('billing report excludes private operating expenses; expense report clearly labels estimates and protects CSV and HTML',()=>{
 const rows=project([s],{s1:{fuelCents:9876,tollCents:1234,otherCents:999,receivedCents:0}});
 const billing=makeReport(rows,'billing','2026-12-20','2026-12-20',0);
 assert.doesNotMatch(billing.html,/98.76|12.34|Actual allocated fuel/);assert.match(billing.html,/=bad&lt;name&gt;/);assert.match(billing.csv,/"'=bad<name>"/);
 const privateReport=makeReport(rows,'expenses','2026-12-20','2026-12-20',0);assert.match(privateReport.html,/98.76/);assert.match(privateReport.html,/Estimated fuel/);assert.match(privateReport.html,/not net profit/);
});
test('records without actual dates are counted rather than guessed from schedules',()=>{
 const v=projectBilling([{...s,deliveredAt:null,deliveryDate:'2026-12-20'}],'d1',{},'2026-12-20','2026-12-20','','',Date.parse('2026-12-21T12:00:00'));assert.equal(v.rows.length,0);assert.equal(v.missingDates,1);
});
