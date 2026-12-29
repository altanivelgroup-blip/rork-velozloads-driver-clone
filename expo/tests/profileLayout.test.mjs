import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getProfileLayout } from '../utils/profileLayout.ts';

test('normal phones reserve room for the identity and wrap compliance cards', () => {
  for (const width of [320, 360, 390, 430, 599]) assert.equal(getProfileLayout(width, 1), 'compact');
});
test('narrow phones and increased system font size stack identity and compliance', () => {
  assert.equal(getProfileLayout(280, 1), 'stacked');
  assert.equal(getProfileLayout(360, 1.3), 'stacked');
  assert.equal(getProfileLayout(430, 1.5), 'stacked');
});
test('normal tablets and desktop retain the original horizontal layout', () => {
  for (const width of [600, 768, 1024, 1440]) assert.equal(getProfileLayout(width, 1), 'wide');
});
test('increased text size can also trigger the readable tablet layout', () => {
  assert.equal(getProfileLayout(768, 1.5), 'compact');
  assert.equal(getProfileLayout(768, 1.25), 'wide');
});
test('reducing text size cannot make a narrow phone use the wide layout', () => {
  assert.equal(getProfileLayout(430, 0.8), 'compact');
});
const profile = readFileSync(new URL('../app/(tabs)/profile.tsx', import.meta.url), 'utf8');
const onboarding = readFileSync(new URL('../components/DocumentOnboardingCard.tsx', import.meta.url), 'utf8');
test('profile keeps inline approval status and hides only the duplicate wide-layout badge', () => {
  assert.match(profile, /<Text style=.*color: approvalColor.*>\{t\(approvalLabel\)\}<\/Text>/);
  assert.match(profile, /\{!compact \? <Pill label=\{t\(approvalLabel\)\}/);
  assert.match(profile, /stacked \? profileStyles.stackedIdentity : profileStyles.identity/);
  assert.match(profile, /numberOfLines=\{layout === 'wide' \? 1 : undefined\}/);
});
test('document progress uses a separate line on compact screens without changing calculations', () => {
  assert.match(onboarding, /flexDirection: wide \? 'row' : 'column'/);
  assert.match(onboarding, /documentChecklistProgress\(approval.snapshot\?\.checklist\)/);
  assert.match(onboarding, /\{progress.complete\}\/\{progress.total\} \(\{progress.percent\}%\)/);
});
