import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, legacyColor, type Palette } from '@/constants/appearance';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  FileSignature,
  Image as ImageIcon,
  LifeBuoy,
  MapPinned,
  MessageSquare,
  Radio,
  Route,
  Truck,
  Wrench,
} from 'lucide-react-native';
import { Card, Pill, Screen, SectionTitle, Stat, UnreadBadge, getUiStyles } from '@/components/ui';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useEcosystem } from '@/providers/ecosystem';
import { isItemUnread, useReadState, useShipmentUnread } from '@/providers/readState';
import {
  groupTimelineByDay,
  useShipmentTimeline,
  type ShipmentTimelineEvent,
  type ShipmentTimelineKind,
} from '@/providers/shipmentTimeline';

function kindIcon(kind: ShipmentTimelineKind) {
  switch (kind) {
    case 'lifecycle': return Truck;
    case 'upload': return ImageIcon;
    case 'ai': return Brain;
    case 'alert': return AlertTriangle;
    case 'sos': return LifeBuoy;
    case 'escalation': return Radio;
    case 'maintenance': return Wrench;
    case 'dealer': return FileSignature;
    case 'message': return MessageSquare;
    default: return Activity;
  }
}

function severityColor(s?: 'info' | 'attention' | 'critical', palette: Palette = appearanceTokens('tactical').palette): string {
  if (s === 'critical') return palette.red;
  if (s === 'attention') return palette.yellow;
  return palette.statusBlue;
}

function sourceLabel(source: ShipmentTimelineEvent['source']): string {
  switch (source) {
    case 'hq': return 'VelozHQ';
    case 'fleet': return 'Veloz Fleet';
    case 'dealer': return 'Dealer';
    case 'ai': return 'AI Ops';
    case 'loads': return 'VelozLoads';
    default: return 'Driver';
  }
}

