import { useAppearance } from '@/providers/appearance';
import { legacyColor } from '@/constants/appearance';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ChevronRight,
  Clock,
  Compass,
  Eye,
  Gauge,
  Navigation as NavIcon,
  Waves,
} from 'lucide-react-native';
import { ActionButton, Card, LiveDot, MetricTile, Pill, ProgressBar, ScanSweep, Screen, SectionTitle, getUiStyles } from '@/components/ui';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useEcosystem } from '@/providers/ecosystem';
import { useDriverNavigation } from '@/providers/driverNavigation';
import { compositeScore, deriveRisk, SEVERITY_LABEL, SEVERITY_TONE, type RiskModule, type Severity } from '@/utils/corridorRisk';

function RiskScoreRing({ score }: { score: number }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const sev: Severity = clamped >= 70 ? 'critical' : clamped >= 45 ? 'elevated' : clamped >= 22 ? 'moderate' : 'low';
  const color = clamped >= 70 ? palette.purple : clamped >= 45 ? palette.red : clamped >= 22 ? palette.yellow : palette.green;
  const pulse = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1600, useNativeDriver: true }),
      ]),
    ).start();
    Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true }),
    ).start();
  }, [pulse, sweep]);
  const rot = sweep.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const angle = (clamped / 100) * 360;
  const size = 132;
  const stroke = 10;
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: size + 28,
          height: size + 28,
          borderRadius: (size + 28) / 2,
          backgroundColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.05, 0.18] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.04] }) }],
        }}
      />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, transform: [{ rotate: rot }] }}>
        <LinearGradient colors={['transparent', `${color}55`, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: legacyColor(appearanceMode, 'rgba(120,170,255,0.10)') }} />
      <View style={{ position: 'absolute', width: size, height: size, transform: [{ rotate: '-90deg' }] }}>
        <View style={{ position: 'absolute', left: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderLeftColor: color, transform: [{ rotate: `${Math.min(180, angle)}deg` }] }} />
        </View>
        {angle > 180 ? (
          <View style={{ position: 'absolute', right: 0, top: 0, width: size / 2, height: size, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', right: 0, top: 0, width: size, height: size, borderRadius: size / 2, borderWidth: stroke, borderColor: 'transparent', borderTopColor: color, borderRightColor: color, transform: [{ rotate: `${angle - 180}deg` }] }} />
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' }}>Risk Index</Text>
        <Text style={{ color: palette.chrome, fontSize: 38, fontWeight: '900', letterSpacing: -1, marginTop: 2 }}>{clamped}</Text>
        <Text style={{ color, fontSize: 10, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: -2 }}>{SEVERITY_LABEL[sev]}</Text>
      </View>
    </View>
  );
}

function RiskTile({ m, onPress }: { m: RiskModule; onPress?: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const tone = SEVERITY_TONE[m.severity];
  const color = (palette as Record<string, string>)[tone] ?? palette.green;
  const Icon = m.icon;
  const pulse = useRef(new Animated.Value(0)).current;
  const isHot = m.severity === 'elevated' || m.severity === 'critical';
  useEffect(() => {
    if (!isHot) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, isHot]);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ width: '48%', transform: [{ scale: pressed ? 0.98 : 1 }] })}>
      <View style={{ borderRadius: 18, padding: 14, borderWidth: 1, borderColor: isHot ? `${color}66` : palette.hairline, backgroundColor: legacyColor(appearanceMode, 'rgba(8,16,32,0.55)'), overflow: 'hidden', minHeight: 138 }}>
        <LinearGradient colors={[`${color}10`, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        {isHot ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: -20,
              right: -20,
              width: 80,
              height: 80,
              borderRadius: 40,
              backgroundColor: color,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.06, 0.16] }),
            }}
          />
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}1A`, borderWidth: 1, borderColor: `${color}55` }}>
            <Icon color={color} size={16} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <LiveDot tone={tone} size={5} />
            <Text style={{ color, fontSize: 9, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{SEVERITY_LABEL[m.severity]}</Text>
          </View>
        </View>
        <Text style={{ color: palette.chrome, fontSize: 14, fontWeight: '900', marginTop: 10, letterSpacing: 0.2 }}>{m.title}</Text>
        <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', marginTop: 4 }} numberOfLines={2}>{m.summary}</Text>
        {m.metric ? (
          <Text style={{ color, fontSize: 13, fontWeight: '900', marginTop: 8, letterSpacing: -0.2 }}>{m.metric}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function WeatherRiskScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const router = useRouter();
  const { activeShipment } = useEcosystem();
  const { etaMinutes, remainingMiles } = useDriverNavigation();

  const corridor = useMemo(() => {
    const o = activeShipment?.origin;
    const d = activeShipment?.destination;
    if (o && d) return `${o.city} ${d.city}`;
    return 'Dallas Nashville';
  }, [activeShipment]);

  const baseRisk: 'Low' | 'Medium' | 'High' = activeShipment?.weatherRisk ?? 'Medium';
  const modules = useMemo(() => deriveRisk(corridor, baseRisk), [corridor, baseRisk]);

  // Composite risk score: weighted sum of module severities, clamped 0–100.
  const score = useMemo(() => compositeScore(modules), [modules]);

  const topRisks = useMemo(() => modules.filter((m) => m.severity === 'elevated' || m.severity === 'critical').slice(0, 3), [modules]);

  const corridorLabel = useMemo(() => {
    const o = activeShipment?.origin;
    const d = activeShipment?.destination;
    if (o && d) return `${o.city}, ${o.state} → ${d.city}, ${d.state}`;
    return 'Dallas, TX → Nashville, TN';
  }, [activeShipment]);

  const etaImpactMin = useMemo(() => {
    if (score >= 70) return 42;
    if (score >= 45) return 24;
    if (score >= 22) return 11;
    return 4;
  }, [score]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={[getUiStyles(appearanceMode).content, getUiStyles(appearanceMode).centered]} showsVerticalScrollIndicator={false}>
        {/* Operational corridor header */}
        <Card>
          <ScanSweep tone="cyan" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LiveDot tone="cyan" />
            <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 1.6, textTransform: 'uppercase' }}>
              Weather & Risk Center
            </Text>
            <View style={{ flex: 1 }} />
            <Pill label="Live" color={palette.cyan} />
          </View>
          <Text style={{ color: palette.chrome, fontSize: 22, fontWeight: '900', marginTop: 10, letterSpacing: -0.3 }}>
            {corridorLabel}
          </Text>
          <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
            Operational awareness across 8 risk channels • {remainingMiles != null ? `${Math.round(remainingMiles)} mi remaining` : 'corridor scan active'}
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 18 }}>
            <RiskScoreRing score={score} />
            <View style={{ flex: 1, gap: 10 }}>
              <View>
                <Text style={{ color: palette.chromeMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' }}>Composite Risk</Text>
                <ProgressBar progress={score / 100} tone={score >= 70 ? 'purple' : score >= 45 ? 'red' : score >= 22 ? 'yellow' : 'green'} />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <MetricTile label="ETA Impact" value={`+${etaImpactMin}m`} tone={etaImpactMin >= 30 ? 'red' : etaImpactMin >= 15 ? 'yellow' : 'green'} icon={Clock} />
                <MetricTile label="Visibility" value={score >= 45 ? 'Reduced' : 'Clear'} tone={score >= 45 ? 'yellow' : 'green'} icon={Eye} />
              </View>
            </View>
          </View>
        </Card>

        {/* AI Co-pilot recommendation */}
        {topRisks.length > 0 ? (
          <Card style={{ borderColor: palette.cyan, borderWidth: 1.2 }}>
            <ScanSweep tone="purple" />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Compass color={palette.cyan} size={16} />
              <Text style={{ color: palette.cyan, fontSize: 10, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' }}>AI Co-Pilot Recommendation</Text>
            </View>
            <Text style={{ color: palette.chrome, fontSize: 15, fontWeight: '900', letterSpacing: -0.2 }}>
              {topRisks[0].severity === 'critical'
                ? `Defer departure or add ${etaImpactMin}m ETA buffer.`
                : `Maintain reduced speed through ${topRisks[0].title.toLowerCase()} corridor.`}
            </Text>
            <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 6 }}>
              {topRisks.map((r) => r.title).join(' • ')} contribute the highest operational risk on this corridor.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="Request Reroute" tone="blue" icon={NavIcon} onPress={() => router.push('/messages' as never)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton label="Acknowledge" tone="black" onPress={() => {}} />
              </View>
            </View>
          </Card>
        ) : null}

        {/* Risk modules grid */}
        <SectionTitle title="Operational Risk Channels" action={`${modules.filter((m) => m.severity === 'elevated' || m.severity === 'critical').length} active`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {modules.map((m) => (
            <RiskTile key={m.id} m={m} />
          ))}
        </View>

        {/* Active advisories list */}
        <SectionTitle title="Active Advisories" />
        {topRisks.length === 0 ? (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(24,178,107,0.16)'), borderWidth: 1, borderColor: palette.green }}>
                <Gauge color={palette.green} size={18} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900' }}>Corridor stable</Text>
                <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>No elevated operational risks detected. Continue scheduled mission.</Text>
              </View>
            </View>
          </Card>
        ) : (
          topRisks.map((m) => {
            const tone = SEVERITY_TONE[m.severity];
            const color = (palette as Record<string, string>)[tone] ?? palette.yellow;
            const Icon = m.icon;
            return (
              <Card key={m.id} style={{ borderColor: `${color}55` }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                  <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}1A`, borderWidth: 1, borderColor: `${color}66` }}>
                    <Icon color={color} size={18} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 14 }}>{m.title}</Text>
                      <Pill label={SEVERITY_LABEL[m.severity]} color={color} />
                    </View>
                    <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 6 }}>{m.detail}</Text>
                    {m.metric ? (
                      <Text style={{ color, fontSize: 11, fontWeight: '900', marginTop: 6, letterSpacing: 0.6, textTransform: 'uppercase' }}>{m.metric}</Text>
                    ) : null}
                  </View>
                  <ChevronRight color={palette.chromeMuted} size={16} />
                </View>
              </Card>
            );
          })
        )}

        {/* Footer intelligence strip */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Waves color={palette.cyan} size={14} />
            <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, flex: 1 }}>
              Risk intelligence synthesized from corridor telemetry, DOT advisories, weather feeds, and AI route analysis.
            </Text>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}
