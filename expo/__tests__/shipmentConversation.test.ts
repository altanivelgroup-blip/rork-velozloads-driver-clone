import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Shipment } from '@/providers/ecosystem';
import {
  acknowledgedMessageId,
  deliveryAckKeys,
  driverClaimScope,
  emergencyConversationOrigin,
  firebaseWriteCode,
  SHIPPER_THREAD_TENANT,
  canonicalShipperLoadId,
  inboundDeliveryCollection,
  mergeConversationParticipants,
  mergeThreadMessages,
  messageAccessError,
  messageDeliveredToShipper,
  messageDocumentId,
  nextMessageWrite,
  planDriverMessageWrites,
  planShipmentConversation,
  resolveLoadIdentity,
  resolveShipperRecipient,
  retainPendingBubble,
  shipperDeliveryCollection,
  threadKind,
  threadListenSources,
  visibleMessages,
  type ExchangeMessage,
  type MessageWriteResult,
} from '@/utils/shipmentConversation';

/**
 * VL-11751 evidence: the accepted freight shipment was created by Roger Smith.
 * The broken Dispatch path addresses a placeholder and cannot carry a message
 * both parties can read. These tests do not write Firestore.
 */

const ROGER = '93Bx3qhtIUeX1NbM6TaYS0eCzof2';
const DRIVER = 'driverUidVL11751aaaaaaaaaa';

const vl11751 = {
  id: 'VL-11751',
  loadNumber: 'VL-11751',
  createdBy: ROGER,
  cargoType: 'freight',
  driverId: DRIVER,
  status: 'Load Accepted',
} as Shipment & Record<string, unknown>;

function deliver(plan: ReturnType<typeof planShipmentConversation>, senderId: string, body: string, store: ExchangeMessage[]): string | null {
  const denied = messageAccessError(plan, senderId);
  if (denied) return denied;
  store.push({
    id: `m-${store.length + 1}`,
    conversationId: plan.conversationId,
    senderId,
    body,
    collection: plan.send.collection,
  });
  return null;
}

describe('VL-11751 dispatch thread', () => {
  test('recipient is the shipment creator, not the hq-dispatch placeholder', () => {
    const plan = planShipmentConversation(vl11751, DRIVER);
    expect(plan.conversationId).toBe('driver_shipper-VL-11751');
    expect(plan.peerId).toBe(ROGER);
    expect(plan.peerRole).toBe('shipper');
    expect(plan.recipientIsCreator).toBe(true);
    expect(plan.participants).toEqual([DRIVER, ROGER]);
    expect(plan.peerId).not.toBe('hq-dispatch');
    expect(plan.listen).toEqual({ collection: 'messages', orderBy: null, tenantId: null });
    expect(plan.send.collection).toBe('messages');
    expect(plan.shipperRead).toBe('messages');
  });

  test('driver and shipper can each send one message and both can read both', () => {
    const plan = planShipmentConversation(vl11751, DRIVER);
    const store: ExchangeMessage[] = [];
    expect(deliver(plan, DRIVER, 'Driver test on VL-11751', store)).toBeNull();
    expect(deliver(plan, ROGER, 'Shipper test on VL-11751', store)).toBeNull();
    expect(visibleMessages(plan, DRIVER, store).map((message) => message.body)).toEqual([
      'Driver test on VL-11751',
      'Shipper test on VL-11751',
    ]);
    expect(visibleMessages(plan, ROGER, store).map((message) => message.senderId)).toEqual([DRIVER, ROGER]);
  });

  test('the placeholder Dispatch path denies Roger and the nested write', () => {
    const broken = {
      ...planShipmentConversation(vl11751, DRIVER),
      conversationId: 'dispatch-VL-11751',
      peerId: 'hq-dispatch',
      peerRole: 'dispatch' as const,
      participants: [DRIVER, 'hq-dispatch'],
      recipientIsCreator: false,
      listen: { collection: 'nested' as const, orderBy: null, tenantId: null },
      send: { collection: 'nested' as const },
    };
    const store: ExchangeMessage[] = [];
    expect(deliver(broken, DRIVER, 'this write is denied', store)).toBe('Missing or insufficient permissions.');
    expect(messageAccessError(broken, ROGER)).toBe('Missing or insufficient permissions.');
    expect(visibleMessages(broken, ROGER, store)).toEqual([]);
    expect(store).toEqual([]);
  });

  test('a shipment with no creator UID still does not invent Roger', () => {
    const unnamed = { id: 'ship-2', loadNumber: 'VL-2', driverId: DRIVER, status: 'Load Accepted' } as Shipment & Record<string, unknown>;
    const plan = planShipmentConversation(unnamed, DRIVER);
    expect(plan.recipientIsCreator).toBe(false);
    expect(plan.peerId).toBe('hq-dispatch');
    expect(plan.participants).not.toContain(ROGER);
    expect(plan.shipperRead).toBeNull();
  });
});

