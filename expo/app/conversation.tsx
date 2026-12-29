import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AlertCircle,
  Brain,
  ShieldAlert,
  CheckCheck,
  ChevronRight,
  Clock,
  Headphones,
  ImagePlus,
  Radio,
  Route as RouteIcon,
  Send,
  ShieldCheck,
  Truck,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LiveDot, Pill, Screen, SystemEvent, TypingPulse, getUiStyles } from '@/components/ui';

import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type Conversation, type ConversationMessage } from '@/providers/ecosystem';
import { useEmergencyConversationId } from '@/providers/emergencyCommand';
import { useReadState, toMillis } from '@/providers/readState';
import { deliveryAckKeys, mergeThreadMessages, messageDeliveredToShipper, planShipmentConversation, retainPendingBubble, shipperDeliveryCollection, threadKind, threadListenSources, type MessageCollection } from '@/utils/shipmentConversation';
import { useLanguage } from '@/providers/language';

type SystemKind =
  | 'vin-verified'
  | 'vin-mismatch'
  | 'telemetry'
  | 'ai-backhaul'
  | 'pickup-auth'
  | 'escalation'
  | 'status'
  | 'generic';

type SystemRender = {
  kind: SystemKind;
  label: string;
  detail?: string;
  tone: 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';
  icon: LucideIcon;
};

type MessageDocData = Omit<ConversationMessage, 'id'> & {
  text?: string | null;
  message?: string | null;
  sentAt?: unknown;
  timestamp?: unknown;
  updatedAt?: unknown;
};

const SCOPE_METAVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  dealer: { color: palette.blue, label: 'Dealer', icon: Truck },
  shipper: { color: palette.cyan, label: 'Shipper', icon: Truck },
  dispatch: { color: palette.purple, label: 'Dispatch', icon: Headphones },
  // Legacy alias — older shipment threads created before the platform
  // alignment used `hq`. Kept so historical conversations still render with
  // the correct metadata instead of falling back to the default.
  hq: { color: palette.purple, label: 'Dispatch', icon: Headphones },
  fleet: { color: palette.green, label: 'Fleet Ops', icon: Radio },
  roadside: { color: palette.red, label: 'Roadside', icon: Zap },
  emergency: { color: palette.red, label: 'Emergency Ops', icon: ShieldAlert },
  support: { color: palette.cyan, label: 'Support', icon: Headphones },
  organization: { color: palette.green, label: 'Organization', icon: Radio },
}; });

/**
 * Classify a message body into an operational system event. Senders prefix
 * `body` with `[sys:kind]` (e.g. `[sys:vin-verified] VIN 1HGCM82633A123456`)
 * or any message authored by `senderId === 'system'` will be rendered as a
 * tactical inline event rather than a chat bubble.
 */
function classifySystem(body: string | undefined): SystemRender | null {
  if (!body) return { kind: 'generic', label: 'System event', tone: 'cyan', icon: Zap };
  const match = body.match(/^\[sys:([a-z-]+)\]\s*(.*)$/i);
  const kind = (match?.[1] ?? 'generic') as SystemKind;
  const detail = match?.[2] ?? body;
  switch (kind) {
    case 'vin-verified':
      return { kind, label: 'VIN verification complete', detail, tone: 'green', icon: ShieldCheck };
    case 'vin-mismatch':
      return { kind, label: 'VIN mismatch flagged', detail, tone: 'red', icon: ShieldCheck };
    case 'telemetry':
      return { kind, label: 'Telemetry activated', detail, tone: 'cyan', icon: Radio };
    case 'ai-backhaul':
      return { kind, label: 'AI backhaul opportunity', detail, tone: 'purple', icon: Brain };
    case 'pickup-auth':
      return { kind, label: 'Pickup authorization confirmed', detail, tone: 'green', icon: ShieldCheck };
    case 'escalation':
      return { kind, label: 'HQ escalation initiated', detail, tone: 'red', icon: Zap };
    case 'status':
      return { kind, label: 'Operational status update', detail, tone: 'blue', icon: RouteIcon };
    default:
      return { kind: 'generic', label: 'System event', detail, tone: 'cyan', icon: Zap };
  }
}

