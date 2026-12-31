// Run offline with Node 22.18+ / 24+. All HTTP responses are synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HAULDIRECT_PROJECT_ID, HAULDIRECT_APP_NAME, HAULDIRECT_FIREBASE_CONFIG,
  APPROVED_API_ORIGINS, assertHaulDirectConfig, assertHaulDirectIdentity,
  resolveApiOrigin, verifyDriverProfile, selectHaulDirectApp,
} from '../hauldirect/connection.ts';

const origin = APPROVED_API_ORIGINS[0];
const identity = () => ({
  uid: 'test-driver-uid', email: 'Driver@example.invalid', token: 'synthetic-token-never-sent',
  claims: { aud: HAULDIRECT_PROJECT_ID, iss: 'https://securetoken.google.com/hauldirect-16e5a',
    sub: 'test-driver-uid', email: 'driver@example.invalid' },
});
const live = () => ({ mode: 'live', firebase: { projectId: HAULDIRECT_PROJECT_ID, authDomain: HAULDIRECT_FIREBASE_CONFIG.authDomain } });
const profile = () => ({ ok: true, email: 'driver@example.invalid', driver: {
  id: 'driver-1', name: 'Test Driver', active: true, email: 'driver@example.invalid', phone: 'not retained',
} });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const code = expected => err => err?.code === expected;
function mock(...responses) {
  const calls = [];
  return { calls, request: async (url, init) => {
    calls.push({ url, init });
    assert.ok(responses.length, 'Unexpected HTTP request');
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  } };
}
const run = (m, input = {}) => verifyDriverProfile({ apiOrigin: origin, identity: identity(), ...input }, m.request);

