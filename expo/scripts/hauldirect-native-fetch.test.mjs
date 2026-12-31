// Run from expo after dependency installation with Node 22.18+ or 24+.
// The network is synthetic. URL construction uses React Native's real dependency.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  HAULDIRECT_FIREBASE_CONFIG as firebase,
  FIELD_API_VERSION, verifyLiveFleetIdentity, liveFleet,
} from '../hauldirect/connection.ts';

const require = createRequire(import.meta.url);
const fromRN = createRequire(require.resolve('react-native/package.json'));
const { Request: NativeRequest } = fromRN('whatwg-fetch');

const origin = 'https://rork-hauldirect.vercel.app';
const email = 'driver@example.invalid';
const identity = {
  uid: 'fixture', email, token: 'synthetic-only',
  claims: { sub: 'fixture', email, aud: firebase.projectId,
    iss: 'https://securetoken.google.com/' + firebase.projectId },
};
const driver = { id: 'd1', active: true, name: 'Ordinary Driver', email };
const routes = {
  '/api/config': [200, { mode: 'live', fieldApiVersion: FIELD_API_VERSION, firebase }],
  '/api/operator/me': [403, { ok: false }],
  '/api/driver/me': [200, { ok: true, driver, email }],
  '/api/fleet': [200, { me: { role: 'driver', driverId: driver.id, name: driver.name }, loads: [] }],
};

test('React Native GET preserves the pinned URL through active driver sign-in and fleet', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { product: 'ReactNative' } });
  const sent = [];
  let forceFinalURL;
  const request = async (url, init) => {
    const native = new NativeRequest(url, init);
    const { pathname } = new URL(url);
    sent.push({ url, native, init });
    const [status, body] = routes[pathname];
    const response = new Response(JSON.stringify(body), { status });
    Object.defineProperty(response, 'url', { value: forceFinalURL ?? native.url });
    return response;
  };
  const verified = await verifyLiveFleetIdentity({ identity }, request);
  assert.equal(verified.id, driver.id);
  const fleet = await liveFleet({ identity, expectedDriverId: verified.id }, undefined, request);
  assert.equal(fleet.driver.id, driver.id);
  assert.deepEqual(sent.map(s => s.native.url), [
    '/api/config', '/api/operator/me', '/api/driver/me', '/api/config', '/api/fleet',
  ].map(path => origin + path));
  for (const { url, native, init } of sent) {
    assert.equal(native.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.match(native.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(native.headers.get('authorization'), url === origin + '/api/config' ? null : 'Bearer ' + identity.token);
  }
  for (forceFinalURL of [origin + '/api/config?unexpected=1', origin + '/api/config?_=123', 'https://example.invalid/api/config']) {
    sent.length = 0;
    await assert.rejects(verifyLiveFleetIdentity({ identity }, request), { code: 'wrong-backend' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].native.headers.get('authorization'), null);
  }
});

