/** Private, printable transport record. No financial or public tracking data. */
export type DocumentKind = 'bol' | 'pod';
type Data = Record<string, unknown>;
const obj = (v: unknown): Data => v && typeof v === 'object' && !Array.isArray(v) ? v as Data : {};
const str = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
const first = (...v: unknown[]) => v.map(str).find(Boolean) || '';
const esc = (v: unknown) => (str(v) || 'Not recorded').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const stamp = (v: unknown): string => {
  // Only server Firestore timestamps, never a guessed or scheduled date.
  const t = obj(v);
  if (typeof t.toMillis !== 'function') return '';
  const n = (t.toMillis as () => number).call(v);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : '';
};
const status = (v: unknown) => str(v).toLowerCase().replace(/[_-]+/g,' ');
export function assertDocumentAccess(s: Data, id: string, uid: string, kind: DocumentKind) {
  const receipt = obj(s.driverAcceptance);
  if (!uid || s.driverId !== uid || receipt.driverId !== uid || receipt.shipmentId !== id || !str(receipt.receiptId) || !str(receipt.driverName))
    throw new Error('Recorded driver acceptance required for this shipment.');
  const states = [s.status,s.operationalStatus,s.freightStatus,s.currentState,s.loadState].map(status);
  if (states.some(v => ['cancelled','canceled','archived','withdrawn','rejected','void'].includes(v)) || s.archived === true)
    throw new Error('This shipment is no longer available for document sharing.');
  if (s.pickupEvidenceComplete !== true || !states.some(v => ['in transit','delayed','delivered','completed'].includes(v)))
    throw new Error('Complete pickup and secure the shipment first.');
  if (kind === 'pod' && (s.deliveryEvidenceComplete !== true || !states.some(v => ['delivered','completed'].includes(v))))
    throw new Error('Complete delivery first.');
  return str(receipt.receiptId);
}
function signature(s: Data, id: string, uid: string, phase: 'pickup'|'delivery') {
  const name = str(s.signerName), created = stamp(s.createdAt);
  if (s.shipmentId !== id || s.driverId !== uid || s.phase !== phase || s.type !== (phase === 'pickup' ? 'dealer' : 'customer') || s.status !== 'uploaded' || !name || !created || !str(s.storagePath) || !str(s.downloadURL)) return null;
  const w = Number(s.width), h = Number(s.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || w > 10000 || h > 10000 || !Array.isArray(s.paths) || !s.paths.length || s.paths.length > 3000) return null;
  const paths: string[] = [];
  for (const p of s.paths) {
    if (typeof p !== 'string' || p.length > 100000 || !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/.test(p) || !/^[Mm]/.test(p.trim())) return null;
    paths.push(p);
  }
  if (paths.join('').length > 1000000) return null;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="100%" height="76" preserveAspectRatio="xMidYMid meet">'+paths.map(p=>'<path d="'+esc(p)+'" stroke="#101820" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>').join('')+'</svg>';
  return {name,created,svg};
}
const row = (k: string,v: unknown) => '<tr><th>'+esc(k)+'</th><td>'+esc(v)+'</td></tr>';
function stop(s: Data, leg: 'pickup'|'delivery') {
  const v = obj(s[leg]), prefix = leg;
  return [first(v.dealer,v.name,v.contact,s[prefix+'Dealership'],s[prefix+'Name'],s[prefix+'Contact']),first(v.address,s[prefix+'Address']),[first(v.city,s[prefix+'City']),first(v.state,s[prefix+'State']),first(v.zip,v.zipCode,s[prefix+'Zip'])].filter(Boolean).join(' ')].filter(Boolean).map(esc).join('<br/>') || 'Not recorded';
}
export function buildSignedTransportDocument(s: Data, id: string, uid: string, kind: DocumentKind, pickupRaw: unknown, deliveryRaw: unknown, evidence: Data[], custody: Data[], vehicles: {vin:string;year?:string|number;make?:string;model?:string}[], freight: boolean) {
  assertDocumentAccess(s,id,uid,kind);
  const pickup = signature(obj(pickupRaw),id,uid,'pickup');
  const delivery = kind === 'pod' ? signature(obj(deliveryRaw),id,uid,'delivery') : null;
  if (kind === 'bol' ? !pickup : !delivery) throw new Error('Committed signature not available. Refresh or contact dispatch before sharing.');
  const acceptance = obj(s.driverAcceptance), loadNumber = first(s.loadNumber,s.loadId,id);
  const number = kind === 'bol' ? first(s.bolNumber,loadNumber+'-BOL') : first(s.podNumber,loadNumber+'-POD');
  const phaseCount = (phase:string) => evidence.filter(e => e.phase === phase && e.driverId === uid && !e.deletedAtIso && !!str(obj(e.attachment).storagePath)).length;
  const completedAt = (phase:string) => custody.filter(c => c.driverId===uid && c.kind===phase+'_complete').map(c=>stamp(c.createdAt)).filter(Boolean).sort()[0] || '';
  const section = (label:string, sig:ReturnType<typeof signature>) => '<div class="sig"><h3>'+esc(label)+'</h3>'+(sig ? sig.svg+'<p><b>'+esc(sig.name)+'</b><br/>Signed '+esc(sig.created)+' (UTC)</p>' : '<p>Signature not recorded</p>')+'</div>';
  const f = obj(s.freight), commodity = obj(s.freightCommodity);
  const cargo = freight ? row('Commodity',first(f.commodityDescription,s.commodityDescription,s.description,commodity.description,commodity.name,s.freightCommodity)) + row('Equipment',first(s.freightEquipment,s.equipmentType,f.equipmentType)) + row('Weight (lbs)',first(s.weightLbs,f.weightLbs)) + row('Pieces / pallets',[first(s.pieceCount,f.pieceCount)||'Not recorded',first(s.palletCount,f.palletCount)||'Not recorded'].join(' / ')) :
    vehicles.length ? vehicles.map((v,i)=>row('Vehicle '+(i+1),[v.year,v.make,v.model,v.vin].filter(Boolean).join(' · '))).join('') : row('Vehicles','Not recorded');
  const html = '<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:24px}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#101820;font-size:12px}h1{font-size:21px;margin:6px 0}h2{font-size:13px;border-bottom:1px solid #c8d2de;margin:18px 0 8px;color:#214967}h3{font-size:12px;margin:4px 0}p{margin:5px 0;line-height:1.45}table{width:100%;border-collapse:collapse}th,td{padding:6px;text-align:left;border-bottom:1px solid #e3e8ee;overflow-wrap:anywhere}th{width:36%;color:#44586a} .parties,.signatures{display:flex;gap:12px}.party,.sig{flex:1;min-width:0;padding:10px;border:1px solid #c8d2de;break-inside:avoid}.muted{color:#536476;font-size:10px}svg{display:block;max-width:100%}</style></head><body><p><b>VELOZLOADS · TRANSPORTATION RECORD</b></p><h1>'+(kind==='bol'?'SIGNED BILL OF LADING':'SIGNED PROOF OF DELIVERY')+'</h1><p><b>'+esc(number)+'</b> · Shipment '+esc(loadNumber)+'</p><h2>Shipper and consignee</h2><div class="parties"><div class="party"><h3>Pickup</h3>'+stop(s,'pickup')+'</div><div class="party"><h3>Delivery</h3>'+stop(s,'delivery')+'</div></div><h2>Accepted driver and carrier</h2><table>'+row('Driver',acceptance.driverName)+row('Carrier',acceptance.carrierName)+row('Acceptance recorded (UTC)',stamp(acceptance.acceptedAt))+'</table><h2>Cargo</h2><table>'+cargo+'</table><h2>Recorded handoff evidence</h2><table>'+row('Pickup complete (UTC)',completedAt('pickup'))+row('Pickup photos',phaseCount('pickup'))+(kind==='pod'?row('Delivery complete (UTC)',completedAt('delivery'))+row('Delivery photos',phaseCount('delivery')):'')+'</table><h2>Recorded signatures</h2><div class="signatures">'+section('Shipper · Pickup',pickup)+(kind==='pod'?section('Receiver · Delivery',delivery):'')+'</div><p class="muted">Generated from committed shipment records. Missing information is not inferred. This document is not a freight invoice or payment receipt.</p></body></html>';
  return {html,filename:(number.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100)||'Veloz-transport')+'.pdf'};
}