test('registered driver SDK config uses its own app and exact HaulDirect project', () => {
  assert.equal(HAULDIRECT_APP_NAME, 'hauldirect-driver');
  assert.equal(HAULDIRECT_FIREBASE_CONFIG.projectId, 'hauldirect-16e5a');
  assert.equal(HAULDIRECT_FIREBASE_CONFIG.appId, '1:332551265470:web:a5efb080bd278d5bded2ef');
  assert.equal(HAULDIRECT_FIREBASE_CONFIG.authDomain, 'hauldirect-16e5a.firebaseapp.com');
  assert.equal(HAULDIRECT_FIREBASE_CONFIG.storageBucket, 'hauldirect-16e5a.firebasestorage.app');
  assert.equal(HAULDIRECT_FIREBASE_CONFIG.messagingSenderId, '332551265470');
  assert.match(HAULDIRECT_FIREBASE_CONFIG.apiKey, /^AIza[A-Za-z0-9_-]{35}$/);
  assert.doesNotThrow(() => assertHaulDirectConfig({ ...HAULDIRECT_FIREBASE_CONFIG }));
});
for (const field of Object.keys(HAULDIRECT_FIREBASE_CONFIG)) {
  test('every SDK config field must match: ' + field, () => {
    assert.throws(() => assertHaulDirectConfig({ ...HAULDIRECT_FIREBASE_CONFIG, [field]: 'unexpected' }), code('firebase-config'));
  });
}
test('existing original default app is never reused', () => {
  const old = { name: '[DEFAULT]', options: { projectId: 'veloz-os' } };
  let created = 0;
  const app = selectHaulDirectApp([old], (options, name) => {
    created++; return { name, options };
  });
  assert.equal(created, 1);
  assert.equal(app.name, HAULDIRECT_APP_NAME);
  assert.equal(app.options.projectId, HAULDIRECT_PROJECT_ID);
});
test('correct named HaulDirect app is reused', () => {
  const named = { name: HAULDIRECT_APP_NAME, options: HAULDIRECT_FIREBASE_CONFIG };
  assert.equal(selectHaulDirectApp([named], () => { throw new Error('unexpected initialization'); }), named);
});
test('mismatched named app does not fall back to another app', () => {
  assert.throws(() => selectHaulDirectApp([{ name: HAULDIRECT_APP_NAME, options: { projectId: 'veloz-os' } }],
    () => { throw new Error('unexpected initialization'); }), code('firebase-config'));
});
test('SDK initializer returning a default app is rejected', () => {
  assert.throws(() => selectHaulDirectApp([], (options) => ({ name: '[DEFAULT]', options })), code('firebase-config'));
});
test('missing Firebase configuration fails closed', () => {
  assert.throws(() => assertHaulDirectConfig(null), code('firebase-config'));
});
test('a matching Firebase token passes the project and identity checks', () => {
  assert.doesNotThrow(() => assertHaulDirectIdentity(identity()));
});
for (const [field, value] of [
  ['aud', 'veloz-os'], ['iss', 'https://securetoken.google.com/veloz-os'],
  ['sub', 'another-uid'], ['email', 'other@example.invalid'],
]) {
  test('mismatched identity claim blocks token use: ' + field, async () => {
    const next = identity(); next.claims[field] = value;
    const m = mock();
    await assert.rejects(run(m, { identity: next }), code('identity-mismatch'));
    assert.equal(m.calls.length, 0);
  });
}
test('empty token is refused', () => {
  assert.throws(() => assertHaulDirectIdentity({ ...identity(), token: '' }), code('identity-mismatch'));
});
test('no configured backend means zero requests', async () => {
  const m = mock();
  await assert.rejects(run(m, { apiOrigin: undefined }), code('backend-not-configured'));
  assert.equal(m.calls.length, 0);
});
for (const value of [
  'http://rork-hauldirect.vercel.app', 'https://veloz-os.vercel.app',
  'https://rork-hauldirect.vercel.app.evil.test', 'https://evil.test/rork-hauldirect.vercel.app',
  'https://rork-hauldirect.vercel.app@evil.test', origin + '/api/fleet',
  origin + '?token=bad', origin + '#fragment',
]) {
  test('unapproved backend rejected: ' + value, async () => {
    const m = mock();
    await assert.rejects(run(m, { apiOrigin: value }), code('wrong-backend'));
    assert.equal(m.calls.length, 0);
  });
}
test('exact verified HTTPS origin and optional slash are accepted', () => {
  assert.equal(resolveApiOrigin(origin + '/'), origin);
});
test('authorized active profile has minimum data only, after unauthenticated preflight', async () => {
  const m = mock(json(live()), json(profile()));
  assert.deepEqual(await run(m), { id: 'driver-1', name: 'Test Driver' });
  assert.equal(m.calls.length, 2);
  assert.equal(m.calls[0].url, origin + '/api/config');
  assert.equal(m.calls[0].init.headers.Authorization, undefined);
  assert.equal(m.calls[1].url, origin + '/api/driver/me');
  assert.equal(m.calls[1].init.headers.Authorization, 'Bearer ' + identity().token);
  for (const { init } of m.calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
  }
});
for (const variant of [
  { mode: 'demo', firebase: null },
  { ...live(), firebase: { projectId: 'veloz-os', authDomain: 'veloz-os.firebaseapp.com' } },
  { ...live(), firebase: { projectId: HAULDIRECT_PROJECT_ID, authDomain: 'veloz-os.firebaseapp.com' } },
]) {
  test('wrong or demo backend never receives bearer token: ' + JSON.stringify(variant), async () => {
    const m = mock(json(variant));
    await assert.rejects(run(m), code('wrong-backend'));
    assert.equal(m.calls.length, 1);
    assert.equal(m.calls[0].init.headers.Authorization, undefined);
  });
}
test('redirected config is denied before sending token', async () => {
  const redirect = json(live());
  Object.defineProperty(redirect, 'redirected', { value: true });
  const m = mock(redirect);
  await assert.rejects(run(m), code('wrong-backend'));
  assert.equal(m.calls.length, 1);
});
test('altered config response URL is denied', async () => {
  const res = json(live());
  Object.defineProperty(res, 'url', { value: 'https://elsewhere.invalid/api/config' });
  const m = mock(res);
  await assert.rejects(run(m), code('wrong-backend'));
  assert.equal(m.calls.length, 1);
});
test('unreachable backend fails without using token', async () => {
  const m = mock(new Error('offline'));
  await assert.rejects(run(m), code('backend-offline'));
  assert.equal(m.calls.length, 1);
});
for (const [status, reason] of [[401, 'session-expired'], [403, 'driver-not-active'], [409, 'backend-offline']]) {
  test('profile API rejection stays locked: ' + status, async () => {
    const m = mock(json(live()), json({ error: 'Private error not exposed' }, status));
    await assert.rejects(run(m), code(reason));
  });
}
for (const variant of [
  { ...profile(), driver: { ...profile().driver, active: false } },
  { ...profile(), driver: { ...profile().driver, email: 'other@example.invalid' } },
  { ...profile(), email: 'other@example.invalid' },
  { ...profile(), driver: { ...profile().driver, id: '' } },
  { ...profile(), driver: { ...profile().driver, name: '' } },
  { ok: true, role: 'owner', loads: [] },
  { ...profile(), ok: false },
]) {
  test('invalid active-driver profile is denied: ' + JSON.stringify(variant), async () => {
    const m = mock(json(live()), json(variant));
    await assert.rejects(run(m), code('invalid-profile'));
  });
}
test('draft entrypoint excludes legacy route tree and operational providers', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.main, 'hauldirect-entry.js');
  const entry = readFileSync(new URL('../hauldirect-entry.js', import.meta.url), 'utf8');
  assert.match(entry, /import ConnectionApp from '.\/hauldirect\/ConnectionApp'/);
  assert.doesNotMatch(entry, /import .*expo-router\/entry/);
  const app = readFileSync(new URL('../hauldirect/ConnectionApp.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /\b(?:getFirebaseFirestore|getFirebaseStorage|provisionUserRole|EcosystemProvider|DriverLoadProvider|EmergencyCommandProvider|LocationTracking)\b/);
});
test('cloned iOS identity and EAS project are no longer selected', () => {
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
  assert.equal(app.ios.bundleIdentifier, 'com.altanivelgroup.hauldirect.driver');
  assert.equal(app.android.package, 'com.altanivelgroup.hauldirect.driver');
  assert.equal(app.scheme, 'hauldirect-driver');
  assert.equal(app.extra?.eas?.projectId, 'd11bb0c9-30fd-4d3e-bbc5-62eec2b7a42b');
});
test('legacy data accessors are isolated and original project is absent from Firebase service', () => {
  const src = readFileSync(new URL('../services/firebase.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /veloz-os|httpsCallable\(|getFirestore\(|getFunctions\(|getStorage\(/);
  for (const fn of ['getFirebaseFirestore', 'getFirebaseStorage', 'getFirebaseFunctions']) {
    assert.match(src, new RegExp(fn + '\\(\\): [^{]+\\{ return isolated\\(\\); \\}'));
  }
});