describe('driver message reaches the shipper thread', () => {
  const parent = {
    type: 'driver_shipper',
    scope: 'shipper',
    shipmentId: 'VL-11751',
    participants: [DRIVER, 'shipper-VL-11751'],
  };

  test('a shipper reply is one top-level write, including when the driver sends first', () => {
    const writes = planDriverMessageWrites({
      kind: threadKind('driver_shipper-VL-11751', parent),
      conversationId: 'driver_shipper-VL-11751',
      parent: { ...parent, tenantId: 'carrier-company', organizationId: 'carrier-company', loadId: 'LOAD-OTHER' },
      driverUid: DRIVER,
      senderName: 'Avery',
      body: '  On site  ',
      clientMessageId: 'client-1',
      createdAt: 100,
      updatedAt: 100,
      shipment: vl11751,
      deliveryCollection: 'nested',
    });
    expect(writes.length).toBe(1);
    expect(writes[0].collection).toBe('messages');
    expect(writes[0].documentId).toBe(messageDocumentId('client-1'));
    expect(writes[0].payload.senderRole).toBe('driver');
    expect(writes[0].payload.senderId).toBe(DRIVER);
    expect(writes[0].payload.conversationId).toBe('driver_shipper-VL-11751');
    expect(writes[0].payload.text).toBe('On site');
    expect(writes[0].payload.shipmentId).toBe('VL-11751');
    expect(writes[0].payload.loadId).toBe('VL-11751');
    expect(writes[0].payload.tenantId).toBe(SHIPPER_THREAD_TENANT);
    expect(writes[0].payload.organizationId).toBe(SHIPPER_THREAD_TENANT);
    expect(writes[0].payload.createdAt).toBe(100);
    expect(writes[0].payload.readBy).toEqual([DRIVER]);
    expect(writes[0].payload.recipientId).toBe(ROGER);
    expect(writes[0].payload.participants).toEqual([DRIVER, ROGER]);
    expect(writes[0].payload.clientMessageId).toBe('client-1');
    expect(writes.map((write) => write.collection)).toEqual(['messages']);

    const unseen = planDriverMessageWrites({
      kind: 'shipper',
      conversationId: 'driver_shipper-VL-11751',
      parent: { type: 'driver_shipper' },
      driverUid: DRIVER,
      senderName: 'Avery',
      body: 'hello weather is getting bad',
      clientMessageId: 'pending-weather',
      createdAt: 200,
      updatedAt: 200,
    });
    expect(unseen.length).toBe(1);
    expect(unseen[0].collection).toBe('messages');
    expect(unseen[0].payload.senderRole).toBe('driver');
    expect(unseen[0].payload.conversationId).toBe('driver_shipper-VL-11751');
    expect(unseen[0].payload.shipmentId).toBe('VL-11751');
    expect(unseen[0].payload.loadId).toBe('VL-11751');
    expect(unseen[0].payload.tenantId).toBe('hauldirect-16e5a');
    expect(unseen[0].payload.organizationId).toBe('hauldirect-16e5a');
    expect(unseen[0].documentId).toBe(messageDocumentId('pending-weather'));
    const retry = planDriverMessageWrites({
      kind: 'shipper',
      conversationId: 'driver_shipper-VL-11751',
      parent: { type: 'driver_shipper' },
      driverUid: DRIVER,
      senderName: 'Avery',
      body: 'hello weather is getting bad',
      clientMessageId: 'pending-weather',
      createdAt: 200,
      updatedAt: 201,
    });
    expect(retry[0].documentId).toBe(unseen[0].documentId);
    expect(retry[0].collection).toBe('messages');
    expect(shipperDeliveryCollection('shipper')).toBe('messages');
  });

  test('the shipper account is found on the shipment when the thread was overwritten with a placeholder', () => {
    expect(resolveShipperRecipient(parent, DRIVER, vl11751)).toBe(ROGER);
    expect(mergeConversationParticipants([DRIVER, 'shipper-VL-11751'], DRIVER, 'shipper-VL-11751')).toEqual([DRIVER, 'shipper-VL-11751']);
    expect(mergeConversationParticipants([DRIVER, ROGER], DRIVER, 'shipper-VL-11751')).toEqual([DRIVER, ROGER]);
    expect(mergeConversationParticipants([DRIVER, ROGER, 'hq-dispatch'], DRIVER, 'hq-dispatch')).toEqual([DRIVER, ROGER]);
  });

  test('the driver sees a shipper message from either collection and only one copy of their own send', () => {
    expect(threadListenSources('shipper')).toEqual(['nested', 'messages']);
    const merged = mergeThreadMessages([
      { id: 'nested-driver', senderId: DRIVER, body: 'On site', createdAt: 100, clientMessageId: 'client-1' },
      { id: 'top-driver', senderId: DRIVER, body: 'On site', createdAt: 101, clientMessageId: 'client-1' },
      { id: 'top-shipper', senderId: ROGER, body: 'Copy', createdAt: 90 },
      { id: 'nested-shipper', senderId: ROGER, body: 'Seen', createdAt: 80 },
    ], DRIVER);
    expect(merged.map((message) => message.id)).toEqual(['top-driver', 'top-shipper', 'nested-shipper']);
  });

  test('emergency and dispatch use one canonical top-level write', () => {
    const emergency = planDriverMessageWrites({
      kind: threadKind('emergency-sos-1', { type: 'emergency', scope: 'emergency' }),
      conversationId: 'emergency-sos-1',
      parent: { type: 'emergency', scope: 'emergency', sosId: 'sos-1' },
      driverUid: DRIVER,
      senderName: 'Avery',
      body: 'Need help',
      clientMessageId: 'client-sos',
      createdAt: 5,
      updatedAt: 5,
    });
    expect(emergency.length).toBe(1);
    expect(emergency[0].collection).toBe('messages');
    expect(emergency[0].payload.senderRole).toBe('driver');
    expect(emergency[0].documentId).toBe(undefined);
    expect(emergency[0].payload).not.toHaveProperty('clientMessageId');
    expect(emergency[0].payload).not.toHaveProperty('loadId');
    expect(emergency[0].payload).not.toHaveProperty('recipientId');
    expect(threadListenSources('emergency')).toEqual(['messages']);

    const dispatch = planDriverMessageWrites({
      kind: threadKind('dispatch-VL-2', { type: 'dispatch', scope: 'dispatch' }),
      conversationId: 'dispatch-VL-2',
      parent: { type: 'dispatch', scope: 'dispatch', shipmentId: 'VL-2' },
      driverUid: DRIVER,
      senderName: 'Avery',
      body: 'Rolling',
      clientMessageId: 'client-dispatch',
      createdAt: 6,
      updatedAt: 6,
    });
    expect(dispatch.length).toBe(1);
    expect(dispatch[0].collection).toBe('messages');
    expect(dispatch[0].payload.organizationId).toBeNull();
    expect(dispatch[0].payload.tenantId).toBeNull();
    expect(threadListenSources('other')).toEqual(['messages', 'nested']);
    expect(shipperDeliveryCollection('other')).toBe('messages');
    expect(dispatch[0].payload.senderRole).toBe('driver');
    expect(dispatch[0].documentId).toBe(undefined);
    expect(dispatch[0].payload).not.toHaveProperty('loadId');
    expect(dispatch[0].payload).not.toHaveProperty('recipientId');
  });

  test('the other collection is not success and a denial does not continue', () => {
    const writes = planDriverMessageWrites({
      kind: 'shipper',
      conversationId: 'driver_shipper-VL-11751',
      parent,
      driverUid: DRIVER,
      senderName: 'Avery',
      body: 'testing 123',
      clientMessageId: 'client-reply',
      createdAt: 200,
      updatedAt: 200,
      shipment: vl11751,
      deliveryCollection: 'messages',
    });
    expect(writes.length).toBe(1);
    expect(nextMessageWrite('shipper', writes, [])?.collection).toBe('messages');
    const denied: MessageWriteResult[] = [{ collection: 'messages', ok: false, code: 'permission-denied' }];
    expect(nextMessageWrite('shipper', writes, denied)).toBeNull();
    expect(acknowledgedMessageId('shipper', denied, 'messages')).toBe(undefined);
    expect(acknowledgedMessageId('shipper', [{ collection: 'nested', ok: true, id: 'nested-doc' }], 'messages')).toBe(undefined);
    expect(acknowledgedMessageId('shipper', [{ collection: 'messages', ok: true, id: 'top-doc' }], 'messages')).toBe('top-doc');
    expect(acknowledgedMessageId('shipper', [{ collection: 'nested', ok: true, id: 'nested-doc' }], 'nested')).toBe(undefined);
    expect(acknowledgedMessageId('shipper', [{ collection: 'messages', ok: true, id: 'top-doc' }], 'nested')).toBe('top-doc');
    expect(firebaseWriteCode({ code: 'permission-denied' })).toBe('permission-denied');
    expect(firebaseWriteCode(new Error('Message was not saved'))).toBe('unknown');
  });

  test('only the delivery collection clears the outbox or paints SYNCED', () => {
    const pending = { id: 'pending-1', status: 'sending', body: 'weather update', createdAt: 1_000 };
    const nested = [{ collection: 'nested' as const, id: messageDocumentId('pending-1'), senderId: DRIVER, body: 'weather update', createdAt: 1_000, clientMessageId: 'pending-1' }];
    const top = [{ collection: 'messages' as const, id: 'top-doc', senderId: DRIVER, body: 'weather update', createdAt: 1_000, clientMessageId: 'pending-1' }];
    expect(retainPendingBubble(pending, 'shipper', top, DRIVER, 'nested')).toBe(false);
    expect(retainPendingBubble(pending, 'shipper', nested, DRIVER, 'nested')).toBe(true);
    expect(messageDeliveredToShipper('shipper', { id: messageDocumentId('pending-1'), clientMessageId: 'pending-1' }, deliveryAckKeys(top, 'nested'))).toBe(false);
    expect(messageDeliveredToShipper('shipper', { id: messageDocumentId('pending-1'), clientMessageId: 'pending-1' }, deliveryAckKeys(nested, 'messages'))).toBe(false);
    expect(retainPendingBubble({ ...pending, status: 'failed' }, 'shipper', top, DRIVER, 'nested')).toBe(false);
    expect(retainPendingBubble({ ...pending, status: 'failed' }, 'shipper', nested, DRIVER, 'messages')).toBe(true);
    expect(retainPendingBubble(pending, 'shipper', top, DRIVER, 'messages')).toBe(false);
    expect(messageDeliveredToShipper('shipper', { id: 'top-doc', clientMessageId: 'pending-1' }, deliveryAckKeys(top, 'messages'))).toBe(true);
  });

  test('load identity and the inbound collection come from the live thread', () => {
    expect(resolveLoadIdentity('driver_shipper-VL-11751', {}, null)).toEqual({ shipmentId: 'VL-11751', loadId: 'VL-11751' });
    expect(resolveLoadIdentity('shipper-VL-9', { scope: 'shipper' }, null)).toEqual({ shipmentId: 'VL-9', loadId: 'VL-9' });
    expect(resolveLoadIdentity('driver_shipper-VL-11751', { shipmentId: 'parent-id', loadId: 'LOAD-1' }, { id: 'ship-id', loadNumber: 'VL-11751' })).toEqual({
      shipmentId: 'parent-id',
      loadId: 'LOAD-1',
    });
    expect(resolveLoadIdentity('other', {}, { id: 'VL-11751', loadNumber: 'LN-1' })).toEqual({ shipmentId: 'VL-11751', loadId: 'LN-1' });
    expect(canonicalShipperLoadId('driver_shipper-VL-11751', { shipmentId: 'other-id', loadId: 'LOAD-1' }, { id: 'ship-id' })).toBe('VL-11751');
    expect(messageDocumentId('pending-1')).toBe('pending-1');
    expect(messageDocumentId('a/b')).toBe('ab');
    expect(inboundDeliveryCollection([], DRIVER)).toBe('nested');
    expect(inboundDeliveryCollection([
      { collection: 'nested', senderId: DRIVER, createdAt: 300 },
      { collection: 'messages', senderId: ROGER, createdAt: 200 },
      { collection: 'nested', senderId: ROGER, createdAt: 100 },
    ], DRIVER)).toBe('messages');
    expect(inboundDeliveryCollection([
      { collection: 'messages', senderId: ROGER, createdAt: 100 },
      { collection: 'nested', senderId: ROGER, createdAt: 100 },
    ], DRIVER)).toBe('nested');
  });
});

