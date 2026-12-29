import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ClipboardCheck, Fingerprint, MapPin, PhoneCall, ReceiptText, X } from 'lucide-react-native';

import { useDriverNavigation } from '@/providers/driverNavigation';
import { useEcosystem } from '@/providers/ecosystem';
import { LiveDot } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';

/**
 * GPS Phase 2 — geofence arrival prompt.
 *
 * When the geofence engine detects the driver has entered the pickup or
 * delivery geofence, this surfaces an actionable arrival notification. It
 * guides the driver into the appropriate workflow (evidence / VIN / POD / call)
 * but NEVER advances shipment status — evidence remains the gatekeeper.
 */
export function ArrivalPrompt() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const { t } = useLanguage();
  const router = useRouter();
  const { arrivalPrompt, dismissArrivalPrompt } = useDriverNavigation();
  const { activeShipment } = useEcosystem();

  const slide = useRef(new Animated.Value(0)).current;
  const visible = !!arrivalPrompt && !!activeShipment;

  useEffect(() => {
    if (visible) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, slide]);

  const leg = arrivalPrompt?.leg ?? 'pickup';
  const contact = useMemo(() => {
    if (!activeShipment) return null;
    return leg === 'pickup' ? activeShipment.pickup?.contact ?? null : activeShipment.delivery?.contact ?? null;
  }, [activeShipment, leg]);

  if (!visible || !activeShipment) return null;
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [420, 0] });

  const openEvidence = () => {
    dismissArrivalPrompt();
    router.push({ pathname: '/evidence', params: { id: activeShipment.id, phase: leg } } as never);
  };
  const openVin = () => {
    dismissArrivalPrompt();
    router.push(`/vin-security?loadId=${activeShipment.id}` as never);
  };
  const call = () => {
    if (!contact) return;
    const digits = contact.replace(/[^0-9+]/g, '');
    if (digits) Linking.openURL(`tel:${digits}`).catch(() => {});
  };

  const tone = leg === 'pickup' ? palette.green : palette.blue;
  const placeLabel =
    leg === 'pickup'
      ? `${activeShipment.pickup?.dealer ?? activeShipment.origin?.city ?? 'Pickup'}`
      : `${activeShipment.delivery?.dealer ?? activeShipment.destination?.city ?? 'Delivery'}`;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismissArrivalPrompt}>
      <Pressable onPress={dismissArrivalPrompt} style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(2,6,14,0.74)'), justifyContent: 'flex-end' }}>
        <Animated.View style={{ transform: [{ translateY }] }}>
          <Pressable onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheet}>
              <LinearGradient colors={[legacyColor(appearanceMode, 'rgba(22,40,76,0.94)'), legacyColor(appearanceMode, 'rgba(8,16,32,0.97)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <LinearGradient colors={[`${tone}1F`, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 0.8 }} style={StyleSheet.absoluteFill} />

              <View style={styles.headerRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <LiveDot tone={leg === 'pickup' ? 'green' : 'blue'} size={6} />
                  <Text style={[styles.eyebrow, { color: tone }]}>GEOFENCE • ARRIVAL DETECTED</Text>
                </View>
                <Pressable onPress={dismissArrivalPrompt} hitSlop={12}>
                  <X color={palette.chromeMuted} size={18} />
                </Pressable>
              </View>

              <Text style={styles.title}>
                {leg === 'pickup' ? 'You have arrived at the pickup location.' : 'You have arrived at the delivery location.'}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>{placeLabel}</Text>

              {leg === 'pickup' ? (
                <>
                  <ActionRow icon={ClipboardCheck} tone={palette.cyan} label="Open Vehicle Evidence" sub="Capture condition photos, odometer & damage" onPress={openEvidence} />
                  <ActionRow icon={Fingerprint} tone={palette.purple} label="Open VIN Security" sub="Verify VIN against the shipment" onPress={openVin} />
                  {contact ? <ActionRow icon={PhoneCall} tone={palette.blue} label="Call Pickup Contact" sub={contact} onPress={call} /> : null}
                </>
              ) : (
                <>
                  <ActionRow icon={ClipboardCheck} tone={palette.cyan} label="Open Delivery Evidence" sub="Final photos, odometer & damage review" onPress={openEvidence} />
                  <ActionRow icon={ReceiptText} tone={palette.green} label="POD Workflow" sub="Customer signature & proof of delivery" onPress={openEvidence} />
                  {contact ? <ActionRow icon={PhoneCall} tone={palette.blue} label="Call Customer" sub={contact} onPress={call} /> : null}
                </>
              )}

              <View style={styles.noteRow}>
                <MapPin color={palette.chromeMuted} size={12} />
                <Text style={styles.noteText}>{t(leg === 'pickup' ? 'Status stays manual — complete required evidence before marking picked up.' : 'Status stays manual — complete required evidence before marking delivered.')}</Text>
              </View>
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function ActionRow({ icon: Icon, tone, label, sub, onPress }: { icon: typeof MapPin; tone: string; label: string; sub: string; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { borderColor: `${tone}55`, transform: [{ scale: pressed ? 0.98 : 1 }], opacity: pressed ? 0.9 : 1 }]}>
      <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tone}1A`, borderWidth: 1, borderColor: `${tone}55` }}>
        <Icon color={tone} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 15, letterSpacing: 0.2 }}>{label}</Text>
        <Text style={{ color: palette.chromeMuted, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>{sub}</Text>
      </View>
    </Pressable>
  );
}

const stylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 32,
    overflow: 'hidden',
    borderTopWidth: 1,
    borderColor: palette.hairlineHot,
    backgroundColor: palette.abyss,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  eyebrow: { fontSize: 11, fontWeight: '900', letterSpacing: 1.4 },
  title: { color: palette.chrome, fontSize: 21, fontWeight: '900', letterSpacing: -0.3, lineHeight: 26 },
  subtitle: { color: palette.chromeMuted, fontSize: 13, fontWeight: '700', marginTop: 4, marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 10,
    backgroundColor: legacyColor(appearanceMode, 'rgba(10,18,36,0.6)'),
  },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 16 },
  noteText: { flex: 1, color: palette.chromeMuted, fontSize: 11, fontWeight: '700', lineHeight: 15 },
}); });
