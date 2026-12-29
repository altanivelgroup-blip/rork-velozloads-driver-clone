export type ArrivalWindow = { startIso: string; endIso: string };
export type ArrivalWindows = { pickup?: ArrivalWindow; delivery?: ArrivalWindow };
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => v && typeof v === "object" && !Array.isArray(v) ? v as Raw : {};
const strictIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
function readWindow(value: unknown): ArrivalWindow | undefined {
  const r = obj(value);
  if (!strictIso(r.startIso) || !strictIso(r.endIso)) return;
  const duration = Date.parse(r.endIso) - Date.parse(r.startIso);
  if (duration <= 0 || duration > 24 * 3600000) return;
  return { startIso: r.startIso, endIso: r.endIso };
}
export function currentArrivalWindows(shipment: Raw): ArrivalWindows {
  const r = obj(shipment.driverArrivalWindows), receipt = obj(shipment.driverAcceptance);
  if (!shipment.driverId || r.driverId !== shipment.driverId || receipt.driverId !== shipment.driverId ||
      typeof receipt.receiptId !== "string" || !receipt.receiptId || r.receiptId !== receipt.receiptId) return {};
  return { pickup: readWindow(r.pickup), delivery: readWindow(r.delivery) };
}

export function arrivalWindowLabel(window?: ArrivalWindow): string {
  if (!window) return "Not confirmed";
  const f = (v: string) => new Date(v).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
  return f(window.startIso) + " – " + f(window.endIso);
}

export type WindowDraft = { date:string; time:string; hours:number };
const two=(n:number)=>String(n).padStart(2,"0");
export function draftAt(date:Date,hours=4):WindowDraft {
 return {date:`${date.getFullYear()}-${two(date.getMonth()+1)}-${two(date.getDate())}`,time:`${two(date.getHours())}:${two(date.getMinutes())}`,hours};
}
export function windowDraft(window?:ArrivalWindow):WindowDraft {
 return window ? draftAt(new Date(window.startIso),(Date.parse(window.endIso)-Date.parse(window.startIso))/3600000) : {date:"",time:"",hours:4};
}
export function draftWindow(d:WindowDraft):ArrivalWindow|undefined {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!/^\d{2}:\d{2}$/.test(d.time)||![4,8,12,24].includes(d.hours))return;
 const date=new Date(d.date+"T"+d.time+":00");
 if(!Number.isFinite(date.getTime()))return;
 const round=draftAt(date,d.hours);
 if(round.date!==d.date||round.time!==d.time)return;
 return {startIso:date.toISOString(),endIso:new Date(date.getTime()+d.hours*3600000).toISOString()};
}
