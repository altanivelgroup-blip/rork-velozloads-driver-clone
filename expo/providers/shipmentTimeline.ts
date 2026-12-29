import {
  collection,
  collectionGroup,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type Shipment } from '@/providers/ecosystem';
import type { AttachmentIntelligence, OperationalAttachment } from '@/services/operationalUpload';

/**
 * Unified per-shipment timeline event. Every signal that pertains to a single
 * shipment — status changes, uploads, AI signals, SOS events, alerts, dealer
 * updates, maintenance escalations, and messaging attachments — is normalized
 * into this shape so the HQ-style detail timeline can render a single
 * mission-critical stream.
 */
export type ShipmentTimelineKind =
  | 'lifecycle'
  | 'upload'
  | 'ai'
  | 'alert'
  | 'sos'
  | 'escalation'
  | 'maintenance'
  | 'dealer'
  | 'message';

export type ShipmentTimelineEvent = {
  id: string;
  kind: ShipmentTimelineKind;
  title: string;
  body?: string;
  at: number;
  priority: number;
  severity?: 'info' | 'attention' | 'critical';
  source: 'driver' | 'hq' | 'fleet' | 'dealer' | 'ai' | 'loads';
  attachment?: OperationalAttachment | null;
  intelligence?: AttachmentIntelligence | null;
  badge?: string;
};

type AttachmentRow = OperationalAttachment & {
  id: string;
  slot?: string;
  uploadedBy?: string;
  createdAt?: { seconds?: number } | null;
};

type SosRow = {
  id: string;
  issueType?: string;
  severity?: 'low' | 'high' | 'critical';
  status?: string;
  escalation?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
};

type MessageRow = {
  id: string;
  conversationId: string;
  conversationTitle?: string;
  senderId?: string;
  body?: string | null;
  attachment?: OperationalAttachment | null;
  createdAt?: unknown;
};

function tsToMs(v: unknown): number {
  if (!v) return Date.now();
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && v !== null && 'seconds' in (v as Record<string, unknown>)) {
    const secs = (v as { seconds?: number }).seconds;
    return typeof secs === 'number' ? secs * 1000 : Date.now();
  }
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : Date.now();
  }
  return Date.now();
}

/**
 * Realtime per-shipment operational timeline. Streams shipment lifecycle,
 * uploads, AI signals, SOS, alerts, maintenance escalations, and messaging
 * attachments tied to a single shipment into a unified, chronologically
 * ordered list. Mirrors the HQ-side audit/history architecture.
 */
