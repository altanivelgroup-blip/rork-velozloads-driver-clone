// The Firebase web registration for HaulDirect Driver, not the Operator Center.
// These are public Firebase client SDK identifiers. Never put an Admin service
// account, private key, password, or server environment secret in this app.
export const HAULDIRECT_PROJECT_ID = 'hauldirect-16e5a';
export const HAULDIRECT_APP_NAME = 'hauldirect-driver';
export const HAULDIRECT_FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyDhtpmD-FPZZBHwSluqGPkqxWKwwNQBnKU',
  authDomain: 'hauldirect-16e5a.firebaseapp.com',
  projectId: HAULDIRECT_PROJECT_ID,
  storageBucket: 'hauldirect-16e5a.firebasestorage.app',
  messagingSenderId: '332551265470',
  appId: '1:332551265470:web:a5efb080bd278d5bded2ef',
});

export function assertHaulDirectConfig(config: unknown): void {
  const options = config as Record<string, unknown> | null | undefined;
  if (!options || Object.entries(HAULDIRECT_FIREBASE_CONFIG).some(([key, value]) => options[key] !== value)) {
    throw new ConnectionError('firebase-config');
  }
}

// Never adopt the default app or a previously registered app with incompatible
// options. The injected SDK boundary also makes this decision testable offline.
export function selectHaulDirectApp<T extends { name: string; options: unknown }>(
  apps: readonly T[],
  initialize: (config: typeof HAULDIRECT_FIREBASE_CONFIG, name: string) => T,
): T {
  assertHaulDirectConfig(HAULDIRECT_FIREBASE_CONFIG);
  const app = apps.find(candidate => candidate.name === HAULDIRECT_APP_NAME)
    ?? initialize(HAULDIRECT_FIREBASE_CONFIG, HAULDIRECT_APP_NAME);
  if (app.name !== HAULDIRECT_APP_NAME) throw new ConnectionError('firebase-config');
  assertHaulDirectConfig(app.options);
  return app;
}

export type ConnectionErrorCode =
  | 'firebase-config'
  | 'identity-mismatch'
  | 'backend-update-required'
  | 'backend-not-configured'
  | 'wrong-backend'
  | 'backend-offline'
  | 'session-expired'
  | 'driver-not-active'
  | 'invalid-profile';

export class ConnectionError extends Error {
  readonly code: ConnectionErrorCode;
  constructor(code: ConnectionErrorCode) {
    super(code);
    this.code = code;
    this.name = 'HaulDirectConnectionError';
  }
}

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export type AuthIdentity = {
  uid: string;
  email: string | null;
  token: string;
  claims: Record<string, unknown>;
};

// This is a local sanity check, NOT authorization. The server validates the
// Firebase ID token and determines driver access independently.
export function assertHaulDirectIdentity(identity: AuthIdentity): void {
  const email = normalizeEmail(identity.email);
  if (!identity.uid || !email || !identity.token ||
      identity.claims.aud !== HAULDIRECT_PROJECT_ID ||
      identity.claims.iss !== 'https://securetoken.google.com/hauldirect-16e5a' ||
      identity.claims.sub !== identity.uid ||
      normalizeEmail(identity.claims.email) !== email) {
    throw new ConnectionError('identity-mismatch');
  }
}

// Exact HaulDirect deployment domains verified in the project's Vercel
// metadata. An origin is opt-in per test build; there is no production default.
// Do not accept arbitrary URLs, wildcard hosts, credentials, paths or redirects.
export const APPROVED_API_ORIGINS = Object.freeze([
  'https://rork-hauldirect.vercel.app',
  'https://rork-hauldirect-roberts-projects-13dd17d9.vercel.app',
  'https://rork-hauldirect-o0982huqq-roberts-projects-13dd17d9.vercel.app',
] as const);

export function resolveApiOrigin(input: string | undefined): string {
  const origin = (input ?? '').trim().replace(/\/$/, '');
  if (!origin) throw new ConnectionError('backend-not-configured');
  if (!APPROVED_API_ORIGINS.some(allowed => allowed === origin)) {
    throw new ConnectionError('wrong-backend');
  }
  return origin;
}

export type CheckedDriver = { id: string; name: string };
type Json = Record<string, unknown>;
type Requester = (url: string, init: RequestInit) => Promise<Response>;

function asObject(value: unknown): Json | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
}

// whatwg-fetch on React Native rewrites no-store/no-cache GET URLs to add
// ?_=<timestamp>. Use HTTP cache directives there so the exact response URL
// remains verifiable. Keep browser fetch's cache policy and CORS behavior.
function requestNoStore(request: Requester, url: string, init: RequestInit): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.product === 'ReactNative' &&
      (init.method === 'GET' || init.method === 'HEAD')) {
    const headers = { ...init.headers, 'Cache-Control': 'no-store, no-cache', Pragma: 'no-cache' };
    return request(url, { ...init, headers });
  }
  return request(url, { ...init, cache: 'no-store' });
}

async function requestJson(request: Requester, origin: string, path: string, token?: string, signal?: AbortSignal) {
  const url = origin + path;
  let response: Response;
  try {
    response = await requestNoStore(request,url, {
      method: 'GET', redirect: 'error', credentials: 'omit', signal,
      headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    });
  } catch {
    throw new ConnectionError('backend-offline');
  }
  if (response.redirected || (response.url && response.url !== url)) {
    throw new ConnectionError('wrong-backend');
  }
  if (response.status === 401 && token) throw new ConnectionError('session-expired');
  if (response.status === 403 && token) throw new ConnectionError('driver-not-active');
  if (!response.ok) throw new ConnectionError('backend-offline');
  let body: Json | null;
  try { body = asObject(await response.json()); }
  catch { throw new ConnectionError('backend-offline'); }
  if (!body) throw new ConnectionError('backend-offline');
  return body;
}

// No bearer token is sent until the pinned HTTPS origin confirms that it is
// connected to the correct Firebase project, in live rather than demo mode.
export async function verifyDriverProfile(
  input: { apiOrigin: string | undefined; identity: AuthIdentity; signal?: AbortSignal },
  request: Requester = fetch,
): Promise<CheckedDriver> {
  const origin = resolveApiOrigin(input.apiOrigin);
  assertHaulDirectIdentity(input.identity);
  const config = await requestJson(request, origin, '/api/config', undefined, input.signal);
  const firebase = asObject(config.firebase);
  if (config.mode !== 'live' || !firebase ||
      firebase.projectId !== HAULDIRECT_PROJECT_ID ||
      firebase.authDomain !== HAULDIRECT_FIREBASE_CONFIG.authDomain) {
    throw new ConnectionError('wrong-backend');
  }
  const body = await requestJson(request, origin, '/api/driver/me', input.identity.token, input.signal);
  const driver = asObject(body.driver);
  if (body.ok !== true || !driver || driver.active !== true ||
      !normalizeEmail(driver.email) ||
      normalizeEmail(body.email) !== normalizeEmail(input.identity.email) ||
      normalizeEmail(driver.email) !== normalizeEmail(input.identity.email) ||
      typeof driver.id !== 'string' || !driver.id.trim() ||
      typeof driver.name !== 'string' || !driver.name.trim()) {
    throw new ConnectionError('invalid-profile');
  }
  // Never retain or display other profile fields or any fleet-wide data here.
  return { id: driver.id, name: driver.name };
}

// Native Phase 3 pilot is separately opted in. This immutable previously
// verified preview is demo-only; a newly staged exact preview origin must be
// independently verified and added before any live pilot. Production aliases
// are NEVER accepted by the Phase 3 reader.
export const APPROVED_PHASE3_PREVIEW_ORIGINS = Object.freeze([
  'https://rork-hauldirect-lfifcbcmd-roberts-projects-13dd17d9.vercel.app',
  'https://rork-hauldirect-g1u4lndms-roberts-projects-13dd17d9.vercel.app',
  'https://rork-hauldirect-o0982huqq-roberts-projects-13dd17d9.vercel.app',
] as const);

export function resolvePhase3Origin(value: string | undefined): string {
  const origin = (value ?? '').trim().replace(/\/$/, '');
  if (!origin) throw new ConnectionError('backend-not-configured');
  if (!APPROVED_PHASE3_PREVIEW_ORIGINS.some(o => o === origin)) throw new ConnectionError('wrong-backend');
  return origin;
}

export const PHASE3_STATUSES = ['booked', 'en_route', 'in_transit', 'delivered'] as const;
export type Phase3Status = typeof PHASE3_STATUSES[number];
export type LivePhotoRef = {id:string;key:string};
export type Phase3Evidence = { photoCount: number; signatureRecorded: boolean; complete: boolean; confirmed?:boolean; photoRefs?:LivePhotoRef[] };
export type LiveStopDetails = {business:string;street:string;zip:string;contactName:string;contactPhone:string;start:string;end:string};
export type LiveShipmentDetails = {pickup:LiveStopDetails;delivery:LiveStopDetails;notes:string;freightWeightLbs:number|null;freightPieces:number|null;freightPallets:number|null;equipment:string};
export type Phase3Assignment = {
  id: string; driverId: string; reference: string; status: Phase3Status;
  shipmentKind: 'auto' | 'freight' | 'legacy'; cargo: string;
  originCity: string; originState: string; destCity: string; destState: string;
  pickupDate: string; deliveryDate: string; pickup: Phase3Evidence; delivery: Phase3Evidence;
  liveDetails?: LiveShipmentDetails;
};
export type Phase3Snapshot = { driver: CheckedDriver; assignments: Phase3Assignment[] };
const phase3Id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const bounded = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const requiredText = (v: unknown, max: number): v is string => bounded(v, max) && !!v.trim();

