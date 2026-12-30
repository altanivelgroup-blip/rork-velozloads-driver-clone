import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor, type Palette } from '@/constants/appearance';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AlertTriangle, Brain, CheckCircle2, ClipboardCheck, CloudSun, Fingerprint, Fuel, MapPin, ShieldCheck, Truck } from 'lucide-react-native';
import { ActionButton, Card, LiveDot, Pill, ScanSweep, Screen, SectionTitle, Stat, getUiStyles } from '@/components/ui';

import { useDriverLoads } from '@/providers/driverLoads';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import { PaymentTermsBadge } from '@/components/PaymentTermsBadge';
import { useDriverLoadEconomics } from '@/hooks/useDriverLoadEconomics';

type StopAddress = { street: string; city: string; state: string; zip: string };
type StopResult = { pickup: StopAddress; delivery: StopAddress };
const STOPS_URL = 'https://us-central1-hauldirect-16e5a.cloudfunctions.net/getDriverShipmentStops';

function riskColor(level: 'Low' | 'Medium' | 'High', palette: Palette = appearanceTokens('tactical').palette): string {
  return level === 'Low' ? palette.green : level === 'High' ? palette.red : palette.yellow;
}

export default function LoadDetailsScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const ld = ldVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { t } = useLanguage();
  const params = useLocalSearchParams<{ id?: string }>();
  const { getLoadById, marketplace, acceptLoad, accepting } = useDriverLoads();
  const { selectShipment } = useEcosystem();
  const { user } = useAuth();

  const load = useMemo(() => {
    if (params.id) return getLoadById(String(params.id));
    return marketplace[0];
  }, [params.id, getLoadById, marketplace]);
  const economicsById = useDriverLoadEconomics(load ? [load] : []);
  const economics = load ? economicsById.get(load.id) : undefined;

  const isAccepting = !!load && accepting === load.id;
  const isSecureListing = load?.source === 'SECURE_MARKETPLACE';
  const shipmentId = isSecureListing ? load?.documentId : undefined;
  const lookupKey = shipmentId && user ? `${user.uid}:${shipmentId}` : '';
  const [attempt, setAttempt] = useState(0);
  const [stopState, setStopState] = useState<{ key: string; data?: StopResult; error?: boolean }>({ key: '' });
  useEffect(() => {
    if (!shipmentId || !user || !lookupKey) return;
    const controller = new AbortController();
    let cancelled = false;
    setStopState({ key: lookupKey });
    (async () => {
      try {
        const token = await user.getIdToken();
        const response = await fetch(STOPS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ shipmentId }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Address lookup failed');
        const data = await response.json() as StopResult;
        if (!data?.pickup || !data?.delivery) throw new Error('Invalid address response');
        if (!cancelled) setStopState({ key: lookupKey, data });
      } catch {
        if (!cancelled) setStopState({ key: lookupKey, error: true });
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [shipmentId, user, lookupKey, attempt]);
  const stops = stopState.key === lookupKey ? stopState.data : undefined;
  const lookupFailed = stopState.key === lookupKey && stopState.error;
  const addressesReady = Boolean(stops?.pickup.street && stops.pickup.city && stops.pickup.state
    && stops.delivery.street && stops.delivery.city && stops.delivery.state);


  const onAccept = useCallback(async () => {
    if (!load) return;
    try {
      const id = await acceptLoad(load);
      if (id) {
        await selectShipment(id).catch(() => {});
        Alert.alert(
          t('Load accepted'),
          isSecureListing
            ? t('The secure marketplace accepted this load. Your assigned shipment will appear in Active Trip Center when confirmed.')
            : t('Telemetry activated. Active Trip Center updated. Dispatch chat opened.'),
          [
            { text: t('Open Trip'), onPress: () => router.replace('/(tabs)/trips' as never) },
          ],
        );
      }
    } catch (e) {
      Alert.alert(t('Accept failed'), e instanceof Error ? t(e.message) : t('Could not activate this load.'));
    }
  }, [acceptLoad, isSecureListing, load, router, selectShipment, t]);

  if (!load) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
          <Card>
            <Text style={{ color: palette.ink, fontWeight: '900' }}>{t('Load not found')}</Text>
            <Text style={styles.muted}>{t('It may have just been assigned to another driver. Pull back to the load board.')}</Text>
            <ActionButton label={t('Back to Loads')} tone="blue" onPress={() => router.back()} />
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  const eta = load.etaIso ? new Date(load.etaIso) : null;
  const netEstimate = economics?.net;
  const fuelEstimate = economics?.fuel;
  const marginPct = netEstimate !== undefined && load.payout > 0 ? Math.round((netEstimate / load.payout) * 100) : undefined;

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
        {/* Header / hero */}
        <Card style={{ borderColor: palette.cyan, borderWidth: 1.4 }}>
          <ScanSweep tone="cyan" />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LiveDot tone="cyan" />
            <Text style={{ color: palette.cyan, fontWeight: '900', fontSize: 11, letterSpacing: 1.4 }}>{t('MISSION •')} {load.id}</Text>
          </View>
          <Text style={{ color: palette.ink, fontSize: 28, fontWeight: '900', marginTop: 12, letterSpacing: -0.5 }}>
            ${load.payout.toLocaleString()} • {load.rpm.toFixed(2)}/mi
          </Text>
          <Text style={{ color: palette.muted, fontWeight: '700' }} numberOfLines={1}>
            {load.pickup.city}, {load.pickup.state} → {load.delivery.city}, {load.delivery.state}
          </Text>
          <PaymentTermsBadge hours={load.paymentTermsHours} />

          {/* Mini route */}
          <View style={ld.routeRow}>
            <View style={[ld.routeDot, { backgroundColor: palette.green }]} />
            <View style={ld.routeLine}>
              <LinearGradient colors={[palette.green, palette.blue, palette.purple]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </View>
            <View style={[ld.routeDot, { backgroundColor: palette.purple }]} />
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <Stat label={t('Net est.')} value={netEstimate === undefined ? "—" : "$" + netEstimate.toFixed(2)} tone="green" />
            <Stat label={t('Fuel')} value={fuelEstimate === undefined ? "—" : "$" + fuelEstimate.toFixed(2)} tone="yellow" />
            <Stat label={t('Tolls')} value={`$${load.tolls}`} tone="blue" />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <Stat label={t('Miles')} value={load.miles > 0 ? `${load.distanceEstimated ? "~" : ""}${load.miles}` : "—"} tone="blue" />
            <Stat label={t('Deadhead')} value={`${load.deadhead}mi`} tone="yellow" />
            <Stat label={t('ETA')} value={eta ? eta.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'} tone="cyan" />
          </View>
        </Card>

        {/* AI intelligence */}
        <Card style={{ borderColor: palette.purple, borderWidth: 1.2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Brain color={palette.purple} size={18} />
            <Text style={{ color: palette.purple, fontWeight: '900', letterSpacing: 1, fontSize: 12 }}>{t('AI INTELLIGENCE')}</Text>
          </View>
          <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 18, marginTop: 8 }}>{load.aiConfidence}% Compatible</Text>
          <Text style={styles.muted}>{t('Route, equipment, HOS window, and corridor demand cross-checked against your operational profile.')}</Text>
          <View style={ld.aiBar}>
            <LinearGradient colors={[palette.purple, palette.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[StyleSheet.absoluteFill, { width: `${load.aiConfidence}%` }]} />
          </View>
        </Card>

        {/* Route map placeholder */}
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <View style={ld.mapWrap}>
            <LinearGradient colors={[legacyColor(appearanceMode, '#020610'), legacyColor(appearanceMode, '#04122A'), legacyColor(appearanceMode, '#020610')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {Array.from({ length: 6 }).map((_, i) => (
                <View key={`r${i}`} style={{ position: 'absolute', left: 0, right: 0, top: 16 + i * 24, height: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(127,210,255,0.08)') }} />
              ))}
              {Array.from({ length: 8 }).map((_, i) => (
                <View key={`c${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: 12 + i * 40, width: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(127,210,255,0.06)') }} />
              ))}
            </View>
            <View style={ld.routePolyline} />
            <View style={[ld.mapPin, { left: 24, top: '62%', backgroundColor: palette.green }]} />
            <View style={[ld.mapPin, { right: 24, top: '24%', backgroundColor: palette.purple }]} />
            <View style={ld.mapChip}>
              <MapPin color={palette.cyan} size={12} />
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 11, letterSpacing: 0.8 }}>{load.corridor} • {load.miles > 0 ? `${load.distanceEstimated ? "~" : ""}${load.miles}mi` : t("Distance pending")}</Text>
            </View>
          </View>
        </Card>

        {/* Exact addresses are fetched for the signed-in driver. */}
        {(['pickup', 'delivery'] as const).map((kind) => {
          const endpoint = load[kind];
          const stop = stops?.[kind];
          const cityState = [stop?.city || endpoint.city, stop?.state || endpoint.state, stop?.zip].filter(Boolean).join(', ');
          return (
            <React.Fragment key={kind}>
              <SectionTitle title={t(kind === 'pickup' ? 'Pickup' : 'Delivery')} />
              <Card>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <View style={[ld.dot, { backgroundColor: kind === 'pickup' ? palette.green : palette.purple }]} />
                  <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 16 }}>
                    {isSecureListing ? t(kind === 'pickup' ? 'Pickup address' : 'Delivery address') : endpoint.dealer}
                  </Text>
                </View>
                {isSecureListing ? (
                  <>
                    {stop?.street ? <Text selectable style={{ color: palette.ink, fontWeight: '800', fontSize: 16, marginTop: 8 }}>{stop.street}</Text> : null}
                    <Text selectable style={styles.muted}>{cityState}</Text>
                    {!stops && !lookupFailed ? <Text style={styles.muted}>{t('Loading address…')}</Text> : null}
                    {stops && !stop?.street ? <Text style={styles.muted}>{t('Street address missing. This load needs correction before acceptance.')}</Text> : null}
                    {lookupFailed ? <Text style={styles.muted}>{t('Could not load the address. Please retry.')}</Text> : null}
                  </>
                ) : (
                  <>
                    <Text selectable style={styles.muted}>{[endpoint.address, endpoint.city, endpoint.state].filter(Boolean).join(', ')}</Text>
                    <Text style={styles.muted}>{t('Window')} {endpoint.window} • {endpoint.contact}</Text>
                    <Text style={{ color: palette.chromeMuted, marginTop: 8, fontStyle: 'italic' }}>{endpoint.instructions}</Text>
                  </>
                )}
              </Card>
            </React.Fragment>
          );
        })}
        {isSecureListing && lookupFailed ? <ActionButton label={t('Retry address lookup')} tone="black" onPress={() => { setStopState({ key: lookupKey }); setAttempt((n) => n + 1); }} /> : null}

        {/* Cargo summary */}
        <SectionTitle title={load.cargoType === 'auto' ? `${t('Vehicles')} (${load.vehicles.length})` : t('Freight')} />
        <Card>
          {load.freightSummary ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 16 }}>{load.freightSummary.commodity}</Text>
              <Text style={styles.muted}>{load.freightSummary.weightLbs.toLocaleString()} lbs • {load.freightSummary.pieceCount} {t('Pieces')} • {load.freightSummary.palletCount} {t('Pallets')}</Text>
              <Pill label={load.freightSummary.equipmentRequired ?? load.trailer} color={palette.cyan} />
            </View>
          ) : load.vehicles.map((v: any, i: number) => (
            <View key={v.vin} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: palette.line }}>
              <Truck color={palette.cyan} size={18} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.ink, fontWeight: '900' }}>{v.year} {v.make} {v.model}</Text>
                <Text style={{ color: palette.muted, fontWeight: '700', fontSize: 12 }}>VIN {v.vin}</Text>
              </View>
              <Pill label={v.condition} color={v.condition === 'Inop' ? palette.red : palette.green} />
            </View>
          ))}
          {load.cargoType === 'auto' && !isSecureListing ? (
            <>
              <View style={{ marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <ShieldCheck color={palette.cyan} size={14} />
                <Text style={{ flex: 1, color: palette.cyan, fontWeight: '900', fontSize: 11, letterSpacing: 0.6 }}>{t('VIN VERIFICATION PENDING ON PICKUP')}</Text>
              </View>
              <View style={{ marginTop: 10, gap: 10 }}>
                <ActionButton label={t('Open VIN Security')} tone="black" icon={Fingerprint} onPress={() => router.push(`/vin-security?loadId=${load.id}` as never)} />
                <ActionButton label={t('Vehicle Evidence Capture')} tone="black" icon={ClipboardCheck} onPress={() => router.push({ pathname: '/evidence', params: { id: load.id } } as never)} />
              </View>
            </>
          ) : null}
        </Card>

        {/* Transport & equipment */}
        <SectionTitle title={t('Transport')} />
        <Card>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pill label={load.transportType} color={statusColors.enRoute} />
            <Pill label={load.cdl} color={load.cdl === 'CDL' ? palette.purple : palette.blue} />
            <Pill label={load.trailer} color={palette.cyan} />
            {load.dealerPriority ? <Pill label={t('Dealer Priority')} color={palette.purple} /> : null}
            {load.hotDemand ? <Pill label={t('Hot Lane')} color={palette.red} /> : null}
          </View>
        </Card>

        {/* Weather + risk */}
        <SectionTitle title={t('Route Intelligence')} />
        <Card>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <CloudSun color={riskColor(load.risk.level, palette)} size={20} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.ink, fontWeight: '900' }}>{t('Weather:')} {t(load.risk.weather)}</Text>
              <Text style={{ color: riskColor(load.risk.level, palette), fontWeight: '800', marginTop: 2 }}>{load.risk.label}</Text>
              <Text style={styles.muted}>{t('AI suggests fuel stop at')} {Math.round(load.miles * 0.5)} mi {t('and')} {load.risk.level === 'Low' ? 15 : load.risk.level === 'High' ? 60 : 35} {t('min weather buffer.')}</Text>
            </View>
          </View>
        </Card>

        {/* Payout breakdown */}
        <SectionTitle title={t('Payout Breakdown')} />
        <Card>
          <Row label={t('Gross payout')} value={`$${load.payout}`} />
          <Row label={t('Estimated fuel (loaded + deadhead)')} value={fuelEstimate === undefined ? "—" : "-$" + fuelEstimate.toFixed(2)} tone="yellow" />
          <Row label={t('Tolls')} value={`-${load.tolls}`} tone="yellow" />
          <View style={ld.divider} />
          <Row label={t('Net estimate after fuel and tolls')} value={netEstimate === undefined ? "—" : "$" + netEstimate.toFixed(2)} tone="green" bold />
          <PaymentTermsBadge hours={load.paymentTermsHours} compact />
          {economics ? (
            <Text style={[styles.muted, { marginTop: 8 }]}>
              {economics.isLiveFuelPrice ? t('Live fuel price') : t('Estimated fuel price')} · ${economics.pricePerGallon.toFixed(2)}/gal · ${economics.mpgUsed.toFixed(1)} MPG {t('towing')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Fuel color={palette.cyan} size={12} />
            <Text style={{ color: palette.chromeMuted, fontWeight: '800', fontSize: 11 }}>
              {t('RPM')} ${load.rpm.toFixed(2)}/mi • {t('Net RPM')} {economics ? `${economics.netRpm.toFixed(2)}/mi` : "—"} • {t('Net margin')} {marginPct === undefined ? "—" : `${marginPct}%`}
            </Text>
          </View>
        </Card>

        {/* Dispatch notes */}
        <SectionTitle title={t('Dispatch Notes')} />
        <Card>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <AlertTriangle color={palette.yellow} size={18} />
            <Text style={{ flex: 1, color: palette.ink, fontWeight: '700' }}>{load.dispatchNotes}</Text>
          </View>
        </Card>

        {/* Actions — Driver can only message after accepting the load.
            No pre-acceptance messaging is exposed. The shipper/dispatch
            conversation is created on acceptance in the load provider. */}
        {/* Repeat the payment deadline right above Accept so it is seen at the moment of decision. */}
        <PaymentTermsBadge hours={load.paymentTermsHours} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><ActionButton label={t(isAccepting ? 'Activating…' : 'Accept Load')} tone="blue" icon={CheckCircle2} disabled={isSecureListing && !addressesReady} onPress={onAccept} /></View>
        </View>
      </ScrollView>
    </Screen>
  );
}

function Row({ label, value, tone = 'blue', bold = false }: { label: string; value: string; tone?: 'blue' | 'green' | 'yellow' | 'red'; bold?: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const color = tone === 'green' ? palette.green : tone === 'yellow' ? palette.yellow : tone === 'red' ? palette.red : palette.ink;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text style={{ color: palette.muted, fontWeight: '700' }}>{label}</Text>
      <Text style={{ color, fontWeight: bold ? '900' : '800', fontSize: bold ? 18 : 14 }}>{value}</Text>
    </View>
  );
}

const ldVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  routeDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: palette.white, shadowColor: palette.blue, shadowOpacity: 0.5, shadowRadius: 6 },
  routeLine: { flex: 1, height: 2, borderRadius: 1, overflow: 'hidden' },
  aiBar: { marginTop: 12, height: 6, borderRadius: 3, backgroundColor: `${palette.purple}22`, overflow: 'hidden' },
  mapWrap: { height: 180, borderRadius: 24, overflow: 'hidden' },
  mapPin: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: palette.white },
  mapChip: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.6)'), borderWidth: 1, borderColor: palette.hairline },
  routePolyline: { position: 'absolute', left: 28, right: 28, top: '50%', height: 2.5, backgroundColor: palette.statusCyan, opacity: 0.85, shadowColor: palette.statusCyan, shadowOpacity: 1, shadowRadius: 10, transform: [{ translateY: -1 }, { rotate: '-10deg' }] },
  dot: { width: 10, height: 10, borderRadius: 5 },
  divider: { height: 1, backgroundColor: palette.line, marginVertical: 8 },
}); });
