import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useCallback } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CheckCheck, Headphones, MessageCircle, Radio, ShieldAlert, Truck } from 'lucide-react-native';
import { Card, Pill, Screen, SectionTitle, UnreadBadge, getUiStyles } from '@/components/ui';

import { useAuth } from '@/providers/auth';
import { useEcosystem, type Conversation } from '@/providers/ecosystem';
import { useActiveSos } from '@/providers/emergencyCommand';
import { useConversationUnread, useMessagingUnread, useReadState, toMillis } from '@/providers/readState';

const SCOPE_METAVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  dealer: { color: palette.blue, label: 'Dealer', icon: Truck },
  shipper: { color: palette.cyan, label: 'Shipper', icon: Truck },
  dispatch: { color: palette.purple, label: 'Dispatch', icon: Headphones },
  // Legacy alias — older shipment threads created before the platform
  // alignment used `hq`. Kept so historical conversations still render with
  // the correct metadata instead of falling back to the default.
  hq: { color: palette.purple, label: 'Dispatch', icon: Headphones },
  fleet: { color: palette.green, label: 'Fleet', icon: Radio },
  roadside: { color: palette.red, label: 'Roadside', icon: MessageCircle },
  emergency: { color: palette.red, label: 'Emergency Ops', icon: ShieldAlert },
  support: { color: palette.cyan, label: 'Support', icon: Headphones },
  organization: { color: palette.green, label: 'Organization', icon: Radio },
}; });

function ConversationRow({ chat, isLive }: { chat: Conversation; isLive: boolean }) {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const SCOPE_META = SCOPE_METAVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { user } = useAuth();
  const meta = SCOPE_META[chat.scope] ?? SCOPE_META.hq;
  const Icon = meta.icon;
  const unread = useConversationUnread(chat, user?.uid);
  const tone: 'red' | 'yellow' | 'blue' = unread.severity === 'critical' ? 'red' : unread.severity === 'attention' ? 'yellow' : 'blue';
  const isShipmentLinked = !!chat.shipmentId;
  const isEmergencyLinked = chat.scope === 'emergency' && !!chat.sosId;

  return (
    <Pressable
      onPress={() =>
        isLive
          ? router.push({ pathname: '/conversation', params: { id: chat.id } } as never)
          : undefined
      }
    >
      <Card
        style={{
          borderColor: unread.unread
            ? unread.severity === 'critical'
              ? palette.red
              : unread.severity === 'attention'
              ? palette.yellow
              : palette.blue
            : palette.line,
          borderWidth: unread.unread ? 1.5 : 1,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              backgroundColor: `${meta.color}18`,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon color={meta.color} size={22} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 17, fontWeight: '900', flex: 1 }} numberOfLines={1}>
                {chat.title}
              </Text>
              <Pill label={meta.label} color={meta.color} />
            </View>
            <Text style={styles.muted} numberOfLines={1}>
              {chat.lastMessage ?? t("No messages yet.")}
            </Text>
            {(isShipmentLinked || isEmergencyLinked || unread.unread) && (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {isEmergencyLinked ? <Pill label={t('Active SOS • {id}', { id: chat.sosId?.slice(-6).toUpperCase() ?? '' })} color={palette.red} /> : null}
                {isShipmentLinked ? <Pill label={t('Shipment • {id}', { id: chat.shipmentId ?? '' })} color={palette.cyan} /> : null}
                {unread.unread && unread.severity === 'critical' ? (
                  <Pill label={chat.scope === 'emergency' ? 'Emergency response' : 'SOS escalation'} color={palette.red} />
                ) : null}
                {unread.unread && unread.severity === 'attention' ? (
                  <Pill label="Dispatch update" color={palette.yellow} />
                ) : null}
              </View>
            )}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            <UnreadBadge count={chat.unread ?? (unread.unread ? 1 : 0)} tone={tone} />
            {unread.unread && (chat.unread ?? 0) === 0 ? <UnreadBadge dot tone={tone} /> : null}
          </View>
        </View>
      </Card>
    </Pressable>
  );
}

export default function MessagesScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { conversations } = useEcosystem();
  const { activeSosId } = useActiveSos();
  const messagingUnread = useMessagingUnread();
  const { markAllRead } = useReadState();

  const onMarkAllRead = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    const ids = conversations.map((c) => c.id);
    markAllRead({ conversationIds: ids, emergencyIds: activeSosId ? [activeSosId] : [], activity: false });
  }, [activeSosId, conversations, markAllRead]);

  const isLive = conversations.length > 0;
  const list = isLive
    ? [...conversations].sort((a, b) => {
        const aHot = a.scope === 'emergency' ? 3 : a.scope === 'roadside' ? 2 : (a.unread ?? 0) > 0 ? 1 : 0;
        const bHot = b.scope === 'emergency' ? 3 : b.scope === 'roadside' ? 2 : (b.unread ?? 0) > 0 ? 1 : 0;
        if (aHot !== bHot) return bHot - aHot;
        return toMillis(b.updatedAt) - toMillis(a.updatedAt);
      })
    : [];

  const headerAction = isLive
    ? messagingUnread.count > 0
      ? `${messagingUnread.count} unread`
      : 'All caught up'
    : 'No messages yet';

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <SectionTitle title="Messaging" action={headerAction} />
          </View>
          {messagingUnread.count > 0 ? (
            <UnreadBadge
              count={messagingUnread.count}
              tone={messagingUnread.hasCritical ? 'red' : messagingUnread.hasAttention ? 'yellow' : 'blue'}
            />
          ) : null}
        </View>

        {isLive && messagingUnread.count > 0 ? (
          <Pressable
            onPress={onMarkAllRead}
            accessibilityRole="button"
            accessibilityLabel={`Mark all ${messagingUnread.count} conversations read`}
            style={({ pressed }) => ({
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.16)'),
              borderWidth: 1,
              borderColor: legacyColor(appearanceMode, 'rgba(18,104,243,0.55)'),
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <CheckCheck color={palette.cyan} size={15} />
            <Text style={{ color: palette.cyan, fontSize: 12, fontWeight: '900' }}>{t("Mark all read")}</Text>
          </Pressable>
        ) : null}

        <Card style={{ borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.4)'), borderWidth: 1.2 }}>
          <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 18 }}>{t("Realtime ecosystem channel")}</Text>
          <Text style={{ color: legacyColor(appearanceMode, '#B8C7DA'), marginTop: 6 }}>{t("Emergency Ops conversations are prioritized above shipment threads. Dealer, HQ, fleet, and roadside messages continue syncing live across VelozOS.")}</Text>
          {messagingUnread.hasCritical ? (
            <View style={{ marginTop: 10, flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Pill label="SOS escalation active" color={palette.red} />
            </View>
          ) : null}
        </Card>

        {list.length === 0 ? (
          <Card>
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 16 }}>{t("No notifications available.")}</Text>
            <Text style={{ color: legacyColor(appearanceMode, '#B8C7DA'), marginTop: 6 }}>{t("Emergency Ops, dealer, HQ, fleet, and roadside conversations will appear here when active.")}</Text>
          </Card>
        ) : list.map((chat) => (
          <ConversationRow key={chat.id} chat={chat} isLive={isLive} />
        ))}
      </ScrollView>
    </Screen>
  );
}
