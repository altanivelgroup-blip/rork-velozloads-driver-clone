import { collectionGroup, limit, onSnapshot, orderBy, query, where, type Unsubscribe } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type AiEvent, type EcosystemAlert, type MaintenanceReminder, type Shipment } from '@/providers/ecosystem';
import type { AttachmentIntelligence, OperationalAttachment } from '@/services/operationalUpload';

/**
 * Unified realtime "Ecosystem Activity" event. Every operational signal in
 * VelozOS is normalized into this shape so the driver timeline can render a
 * single, intelligence-aware stream.
 */
export type ActivityKind =
  | 'upload'
  | 'shipment'
  | 'ai'
  | 'alert'
  | 'maintenance'
  | 'sos'
  | 'inspection'
  | 'dealer'
  | 'escalation';

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  title: string;
  body?: string;
  /** Higher = surfaces earlier when timestamps tie. */
  priority: number;
  /** Milliseconds since epoch; falls back to `now` for live writes pending serverTimestamp. */
  at: number;
  shipmentId?: string;
  attachment?: OperationalAttachment | null;
  intelligence?: AttachmentIntelligence | null;
  severity?: 'info' | 'attention' | 'critical';
  source: 'driver' | 'hq' | 'fleet' | 'dealer' | 'ai' | 'loads';
  route?: string;
};

