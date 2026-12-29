/** Read-only reporting projection. Never computes carrier payout from RPM or revenue. */
export type Data=Record<string,unknown>;
export type PrivateAmounts={fuelCents:number|null;tollCents:number|null;otherCents:number|null;receivedCents:number|null};
export type ReportKind='billing'|'expenses';
export const emptyAmounts:PrivateAmounts={fuelCents:null,tollCents:null,otherCents:null,receivedCents:null};
const obj=(v:unknown):Data=>v&&typeof v==='object'&&!Array.isArray(v)?v as Data:{};
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const first=(...v:unknown[])=>v.map(str).find(Boolean)||'';
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&/^\d+(?:\.\d{1,2})?$/.test(v.trim())?Number(v):null;
const cents=(v:unknown)=>{const n=num(v);return n!==null&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null;};
const validCents=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000000?v:null;
export function amountInput(v:string){if(!v.trim())return null;if(!/^\d+(?:\.\d{1,2})?$/.test(v.trim()))throw Error('Enter an amount in dollars, with at most two decimal places.');const n=cents(v.trim());if(n===null||validCents(n)===null)throw Error('Amount must be between $0 and $1,000,000.');return n;}
const ms=(v:unknown):number|null=>{let n=NaN;if(typeof v==='string'&&/^\d{4}-\d\d-\d\dT/.test(v))n=Date.parse(v);else if(v&&typeof v==='object'&&typeof (v as {toMillis?:unknown}).toMillis==='function')n=(v as {toMillis:()=>number}).toMillis();return Number.isFinite(n)&&n>0?n:null;};
const firstTime=(...v:unknown[])=>v.map(ms).find(n=>n!==null)??null;
export const dateKey=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function day(s:string){const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(s);if(!m)return null;const d=new Date(+m[1],+m[2]-1,+m[3]);return dateKey(d)===s?d:null;}
export function dateRange(start:string,end:string){const a=day(start),b=day(end);if(!a||!b||a>b)throw Error('Enter a valid date range (YYYY-MM-DD).');b.setDate(b.getDate()+1);return {start:a.getTime(),end:b.getTime()};}
export function presetRange(kind:'week'|'twoWeeks'|'month'|'year',now=new Date()){const a=new Date(now.getFullYear(),now.getMonth(),now.getDate());if(kind==='week')a.setDate(a.getDate()-6);else if(kind==='twoWeeks')a.setDate(a.getDate()-13);else if(kind==='month')a.setDate(1);else{a.setMonth(0,1);}return {start:dateKey(a),end:dateKey(now)};}
const money=(n:number|null)=>n===null?'Not recorded':(n/100).toFixed(2);
const time=(n:number|null)=>n===null?'Not recorded':new Date(n).toLocaleString();
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
const csv=(v:unknown)=>{let s=String(v??'');if(/^\s*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
function completed(s:Data){const a=[s.status,s.operationalStatus,s.freightStatus,s.operationalLifecycle,s.currentState,s.loadState].map(v=>str(v).toLowerCase());return !a.some(v=>['cancelled','canceled','withdrawn','void'].includes(v))&&a.some(v=>['delivered','completed'].includes(v));}
export function projectBilling(rows:Data[],uid:string,entries:Record<string,Data>,start:string,end:string,mpg:string,price:string,now=Date.now()){
 const range=dateRange(start,end),economy=num(mpg),unitPrice=num(price);let missingDates=0;const output=[];
 const seen=new Set<string>();
 for(const s of rows){const id=str(s.shipmentId);if(!id||seen.has(id)||s.driverId!==uid||!completed(s))continue;seen.add(id);
   const delivered=firstTime(s.deliveredAt,s.deliveredAtIso,s.deliveryCompletedAt,s.actualDeliveryAt,s.completedAt,s.completedAtIso);
   if(delivered===null||delivered>now){missingDates++;continue;}if(delivered<range.start||delivered>=range.end)continue;
   const pickup=firstTime(s.pickedUpAt,s.pickedUpAtIso,s.pickupCompletedAt,s.actualPickupAt);
   const p=obj(s.pricing),f=obj(s.freight),a=obj(s.pickup),b=obj(s.delivery),origin=obj(s.origin),dest=obj(s.destination);
   // USD fields are canonical; legacy carrierPay without explicit units is ambiguous.
   const charge=cents(p.carrierPay)??cents(s.payout)??validCents(s.carrierPayCents);
   const miles=[s.miles,s.distanceMiles,p.distanceMiles].map(num).find(n=>n!==null&&n>0)??null;
   const deadhead=num(s.deadhead)??num(s.deadheadMiles);
   const saved=obj(entries[id]);const amounts:PrivateAmounts={fuelCents:validCents(saved.fuelCents),tollCents:validCents(saved.tollCents),otherCents:validCents(saved.otherCents),receivedCents:validCents(saved.receivedCents)};
   // Current driver inputs are estimates only. Fuel surcharge is revenue, not cost.
   const estimate=cents(s.fuelEstimate)??(miles!==null&&economy!==null&&economy>0&&unitPrice!==null&&unitPrice>0?Math.round((miles+(deadhead??0))/economy*unitPrice*100):null);
   const received=amounts.receivedCents;
   const balance=charge!==null&&received!==null?Math.max(0,charge-received):null;
   const due=firstTime(s.driverPaymentDueAt,s.driverPaymentDueAtIso,s.paymentDueAt,s.paymentDueAtIso);
   const payment=balance===null?'Not reconciled':balance===0?'Received (self-reported)':due!==null&&due<now?'Overdue (self-reported)':'Outstanding (self-reported)';
   const vehicles=Array.isArray(s.vehiclesDetail)?s.vehiclesDetail.map(v=>str(obj(v).vin)).filter(Boolean):Array.isArray(s.vehicleVins)?s.vehicleVins.map(str).filter(Boolean):[str(s.vin)].filter(Boolean);
   const route=(x:Data,y:Data,city:unknown,state:unknown)=>[first(city,x.city,y.city),first(state,x.state,y.state)].filter(Boolean).join(', ');
   output.push({id,load:first(s.loadNumber,s.loadId,id),shipper:first(s.shipperName,s.companyName,s.organizationName,s.dealerName,a.dealer),cargo:first(f.commodityDescription,s.commodityDescription,s.description,vehicles.join('; ')),pickup,delivered,from:route(a,origin,s.pickupCity,s.pickupState),to:route(b,dest,s.deliveryCity,s.deliveryState),miles,deadhead,charge,received,balance,due,payment,amounts,estimate,bol:first(s.bolNumber),pod:first(s.podNumber),signedPickup:s.pickupEvidenceComplete===true,signedDelivery:s.deliveryEvidenceComplete===true});
 }
 return {rows:output.sort((a,b)=>b.delivered-a.delivered),missingDates};
}
export type BillingRow=ReturnType<typeof projectBilling>['rows'][number];
export function reportTable(rows:BillingRow[],kind:ReportKind){
 const headers=['Load','Shipper','Cargo / VIN','Pickup actual','Delivery actual','Origin','Destination','Recorded loaded miles','Recorded deadhead miles','Recorded carrier rate USD','Received USD (self-reported)','Outstanding USD (self-reported)','Recorded due date','Payment status','BOL reference','POD reference'];
 if(kind==='expenses')headers.push('Actual allocated fuel USD','Estimated fuel USD','Actual tolls USD','Actual other USD','Revenue after entered costs USD (partial)');
 const records=rows.map(r=>{const a=[r.load,r.shipper||'Not recorded',r.cargo||'Not recorded',time(r.pickup),time(r.delivered),r.from||'Not recorded',r.to||'Not recorded',r.miles??'Not recorded',r.deadhead??'Not recorded',money(r.charge),money(r.received),money(r.balance),time(r.due),r.payment,r.bol||(r.signedPickup?'Pickup evidence recorded':'Not recorded'),r.pod||(r.signedDelivery?'Delivery evidence recorded':'Not recorded')];if(kind==='expenses'){const v=r.amounts;const entered=[v.fuelCents,v.tollCents,v.otherCents];a.push(money(v.fuelCents),money(r.estimate),money(v.tollCents),money(v.otherCents),money(r.charge!==null&&entered.some(n=>n!==null)?r.charge-entered.reduce<number>((sum,n)=>sum+(n??0),0):null));}return a;});
 return {headers,records};
}
export function summary(rows:BillingRow[]){const sum=(read:(r:BillingRow)=>number|null)=>{const vals=rows.map(read);return {cents:vals.reduce<number>((a,b)=>a+(b??0),0),missing:vals.filter(v=>v===null).length};};return {rate:sum(r=>r.charge),received:sum(r=>r.received),balance:sum(r=>r.balance),fuel:sum(r=>r.amounts.fuelCents),estimate:sum(r=>r.estimate)};}
export function makeReport(rows:BillingRow[],kind:ReportKind,start:string,end:string,missingDates:number){
 const table=reportTable(rows,kind),totals=summary(rows),title=kind==='billing'?'LOAD BILLING HISTORY':'PRIVATE CARRIER OPERATING REPORT';
 const notice='Driver-entered receipts are self-reported, not verified payments. Missing values excluded from totals. Rates exclude unconfirmed extras. Dates use this device time zone. Not an invoice.';
 const notes=kind==='expenses'?'Fuel estimates are not actual expense. Allocate shared fuel costs once across loads; revenue after entered costs is partial, not net profit.':'';
 const csvText=[table.headers,...table.records].map(row=>row.map(csv).join(',')).join('\r\n');
 const html='<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:18px;size:landscape}body{font:10px Arial;color:#182635}h1{font-size:19px}table{border-collapse:collapse;width:100%;font-size:8px}th,td{border:1px solid #cbd4de;padding:4px;overflow-wrap:anywhere;text-align:left}th{background:#e8f0f6}tr{break-inside:avoid}thead{display:table-header-group}</style></head><body><h1>VELOZOS · '+esc(title)+'</h1><p>'+esc(start)+' — '+esc(end)+' · '+rows.length+' completed loads · '+missingDates+' completed loads without usable dates (all history)</p><p>Recorded rates: $'+money(totals.rate.cents)+' ('+totals.rate.missing+' missing) · Self-reported received: $'+money(totals.received.cents)+' ('+totals.received.missing+' missing) · Known outstanding: $'+money(totals.balance.cents)+' ('+totals.balance.missing+' unknown)</p><p>'+esc(notice)+' '+esc(notes)+'</p><table><thead><tr>'+table.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+table.records.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>';
 return {html,csv:csvText,filename:'velozos-'+kind+'-'+start+'-to-'+end};
}
