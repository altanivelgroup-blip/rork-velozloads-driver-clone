import {
  approvalHolds,
  approvalPhotoTargets,
  composeSnapshot,
  decideApproval,
  downgradeApproval,
  parseStoredApproval,
  reviewDriverDocuments,
  walletDocumentFromRecord,
  type ScreeningVerdict,
  type StoredApproval,
  type WalletDocument,
} from '../expo/services/driverApproval';

const PROJECT_ID = 'veloz-os';
const PRIMARY_MODEL = 'anthropic/claude-sonnet-5';
const FALLBACK_MODEL = 'anthropic/claude-haiku-4.5';
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const FIRESTORE_ROOT = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const SYSTEM_PROMPT = [
  'You screen carrier documents for an internal driver-approval gate.',
  'You are not a government identity authority and you cannot confirm FMCSA or DMV records.',
  'Never approve a profile whose photos look blank, edited, cropped to hide data, or inconsistent with the typed fields.',
  'Self-marked Approved or Active status is not evidence.',
  'Do not repeat full license, policy, DOT, or MC numbers. Mask them to the last 4.',
  'If you cannot read a required photo, set photosReadable to false and decision to needs_review.',
].join(' ');

type Env = {
  EXPO_PUBLIC_TOOLKIT_URL?: string;
  EXPO_PUBLIC_RORK_TOOLKIT_SECRET_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
};

type ServiceAccount = {
  client_email: string;
  private_key: string;
  project_id?: string;
};

type FsValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  mapValue?: { fields?: Record<string, FsValue> };
  arrayValue?: { values?: FsValue[] };
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Firebase-Token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;
let adminCache: { token: string; expiresAt: number } | null = null;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders });
}

function pemToBytes(pem: string): Uint8Array {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readDerLength(bytes: Uint8Array, offset: number): { length: number; next: number } {
  const first = bytes[offset];
  if (first === undefined) throw new Error('invalid-cert');
  if ((first & 0x80) === 0) return { length: first, next: offset + 1 };
  const count = first & 0x7f;
  if (count === 0 || count > 4) throw new Error('invalid-cert');
  let length = 0;
  for (let i = 0; i < count; i += 1) length = (length << 8) | (bytes[offset + 1 + i] ?? 0);
  return { length, next: offset + 1 + count };
}

function headerSize(bytes: Uint8Array, offset: number): number {
  return readDerLength(bytes, offset + 1).next - offset;
}

function derEnd(bytes: Uint8Array, offset: number): number {
  const { length, next } = readDerLength(bytes, offset + 1);
  return next + length;
}

function spkiFromCertificate(cert: Uint8Array): Uint8Array {
  if (cert[0] !== 0x30) throw new Error('invalid-cert');
  const tbsStart = headerSize(cert, 0);
  if (cert[tbsStart] !== 0x30) throw new Error('invalid-cert');
  let cursor = tbsStart + headerSize(cert, tbsStart);
  const tbsEnd = derEnd(cert, tbsStart);
  if ((cert[cursor] & 0xe0) === 0xa0) cursor = derEnd(cert, cursor);
  for (let i = 0; i < 5; i += 1) cursor = derEnd(cert, cursor);
  if (cert[cursor] !== 0x30 || derEnd(cert, cursor) > tbsEnd) throw new Error('invalid-cert');
  return cert.slice(cursor, derEnd(cert, cursor));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson<T>(segment: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment))) as T;
}

async function firebaseCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) return certCache.certs;
  const response = await fetch(CERTS_URL);
  if (!response.ok) throw new Error('cert-unavailable');
  const certs = await response.json() as Record<string, string>;
  certCache = { certs, expiresAt: now + 60 * 60 * 1000 };
  return certs;
}