function relativeTime(at: number): string {
  const delta = Math.max(0, Date.now() - at);
  const m = Math.floor(delta / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function TimelineRow({ event, index, last, isNew }: { event: ShipmentTimelineEvent; index: number; last: boolean; isNew: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const Icon = kindIcon(event.kind);
  const color = severityColor(event.severity, palette);
  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(10)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 360, delay: Math.min(index, 10) * 30, useNativeDriver: true }),
      Animated.timing(lift, { toValue: 0, duration: 360, delay: Math.min(index, 10) * 30, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [fade, lift, index]);

  useEffect(() => {
    if (event.severity === 'critical') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: false }),
          Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: false }),
        ]),
      ).start();
    }
  }, [event.severity, pulse]);

  const borderColor = event.severity === 'critical'
    ? pulse.interpolate({ inputRange: [0, 1], outputRange: [palette.line, palette.red] })
    : palette.line;

  return (
    <Animated.View style={{ opacity: fade, transform: [{ translateY: lift }], flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 28, alignItems: 'center' }}>
        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color, borderWidth: 3, borderColor: `${color}55`, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 10 }} />
        {!last ? <View style={{ flex: 1, width: 2, backgroundColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.22)'), marginTop: 2 }} /> : null}
      </View>
      <Animated.View
        style={{
          flex: 1,
          backgroundColor: legacyColor(appearanceMode, 'rgba(10,18,36,0.55)'),
          borderRadius: 20,
          padding: 14,
          marginBottom: 10,
          overflow: 'hidden',
          borderWidth: 1.2,
          borderColor: isNew && event.severity !== 'critical' ? palette.blue : (borderColor as unknown as string),
          gap: 8,
        }}
      >
        {isNew ? (
          <View style={{ position: 'absolute', top: 10, right: 10 }}>
            <UnreadBadge dot tone={event.severity === 'critical' ? 'red' : event.severity === 'attention' ? 'yellow' : 'blue'} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: `${color}1A`, alignItems: 'center', justifyContent: 'center' }}>
            <Icon color={color} size={18} />
          </View>
          <Text style={{ flex: 1, color: palette.ink, fontWeight: '900', fontSize: 15 }} numberOfLines={2}>{event.title}</Text>
          <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '800' }}>{relativeTime(event.at)}</Text>
        </View>

        {event.body ? (
          <Text style={{ color: palette.muted, fontSize: 13, lineHeight: 18 }} numberOfLines={4}>{event.body}</Text>
        ) : null}

        {event.attachment?.url ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 2 }}>
            <Image source={{ uri: event.attachment.url }} style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: palette.cloud }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '800' }} numberOfLines={1}>
                {event.attachment.intelligence?.summary ?? 'Attachment'}
              </Text>
              {event.attachment.intelligence?.tags?.length ? (
                <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>
                  #{event.attachment.intelligence.tags.slice(0, 3).join(' #')}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Pill label={sourceLabel(event.source)} color={palette.blue} />
          {event.badge ? <Pill label={event.badge} color={palette.cyan} /> : null}
          {event.intelligence?.label ? <Pill label={event.intelligence.label} color={palette.purple} /> : null}
          {event.severity === 'critical' ? <Pill label="Critical" color={palette.red} /> : null}
          {event.severity === 'attention' ? <Pill label="Attention" color={palette.yellow} /> : null}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const FILTERS: { key: 'all' | ShipmentTimelineKind; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'lifecycle', label: 'Lifecycle' },
  { key: 'upload', label: 'Uploads' },
  { key: 'ai', label: 'AI' },
  { key: 'sos', label: 'SOS' },
  { key: 'alert', label: 'Alerts' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'dealer', label: 'Dealer' },
  { key: 'message', label: 'Messages' },
];

export default function ShipmentTimelineScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { activeShipment } = useEcosystem();
  const shipmentId = params.id ?? activeShipment?.id;
  const { shipment, events, status } = useShipmentTimeline(shipmentId);
  const { shipments: shipReadMap, markShipmentRead } = useReadState();
  const seenAtRef = useRef<number>(shipmentId ? (shipReadMap[shipmentId] ?? 0) : 0);
  const unread = useShipmentUnread(shipmentId);
  const [filter, setFilter] = useState<'all' | ShipmentTimelineKind>('all');
  const heartbeat = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!shipmentId) return;
    seenAtRef.current = shipReadMap[shipmentId] ?? 0;
    const newest = events[0]?.at ?? Date.now();
    markShipmentRead(shipmentId, Math.max(newest, Date.now()));
    // Run once per shipment id mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipmentId]);

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(heartbeat, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(heartbeat, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    ).start();
  }, [heartbeat]);

  const filtered = useMemo(() => (filter === 'all' ? events : events.filter((e) => e.kind === filter)), [events, filter]);
  const groups = useMemo(() => groupTimelineByDay(filtered), [filtered]);

  const dotScale = heartbeat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] });
  const dotOpacity = heartbeat.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.2] });

  const shipStatus = shipment?.status ?? 'Awaiting';
  const headerColor =
    shipStatus === 'Delivered' || shipStatus === 'Completed' ? statusColors.delivered
    : shipStatus === 'Pickup' ? statusColors.attention
    : shipStatus === 'Emergency' ? statusColors.emergency
    : statusColors.enRoute;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Shipment Timeline' }} />
      <ScrollView contentContainerStyle={[getUiStyles(appearanceMode).content, getUiStyles(appearanceMode).centered]} showsVerticalScrollIndicator={false}>
        <Card style={{ borderColor: headerColor, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: `${headerColor}1A`, alignItems: 'center', justifyContent: 'center' }}>
              <Route color={headerColor} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '900', color: palette.ink, fontSize: 16 }} numberOfLines={1}>
                {shipment
                  ? `${shipment.origin?.city ?? '—'} → ${shipment.destination?.city ?? '—'}`
                  : 'Operational Timeline'}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
                {shipmentId ? `Shipment ${shipmentId.slice(0, 10)} • mission-critical history` : 'No shipment selected'}
              </Text>
            </View>
            <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
              <Animated.View style={{ position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: headerColor, opacity: dotOpacity, transform: [{ scale: dotScale }] }} />
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: headerColor }} />
            </View>
          </View>

          {shipment ? (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Stat label="Status" value={shipStatus} tone={shipStatus === 'Delivered' || shipStatus === 'Completed' ? 'purple' : 'green'} />
              <Stat label="Fuel" value={`$${shipment.fuelEstimate ?? 0}`} tone="yellow" />
              <Stat label="Risk" value={shipment.weatherRisk ?? 'Low'} tone="yellow" />
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <Pill label={`${events.length} events`} color={palette.blue} />
            {unread.count > 0 ? <UnreadBadge count={unread.count} tone={unread.hasCritical ? 'red' : unread.hasAttention ? 'yellow' : 'blue'} /> : null}
            {shipment?.bolStatus === 'uploaded' ? <Pill label="BOL synced" color={palette.green} /> : null}
            {shipment?.podStatus === 'uploaded' ? <Pill label="POD synced" color={palette.purple} /> : null}
            {shipment?.aiReroute?.recommended ? <Pill label="AI reroute" color={palette.blue} /> : null}
          </View>
        </Card>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable key={f.key} onPress={() => setFilter(f.key)}>
                <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: active ? legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') : legacyColor(appearanceMode, 'rgba(15,26,46,0.55)'), borderWidth: 1, borderColor: active ? palette.cyan : palette.hairline }}>
                  <Text style={{ color: active ? palette.cyan : palette.chrome, fontSize: 12, fontWeight: '900' }}>{f.label}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {!shipmentId ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 12 }}>
              <MapPinned color={palette.muted} size={28} />
              <Text style={{ fontWeight: '900', color: palette.ink }}>No active shipment</Text>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                When HQ assigns a shipment, its full operational lifecycle will stream here.
              </Text>
              <Pressable onPress={() => router.replace('/(tabs)/trips')}>
                <Text style={{ color: palette.blue, fontWeight: '900', marginTop: 8 }}>Open Trips →</Text>
              </Pressable>
            </View>
          </Card>
        ) : status === 'loading' && events.length === 0 ? (
          <Card>
            <Text style={{ color: palette.muted, fontWeight: '700' }}>Loading operational memory…</Text>
          </Card>
        ) : filtered.length === 0 ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 12 }}>
              <CheckCircle2 color={palette.green} size={28} />
              <Text style={{ fontWeight: '900', color: palette.ink }}>Quiet on this lane</Text>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                No matching events for this shipment yet. New activity streams here in realtime.
              </Text>
            </View>
          </Card>
        ) : null}

        {groups.map((g) => (
          <View key={g.key} style={{ gap: 6 }}>
            <SectionTitle title={g.label} action={`${g.events.length} event${g.events.length === 1 ? '' : 's'}`} />
            <View>
              {g.events.map((e, idx) => (
                <TimelineRow key={e.id} event={e} index={idx} last={idx === g.events.length - 1} isNew={isItemUnread(e.at, seenAtRef.current)} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}
