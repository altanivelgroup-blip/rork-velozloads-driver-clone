import type { Shipment } from '@/providers/ecosystem';
import { resolveShipmentOwner } from '@/utils/shipmentOwner';

const CREATOR_KEYS = ['createdBy', 'shipperId', 'shipperUid', 'shipperUserId', 'ownerId', 'createdByUid'] as const;

/** Firebase Auth UIDs are alphanumeric and at least 20 characters. Placeholders like `hq-dispatch` are not. */
export function isAuthUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9]{20,128}$/.test(value);
}

/** Shipment creator UID, if the record already carries one. Does not invent an account. */
export function shipmentCreatorUid(shipment: Record<string, unknown>): string | undefined {
  for (const key of CREATOR_KEYS) {
    const value = shipment[key];
    if (isAuthUid(value)) return value;
  }
  return undefined;
}

export type MessageCollection = 'messages' | 'nested';

export type ShipmentConversationPlan = {
  conversationId: string;
  shipmentId: string;
  scope: 'shipper' | 'dispatch';
  type: 'driver_shipper' | 'dispatch';
  peerId: string;
  peerRole: 'shipper' | 'dispatch';
  participants: string[];
  recipientIsCreator: boolean;
  ownerLabel: string;
  title: string;
  /** Collection the shipper inbox reads. Null for dispatch threads. */
  shipperRead: 'messages' | null;
  listen: { collection: MessageCollection; orderBy: null; tenantId: null };
  send: { collection: MessageCollection };
};

/**
 * One shared thread for an accepted shipment.
 * When the shipment has a creator UID, the peer is that person — never the
 * `hq-dispatch` placeholder. The shipper inbox reads the top-level messages
 * collection. A nested copy is compatibility only and is not delivery.
 */
export function planShipmentConversation(
  shipment: Shipment & Record<string, unknown>,
  driverUid: string,
): ShipmentConversationPlan {
  const owner = resolveShipmentOwner(shipment);
  const creator = shipmentCreatorUid(shipment);
  const reference = shipment.loadNumber ?? shipment.id;
  if (creator && creator !== driverUid) {
    const ownerLabel = owner.scope === 'shipper' ? owner.ownerLabel : 'Shipper';
    const title = owner.scope === 'shipper' ? owner.title : reference ? `Shipper • ${reference}` : 'Shipper';
    return {
      conversationId: `driver_shipper-${shipment.id}`,
      shipmentId: shipment.id,
      scope: 'shipper',
      type: 'driver_shipper',
      peerId: creator,
      peerRole: 'shipper',
      participants: [driverUid, creator],
      recipientIsCreator: true,
      ownerLabel,
      title,
      shipperRead: 'messages',
      listen: { collection: 'messages', orderBy: null, tenantId: null },
      send: { collection: 'messages' },
    };
  }

  const shipperScope = owner.scope === 'shipper';
  const peerId = shipperScope ? `shipper-${shipment.id}` : 'hq-dispatch';
  return {
    conversationId: shipperScope ? `driver_shipper-${shipment.id}` : `dispatch-${shipment.id}`,
    shipmentId: shipment.id,
    scope: shipperScope ? 'shipper' : 'dispatch',
    type: shipperScope ? 'driver_shipper' : 'dispatch',
    peerId,
    peerRole: shipperScope ? 'shipper' : 'dispatch',
    participants: [driverUid, peerId],
    recipientIsCreator: false,
    ownerLabel: owner.ownerLabel,
    title: owner.title,
    shipperRead: shipperScope ? 'messages' : null,
    listen: { collection: 'messages', orderBy: null, tenantId: null },
    send: { collection: 'messages' },
  };
}

export type ExchangeMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  collection: MessageCollection;
};

/**
 * Access rule the Driver and Shipper must share: a real participant can read
 * and write the canonical messages collection for that conversation id.
 * Placeholder peers and nested writes are denied.
 */
export function messageAccessError(plan: ShipmentConversationPlan, uid: string): string | null {
  if (!plan.participants.includes(uid) || !isAuthUid(uid)) return 'Missing or insufficient permissions.';
  if (plan.send.collection !== 'messages' || plan.listen.collection !== 'messages') {
    return 'Missing or insufficient permissions.';
  }
  if (plan.listen.orderBy !== null || plan.listen.tenantId !== null) return 'The query requires an index.';
  return null;
}

export function visibleMessages(
  plan: ShipmentConversationPlan,
  uid: string,
  messages: ExchangeMessage[],
): ExchangeMessage[] {
  if (messageAccessError(plan, uid)) return [];
  return messages.filter((message) => message.conversationId === plan.conversationId && message.collection === plan.listen.collection);
}

export type ThreadKind = 'emergency' | 'shipper' | 'other';