function checkedEvidence(v: unknown): Phase3Evidence {
  const e = asObject(v);
  if (!e || !Number.isSafeInteger(e.photoCount) || typeof e.photoCount !== 'number' || e.photoCount < 0 || e.photoCount > 100 ||
      typeof e.signatureRecorded !== 'boolean' || e.complete !== (e.photoCount > 0 && e.signatureRecorded)) {
    throw new ConnectionError('invalid-profile');
  }
  return { photoCount:e.photoCount, signatureRecorded:e.signatureRecorded, complete:e.complete };
}

export function decodePhase3Snapshot(value: unknown, identity: AuthIdentity): Phase3Snapshot {
  assertHaulDirectIdentity(identity);
  const body = asObject(value);
  const driver = asObject(body?.driver);
  if (!body || body.ok !== true || body.version !== 1 || body.mode !== 'phase3_read_only' ||
      body.projectId !== HAULDIRECT_PROJECT_ID || !driver || driver.active !== true ||
      driver.uid !== identity.uid || normalizeEmail(driver.email) !== normalizeEmail(identity.email) ||
      !phase3Id(driver.id) || driver.id === 'owner' || !requiredText(driver.name,120) || !driver.name.startsWith('TEST') ||
      !Array.isArray(body.assignments) || body.assignments.length > 20) throw new ConnectionError('invalid-profile');
  const driverId = driver.id;
  const seen = new Set<string>();
  const assignments = body.assignments.map(raw => {
    const a = asObject(raw);
    if (!a || !phase3Id(a.id) || seen.has(a.id) || a.driverId !== driverId ||
        !requiredText(a.reference,120) || !PHASE3_STATUSES.some(s=>s===a.status) ||
        (a.shipmentKind !== 'auto' && a.shipmentKind !== 'freight' && a.shipmentKind !== 'legacy') ||
        !bounded(a.cargo,120) || !requiredText(a.originCity,60) || !bounded(a.originState,2) ||
        !requiredText(a.destCity,60) || !bounded(a.destState,2) || !bounded(a.pickupDate,10) ||
        !bounded(a.deliveryDate,10)) throw new ConnectionError('invalid-profile');
    seen.add(a.id);
    // Reconstruct only the permitted display shape. Do not store raw responses
    // (including any unrecognized contact information, storage keys or rates).
    return { id:a.id, driverId, reference:a.reference, status:a.status as Phase3Status,
      shipmentKind:a.shipmentKind,cargo:a.cargo,originCity:a.originCity,originState:a.originState,
      destCity:a.destCity,destState:a.destState,pickupDate:a.pickupDate,deliveryDate:a.deliveryDate,
      pickup:checkedEvidence(a.pickup),delivery:checkedEvidence(a.delivery) } satisfies Phase3Assignment;
  });
  return { driver:{id:driverId,name:driver.name}, assignments };
}

// Stable, independently deployed HaulDirect-only Firebase HTTPS services.
// Never use a Vercel preview or caller-controlled URL for these credentials.
export const HAULDIRECT_DRIVER_FUNCTIONS = 'https://us-central1-hauldirect-16e5a.cloudfunctions.net';
type FirebasePilotInput = { identity: AuthIdentity; signal?: AbortSignal };

export async function verifyFirebaseDriverIdentity(input: FirebasePilotInput, request: Requester = fetch): Promise<CheckedDriver> {
  assertHaulDirectIdentity(input.identity);
  if (input.signal?.aborted) throw new ConnectionError('backend-offline');
  const body = await requestJson(request, HAULDIRECT_DRIVER_FUNCTIONS, '/hauldirectDriverIdentity', input.identity.token, input.signal);
  const driver = asObject(body.driver);
  if (body.ok !== true || body.version !== 1 || body.mode !== 'identity_only_pilot' ||
      body.projectId !== HAULDIRECT_PROJECT_ID || body.role !== 'driver' || body.operationsEnabled !== false ||
      !driver || driver.active !== true || driver.uid !== input.identity.uid ||
      normalizeEmail(driver.email) !== normalizeEmail(input.identity.email) ||
      !phase3Id(driver.id) || driver.id === 'owner' || !requiredText(driver.name,120) || !driver.name.startsWith('TEST')) {
    throw new ConnectionError('invalid-profile');
  }
  return { id: driver.id, name: driver.name };
}

export async function readFirebaseDriverAssignments(
  input: FirebasePilotInput, verifiedDriver: CheckedDriver, request: Requester = fetch,
): Promise<Phase3Snapshot> {
  assertHaulDirectIdentity(input.identity);
  if (input.signal?.aborted) throw new ConnectionError('backend-offline');
  if (!phase3Id(verifiedDriver.id) || verifiedDriver.id === 'owner' || !requiredText(verifiedDriver.name,120)) throw new ConnectionError('invalid-profile');
  const body = await requestJson(request, HAULDIRECT_DRIVER_FUNCTIONS, '/hauldirectDriverAssignments', input.identity.token, input.signal);
  const snapshot = decodePhase3Snapshot(body, input.identity);
  if (snapshot.driver.id !== verifiedDriver.id) throw new ConnectionError('identity-mismatch');
  return snapshot;
}

/** Only authenticated GET requests after the exact preview confirms the project.
 * No owner/fleet endpoint and no legacy marketplace or operational mutations. */
export async function readPhase3Assignments(
  input: { apiOrigin: string | undefined; identity: AuthIdentity; signal?: AbortSignal },
  request: Requester = fetch,
): Promise<Phase3Snapshot> {
  const origin = resolvePhase3Origin(input.apiOrigin);
  assertHaulDirectIdentity(input.identity);
  const config = await requestJson(request, origin, '/api/config', undefined, input.signal);
  const firebase = asObject(config.firebase);
  if (config.mode !== 'live' || !firebase || firebase.projectId !== HAULDIRECT_PROJECT_ID ||
      firebase.authDomain !== HAULDIRECT_FIREBASE_CONFIG.authDomain) throw new ConnectionError('wrong-backend');
  if(input.signal?.aborted)throw new ConnectionError('backend-offline');
  const body = await requestJson(request, origin, '/api/driver/phase3', input.identity.token, input.signal);
  return decodePhase3Snapshot(body, input.identity);
}