export function useShipmentTimeline(shipmentId: string | undefined): {
  shipment: Shipment | null;
  events: ShipmentTimelineEvent[];
  status: 'idle' | 'loading' | 'ready';
} {
  const { user, status: authStatus } = useAuth();
  const { shipments } = useEcosystem();
  const [attachments, setAttachments] = useState<AttachmentRow[]>([]);
  const [aiEvents, setAiEvents] = useState<{ id: string; kind: string; summary: string; createdAt?: unknown }[]>([]);
  const [alerts, setAlerts] = useState<{ id: string; title: string; body?: string; severity?: 'info' | 'attention' | 'critical'; kind?: string; createdAt?: unknown }[]>([]);
  const [sos, setSos] = useState<SosRow[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle');

  const shipment = useMemo<Shipment | null>(() => {
    if (!shipmentId) return null;
    return shipments.find((s) => s.id === shipmentId) ?? null;
  }, [shipments, shipmentId]);

  useEffect(() => {
    if (authStatus !== 'authed' || !user || !shipmentId) {
      setStatus('idle');
      setAttachments([]);
      setAiEvents([]);
      setAlerts([]);
      setSos([]);
      setMessages([]);
      return;
    }
    setStatus('loading');
    const db = getFirebaseFirestore();
    const unsubs: Unsubscribe[] = [];
    const safe = (label: string, fn: () => Unsubscribe) => {
      try { unsubs.push(fn()); } catch (e) { console.log(`[shipmentTimeline] ${label} failed`, e); }
    };

    // Shipment attachments (BOL/POD/pickup/delivery/VIN/damage/evidence).
    safe('attachments', () =>
      onSnapshot(
        query(
          collection(db, 'shipments', shipmentId, 'attachments'),
          orderBy('createdAt', 'desc'),
          limit(60),
        ),
        (snap) => {
          setAttachments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttachmentRow, 'id'>) })),
          );
          setStatus('ready');
        },
        (err) => { console.log('[shipmentTimeline] attachments err', err); setStatus('ready'); },
      ),
    );

    // AI events scoped to the shipment.
    safe('aiEvents', () =>
      onSnapshot(
        query(
          collection(db, 'aiEvents'),
          where('shipmentId', '==', shipmentId),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
        (snap) => {
          setAiEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as { kind: string; summary: string; createdAt?: unknown }) })));
        },
        (err) => { console.log('[shipmentTimeline] aiEvents err', err); },
      ),
    );

    // Operational alerts for this shipment (weather, compliance, dealer, etc.).
    safe('alerts', () =>
      onSnapshot(
        query(
          collection(db, 'alerts'),
          where('shipmentId', '==', shipmentId),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
        (snap) => {
          setAlerts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as { title: string; body?: string; severity?: 'info' | 'attention' | 'critical'; kind?: string; createdAt?: unknown }) })));
        },
        (err) => { console.log('[shipmentTimeline] alerts err', err); },
      ),
    );

    // SOS events linked to this shipment.
    safe('sos', () =>
      onSnapshot(
        query(
          collection(db, 'emergencyRequests'),
          where('shipmentId', '==', shipmentId),
          orderBy('updatedAt', 'desc'),
          limit(10),
        ),
        (snap) => {
          setSos(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SosRow, 'id'>) })));
        },
        (err) => { console.log('[shipmentTimeline] sos err', err); },
      ),
    );

    // Messaging attachments tied to this shipment via conversation linkage.
    safe('messages', () => {
      let convoUnsubs: Unsubscribe[] = [];
      const top = onSnapshot(
        query(
          collection(db, 'conversations'),
          where('shipmentId', '==', shipmentId),
          limit(10),
        ),
        (snap) => {
          convoUnsubs.forEach((u) => { try { u(); } catch {} });
          convoUnsubs = [];
          const conversations = snap.docs.map((d) => ({ id: d.id, title: (d.data() as { title?: string }).title }));
          if (conversations.length === 0) {
            setMessages([]);
            return;
          }
          const acc: Record<string, MessageRow[]> = {};
          conversations.forEach((c) => {
            const inner = onSnapshot(
              query(
                collection(db, 'conversations', c.id, 'messages'),
                orderBy('createdAt', 'desc'),
                limit(20),
              ),
              (msnap) => {
                acc[c.id] = msnap.docs
                  .map((md) => {
                    const raw = md.data() as { senderId?: string; body?: string | null; attachment?: OperationalAttachment | null; createdAt?: unknown };
                    return {
                      id: md.id,
                      conversationId: c.id,
                      conversationTitle: c.title,
                      senderId: raw.senderId,
                      body: raw.body ?? null,
                      attachment: raw.attachment ?? null,
                      createdAt: raw.createdAt,
                    };
                  })
                  .filter((m) => !!m.attachment);
                setMessages(Object.values(acc).flat());
              },
              (err) => { console.log('[shipmentTimeline] convo messages err', err); },
            );
            convoUnsubs.push(inner);
          });
        },
        (err) => { console.log('[shipmentTimeline] conversations err', err); },
      );
      return () => {
        try { top(); } catch {}
        convoUnsubs.forEach((u) => { try { u(); } catch {} });
      };
    });

    // Maintenance escalations cross-referencing this shipment (fallback via collectionGroup).
    safe('maintenance-cg', () =>
      onSnapshot(
        query(
          collectionGroup(db, 'maintenance'),
          where('shipmentId', '==', shipmentId),
          limit(10),
        ),
        (snap) => {
          // Surface maintenance escalations as alert-style rows.
          const next = snap.docs.map((d) => {
            const raw = d.data() as { unit?: string; title?: string; state?: string; updatedAt?: unknown };
            return {
              id: `maint_${d.id}`,
              title: `Maintenance • ${raw.unit ?? 'unit'}`,
              body: raw.title,
              severity: (raw.state === 'Out Of Service' ? 'critical' : raw.state === 'Needs Attention' ? 'attention' : 'info') as 'info' | 'attention' | 'critical',
              kind: 'maintenance',
              createdAt: raw.updatedAt,
            };
          });
          setAlerts((prev) => {
            const filtered = prev.filter((p) => !p.id.startsWith('maint_'));
            return [...filtered, ...next];
          });
        },
        (err) => { console.log('[shipmentTimeline] maintenance-cg err', err); },
      ),
    );

    return () => { unsubs.forEach((u) => { try { u(); } catch {} }); };
  }, [authStatus, user, shipmentId]);

  const events = useMemo<ShipmentTimelineEvent[]>(() => {
    const out: ShipmentTimelineEvent[] = [];

    if (shipment) {
      // Lifecycle snapshot — current status row anchors the timeline.
      out.push({
        id: `life_${shipment.id}_${shipment.status}`,
        kind: 'lifecycle',
        title: `Status • ${shipment.status}`,
        body:
          shipment.origin && shipment.destination
            ? `${shipment.origin.city}, ${shipment.origin.state} → ${shipment.destination.city}, ${shipment.destination.state}`
            : undefined,
        at: tsToMs(shipment.updatedAt),
        priority: 10,
        severity:
          shipment.status === 'Delivered' || shipment.status === 'Completed'
            ? 'info'
            : shipment.status === 'Pickup'
            ? 'attention'
            : 'info',
        source: 'dealer',
        badge: shipment.status,
      });

      // Historical step log if HQ writes a steps array onto the shipment.
      (shipment.steps ?? []).forEach((step) => {
        if (!step.completedAt) return;
        out.push({
          id: `step_${shipment.id}_${step.key}`,
          kind: 'lifecycle',
          title: step.label,
          at: tsToMs(step.completedAt),
          priority: 9,
          severity: 'info',
          source: 'driver',
        });
      });

      if (shipment.aiReroute?.recommended) {
        out.push({
          id: `reroute_${shipment.id}`,
          kind: 'ai',
          title: 'AI reroute recommended',
          body: shipment.aiReroute.reason ?? (shipment.aiReroute.deltaMin ? `Save ~${shipment.aiReroute.deltaMin} min` : undefined),
          at: tsToMs(shipment.updatedAt) + 1,
          priority: 8,
          severity: 'attention',
          source: 'ai',
          badge: 'AI',
        });
      }

      if (shipment.bolStatus === 'uploaded') {
        out.push({
          id: `bolStatus_${shipment.id}`,
          kind: 'dealer',
          title: 'BOL synced to dealer portal',
          at: tsToMs(shipment.updatedAt) - 1,
          priority: 6,
          severity: 'info',
          source: 'dealer',
        });
      }
      if (shipment.podStatus === 'uploaded') {
        out.push({
          id: `podStatus_${shipment.id}`,
          kind: 'dealer',
          title: 'POD synced to dealer portal',
          at: tsToMs(shipment.updatedAt) - 1,
          priority: 6,
          severity: 'info',
          source: 'dealer',
        });
      }
    }

    attachments.forEach((a) => {
      const title =
        a.slot === 'bol' ? 'BOL uploaded'
        : a.slot === 'pod' ? 'POD uploaded'
        : a.slot === 'vin' ? 'VIN photo captured'
        : a.slot === 'damage' ? 'Damage photo captured'
        : a.slot === 'pickup' ? 'Pickup photo captured'
        : a.slot === 'delivery' ? 'Delivery photo captured'
        : 'Shipment evidence uploaded';
      out.push({
        id: `att_${a.id}`,
        kind: 'upload',
        title,
        body: a.intelligence?.summary,
        at: tsToMs(a.createdAt),
        priority: 7,
        severity: a.intelligence?.severity,
        source: 'driver',
        attachment: a,
        intelligence: a.intelligence,
        badge: a.slot?.toUpperCase(),
      });
    });

    aiEvents.forEach((e) => {
      out.push({
        id: `ai_${e.id}`,
        kind: 'ai',
        title:
          e.kind === 'reroute' ? 'AI reroute recommendation'
          : e.kind === 'profit-boost' ? 'AI profit boost'
          : e.kind === 'risk' ? 'AI risk signal'
          : 'AI load match',
        body: e.summary,
        at: tsToMs(e.createdAt),
        priority: 8,
        severity: e.kind === 'risk' ? 'attention' : 'info',
        source: 'ai',
        badge: 'AI',
      });
    });

    alerts.forEach((a) => {
      const isMaint = a.kind === 'maintenance' || a.id.startsWith('maint_');
      out.push({
        id: `alert_${a.id}`,
        kind: isMaint ? 'maintenance' : 'alert',
        title: a.title,
        body: a.body,
        at: tsToMs(a.createdAt),
        priority: a.severity === 'critical' ? 9 : 6,
        severity: a.severity ?? 'info',
        source: isMaint ? 'fleet' : a.kind === 'ai' ? 'ai' : 'hq',
      });
    });

    sos.forEach((s) => {
      out.push({
        id: `sos_${s.id}`,
        kind: s.escalation === 'live-agent' ? 'escalation' : 'sos',
        title: s.escalation === 'live-agent' ? 'SOS escalated to live agent' : `SOS • ${s.issueType ?? 'roadside'}`,
        body: `Status ${s.status ?? 'open'} • severity ${s.severity ?? 'high'}`,
        at: tsToMs(s.updatedAt ?? s.createdAt),
        priority: 10,
        severity: (s.severity === 'critical' || s.status === 'open') ? 'critical' : 'attention',
        source: 'hq',
        badge: 'SOS',
      });
    });

    messages.forEach((m) => {
      if (!m.attachment) return;
      out.push({
        id: `msg_${m.conversationId}_${m.id}`,
        kind: 'message',
        title: `Attachment in ${m.conversationTitle ?? 'conversation'}`,
        body: m.attachment.intelligence?.summary ?? m.body ?? undefined,
        at: tsToMs(m.createdAt),
        priority: 5,
        severity: m.attachment.intelligence?.severity ?? 'info',
        source: m.senderId === user?.uid ? 'driver' : 'hq',
        attachment: m.attachment,
        intelligence: m.attachment.intelligence ?? null,
      });
    });

    out.sort((a, b) => (b.at - a.at) || (b.priority - a.priority));
    const seen = new Set<string>();
    return out.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
  }, [shipment, attachments, aiEvents, alerts, sos, messages, user?.uid]);

  return { shipment, events, status };
}

/** Group shipment timeline events by relative day buckets. */
export function groupTimelineByDay(events: ShipmentTimelineEvent[]): { key: string; label: string; events: ShipmentTimelineEvent[] }[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = today - 86_400_000;
  const groups: Record<string, { label: string; events: ShipmentTimelineEvent[]; order: number }> = {};
  events.forEach((e) => {
    const d = new Date(e.at);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    let key: string;
    let label: string;
    if (dayStart === today) { key = 'today'; label = 'Today'; }
    else if (dayStart === yesterday) { key = 'yesterday'; label = 'Yesterday'; }
    else { key = `d_${dayStart}`; label = d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); }
    if (!groups[key]) groups[key] = { label, events: [], order: dayStart };
    groups[key].events.push(e);
  });
  return Object.entries(groups)
    .sort((a, b) => b[1].order - a[1].order)
    .map(([key, g]) => ({ key, label: g.label, events: g.events }));
}