describe('shipment thread wiring', () => {
  test('open and listen paths use the creator plan and do not filter messages by driver company', () => {
    const trips = readFileSync(fileURLToPath(new URL('../app/(tabs)/trips.tsx', import.meta.url).href), 'utf8');
    const home = readFileSync(fileURLToPath(new URL('../app/(tabs)/index.tsx', import.meta.url).href), 'utf8');
    const screen = readFileSync(fileURLToPath(new URL('../app/conversation.tsx', import.meta.url).href), 'utf8');
    expect(trips).toContain('planShipmentConversation');
    expect(trips).toContain('peerId: thread.peerId');
    expect(home).toContain('planShipmentConversation');
    expect(home).toContain('peerId: thread.peerId');
    expect(screen).not.toContain("where('tenantId', '==', driverCompanyId!)");
    expect(screen).not.toContain("orderBy('createdAt', 'desc')");
    expect(screen).toContain('sharedPlan.conversationId');
    expect(screen).toContain('mergeThreadMessages');
    expect(screen).toContain('threadListenSources');
    const ecosystem = readFileSync(fileURLToPath(new URL('../providers/ecosystem.tsx', import.meta.url).href), 'utf8');
    expect(ecosystem).toContain('planDriverMessageWrites');
    expect(ecosystem).toContain('acknowledgedMessageId');
    expect(ecosystem).toContain('nextMessageWrite');
    expect(ecosystem).toContain('firebaseWriteCode');
    expect(ecosystem).not.toContain('persistedId ??=');
    expect(screen).toContain('retainPendingBubble');
    expect(screen).toContain('messageDeliveredToShipper');
    expect(screen).toContain('shipperDeliveryCollection');
    expect(screen).toContain("listenKind === 'shipper' ? 'messages'");
    expect(screen).toContain('deliveryAckKeys');
    expect(ecosystem).toContain('resolveLoadIdentity');
    expect(ecosystem).toContain("kind === 'shipper' ? 'messages'");
    expect(ecosystem).toContain('deliveryCollection');
    expect(ecosystem).toContain('write.documentId');
    expect(ecosystem).toContain('mergeConversationParticipants');
    expect(ecosystem).toContain("participants: [user.uid, 'emergency-ops']");
  });
});

describe('Stage 3 Driver SOS compatibility', () => {
  test('verified claims stamp incident ownership; incomplete provisioning still permits own SOS', () => {
    expect(driverClaimScope({ organizationId: 'org-a', tenantId: 'shared' })).toEqual({
      organizationId: 'org-a', tenantId: 'shared', companyId: 'org-a',
    });
    expect(driverClaimScope({})).toEqual({ organizationId: null, tenantId: null, companyId: null });
  });
  test('canonical SOS thread preserves incident scope and driver identity', () => {
    expect(emergencyConversationOrigin('sos-1', DRIVER, { driverId: DRIVER, organizationId: 'org-a', tenantId: 'shared' })).toEqual({
      id: 'emergency-sos-1', emergencyId: 'sos-1', driverId: DRIVER, organizationId: 'org-a', tenantId: 'shared',
    });
    expect(emergencyConversationOrigin('sos-1', DRIVER, { driverId: DRIVER })).toMatchObject({
      tenantId: null, organizationId: null,
    });
    expect(() => emergencyConversationOrigin('sos-1', DRIVER, { driverId: ROGER })).toThrow();
  });
});
