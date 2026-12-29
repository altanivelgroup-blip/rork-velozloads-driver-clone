// Run with node --test tests/emergencyTextOnly.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const file = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const layout = file('../app/(tabs)/_layout.tsx');
const dashboard = file('../app/(tabs)/index.tsx');
const emergency = file('../app/emergency.tsx');
const conversation = file('../app/conversation.tsx');

test('header has no overlapping messages icon but Dashboard still links to inbox and counts unread', () => {
  assert.match(layout, /headerRight: \(\) => null/);
  assert.doesNotMatch(layout, /MessagesHeaderButton|MessageSquare/);
  assert.match(dashboard, /key: 'messages'.*messagingUnread\.count.*route: '\/messages'/);
  assert.match(layout, /emergencyAlert\.unreadCount/);
});
test('standalone SOS capture is gone; workflow and embedded message center remain', () => {
  assert.doesNotMatch(emergency, /Case Evidence|Scene & damage capture|attachSosEvidence|handleAttach|pickAndUploadAttachment/);
  assert.match(emergency, /RESPONSE_STEPS/);
  assert.match(emergency, /<ConversationWorkspace/);
  assert.match(emergency, /addEmergencyTimelineEvent/);
});
test('only emergency chat hides and guards attachment action, normal attachment and text sending remain', () => {
  assert.match(conversation, /if \(isEmergencyConversation \|\| !effectiveConversationId \|\| uploading \|\| !user\) return/);
  assert.match(conversation, /\{!isEmergencyConversation \? \(\s*<Pressable\s+onPress=\{handleAttach\}/);
  assert.match(conversation, /kind: 'message',\s*driverId: user\.uid,\s*conversationId: effectiveConversationId/);
  assert.match(conversation, /onPress=\{handleSend\}/);
  assert.match(conversation, /await sendMessage\(effectiveConversationId, body, null/);
  assert.match(conversation, /item\.attachment\.url/); // historical photos still readable
});
