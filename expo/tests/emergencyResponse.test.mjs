// Run with: node --experimental-strip-types --test tests/emergencyResponse.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectResponse, mergeResponseTimeline, unreadIncoming, RESPONSE_STEPS, embeddedEmergencyThread } from '../utils/emergencyResponse.ts';
test('all seven HQ transitions, using recorded workflow', () => {
  for (let i = 0; i < RESPONSE_STEPS.length; i++) {
    const completedSteps = RESPONSE_STEPS.slice(0, i + 1).map(s => s.id);
    const actual = projectResponse({ status: i === 0 ? 'new' : RESPONSE_STEPS[i].id, responseWorkflow: { completedSteps } });
    assert.deepEqual(actual.completed, completedSteps);
    assert.equal(actual.progress, Math.round((i + 1) / 7 * 100));
  }
});
test('no false acknowledgment or welfare/ETA from ambiguous legacy values', () => {
  for (const status of ['open','new','coordinating','payment_pending','authorization_pending','unknown']) assert.equal(projectResponse({ status }).acknowledged, false);
  assert.equal(projectResponse({ status: 'on_scene' }).completed.includes('driver_safe'), false);
  assert.equal(projectResponse(null).progress, 0);
  assert.equal(projectResponse({ status: 'assigned', assignedCoordinatorName: 'Test mechanic' }).provider.etaMinutes, undefined);
});
test('HQ mechanic and actual vendor details', () => {
  assert.deepEqual(projectResponse({ status: 'assigned', assignedCoordinatorName: 'Test mechanic' }).provider, { name: undefined, responder: 'Test mechanic', type: undefined, phone: undefined, etaMinutes: undefined });
  assert.deepEqual(projectResponse({ vendor: { name: 'Test provider', phone: '5550100', etaMinutes: 15 }, assignedCoordinatorName: 'Test mechanic' }).provider, { name: 'Test provider', responder: 'Test mechanic', type: undefined, phone: '5550100', etaMinutes: 15 });
});
test('inline HQ timeline is merged with legacy evidence and deduplicated', () => {
  const legacy = [{ id: 'a', label: 'Driver evidence', kind: 'photo', createdAt: 2 }, { id: 'b', label: 'Old', kind: 'update' }];
  const actual = mergeResponseTimeline([{ id: 'b', label: 'Coordinator assigned', source: 'hq', at: 3 }, null, { id: 'bad' }], legacy);
  assert.equal(actual.length, 2);
  assert.equal(actual[0].label, 'Driver evidence');
  assert.deepEqual(actual[1], { id: 'b', label: 'Coordinator assigned', kind: 'response_update', actor: 'hq', createdAt: 3, detail: undefined });
});
test('real unread messages only; own, old, invalid and duplicate messages excluded', () => {
  const messages = [{ id:'old', senderId:'hq', createdAt:5 }, { id:'own', senderId:'driver', createdAt:20 }, { id:'new', senderId:'hq', createdAt:11, clientMessageId:'same' }, { id:'copy', senderId:'hq', sentAt:11, clientMessageId:'same' }, { id:'newer', senderId:'hq', timestamp:{seconds:1} }, { id:'invalid', createdAt:12 }];
  assert.deepEqual(unreadIncoming(messages,'driver',10), [{id:'newer',at:1000},{id:'same',at:11}]);
  assert.deepEqual(unreadIncoming(messages,'driver',1000), []);
});

test('automatic chat connects only to confirmed active incident, not route ID alone', () => {
  const real = { id: 'case-a', conversationId: 'emergency-case-a' };
  assert.equal(embeddedEmergencyThread(null, real), undefined);
  assert.equal(embeddedEmergencyThread('case-a', null), undefined);
  assert.equal(embeddedEmergencyThread('case-b', real), undefined);
  assert.equal(embeddedEmergencyThread('case-a', real, undefined, true), undefined);
  assert.equal(embeddedEmergencyThread('case-a', real), 'emergency-case-a');
});
test('automatic chat uses authoritative thread or verified matching legacy emergency thread', () => {
  const legacy = { id: 'case-a' };
  const matching = { id: 'emergency-case-a', sosId: 'case-a', type: 'emergency' };
  assert.equal(embeddedEmergencyThread('case-a', legacy), undefined);
  assert.equal(embeddedEmergencyThread('case-a', legacy, matching), 'emergency-case-a');
  assert.equal(embeddedEmergencyThread('case-a', legacy, { ...matching, id: 'emergency-case-b', sosId: 'case-b' }), undefined);
  assert.equal(embeddedEmergencyThread('case-a', legacy, { ...matching, type: 'driver_shipper' }), undefined);
  assert.equal(embeddedEmergencyThread('case-a', { ...legacy, conversationId: 'actual-thread' }, matching), 'actual-thread');
});
