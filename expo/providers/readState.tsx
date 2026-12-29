import createContextHook from '@nkzw/create-context-hook';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/providers/auth';
import { useActivityFeed, type ActivityItem } from '@/providers/activityFeed';
import { useEcosystem, type Conversation } from '@/providers/ecosystem';

/**
 * Read-state architecture for unread/new-event badges.
 *
 * Tracks last-seen timestamps per surface so the existing realtime
 * activity feed and shipment timeline can derive lightweight unread
 * indicators without re-querying Firestore. Persisted per-user via
 * AsyncStorage so awareness survives cold starts.
 */
export type ReadStateSnapshot = {
  activityLastSeen: number;
  shipments: Record<string, number>;
  conversations: Record<string, number>;
  emergencies: Record<string, number>;
};

const EMPTY: ReadStateSnapshot = { activityLastSeen: 0, shipments: {}, conversations: {}, emergencies: {} };

function storageKey(uid: string): string {
  return `velozdrive:readState:${uid}`;
}

export const [ReadStateProvider, useReadState] = createContextHook(() => {
  const { user } = useAuth();
  const uid = user?.uid;
  const [snapshot, setSnapshot] = useState<ReadStateSnapshot>(EMPTY);
  const [hydrated, setHydrated] = useState<boolean>(false);

  // Hydrate on auth change.
  useEffect(() => {
    let cancelled = false;
    setHydrated(false);
    if (!uid) {
      setSnapshot(EMPTY);
      setHydrated(true);
      return () => {
        cancelled = true;
      };
    }
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey(uid));
        if (cancelled) return;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<ReadStateSnapshot>;
          setSnapshot({
            activityLastSeen: Number(parsed.activityLastSeen) || 0,
            shipments: parsed.shipments && typeof parsed.shipments === 'object' ? parsed.shipments : {},
            conversations: parsed.conversations && typeof parsed.conversations === 'object' ? parsed.conversations : {},
            emergencies: parsed.emergencies && typeof parsed.emergencies === 'object' ? parsed.emergencies : {},
          });
        } else {
          setSnapshot(EMPTY);
        }
      } catch (e) {
        console.log('[readState] hydrate failed', e);
        setSnapshot(EMPTY);
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const persist = useCallback(
    async (next: ReadStateSnapshot) => {
      if (!uid) return;
      try {
        await AsyncStorage.setItem(storageKey(uid), JSON.stringify(next));
      } catch (e) {
        console.log('[readState] persist failed', e);
      }
    },
    [uid],
  );

  const markActivityRead = useCallback(
    (at?: number) => {
      setSnapshot((prev) => {
        const next: ReadStateSnapshot = { ...prev, activityLastSeen: at ?? Date.now() };
        persist(next).catch(() => {});
        return next;
      });
    },
    [persist],
  );

  const markConversationRead = useCallback(
    (conversationId: string, at?: number) => {
      if (!conversationId) return;
      setSnapshot((prev) => {
        const next: ReadStateSnapshot = {
          ...prev,
          conversations: { ...prev.conversations, [conversationId]: at ?? Date.now() },
        };
        persist(next).catch(() => {});
        return next;
      });
    },
    [persist],
  );

  const markShipmentRead = useCallback(
    (shipmentId: string, at?: number) => {
      if (!shipmentId) return;
      setSnapshot((prev) => {
        const next: ReadStateSnapshot = {
          ...prev,
          shipments: { ...prev.shipments, [shipmentId]: at ?? Date.now() },
        };
        persist(next).catch(() => {});
        return next;
      });
    },
    [persist],
  );

  const markEmergencyRead = useCallback(
    (sosId: string, at?: number) => {
      if (!sosId) return;
      setSnapshot((prev) => {
        const next: ReadStateSnapshot = {
          ...prev,
          emergencies: { ...prev.emergencies, [sosId]: at ?? Date.now() },
        };
        persist(next).catch(() => {});
        return next;
      });
    },
    [persist],
  );

  const reset = useCallback(() => {
    setSnapshot(EMPTY);
    persist(EMPTY).catch(() => {});
  }, [persist]);

  /**
   * Bulk-clear unread state across the ecosystem in one optimistic write.
   * Every derived hook (activity, shipments, conversations, messaging)
   * reads from the same snapshot, so a single call propagates instantly
   * to the dashboard, header, Messages tab, and timeline.
   */
  const markAllRead = useCallback(
    (opts?: {
      activity?: boolean;
      conversationIds?: string[];
      shipmentIds?: string[];
      emergencyIds?: string[];
      at?: number;
    }) => {
      const at = opts?.at ?? Date.now();
      setSnapshot((prev) => {
        const nextConvos = { ...prev.conversations };
        if (opts?.conversationIds?.length) {
          for (const id of opts.conversationIds) nextConvos[id] = at;
        }
        const nextShipments = { ...prev.shipments };
        if (opts?.shipmentIds?.length) {
          for (const id of opts.shipmentIds) nextShipments[id] = at;
        }
        const nextEmergencies = { ...prev.emergencies };
        if (opts?.emergencyIds?.length) {
          for (const id of opts.emergencyIds) nextEmergencies[id] = at;
        }
        const next: ReadStateSnapshot = {
          activityLastSeen: opts?.activity === false ? prev.activityLastSeen : at,
          conversations: nextConvos,
          shipments: nextShipments,
          emergencies: nextEmergencies,
        };
        persist(next).catch(() => {});
        return next;
      });
    },
    [persist],
  );

  return useMemo(
    () => ({
      snapshot,
      hydrated,
      activityLastSeen: snapshot.activityLastSeen,
      shipments: snapshot.shipments,
      conversations: snapshot.conversations,
      emergencies: snapshot.emergencies,
      markActivityRead,
      markShipmentRead,
      markConversationRead,
      markEmergencyRead,
      markAllRead,
      reset,
    }),
    [snapshot, hydrated, markActivityRead, markShipmentRead, markConversationRead, markEmergencyRead, markAllRead, reset],
  );
});