async function verifyFirebaseToken(token: string): Promise<{ uid: string }> {
  const [headerPart, payloadPart, signaturePart] = token.split('.');
  if (!headerPart || !payloadPart || !signaturePart) throw new Error('invalid-token');
  const header = decodeJson<{ alg?: string; kid?: string }>(headerPart);
  const payload = decodeJson<{ aud?: string | string[]; iss?: string; exp?: number; iat?: number; sub?: string; auth_time?: number }>(payloadPart);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('invalid-token');
  const cert = (await firebaseCerts())[header.kid];
  if (!cert) throw new Error('invalid-token');
  const key = await crypto.subtle.importKey(
    'spki',
    spkiFromCertificate(pemToBytes(cert)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  const now = Math.floor(Date.now() / 1000);
  const audienceOk = payload.aud === PROJECT_ID || (Array.isArray(payload.aud) && payload.aud.includes(PROJECT_ID));
  if (!valid || !audienceOk || payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) throw new Error('invalid-token');
  if (typeof payload.exp !== 'number' || payload.exp <= now) throw new Error('invalid-token');
  if (typeof payload.iat !== 'number' || payload.iat > now + 300) throw new Error('invalid-token');
  if (typeof payload.auth_time === 'number' && payload.auth_time > now + 300) throw new Error('invalid-token');
  if (typeof payload.sub !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(payload.sub)) throw new Error('invalid-token');
  return { uid: payload.sub };
}

function serviceAccount(env: Env): ServiceAccount | null {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return null;
  try {
    const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    if (parsed.project_id && parsed.project_id !== PROJECT_ID) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key, project_id: parsed.project_id };
  } catch {
    return null;
  }
}

async function signServiceJwt(account: ServiceAccount): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToBytes(account.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const now = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: account.client_email,
    sub: account.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/datastore',
  })));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

async function adminToken(account: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (adminCache && adminCache.expiresAt > now) return adminCache.token;
  const assertion = await signServiceJwt(account);
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) throw new Error('admin-auth');
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('admin-auth');
  adminCache = { token: body.access_token, expiresAt: now + ((body.expires_in ?? 3600) - 60) * 1000 };
  return body.access_token;
}

function decodeFs(value: FsValue | undefined): unknown {
  if (!value) return undefined;
  if (value.stringValue !== undefined) return value.stringValue;
  if ('nullValue' in value) return null;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.timestampValue) return value.timestampValue;
  if (value.mapValue) {
    const out: Record<string, unknown> = {};
    Object.entries(value.mapValue.fields ?? {}).forEach(([key, child]) => { out[key] = decodeFs(child); });
    return out;
  }
  if (value.arrayValue) return (value.arrayValue.values ?? []).map((item) => decodeFs(item));
  return undefined;
}

function walletFromFields(id: string, fields: Record<string, FsValue> | undefined): WalletDocument {
  const data: Record<string, unknown> = {};
  Object.entries(fields ?? {}).forEach(([key, value]) => {
    if (value.stringValue !== undefined) data[key] = value.stringValue;
    else if (key === 'attachment' && value.mapValue?.fields?.url?.stringValue) {
      data.attachment = { url: value.mapValue.fields.url.stringValue };
    }
  });
  return walletDocumentFromRecord(id, data);
}

async function loadWallet(uid: string, token: string): Promise<{ documents: WalletDocument[]; displayName?: string; stored: StoredApproval | null }> {
  const headers = { Authorization: `Bearer ${token}` };
  const driverResponse = await fetch(`${FIRESTORE_ROOT}/drivers/${uid}`, { headers });
  if (driverResponse.status === 404) throw Object.assign(new Error('missing-driver'), { status: 404 });
  if (!driverResponse.ok) throw Object.assign(new Error('wallet-read'), { status: driverResponse.status });
  const driver = await driverResponse.json() as { fields?: Record<string, FsValue> };
  const displayName = driver.fields?.displayName?.stringValue;
  const stored = parseStoredApproval(decodeFs(driver.fields?.documentApproval));
  const documents: WalletDocument[] = [];
  let pageToken = '';
  do {
    const url = new URL(`${FIRESTORE_ROOT}/drivers/${uid}/documents`);
    url.searchParams.set('pageSize', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const response = await fetch(url, { headers });
    if (!response.ok) throw Object.assign(new Error('wallet-read'), { status: response.status });
    const body = await response.json() as { documents?: Array<{ name?: string; fields?: Record<string, FsValue> }>; nextPageToken?: string };
    (body.documents ?? []).forEach((item) => {
      const id = item.name?.split('/').pop();
      if (id) documents.push(walletFromFields(id, item.fields));
    });
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return { documents, displayName, stored };
}

function fsString(value: string): FsValue {
  return { stringValue: value };
}

function encodeApproval(record: StoredApproval): FsValue {
  return {
    mapValue: {
      fields: {
        status: fsString(record.status),
        score: Number.isInteger(record.score) ? { integerValue: String(record.score) } : { doubleValue: record.score },
        summary: fsString(record.summary),
        fingerprint: fsString(record.fingerprint),
        reviewedAt: fsString(record.reviewedAt),
        model: record.model ? fsString(record.model) : { nullValue: null },
        photosInspected: { arrayValue: { values: record.photosInspected.map((item) => fsString(item)) } },
        findings: {
          arrayValue: {
            values: record.findings.map((finding) => ({
              mapValue: {
                fields: {
                  severity: fsString(finding.severity),
                  code: fsString(finding.code),
                  message: fsString(finding.message),
                },
              },
            })),
          },
        },
      },
    },
  };
}

async function saveApproval(uid: string, record: StoredApproval, token: string): Promise<void> {
  const url = new URL(`${FIRESTORE_ROOT}/drivers/${uid}`);
  url.searchParams.append('updateMask.fieldPaths', 'documentApproval');
  url.searchParams.append('updateMask.fieldPaths', 'updatedAt');
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        documentApproval: encodeApproval(record),
        updatedAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });
  if (!response.ok) throw Object.assign(new Error('approval-not-persisted'), { status: response.status });
}

