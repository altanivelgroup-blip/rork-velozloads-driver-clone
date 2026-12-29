import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, legacyColor, type Palette } from '@/constants/appearance';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Image as ImageIcon,
  LifeBuoy,
  Radio,
  Truck,
  Wrench,
} from 'lucide-react-native';
import { Card, Pill, Screen, SectionTitle, UnreadBadge, getUiStyles } from '@/components/ui';

import { groupActivityByDay, useActivityFeed, type ActivityItem, type ActivityKind } from '@/providers/activityFeed';
import { isItemUnread, useReadState } from '@/providers/readState';
import { useEcosystem } from '@/providers/ecosystem';

function kindIcon(kind: ActivityKind) {
  switch (kind) {
    case 'upload': return ImageIcon;
    case 'shipment': return Truck;
    case 'ai': return Brain;
    case 'alert': return AlertTriangle;
    case 'maintenance': return Wrench;
    case 'sos': return LifeBuoy;
    case 'inspection': return ClipboardCheck;
    case 'dealer': return FileText;
    case 'escalation': return Radio;
    default: return Activity;
  }
}

function severityColor(s?: 'info' | 'attention' | 'critical', palette: Palette = appearanceTokens('tactical').palette): string {
  if (s === 'critical') return palette.red;
  if (s === 'attention') return palette.yellow;
  return palette.blue;
}

