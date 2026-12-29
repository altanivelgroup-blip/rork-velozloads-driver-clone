import { useAppearance } from '@/providers/appearance';
import { accentForeground, readableAccent, appearanceTokens, buildAppearanceVariants, legacyColor, type AppearanceMode } from '@/constants/appearance';
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { CheckCircle2, LucideIcon, MapPin, Navigation, Sparkles, Truck } from 'lucide-react-native';

import { LocalizedText as Text } from '@/components/LocalizedText';

/**
 * Slow breathing ambient layer. Drops behind the canvas to give the cockpit
 * a subtle living atmosphere without distracting from operational content.
 * Pure opacity animation on a single Animated.Value — negligible cost.
 */
function AmbientBreath() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.7] }) }]}
    >
      <LinearGradient
        colors={['transparent', legacyColor(appearanceMode, 'rgba(34,211,238,0.06)')]}
        start={{ x: 0.2, y: 0.1 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

export function Screen({ children }: { children: React.ReactNode }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  return (
    <View style={styles.screen}>
      {appearanceMode === "tactical" && <>
      <LinearGradient
        colors={[palette.void, palette.abyss, legacyColor(appearanceMode, '#020409')]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* Subtle steel-blue corner haze */}
      <LinearGradient
        colors={[legacyColor(appearanceMode, 'rgba(18,104,243,0.10)'), 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 0.6 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <AmbientBreath />
      </>}
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

/**
 * Smoked-glass tactical surface used everywhere a panel is needed. The
 * dark gradient + faint cyan haze + hairline border give the dark canvas
 * its layered depth without redesigning any screen.
 */
export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  return (
    <View style={[styles.card, appearanceMode !== "tactical" && { backgroundColor: palette.glass }, style]}>
      {appearanceMode === "tactical" && <>
      <LinearGradient
        colors={[legacyColor(appearanceMode, 'rgba(22,40,76,0.62)'), legacyColor(appearanceMode, 'rgba(8,16,32,0.72)')]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <LinearGradient
        colors={[legacyColor(appearanceMode, 'rgba(34,211,238,0.035)'), 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 0.8 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      </>}
      <View style={{ position: 'relative' }}>{children}</View>
    </View>
  );
}

/**
 * Cinematic hero used at the top of major surfaces. Renders a multi-stop
 * tactical gradient with an animated cyan telemetry sweep + grid lines so
 * the canvas feels alive without being noisy.
 */
export function Hero({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    animation.start();
    return () => animation.stop();
  }, [sweep]);
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-200, 360] });
  return (
    <View style={[styles.hero, glow, appearanceMode !== "tactical" && { backgroundColor: palette.steel, borderColor: palette.line }]}>
      {appearanceMode === "tactical" && <>
      <LinearGradient
        colors={[legacyColor(appearanceMode, '#051433'), legacyColor(appearanceMode, '#0A2A6E'), legacyColor(appearanceMode, '#0E3F9C'), legacyColor(appearanceMode, '#0C5DC2')]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={[legacyColor(appearanceMode, 'rgba(34,211,238,0.13)'), 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.8, y: 0.6 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          width: 140,
          transform: [{ translateX }, { skewX: '-18deg' }],
          backgroundColor: legacyColor(appearanceMode, 'rgba(255,255,255,0.06)'),
        }}
      />
      {/* Faint grid */}
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0, opacity: 0.18 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={`h${i}`} style={{ position: 'absolute', top: 30 + i * 38, left: 0, right: 0, height: 1, backgroundColor: legacyColor(appearanceMode, '#7FD2FF') }} />
        ))}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={`v${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: 20 + i * 60, width: 1, backgroundColor: legacyColor(appearanceMode, '#7FD2FF') }} />
        ))}
      </View>
      </>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <LiveDot tone="cyan" />
        <Text style={styles.eyebrow}>{eyebrow}</Text>
      </View>
      <Text style={styles.heroTitle}>{title}</Text>
      <Text style={styles.heroBody}>{body}</Text>
    </View>
  );
}

export function Stat({ label, value, tone = 'blue' }: { label: string; value: string; tone?: 'statusBlue' | 'statusCyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple' | 'cyan' }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const color = (palette as Record<string, string>)[tone] ?? palette.blue;
  return (
    <View style={[styles.stat, { borderColor: `${color}55` }]}>
      <LinearGradient
        colors={[`${color}22`, 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.statValue, { color: readableAccent(appearanceMode, color), fontVariant: ['tabular-nums'] }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export function Pill({ label, color }: { label: string; color?: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  color = color ?? palette.blue;
  return (
    <View style={[styles.pillWrap, { borderColor: `${color}55`, backgroundColor: `${color}1A` }]}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={[styles.pill, { color: readableAccent(appearanceMode, color) }]}>{label}</Text>
    </View>
  );
}

/**
 * Tactical operational control button. Gradient fill, soft glow ring, and
 * a press-scale animation for the cockpit feel.
 */
export function ActionButton({ label, icon: Icon, tone = 'blue', onPress, disabled }: { label: string; icon?: LucideIcon; tone?: 'blue' | 'black' | 'red' | 'yellow'; onPress?: () => void; disabled?: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const accent = tone === 'red' ? palette.red : tone === 'yellow' ? palette.yellow : tone === 'black' ? legacyColor(appearanceMode, '#1B2740') : palette.blue;
  const grad = appearanceMode !== "tactical" && (tone === "blue" || tone === "black") ? [palette.blueDark, palette.blueDark] : tone === 'red'
    ? [legacyColor(appearanceMode, '#7A1218'), legacyColor(appearanceMode, '#E53935')]
    : tone === 'yellow'
    ? [legacyColor(appearanceMode, '#9A6900'), legacyColor(appearanceMode, '#F5B82E')]
    : tone === 'black'
    ? [legacyColor(appearanceMode, '#0B1426'), legacyColor(appearanceMode, '#1B2740')]
    : [legacyColor(appearanceMode, '#083D9D'), legacyColor(appearanceMode, '#1268F3')];
  const textColor = tone === 'yellow' ? palette.inkDark : tone === 'blue' ? palette.onAccent : palette.white;
  // Subtle shimmer sweep so buttons feel alive without arcade noise.
  // Calmer cadence — longer dwell, gentler sweep — keeps buttons alive
  // without ever feeling busy in a working truck cab.
  const shimmer = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.delay(4800),
        Animated.timing(shimmer, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(shimmer, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [shimmer]);
  const sweepX = shimmer.interpolate({ inputRange: [0, 1], outputRange: [-160, 320] });
  return (
    <Pressable
      onPress={() => { if (!disabled) { Haptics.selectionAsync(); onPress?.(); } }}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        {
          transform: [{ scale: pressed ? 0.96 : 1 }, { translateY: pressed ? 1 : 0 }],
          shadowColor: accent,
          shadowOpacity: pressed ? 0.35 : 0.20,
          shadowRadius: pressed ? 10 : 8,
          shadowOffset: { width: 0, height: pressed ? 2 : 6 },
          elevation: 3,
          borderColor: `${accent}99`,
          opacity: disabled ? 0.45 : pressed ? 0.95 : 1,
        },
      ]}
    >
      <LinearGradient colors={grad as [string, string]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {appearanceMode === "tactical" && <>
      <LinearGradient colors={[legacyColor(appearanceMode, 'rgba(255,255,255,0.22)'), 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, bottom: 0, width: 70, transform: [{ translateX: sweepX }, { skewX: '-22deg' }], backgroundColor: legacyColor(appearanceMode, 'rgba(255,255,255,0.10)') }}
      />
      </>}
      {Icon ? <Icon color={textColor} size={20} /> : null}
      <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  return (
    <View style={styles.sectionRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 3, height: 16, borderRadius: 2, backgroundColor: palette.cyan, shadowColor: palette.cyan, shadowOpacity: 0.8, shadowRadius: 8 }} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action ? <Text style={styles.link}>{action}</Text> : null}
    </View>
  );
}

/**
 * Lightweight pulsing telemetry indicator. Use anywhere a "live" state
 * should be felt rather than read.
 */
export function LiveDot({ tone = 'green', size = 8 }: { tone?: 'statusBlue' | 'statusCyan' | 'green' | 'blue' | 'cyan' | 'red' | 'yellow' | 'purple'; size?: number }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.green;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);
  return (
    <View style={{ width: size + 10, height: size + 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size + 10,
          height: size + 10,
          borderRadius: (size + 10) / 2,
          backgroundColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.05] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.4] }) }],
        }}
      />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

/**
 * Subtle AI scan sweep overlay. Drops into any `overflow: hidden` surface
 * (Card, hero image, load tile) to add a slow cyan light pass — the
 * "intelligence is processing" feel without arcade noise.
 */
export function ScanSweep({ tone = 'cyan', interval = 5200, duration = 1800 }: { tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'purple'; interval?: number; duration?: number }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.delay(interval - duration),
        Animated.timing(v, { toValue: 1, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [v, interval, duration]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [-40, 360] });
  if (appearanceMode !== "tactical") return null;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, height: 60, transform: [{ translateY }] }}>
      <LinearGradient
        colors={['transparent', `${color}33`, 'transparent']}
        start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/**
 * Tactical waveform / telemetry mini-bars. Animates a small set of vertical
 * bars to suggest a live operational data stream.
 */
export function TelemetryBars({ tone = 'cyan', bars = 5 }: { tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green'; bars?: number }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  const anims = useRef(Array.from({ length: bars }, () => new Animated.Value(Math.random()))).current;
  useEffect(() => {
    const loops = anims.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: Math.random(), duration: 600 + i * 90, useNativeDriver: false }),
          Animated.timing(v, { toValue: Math.random(), duration: 600 + i * 90, useNativeDriver: false }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 18 }}>
      {anims.map((v, i) => (
        <Animated.View
          key={i}
          style={{
            width: 3,
            borderRadius: 2,
            backgroundColor: color,
            height: v.interpolate({ inputRange: [0, 1], outputRange: [4, 18] }),
            opacity: 0.85,
          }}
        />
      ))}
    </View>
  );
}

/**
 * Inline system event row used inside conversation threads. Renders as a
 * centered hairline-divided chip with a tactical icon, so operational system
 * inserts (VIN verified, telemetry activated, HQ escalation, etc.) feel
 * system-generated — visually distinct from chat bubbles.
 */
export function SystemEvent({
  label,
  detail,
  tone = 'cyan',
  icon: Icon,
  timestamp,
}: {
  label: string;
  detail?: string;
  tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';
  icon?: LucideIcon;
  timestamp?: string;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  return (
    <View style={{ alignItems: 'center', paddingVertical: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: `${color}14`, borderWidth: 1, borderColor: `${color}55`, maxWidth: '90%' }}>
        {Icon ? <Icon color={color} size={12} /> : <LiveDot tone={tone} size={5} />}
        <Text style={{ color, fontSize: 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' }} numberOfLines={1}>{label}</Text>
        {detail ? (
          <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>{detail}</Text>
        ) : null}
      </View>
      {timestamp ? (
        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '700', marginTop: 4, letterSpacing: 0.4 }}>{timestamp}</Text>
      ) : null}
    </View>
  );
}

/**
 * Three-dot typing pulse. Lightweight loop, single Animated.Value driving a
 * staggered opacity. Used in conversation threads to communicate active
 * presence without a server-side typing channel.
 */
export function TypingPulse({ tone = 'cyan' }: { tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }),
    );
    animation.start();
    return () => animation.stop();
  }, [v]);
  const dotOpacity = (offset: number) =>
    v.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: offset === 0 ? [0.3, 1, 0.3, 0.3] : offset === 1 ? [0.3, 0.3, 1, 0.3] : [0.3, 0.3, 0.3, 1] });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(15,26,46,0.7)'), alignSelf: 'flex-start', borderWidth: 1, borderColor: palette.hairline }}>
      {[0, 1, 2].map((i) => (
        <Animated.View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, opacity: dotOpacity(i) }} />
      ))}
    </View>
  );
}

/**
 * Lightweight unread/new-event indicator. Renders nothing when count <= 0.
 */
export function UnreadBadge({
  count,
  tone = 'blue',
  dot = false,
  max = 99,
}: {
  count?: number;
  tone?: 'blue' | 'red' | 'yellow' | 'green' | 'purple' | 'black';
  dot?: boolean;
  max?: number;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  if (!dot && (!count || count <= 0)) return null;
  const bg = tone === 'red' ? palette.red
    : tone === 'yellow' ? palette.yellow
    : tone === 'green' ? palette.green
    : tone === 'purple' ? palette.purple
    : tone === 'black' ? palette.inkDark
    : palette.blue;
  if (dot) {
    return <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: bg, borderWidth: 1.5, borderColor: palette.white, shadowColor: bg, shadowOpacity: 0.9, shadowRadius: 6 }} />;
  }
  const safe = count ?? 0;
  const label = safe > max ? `${max}+` : String(safe);
  return (
    <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.white, shadowColor: bg, shadowOpacity: 0.7, shadowRadius: 8 }}>
      <Text style={{ color: appearanceMode === 'tactical' ? (tone === 'yellow' ? palette.inkDark : bg === palette.blue || bg === palette.cyan ? palette.onAccent : palette.white) : accentForeground(appearanceMode, bg), fontSize: 11, fontWeight: '900' }}>{label}</Text>
    </View>
  );
}

/**
 * Operational duty-mode chip. Pressable + tone-driven glow. Used in profile
 * header and as a quick selector. Lightweight so it can be rendered inline.
 */
export function StatusBadge({
  label,
  tone = 'green',
  active = false,
  onPress,
  icon: Icon,
  compact = false,
}: {
  label: string;
  tone?: 'statusBlue' | 'statusCyan' | 'green' | 'blue' | 'yellow' | 'cyan' | 'purple' | 'red';
  active?: boolean;
  onPress?: () => void;
  icon?: LucideIcon;
  compact?: boolean;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.green;
  const content = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: compact ? 10 : 12,
        paddingVertical: compact ? 6 : 8,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active ? color : `${color}55`,
        backgroundColor: active ? `${color}22` : `${color}10`,
        shadowColor: color,
        shadowOpacity: active ? 0.65 : 0,
        shadowRadius: 10,
      }}
    >
      {Icon ? <Icon color={color} size={compact ? 11 : 13} /> : <LiveDot tone={tone} size={5} />}
      <Text style={{ color, fontSize: compact ? 10 : 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' }}>{label}</Text>
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={() => { Haptics.selectionAsync(); onPress(); }} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }], opacity: pressed ? 0.85 : 1 })}>
      {content}
    </Pressable>
  );
}

/**
 * Elite operational trust ring. Renders a circular SVG-like progression
 * using overlapped rotated semicircles — no SVG dependency. Pulses a faint
 * cyan halo at high scores so verified drivers feel rewarded.
 */
export function TrustRing({ score, size = 96, label }: { score: number; size?: number; label?: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const color = clamped >= 92 ? palette.cyan : clamped >= 80 ? palette.green : clamped >= 65 ? palette.yellow : palette.red;
  const elite = clamped >= 92;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!elite) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, elite]);
  const ring = size;
  const stroke = 8;
  // Approximate progress arc using two half-disks rotated by progress angle.
  const angle = (clamped / 100) * 360;
  return (
    <View style={{ width: ring, height: ring, alignItems: 'center', justifyContent: 'center' }}>
      {elite ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: ring + 18,
            height: ring + 18,
            borderRadius: (ring + 18) / 2,
            backgroundColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.06, 0.22] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.05] }) }],
          }}
        />
      ) : null}
      {/* Track */}
      <View style={{ position: 'absolute', width: ring, height: ring, borderRadius: ring / 2, borderWidth: stroke, borderColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.10)') }} />
      {/* Progress arc — clipped half rotated by `angle` */}
      <View style={{ position: 'absolute', width: ring, height: ring, transform: [{ rotate: '-90deg' }] }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: ring / 2, height: ring, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, top: 0, width: ring, height: ring, borderRadius: ring / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderLeftColor: color, transform: [{ rotate: `${Math.min(180, angle)}deg` }] }} />
        </View>
        {angle > 180 ? (
          <View style={{ position: 'absolute', right: 0, top: 0, width: ring / 2, height: ring, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', right: 0, top: 0, width: ring, height: ring, borderRadius: ring / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderRightColor: color, transform: [{ rotate: `${angle - 180}deg` }] }} />
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color: palette.chrome, fontSize: 22, fontWeight: '900', letterSpacing: -0.5 }}>{clamped}</Text>
        {label ? <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase', marginTop: 2 }}>{label}</Text> : null}
      </View>
    </View>
  );
}

/**
 * Cinematic Mission Complete overlay. Self-contained modal — drop into any
 * screen with a `visible` boolean. Animates a centered medallion with a
 * radial sweep and a soft confetti-free glow. No sound (haptic only) so it
 * stays enterprise rather than gamey.
 */
export function MissionComplete({
  visible,
  title = 'Mission Complete',
  subtitle,
  payout,
  onClose,
}: {
  visible: boolean;
  title?: string;
  subtitle?: string;
  payout?: string;
  onClose?: () => void;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const scale = useRef(new Animated.Value(0.85)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) {
      opacity.setValue(0);
      scale.setValue(0.85);
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 80 }),
      Animated.timing(opacity, { toValue: 1, duration: 280, useNativeDriver: true }),
    ]).start();
    const animation = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true }),
    );
    animation.start();
    return () => animation.stop();
  }, [visible, scale, opacity, sweep]);
  const rot = sweep.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(2,6,14,0.78)'), alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Animated.View style={{ opacity, transform: [{ scale }], width: '100%', maxWidth: 360 }}>
          <View style={{ borderRadius: 28, padding: 24, overflow: 'hidden', borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.45)'), shadowColor: palette.cyan, shadowOpacity: 0.8, shadowRadius: 32, elevation: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(8,18,38,0.9)') }}>
            <LinearGradient colors={[legacyColor(appearanceMode, '#051433'), legacyColor(appearanceMode, '#0A2A6E'), legacyColor(appearanceMode, '#06203F')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            {/* Rotating sweep */}
            <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -80, left: -40, right: -40, bottom: -80, transform: [{ rotate: rot }] }}>
              <LinearGradient colors={['transparent', legacyColor(appearanceMode, 'rgba(34,211,238,0.18)'), 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
            <View style={{ alignItems: 'center', gap: 12 }}>
              <View style={{ width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(24,178,107,0.18)'), borderWidth: 2, borderColor: palette.green, shadowColor: palette.green, shadowOpacity: 0.85, shadowRadius: 20 }}>
                <CheckCircle2 color={palette.green} size={42} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Sparkles color={palette.cyan} size={14} />
                <Text style={{ color: palette.cyan, fontSize: 11, fontWeight: '900', letterSpacing: 1.6, textTransform: 'uppercase' }}>Shipment Secured</Text>
              </View>
              <Text style={{ color: palette.ink, fontSize: 26, fontWeight: '900', letterSpacing: -0.4, textAlign: 'center' }}>{title}</Text>
              {subtitle ? <Text style={{ color: legacyColor(appearanceMode, '#D8ECFF'), fontSize: 13, fontWeight: '700', textAlign: 'center', maxWidth: 280 }}>{subtitle}</Text> : null}
              {payout ? (
                <View style={{ marginTop: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.5)'), backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.10)') }}>
                  <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, textAlign: 'center' }}>PAYOUT CONFIRMED</Text>
                  <Text style={{ color: palette.ink, fontSize: 24, fontWeight: '900', letterSpacing: -0.5, textAlign: 'center', marginTop: 2 }}>{payout}</Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => { Haptics.selectionAsync(); onClose?.(); }}
                style={({ pressed }) => ({
                  marginTop: 10,
                  paddingHorizontal: 22,
                  paddingVertical: 12,
                  borderRadius: 14,
                  backgroundColor: pressed ? legacyColor(appearanceMode, 'rgba(34,211,238,0.25)') : legacyColor(appearanceMode, 'rgba(34,211,238,0.18)'),
                  borderWidth: 1,
                  borderColor: palette.cyan,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                })}
              >
                <Text style={{ color: palette.cyan, fontWeight: '900', letterSpacing: 1.2, fontSize: 12 }}>ARCHIVE MISSION</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Slim tactical progress bar. Used for chain-of-custody, readiness, route
 * completion. Animates fill width and pulses a soft accent line at the head.
 */
export function ProgressBar({
  progress,
  tone = 'cyan',
  height = 8,
  label,
  hint,
}: {
  progress: number;
  tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';
  height?: number;
  label?: string;
  hint?: string;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  const clamped = Math.max(0, Math.min(1, progress));
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: clamped, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [clamped, anim]);
  const widthInterp = anim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ gap: 6 }}>
      {label || hint ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          {label ? (
            <Text style={{ color: palette.chrome, fontSize: 11, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' }}>{label}</Text>
          ) : <View />}
          {hint ? (
            <Text style={{ color, fontSize: 11, fontWeight: '900', letterSpacing: 0.6 }}>{hint}</Text>
          ) : null}
        </View>
      ) : null}
      <View style={{ height, borderRadius: height, backgroundColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.10)'), overflow: 'hidden', borderWidth: 1, borderColor: palette.hairline }}>
        <Animated.View style={{ width: widthInterp, height: '100%', borderRadius: height }}>
          <LinearGradient colors={[`${color}55`, color]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 2, backgroundColor: palette.white, opacity: 0.9, shadowColor: color, shadowOpacity: 1, shadowRadius: 6 }} />
        </Animated.View>
      </View>
    </View>
  );
}

/**
 * Tactical mini-route visualization. Renders pickup → delivery as glowing
 * nodes connected by a hairline with an animated truck pulse positioned by
 * `progress`. No map dependency — fits any card.
 */
export function MiniRoute({
  origin,
  destination,
  progress = 0,
  etaLabel,
  remainingLabel,
}: {
  origin: string;
  destination: string;
  progress?: number;
  etaLabel?: string;
  remainingLabel?: string;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const clamped = Math.max(0.02, Math.min(0.98, progress));
  const flow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(flow, { toValue: 1, duration: 2600, easing: Easing.linear, useNativeDriver: true }),
    );
    animation.start();
    return () => animation.stop();
  }, [flow]);
  const dotTx = flow.interpolate({ inputRange: [0, 1], outputRange: [-12, 240] });
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>Origin</Text>
          <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900' }} numberOfLines={1}>{origin}</Text>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>Destination</Text>
          <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900' }} numberOfLines={1}>{destination}</Text>
        </View>
      </View>
      <View style={{ height: 28, justifyContent: 'center' }}>
        {/* hairline rail */}
        <View style={{ position: 'absolute', left: 12, right: 12, height: 2, backgroundColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.20)'), borderRadius: 2 }} />
        {/* progress glow */}
        <View style={{ position: 'absolute', left: 12, height: 2, width: `${clamped * 86}%`, borderRadius: 2 }}>
          <LinearGradient colors={[palette.cyan, palette.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </View>
        {/* flowing telemetry dot */}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 12, transform: [{ translateX: dotTx }], width: 6, height: 6, borderRadius: 3, backgroundColor: palette.cyan, opacity: 0.65 }} />
        {/* origin node */}
        <View style={{ position: 'absolute', left: 6, width: 14, height: 14, borderRadius: 7, backgroundColor: palette.blue, borderWidth: 2, borderColor: palette.white, shadowColor: palette.blue, shadowOpacity: 0.9, shadowRadius: 8 }} />
        {/* truck position */}
        <View style={{ position: 'absolute', left: `${6 + clamped * 84}%`, width: 20, height: 20, borderRadius: 10, backgroundColor: palette.steelHi, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.cyan, shadowColor: palette.cyan, shadowOpacity: 0.9, shadowRadius: 10 }}>
          <Truck color={palette.cyan} size={11} />
        </View>
        {/* destination node */}
        <View style={{ position: 'absolute', right: 6, width: 14, height: 14, borderRadius: 7, backgroundColor: 'transparent', borderWidth: 2, borderColor: palette.cyan, shadowColor: palette.cyan, shadowOpacity: 0.8, shadowRadius: 8 }} />
      </View>
      {etaLabel || remainingLabel ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -2 }}>
          <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>{remainingLabel ?? ''}</Text>
          <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 }}>{etaLabel ?? ''}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Compact tactical metric tile — large value, uppercase label, optional
 * tone-driven left accent bar. Use 2 or 3 per row inside any Card.
 */
export function MetricTile({
  label,
  value,
  hint,
  tone = 'cyan',
  icon: Icon,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';
  icon?: LucideIcon;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  return (
    <View style={{ flex: 1, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.55)'), borderWidth: 1, borderColor: palette.hairline, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: 0, top: 8, bottom: 8, width: 3, borderRadius: 2, backgroundColor: color, shadowColor: color, shadowOpacity: 0.8, shadowRadius: 6 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 8 }}>
        {Icon ? <Icon color={color} size={11} /> : null}
        <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{label}</Text>
      </View>
      <Text style={{ color: palette.chrome, fontSize: 20, fontWeight: '900', letterSpacing: -0.4, marginLeft: 8, marginTop: 4 }}>{value}</Text>
      {hint ? <Text style={{ color, fontSize: 10, fontWeight: '900', letterSpacing: 0.4, marginLeft: 8, marginTop: 2 }}>{hint}</Text> : null}
    </View>
  );
}

/**
 * Horizontal driver duty-mode strip. Renders all duty modes as tappable
 * StatusBadges so the cockpit can shift state in one tap. Active mode glows.
 */
export function DutyStrip({
  modes,
  activeKey,
  onSelect,
}: {
  modes: { key: string; label: string; tone: 'statusBlue' | 'statusCyan' | 'green' | 'blue' | 'yellow' | 'cyan' | 'purple' | 'red'; icon?: LucideIcon }[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <View style={{ overflow: 'hidden' }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {modes.map((m) => (
          <StatusBadge
            key={m.key}
            label={m.label}
            tone={m.tone}
            icon={m.icon}
            active={m.key === activeKey}
            onPress={() => onSelect(m.key)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * Compact route phase tag — used on cockpit cards to show the live NavPhase
 * with a destination chevron.
 */
export function RoutePhasePill({ label, tone = 'cyan' }: { label: string; tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple' }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = (palette as Record<string, string>)[tone] ?? palette.cyan;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: `${color}66`, backgroundColor: `${color}15` }}>
      <Navigation color={color} size={11} />
      <Text style={{ color, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>{label}</Text>
    </View>
  );
}

/**
 * Compact tactical mission stat row — clean ETA / metric / risk strip used
 * inside the cockpit mission card. Three equal columns separated by hairline
 * dividers, uppercase micro-labels, large tone-driven values. Replaces dense
 * inline metadata text with a scannable cockpit gauge cluster.
 */
export function CockpitStatRow({
  items,
}: {
  items: { label: string; value: string; tone?: 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple' }[];
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', borderRadius: 14, borderWidth: 1, borderColor: palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.5)'), overflow: 'hidden' }}>
      {items.map((it, i) => {
        const color = (palette as Record<string, string>)[it.tone ?? 'cyan'] ?? palette.cyan;
        return (
          <View key={`${it.label}-${i}`} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 10, borderLeftWidth: i === 0 ? 0 : 1, borderLeftColor: palette.hairline }}>
            <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }} numberOfLines={1}>{it.label}</Text>
            <Text style={{ color, fontSize: 15, fontWeight: '900', letterSpacing: -0.3, marginTop: 3 }} numberOfLines={1}>{it.value}</Text>
          </View>
        );
      })}
    </View>
  );
}

export { MapPin };

const stylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.void },
  content: { padding: 16, gap: 16, paddingBottom: 120 },
  /**
   * Shared max-content-width wrapper. Applied to non-dashboard scroll content
   * so screens stay readable on iPad/large tablets instead of stretching edge
   * to edge. No-op on phones (screen width < maxWidth). Compose after the
   * `content` style: contentContainerStyle={[styles.content, styles.centered]}.
   */
  centered: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: {
    backgroundColor: legacyColor(appearanceMode, 'rgba(10,18,36,0.55)'),
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.hairline,
    ...shadow,
    overflow: 'hidden',
  },
  hero: {
    borderRadius: 30,
    padding: 24,
    minHeight: 200,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: legacyColor(appearanceMode, 'rgba(127,210,255,0.35)'),
  },
  eyebrow: { color: legacyColor(appearanceMode, '#BEE7FF'), fontSize: 12, fontWeight: '900', letterSpacing: 1.6, textTransform: 'uppercase' },
  heroTitle: { color: appearanceMode === "tactical" ? palette.white : palette.ink, fontSize: 32, lineHeight: 36, fontWeight: '900', marginTop: 10, letterSpacing: -0.5 },
  heroBody: { color: legacyColor(appearanceMode, '#D8ECFF'), fontSize: 14, lineHeight: 20, marginTop: 12, maxWidth: 320 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  sectionTitle: { color: palette.chrome, fontSize: 20, fontWeight: '900', letterSpacing: 0.3 },
  muted: { color: palette.chromeMuted, fontSize: 13, fontWeight: '700', marginTop: 4 },
  link: { color: palette.cyan, fontSize: 12, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' },
  stat: {
    flex: 1,
    backgroundColor: palette.steel,
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: palette.hairline,
    overflow: 'hidden',
  },
  statValue: { fontSize: 24, fontWeight: '900', letterSpacing: -0.5 },
  statLabel: { color: palette.chromeMuted, fontSize: 12, fontWeight: '800', marginTop: 4, letterSpacing: 0.3, textTransform: 'uppercase' },
  pill: { flexShrink: 1, fontSize: 12, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
  pillWrap: { alignSelf: 'flex-start', maxWidth: '100%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  button: {
    minHeight: 56,
    borderRadius: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
    overflow: 'hidden',
    borderWidth: 1,
  },
  buttonText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.2, flexShrink: 1, textAlign: 'center' },
}); });
export const getUiStyles = (mode: AppearanceMode) => stylesVariants[mode];
export const styles = stylesVariants.tactical;
