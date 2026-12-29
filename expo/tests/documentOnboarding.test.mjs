import test from 'node:test';
import assert from 'node:assert/strict';
import { documentOnboardingWindow, documentChecklistProgress, documentOnboardingStatus, documentReminder } from '../utils/documentOnboarding.ts';
const start = Date.UTC(2026, 11, 17);
const day = 86400000;
const timestamp = { toMillis: () => start };
const win = days => documentOnboardingWindow(timestamp, start + days * day);
test('new account starts with 14 days; Firestore timestamp and initial Date behave identically', () => {
  assert.deepEqual(win(0), { kind: 'active', daysRemaining: 14, elapsedDays: 0 });
  assert.deepEqual(documentOnboardingWindow(new Date(start), start), win(0));
  assert.equal(win(0.5).daysRemaining, 14);
});
test('remaining days never negative, deadline ends exactly on day 14', () => {
  assert.equal(win(7).daysRemaining, 7);
  assert.equal(win(12).daysRemaining, 2);
  assert.equal(win(13.99).daysRemaining, 1);
  assert.deepEqual(win(14), { kind: 'ended', daysRemaining: 0, elapsedDays: 14 });
  assert.deepEqual(win(60), win(14));
});
test('legacy, unresolved server timestamp, and malformed dates never invent a deadline', () => {
  for (const val of [undefined, null, {}, '2026-12-17', new Date(NaN), {toMillis: () => NaN}])
    assert.deepEqual(documentOnboardingWindow(val, start), {kind: 'legacy'});
});
test('device clock earlier than start cannot grant a period longer than 14 days', () => assert.deepEqual(win(-2), win(0)));
test('progress follows the real checklist and never treats missing photo or review as complete', () => {
  assert.deepEqual(documentChecklistProgress([{state:'pass'},{state:'pass'},{state:'missing'},{state:'review'},{state:'photo'}]), {complete:2,total:5,percent:40});
  assert.equal(documentChecklistProgress([]), null);
  assert.deepEqual(documentChecklistProgress([{state:'pass'}]), {complete:1,total:1,percent:100});
});
test('a timer never upgrades unapproved drivers or replaces actual blocked and review states', () => {
  const base={hydrated:true,running:false,error:false,isApproved:false,window:win(1)};
  assert.equal(documentOnboardingStatus({...base,status:'needs_documents'}),'Onboarding');
  assert.equal(documentOnboardingStatus({...base,status:'needs_documents',window:win(14)}),'Documents needed');
  assert.equal(documentOnboardingStatus({...base,status:'needs_documents',window:{kind:'legacy'}}),'Documents needed');
  assert.equal(documentOnboardingStatus({...base,status:'needs_review'}),'Review needed');
  assert.equal(documentOnboardingStatus({...base,status:'rejected'}),'Restricted');
  assert.equal(documentOnboardingStatus({...base,status:'pending'}),'Ready for screening');
  assert.notEqual(documentOnboardingStatus({...base,status:'approved'}),'Approved');
  assert.equal(documentOnboardingStatus({...base,status:'approved',isApproved:true}),'Approved');
  assert.equal(documentOnboardingStatus({...base,status:'approved',isApproved:true,error:true}),'Check unavailable');
  assert.equal(documentOnboardingStatus({...base,running:true}),'Checking documents…');
});
test('day 7, 12 and 14 reminders are shown in-app, with no account lock', () => {
  assert.match(documentReminder(win(7)), /halfway/);
  assert.match(documentReminder(win(12)), /almost over/);
  assert.match(documentReminder(win(14)), /remain available/);
});