type AttachmentDoc = OperationalAttachment & {
  id: string;
  parentPath: string;
  parentKind: 'shipment' | 'inspection' | 'maintenance' | 'sos' | 'document';
  shipmentId?: string;
  inspectionId?: string;
  maintenanceId?: string;
  sosId?: string;
  slot?: string;
  item?: string;
  unit?: string;
  title?: string;
  docType?: string;
  createdAt?: { seconds?: number } | null;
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
 * Hook that streams a unified realtime ecosystem activity feed.
 *
 * - Reuses the existing ecosystem listeners (shipments, alerts, aiEvents, maintenance).
 * - Adds a `collectionGroup('attachments')` listener so every BOL/POD/inspection/
 *   maintenance/SOS upload from the shared OperationalUpload pipeline streams in.
 * - Normalizes everything into one `ActivityItem` shape with intelligence pills,
 *   shipment linkage, severity, and source so the timeline UI can render
 *   uniformly regardless of origin.
 */
export function useActivityFeed(): { items: ActivityItem[]; status: 'loading' | 'ready' | 'idle' } {
  const { user, status: authStatus } = useAuth();
  const { shipments, alerts, aiEvents, maintenance } = useEcosystem();
  const [attachments, setAttachments] = useState<AttachmentDoc[]>([]);
  const [escalations, setEscalations] = useState<{ id: string; status: string; escalation: string; updatedAt?: unknown; issueType?: string }[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'idle'>('idle');

  useEffect(() => {
    if (authStatus !== 'authed' || !user) {
      setStatus('idle');
      setAttachments([]);
      setEscalations([]);
      return;
    }
    setStatus('loading');
    const db = getFirebaseFirestore();
    const uid = user.uid;
    const unsubs: Unsubscribe[] = [];

    // Unified attachments stream across every operational surface.
    try {
      const q = query(
        collectionGroup(db, 'attachments'),
        where('uploadedBy', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(40),
      );
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const next: AttachmentDoc[] = snap.docs.map((d) => {
              const raw = d.data() as Record<string, unknown>;
              const parentPath = d.ref.parent.parent?.path ?? '';
              const [collectionName, parentId] = parentPath.split('/');
              let parentKind: AttachmentDoc['parentKind'] = 'shipment';
              if (collectionName === 'inspections') parentKind = 'inspection';
              else if (collectionName === 'maintenance') parentKind = 'maintenance';
              else if (collectionName === 'emergencyRequests') parentKind = 'sos';
              else if (collectionName === 'drivers') parentKind = 'document';
              return {
                id: d.id,
                parentPath,
                parentKind,
                shipmentId: parentKind === 'shipment' ? parentId : undefined,
                inspectionId: parentKind === 'inspection' ? parentId : undefined,
                maintenanceId: parentKind === 'maintenance' ? parentId : undefined,
                sosId: parentKind === 'sos' ? parentId : undefined,
                slot: raw.slot as string | undefined,
                item: raw.item as string | undefined,
                unit: raw.unit as string | undefined,
                title: raw.title as string | undefined,
                docType: raw.docType as string | undefined,
                url: (raw.url as string) ?? '',
                storagePath: (raw.storagePath as string) ?? '',
                contentType: (raw.contentType as string) ?? 'image/jpeg',
                sizeBytes: (raw.sizeBytes as number) ?? 0,
                capturedAt: (raw.capturedAt as string) ?? new Date().toISOString(),
                intelligence: (raw.intelligence as AttachmentIntelligence) ?? {
                  label: 'general',
                  severity: 'info',
                  summary: 'Operational upload',
                  tags: [],
                },
                createdAt: raw.createdAt as { seconds?: number } | null,
              };
            });
            setAttachments(next);
            setStatus('ready');
          },
          (err) => {
            console.log('[activity] attachments listener error', err);
            setStatus('ready');
          },
        ),
      );
    } catch (e) {
      console.log('[activity] attachments subscribe failed', e);
      setStatus('ready');
    }

    // Operational escalations (SOS lifecycle changes).
    try {
      const q = query(
        collectionGroup(db, 'emergencyRequests'),
        where('driverId', '==', uid),
        orderBy('updatedAt', 'desc'),
        limit(10),
      );
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            setEscalations(
              snap.docs.map((d) => {
                const raw = d.data() as Record<string, unknown>;
                return {
                  id: d.id,
                  status: (raw.status as string) ?? 'open',
                  escalation: (raw.escalation as string) ?? 'ai-intake',
                  updatedAt: raw.updatedAt,
                  issueType: raw.issueType as string | undefined,
                };
              }),
            );
          },
          (err) => {
            // Top-level collection — fall back silently if rules block it.
            console.log('[activity] escalations listener error', err);
          },
        ),
      );
    } catch (e) {
      console.log('[activity] escalations subscribe failed', e);
    }

    return () => {
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, [authStatus, user]);

  const items = useMemo<ActivityItem[]>(() => {
    const out: ActivityItem[] = [];

    attachments.forEach((a) => {
      const at = tsToMs(a.createdAt);
      let title = 'Upload synced';
      let route: string | undefined;
      let kind: ActivityKind = 'upload';
      let source: ActivityItem['source'] = 'driver';

      if (a.parentKind === 'shipment') {
        kind = 'upload';
        title =
          a.slot === 'bol' ? 'BOL uploaded'
          : a.slot === 'pod' ? 'POD uploaded'
          : a.slot === 'vin' ? 'VIN photo captured'
          : a.slot === 'damage' ? 'Damage photo captured'
          : a.slot === 'pickup' ? 'Pickup photo captured'
          : a.slot === 'delivery' ? 'Delivery photo captured'
          : 'Shipment evidence uploaded';
        route = `/shipment-timeline?id=${a.shipmentId}`;
      } else if (a.parentKind === 'inspection') {
        kind = 'inspection';
        title = `Inspection evidence • ${a.item ?? 'item'}`;
        route = '/inspection';
      } else if (a.parentKind === 'maintenance') {
        kind = 'maintenance';
        title = `Maintenance evidence • ${a.title ?? a.unit ?? 'unit'}`;
        route = '/maintenance';
      } else if (a.parentKind === 'sos') {
        kind = 'sos';
        title = 'SOS evidence attached';
        source = 'driver';
        route = '/emergency';
      } else if (a.parentKind === 'document') {
        kind = 'upload';
        title = `Document uploaded • ${a.docType ?? 'driver doc'}`;
        route = '/documents';
      }

      out.push({
        id: `att_${a.parentPath}_${a.id}`,
        kind,
        title,
        body: a.intelligence?.summary,
        priority: 6,
        at,
        shipmentId: a.shipmentId,
        attachment: a,
        intelligence: a.intelligence,
        severity: a.intelligence?.severity,
        source,
        route,
      });
    });

    shipments.forEach((s: Shipment) => {
      out.push({
        id: `ship_${s.id}_${s.status}`,
        kind: 'shipment',
        title: `Shipment ${s.status}`,
        body: s.origin && s.destination ? `${s.origin.city}, ${s.origin.state} → ${s.destination.city}, ${s.destination.state}` : s.id,
        priority: 5,
        at: tsToMs(s.updatedAt),
        shipmentId: s.id,
        severity: s.status === 'Delivered' || s.status === 'Completed' ? 'info' : 'attention',
        source: 'dealer',
        route: `/shipment-timeline?id=${s.id}`,
      });
      if (s.aiReroute?.recommended) {
        out.push({
          id: `reroute_${s.id}`,
          kind: 'ai',
          title: 'AI reroute available',
          body: s.aiReroute.reason ?? `Save ~${s.aiReroute.deltaMin ?? 0} min`,
          priority: 7,
          at: tsToMs(s.updatedAt) + 1,
          shipmentId: s.id,
          severity: 'attention',
          source: 'ai',
          route: `/shipment-timeline?id=${s.id}`,
        });
      }
    });

    aiEvents.forEach((e: AiEvent) => {
      out.push({
        id: `ai_${e.id}`,
        kind: 'ai',
        title: e.kind === 'reroute' ? 'AI reroute recommendation' : e.kind === 'profit-boost' ? 'AI profit boost' : e.kind === 'risk' ? 'AI risk signal' : 'AI load match',
        body: e.summary,
        priority: 8,
        at: tsToMs(e.createdAt),
        shipmentId: e.shipmentId,
        severity: e.kind === 'risk' ? 'attention' : 'info',
        source: 'ai',
        route: '/(tabs)/index',
      });
    });

    alerts.forEach((a: EcosystemAlert) => {
      out.push({
        id: `alert_${a.id}`,
        kind: a.kind === 'emergency' ? 'sos' : a.kind === 'maintenance' ? 'maintenance' : 'alert',
        title: a.title,
        body: a.body,
        priority: a.severity === 'critical' ? 10 : 7,
        at: tsToMs(a.createdAt),
        severity: a.severity,
        source: a.kind === 'ai' ? 'ai' : a.kind === 'maintenance' ? 'fleet' : 'hq',
      });
    });

    maintenance.forEach((m: MaintenanceReminder) => {
      out.push({
        id: `maint_${m.id}`,
        kind: 'maintenance',
        title: `${m.unit} • ${m.title}`,
        body: `${m.due} • ${m.state}`,
        priority: m.state === 'Out Of Service' ? 9 : 5,
        at: Date.now() - 1000 * 60 * 60, // bias to "today" if no timestamp
        severity: m.state === 'Out Of Service' ? 'critical' : m.state === 'Needs Attention' ? 'attention' : 'info',
        source: 'fleet',
        route: '/maintenance',
      });
    });

    escalations.forEach((e) => {
      out.push({
        id: `esc_${e.id}_${e.escalation}`,
        kind: 'escalation',
        title: e.escalation === 'live-agent' ? 'SOS escalated to live agent' : `SOS ${e.status}`,
        body: e.issueType ? `Issue: ${e.issueType}` : undefined,
        priority: 9,
        at: tsToMs(e.updatedAt),
        severity: e.status === 'open' ? 'critical' : 'attention',
        source: 'hq',
        route: '/emergency',
      });
    });

    // Sort: most recent first, with priority breaking ties.
    out.sort((a, b) => (b.at - a.at) || (b.priority - a.priority));
    // De-dupe by id.
    const seen = new Set<string>();
    return out.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  }, [attachments, shipments, aiEvents, alerts, maintenance, escalations]);

  return { items, status };
}

/** Group activity items by relative day buckets for timestamp grouping. */
export function groupActivityByDay(items: ActivityItem[]): { key: string; label: string; items: ActivityItem[] }[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = today - 86_400_000;
  const groups: Record<string, { label: string; items: ActivityItem[]; order: number }> = {};
  items.forEach((item) => {
    const d = new Date(item.at);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    let key: string;
    let label: string;
    if (dayStart === today) { key = 'today'; label = 'Today'; }
    else if (dayStart === yesterday) { key = 'yesterday'; label = 'Yesterday'; }
    else { key = `d_${dayStart}`; label = d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }); }
    if (!groups[key]) groups[key] = { label, items: [], order: dayStart };
    groups[key].items.push(item);
  });
  return Object.entries(groups)
    .sort((a, b) => b[1].order - a[1].order)
    .map(([key, g]) => ({ key, label: g.label, items: g.items }));
}