function dossier(documents: WalletDocument[], language: 'en' | 'es'): string {
  const lines = documents.map((item) => {
    const fields = Object.entries(item.fields)
      .filter(([key]) => key !== 'notes')
      .map(([key, value]) => `${key}: ${value}`)
      .join('; ');
    return `${item.docType} photo=${item.photoUrl ? 'yes' : 'no'} ${fields}`;
  });
  const languageLine = language === 'es'
    ? 'Write every finding and the summary in Spanish.'
    : 'Write every finding and the summary in English.';
  return [languageLine, 'Typed wallet fields follow. Compare them to the attached photos.', ...lines].join('\n');
}

function verdictFromText(text: string): ScreeningVerdict | null {
  const cleaned = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const data = parsed as Record<string, unknown>;
  if (data.decision !== 'approve' && data.decision !== 'needs_review' && data.decision !== 'reject') return null;
  if (typeof data.photosReadable !== 'boolean' || typeof data.suspicious !== 'boolean') return null;
  const findings = Array.isArray(data.findings)
    ? data.findings.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const finding = item as Record<string, unknown>;
      if ((finding.severity !== 'block' && finding.severity !== 'review' && finding.severity !== 'info') || typeof finding.message !== 'string') return [];
      return [{ severity: finding.severity, message: finding.message }];
    }).slice(0, 6)
    : [];
  return { decision: data.decision, photosReadable: data.photosReadable, suspicious: data.suspicious, findings };
}

async function screenPhotos(
  env: Env,
  documents: WalletDocument[],
  photos: Array<{ id: string; label: string; url: string }>,
  language: 'en' | 'es',
): Promise<{ verdict: ScreeningVerdict; model: string }> {
  const base = env.EXPO_PUBLIC_TOOLKIT_URL;
  const apiKey = env.EXPO_PUBLIC_RORK_TOOLKIT_SECRET_KEY;
  if (!base || !apiKey) throw Object.assign(new Error('ai-unavailable'), { status: 401 });
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: dossier(documents, language) }];
  photos.forEach((photo) => {
    content.push({ type: 'text', text: `Photo of ${photo.label}` });
    content.push({ type: 'image_url', image_url: { url: photo.url } });
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50_000);
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}/v2/vercel/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: PRIMARY_MODEL,
        temperature: 0,
        max_tokens: 900,
        providerOptions: { gateway: { models: [FALLBACK_MODEL] } },
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'driver_document_screen',
            strict: true,
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['decision', 'photosReadable', 'suspicious', 'summary', 'findings'],
              properties: {
                decision: { type: 'string', enum: ['approve', 'needs_review', 'reject'] },
                photosReadable: { type: 'boolean' },
                suspicious: { type: 'boolean' },
                summary: { type: 'string' },
                findings: {
                  type: 'array',
                  maxItems: 6,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['severity', 'message'],
                    properties: {
                      severity: { type: 'string', enum: ['block', 'review', 'info'] },
                      message: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content },
        ],
      }),
    });
    if (!response.ok) throw Object.assign(new Error('ai-failed'), { status: response.status });
    const body = await response.json() as { model?: string; choices?: Array<{ message?: { content?: unknown } }> };
    const raw = body.choices?.[0]?.message?.content;
    const text = typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? raw.flatMap((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? [part.text] : [])).join('')
        : '';
    const verdict = verdictFromText(text);
    if (!verdict) throw new Error('ai-invalid');
    const model = typeof body.model === 'string' ? body.model : PRIMARY_MODEL;
    console.log('[approval-agent] served model', model);
    return { verdict, model };
  } finally {
    clearTimeout(timer);
  }
}