/** Emergency stays on its own path. Shipper is the only thread that was split across two collections. */
export function threadKind(conversationId: string, parent: { type?: unknown; scope?: unknown }): ThreadKind {
  if (
    conversationId.startsWith('emergency-') ||
    parent.type === 'emergency' ||
    parent.scope === 'emergency'
  ) {
    return 'emergency';
  }
  if (
    conversationId.startsWith('driver_shipper-') ||
    parent.type === 'driver_shipper' ||
    parent.scope === 'shipper'
  ) {
    return 'shipper';
  }
  return 'other';
}

/** Canonical messages are top-level. Keep the optional legacy read for old history. */
export function threadListenSources(kind: ThreadKind): MessageCollection[] {
  if (kind === 'emergency') return ['messages'];
  if (kind === 'shipper') return ['nested', 'messages'];
  return ['messages', 'nested'];
}

function uniqueIds(ids: string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Keep a real shipper account on the thread. A later open must not replace
 * that UID with `shipper-${id}` or `hq-dispatch`.
 */
export function mergeConversationParticipants(existing: unknown, driverUid: string, peerId: string): string[] {
  const current = Array.isArray(existing)
    ? existing.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    : [];
  const realPeers = current.filter((value) => value !== driverUid && isAuthUid(value));
  if (!isAuthUid(peerId) || peerId === driverUid) {
    if (realPeers.length > 0) return uniqueIds([driverUid, ...realPeers]);
    return uniqueIds([driverUid, peerId, ...current.filter((value) => value !== driverUid)]);
  }
  return uniqueIds([driverUid, peerId, ...realPeers]);
}

/** Real shipper account on the conversation or the shipment. Placeholders are not a recipient. */
export function resolveShipperRecipient(
  parent: Record<string, unknown>,
  driverUid: string,
  shipment?: Record<string, unknown> | null,
): string | undefined {
  const participants = Array.isArray(parent.participants) ? parent.participants : [];
  for (const value of participants) {
    if (isAuthUid(value) && value !== driverUid) return value;
  }
  for (const key of ['peerId', 'shipperId', 'shipperUid', 'recipientId', 'createdBy'] as const) {
    const value = parent[key];
    if (isAuthUid(value) && value !== driverUid) return value;
  }
  const creator = shipment ? shipmentCreatorUid(shipment) : undefined;
  if (creator && creator !== driverUid) return creator;
  return undefined;
}

export type DriverMessageWrite = {
  collection: MessageCollection;
  payload: Record<string, unknown>;
  /** Stable id for setDoc. Absent on SOS and dispatch, which stay addDoc. */
  documentId?: string;
};

export type DriverMessageDraft = {
  kind: ThreadKind;
  conversationId: string;
  parent: Record<string, unknown>;
  driverUid: string;
  senderName: string;
  body: string;
  attachment?: unknown;
  companyId?: string;
  clientMessageId: string;
  createdAt: unknown;
  updatedAt: unknown;
  shipment?: Record<string, unknown> | null;
  /** Collection that delivered the latest inbound shipper message. */
  deliveryCollection?: MessageCollection;
};

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function prefixedId(value: string | undefined, prefix: string): string | undefined {
  if (!value?.startsWith(prefix)) return undefined;
  return textValue(value.slice(prefix.length));
}

/**
 * Load identity for a shipper reply. Parent fields win, then the known
 * shipment, then a `driver_shipper-` or `shipper-` conversation suffix.
 */
export function resolveLoadIdentity(
  conversationId: string,
  parent: Record<string, unknown>,
  shipment?: Record<string, unknown> | null,
): { shipmentId: string | null; loadId: string | null } {
  const fromConversation = prefixedId(conversationId, 'driver_shipper-') ?? prefixedId(conversationId, 'shipper-');
  const shipmentId = textValue(parent.shipmentId)
    ?? textValue(shipment?.id)
    ?? textValue(shipment?.shipmentId)
    ?? fromConversation
    ?? null;
  const loadId = textValue(parent.loadId)
    ?? textValue(shipment?.loadNumber)
    ?? textValue(shipment?.loadId)
    ?? shipmentId;
  return { shipmentId, loadId };
}

/** Tenant stamp the live Shipper Center portal query already requires. */
export const SHIPPER_THREAD_TENANT = 'hauldirect-16e5a';

/**
 * Load id both apps already use as the `driver_shipper-` suffix.
 * The conversation suffix wins over a parent field so a later stamp
 * cannot move the reply off the thread Shipper Center is showing.
 */
export function canonicalShipperLoadId(
  conversationId: string,
  parent: Record<string, unknown>,
  shipment?: Record<string, unknown> | null,
): string | null {
  const fromThread = prefixedId(conversationId, 'driver_shipper-');
  if (fromThread) return fromThread;
  const identity = resolveLoadIdentity(conversationId, parent, shipment);
  return identity.shipmentId ?? identity.loadId;
}

/** Firestore document id shared by the first send and every retry. */
export function messageDocumentId(clientMessageId: string): string {
  const cleaned = clientMessageId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 700);
  return cleaned.length > 0 ? cleaned : 'driver-message';
}

function messageMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === 'object') {
    const stamp = value as { toMillis?: () => number; seconds?: number };
    if (typeof stamp.toMillis === 'function') {
      try {
        return stamp.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof stamp.seconds === 'number') return stamp.seconds * 1000;
  }
  return 0;
}

/**
 * Collection that last carried an inbound shipper message. Display only.
 * A Shipper Center reply does not follow this: that portal reads top-level
 * `messages` only, including when the driver sends first.
 */
export function inboundDeliveryCollection(
  observed: Array<{ collection: MessageCollection; senderId: string; createdAt?: unknown }>,
  driverUid?: string,
): MessageCollection {
  const inbound = observed.filter((row) => {
    if (!row.senderId || row.senderId === 'system') return false;
    if (driverUid && row.senderId === driverUid) return false;
    return true;
  });
  if (inbound.length === 0) return 'nested';
  inbound.sort((a, b) => {
    const delta = messageMillis(b.createdAt) - messageMillis(a.createdAt);
    if (delta !== 0) return delta;
    if (a.collection === b.collection) return 0;
    return a.collection === 'nested' ? -1 : 1;
  });
  return inbound[0].collection;
}

/** Every current send is delivered through the shared top-level collection. */
export function shipperDeliveryCollection(_kind: ThreadKind): MessageCollection {
  return 'messages';
}

/**
 * One shipper reply, on the top-level `messages` document Shipper Center
 * already queries. That write is delivery, including when the driver sends
 * first. Do not add a nested copy. Emergency and dispatch also use one
 * top-level write.
 */
export function planDriverMessageWrites(draft: DriverMessageDraft): DriverMessageWrite[] {
  const trimmed = draft.body.trim();
  const parent = draft.parent;
  const payload: Record<string, unknown> = {
    conversationId: draft.conversationId,
    senderId: draft.driverUid,
    senderName: draft.senderName,
    senderRole: 'driver',
    text: trimmed || null,
    body: trimmed || null,
    attachment: draft.attachment ?? null,
    organizationId: typeof parent.organizationId === 'string' ? parent.organizationId : null,
    tenantId: typeof parent.tenantId === 'string' ? parent.tenantId : null,
    driverId: draft.driverUid,
    shipmentId: typeof parent.shipmentId === 'string' ? parent.shipmentId : null,
    emergencyRequestId:
      typeof parent.emergencyId === 'string'
        ? parent.emergencyId
        : typeof parent.sosId === 'string'
          ? parent.sosId
          : null,
    messageType: draft.attachment ? 'attachment' : 'text',
    readBy: [draft.driverUid],
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
  if (draft.kind === 'emergency') return [{ collection: 'messages', payload }];
  if (draft.kind !== 'shipper') return [{ collection: 'messages', payload }];

  const threadId = canonicalShipperLoadId(draft.conversationId, parent, draft.shipment);
  const recipientId = resolveShipperRecipient(parent, draft.driverUid, draft.shipment);
  const storedPeer = Array.isArray(parent.participants)
    ? parent.participants.find((value): value is string => typeof value === 'string' && value !== draft.driverUid && value.trim().length > 0)
    : undefined;
  const shared: Record<string, unknown> = {
    ...payload,
    conversationId: threadId ? `driver_shipper-${threadId}` : draft.conversationId,
    shipmentId: threadId,
    loadId: threadId,
    tenantId: SHIPPER_THREAD_TENANT,
    organizationId: SHIPPER_THREAD_TENANT,
    clientMessageId: draft.clientMessageId,
    participants: mergeConversationParticipants(parent.participants, draft.driverUid, recipientId ?? storedPeer ?? draft.driverUid),
    senderRole: 'driver',
  };
  if (recipientId) shared.recipientId = recipientId;
  return [{ collection: 'messages', documentId: messageDocumentId(draft.clientMessageId), payload: shared }];
}

export type MessageWriteResult = {
  collection: MessageCollection;
  ok: boolean;
  id?: string;
  code?: string;
};

/** Firebase client errors carry `code` (for example `permission-denied`). */
export function firebaseWriteCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  return 'unknown';
}

/**
 * Shipper success is only the acknowledged top-level `messages` write.
 * A nested acknowledgement is not delivery. Emergency and dispatch succeed
 * on their single write.
 */
export function acknowledgedMessageId(
  kind: ThreadKind,
  results: MessageWriteResult[],
  delivery: MessageCollection = 'messages',
): string | undefined {
  const required: MessageCollection = kind === 'shipper' ? 'messages' : delivery;
  return results.find((row) => row.collection === required && row.ok && row.id)?.id;
}