/** Item-level helper: did this item arrive after the surface was last read? */
export function isItemUnread(at: number, lastSeen: number): boolean {
  return at > lastSeen;
}

/** Derived hook: unread activity count + top unread item, against the live feed. */
export function useActivityUnread(): {
  count: number;
  top?: ActivityItem;
  hasCritical: boolean;
} {
  const { items } = useActivityFeed();
  const { activityLastSeen } = useReadState();
  return useMemo(() => {
    const unread = items.filter((i) => isItemUnread(i.at, activityLastSeen));
    return {
      count: unread.length,
      top: unread[0],
      hasCritical: unread.some((i) => i.severity === 'critical'),
    };
  }, [items, activityLastSeen]);
}

export type ShipmentUnread = {
  count: number;
  hasCritical: boolean;
  hasAttention: boolean;
  topTitle?: string;
  topKind?: ActivityItem['kind'];
  lastEventAt?: number;
};

/** Derived hook: unread events scoped to a single shipment lane. */
export function useShipmentUnread(shipmentId?: string): ShipmentUnread {
  const { items } = useActivityFeed();
  const { shipments } = useReadState();
  return useMemo<ShipmentUnread>(() => {
    if (!shipmentId) return { count: 0, hasCritical: false, hasAttention: false };
    const lastSeen = shipments[shipmentId] ?? 0;
    const scoped = items.filter((i) => i.shipmentId === shipmentId && isItemUnread(i.at, lastSeen));
    if (scoped.length === 0) return { count: 0, hasCritical: false, hasAttention: false };
    const top = scoped[0];
    return {
      count: scoped.length,
      hasCritical: scoped.some((i) => i.severity === 'critical'),
      hasAttention: scoped.some((i) => i.severity === 'attention'),
      topTitle: top.title,
      topKind: top.kind,
      lastEventAt: top.at,
    };
  }, [items, shipments, shipmentId]);
}

/** Normalize a Firestore Timestamp (or ms number/Date) into millis. */
export function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  const v = value as { toMillis?: () => number; seconds?: number };
  if (typeof v.toMillis === 'function') {
    try { return v.toMillis(); } catch { return 0; }
  }
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return 0;
}

export type ConversationUnread = {
  unread: boolean;
  lastEventAt: number;
  severity: 'info' | 'attention' | 'critical';
};

/**
 * Per-conversation unread state.
 * A conversation is unread when its `updatedAt` is newer than the last seen
 * timestamp AND the latest sender was not the current driver. Severity is
 * inferred from the conversation scope so SOS/roadside threads bubble red.
 */
export function useConversationUnread(conversation?: Conversation, uid?: string): ConversationUnread {
  const { conversations } = useReadState();
  return useMemo<ConversationUnread>(() => {
    if (!conversation) return { unread: false, lastEventAt: 0, severity: 'info' };
    const lastEventAt = toMillis(conversation.updatedAt);
    const lastSeen = conversations[conversation.id] ?? 0;
    const fromOther = conversation.lastSenderId && conversation.lastSenderId !== uid;
    const baseUnread = !!fromOther && lastEventAt > lastSeen;
    const serverUnread = (conversation.unread ?? 0) > 0 && (!lastEventAt || lastEventAt > lastSeen);
    const unread = baseUnread || serverUnread;
    const severity: ConversationUnread['severity'] = conversation.scope === 'emergency' || conversation.scope === 'roadside'
      ? 'critical'
      : conversation.scope === 'dispatch' || conversation.scope === 'hq' || conversation.scope === 'shipper'
      ? 'attention'
      : 'info';
    return { unread, lastEventAt, severity };
  }, [conversation, conversations, uid]);
}

export type MessagingUnread = {
  count: number;
  hasCritical: boolean;
  hasAttention: boolean;
  topTitle?: string;
  topConversationId?: string;
};

/** Aggregate unread state across all driver conversations. */
export function useMessagingUnread(): MessagingUnread {
  const { conversations: convos } = useEcosystem();
  const { conversations: seen } = useReadState();
  // We don't have uid here without re-importing auth; the caller already filters
  // by participants, so we treat any conversation whose lastSender != self proxy
  // (we accept all and rely on conversation.unread when seeded by server).
  return useMemo<MessagingUnread>(() => {
    const rows = convos.filter((c) => {
      const lastEventAt = toMillis(c.updatedAt);
      const lastSeen = seen[c.id] ?? 0;
      return lastEventAt > lastSeen || ((c.unread ?? 0) > 0 && (!lastEventAt || lastEventAt > lastSeen));
    });
    if (rows.length === 0) return { count: 0, hasCritical: false, hasAttention: false };
    const ranked = [...rows].sort((a, b) => {
      const rank = (s: Conversation['scope']) => s === 'emergency' ? 3 : s === 'roadside' ? 2 : s === 'dispatch' || s === 'hq' || s === 'shipper' ? 1 : 0;
      const aRank = rank(a.scope);
      const bRank = rank(b.scope);
      if (aRank !== bRank) return bRank - aRank;
      return toMillis(b.updatedAt) - toMillis(a.updatedAt);
    });
    const hasCritical = rows.some((c) => c.scope === 'emergency' || c.scope === 'roadside');
    const hasAttention = rows.some((c) => c.scope === 'dispatch' || c.scope === 'hq' || c.scope === 'shipper');
    return {
      count: rows.length,
      hasCritical,
      hasAttention,
      topTitle: ranked[0].title,
      topConversationId: ranked[0].id,
    };
  }, [convos, seen]);
}
