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