function sourceLabel(source: ActivityItem['source']): string {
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

function ActivityRow({ item, index, isNew }: { item: ActivityItem; index: number; isNew: boolean }) {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const router = useRouter();
  const Icon = kindIcon(item.kind);
  const color = severityColor(item.severity, palette);
  const pulse = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 380, delay: Math.min(index, 8) * 35, useNativeDriver: true }),
      Animated.timing(lift, { toValue: 0, duration: 380, delay: Math.min(index, 8) * 35, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [fade, lift, index]);

  useEffect(() => {
    if (item.severity === 'critical') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: false }),
          Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: false }),
        ]),
      ).start();
    }
  }, [item.severity, pulse]);

  const borderColor = item.severity === 'critical' ? pulse.interpolate({ inputRange: [0, 1], outputRange: [palette.line, palette.red] }) : palette.line;

  const onPress = () => {
    if (item.route) router.push(item.route as never);
  };

  return (
    <Animated.View style={{ opacity: fade, transform: [{ translateY: lift }] }}>
      <Pressable onPress={onPress} disabled={!item.route}>
        <Animated.View
          style={{
            flexDirection: 'row',
            gap: 12,
            backgroundColor: legacyColor(appearanceMode, 'rgba(10,18,36,0.55)'),
            borderRadius: 20,
            padding: 14,
            overflow: 'hidden',
            borderWidth: 1.2,
            borderColor: isNew && item.severity !== 'critical' ? palette.blue : (borderColor as unknown as string),
          }}
        >
          {isNew ? (
            <View style={{ position: 'absolute', top: 10, right: 10 }}>
              <UnreadBadge dot tone={item.severity === 'critical' ? 'red' : item.severity === 'attention' ? 'yellow' : 'blue'} />
            </View>
          ) : null}
          <View style={{ width: 8, alignItems: 'center' }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, marginTop: 6, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 8 }} />
            <View style={{ flex: 1, width: 2, backgroundColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.22)'), marginTop: 4 }} />
          </View>
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: `${color}1A`, alignItems: 'center', justifyContent: 'center' }}>
                <Icon color={color} size={18} />
              </View>
              <Text style={{ flex: 1, color: palette.ink, fontWeight: '900', fontSize: 15 }} numberOfLines={2}>{item.title}</Text>
              <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '800' }}>{relativeTime(item.at)}</Text>
            </View>

            {item.body ? (
              <Text style={{ color: palette.muted, fontSize: 13, lineHeight: 18 }} numberOfLines={3}>{item.body}</Text>
            ) : null}

            {item.attachment?.url ? (
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 2 }}>
                <Image source={{ uri: item.attachment.url }} style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: palette.cloud }} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '800' }} numberOfLines={1}>{item.attachment.intelligence?.summary ?? t("Attachment")}</Text>
                  {item.attachment.intelligence?.tags?.length ? (
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>#{item.attachment.intelligence.tags.slice(0, 3).join(' #')}</Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Pill label={sourceLabel(item.source)} color={palette.blue} />
              {item.intelligence?.label ? <Pill label={item.intelligence.label} color={palette.purple} /> : null}
              {item.severity === 'critical' ? <Pill label="Critical" color={palette.red} /> : null}
              {item.severity === 'attention' ? <Pill label="Attention" color={palette.yellow} /> : null}
              {item.shipmentId ? <Pill label={`Shipment ${item.shipmentId.slice(0, 6)}`} color={palette.green} /> : null}
            </View>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const FILTERS: { key: 'all' | ActivityKind; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'upload', label: 'Uploads' },
  { key: 'shipment', label: 'Shipments' },
  { key: 'ai', label: 'AI' },
  { key: 'sos', label: 'SOS' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'inspection', label: 'Inspections' },
  { key: 'alert', label: 'Alerts' },
];

export default function ActivityFeedScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { items, status } = useActivityFeed();
  const { activityLastSeen, markActivityRead, markAllRead } = useReadState();
  const { conversations } = useEcosystem();
  // Snapshot the last-seen value on mount so badges remain visible while
  // viewing the feed; mark read on unmount (and again when leaving).
  const seenAtRef = useRef<number>(activityLastSeen);
  const [filter, setFilter] = useState<'all' | ActivityKind>('all');
  const heartbeat = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    seenAtRef.current = activityLastSeen;
    // Mark current frontier as read once the feed has events to anchor against.
    if (items.length > 0) {
      const newest = items[0]?.at ?? Date.now();
      markActivityRead(Math.max(newest, Date.now()));
    } else {
      markActivityRead(Date.now());
    }
    // Only run once per mount; we intentionally do not re-fire on every stream tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unreadCount = useMemo(() => items.filter((i) => isItemUnread(i.at, seenAtRef.current)).length, [items]);

  const onClearAll = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    const shipmentIds = Array.from(
      new Set(items.map((i) => i.shipmentId).filter((id): id is string => !!id)),
    );
    const conversationIds = conversations.map((c) => c.id);
    const at = Date.now();
    markAllRead({ activity: true, shipmentIds, conversationIds, at });
    seenAtRef.current = at;
  }, [items, conversations, markAllRead]);

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(heartbeat, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(heartbeat, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    ).start();
  }, [heartbeat]);

  const filtered = useMemo(() => (filter === 'all' ? items : items.filter((i) => i.kind === filter)), [items, filter]);
  const groups = useMemo(() => groupActivityByDay(filtered), [filtered]);

  const dotScale = heartbeat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] });
  const dotOpacity = heartbeat.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.2] });

  return (
    <Screen>
      <ScrollView contentContainerStyle={[getUiStyles(appearanceMode).content, getUiStyles(appearanceMode).centered]} showsVerticalScrollIndicator={false}>
        <Card style={{ borderColor: palette.blue, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: palette.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Activity color={palette.blue} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '900', color: palette.ink, fontSize: 16 }}>{t("Ecosystem Activity")}</Text>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>
                {unreadCount > 0 ? `${unreadCount} new event${unreadCount === 1 ? '' : 's'} since last visit` : t("Live VelozOS operational heartbeat")}
              </Text>
            </View>
            {unreadCount > 0 ? (
              <Pressable
                onPress={onClearAll}
                accessibilityRole="button"
                accessibilityLabel={`Clear ${unreadCount} ecosystem events`}
                hitSlop={8}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: palette.blueSoft,
                  borderWidth: 1,
                  borderColor: palette.blue,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <CheckCheck color={palette.blue} size={13} />
                <Text style={{ color: palette.blue, fontSize: 11, fontWeight: '900' }}>{t("Clear notifications")} {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </Pressable>
            ) : null}
            <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
              <Animated.View style={{ position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: palette.green, opacity: dotOpacity, transform: [{ scale: dotScale }] }} />
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette.green }} />
            </View>
          </View>
        </Card>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable key={f.key} onPress={() => setFilter(f.key)}>
                <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: active ? legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') : legacyColor(appearanceMode, 'rgba(15,26,46,0.55)'), borderWidth: 1, borderColor: active ? palette.cyan : palette.hairline }}>
                  <Text style={{ color: active ? palette.cyan : palette.chrome, fontSize: 12, fontWeight: '900' }}>{t(f.label)}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {status === 'loading' && items.length === 0 ? (
          <Card>
            <Text style={{ color: palette.muted, fontWeight: '700' }}>{t("Warming up the live operational feed…")}</Text>
          </Card>
        ) : null}

        {filtered.length === 0 && status !== 'loading' ? (
          <Card>
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 12 }}>
              <CheckCircle2 color={palette.green} size={28} />
              <Text style={{ fontWeight: '900', color: palette.ink }}>{t("All clear")}</Text>
              <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{t("No matching ecosystem events. Uploads, AI signals, and HQ updates stream in here in realtime.")}</Text>
            </View>
          </Card>
        ) : null}

        {groups.map((g) => (
          <View key={g.key} style={{ gap: 10 }}>
            <SectionTitle title={g.label} action={`${g.items.length} event${g.items.length === 1 ? '' : 's'}`} />
            <View style={{ gap: 10 }}>
              {g.items.map((item, idx) => (
                <ActivityRow key={item.id} item={item} index={idx} isNew={isItemUnread(item.at, seenAtRef.current)} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}
