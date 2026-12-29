import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useRef } from 'react';
import { Alert, Animated, Easing, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronRight, MapPin, Navigation2, Radio, ShieldCheck, X } from 'lucide-react-native';

import { useDriverNavigation, type NavProvider } from '@/providers/driverNavigation';
import { LiveDot } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';

/**
 * Premium operational picker sheet. Two states:
 *   1) Permission pre-prompt — explains the operational value of GPS access
 *      before the OS dialog fires.
 *   2) Navigator picker — Google / Apple / Waze handoff buttons.
 * Self-contained: reads the navigation context directly so callers only
 * need to trigger `startNavigation('pickup' | 'delivery')`.
 */
export function NavigateSheet() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const { t } = useLanguage();
  const { pickerVisible, cancelPicker, pendingTarget, permission, requestPermission, handoffTo, remainingMiles, etaMinutes } = useDriverNavigation();

  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(slide, {
      toValue: pickerVisible ? 1 : 0,
      duration: pickerVisible ? 280 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [pickerVisible, slide]);

  if (!pickerVisible || !pendingTarget) return null;
  const needsPermission = permission !== 'granted';
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [400, 0] });

  const onProvider = async (p: NavProvider) => {
    await handoffTo(p);
  };

  return (
    <Modal visible={pickerVisible} transparent animationType="fade" onRequestClose={cancelPicker}>
      <Pressable onPress={cancelPicker} style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(2,6,14,0.72)'), justifyContent: 'flex-end' }}>
        <Animated.View style={{ transform: [{ translateY }] }}>
          <Pressable onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheet}>
              <LinearGradient colors={[legacyColor(appearanceMode, 'rgba(22,40,76,0.92)'), legacyColor(appearanceMode, 'rgba(8,16,32,0.96)')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
              <LinearGradient colors={[legacyColor(appearanceMode, 'rgba(34,211,238,0.10)'), 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 0.8 }} style={StyleSheet.absoluteFill} />

              <View style={styles.headerRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <LiveDot tone="cyan" size={6} />
                  <Text style={styles.eyebrow}>{t('OPERATIONAL NAVIGATION')}</Text>
                </View>
                <Pressable onPress={cancelPicker} hitSlop={12}>
                  <X color={palette.chromeMuted} size={18} />
                </Pressable>
              </View>

              <Text style={styles.title}>
                {t(pendingTarget.leg === 'pickup' ? 'Navigate to Pickup' : 'Navigate to Delivery')}
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                {pendingTarget.label}
              </Text>

              {!needsPermission && (remainingMiles != null || etaMinutes != null) ? (
                <View style={styles.telemetryRow}>
                  {remainingMiles != null ? (
                    <View style={styles.telemetryChip}>
                      <MapPin color={palette.cyan} size={12} />
                      <Text style={styles.telemetryText}>{t('{miles} mi remaining', { miles: Math.round(remainingMiles) })}</Text>
                    </View>
                  ) : null}
                  {etaMinutes != null ? (
                    <View style={styles.telemetryChip}>
                      <Radio color={palette.cyan} size={12} />
                      <Text style={styles.telemetryText}>{t('ETA {time}', { time: etaMinutes < 60 ? `${etaMinutes}m` : `${Math.floor(etaMinutes / 60)}h ${etaMinutes % 60}m` })}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {needsPermission && Platform.OS !== 'web' ? (
                <Pressable
                  onPress={async () => {
                    const granted = await requestPermission();
                    if (!granted) {
                      Alert.alert(
                        t("Location access"),
                        t("Allow location access in device settings to enable Veloz live tracking. You can still open a maps app."),
                        [
                          { text: t("Cancel"), style: 'cancel' },
                          { text: t("Open Settings"), onPress: () => { Linking.openSettings().catch(() => {}); } },
                        ],
                      );
                    }
                  }}
                  style={styles.primaryBtn}
                >
                  <LinearGradient colors={[legacyColor(appearanceMode, '#083D9D'), legacyColor(appearanceMode, '#1268F3')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <ShieldCheck color={palette.onAccent} size={18} />
                  <Text style={styles.primaryBtnText}>{permission === 'requesting' ? 'Activating…' : 'Enable Veloz GPS tracking'}</Text>
                </Pressable>
              ) : null}

              <Text style={[styles.subtitle, { marginTop: 14 }]}>{t('Choose a maps app')}</Text>
              <ProviderRow label="Google Maps" sub="Open driving directions" onPress={() => onProvider('google')} tone={palette.cyan} />
              {Platform.OS === 'ios' || Platform.OS === 'web' ? (
                <ProviderRow label="Apple Maps" sub="Open driving directions" onPress={() => onProvider('apple')} tone={palette.blue} />
              ) : null}
              <ProviderRow label="Waze" sub="Open navigation" onPress={() => onProvider('waze')} tone={palette.purple} />
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function ProviderRow({ label, sub, tone, onPress }: { label: string; sub: string; tone: string; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.providerRow, { borderColor: `${tone}55`, transform: [{ scale: pressed ? 0.98 : 1 }], opacity: pressed ? 0.9 : 1 }]}>
      <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tone}1A`, borderWidth: 1, borderColor: `${tone}55` }}>
        <Navigation2 color={tone} size={18} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 15, letterSpacing: 0.2 }}>{label}</Text>
        <Text style={{ color: palette.chromeMuted, fontWeight: '700', fontSize: 12 }}>{sub}</Text>
      </View>
      <ChevronRight color={palette.chromeMuted} size={18} />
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
  eyebrow: { color: palette.cyan, fontSize: 11, fontWeight: '900', letterSpacing: 1.4 },
  title: { color: palette.chrome, fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  subtitle: { color: palette.chromeMuted, fontSize: 13, fontWeight: '700', marginTop: 4 },
  telemetryRow: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
  telemetryChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.10)'), borderWidth: 1, borderColor: palette.hairlineHot },
  telemetryText: { color: palette.cyan, fontSize: 11, fontWeight: '900', letterSpacing: 0.6 },
  reasonList: { marginTop: 14, marginBottom: 18 },
  primaryBtn: {
    minHeight: 54,
    borderRadius: 16,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.blue,
    shadowColor: palette.blue,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    marginTop: 6,
  },
  primaryBtnText: { color: palette.onAccent, fontSize: 15, fontWeight: '900', letterSpacing: 0.4 },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: 14, marginTop: 6 },
  secondaryBtnText: { color: palette.chromeMuted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  providerRow: {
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
}); });
