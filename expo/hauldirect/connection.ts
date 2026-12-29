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

async function requestJson(request: Requester, origin: string, path: string, token?: string, signal?: AbortSignal) {
  const url = origin + path;
  let response: Response;
  try {
    response = await request(url, {
      method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal,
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
export type Phase3Evidence = { photoCount: number; signatureRecorded: boolean; complete: boolean };
export type Phase3Assignment = {
  id: string; driverId: string; reference: string; status: Phase3Status;
  shipmentKind: 'auto' | 'freight' | 'legacy'; cargo: string;
  originCity: string; originState: string; destCity: string; destState: string;
  pickupDate: string; deliveryDate: string; pickup: Phase3Evidence; delivery: Phase3Evidence;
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
  const body = await requestJson(request, origin, '/api/driver/phase3', input.identity.token, input.signal);
  return decodePhase3Snapshot(body, input.identity);
}
