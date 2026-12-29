import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useMemo, useRef } from 'react';
import { Alert, Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Brain, ChevronRight, ClipboardCheck, Flame, Headphones, MapPin, MessageSquare, Navigation2, Radio, Route, ShieldCheck } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { ActionButton, Card, LiveDot, MissionComplete, Pill, ScanSweep, Screen, SectionTitle, Stat, StatusBadge, TelemetryBars, UnreadBadge, getUiStyles } from '@/components/ui';
import { DUTY_LABEL, DUTY_TONE, useDriverStatus } from '@/providers/driverStatus';
import { tripSteps } from '@/data/mock';

import { useAuth } from '@/providers/auth';
import { useEcosystem, type Shipment } from '@/providers/ecosystem';
import { useActiveSos } from '@/providers/emergencyCommand';
import { planShipmentConversation } from '@/utils/shipmentConversation';
import { vehicleCountOf, vehicleDeliveryScope } from '@/services/assignmentBoard';
import { useShipmentUnread } from '@/providers/readState';
import type { BackhaulOpportunity } from '@/providers/driverLoads';
import { fetchDriverBackhaulRecommendations, type DriverBackhaulRecommendation } from '@/services/driverBackhaul';
import { PaymentTermsBadge } from '@/components/PaymentTermsBadge';
import { useDriverNavigation, APPROACHING_RADIUS_MI } from '@/providers/driverNavigation';
import { useShipmentEvidence } from '@/providers/evidence';
import { useVinSecurity } from '@/providers/vinSecurity';
import { vehiclePickupReadiness } from '@/utils/vehiclePickupReadiness';
import { manifestVehicles, allVehiclesVerified } from '@/utils/vehicleVin';
import { buildReadinessInput, computeReadiness, isFreightShipment } from '@/utils/evidence';
import { compositeScore, corridorSegments, deriveRisk, SEVERITY_LABEL, scoreToSeverity, severityColor, type Severity } from '@/utils/corridorRisk';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import CustomerTrackingShare from "@/components/CustomerTrackingShare";
import DriverArrivalCard from "@/components/DriverArrivalCard";
import SignedDocumentCard from "@/components/SignedDocumentCard";
import { useDriverLoadEconomics } from '@/hooks/useDriverLoadEconomics';

const STATUS_ORDER: Shipment['status'][] = [
  'Load Accepted',
  'En Route',
  'Pickup',
  'In Transit',
  'Delivered',
  'Completed',
];

function finiteLoadNumber(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(/[$,]/g, '').trim()) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function indexFor(status?: Shipment['status']): number {
  if (!status) return 0;
  // Map ecosystem status onto the displayed 8-step timeline.
  switch (status) {
    case 'Load Accepted': return 0;
    case 'Pickup': return 2;
    case 'En Route': return 1;
    case 'In Transit': return 4;
    case 'Delivered': return 6;
    case 'Completed': return 7;
    default: return 4;
  }
}