/**
 * One write. A failure does not continue to the other collection.
 * Returns null when there is nothing left to write.
 */
export function nextMessageWrite(
  _kind: ThreadKind,
  writes: DriverMessageWrite[],
  completed: MessageWriteResult[],
): DriverMessageWrite | null {
  if (completed.length > 0) return null;
  return writes[0] ?? null;
}

export function deliveryAckKeys(
  observed: Array<{ collection: MessageCollection; id: string; clientMessageId?: string }>,
  delivery: MessageCollection,
): { docIds: string[]; clientIds: string[] } {
  const docIds: string[] = [];
  const clientIds: string[] = [];
  for (const row of observed) {
    if (row.collection !== delivery) continue;
    if (row.id) docIds.push(row.id);
    if (row.clientMessageId) clientIds.push(row.clientMessageId);
  }
  return { docIds, clientIds };
}

/** SYNCED is allowed only when this send was seen in the delivery collection. */
export function messageDeliveredToShipper(
  kind: ThreadKind,
  message: { id: string; clientMessageId?: string },
  ack: { docIds: string[]; clientIds: string[] },
): boolean {
  if (kind !== 'shipper') return true;
  if (message.clientMessageId && ack.clientIds.includes(message.clientMessageId)) return true;
  return ack.docIds.includes(message.id);
}

function matchesPendingDelivery(
  pending: { body: string; createdAt: number },
  message: { senderId: string; body?: string; createdAt?: unknown },
  driverUid: string | undefined,
  withinMs = 30_000,
): boolean {
  if (!driverUid || message.senderId !== driverUid) return false;
  if ((message.body ?? '') !== pending.body) return false;
  const ms = messageMillis(message.createdAt);
  if (!ms) return true;
  return Math.abs(ms - pending.createdAt) < withinMs;
}

/**
 * Keep a pending bubble until the delivery-collection write is in the snapshot.
 * A copy on the other collection must not clear it. Once that write lands,
 * a failed label is cleared too so retry cannot create a second document.
 */
export function retainPendingBubble<T extends { id?: string; status: string; body: string; createdAt: number }>(
  pending: T,
  kind: ThreadKind,
  observed: Array<{ collection: MessageCollection; id?: string; senderId: string; body?: string; createdAt?: unknown; clientMessageId?: string }>,
  driverUid: string | undefined,
  delivery: MessageCollection = 'messages',
): boolean {
  const required: MessageCollection = kind === 'shipper' ? 'messages' : delivery;
  const pool = kind === 'shipper' ? observed.filter((row) => row.collection === required) : observed;
  const docId = pending.id ? messageDocumentId(pending.id) : undefined;
  const landed = pool.some((row) => {
    if (pending.id && (row.clientMessageId === pending.id || (docId && row.id === docId))) return true;
    return matchesPendingDelivery(pending, row, driverUid);
  });
  return !landed;
}

export type MergeableMessage = {
  id: string;
  senderId: string;
  body?: string;
  createdAt?: unknown;
  clientMessageId?: string;
};

/**
 * Collapse the driver's own dual-written copies, which share a clientMessageId.
 * A second real message, and every shipper message, stays visible.
 */
export function mergeThreadMessages<T extends MergeableMessage>(messages: T[], driverUid?: string): T[] {
  const sorted = [...messages].sort((a, b) => messageMillis(b.createdAt) - messageMillis(a.createdAt) || a.id.localeCompare(b.id));
  const seenClient = new Set<string>();
  const out: T[] = [];
  for (const message of sorted) {
    if (driverUid && message.senderId === driverUid && message.clientMessageId) {
      if (seenClient.has(message.clientMessageId)) continue;
      seenClient.add(message.clientMessageId);
    }
    out.push(message);
    if (out.length >= 50) break;
  }
  return out;
}

/** Only verified Firebase token claims are used to stamp a new SOS. */
export function driverClaimScope(claims: Record<string, unknown>) {
  const organizationId = typeof claims.organizationId === 'string' && claims.organizationId
    ? claims.organizationId : null;
  const tenantId = typeof claims.tenantId === 'string' && claims.tenantId
    ? claims.tenantId : null;
  return { organizationId, tenantId, companyId: organizationId };
}

/** Match the stored incident exactly, including when an SOS is unscoped. */
export function emergencyConversationOrigin(
  sosId: string, driverUid: string, incident: Record<string, unknown>,
) {
  if (incident.driverId !== driverUid) throw new Error('SOS belongs to another driver');
  return {
    id: `emergency-${sosId}`, emergencyId: sosId, driverId: driverUid,
    organizationId: typeof incident.organizationId === 'string' ? incident.organizationId : null,
    tenantId: typeof incident.tenantId === 'string' ? incident.tenantId : null,
  };
}