// Phase 4 exact preview-only deployments (f72a8df, 1addbb00 and integrated Phase 6 backend 7cd694ce, target null).
// Metadata verified; real Firebase connectivity remains untested. No production.
export const APPROVED_PHASE4_PREVIEW_ORIGINS = Object.freeze([
  'https://rork-hauldirect-qy2ig8koi-roberts-projects-13dd17d9.vercel.app',
  'https://rork-hauldirect-fksa9gjax-roberts-projects-13dd17d9.vercel.app',
  'https://rork-hauldirect-g1u4lndms-roberts-projects-13dd17d9.vercel.app',
] as const);
export const MAX_PHASE4_CLIENT_FILE_BYTES = 1_700_000;
export const MAX_PHASE4_CLIENT_PDF_BYTES = 3_800_000;
export type Phase4Phase = 'pickup' | 'delivery';
export type Phase4Controls = {
  advanceTo: Phase3Status | null; phase: Phase4Phase | null;
  canPhoto: boolean; canSign: boolean; bolReady: boolean; podReady: boolean; held: boolean; canConfirm?:boolean;
};
export type Phase4Assignment = Phase3Assignment & {revision:string;controls:Phase4Controls};
export type Phase4Snapshot = {mode:'phase4';driver:CheckedDriver;assignments:Phase4Assignment[]};
export class Phase4Error extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.code=code;this.name='HaulDirectPhase4Error';}
}
export function resolvePhase4Origin(value:string|undefined):string {
  const origin=(value??'').trim().replace(/\/$/,'');
  if(!origin)throw new ConnectionError('backend-not-configured');
  if(!APPROVED_PHASE4_PREVIEW_ORIGINS.some(o=>o===origin))throw new ConnectionError('wrong-backend');
  return origin;
}
const badPhase4=():never=>{throw new Phase4Error('invalid_snapshot');};
export function decodePhase4Snapshot(value:unknown,identity:AuthIdentity):Phase4Snapshot{
  const body=asObject(value);
  if(!body||body.mode!=='phase4_evidence_pilot')return badPhase4();
  // Reuse the verified identity and strictly minimized assigned-load decoder.
  const base=decodePhase3Snapshot({...body,mode:'phase3_read_only'},identity);
  const raw=body.assignments as unknown[];
  const assignments=base.assignments.map((a,i):Phase4Assignment=>{
    const extra=asObject(raw[i]),c=asObject(extra?.controls);
    if(!extra||!requiredText(extra.revision,128)||!c||
       !['canPhoto','canSign','bolReady','podReady','held'].every(k=>typeof c[k]==='boolean'))return badPhase4();
    const phase=a.status==='en_route'?'pickup':a.status==='in_transit'?'delivery':null;
    const next=a.status==='booked'?'en_route':a.status==='en_route'&&a.pickup.complete?'in_transit':a.status==='in_transit'&&a.pickup.complete&&a.delivery.complete?'delivered':null;
    const e=phase?a[phase]:null;
    if(c.phase!==phase||(c.advanceTo!==null&&c.advanceTo!==next)||
       (c.canPhoto===true&&(!e||e.signatureRecorded||e.photoCount>=12))||
       (c.canSign===true&&(!e||e.signatureRecorded||e.photoCount<1))||
       (c.bolReady===true&&(!a.pickup.complete||!['in_transit','delivered'].includes(a.status)))||
       (c.podReady===true&&(!a.pickup.complete||!a.delivery.complete||a.status!=='delivered'))||
       (c.held===true&&(c.advanceTo!==null||c.canPhoto||c.canSign||c.bolReady||c.podReady)))return badPhase4();
    if((a.status==='in_transit'||a.status==='delivered')&&!a.pickup.complete&&!c.held)return badPhase4();
    return {...a,revision:extra.revision,controls:{phase,advanceTo:c.advanceTo as Phase3Status|null,canPhoto:c.canPhoto as boolean,
      canSign:c.canSign as boolean,bolReady:c.bolReady as boolean,podReady:c.podReady as boolean,held:c.held as boolean}};
  });
  return {mode:'phase4',driver:base.driver,assignments};
}
type Phase4Input={apiOrigin:string|undefined;identity:AuthIdentity;signal?:AbortSignal};
async function phase4Preflight(input:Phase4Input,request:Requester){
  const origin=resolvePhase4Origin(input.apiOrigin);assertHaulDirectIdentity(input.identity);
  const config=await requestJson(request,origin,'/api/config',undefined,input.signal),firebase=asObject(config.firebase);
  if(config.mode!=='live'||!firebase||firebase.projectId!==HAULDIRECT_PROJECT_ID||firebase.authDomain!==HAULDIRECT_FIREBASE_CONFIG.authDomain)
    throw new ConnectionError('wrong-backend');
  return origin;
}
const PHASE4_ERRORS=new Set(['pilot_disabled','not_assigned','stale','evidence_required','evidence_locked','phase_locked','evidence_held','evidence_unavailable','photo_required','signer_required','invalid_image','image_too_large','document_locked','document_too_large','document_unavailable','invalid_request','pilot_unavailable','pilot_not_connected']);
async function phase4Request(input:Phase4Input,request:Requester,path:string,init?:RequestInit){
  const origin=await phase4Preflight(input,request),url=origin+path;
  if(input.signal?.aborted)throw new ConnectionError('backend-offline');
  let response:Response;
  try{
    response=await requestNoStore(request,url,{...init,method:init?.method??'GET',redirect:'error',credentials:'omit',signal:input.signal,
      headers:{Accept:'application/json, application/pdf',...(init?.headers??{}),Authorization:'Bearer '+input.identity.token}});
  }catch{throw new ConnectionError('backend-offline');}
  if(response.redirected||(response.url&&response.url!==url))throw new ConnectionError('wrong-backend');
  if(response.status===401)throw new ConnectionError('session-expired');
  if(response.status===403)throw new ConnectionError('driver-not-active');
  if(!response.ok){
    let code:unknown;
    try{code=asObject(await response.json())?.code;}catch{}
    throw new Phase4Error(typeof code==='string'&&PHASE4_ERRORS.has(code)?code:'pilot_unavailable');
  }
  return response;
}
async function phase4Json(response:Response,identity:AuthIdentity){
  let body:unknown;
  try{body=await response.json();}catch{throw new Phase4Error('invalid_snapshot');}
  return decodePhase4Snapshot(body,identity);
}
export async function readPhase4Assignments(input:Phase4Input,request:Requester=fetch){
  return phase4Json(await phase4Request(input,request,'/api/driver/phase4'),input.identity);
}
export async function advancePhase4(input:Phase4Input,assignment:Phase4Assignment,request:Requester=fetch){
  if(!phase3Id(assignment.id)||!requiredText(assignment.revision,128)||!assignment.controls.advanceTo||assignment.controls.held)throw new Phase4Error('evidence_locked');
  return phase4Json(await phase4Request(input,request,'/api/driver/phase4',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'advance',id:assignment.id,revision:assignment.revision,from:assignment.status})}),input.identity);
}
export type Phase4Upload={phase:Phase4Phase;kind:'photo'|'signature';signerName:string;file:Blob|{uri:string;name:string;type:string};size:number};
export async function uploadPhase4(input:Phase4Input,assignment:Phase4Assignment,upload:Phase4Upload,request:Requester=fetch){
  const form=evidenceForm(assignment,upload);
  return phase4Json(await phase4Request(input,request,'/api/driver/phase4',{method:'POST',body:form}),input.identity);
}
function evidenceForm(assignment:Phase4Assignment,upload:Phase4Upload){
  if(!phase3Id(assignment.id)||!requiredText(assignment.revision,128)||assignment.controls.phase!==upload.phase||assignment.controls.held||
      (upload.kind==='photo'?!assignment.controls.canPhoto:upload.kind==='signature'?!assignment.controls.canSign:true))throw new Phase4Error('evidence_locked');
  const name=upload.signerName.trim();
  if(upload.kind==='signature'&&(name.length<2||name.length>80)||upload.kind==='photo'&&name!=='')throw new Phase4Error('signer_required');
  if(!Number.isSafeInteger(upload.size)||upload.size<1||upload.size>MAX_PHASE4_CLIENT_FILE_BYTES)throw new Phase4Error('image_too_large');
  if(upload.file.type!==(upload.kind==='photo'?'image/jpeg':'image/png'))throw new Phase4Error('invalid_image');
  const form=new FormData();
  form.append('action','evidence');form.append('id',assignment.id);form.append('revision',assignment.revision);
  form.append('phase',upload.phase);form.append('kind',upload.kind);form.append('signerName',name);
  // React Native FormData supports {uri,name,type}; Blob is used by offline tests.
  if('uri' in upload.file){
    if(!/^file:\/\//.test(upload.file.uri))throw new Phase4Error('invalid_image');
    form.append('file',upload.file as unknown as Blob);
  }else form.append('file',upload.file,upload.kind==='photo'?'photo.jpg':'signature.png');
  return form;
}
export async function downloadPhase4Document(input:Phase4Input,assignment:Phase4Assignment,phase:Phase4Phase,request:Requester=fetch):Promise<ArrayBuffer>{
  if(!phase3Id(assignment.id)||assignment.controls.held||!(phase==='pickup'?assignment.controls.bolReady:phase==='delivery'&&assignment.controls.podReady))throw new Phase4Error('document_locked');
  const res=await phase4Request(input,request,'/api/driver/phase4?id='+encodeURIComponent(assignment.id)+'&document='+phase);
  if(res.headers.get('content-type')?.split(';')[0]!=='application/pdf')throw new Phase4Error('document_unavailable');
  const declared=Number(res.headers.get('content-length')||0);if(declared>MAX_PHASE4_CLIENT_PDF_BYTES)throw new Phase4Error('document_too_large');
  const bytes=await res.arrayBuffer(),header=new Uint8Array(bytes,0,Math.min(5,bytes.byteLength));
  if(bytes.byteLength>MAX_PHASE4_CLIENT_PDF_BYTES)throw new Phase4Error('document_too_large');
  if(header.length!==5||String.fromCharCode(...header)!=='%PDF-')throw new Phase4Error('document_unavailable');
  return bytes;
}

// Phase 5 keeps its own exact preview pin. Do not add production aliases or wildcards.
// Vercel verified READY, preview target null, HaulDirect backend PR #12 SHA 7cd694ce.
export const APPROVED_PHASE5_PREVIEW_ORIGINS:readonly string[]=Object.freeze([
  'https://rork-hauldirect-g1u4lndms-roberts-projects-13dd17d9.vercel.app',
]);
export type Phase5Assignment={id:string;driverId:string;driverName:string;reference:string;status:Phase3Status};
export type Phase5Message={id:string;sender:'driver'|'dispatch';text:string;at:string};
export type Phase5Point={latitude:number;longitude:number;accuracy:number;capturedAt:number};
export type Phase5Fix=Phase5Point&{receivedAt:number};
export type Phase5Thread={assignment:Phase5Assignment;messages:Phase5Message[];gps:{state:'off'|'live'|'stale'|'locked';fix:Phase5Fix|null;lease:string|null}};
export type Phase5Input={apiOrigin:string|undefined;identity:AuthIdentity;driverId:string;signal?:AbortSignal};
export type Phase5Mutation=
  |{action:'message';messageId:string;text:string}
  |({action:'start'}&Phase5Point)
  |({action:'position';lease:string}&Phase5Point)
  |{action:'stop';lease:string};
export class Phase5Error extends Error{
  readonly code:string;
  constructor(code:string){super(code);this.code=code;this.name='HaulDirectPhase5Error';}
}
const p5Bad=():never=>{throw new Phase5Error('invalid_snapshot');};
const p5Number=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function validPhase5Point(v:unknown,now=Date.now()):v is Phase5Point{
  const p=asObject(v);return !!p&&p5Number(p.latitude,-90,90)&&p5Number(p.longitude,-180,180)&&p5Number(p.accuracy,0,2000)&&p5Number(p.capturedAt,now-60_000,now+5_000);
}
function p5Assignment(raw:unknown,driverId:string):Phase5Assignment{
  const a=asObject(raw);if(!a||!phase3Id(a.id)||!phase3Id(driverId)||driverId==='owner'||a.driverId!==driverId||!requiredText(a.driverName,120)||!a.driverName.startsWith('TEST')||!requiredText(a.reference,120)||!PHASE3_STATUSES.some(s=>s===a.status))return p5Bad();
  return {id:a.id,driverId,driverName:a.driverName,reference:a.reference,status:a.status as Phase3Status};
}
function p5Envelope(value:unknown){
  const b=asObject(value);
  if(!b||b.ok!==true||b.version!==1||b.mode!=='phase5_comms_pilot'||b.projectId!==HAULDIRECT_PROJECT_ID||b.role!=='driver')return p5Bad();
  return b;
}
export function decodePhase5List(value:unknown,driverId:string):Phase5Assignment[]{
  const b=p5Envelope(value);
  if(!Array.isArray(b.assignments)||b.assignments.length>20)return p5Bad();
  const list=b.assignments.map(a=>p5Assignment(a,driverId));
  if(new Set(list.map(a=>a.id)).size!==list.length)return p5Bad();return list;
}
export function decodePhase5Thread(value:unknown,expected:Phase5Assignment):Phase5Thread{
  const b=p5Envelope(value),assignment=p5Assignment(b.assignment,expected.driverId);
  if(assignment.id!==expected.id||!Array.isArray(b.messages)||b.messages.length>100)return p5Bad();
  const seen=new Set<string>();
  const messages=b.messages.map((raw):Phase5Message=>{
    const m=asObject(raw);
    if(!m||!phase3Id(m.id)||seen.has(m.id)||(m.sender!=='driver'&&m.sender!=='dispatch')||!requiredText(m.text,1000)||typeof m.at!=='string'||!Number.isFinite(Date.parse(m.at)))return p5Bad();
    seen.add(m.id);return {id:m.id,sender:m.sender,text:m.text,at:m.at};
  });
  const g=asObject(b.gps);
  if(!g||!(g.state==='off'||g.state==='live'||g.state==='stale'||g.state==='locked'))return p5Bad();
  let fix:Phase5Fix|null=null,lease:string|null=null;
  if(g.state==='live'){
    if(assignment.status!=='en_route'&&assignment.status!=='in_transit')return p5Bad();
    const p=asObject(g.fix);
    if(!p||!p5Number(p.latitude,-90,90)||!p5Number(p.longitude,-180,180)||!p5Number(p.accuracy,0,2000)||!p5Number(p.capturedAt,1,Number.MAX_SAFE_INTEGER)||!p5Number(p.receivedAt,1,Number.MAX_SAFE_INTEGER)||!phase3Id(g.lease))return p5Bad();
    fix={latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,capturedAt:p.capturedAt,receivedAt:p.receivedAt};lease=g.lease;
  }else if(g.fix!==null||g.lease!==null)return p5Bad();
  if((assignment.status==='booked'||assignment.status==='delivered')&&g.state!=='locked')return p5Bad();
  return {assignment,messages,gps:{state:g.state,fix,lease}};
}
const phase5Errors=new Set(['pilot_disabled','pilot_not_connected','pilot_unavailable','not_assigned','assignment_changed','duplicate','pilot_thread_full','pilot_state_held','driver_only','gps_locked','gps_lease_expired','gps_rate_limited','stale_fix','invalid_fix','invalid_request']);
/** Factory allows synthetic in-process contract tests; the exported app client
 * below is exclusively bound to the independently verified immutable pins. */
export function createPhase5Client(approvedOrigins:readonly string[]){
  async function call(input:Phase5Input,path:string,request:Requester,body?:Record<string,unknown>){
    const origin=(input.apiOrigin??'').trim().replace(/\/$/,'');
    if(!origin)throw new ConnectionError('backend-not-configured');
    if(!approvedOrigins.includes(origin))throw new ConnectionError('wrong-backend');
    assertHaulDirectIdentity(input.identity);
    if(!phase3Id(input.driverId)||input.driverId==='owner')return p5Bad();
    const config=await requestJson(request,origin,'/api/config',undefined,input.signal),firebase=asObject(config.firebase);
    if(config.mode!=='live'||!firebase||firebase.projectId!==HAULDIRECT_PROJECT_ID||firebase.authDomain!==HAULDIRECT_FIREBASE_CONFIG.authDomain)throw new ConnectionError('wrong-backend');
    if(input.signal?.aborted)throw new ConnectionError('backend-offline');
    const url=origin+'/api/driver/phase5'+path;
    let response:Response;
    try{response=await requestNoStore(request,url,{method:body?'POST':'GET',redirect:'error',credentials:'omit',signal:input.signal,headers:{Accept:'application/json',Authorization:'Bearer '+input.identity.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
    catch{throw new ConnectionError('backend-offline');}
    if(response.redirected||response.url&&response.url!==url)throw new ConnectionError('wrong-backend');
    if(response.status===401)throw new ConnectionError('session-expired');if(response.status===403)throw new ConnectionError('driver-not-active');
    let value:unknown;try{value=await response.json();}catch{throw new Phase5Error('pilot_unavailable');}
    if(!response.ok){const c=asObject(value)?.code;throw new Phase5Error(typeof c==='string'&&phase5Errors.has(c)?c:'pilot_unavailable');}
    return value;
  }
  function expected(a:Phase5Assignment,input:Phase5Input){if(!phase3Id(a.id)||a.driverId!==input.driverId)return p5Bad();}
  return {
    async list(input:Phase5Input,request:Requester=fetch){return decodePhase5List(await call(input,'',request),input.driverId);},
    async read(input:Phase5Input,a:Phase5Assignment,request:Requester=fetch){expected(a,input);return decodePhase5Thread(await call(input,'?id='+encodeURIComponent(a.id),request),a);},
    async mutate(input:Phase5Input,a:Phase5Assignment,m:Phase5Mutation,request:Requester=fetch){
      expected(a,input);
      let body:Record<string,unknown>;
      if(m.action==='message'){
        if(!phase3Id(m.messageId)||typeof m.text!=='string'||!m.text.trim()||m.text.trim().length>1000)throw new Phase5Error('invalid_request');
        body={action:m.action,messageId:m.messageId,text:m.text.trim()};
      }else if(m.action==='stop'){
        if(!phase3Id(m.lease))throw new Phase5Error('invalid_request');body={action:m.action,lease:m.lease};
      }else if(m.action==='start'||m.action==='position'){
        if(!(a.status==='en_route'||a.status==='in_transit'))throw new Phase5Error('gps_locked');
        if(!validPhase5Point(m)||m.action==='position'&&!phase3Id(m.lease))throw new Phase5Error('invalid_fix');
        body={action:m.action,latitude:m.latitude,longitude:m.longitude,accuracy:m.accuracy,capturedAt:m.capturedAt,...(m.action==='position'?{lease:m.lease}:{})};
      }else throw new Phase5Error('invalid_request');
      return decodePhase5Thread(await call(input,'',request,{...body,id:a.id,driverId:a.driverId}),a);
    }
  };
}
export const phase5Client=createPhase5Client(APPROVED_PHASE5_PREVIEW_ORIGINS);
/** Invalid integrated build configuration must be blocked before Firebase sign-in.
 * Phase 3/4 standalone checkpoints remain available when Phase 5 is unset. */
export function resolveIntegratedPreview(phase4:string|undefined,phase5:string|undefined):string|null{
  const next=(phase5??'').trim();
  if(!next)return null;
  const evidence=(phase4??'').trim();
  if(evidence!==next||!APPROVED_PHASE5_PREVIEW_ORIGINS.includes(next)||!APPROVED_PHASE4_PREVIEW_ORIGINS.some(origin=>origin===next))
    throw new ConnectionError('wrong-backend');
  return next;
}



// Field distribution uses the same role-scoped API as HaulDirect Dispatch.
const fleetOrigin = 'https://rork-hauldirect.vercel.app';
const badFleet = (): never => { throw new ConnectionError('invalid-profile'); };
function evidenceSummary(value: unknown, loadId:string, phase:Phase4Phase): Phase3Evidence {
  const s = asObject(value);
  if (!s || !Array.isArray(s.photos) || s.photos.length > 12) return badFleet();
  const signatureRecorded = [s.signerName,s.signedAt,s.signatureKey].every(x => typeof x === 'string' && x.trim());
  const confirmed = [s.photoConfirmedAt,s.photoConfirmedBy].every(x=>typeof x==='string'&&!!x.trim());
  const photoRefs:LivePhotoRef[]=[];
  for(const raw of s.photos){
    const p=asObject(raw);
    if(!p||!phase3Id(p.id)||typeof p.key!=='string'||p.key!==`fleet/${loadId}/${phase}/${p.id}.jpg`||photoRefs.some(x=>x.id===p.id))continue;
    photoRefs.push({id:p.id,key:p.key});
  }
  return {photoCount:s.photos.length,signatureRecorded,complete:signatureRecorded && s.photos.length>0,confirmed,photoRefs};
}

export function decodeFleet(body: unknown, identity: AuthIdentity): Phase4Snapshot {
  assertHaulDirectIdentity(identity);
  const data = asObject(body), me = asObject(data?.me);
  if (!data || !Array.isArray(data.loads) || !me || !phase3Id(me.driverId) ||
      !requiredText(me.name,320)) return badFleet();
  const id = me.driverId;
  if (me.role === 'owner') {
    if (id !== 'owner' || normalizeEmail(me.name) !== normalizeEmail(identity.email)) return badFleet();
  } else if (me.role !== 'driver' || id === 'owner') return badFleet();
  const seen = new Set<string>();
  const assignments: Phase4Assignment[] = [];
  for (const raw of data.loads) {
    const load = asObject(raw);
    if (!load) return badFleet();
    // The owner dashboard also returns other drivers' shipments.
    if (me.role === 'owner' && load.driverId !== id) continue;
    if (load.driverId !== id || !phase3Id(load.id) || seen.has(load.id) ||
        !requiredText(load.reference,120)) return badFleet();
    seen.add(load.id);
    const status = PHASE3_STATUSES.find(x => x === load.status);
    if (!status) return badFleet();
    const pickup = evidenceSummary(load.pickup,load.id,'pickup'), delivery = evidenceSummary(load.delivery,load.id,'delivery');
    const documentEvidence=(raw:unknown,p:Phase4Phase)=>{
      const s=asObject(raw), prefix='fleet/'+load.id+'/'+p+'/';
      return !!s && typeof s.signedAt==='string' && Number.isFinite(Date.parse(s.signedAt)) &&
        typeof s.signatureKey==='string' && s.signatureKey.startsWith(prefix) && /^[A-Za-z0-9_-]+\.png$/.test(s.signatureKey.slice(prefix.length)) &&
        Array.isArray(s.photos) && s.photos.every(raw=>{const photo=asObject(raw);return !!photo && typeof photo.at==='string' && Number.isFinite(Date.parse(photo.at));});
    };
    const phase = status === 'en_route' ? 'pickup' : status === 'in_transit' ? 'delivery' : null;
    const current = phase === 'pickup' ? pickup : delivery;
    const advanceTo = status === 'booked' ? 'en_route' :
      phase && current.complete ? (phase === 'pickup' ? 'in_transit' : 'delivered') : null;
    const field = (k:string) => typeof load[k] === 'string' ? load[k] : '';
    const stop=(prefix:string,phase:string):LiveStopDetails=>({
      business:field(prefix+'Business'),street:field(prefix+'Street'),zip:field(prefix+'Zip'),
      contactName:field(prefix+'ContactName'),contactPhone:field(prefix+'ContactPhone'),start:field(phase+'Start'),end:field(phase+'End'),
    });
    const positive=(key:string):number|null=>typeof load[key]==='number'&&Number.isFinite(load[key])&&Number(load[key])>0?Number(load[key]):null;
    const kind = load.shipmentKind;
    assignments.push({id:load.id, driverId:id, reference:load.reference, status, pickup, delivery,
      revision:status, shipmentKind:kind==='auto'||kind==='freight'?kind:'legacy',
      cargo:[field('year'),field('make'),field('model'),field('vin'),field('commodity')].filter(Boolean).join(' '),
      originCity:field('originCity'),originState:field('originState'),destCity:field('destCity'),destState:field('destState'),
      pickupDate:field('pickupDate'),deliveryDate:field('deliveryDate'),
      liveDetails:{pickup:stop('origin','pickup'),delivery:stop('dest','delivery'),notes:field('transportNotes'),
        freightWeightLbs:kind==='freight'?positive('freightWeightLbs'):null,freightPieces:kind==='freight'?positive('freightPieces'):null,
        freightPallets:kind==='freight'?positive('freightPallets'):null,equipment:field('equipment')},
      controls:{phase, advanceTo, held:false, bolReady:data.documentsVersion===1 && documentEvidence(load.pickup,'pickup') && pickup.complete && pickup.photoRefs?.length===pickup.photoCount && (status==='in_transit'||status==='delivered'), podReady:data.documentsVersion===1 && pickup.complete && documentEvidence(load.delivery,'delivery') && delivery.complete && pickup.photoRefs?.length===pickup.photoCount && delivery.photoRefs?.length===delivery.photoCount && status==='delivered',
        canPhoto:!!phase && !current.confirmed && !current.complete && current.photoCount<12,
        canConfirm:!!phase && !current.confirmed && !current.signatureRecorded && current.photoCount>0 && current.photoRefs?.length===current.photoCount,
        canSign:!!phase && !!current.confirmed && !current.signatureRecorded && current.photoCount>0}});
  }
  // Prioritize active work above delivered history without altering statuses.
  assignments.sort((a,b)=>Number(a.status==='delivered')-Number(b.status==='delivered')||
    (a.status==='delivered'?b.deliveryDate.localeCompare(a.deliveryDate):a.pickupDate.localeCompare(b.pickupDate))||
    a.reference.localeCompare(b.reference));
  return {mode:'phase4',driver:{id,name:me.name},assignments};
}

type FieldChange = {assignment:Phase4Assignment; upload?:Phase4Upload; confirmPhase?:Phase4Phase};
export const FIELD_API_VERSION=1;
async function checkLiveFleetConfig(input:FirebasePilotInput, request:Requester) {
  assertHaulDirectIdentity(input.identity);
  const config=await requestJson(request,fleetOrigin,'/api/config',undefined,input.signal);
  const firebase=asObject(config.firebase);
  if(config.mode!=='live'||firebase?.projectId!==HAULDIRECT_PROJECT_ID||
     firebase.authDomain!==HAULDIRECT_FIREBASE_CONFIG.authDomain ||
     firebase.apiKey!==HAULDIRECT_FIREBASE_CONFIG.apiKey) throw new ConnectionError('wrong-backend');
  if(config.fieldApiVersion!==FIELD_API_VERSION)throw new ConnectionError('backend-update-required');
}

// Sign-in is independent of the shipment board. Match authorizeFleet's owner
// precedence, then accept only an active driver tied to this verified email.
// No assignment data or writes are needed to establish authorized access.
export async function verifyLiveFleetIdentity(input:FirebasePilotInput, request:Requester=fetch):Promise<CheckedDriver>{
  await checkLiveFleetConfig(input,request);
  const {identity,signal}=input;
  const email=normalizeEmail(identity.email);
  try {
    const owner=await requestJson(request,fleetOrigin,'/api/operator/me',identity.token,signal);
    if(owner.ok!==true||normalizeEmail(owner.email)!==email)throw new ConnectionError('identity-mismatch');
    return {id:'owner',name:email};
  } catch(error) {
    // Only an explicit 403 may fall through to driver authorization.
    if(!(error instanceof ConnectionError)||error.code!=='driver-not-active')throw error;
  }
  const body=await requestJson(request,fleetOrigin,'/api/driver/me',identity.token,signal);
  const driver=asObject(body.driver);
  if(body.ok!==true||!driver||driver.active!==true||!phase3Id(driver.id)||driver.id==='owner'||
      !requiredText(driver.name,320)||normalizeEmail(body.email)!==email||normalizeEmail(driver.email)!==email)
    throw new ConnectionError('invalid-profile');
  return {id:driver.id,name:driver.name};
}

type LiveFleetInput=FirebasePilotInput & {expectedDriverId:string};
export async function liveFleet(input:LiveFleetInput, change?:FieldChange, request:Requester=fetch) {
  const {identity,signal,expectedDriverId}=input;
  if(!phase3Id(expectedDriverId))throw new ConnectionError('identity-mismatch');
  await checkLiveFleetConfig(input,request);
  const read=async()=>{
    const result=decodeFleet(await requestJson(request,fleetOrigin,'/api/fleet',identity.token,signal),identity);
    if(result.driver.id!==expectedDriverId)throw new ConnectionError('identity-mismatch');
    return result;
  };
  if(signal?.aborted) throw new ConnectionError('backend-offline');
  const snapshot=await read();
  if(!change)return snapshot;
  const {assignment,upload,confirmPhase}=change;
  if(upload && confirmPhase)throw new Phase4Error('evidence_locked');
  const fresh=snapshot.assignments.find(x=>x.id===assignment.id);
  if(!fresh||fresh.driverId!==assignment.driverId||fresh.status!==assignment.status)throw new Phase4Error('stale');
  let body:string|FormData;
  const headers:Record<string,string>={Authorization:'Bearer '+identity.token,Accept:'application/json'};
  if(upload){
    body=evidenceForm(fresh,upload);
  }else if(confirmPhase){
    const previous=assignment[confirmPhase].photoRefs??[],current=fresh[confirmPhase].photoRefs??[];
    if(fresh.controls.phase!==confirmPhase||!fresh.controls.canConfirm||!assignment.controls.canConfirm||
        previous.length!==current.length||previous.some((p,i)=>p.id!==current[i].id||p.key!==current[i].key))throw new Phase4Error('stale');
    body=JSON.stringify({action:'confirmEvidence',id:fresh.id,phase:confirmPhase,photoIds:current.map(p=>p.id)});
    headers['Content-Type']='application/json';
  }else{
    if(!fresh.controls.advanceTo||fresh.controls.advanceTo!==assignment.controls.advanceTo)throw new Phase4Error('evidence_required');
    body=JSON.stringify({action:'advance',id:fresh.id,from:fresh.status});
    headers['Content-Type']='application/json';
  }
  if(signal?.aborted) throw new ConnectionError('backend-offline');
  const url=fleetOrigin+(upload?'/api/fleet/file':'/api/fleet');
  const res=await request(url,{method:'POST',body,headers,signal,credentials:'omit',redirect:'error',cache:'no-store'});
  if(res.redirected||(res.url&&res.url!==url))throw new ConnectionError('wrong-backend');
  if(res.status===401||res.status===403)throw new ConnectionError('session-expired');
  if(!res.ok)throw new Phase4Error('stale');
  const next=decodeFleet(await res.json(),identity);
  if(next.driver.id!==snapshot.driver.id)throw new ConnectionError('identity-mismatch');
  const saved=next.assignments.find(x=>x.id===fresh.id);
  if(!saved || (upload ? (upload.kind==='photo' ? saved[upload.phase].photoCount<=fresh[upload.phase].photoCount :
      !saved[upload.phase].signatureRecorded) : confirmPhase ? !saved[confirmPhase].confirmed||!saved.controls.canSign : saved.status!==fresh.controls.advanceTo))throw new Phase4Error('stale');
  return next;
}

// Fetch only a photo belonging to the fresh, role-scoped assignment. The UI
// keeps one reviewed image in memory, never a public URL or gallery copy.
export async function readLiveEvidencePhoto(input:LiveFleetInput,assignment:Phase4Assignment,phase:Phase4Phase,id:string,request:Requester=fetch):Promise<ArrayBuffer>{
  const snapshot=await liveFleet(input,undefined,request);
  const fresh=snapshot.assignments.find(a=>a.id===assignment.id);
  if(!fresh||fresh.status!==assignment.status||fresh.driverId!==assignment.driverId||fresh.controls.phase!==phase||!fresh.controls.canConfirm)throw new Phase4Error('stale');
  const previous=assignment[phase].photoRefs??[],current=fresh[phase].photoRefs??[];
  if(previous.length!==current.length||previous.some((p,i)=>p.id!==current[i].id||p.key!==current[i].key))throw new Phase4Error('stale');
  const photo=current.find(p=>p.id===id);
  if(!photo)throw new Phase4Error('evidence_locked');
  const url=fleetOrigin+'/api/fleet/file?id='+encodeURIComponent(fresh.id)+'&key='+encodeURIComponent(photo.key);
  const res=await requestNoStore(request,url,{method:'GET',signal:input.signal,credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+input.identity.token,Accept:'image/jpeg'}});
  if(res.redirected||(res.url&&res.url!==url))throw new ConnectionError('wrong-backend');
  if(res.status===401||res.status===403)throw new ConnectionError('session-expired');
  if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='image/jpeg')throw new Phase4Error('evidence_unavailable');
  if(Number(res.headers.get('content-length')||0)>4_500_000)throw new Phase4Error('image_too_large');
  const bytes=await res.arrayBuffer();
  const header=new Uint8Array(bytes,0,Math.min(bytes.byteLength,3));
  if(bytes.byteLength>4_500_000||header[0]!==255||header[1]!==216||header[2]!==255)throw new Phase4Error('invalid_image');
  return bytes;
}


// HaulDirect's actual fleetUnits inventory. Do not use the legacy clone's driver-document inventory.
export const LIVE_EQUIPMENT_FIELDS=['make','model','year','truckType','rearWheelSetup','fuelType','mpgEmpty','mpgLoaded','mpgTowing','tankGallons','odometer','vin','plate','registrationState','registrationType','registrationExpiration','inspectionExpiration','trailerType','carCapacity','notes'] as const;
export type LiveEquipmentKey=typeof LIVE_EQUIPMENT_FIELDS[number];
export type LiveEquipmentKind='truck'|'trailer';
export type LiveEquipmentDetails=Partial<Record<LiveEquipmentKey,string>>;
export type LiveUnit={id:string;kind:LiveEquipmentKind;unitNumber:string;specs:string;driverId:string;status:'available'|'maintenance';onLoad:boolean;details:LiveEquipmentDetails;revision:string};
export type LiveEquipmentSnapshot={role:'owner'|'driver';driverId:string;units:LiveUnit[];drivers:CheckedDriver[];canEdit:boolean};
export type LiveEquipmentDraft={kind:LiveEquipmentKind;unitNumber:string;specs:string;driverId:string;details:LiveEquipmentDetails};
export type LiveEquipmentChange={draft:LiveEquipmentDraft;existing?:LiveUnit};
export class EquipmentError extends Error{
  readonly code:string;
  constructor(code:string){super(code);this.code=code;this.name='HaulDirectEquipmentError';}
}
export function decodeLiveEquipment(body:unknown,identity:AuthIdentity,expectedDriverId:string):LiveEquipmentSnapshot{
  const checked=decodeFleet(body,identity);
  if(checked.driver.id!==expectedDriverId)throw new ConnectionError('identity-mismatch');
  const data=asObject(body),me=asObject(data?.me);
  if(!data||!me||!Array.isArray(data.units)||!Array.isArray(data.drivers)||!Array.isArray(data.loads))throw new EquipmentError('invalid_inventory');
  const role=me.role==='owner'?'owner':'driver';
  const activeTruckIds=new Set(data.loads.map(asObject).filter(load=>load&&load.driverId===expectedDriverId&&load.status!=='delivered').map(load=>load?.truckId));
  const seen=new Set<string>();
  const units:LiveUnit[]=data.units.map(raw=>{
    const u=asObject(raw);
    if(!u||!phase3Id(u.id)||seen.has(u.id)||(u.kind!=='truck'&&u.kind!=='trailer')||
      !requiredText(u.unitNumber,20)||!bounded(u.specs,120)||!bounded(u.driverId,100)||
      (u.status!=='available'&&u.status!=='maintenance')||typeof u.onLoad!=='boolean')throw new EquipmentError('invalid_inventory');
    if(role==='driver'&&u.driverId!==expectedDriverId&&!activeTruckIds.has(u.id))throw new ConnectionError('identity-mismatch');
    seen.add(u.id);
    const details:LiveEquipmentDetails={};
    const source=asObject(u.details);
    if(u.details!==undefined&&!source)throw new EquipmentError('invalid_inventory');
    for(const key of LIVE_EQUIPMENT_FIELDS){const v=source?.[key];if(v!==undefined){if(!bounded(v,key==='notes'?1000:120))throw new EquipmentError('invalid_inventory');details[key]=v;}}
    const revision=typeof u.revision==='string'&&u.revision.length<=100?u.revision:'';
    return {id:u.id,kind:u.kind,unitNumber:u.unitNumber,specs:u.specs,driverId:u.driverId,status:u.status,onLoad:u.onLoad,details,revision};
  });
  const drivers:CheckedDriver[]=role==='owner'?data.drivers.flatMap(raw=>{
    const d=asObject(raw);
    return d&&phase3Id(d.id)&&d.id!=='owner'&&requiredText(d.name,320)&&d.active!==false?[{id:d.id,name:d.name}]:[];
  }):[];
  return {role,driverId:expectedDriverId,units,drivers,canEdit:role==='owner'&&data.equipmentVersion===1};
}
export function liveEquipmentPayload(change:LiveEquipmentChange,snapshot:LiveEquipmentSnapshot):Record<string,unknown>{
  if(snapshot.role!=='owner'||snapshot.driverId!=='owner')throw new EquipmentError('owner_required');
  if(!snapshot.canEdit)throw new EquipmentError('backend_update_required');
  const {draft,existing}=change;
  const unitNumber=draft.unitNumber.trim(),specs=draft.specs.trim(),driverId=draft.driverId;
  if(!unitNumber||unitNumber.length>20||specs.length>120||(draft.kind!=='truck'&&draft.kind!=='trailer'))throw new EquipmentError('invalid_fields');
  if(existing){
    const latest=snapshot.units.find(u=>u.id===existing.id);
    if(!latest||!existing.revision||latest.revision!==existing.revision||latest.kind!==draft.kind)throw new EquipmentError('stale_equipment');
  }
  if(snapshot.units.some(u=>u.id!==existing?.id&&u.kind===draft.kind&&u.unitNumber.toLowerCase()===unitNumber.toLowerCase()))throw new EquipmentError('duplicate_unit');
  if(driverId&&driverId!=='owner'&&driverId!==existing?.driverId&&!snapshot.drivers.some(d=>d.id===driverId))throw new EquipmentError('invalid_driver');
  const detail:LiveEquipmentDetails={};
  for(const key of LIVE_EQUIPMENT_FIELDS){
    const value=draft.details[key];if(value===undefined)continue;
    if(typeof value!=='string'||value.length>(key==='notes'?1000:120))throw new EquipmentError('invalid_fields');
    detail[key]=value.trim();
  }
  return {action:existing?'editUnit':'addUnit',...(existing?{id:existing.id,expectedRevision:existing.revision}:{}),kind:draft.kind,unitNumber,specs,driverId,...detail};
}
export async function liveEquipment(input:LiveFleetInput,change?:LiveEquipmentChange,request:Requester=fetch):Promise<LiveEquipmentSnapshot>{
  await checkLiveFleetConfig(input,request);
  const snap=decodeLiveEquipment(await requestJson(request,fleetOrigin,'/api/fleet',input.identity.token,input.signal),input.identity,input.expectedDriverId);
  if(!change)return snap;
  const body=liveEquipmentPayload(change,snap);
  if(input.signal?.aborted)throw new ConnectionError('backend-offline');
  const url=fleetOrigin+'/api/fleet';
  const response=await request(url,{method:'POST',body:JSON.stringify(body),signal:input.signal,credentials:'omit',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+input.identity.token,Accept:'application/json','Content-Type':'application/json'}});
  if(response.redirected||(response.url&&response.url!==url))throw new ConnectionError('wrong-backend');
  if(response.status===401||response.status===403)throw new ConnectionError('session-expired');
  if(!response.ok)throw new EquipmentError(response.status===409?'stale_equipment':response.status===422?'invalid_fields':'save_unconfirmed');
  const next=decodeLiveEquipment(await response.json(),input.identity,input.expectedDriverId);
  const saved=next.units.find(u=>change.existing?u.id===change.existing.id:u.kind===change.draft.kind&&u.unitNumber===body.unitNumber);
  if(!saved||saved.unitNumber!==body.unitNumber||saved.driverId!==body.driverId||saved.specs!==body.specs||!saved.revision||
      LIVE_EQUIPMENT_FIELDS.some(key=>key in body&&(saved.details[key]??'')!==(['vin','plate','registrationState'].includes(key)?String(body[key]).toUpperCase():body[key])))throw new EquipmentError('save_unconfirmed');
  return next;
}

export async function downloadLiveFleetDocument(input:LiveFleetInput,assignment:Phase4Assignment,phase:Phase4Phase,request:Requester=fetch):Promise<ArrayBuffer>{
  const ready=(a:Phase4Assignment)=>phase==='pickup'?a.controls.bolReady:phase==='delivery'&&a.controls.podReady;
  if(!ready(assignment)||assignment.driverId!==input.expectedDriverId||assignment.controls.held)throw new Phase4Error('document_locked');
  const snapshot=await liveFleet(input,undefined,request);
  const fresh=snapshot.assignments.find(a=>a.id===assignment.id);
  if(!fresh||fresh.driverId!==assignment.driverId||!ready(fresh)||fresh.controls.held)throw new Phase4Error('document_locked');
  if(input.signal?.aborted)throw new ConnectionError('backend-offline');
  const url=fleetOrigin+'/api/fleet/file?id='+encodeURIComponent(fresh.id)+'&document='+phase;
  const res=await requestNoStore(request,url,{method:'GET',signal:input.signal,credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+input.identity.token,Accept:'application/pdf'}});
  if(res.redirected||(res.url&&res.url!==url))throw new ConnectionError('wrong-backend');
  if(res.status===401||res.status===403)throw new ConnectionError('session-expired');
  if(res.status===413)throw new Phase4Error('document_too_large');
  if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='application/pdf')throw new Phase4Error('document_unavailable');
  if(Number(res.headers.get('content-length')||0)>MAX_PHASE4_CLIENT_PDF_BYTES)throw new Phase4Error('document_too_large');
  const bytes=await res.arrayBuffer();
  if(bytes.byteLength>MAX_PHASE4_CLIENT_PDF_BYTES)throw new Phase4Error('document_too_large');
  if(bytes.byteLength<5||String.fromCharCode(...new Uint8Array(bytes,0,5))!=='%PDF-')throw new Phase4Error('document_unavailable');
  return bytes;
}