async function readablePhotos(documents: WalletDocument[]): Promise<Array<{ id: string; label: string; url: string }>> {
  const targets = approvalPhotoTargets(documents);
  const prepared = await Promise.all(targets.map(async (target) => {
    try {
      const response = await fetch(target.url, { method: 'GET' });
      const type = response.headers.get('content-type') ?? '';
      if (!response.ok || type.startsWith('text/') || type.includes('json')) return null;
      await response.arrayBuffer();
      return target;
    } catch {
      return null;
    }
  }));
  return prepared.flatMap((photo) => (photo ? [photo] : []));
}

function failureSummary(status: number | undefined): string {
  if (status === 401) return 'AI features are currently unavailable. Please restart the app.';
  if (status === 402) return 'AI features are temporarily unavailable. Please try again later.';
  if (status === 413) return 'Document photos are too large. Try a smaller photo.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  return 'The approval agent could not finish. Nothing was approved.';
}

/** Verify the Firebase token, screen that driver's saved documents, and persist the result. */
export async function handleDriverApproval(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  const token = request.headers.get('X-Firebase-Token') ?? request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  let uid: string;
  try {
    uid = (await verifyFirebaseToken(token)).uid;
  } catch {
    return json({ error: 'unauthenticated' }, 401);
  }
  const account = serviceAccount(env);
  if (!account) return json({ error: 'approval-not-persisted' }, 503);

  let body: { language?: unknown; mode?: unknown } = {};
  try {
    body = await request.json() as { language?: unknown; mode?: unknown };
  } catch {
    body = {};
  }
  const language = body.language === 'es' ? 'es' : 'en';
  const mode = body.mode === 'reconcile' ? 'reconcile' : 'run';

  let loaded: Awaited<ReturnType<typeof loadWallet>>;
  try {
    loaded = await loadWallet(uid, token);
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 502;
    console.log('[approval-agent] wallet read failed', status);
    return json({ error: 'wallet-read' }, status === 404 ? 404 : 502);
  }

  const local = reviewDriverDocuments({ displayName: loaded.displayName, documents: loaded.documents });
  let record: StoredApproval;
  if (mode === 'reconcile') {
    if (!(loaded.stored?.status === 'approved' && !approvalHolds(local, loaded.stored))) {
      return json({ documentApproval: loaded.stored, snapshot: composeSnapshot(local, loaded.stored) });
    }
    record = downgradeApproval(local);
  } else if (local.status !== 'approved') {
    record = downgradeApproval(local);
  } else {
    try {
      const photos = await readablePhotos(loaded.documents);
      const reviewed = photos.length > 0 ? await screenPhotos(env, loaded.documents, photos, language) : null;
      record = decideApproval(local, reviewed?.verdict ?? null, photos.map((photo) => photo.id), reviewed === null, reviewed?.model ?? null);
    } catch (error) {
      const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
      console.log('[approval-agent] review failed', status ?? 'unknown');
      record = decideApproval(local, null, [], true, null, failureSummary(status));
    }
  }

  if (record.status === 'approved' && local.status !== 'approved') record = downgradeApproval(local);
  try {
    await saveApproval(uid, record, await adminToken(account));
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 503;
    console.log('[approval-agent] persist failed', status);
    return json({ error: 'approval-not-persisted' }, 503);
  }
  return json({ documentApproval: record, snapshot: composeSnapshot(local, record) });
}
