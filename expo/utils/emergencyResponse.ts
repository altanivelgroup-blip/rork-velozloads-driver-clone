/** Read-only projection of HQ's emergencyRequests document. No Firestore writes. */
export const RESPONSE_STEPS = [
  { id: 'received', label: 'SOS Activated', detail: 'Incident received' },
  { id: 'acknowledged', label: 'Acknowledge', detail: 'HQ confirmed receipt' },
  { id: 'dispatching', label: 'Dispatch', detail: 'Roadside coordination started' },
  { id: 'assigned', label: 'Assign', detail: 'Responder assigned' },
  { id: 'driver_safe', label: 'Driver Safe', detail: 'Welfare verified' },
  { id: 'resolved', label: 'Resolve', detail: 'Incident remediated' },
  { id: 'closed', label: 'Close', detail: 'Case closed' },
] as const;
type Step = typeof RESPONSE_STEPS[number]['id'];
export type ResponseFields = {
  status?: string;
  responseWorkflow?: { completedSteps?: unknown; currentStep?: unknown } | null;
  assignedCoordinatorName?: string;
  vendor?: { name?: string; etaMinutes?: number; type?: string; phone?: string } | null;
  timeline?: unknown;
};
export type ResponseTimelineItem = {
  id: string; kind: string; label: string; detail?: string | null; actor?: string; createdAt?: unknown;
};
const ids = RESPONSE_STEPS.map(step => step.id);
const token = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
const nonempty = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
export function projectResponse(incident: ResponseFields | null) {
  const status = token(incident?.status);
  const persisted = incident?.responseWorkflow?.completedSteps;
  const explicit = Array.isArray(persisted) ? ids.filter(id => persisted.some(value => token(value) === id)) : [];
  const aliases: Record<string, Step> = {
    open: 'received', new: 'received', active: 'received', acknowledged_by_hq: 'acknowledged',
    coordinator_assigned: 'assigned', vendor_assigned: 'assigned', dispatched: 'dispatching',
    provider_dispatched: 'dispatching', en_route: 'assigned', provider_en_route: 'assigned',
    on_scene: 'assigned', provider_on_scene: 'assigned',
  };
  const canonical = ids.find(id => id === status) ?? aliases[status];
  // Explicit recorded workflow wins; for legacy records only infer documented transitions.
  const completed = explicit.length ? explicit : canonical ? ids.slice(0, ids.indexOf(canonical) + 1) : incident ? ['received' as Step] : [];
  const firstPending = ids.find(id => !completed.includes(id));
  const vendor = incident?.vendor;
  const name = nonempty(vendor?.name);
  const responder = nonempty(incident?.assignedCoordinatorName);
  return {
    completed, current: firstPending, progress: Math.round(completed.length / ids.length * 100),
    acknowledged: completed.includes('acknowledged'),
    provider: name || responder ? { name, responder, type: nonempty(vendor?.type),
      phone: nonempty(vendor?.phone), etaMinutes: typeof vendor?.etaMinutes === 'number' && Number.isFinite(vendor.etaMinutes) && vendor.etaMinutes >= 0 ? vendor.etaMinutes : undefined } : null,
  };
}
export function mergeResponseTimeline(inline: unknown, legacy: ResponseTimelineItem[]): ResponseTimelineItem[] {
  const byId = new Map(legacy.map(item => [item.id, item]));
  if (Array.isArray(inline)) for (const raw of inline) {
    if (!raw || typeof raw !== 'object') continue;
    const id = nonempty(raw.id);
    const label = nonempty(raw.label);
    if (!id || !label) continue;
    byId.set(id, { id, label, kind: nonempty(raw.kind) ?? 'response_update',
      detail: nonempty(raw.detail), actor: nonempty(raw.source) ?? nonempty(raw.actor), createdAt: raw.at ?? raw.createdAt });
  }
  return [...byId.values()];
}
export function timeValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (!value || typeof value !== 'object') return 0;
  const stamp = value as { toMillis?: () => number; seconds?: number };
  try { return typeof stamp.toMillis === 'function' ? stamp.toMillis() : typeof stamp.seconds === 'number' ? stamp.seconds * 1000 : 0; } catch { return 0; }
}
export type EmergencyMessage = { id: string; senderId?: unknown; createdAt?: unknown; sentAt?: unknown; timestamp?: unknown; updatedAt?: unknown; clientMessageId?: unknown };
export function unreadIncoming(messages: EmergencyMessage[], uid: string, seenAt: number) {
  const unique = new Map<string, { id: string; at: number }>();
  for (const message of messages) {
    if (typeof message.senderId !== 'string' || !message.senderId || message.senderId === uid) continue;
    const at = timeValue(message.createdAt ?? message.sentAt ?? message.timestamp ?? message.updatedAt);
    if (at <= seenAt || !at) continue;
    const key = nonempty(message.clientMessageId) ?? message.id;
    const previous = unique.get(key);
    if (!previous || previous.at < at) unique.set(key, { id: key, at });
  }
  return [...unique.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

/** The automatic panel may connect only to the confirmed active incident's
 * own canonical conversation, or an existing matching emergency thread. */
export function embeddedEmergencyThread(
  caseId: string | null,
  incident: { id: string; conversationId?: string } | null,
  matchingThread?: { id: string; sosId?: string; scope?: string; type?: string },
  finished = false,
): string | undefined {
  if (!caseId || finished || incident?.id !== caseId) return undefined;
  const canonical = nonempty(incident.conversationId);
  if (canonical) return canonical;
  const matched = matchingThread && (matchingThread.scope === 'emergency' || matchingThread.type === 'emergency') &&
    (matchingThread.sosId === caseId || matchingThread.id === `emergency-${caseId}`);
  return matched ? nonempty(matchingThread.id) : undefined;
}