// Live Message Center shares the web's conversations/messages collections.
// No Phase 5 pilot, GPS or cross-project endpoints are used.
export type LiveConversation={source:'fleet'|'request';id:string;driverId:string;key:string;reference:string;vehicle:string;driver:string;status:string;closed:boolean;lastMessage:string;lastAt:string;unread:boolean};
export type LiveMessage={id:string;body:string;sender:'owner'|'driver';author:string;at:string;read:boolean};
export type LiveMessageList={version:1;role:'owner'|'driver';driverId:string;conversations:LiveConversation[]};
export type LiveMessageThread={version:1;role:'owner'|'driver';driverId:string;conversation:LiveConversation;messages:LiveMessage[];limited:boolean};
export type LiveMessageAction={action:'send';body:string;nonce:string}|{action:'read';seenAt:string};
export class LiveMessageError extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.code=code;this.name='HaulDirectLiveMessageError';}
}
const invalidMessage=():never=>{throw new LiveMessageError('invalid_messages');};
const messageScope=(a:LiveConversation)=>a.key+':'+a.driverId;
const dateString=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const noncePattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function messageIdentity(body:Json,expected:string){
  const role=expected==='owner'?'owner':'driver';
  if(!phase3Id(expected)||body.version!==1||body.driverId!==expected||body.role!==role)throw new ConnectionError('identity-mismatch');
  return {version:1 as const,role:role as 'owner'|'driver',driverId:expected};
}
function messageConversation(raw:unknown,expected:string):LiveConversation{
  const a=asObject(raw);
  if(!a||(a.source!=='fleet'&&a.source!=='request')||!phase3Id(a.id)||!phase3Id(a.driverId)||a.driverId==='owner'||
     (expected!=='owner'&&a.driverId!==expected)||a.key!==a.source+':'+a.id||
     !requiredText(a.reference,128)||!bounded(a.vehicle,500)||!requiredText(a.driver,320)||
     !requiredText(a.status,40)||!(a.source==='fleet'?['booked','en_route','in_transit','delivered']:['confirmed','picked_up','in_transit','delivered']).includes(a.status)||
     a.closed!==(a.status==='delivered')||typeof a.unread!=='boolean'||!bounded(a.lastMessage,2000)||
     !(a.lastAt===''||dateString(a.lastAt)))return invalidMessage();
  return {source:a.source,id:a.id,driverId:a.driverId,key:a.key,reference:a.reference,vehicle:a.vehicle,driver:a.driver,status:a.status,closed:a.closed,lastMessage:a.lastMessage,lastAt:a.lastAt,unread:a.unread};
}
export function decodeLiveMessageList(raw:unknown,expected:string):LiveMessageList{
  const b=asObject(raw);if(!b||!Array.isArray(b.conversations)||b.conversations.length>2000)return invalidMessage();
  const actor=messageIdentity(b,expected),seen=new Set<string>();
  const conversations=b.conversations.map(row=>{const a=messageConversation(row,expected);if(seen.has(a.key))return invalidMessage();seen.add(a.key);return a;});
  return {...actor,conversations};
}
export function decodeLiveMessageThread(raw:unknown,expected:string,assignment:LiveConversation):LiveMessageThread{
  const b=asObject(raw);if(!b||!Array.isArray(b.messages)||b.messages.length>1000||typeof b.limited!=='boolean')return invalidMessage();
  const actor=messageIdentity(b,expected),conversation=messageConversation(b.conversation,expected);
  if(messageScope(conversation)!==messageScope(assignment))throw new LiveMessageError('stale_assignment');
  const seen=new Set<string>();
  const messages=b.messages.map(raw=>{
    const m=asObject(raw);
    if(!m||!phase3Id(m.id)||seen.has(m.id)||!requiredText(m.body,2000)||(m.sender!=='owner'&&m.sender!=='driver')||
       !requiredText(m.author,320)||!dateString(m.at)||typeof m.read!=='boolean')return invalidMessage();
    seen.add(m.id);return {id:m.id,body:m.body,sender:m.sender as 'owner'|'driver',author:m.author,at:m.at,read:m.read};
  });
  return {...actor,conversation,messages,limited:b.limited};
}
const messagesPath='/api/fleet/messages';
function threadPath(a:LiveConversation){return messagesPath+'?source='+a.source+'&id='+encodeURIComponent(a.id)+'&expectedDriverId='+encodeURIComponent(a.driverId);}
async function messageRequest(input:LiveFleetInput,request:Requester,path:string,body?:Record<string,unknown>){
  if(input.signal?.aborted)throw new ConnectionError('backend-offline');
  const url=fleetOrigin+path;let response:Response;
  try{response=await requestNoStore(request,url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+input.identity.token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:input.signal,redirect:'error',credentials:'omit'});}catch{throw new ConnectionError('backend-offline');}
  if(response.redirected||(response.url&&response.url!==url))throw new ConnectionError('wrong-backend');
  if(response.status===401)throw new ConnectionError('session-expired');
  if(response.status===403||response.status===409)throw new LiveMessageError('stale_assignment');
  if(!response.ok)throw new LiveMessageError('message_unavailable');
  let data:unknown;try{data=await response.json();}catch{return invalidMessage();}
  return data;
}
export const liveMessageClient={
  async list(input:LiveFleetInput,request:Requester=fetch){
    await checkLiveFleetConfig(input,request);
    return decodeLiveMessageList(await messageRequest(input,request,messagesPath),input.expectedDriverId);
  },
  async thread(input:LiveFleetInput,assignment:LiveConversation,request:Requester=fetch){
    await checkLiveFleetConfig(input,request);
    const a=messageConversation(assignment,input.expectedDriverId);
    return decodeLiveMessageThread(await messageRequest(input,request,threadPath(a)),input.expectedDriverId,a);
  },
  async mutate(input:LiveFleetInput,assignment:LiveConversation,action:LiveMessageAction,request:Requester=fetch){
    await checkLiveFleetConfig(input,request);
    const a=messageConversation(assignment,input.expectedDriverId);
    const fresh=decodeLiveMessageThread(await messageRequest(input,request,threadPath(a)),input.expectedDriverId,a);
    let payload:Record<string,unknown>;
    if(action.action==='send'){
      if(fresh.conversation.closed||!requiredText(action.body.trim(),2000)||!noncePattern.test(action.nonce))throw new LiveMessageError('message_locked');
      payload={action:'send',body:action.body.trim(),nonce:action.nonce};
    }else{
      if(!dateString(action.seenAt)||!fresh.messages.some(m=>m.at===action.seenAt))throw new LiveMessageError('stale_assignment');
      payload={action:'read',seenAt:action.seenAt};
    }
    const ack=asObject(await messageRequest(input,request,messagesPath,{...payload,source:a.source,id:a.id,expectedDriverId:a.driverId}));
    if(!ack||ack.ok!==true||(action.action==='send'&&!(typeof ack.messageId==='string'&&/^[a-f0-9]{64}$/.test(ack.messageId))))throw new LiveMessageError('message_unconfirmed');
    const next=decodeLiveMessageThread(await messageRequest(input,request,threadPath(a)),input.expectedDriverId,a);
    if(action.action==='send'&&!next.messages.some(m=>m.id===ack.messageId&&m.sender===next.role&&m.body===action.body.trim()))throw new LiveMessageError('message_unconfirmed');
    return next;
  }
};