export default function TripsScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const { user } = useAuth();
  const { activeShipment, openShipments, shipments, selectShipment, updateShipmentStatus, uploadShipmentEvidence, ensureShipmentConversation, ensureEmergencyConversation } = useEcosystem();
  const tripEconomicsInput = useMemo(() => {
    if (!activeShipment) return [];
    const data = activeShipment as Shipment & Record<string, unknown>;
    const pricing = data.pricing && typeof data.pricing === 'object' ? data.pricing as Record<string, unknown> : {};
    const pickup = activeShipment.pickup ?? activeShipment.origin;
    return [{
      id: activeShipment.id,
      payout: finiteLoadNumber(data.payout) ?? finiteLoadNumber(data.carrierPay) ?? finiteLoadNumber(data.rate) ?? 0,
      miles: finiteLoadNumber(data.miles) ?? finiteLoadNumber(data.distanceMiles) ?? finiteLoadNumber(pricing.distanceMiles) ?? 0,
      deadhead: finiteLoadNumber(data.deadhead) ?? finiteLoadNumber(data.deadheadMiles) ?? 0,
      tolls: finiteLoadNumber(data.tolls) ?? 0,
      pickup: { state: pickup?.state },
    }];
  }, [activeShipment]);
  const tripEconomicsById = useDriverLoadEconomics(tripEconomicsInput);
  const tripEconomics = activeShipment ? tripEconomicsById.get(activeShipment.id) : undefined;
  const { activeSosId } = useActiveSos();
  const [backhaulRecommendations, setBackhaulRecommendations] = React.useState<DriverBackhaulRecommendation[]>([]);
  const [backhaulLoading, setBackhaulLoading] = React.useState(false);
  const [backhaulError, setBackhaulError] = React.useState<string | null>(null);
  const router = useRouter();
  const [uploading, setUploading] = React.useState<'bol' | 'pod' | null>(null);
  const unread = useShipmentUnread(activeShipment?.id);
  const { mode } = useDriverStatus();
  const { leg, phase, phaseLabel, remainingMiles, etaMinutes, startNavigation, isApproaching, hasArrived, permission } = useDriverNavigation();
  const { evidence, odometer, signatures } = useShipmentEvidence(activeShipment?.id);
  const { verificationsForShipment } = useVinSecurity();

  // Start backhaul planning as soon as a load is assigned. Suggestions are
  // planned for after the current delivery; the driver decides whether to accept.
  useEffect(() => {
    let cancelled = false;
    if (!user || !activeShipment) {
      setBackhaulRecommendations([]);
      setBackhaulError(null);
      setBackhaulLoading(false);
      return () => { cancelled = true; };
    }
    setBackhaulRecommendations([]);
    setBackhaulError(null);
    setBackhaulLoading(true);
    fetchDriverBackhaulRecommendations(user, activeShipment.id)
      .then((result) => {
        if (!cancelled) setBackhaulRecommendations(result.recommendations);
      })
      .catch((error: unknown) => {
        if (!cancelled) setBackhaulError(error instanceof Error ? error.message : 'Backhaul suggestions are temporarily unavailable.');
      })
      .finally(() => {
        if (!cancelled) setBackhaulLoading(false);
      });
    return () => { cancelled = true; };
  }, [user, activeShipment?.id]);

  const freight = isFreightShipment(activeShipment);
  const hasVehicles = !!activeShipment?.vehicles && activeShipment.vehicles.trim().length > 0;
  const vinStatus = useMemo(() => {
    if (!activeShipment) return { verified: false, blocked: false };
    const list = verificationsForShipment(activeShipment.id);
    return { verified: allVehiclesVerified(manifestVehicles(activeShipment), list), blocked: !allVehiclesVerified(manifestVehicles(activeShipment), list) };
  }, [activeShipment, verificationsForShipment]);

  const pickupReady = useMemo(
    () => !freight ? vehiclePickupReadiness(activeShipment, activeShipment ? verificationsForShipment(activeShipment.id) : [], evidence, signatures.dealer, odometer.pickup) :
      computeReadiness(
        'pickup',
        buildReadinessInput('pickup', evidence, signatures.dealer, {
          odometerValue: odometer.pickup,
          hasVehicles,
          vinVerified: vinStatus.verified,
          vinBlocked: vinStatus.blocked,
        }),
        freight,
      ),
    [evidence, signatures.dealer, odometer.pickup, hasVehicles, vinStatus, freight, activeShipment, verificationsForShipment],
  );
  const deliveryReady = useMemo(
    () =>
      computeReadiness(
        'delivery',
        buildReadinessInput('delivery', evidence, signatures.customer, {
          odometerValue: odometer.delivery,
          hasVehicles,
          podConfirmed: activeShipment?.podStatus === 'uploaded',
        }),
        freight,
      ),
    [evidence, signatures.customer, odometer.delivery, hasVehicles, activeShipment?.podStatus, freight],
  );

  const openEvidence = (evPhase: 'pickup' | 'delivery') => {
    if (!activeShipment) return;
    router.push({ pathname: '/evidence', params: { id: activeShipment.id, phase: evPhase } } as never);
  };
  const [missionComplete, setMissionComplete] = React.useState<{ id: string; title: string; payout?: string } | null>(null);
  const completedRef = useRef<Set<string>>(new Set());

  // Trigger the cinematic completion overlay when a shipment reaches Delivered/Completed.
  useEffect(() => {
    if (!activeShipment) return;
    const isDone = activeShipment.status === 'Delivered' || activeShipment.status === 'Completed';
    if (!isDone || completedRef.current.has(activeShipment.id)) return;
    completedRef.current.add(activeShipment.id);
    const route = `${activeShipment.origin?.city ?? ''} → ${activeShipment.destination?.city ?? ''}`;
    const payout = (activeShipment as Shipment & { payout?: number }).payout;
    setMissionComplete({
      id: activeShipment.id,
      title: 'Mission Complete',
      payout: typeof payout === 'number' ? `${payout.toLocaleString()}` : undefined,
    });
    // Suppress route var lint when payout missing
    void route;
  }, [activeShipment]);

  const openTimeline = () => {
    router.push(activeShipment ? `/shipment-timeline?id=${activeShipment.id}` : '/shipment-timeline');
  };

  const status: Shipment['status'] = activeShipment?.status ?? 'Load Accepted';
  const currentIndex = useMemo(() => indexFor(status), [status]);

  const title = activeShipment
    ? `${activeShipment.origin?.city ?? '—'}, ${activeShipment.origin?.state ?? ''} → ${activeShipment.destination?.city ?? '—'}, ${activeShipment.destination?.state ?? ''}`
    : t('No active or completed trips.');
  const activeShipmentLoadId = (activeShipment as (typeof activeShipment & { loadId?: string }) | null)?.loadId;
  const activeLoadNumberLabel = activeShipment?.loadNumber?.trim() || activeShipmentLoadId?.trim() || 'Pending';

  const advance = async () => {
    if (!activeShipment) {
      Alert.alert(t('No active shipment'), t('When HQ assigns a shipment it will appear here in realtime.'));
      return;
    }
    const idx = STATUS_ORDER.indexOf(activeShipment.status as Shipment['status']);
    const next = STATUS_ORDER[Math.min(STATUS_ORDER.length - 1, Math.max(0, idx) + 1)];

    // Evidence gating — a vehicle cannot be marked picked up or delivered
    // until the required chain-of-custody evidence is complete.
    const crossesPickup = next === 'Pickup' || next === 'In Transit';
    if (crossesPickup && !pickupReady.complete) {
      Alert.alert(
        t('Pickup evidence required'),
        `${t('Complete pickup evidence before marking picked up.')}\n\n${t('Missing:')}\n• ${pickupReady.missing.map((item) => t(item)).join('\n• ')}`,
        [
          { text: t('Cancel'), style: 'cancel' },
          { text: t('Open Evidence'), onPress: () => openEvidence('pickup') },
        ],
      );
      return;
    }
    if (next === 'Delivered' && !deliveryReady.complete) {
      Alert.alert(
        t('Delivery evidence required'),
        `${t('Complete delivery evidence before marking delivered.')}\n\n${t('Missing:')}\n• ${deliveryReady.missing.map((item) => t(item)).join('\n• ')}`,
        [
          { text: t('Cancel'), style: 'cancel' },
          { text: t('Open Evidence'), onPress: () => openEvidence('delivery') },
        ],
      );
      return;
    }
    const vehicleCount = vehicleCountOf(activeShipment as Shipment & { vehiclesDetail?: unknown });
    if (!freight && next === 'Delivered' && vehicleDeliveryScope(vehicleCount).requiresSeparateModel) {
      const confirmed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          t('Shipment delivery'),
          t('This marks the whole shipment delivered. It does not record a separate delivered status for each VIN.'),
          [
            { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('Mark shipment delivered'), onPress: () => resolve(true) },
          ],
        );
      });
      if (!confirmed) return;
    }
    try {
      await updateShipmentStatus(activeShipment.id, next);
    } catch (e) {
      Alert.alert(t('Update failed'), e instanceof Error ? e.message : t('Could not sync status.'));
    }
  };

  const uploadEvidence = async (slot: 'bol' | 'pod') => {
    if (!activeShipment) {
      Alert.alert(t('No active shipment'), t(slot === 'bol' ? 'A BOL upload will sync to the dealer portal when assigned.' : 'A POD upload will sync to the dealer portal when assigned.'));
      return;
    }
    setUploading(slot);
    try {
      const result = await uploadShipmentEvidence(activeShipment.id, slot);
      if (result) {
        Alert.alert(t(slot === 'bol' ? 'BOL synced' : 'POD synced'), t('Dealer portal, HQ, and Fleet have been notified.'));
      }
    } catch (e) {
      Alert.alert(t('Upload failed'), e instanceof Error ? e.message : t(slot === 'bol' ? 'Could not sync BOL.' : 'Could not sync POD.'));
    } finally {
      setUploading(null);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 3, height: 16, borderRadius: 2, backgroundColor: palette.cyan, shadowColor: palette.cyan, shadowOpacity: 0.8, shadowRadius: 8 }} />
            <Text style={{ color: palette.chrome, fontSize: 20, fontWeight: '900', letterSpacing: 0.3 }}>{t('Active Trip Center')}</Text>
          </View>
          <StatusBadge label={t(DUTY_LABEL[mode])} tone={DUTY_TONE[mode]} compact />
        </View>
        {openShipments.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '900', letterSpacing: 1.1 }}>
              {t(openShipments.length === 1 ? '{count} assigned' : '{count} assigned loads', { count: openShipments.length }).toUpperCase()}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
              {openShipments.map((load) => {
                const selected = load.id === activeShipment?.id;
                const loadLabel = load.loadNumber?.trim() || load.id;
                const route = `${load.origin?.city ?? '—'} → ${load.destination?.city ?? '—'}`;
                return (
                  <Pressable
                    key={load.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      if (selected) return;
                      Haptics.selectionAsync().catch(() => {});
                      selectShipment(load.id).catch(() => {});
                    }}
                    style={({ pressed }) => ({
                      width: 168,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderRadius: 14,
                      backgroundColor: selected ? legacyColor(appearanceMode, 'rgba(34,211,238,0.12)') : palette.steel,
                      borderWidth: 1,
                      borderColor: selected ? palette.cyan : palette.hairline,
                      opacity: pressed ? 0.82 : 1,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    })}
                  >
                    <Text style={{ color: selected ? palette.cyan : palette.chrome, fontSize: 13, fontWeight: '900' }} numberOfLines={1}>
                      {loadLabel}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: '700', marginTop: 3 }} numberOfLines={1}>
                      {route}
                    </Text>
                    <Text style={{ color: selected ? palette.chrome : palette.muted, fontSize: 10, fontWeight: '800', marginTop: 6 }} numberOfLines={1}>
                      {selected ? t('Working') : t(load.status)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
        <Card style={unread.hasCritical ? { borderColor: palette.red, borderWidth: 1.5 } : unread.count > 0 ? { borderColor: palette.blue, borderWidth: 1.2 } : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pill label={t(status)} color={status === 'Delivered' ? statusColors.delivered : status === 'Emergency' ? statusColors.emergency : status === 'Pickup' ? statusColors.attention : statusColors.enRoute} />
            {unread.count > 0 ? <UnreadBadge count={unread.count} tone={unread.hasCritical ? 'red' : unread.hasAttention ? 'yellow' : 'blue'} /> : null}
          </View>
          {unread.topTitle ? (
            <Text style={{ color: unread.hasCritical ? palette.red : palette.blue, fontWeight: '800', fontSize: 12, marginTop: 8 }} numberOfLines={1}>
              {unread.hasCritical ? '⚠ ' : '• '}{unread.topTitle}
            </Text>
          ) : null}
          <Text style={{ fontSize: 24, fontWeight: '900', marginTop: 12, color: legacyColor(appearanceMode, '#FFFFFF') }}>{title}</Text>
          {activeShipment ? (
            <>
              <Text style={[styles.muted, { fontWeight: '900' }]}>{t('Load # {loadNumber}', { loadNumber: activeLoadNumberLabel })}</Text>
              <Text style={styles.muted}>
                {activeShipment?.vehicles ?? '—'} • {t('Dealer load')}{activeShipment?.etaIso ? ` • ${t('ETA {time}', { time: new Date(activeShipment.etaIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) })}` : ''}
              </Text>
              {vehicleDeliveryScope(vehicleCountOf(activeShipment as Shipment & { vehiclesDetail?: unknown })).requiresSeparateModel ? (
                <Text style={[styles.muted, { color: palette.yellow, marginTop: 6 }]}>
                  {t('Several VINs share this shipment. Status applies to the shipment, not each vehicle.')}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <Stat label={t('ETA')} value={etaMinutes != null ? (etaMinutes < 60 ? `${etaMinutes}m` : `${Math.floor(etaMinutes / 60)}h ${etaMinutes % 60}m`) : '—'} />
                <Stat
                  label={t('Fuel')}
                  value={tripEconomics && tripEconomics.totalMiles > 0
                    ? '$' + tripEconomics.fuel
                    : activeShipment?.fuelEstimate != null ? '$' + activeShipment.fuelEstimate : '—'}
                  tone="yellow"
                />
                <Stat label={t('Risk')} value={activeShipment?.weatherRisk ? t(activeShipment.weatherRisk) : '—'} tone="yellow" />
              </View>
              {tripEconomics && tripEconomics.totalMiles > 0 ? (
                <Text style={[styles.muted, { marginTop: 7, fontWeight: '800' }]}>
                  {tripEconomics.isLiveFuelPrice ? t('Live fuel price') : t('Estimated fuel price')} · ${tripEconomics.pricePerGallon.toFixed(2)}/gal · ${tripEconomics.mpgUsed.toFixed(1)} {t('MPG towing')} · {t('Net est.')} ${tripEconomics.net}
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.muted} numberOfLines={1}>{t('Accept a published load to begin a trip.')}</Text>
          )}
        </Card>

        {activeShipment && user?.uid === activeShipment.driverId && !activeShipment.deliveryEvidenceComplete && !["Delivered","Completed"].includes(activeShipment.status) && (activeShipment as Shipment & {driverAcceptance?: {receiptId?: string; driverId?:string}}).driverAcceptance?.receiptId ? (
          <DriverArrivalCard key={activeShipment.id + ":" + String(activeShipment.pickupEvidenceComplete === true)} shipment={activeShipment} />
        ) : null}
        <TacticalMap status={status} shipment={activeShipment ?? undefined} />

        {activeShipment && user?.uid === activeShipment.driverId && activeShipment.pickupEvidenceComplete === true && ["In Transit","Delayed"].includes(activeShipment.status) ? (
          <CustomerTrackingShare key={activeShipment.id} shipmentId={activeShipment.id} />
        ) : null}

        {activeShipment && user?.uid === activeShipment.driverId && activeShipment.pickupEvidenceComplete === true ? (
          <SignedDocumentCard key={activeShipment.id} shipment={activeShipment} />
        ) : null}
        {shipments.filter(load => load.id !== activeShipment?.id && user?.uid === load.driverId && load.deliveryEvidenceComplete === true && ['Delivered','Completed'].includes(load.status)).slice(0,5).map(load => (
          <SignedDocumentCard key={load.id} shipment={load} />
        ))}

        {activeShipment && leg ? (
          <Card style={{ borderColor: isApproaching ? palette.yellow : hasArrived ? palette.green : palette.statusCyan, borderWidth: 1.4 }}>
            <ScanSweep tone="cyan" />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <LiveDot tone={isApproaching ? 'yellow' : hasArrived ? 'green' : 'cyan'} size={7} />
              <Text style={{ color: isApproaching ? palette.yellow : hasArrived ? palette.green : palette.statusCyan, fontWeight: '900', fontSize: 11, letterSpacing: 1.4 }}>
                {t(phaseLabel).toUpperCase()}
              </Text>
            </View>
            <Text style={{ color: palette.ink, fontSize: 20, fontWeight: '900', marginTop: 8, letterSpacing: -0.3 }}>
              {t('Navigate to')} {t(leg === 'pickup' ? 'Pickup' : 'Delivery')}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {leg === 'pickup'
                ? `${activeShipment.origin?.city ?? ''}, ${activeShipment.origin?.state ?? ''}`
                : `${activeShipment.destination?.city ?? ''}, ${activeShipment.destination?.state ?? ''}`}
            </Text>
            {permission === 'granted' && remainingMiles != null ? (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Stat label={t('Remaining')} value={t('{miles} mi remaining', { miles: Math.round(remainingMiles) })} tone="cyan" />
                <Stat label="ETA" value={etaMinutes != null ? (etaMinutes < 60 ? `${etaMinutes}m` : `${Math.floor(etaMinutes / 60)}h ${etaMinutes % 60}m`) : '—'} tone="blue" />
                <Stat label={t('Within')} value={t(remainingMiles <= APPROACHING_RADIUS_MI ? 'Geofence' : 'Corridor')} tone={isApproaching ? 'yellow' : 'green'} />
              </View>
            ) : null}
            {isApproaching ? (
              <Text style={{ color: palette.yellow, fontWeight: '800', fontSize: 12, marginTop: 10 }}>
                {leg === 'pickup'
                  ? `⚠ ${t(freight ? 'Approaching pickup — prepare cargo photos.' : 'Approaching pickup — prep VIN verification + photos.')}`
                  : `⚠ ${t('Approaching delivery — prep POD signature + final photos.')}`}
              </Text>
            ) : null}
            <View style={{ marginTop: 12 }}>
              <ActionButton
                label={t(leg === 'pickup' ? 'Navigate to Pickup' : 'Navigate to Delivery')}
                tone="blue"
                icon={Navigation2}
                onPress={() => startNavigation(leg)}
              />
            </View>
            {hasArrived && leg === 'pickup' ? (
              <View style={{ marginTop: 10, gap: 10 }}>
                {!freight && <ActionButton label={t('Open VIN Security')} tone="black" icon={MapPin} onPress={() => router.push({ pathname: '/vin-security', params: { shipmentId: activeShipment.id } } as never)} />}
                <ActionButton label={t('Capture Pickup Evidence')} tone="blue" icon={ClipboardCheck} onPress={() => openEvidence('pickup')} />
              </View>
            ) : null}
            {hasArrived && leg === 'delivery' ? (
              <View style={{ marginTop: 10 }}>
                <ActionButton label={t('Capture Delivery Evidence')} tone="blue" icon={ClipboardCheck} onPress={() => openEvidence('delivery')} />
              </View>
            ) : null}
          </Card>
        ) : null}

        {activeShipment?.aiReroute?.recommended ? (
          <Card style={{ borderColor: palette.blue, borderWidth: 1.5 }}>
            <Text style={{ fontWeight: '900', color: palette.blue }}>AI Reroute Available</Text>
            <Text style={styles.muted}>{activeShipment.aiReroute.reason ?? t('Faster route detected.')}{activeShipment.aiReroute.deltaMin ? ` ${t('Saves')} ~${activeShipment.aiReroute.deltaMin} min.` : ''}</Text>
          </Card>
        ) : null}

        <SectionTitle title={t('Trip Timeline')} />
        <Card>
          {tripSteps.map((step, index) => {
            const done = index < currentIndex;
            const active = index === currentIndex;
            const dotColor = done ? palette.green : active ? palette.statusCyan : palette.line;
            return (
              <View key={step} style={{ flexDirection: 'row', gap: 12, paddingVertical: 9, alignItems: 'center' }}>
                <View style={{ width: 24, alignItems: 'center' }}>
                  {active ? <LiveDot tone="cyan" size={12} /> : (
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: dotColor, shadowColor: dotColor, shadowOpacity: done ? 0.7 : 0, shadowRadius: 8 }} />
                  )}
                </View>
                <Text style={{ flex: 1, color: done || active ? palette.ink : palette.muted, fontWeight: active ? '900' : '800' }}>{t(step)}</Text>
                {active ? <TelemetryBars tone="statusCyan" bars={4} /> : null}
              </View>
            );
          })}
        </Card>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><ActionButton label={t(uploading === 'bol' ? 'Uploading…' : 'Upload BOL')} tone="black" onPress={() => uploadEvidence('bol')} /></View>
          <View style={{ flex: 1 }}><ActionButton label={t(uploading === 'pod' ? 'Uploading…' : 'Upload POD')} tone="blue" onPress={() => uploadEvidence('pod')} /></View>
        </View>
        <ActionButton label={t('Update Status')} tone="blue" onPress={advance} />
        {activeShipment ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <ActionButton label={t(pickupReady.complete ? 'Pickup Secured' : 'Pickup Evidence')} tone={pickupReady.complete ? 'black' : 'blue'} icon={pickupReady.complete ? ShieldCheck : ClipboardCheck} onPress={() => openEvidence('pickup')} />
            </View>
            <View style={{ flex: 1 }}>
              <ActionButton label={t(deliveryReady.complete ? 'Delivery Secured' : 'Delivery Evidence')} tone={deliveryReady.complete ? 'black' : 'blue'} icon={deliveryReady.complete ? ShieldCheck : ClipboardCheck} onPress={() => openEvidence('delivery')} />
            </View>
          </View>
        ) : null}
        <ActionButton label={t('Operational Timeline')} tone="black" icon={Route} onPress={openTimeline} />

        {activeShipment ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <ActionButton
                label={t('Message Shipper')}
                tone="black"
                icon={MessageSquare}
                onPress={async () => {
                  // Destination auto-resolves to the current shipment owner.
                  // If a shipper is identified on the shipment, this opens the
                  // Driver↔Shipper channel. Otherwise falls back to Dispatch.
                  // The driver never chooses the recipient — it is derived from
                  // the accepted shipment record.
                  if (!user?.uid) return;
                  const thread = planShipmentConversation(activeShipment, user.uid);
                  const id = await ensureShipmentConversation(thread.shipmentId, thread.scope, {
                    title: thread.title,
                    ownerLabel: thread.ownerLabel,
                    peerId: thread.peerId,
                  });
                  if (id) router.push({ pathname: '/conversation', params: { id } } as never);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <ActionButton
                label={t('Message Emergency Ops')}
                tone="black"
                icon={Headphones}
                onPress={async () => {
                  if (!activeSosId) {
                    Alert.alert(
                      t("No active emergency"),
                      t('Emergency Ops messaging opens automatically once an SOS incident is active.'),
                    );
                    return;
                  }
                  const id = await ensureEmergencyConversation(activeSosId);
                  if (id) router.push({ pathname: '/conversation', params: { id } } as never);
                }}
              />
            </View>
          </View>
        ) : null}

        {activeShipment ? (
          <>
            <SectionTitle title={t('AI Backhaul Intelligence')} action={t('PLANNING')} />
            <Card style={{ borderColor: palette.purple, borderWidth: 1.2 }}>
              <ScanSweep tone="purple" />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Brain color={palette.purple} size={16} />
                <Text style={{ color: palette.purple, fontWeight: '900', fontSize: 11, letterSpacing: 1.2 }}>
                  {t('PLAN FROM')} {activeShipment.destination?.city?.toUpperCase() ?? t('DESTINATION')}
                </Text>
              </View>
              <Text style={styles.muted}>{t('These are options to review for after this delivery. You stay in control of accepting a load.')}</Text>
              <Text style={[styles.muted, { marginTop: 6 }]}>{t('Deadhead is an estimated city-to-city route, not truck navigation.')}</Text>
              {backhaulLoading ? <Text style={[styles.muted, { marginTop: 10 }]}>{t('Finding nearby reloads…')}</Text> : null}
              {backhaulError ? <Text style={{ color: palette.yellow, marginTop: 10, fontWeight: '700' }}>{t(backhaulError)}</Text> : null}
            </Card>
            {!backhaulLoading && !backhaulError && backhaulRecommendations.length === 0 ? (
              <Card><Text style={styles.muted}>{t('No matching reloads are available near this delivery yet.')}</Text></Card>
            ) : null}
            {backhaulRecommendations.map((load) => (
              <BackhaulRecommendationCard
                key={load.shipmentId}
                load={load}
                onPress={() => router.push(`/load-details?id=${load.shipmentId}` as never)}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
      <MissionComplete
        visible={!!missionComplete}
        title={t(missionComplete?.title ?? 'Mission Complete')}
        subtitle={activeShipment ? `${activeShipment.origin?.city ?? ''} → ${activeShipment.destination?.city ?? ''} • ${activeShipment.vehicles ?? ''}` : undefined}
        payout={missionComplete?.payout}
        onClose={() => setMissionComplete(null)}
      />
    </Screen>
  );
}

function BackhaulRecommendationCard({ load, onPress }: { load: DriverBackhaulRecommendation; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  return (
    <Pressable onPress={onPress}>
      <Card style={{ borderColor: `${palette.cyan}66`, borderWidth: 1.2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.cyan, fontWeight: '900', fontSize: 10, letterSpacing: 1 }}>
              {t('PLANNED RELOAD')} • {load.loadNumber}
            </Text>
            <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900', marginTop: 8 }} numberOfLines={2}>
              {load.pickup.city}, {load.pickup.state} → {load.delivery.city}, {load.delivery.state}
            </Text>
            <Text style={{ color: palette.muted, fontWeight: '700', fontSize: 12, marginTop: 5 }}>
              ${load.payout.toLocaleString()} • ${load.rpm.toFixed(2)}/mi • {load.miles} mi
            </Text>
            <Text style={{ color: palette.yellow, fontWeight: '800', fontSize: 12, marginTop: 4 }}>
              {load.deadheadEstimateMiles} mi {t('estimated city-to-city deadhead')}
            </Text>
            <Text style={{ color: palette.muted, fontSize: 12, marginTop: 6 }}>{t(load.reason)}</Text>
          </View>
          <ChevronRight color={palette.muted} size={18} />
        </View>
      </Card>
    </Pressable>
  );
}

function BackhaulCard({ load, onPress }: { load: BackhaulOpportunity; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const tone = load.urgency === 'high' ? palette.red : load.urgency === 'medium' ? palette.yellow : palette.statusCyan;
  return (
    <Pressable onPress={onPress}>
      <Card style={{ borderColor: `${tone}66`, borderWidth: 1.2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {load.urgency === 'high' ? <Flame color={palette.red} size={13} /> : <LiveDot tone="purple" size={6} />}
              <Text style={{ color: tone, fontWeight: '900', fontSize: 10, letterSpacing: 1 }}>{t(load.urgency.toUpperCase())} {t('URGENCY')} • {load.reloadConfidence}% {t('MATCH')}</Text>
            </View>
            <Text style={{ color: palette.ink, fontSize: 20, fontWeight: '900', marginTop: 8, letterSpacing: -0.3 }} numberOfLines={1}>
              {load.pickup.city}, {load.pickup.state} → {load.delivery.city}, {load.delivery.state}
            </Text>
            <Text style={{ color: palette.muted, fontWeight: '700', fontSize: 12, marginTop: 2 }}>
              ${load.payout.toLocaleString()} • {load.rpm.toFixed(2)}/mi • {load.miles}mi • {load.deadheadFromDestination}mi {t('deadhead')}
            </Text>
          </View>
          <ChevronRight color={palette.muted} size={18} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Stat label={t('Revenue')} value={`${load.estimatedRevenue}`} tone="green" />
          <Stat label={t('Conf')} value={`${load.reloadConfidence}%`} tone="purple" />
          <Stat label={t('Risk')} value={t(load.risk.level)} tone={load.risk.level === 'High' ? 'red' : load.risk.level === 'Medium' ? 'yellow' : 'green'} />
        </View>
        <PaymentTermsBadge hours={load.paymentTermsHours} compact />
      </Card>
    </Pressable>
  );
}

/**
 * Cinematic dark tactical GPS map placeholder. Renders a grid backdrop,
 * a glowing route polyline, animated traffic flow along the route, and a
 * moving truck pulse — no real map needed for the atmosphere pass.
 */
function TacticalMap({ status, shipment }: { status: Shipment['status']; shipment?: Shipment }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const mapStyles = mapStylesVariants[appearanceMode];
  const { t } = useLanguage();
  const corridor = useMemo(() => {
    const o = shipment?.origin;
    const d = shipment?.destination;
    return o && d ? `${o.city} ${d.city}` : '';
  }, [shipment]);
  const baseRisk: 'Low' | 'Medium' | 'High' = shipment?.weatherRisk ?? 'Medium';
  const modules = useMemo(() => deriveRisk(corridor, baseRisk), [corridor, baseRisk]);
  const score = useMemo(() => compositeScore(modules), [modules]);
  const overall: Severity = scoreToSeverity(score);
  const segments = useMemo(() => corridorSegments(modules), [modules]);
  const flow = useRef(new Animated.Value(0)).current;
  const truck = useRef(new Animated.Value(0.18)).current;
  const radar = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.timing(flow, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }),
    ).start();
    Animated.loop(
      Animated.sequence([
        Animated.timing(truck, { toValue: 0.62, duration: 9000, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(truck, { toValue: 0.18, duration: 200, useNativeDriver: false }),
      ]),
    ).start();
    Animated.loop(
      Animated.timing(radar, { toValue: 1, duration: 5200, easing: Easing.linear, useNativeDriver: true }),
    ).start();
  }, [flow, truck, radar]);
  // Route tone derives from operational status BUT is escalated by corridor severity
  // so the route glow quietly reinforces the risk hierarchy without screaming.
  const statusTone = status === 'Emergency' ? palette.red : status === 'Delivered' ? palette.green : palette.statusCyan;
  const riskTone = severityColor(overall);
  const tone = overall === 'critical' || overall === 'elevated' ? riskTone : statusTone;
  return (
    <View style={mapStyles.wrap}>
      <LinearGradient colors={[legacyColor(appearanceMode, '#020610'), legacyColor(appearanceMode, '#04122A'), legacyColor(appearanceMode, '#020610')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* Rotating radar sweep beam */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: 320,
          height: 320,
          marginLeft: -160,
          marginTop: -160,
          transform: [{ rotate: radar.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
        }}
      >
        <LinearGradient
          colors={['transparent', legacyColor(appearanceMode, 'rgba(34,211,238,0.18)'), 'transparent']}
          start={{ x: 0.5, y: 0.5 }}
          end={{ x: 1, y: 0.1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {/* Grid */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {Array.from({ length: 7 }).map((_, i) => (
          <View key={`r${i}`} style={{ position: 'absolute', left: 0, right: 0, top: 24 + i * 28, height: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(127,210,255,0.08)') }} />
        ))}
        {Array.from({ length: 10 }).map((_, i) => (
          <View key={`c${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: 16 + i * 36, width: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(127,210,255,0.06)') }} />
        ))}
      </View>
      {/* Corridor risk heat zones — severity-tinted operational hotspots tied to each leg */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {segments.map((seg, i) => {
          const c = severityColor(seg);
          const isHot = seg === 'critical' || seg === 'elevated';
          const left = i === 0 ? 24 : i === 1 ? '40%' : undefined;
          const right = i === 2 ? 24 : undefined;
          return (
            <View
              key={`heat-${i}`}
              style={{
                position: 'absolute',
                left: left as number | `${number}%` | undefined,
                right,
                top: i === 1 ? 90 : i === 0 ? 32 : 18,
                width: isHot ? 96 : 72,
                height: isHot ? 96 : 72,
                borderRadius: 48,
                backgroundColor: c,
                opacity: isHot ? 0.16 : seg === 'moderate' ? 0.10 : 0.07,
              }}
            />
          );
        })}
      </View>
      {/* Route line — single base stroke for continuity */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 24, right: 24, top: '50%', height: 3, backgroundColor: tone, opacity: 0.55, shadowColor: tone, shadowOpacity: 1, shadowRadius: 10, transform: [{ translateY: -1.5 }, { rotate: '-6deg' }] }} />
      {/* Severity-tinted route segments — three legs reinforce corridor risk hierarchy */}
      {segments.map((seg, i) => {
        const c = severityColor(seg);
        const isHot = seg === 'critical' || seg === 'elevated';
        return (
          <View
            key={`seg-${i}`}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 24 + i * 95,
              top: '50%',
              width: 95,
              height: isHot ? 4 : 3,
              backgroundColor: c,
              opacity: isHot ? 0.95 : seg === 'moderate' ? 0.7 : 0.55,
              shadowColor: c,
              shadowOpacity: isHot ? 1 : 0.5,
              shadowRadius: isHot ? 12 : 6,
              transform: [{ translateY: -2 }, { rotate: '-6deg' }],
            }}
          />
        );
      })}
      {/* Animated traffic dots */}
      {[0, 0.25, 0.5, 0.75].map((p) => (
        <Animated.View
          key={p}
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: '50%',
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: tone,
            opacity: 0.9,
            transform: [
              { translateY: -3 },
              { translateX: flow.interpolate({ inputRange: [0, 1], outputRange: [24 + p * 280 - 60, 24 + p * 280 + 220] }) },
              { rotate: '-6deg' },
            ],
          }}
        />
      ))}
      {/* Origin / destination markers */}
      <View style={[mapStyles.marker, { left: 18, top: '54%', backgroundColor: palette.green }]} />
      <View style={[mapStyles.marker, { right: 18, top: '38%', backgroundColor: palette.purple }]} />
      {/* Moving truck */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: '50%',
          left: truck.interpolate({ inputRange: [0, 1], outputRange: [16, 280] }),
          transform: [{ translateY: -16 }],
        }}
      >
        <View style={mapStyles.truckPulse} />
        <View style={mapStyles.truckDot}><Navigation2 color={palette.white} size={14} /></View>
      </Animated.View>
      {/* Header chip */}
      <View style={mapStyles.headerChip}>
        <LiveDot tone="statusCyan" size={6} />
        <Text style={mapStyles.headerText}>{t('LIVE TELEMETRY')}</Text>
        <View style={{ marginLeft: 'auto' }}><TelemetryBars tone="statusCyan" bars={4} /></View>
      </View>
      {/* Corridor risk chip — quiet operational severity indicator */}
      <View style={[mapStyles.riskChip, { borderColor: `${riskTone}66` }]}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: riskTone, shadowColor: riskTone, shadowOpacity: 1, shadowRadius: 6 }} />
        <Text style={[mapStyles.riskChipLabel, { color: riskTone }]}>{t(SEVERITY_LABEL[overall]).toUpperCase()}</Text>
        <Text style={mapStyles.riskChipScore}>{t('RISK {score}', { score })}</Text>
      </View>
      <View style={mapStyles.footerChip}>
        <Radio color={palette.cyan} size={12} />
        <Text style={mapStyles.footerText}>{t('Streaming to VelozHQ • 1.2s latency')}</Text>
      </View>
    </View>
  );
}

const mapStylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  wrap: {
    height: 200,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.hairlineHot,
    shadowColor: palette.cyan,
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  marker: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: palette.white },
  truckDot: { width: 32, height: 32, borderRadius: 16, backgroundColor: palette.statusBlue, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.white, shadowColor: palette.statusBlue, shadowOpacity: 1, shadowRadius: 12 },
  truckPulse: { position: 'absolute', width: 48, height: 48, borderRadius: 24, backgroundColor: appearanceMode === 'tactical' ? 'rgba(18,104,243,0.25)' : legacyColor(appearanceMode, 'rgba(18,104,243,0.25)'), top: -8, left: -8 },
  headerChip: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.6)'), borderWidth: 1, borderColor: palette.hairline },
  headerText: { color: palette.chrome, fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  footerChip: { position: 'absolute', bottom: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.6)'), borderWidth: 1, borderColor: palette.hairline },
  footerText: { color: palette.chromeMuted, fontSize: 11, fontWeight: '800' },
  riskChip: { position: 'absolute', bottom: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: legacyColor(appearanceMode, 'rgba(4,8,15,0.7)'), borderWidth: 1 },
  riskChipLabel: { fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  riskChipScore: { color: palette.chromeMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.6, marginLeft: 2 },
}); });