function formatTimestamp(ts: unknown): string {
  const ms = toMillis(ts);
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function normalizeMessageDoc(id: string, data: MessageDocData): ConversationMessage {
  return {
    ...data,
    id,
    body: data.body ?? data.text ?? data.message ?? undefined,
    createdAt: data.createdAt ?? data.sentAt ?? data.timestamp ?? data.updatedAt,
    clientMessageId: typeof data.clientMessageId === 'string' ? data.clientMessageId : undefined,
  };
}

function messageSortKey(message: ConversationMessage): number {
  return toMillis(message.createdAt);
}

export default function ConversationScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  return <ConversationWorkspace conversationId={typeof params.id === 'string' ? params.id : ''} />;
}

/** Same conversation, transport, composer and outbox in either presentation.
 * Embedded emergency conversations always receive a verified case/thread id. */
export function ConversationWorkspace({ conversationId, embeddedCaseId }: {
  conversationId: string;
  embeddedCaseId?: string;
}) {
  const embedded = !!embeddedCaseId;
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const SCOPE_META = SCOPE_METAVariants[appearanceMode];
  const local = localVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const { user } = useAuth();
  const router = useRouter();
  const { sendMessage, markConversationRead, pickAndUploadAttachment, conversations, ensureEmergencyConversation, ensureShipmentConversation, shipments } = useEcosystem();
  const { markConversationRead: markConversationReadLocal } = useReadState();

  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [input, setInput] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [synced, setSynced] = useState<boolean>(!embedded);
  // Optimistic outbox — pending messages render immediately, are reconciled
  // when the snapshot lands, and remain tappable for retry on failure.
  type Pending = { id: string; body: string; status: 'sending' | 'failed'; createdAt: number; delivery: MessageCollection };
  const [pending, setPending] = useState<Pending[]>([]);
  const deliveryRef = useRef<MessageCollection>('messages');
  const [shipperAck, setShipperAck] = useState<{ conversationId: string; docIds: string[]; clientIds: string[] }>({ conversationId: '', docIds: [], clientIds: [] });

  const shipmentKey = conversationId.replace(/^(?:dispatch|hq|driver_shipper)-/, '');
  const linkedShipment = useMemo(
    () => shipments.find((shipment) => shipment.id === shipmentKey || (shipment.loadNumber != null && shipment.loadNumber === shipmentKey)),
    [shipments, shipmentKey],
  );
  const sharedPlan = useMemo(
    () => (!embedded && linkedShipment && user?.uid ? planShipmentConversation(linkedShipment, user.uid) : null),
    [embedded, linkedShipment, user?.uid],
  );
  const sharedConversationId = sharedPlan?.recipientIsCreator ? sharedPlan.conversationId : null;
  const chat = useMemo(
    () => conversations.find((c) => c.id === (sharedConversationId ?? conversationId)) ?? conversations.find((c) => c.id === conversationId),
    [conversations, conversationId, sharedConversationId],
  );
  const isEmergencyConversation = embedded || conversationId.startsWith('emergency-') || chat?.scope === 'emergency' || chat?.type === 'emergency';
  // For emergency conversations, the route id may be the local fallback
  // `emergency-${sosId}` while the backend assigned a different
  // `conversationId`. Resolve the actual canonical conversation id so Driver
  // and HQ read/write the same document.
  const emergencySosId = embeddedCaseId ?? (isEmergencyConversation ? (chat?.sosId ?? conversationId.replace(/^emergency-/, '')) : null);
  const lookup = useEmergencyConversationId(embedded ? null : emergencySosId);
  const resolvingEmergencyId = !embedded && lookup.loading;
  const effectiveConversationId = embedded ? conversationId : isEmergencyConversation && lookup.conversationId
    ? lookup.conversationId
    : (sharedConversationId ?? conversationId);
  const emergencyFocused = useRef(false);
  const observedEmergencyRead = useRef<{ id: string; at: number } | null>(null);
  useFocusEffect(useCallback(() => {
    emergencyFocused.current = true;
    const observed = observedEmergencyRead.current;
    if (!embedded && isEmergencyConversation && observed?.id === effectiveConversationId && observed.at > 0) {
      markConversationReadLocal(effectiveConversationId, observed.at);
    }
    return () => { emergencyFocused.current = false; };
  }, [embedded, isEmergencyConversation, effectiveConversationId, markConversationReadLocal]));
  const markEmbeddedRead = useCallback(() => {
    const observed = observedEmergencyRead.current;
    if (embedded && observed?.id === effectiveConversationId && observed.at > 0) markConversationReadLocal(effectiveConversationId, observed.at);
  }, [embedded, effectiveConversationId, markConversationReadLocal]);
  const activeShipperAck = shipperAck.conversationId === effectiveConversationId ? shipperAck : { docIds: [], clientIds: [] };
  const effectiveScope: Conversation['scope'] = isEmergencyConversation ? 'emergency' : (sharedPlan?.recipientIsCreator ? sharedPlan.scope : (chat?.scope ?? 'hq'));
  const listenKind = threadKind(effectiveConversationId, {
    type: isEmergencyConversation ? 'emergency' : chat?.type,
    scope: isEmergencyConversation ? 'emergency' : (sharedPlan?.recipientIsCreator ? 'shipper' : chat?.scope),
  });
  const meta = SCOPE_META[effectiveScope] ?? SCOPE_META.hq;
  const ScopeIcon = meta.icon;
  const isEmergency = effectiveScope === 'emergency';
  // SOS links can open before the conversation doc hydrates locally. Treat any
  // `emergency-*` route as canonical Emergency Command metadata so it never
  // falls back to the legacy HQ/Dispatch label while Firestore catches up.
  const destinationLabel = isEmergencyConversation ? t('Emergency Command') : (sharedPlan?.recipientIsCreator ? sharedPlan.ownerLabel : (chat?.ownerLabel ?? meta.label));

  const ensuredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sharedPlan?.recipientIsCreator || ensuredRef.current === sharedPlan.conversationId) return;
    ensuredRef.current = sharedPlan.conversationId;
    ensureShipmentConversation(sharedPlan.shipmentId, 'shipper', {
      peerId: sharedPlan.peerId,
      title: sharedPlan.title,
      ownerLabel: sharedPlan.ownerLabel,
    }).catch((e) => {
      console.log('[conversation] ensure shared thread failed', e);
      ensuredRef.current = null;
    });
  }, [ensureShipmentConversation, sharedPlan]);
  const badgeLabel = isEmergencyConversation ? 'SOS' : destinationLabel;
  const title = isEmergencyConversation ? t('Emergency Command') : (chat?.title ?? t(destinationLabel));
  const composerPlaceholder = isEmergencyConversation
    ? t('Message Emergency Command...')
    : `${t('Message')} ${t(destinationLabel)}…`;

  // Subtle inbound-sync pulse on the header — fires briefly when a new
  // remote message lands so the thread feels "live" without a typing channel.
  const syncAnim = useRef(new Animated.Value(0)).current;
  const lastIncomingRef = useRef<number>(0);
  const triggerSyncFlash = useCallback(() => {
    syncAnim.setValue(0);
    Animated.timing(syncAnim, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [syncAnim]);

  useEffect(() => {
    if (!effectiveConversationId) return;
    const db = getFirebaseFirestore();
    const sources = threadListenSources(listenKind);
    const buckets: Record<string, ConversationMessage[]> = {};
    const failed = new Set<string>();
    const unsubs: Unsubscribe[] = [];
    const publish = () => {
      const observed = (Object.entries(buckets) as [MessageCollection, ConversationMessage[]][]).flatMap(
        ([collection, rows]) => rows.map((row) => ({ ...row, collection })),
      );
      const next = mergeThreadMessages(observed, user?.uid);
      setMessages(next);
      const delivery = shipperDeliveryCollection(listenKind);
      deliveryRef.current = delivery;
      setShipperAck({ conversationId: effectiveConversationId, ...deliveryAckKeys(observed, listenKind === 'shipper' ? 'messages' : delivery) });
      // Only the top-level shipper write clears the outbox. A nested copy does not.
      setPending((prev) => prev.filter((p) => retainPendingBubble(p, listenKind, observed, user?.uid, p.delivery)));
      const newestMs = next[0] ? toMillis(next[0].createdAt) : 0;
      if (newestMs > lastIncomingRef.current && next[0]?.senderId !== user?.uid) {
        triggerSyncFlash();
      }
      lastIncomingRef.current = newestMs;
    };
    for (const source of sources) {
      const messagesQuery = source === 'messages'
        ? query(collection(db, 'messages'), where('conversationId', '==', effectiveConversationId))
        : query(collection(db, 'conversations', effectiveConversationId, 'messages'), limit(50));
      try {
        unsubs.push(onSnapshot(
          messagesQuery,
          { includeMetadataChanges: isEmergencyConversation },
          (snap) => {
            failed.delete(source);
            buckets[source] = snap.docs
              .map((d) => normalizeMessageDoc(d.id, d.data() as MessageDocData))
              .sort((a, b) => messageSortKey(b) - messageSortKey(a));
            if (source === 'messages') {
              setSynced(!embedded || !snap.metadata.fromCache);
              if (isEmergencyConversation && !snap.metadata.fromCache) {
                const at = snap.docs.reduce((latest, d) => d.metadata.hasPendingWrites ? latest : Math.max(latest, toMillis(normalizeMessageDoc(d.id, d.data() as MessageDocData).createdAt)), 0);
                observedEmergencyRead.current = { id: effectiveConversationId, at };
                if (!embedded && at > 0 && emergencyFocused.current) markConversationReadLocal(effectiveConversationId, at);
              }
            }
            publish();
          },
          (err) => {
            console.log('[conversation] snapshot error', source, effectiveConversationId, err);
            failed.add(source);
            if (source === 'messages') setSynced(false);
            else if (failed.size >= sources.length) setSynced(false);
          },
        ));
      } catch (e) {
        console.log('[conversation] listener failed', source, e);
        failed.add(source);
        if (failed.size >= sources.length) setSynced(false);
      }
    }
    if (!embedded) {
      markConversationRead(effectiveConversationId).catch(() => {});
      if (!isEmergencyConversation) markConversationReadLocal(effectiveConversationId);
    }
    return () => {
      unsubs.forEach((unsub) => {
        try { unsub(); } catch { /* already closed */ }
      });
    };
  }, [effectiveConversationId, listenKind, markConversationRead, markConversationReadLocal, triggerSyncFlash, user?.uid, isEmergencyConversation, embedded]);

  const ensureEmergencyParentIfNeeded = useCallback(async (): Promise<void> => {
    // If the conversation doc already exists with emergency scope/type, the
    // parent is already there — nothing to ensure.
    if (chat?.scope === 'emergency' || chat?.type === 'emergency') return;
    if (!isEmergencyConversation || !emergencySosId) return;
    await ensureEmergencyConversation(emergencySosId);
  }, [chat?.scope, chat?.type, emergencySosId, ensureEmergencyConversation, isEmergencyConversation]);

  const sendBody = useCallback(
    async (body: string, pendingId: string, requested: MessageCollection) => {
      const delivery: MessageCollection = listenKind === 'shipper' ? 'messages' : requested;
      try {
        await ensureEmergencyParentIfNeeded();
        await sendMessage(effectiveConversationId, body, null, {
          clientMessageId: pendingId,
          deliveryCollection: delivery,
        });
        // Snapshot reconciler will drop the pending entry once the delivery
        // write is visible. Retry reuses pendingId, so it cannot duplicate.
      } catch (e) {
        console.log('[conversation] send failed', e);
        setPending((prev) => prev.map((p) => (p.id === pendingId ? { ...p, status: 'failed' } : p)));
      }
    },
    [effectiveConversationId, ensureEmergencyParentIfNeeded, listenKind, sendMessage],
  );

  const handleSend = useCallback(async () => {
    if (!effectiveConversationId || sending || !input.trim()) return;
    if ((isEmergencyConversation && resolvingEmergencyId) || (embedded && !synced)) return;
    if (embedded) markEmbeddedRead();
    const body = input.trim();
    const delivery: MessageCollection = listenKind === 'shipper' ? 'messages' : deliveryRef.current;
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setInput('');
    setPending((prev) => [{ id: pendingId, body, status: 'sending', delivery, createdAt: Date.now() }, ...prev]);
    setSending(true);
    await sendBody(body, pendingId, delivery);
    setSending(false);
  }, [effectiveConversationId, isEmergencyConversation, listenKind, resolvingEmergencyId, sending, input, sendBody, embedded, synced, markEmbeddedRead]);

  const retryPending = useCallback(
    async (id: string) => {
      if (embedded && !synced) return;
      const target = pending.find((p) => p.id === id);
      if (!target) return;
      setPending((prev) => prev.map((p) => (p.id === id ? { ...p, status: 'sending' } : p)));
      await sendBody(target.body, id, target.delivery);
    },
    [pending, sendBody, embedded, synced],
  );

  const handleAttach = useCallback(async () => {
    if (isEmergencyConversation || !effectiveConversationId || uploading || !user) return;
    if (embedded && !synced) return;
    try {
      setUploading(true);
      const att = await pickAndUploadAttachment({
        kind: 'message',
        driverId: user.uid,
        conversationId: effectiveConversationId,
      });
      if (att) {
        await ensureEmergencyParentIfNeeded();
        await sendMessage(effectiveConversationId, '', att, {
          clientMessageId: `attach-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          deliveryCollection: listenKind === 'shipper' ? 'messages' : deliveryRef.current,
        });
      }
    } catch (e) {
      console.log('[conversation] attach failed', e);
    } finally {
      setUploading(false);
    }
  }, [effectiveConversationId, isEmergencyConversation, listenKind, uploading, user, pickAndUploadAttachment, ensureEmergencyParentIfNeeded, sendMessage, embedded, synced]);

  const openShipment = useCallback(() => {
    if (chat?.shipmentId) {
      router.push(`/shipment-timeline?id=${chat.shipmentId}` as never);
    }
  }, [chat?.shipmentId, router]);

  // Peer "typing" heuristic: if the most recent inbound message arrived in
  // the last 6s and the peer is non-self, show the typing pulse. This is a
  // lightweight presence cue with no extra Firestore traffic.
  const showTyping = useMemo(() => {
    const newest = messages[0];
    if (!newest || newest.senderId === user?.uid || newest.senderId === 'system') return false;
    const ms = toMillis(newest.createdAt);
    if (!ms) return false;
    return Date.now() - ms < 6000;
  }, [messages, user?.uid]);

  const peerColor = meta.color;

  const conversationContent = (
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={embedded ? 0 : 90}
      >
        {/* Contextual operational header — replaces the flat title with a
            tactical chip row (scope badge, presence, sync state, shipment link). */}
        <View style={local.header}>
          <LinearGradient
            colors={[`${peerColor}22`, 'transparent']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 2,
              backgroundColor: palette.cyan,
              opacity: syncAnim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.9, 0] }),
              shadowColor: palette.cyan,
              shadowOpacity: 0.9,
              shadowRadius: 8,
            }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[local.scopeIcon, { backgroundColor: `${peerColor}22`, borderColor: `${peerColor}66` }]}>
              <ScopeIcon color={peerColor} size={18} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={local.headerTitle} numberOfLines={1}>{title}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
                <LiveDot tone={synced ? 'green' : 'yellow'} size={5} />
                <Text style={local.headerMeta}>
                  {isEmergency ? t(embedded && !synced ? "Connecting to Emergency Ops…" : "Live Emergency Operations") : `${t(destinationLabel)} • ${t(synced ? 'Synced' : 'Reconnecting')}`}
                </Text>
              </View>
            </View>
            {embedded ? <Pressable accessibilityRole="button" accessibilityLabel={t('Mark emergency messages read')} onPress={markEmbeddedRead} style={{ padding: 6 }}>
              <Text style={{ color: palette.cyan, fontSize: 12, fontWeight: '900' }}>{t('Mark read')}</Text>
            </Pressable> : <Pill label={badgeLabel} color={peerColor} />}
          </View>
          {!embedded && chat?.shipmentId ? (
            <Pressable onPress={openShipment} style={({ pressed }) => [local.shipmentChip, { opacity: pressed ? 0.7 : 1 }]}>
              <RouteIcon color={palette.cyan} size={13} />
              <Text style={local.shipmentText} numberOfLines={1}>{t("Linked shipment •")} {chat.shipmentId}
              </Text>
              <ChevronRight color={palette.chromeMuted} size={14} />
            </Pressable>
          ) : null}
        </View>

        {resolvingEmergencyId ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={palette.cyan} />
            <Text style={[styles.muted, { marginTop: 12 }]}>{t('Connecting to Emergency Ops…')}</Text>
          </View>
        ) : (
        <FlatList
          style={embedded ? { flex: 1 } : undefined}
          keyboardShouldPersistTaps={embedded ? "handled" : undefined}
          inverted
          data={[...pending.map((p) => ({ __pending: true as const, ...p })), ...messages.map((m) => ({ __pending: false as const, ...m }))]}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 8 }}
          ListHeaderComponent={showTyping ? (
            <View style={{ paddingTop: 6, paddingBottom: 2 }}>
              <TypingPulse tone="cyan" />
            </View>
          ) : null}
          renderItem={({ item, index }) => {
            // Optimistic pending bubble — tappable to retry on failure.
            if ('__pending' in item && item.__pending) {
              const failed = item.status === 'failed';
              return (
                <Pressable
                  onPress={failed ? () => retryPending(item.id) : undefined}
                  style={{ alignItems: 'flex-end' }}
                >
                  <View
                    style={{
                      maxWidth: '82%',
                      borderRadius: 18,
                      padding: 12,
                      overflow: 'hidden',
                      opacity: failed ? 0.85 : 0.65,
                      borderWidth: failed ? 1 : 0,
                      borderColor: failed ? palette.red : 'transparent',
                    }}
                  >
                    <LinearGradient
                      colors={failed ? [legacyColor(appearanceMode, 'rgba(220,38,38,0.25)'), legacyColor(appearanceMode, 'rgba(220,38,38,0.45)')] : [legacyColor(appearanceMode, '#0E5BE0'), legacyColor(appearanceMode, '#1268F3')]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <Text style={{ color: failed ? palette.white : palette.onAccent, fontWeight: '600', fontSize: 15, lineHeight: 20 }}>
                      {item.body}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 4 }}>
                    {failed ? <AlertCircle color={palette.red} size={11} /> : <Clock color={palette.chromeMuted} size={11} />}
                    <Text style={{ color: failed ? palette.red : palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 }}>
                      {failed ? t("FAILED • TAP TO RETRY") : t("SENDING…")}
                    </Text>
                  </View>
                </Pressable>
              );
            }
            const isSystem = item.senderId === 'system' || /^\[sys:/i.test(item.body ?? '');
            const ts = formatTimestamp(item.createdAt);

            if (isSystem) {
              const evt = classifySystem(item.body);
              return (
                <SystemEvent
                  label={evt?.label ?? 'System event'}
                  detail={evt?.detail}
                  tone={evt?.tone ?? 'cyan'}
                  icon={evt?.icon}
                  timestamp={ts}
                />
              );
            }

            const mine = item.senderId === user?.uid;
            // SYNCED only after the shipper-readable write is in the snapshot.
            const isNewestMine = mine && index === 0 && messageDeliveredToShipper(listenKind, item, activeShipperAck);
            return (
              <View style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
                <View
                  style={{
                    maxWidth: '82%',
                    borderRadius: 18,
                    padding: 12,
                    overflow: 'hidden',
                    borderWidth: mine ? 0 : 1,
                    borderColor: palette.hairline,
                    backgroundColor: mine ? 'transparent' : legacyColor(appearanceMode, 'rgba(15,26,46,0.78)'),
                  }}
                >
                  {mine ? (
                    <LinearGradient
                      colors={[legacyColor(appearanceMode, '#0E5BE0'), legacyColor(appearanceMode, '#1268F3')]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                  ) : null}
                  {item.attachment ? (
                    <Image
                      source={{ uri: item.attachment.url }}
                      style={{ width: 220, height: 160, borderRadius: 12, marginBottom: item.body ? 8 : 0 }}
                    />
                  ) : null}
                  {item.body ? (
                    <Text style={{ color: mine ? palette.onAccent : palette.white, fontWeight: '600', fontSize: 15, lineHeight: 20 }}>
                      {item.body}
                    </Text>
                  ) : null}
                  {item.attachment?.intelligence?.summary ? (
                    <Text
                      style={{
                        color: mine ? legacyColor(appearanceMode, '#D9E8FF') : palette.chromeMuted,
                        fontSize: 11,
                        marginTop: 6,
                        fontWeight: '700',
                        letterSpacing: 0.4,
                      }}
                    >
                      {item.attachment.intelligence.label.toUpperCase()} • {item.attachment.intelligence.summary}
                    </Text>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 4 }}>
                  {ts ? (
                    <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700', letterSpacing: 0.3 }}>{ts}</Text>
                  ) : null}
                  {isNewestMine ? (
                    <>
                      <CheckCheck color={palette.cyan} size={11} />
                      <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 }}>{t('SYNCED')}</Text>
                    </>
                  ) : null}
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={{ padding: 24, alignItems: 'center' }}>
              <Text style={[styles.muted, { textAlign: 'center' }]}>
                {isEmergency
                  ? t(embedded ? (synced ? 'No messages yet. Message Emergency Ops here.' : 'Connecting to Emergency Ops…') : "Emergency Ops is monitoring your active incident.\n\nUse this Message Center to communicate directly with Emergency Operations until your case is resolved.")
                  : t("No messages yet. Say hello to start the ecosystem thread.")}
              </Text>
            </View>
          }
        />
        )}
        <View style={local.composer}>
          {!isEmergencyConversation ? (
            <Pressable
              onPress={handleAttach}
              disabled={uploading || (isEmergencyConversation && resolvingEmergencyId) || (embedded && !synced)}
              style={({ pressed }) => [local.composerBtn, { backgroundColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.18)'), borderColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.5)'), opacity: pressed ? 0.7 : 1 }]}
            >
              {uploading ? <ActivityIndicator color={palette.cyan} /> : <ImagePlus color={palette.cyan} size={20} />}
            </Pressable>
          ) : null}
          <TextInput
            value={input}
            onChangeText={setInput}
            onFocus={embedded ? markEmbeddedRead : undefined}
            placeholder={composerPlaceholder}
            placeholderTextColor={palette.chromeMuted}
            style={local.input}
            multiline
          />
          <Pressable
            onPress={handleSend}
            disabled={sending || !input.trim() || (isEmergencyConversation && resolvingEmergencyId) || (embedded && !synced)}
            style={({ pressed }) => [
              local.composerBtn,
              {
                backgroundColor: input.trim() ? palette.blue : legacyColor(appearanceMode, 'rgba(18,104,243,0.18)'),
                borderColor: input.trim() ? palette.blue : legacyColor(appearanceMode, 'rgba(18,104,243,0.4)'),
                opacity: pressed ? 0.85 : 1,
                shadowColor: palette.blue,
                shadowOpacity: input.trim() ? 0.7 : 0,
                shadowRadius: 12,
              },
            ]}
          >
            {sending ? <ActivityIndicator color={input.trim() ? palette.onAccent : palette.ink} /> : <Send color={input.trim() ? palette.onAccent : palette.ink} size={18} />}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
  );
  return embedded ? conversationContent : (
    <Screen>
      <Stack.Screen options={{ title, headerStyle: { backgroundColor: palette.void } as never, headerTintColor: palette.chrome }} />
      {conversationContent}
    </Screen>
  );
}

const localVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: palette.hairline,
    backgroundColor: legacyColor(appearanceMode, 'rgba(7,12,22,0.85)'),
    overflow: 'hidden',
  },
  headerTitle: { color: palette.chrome, fontSize: 16, fontWeight: '900', letterSpacing: -0.2 },
  headerMeta: { color: palette.chromeMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  scopeIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  shipmentChip: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.10)'),
    borderWidth: 1,
    borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.4)'),
  },
  shipmentText: { flex: 1, color: palette.cyan, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  composer: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
    borderColor: palette.hairline,
    backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.95)'),
    alignItems: 'flex-end',
  },
  composerBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 120,
    backgroundColor: legacyColor(appearanceMode, 'rgba(15,26,46,0.8)'),
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    color: palette.chrome,
    fontWeight: '600',
    fontSize: 15,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
}); });