// Live tracking: the field app writes only the HaulDirect liveTracking API.
export type LiveTrackingRow={source:'fleet'|'request';id:string;key:string;assignmentId:string;reference:string;vehicle:string;status:string;sharing:boolean;leaseExpiresAt:number};
export type LiveGpsPoint={lat:number;lng:number;timestampMs:number;speedMph?:number;headingDegrees?:number};
export type LiveGpsAction={action:'start'|'stop'}|({action:'location'}&LiveGpsPoint);
export type LiveGpsReceipt={version:1;ok:true;action:'start'|'stop'|'location';session:string;source:'fleet'|'request';id:string;assignmentId:string;applied:boolean;expiresAt:number;timestampMs:number|null};
export class LiveGpsError extends Error{
  readonly code:string;
  constructor(code:string){super(code);this.code=code;this.name='HaulDirectLiveGpsError';}
}
const gpsPath='/api/fleet/tracking';
const gpsActor=(source:'fleet'|'request',input:LiveFleetInput)=>input.expectedDriverId==='owner'?(source==='fleet'?'owner':'owner:'+normalizeEmail(input.identity.email)):input.expectedDriverId;
const gpsStage=(source:'fleet'|'request',status:unknown)=>source==='fleet'?status==='en_route'||status==='in_transit':status==='confirmed'||status==='picked_up'||status==='in_transit';
export function validLiveGpsPoint(point:unknown,now=Date.now()):point is LiveGpsPoint{
  const p=asObject(point);
  return !!p&&p5Number(p.lat,-90,90)&&p5Number(p.lng,-180,180)&&!(p.lat===0&&p.lng===0)&&p5Number(p.timestampMs,now-120000,now+60000)&&
    (p.speedMph===undefined||p5Number(p.speedMph,0,200))&&(p.headingDegrees===undefined||p5Number(p.headingDegrees,0,359.999999));
}
function checkedGpsRow(raw:unknown,input:LiveFleetInput,allowStopped=false):LiveTrackingRow{
  const r=asObject(raw);
  if(!r||(r.source!=='fleet'&&r.source!=='request')||!phase3Id(r.id)||r.key!==r.source+':'+r.id||
     r.assignmentId!==gpsActor(r.source,input)||!requiredText(r.reference,128)||!bounded(r.vehicle,500)||
     !requiredText(r.status,40)||(!allowStopped&&!gpsStage(r.source,r.status))||typeof r.sharing!=='boolean'||
     !p5Number(r.leaseExpiresAt,0,Number.MAX_SAFE_INTEGER))throw new LiveGpsError('invalid_tracking');
  return {source:r.source,id:r.id,key:r.key,assignmentId:r.assignmentId,reference:r.reference,vehicle:r.vehicle,status:r.status,sharing:r.sharing,leaseExpiresAt:r.leaseExpiresAt};
}
export function decodeLiveTracking(raw:unknown,input:LiveFleetInput):LiveTrackingRow[]{
  assertHaulDirectIdentity(input.identity);
  const body=asObject(raw),role=input.expectedDriverId==='owner'?'owner':'driver';
  if(!body||body.version!==1||body.role!==role||body.driverId!==input.expectedDriverId||!Array.isArray(body.rows)||body.rows.length>2000)throw new ConnectionError('identity-mismatch');
  const seen=new Set<string>(),out:LiveTrackingRow[]=[];
  for(const value of body.rows){
    const r=asObject(value);
    if(!r||(r.source!=='fleet'&&r.source!=='request')||!phase3Id(r.id)||r.key!==r.source+':'+r.id||seen.has(r.key)||typeof r.canShare!=='boolean')throw new LiveGpsError('invalid_tracking');
    seen.add(r.key);
    if(role==='driver'&&r.assignmentId!==input.expectedDriverId)throw new ConnectionError('identity-mismatch');
    if(r.canShare)out.push(checkedGpsRow(r,input));
  }
  return out;
}
export const liveTrackingClient={
  async list(input:LiveFleetInput,request:Requester=fetch){
    await checkLiveFleetConfig(input,request);
    if(input.signal?.aborted)throw new ConnectionError('backend-offline');
    return decodeLiveTracking(await requestJson(request,fleetOrigin,gpsPath,input.identity.token,input.signal),input);
  },
  async command(input:LiveFleetInput,row:LiveTrackingRow,session:string,action:LiveGpsAction,request:Requester=fetch):Promise<LiveGpsReceipt>{
    assertHaulDirectIdentity(input.identity);
    const r=checkedGpsRow(row,input,action.action==='stop');
    if(!noncePattern.test(session)||(action.action!=='start'&&action.action!=='stop'&&action.action!=='location')||
       (action.action==='location'&&!validLiveGpsPoint(action)))throw new LiveGpsError('invalid_tracking');
    await checkLiveFleetConfig(input,request);
    if(input.signal?.aborted)throw new ConnectionError('backend-offline');
    const payload={source:r.source,id:r.id,session,action:action.action,...(action.action==='location'?{lat:action.lat,lng:action.lng,timestampMs:action.timestampMs,speedMph:action.speedMph,headingDegrees:action.headingDegrees}:{})};
    const url=fleetOrigin+gpsPath;let res:Response;
    try{res=await request(url,{method:'POST',headers:{Authorization:'Bearer '+input.identity.token,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(payload),signal:input.signal,credentials:'omit',redirect:'error',cache:'no-store'});}catch{throw new ConnectionError('backend-offline');}
    if(res.redirected||(res.url&&res.url!==url))throw new ConnectionError('wrong-backend');
    if(res.status===401)throw new ConnectionError('session-expired');
    if(res.status===403||res.status===409)throw new LiveGpsError('tracking_session_ended');
    if(!res.ok)throw new LiveGpsError('tracking_unavailable');
    const a=asObject(await res.json());
    if(!a||a.version!==1||a.ok!==true||a.action!==action.action||a.session!==session||a.source!==r.source||a.id!==r.id||a.assignmentId!==r.assignmentId||
       typeof a.applied!=='boolean'||!p5Number(a.expiresAt,0,Number.MAX_SAFE_INTEGER)||!(a.timestampMs===null||p5Number(a.timestampMs,1,Number.MAX_SAFE_INTEGER)))throw new LiveGpsError('tracking_unconfirmed');
    if(action.action==='start'&&(!a.applied||a.expiresAt<=0))throw new LiveGpsError('tracking_unconfirmed');
    if(action.action==='location'&&(!a.applied||a.timestampMs!==action.timestampMs||a.expiresAt<=0))throw new LiveGpsError('tracking_unconfirmed');
    if(action.action==='stop'&&a.expiresAt!==0)throw new LiveGpsError('tracking_unconfirmed');
    return {version:1,ok:true,action:action.action,session,source:r.source,id:r.id,assignmentId:r.assignmentId,applied:a.applied,expiresAt:a.expiresAt,timestampMs:a.timestampMs};
  }
};
