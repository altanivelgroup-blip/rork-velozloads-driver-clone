import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, readableAccent, type Palette } from '@/constants/appearance';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import {
  AlertTriangle,
  BadgeCheck,
  Brain,
  ClipboardCheck,
  CloudSun,
  FileCheck2,
  Gauge,
  Headphones,
  HeartPulse,
  LifeBuoy,
  MapPin,
  MessageSquare,
  Navigation as NavIcon,
  PackageSearch,
  Radio,
  Route,
  ShieldAlert,
  ShieldCheck,
  TimerReset,
  Truck,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Card, CockpitStatRow, DutyStrip, LiveDot, MiniRoute, Pill, ProgressBar, ScanSweep, Screen, SectionTitle, UnreadBadge, getUiStyles } from '@/components/ui';

import { useActivityFeed } from '@/providers/activityFeed';
import { useConversationUnread, useMessagingUnread, useShipmentUnread } from '@/providers/readState';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type DriverCommandEventKind, type Shipment } from '@/providers/ecosystem';
import { planShipmentConversation } from '@/utils/shipmentConversation';
import { DUTY_LABEL, DUTY_TONE, useDriverStatus, type DutyMode } from '@/providers/driverStatus';
import { useDriverNavigation } from '@/providers/driverNavigation';
import { useEmergencyCommand } from '@/providers/emergencyCommand';
import { useDriverLoads } from '@/providers/driverLoads';
import { useVinSecurity } from '@/providers/vinSecurity';
import { compositeScore, deriveRisk, SEVERITY_LABEL, SEVERITY_SCORE, severityColor, type Severity } from '@/utils/corridorRisk';
import { computeEarnings, computeRiskImpact } from '@/utils/earnings';
import { canActivateTrip, DEPARTURE_LABEL, departureGuidance, deriveDepartureStatus, deriveOrgPolicy, type DepartureStatus } from '@/utils/departure';
import { loadInspectionState } from '@/services/equipmentValidation';
import type { InspectionState } from '@/types/checklist';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';
import { dashboardActionGrid } from '@/utils/dashboardActionGrid';

type Tone = 'statusBlue' | 'statusCyan' | 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';

type CompactSignal = {
  label: string;
  value: string;
  tone: Tone;
  icon?: LucideIcon;
};

type QuickAction = {
  key: string;
  label: string;
  status: string;
  meta: string;
  tone: Tone;
  icon: LucideIcon;
  route?: string;
  onPress?: () => void;
};

const DUTY_ICONS: Record<DutyMode, LucideIcon> = {
  available: ShieldCheck,
  'en-route': NavIcon,
  loading: ClipboardCheck,
  'in-transit': Truck,
  delivered: BadgeCheck,
  resting: TimerReset,
  emergency: LifeBuoy,
  'off-duty': ShieldCheck,
};

const DUTY_ORDER: DutyMode[] = ['available', 'en-route', 'loading', 'in-transit', 'delivered', 'resting', 'off-duty', 'emergency'];

function toneColor(tone: Tone, palette: Palette = appearanceTokens('tactical').palette): string {
  return (palette as Record<string, string>)[tone] ?? palette.cyan;
}

function severityTone(sev: Severity): Tone {
  if (sev === 'critical') return 'purple';
  if (sev === 'elevated') return 'red';
  if (sev === 'moderate') return 'yellow';
  return 'green';
}

function routeProgressFor(status?: Shipment['status']): number {
  switch (status) {
    case 'Load Accepted': return 0.12;
    case 'En Route': return 0.28;
    case 'Pickup': return 0.38;
    case 'In Transit': return 0.68;
    case 'Delivered': return 0.9;
    case 'Completed': return 1;
    default: return 0.18;
  }
}

function etaLabel(etaIso?: string): string {
  if (!etaIso) return 'Pending';
  const t = new Date(etaIso);
  if (Number.isNaN(t.getTime())) return 'Pending';
  return t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatHours(hours?: number | null): string {
  if (hours == null || Number.isNaN(hours)) return 'ELD sync';
  const h = Math.max(0, Math.floor(hours));
  const m = Math.round((Math.max(0, hours) - h) * 60);
  return `${h}h ${m}m`;
}

function hosTone(hours?: number | null): Tone {
  if (hours == null) return 'yellow';
  if (hours <= 0.75) return 'red';
  if (hours <= 2) return 'yellow';
  return 'green';
}

function SignalChip({ signal }: { signal: CompactSignal }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const c = toneColor(signal.tone, palette);
  const Icon = signal.icon;
  return (
    <View style={{ flexBasis: '31.5%', minWidth: 94, flexGrow: 1, paddingVertical: 9, paddingHorizontal: 9, borderRadius: 14, borderWidth: 1, borderColor: `${c}33`, backgroundColor: `${c}10` }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {Icon ? <Icon color={c} size={11} /> : <LiveDot tone={signal.tone} size={4} />}
        <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.2, textTransform: 'uppercase', flex: 1 }} numberOfLines={2}>{t(signal.label)}</Text>
      </View>
      <Text style={{ color: readableAccent(appearanceMode, c), fontSize: 14, fontWeight: '800', letterSpacing: -0.2, marginTop: 4 }} numberOfLines={1}>{signal.value}</Text>
    </View>
  );
}

function MiniAction({ label, icon: Icon, tone = 'blue', unreadCount = 0, unreadTone = 'blue', onPress }: { label: string; icon: LucideIcon; tone?: Tone; unreadCount?: number; unreadTone?: 'blue' | 'red' | 'yellow' | 'green' | 'purple' | 'black'; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const c = toneColor(tone, palette);
  return (
    <Pressable
      onPress={() => { Haptics.selectionAsync().catch(() => {}); onPress(); }}
      style={({ pressed }) => ({
        minWidth: 52,
        flex: 1,
        minHeight: 48,
        borderRadius: 15,
        borderWidth: 1,
        borderColor: `${c}55`,
        backgroundColor: pressed ? `${c}24` : `${c}12`,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        position: 'relative',
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {unreadCount > 0 ? (
        <View style={{ position: 'absolute', top: -6, right: -5 }}>
          <UnreadBadge count={unreadCount} tone={unreadTone} />
        </View>
      ) : null}
      <Icon color={c} size={15} />
      <Text style={{ color: readableAccent(appearanceMode, c), fontSize: 10, fontWeight: '800', letterSpacing: 0.2, textTransform: 'uppercase' }} numberOfLines={1}>{t(label)}</Text>
    </Pressable>
  );
}

function QuickActionCard({ action, width, onOpen }: { action: QuickAction; width: number; onOpen: (route?: string) => void }) {
  const { palette, mode } = useAppearance();
  const { t } = useLanguage();
  const c = toneColor(action.tone, palette);
  const statusColor = readableAccent(mode, c);
  const Icon = action.icon;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t(action.label)}, ${t(action.status)}, ${t(action.meta)}`}
      onPress={() => action.onPress ? action.onPress() : onOpen(action.route)}
      style={({ pressed }) => ({ width, opacity: pressed ? 0.72 : 1 })}
    >
      <Card style={{ flex: 1, padding: 9, minHeight: 100, borderRadius: 14, borderColor: `${statusColor}55` }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
          <Icon color={statusColor} size={19} />
          <LiveDot tone={action.tone} size={5} />
        </View>
        <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '800' }}>{t(action.label)}</Text>
        <Text style={{ color: statusColor, fontSize: 13, fontWeight: '800', marginTop: 2 }}>{t(action.status)}</Text>
        <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{t(action.meta)}</Text>
      </Card>
    </Pressable>
  );
}

const DEPARTURE_TONE: Record<DepartureStatus, Tone> = {
  ready: 'green',
  pending_approval: 'yellow',
  in_progress: 'blue',
  inspection_required: 'cyan',
  out_of_service: 'red',
  blocked: 'red',
};

const DEPARTURE_ICON: Record<DepartureStatus, LucideIcon> = {
  ready: BadgeCheck,
  pending_approval: TimerReset,
  in_progress: ClipboardCheck,
  inspection_required: ClipboardCheck,
  out_of_service: ShieldAlert,
  blocked: ShieldAlert,
};

const POLICY_LABEL: Record<ReturnType<typeof deriveOrgPolicy>['tier'], string> = {
  independent: 'Owner-Operator',
  small_fleet: 'Small Fleet',
  enterprise: 'Enterprise Fleet',
};

function DepartureCard({ status, policy, onOpenInspection }: { status: DepartureStatus; policy: ReturnType<typeof deriveOrgPolicy>; onOpenInspection: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const tone = DEPARTURE_TONE[status];
  const c = toneColor(tone, palette);
  const Icon = DEPARTURE_ICON[status];
  const cleared = canActivateTrip(status);
  const showCta = status !== 'ready' && status !== 'pending_approval';
  return (
    <Card style={{ padding: 14, borderColor: `${c}3D`, borderWidth: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <LiveDot tone={tone} size={6} />
        <Text style={{ flex: 1, color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{t('Departure Validation')}</Text>
        <Pill label={t(POLICY_LABEL[policy.tier])} color={palette.blue} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c}16`, borderWidth: 1, borderColor: `${c}4D` }}>
          <Icon color={c} size={21} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c, fontSize: 18, fontWeight: '900', letterSpacing: -0.3 }} numberOfLines={1}>{t(DEPARTURE_LABEL[status])}</Text>
          <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '700', lineHeight: 15, marginTop: 3 }} numberOfLines={3}>{t(departureGuidance(status, policy))}</Text>
        </View>
      </View>
      {showCta ? (
        <Pressable
          onPress={onOpenInspection}
          style={({ pressed }) => ({ marginTop: 12, borderRadius: 13, borderWidth: 1, borderColor: `${c}55`, backgroundColor: pressed ? `${c}24` : `${c}12`, paddingVertical: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, transform: [{ scale: pressed ? 0.985 : 1 }] })}
        >
          <ClipboardCheck color={c} size={16} />
          <Text style={{ color: c, fontSize: 13, fontWeight: '900', letterSpacing: 0.3 }}>
            {t(status === 'in_progress' ? 'Resume Pre-Trip Inspection' : status === 'out_of_service' || status === 'blocked' ? 'Review Inspection' : 'Start Pre-Trip Inspection')}
          </Text>
        </Pressable>
      ) : (
        <View style={{ marginTop: 12, borderRadius: 13, borderWidth: 1, borderColor: `${c}33`, backgroundColor: `${c}0E`, paddingVertical: 11, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
          <BadgeCheck color={c} size={16} />
          <Text style={{ color: c, fontSize: 12, fontWeight: '900', letterSpacing: 0.3 }}>
            {t(cleared ? 'Cleared — trip activation enabled' : 'Awaiting dispatcher approval')}
          </Text>
        </View>
      )}
    </Card>
  );
}

export default function DashboardScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { t } = useLanguage();
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const [actionsWidth, setActionsWidth] = useState(0);
  const { profile, user } = useAuth();
  const {
    activeShipment,
    openShipments,
    driverState,
    alerts,
    maintenance,
    conversations,
    setPresence,
    ensureShipmentConversation,
    logDriverCommandEvent,
    loadDriverTruckProfile,
  } = useEcosystem();
  const [truckProfile, setTruckProfile] = useState<Record<string, unknown> | null>(null);
  const [inspectionState, setInspectionState] = useState<InspectionState | null>(null);
  const { items: activityItems } = useActivityFeed();
  const messagingUnread = useMessagingUnread();
  const shipmentUnread = useShipmentUnread(activeShipment?.id);
  const hqConversation = useMemo(
    () => activeShipment ? conversations.find((c) => c.id === `driver_shipper-${activeShipment.id}` || c.id === `dispatch-${activeShipment.id}` || (c.scope === 'dispatch' && c.shipmentId === activeShipment.id) || (c.id === `hq-${activeShipment.id}`) || (c.scope === 'hq' && c.shipmentId === activeShipment.id) || (c.id === `shipper-${activeShipment.id}`) || (c.scope === 'shipper' && c.shipmentId === activeShipment.id)) : undefined,
    [activeShipment, conversations],
  );
  const hqUnread = useConversationUnread(hqConversation, user?.uid);
  const hqUnreadCount = hqUnread.unread ? Math.max(1, hqConversation?.unread ?? 0) : 0;
  const hqUnreadTone: 'blue' | 'red' | 'yellow' = hqUnread.severity === 'critical' ? 'red' : hqUnread.severity === 'attention' ? 'yellow' : 'blue';
  const { backhauls, marketplace } = useDriverLoads();
  const { mode: dutyMode, setMode: setDutyMode } = useDriverStatus();
  const { securityEvents } = useVinSecurity();
  const pickupBlock = useMemo(() => {
    if (!activeShipment || activeShipment.pickupEvidenceComplete) return null;
    const latestPickupEvent = securityEvents.find(event =>
      event.shipmentId === activeShipment.id &&
      (event.kind === 'pickup-blocked' || event.kind === 'pickup-unblocked'),
    );
    return latestPickupEvent?.kind === 'pickup-blocked' ? latestPickupEvent : null;
  }, [activeShipment, securityEvents]);
  const { phase, phaseLabel, etaMinutes, remainingMiles, leg, startNavigation, location } = useDriverNavigation();
  const { createEmergencyCaseFromSosPress } = useEmergencyCommand();
  const pulse = useRef(new Animated.Value(0)).current;
  const emittedRef = useRef<Set<string>>(new Set());
  const isTablet = width >= 760;

  useEffect(() => {
    setPresence(true).catch(() => {});
  }, [setPresence]);

  useEffect(() => {
    let alive = true;
    loadDriverTruckProfile()
      .then((tp) => {
        if (alive) setTruckProfile(tp);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [loadDriverTruckProfile]);

  // Read the latest inspection result from the engine's existing local store
  // whenever the dashboard regains focus (returning from the inspection screen).
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadInspectionState()
        .then((s) => {
          if (alive) setInspectionState(s);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, []),
  );

  const orgPolicy = useMemo(() => deriveOrgPolicy(profile), [profile]);
  const departureStatus: DepartureStatus = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return deriveDepartureStatus(inspectionState, orgPolicy, today);
  }, [inspectionState, orgPolicy]);

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1250, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1250, useNativeDriver: true }),
      ]),
    ).start();
  }, [pulse]);

  const emitOnce = useCallback((key: string, kind: DriverCommandEventKind, title: string, severity: 'info' | 'attention' | 'critical' = 'info', metadata?: Record<string, unknown>) => {
    if (emittedRef.current.has(key)) return;
    emittedRef.current.add(key);
    logDriverCommandEvent({ kind, title, severity, shipmentId: activeShipment?.id ?? null, metadata }).catch(() => {});
  }, [activeShipment?.id, logDriverCommandEvent]);

  const routeTitle = useMemo(() => {
    if (!activeShipment?.origin || !activeShipment.destination) return 'Awaiting assigned mission';
    return `${activeShipment.origin.city}, ${activeShipment.origin.state} → ${activeShipment.destination.city}, ${activeShipment.destination.state}`;
  }, [activeShipment]);
  const activeShipmentLoadId = (activeShipment as (typeof activeShipment & { loadId?: string }) | null)?.loadId;
  const activeLoadNumberLabel = activeShipment?.loadNumber?.trim() || activeShipmentLoadId?.trim() || 'Pending';

  const custody = useMemo(() => {
    const steps = activeShipment?.steps ?? [];
    if (!steps.length) {
      const progress = routeProgressFor(activeShipment?.status);
      return { progress, done: Math.round(progress * 6), total: 6 };
    }
    const done = steps.filter((s) => !!s.completedAt).length;
    return { progress: done / Math.max(1, steps.length), done, total: steps.length };
  }, [activeShipment]);

  const corridor = useMemo(() => {
    if (activeShipment?.origin && activeShipment.destination) {
      return `${activeShipment.origin.city} ${activeShipment.destination.city}`;
    }
    return '';
  }, [activeShipment]);

  const riskModules = useMemo(() => deriveRisk(corridor, activeShipment?.weatherRisk ?? 'Medium'), [corridor, activeShipment?.weatherRisk]);
  const riskScore = useMemo(() => compositeScore(riskModules), [riskModules]);
  const riskImpact = useMemo(() => computeRiskImpact(activeShipment), [activeShipment]);
  const riskTone = severityTone(riskImpact.severity);
  const topRisk = useMemo(() => riskModules.reduce((best, item) => SEVERITY_SCORE[item.severity] > SEVERITY_SCORE[best.severity] ? item : best, riskModules[0]), [riskModules]);

  const earnings = useMemo(() => computeEarnings(activeShipment, truckProfile), [activeShipment, truckProfile]);
  const riskExposure = riskImpact.delayCost + Math.round(riskImpact.rpmPenalty * earnings.loadedMiles);
  const adjustedNet = earnings.net - riskExposure;

  const maintenanceCounts = useMemo(() => {
    const safe = maintenance.filter((m) => m.state === 'Safe').length;
    const attention = maintenance.filter((m) => m.state === 'Needs Attention').length;
    const oos = maintenance.filter((m) => m.state === 'Out Of Service').length;
    const total = Math.max(1, maintenance.length);
    const readiness = maintenance.length === 0 ? 100 : Math.max(0, Math.round(((safe + attention * 0.55) / total) * 100) - (oos > 0 ? 18 : 0));
    return { safe, attention, oos, total: maintenance.length, readiness };
  }, [maintenance]);

  const evidence = useMemo(() => {
    const scoped = activeShipment ? activityItems.filter((i) => i.shipmentId === activeShipment.id) : [];
    const vinDone = scoped.some((i) => /VIN/i.test(i.title));
    const pickupDone = scoped.some((i) => /Pickup/i.test(i.title));
    const deliveryDone = scoped.some((i) => /Delivery|POD/i.test(i.title)) || activeShipment?.podStatus === 'uploaded';
    const bolDone = activeShipment?.bolStatus === 'uploaded' || activeShipment?.bolStatus === 'signed';
    const tasks = [vinDone, pickupDone, bolDone, deliveryDone];
    const done = tasks.filter(Boolean).length;
    return { vinDone, pickupDone, deliveryDone, bolDone, done, total: tasks.length, open: tasks.length - done, progress: done / tasks.length };
  }, [activityItems, activeShipment]);

  const safetyScore = Math.max(0, Math.min(100, Math.round(96 - alerts.filter((a) => a.severity === 'critical').length * 15 - alerts.filter((a) => a.severity === 'attention').length * 6 - riskScore * 0.12)));
  const onTimeScore = Math.max(0, Math.min(100, Math.round(94 - riskImpact.delayMinutes * 0.35)));
  const claimsScore = Math.max(0, Math.min(100, Math.round(72 + evidence.progress * 26)));
  const complianceScore = Math.round((maintenanceCounts.readiness + (driverState?.hosRemainingHours != null ? 88 : 68) + (evidence.progress > 0 ? 82 : 62)) / 3);
  const activeEmergency = alerts.some((a) => a.kind === 'emergency' && a.severity === 'critical') || dutyMode === 'emergency';

  const dutyOptions = useMemo(
    () => DUTY_ORDER.map((k) => ({ key: k, label: t(DUTY_LABEL[k]), tone: DUTY_TONE[k], icon: DUTY_ICONS[k] })),
    [t],
  );

  useEffect(() => {
    emitOnce('driver_logged_in', 'driver_logged_in', 'Driver Command Center opened', 'info', { companyId: profile?.companyId ?? null });
  }, [emitOnce, profile?.companyId]);

  useEffect(() => {
    if (phase === 'to-pickup' || phase === 'to-delivery' || phase === 'approaching-pickup' || phase === 'approaching-delivery') {
      emitOnce(`route_started_${activeShipment?.id}_${phase}`, 'route_started', `Route active • ${phaseLabel}`, 'info', { phase, etaMinutes, remainingMiles });
    }
    if (phase === 'complete') {
      emitOnce(`route_completed_${activeShipment?.id}`, 'route_completed', 'Route completed', 'info', { phase });
    }
  }, [activeShipment?.id, emitOnce, etaMinutes, phase, phaseLabel, remainingMiles]);

  useEffect(() => {
    if (riskImpact.severity === 'elevated' || riskImpact.severity === 'critical') {
      emitOnce(`weather_${activeShipment?.id}_${riskImpact.severity}`, 'weather_alert', `Weather threat ${SEVERITY_LABEL[riskImpact.severity]}`, riskImpact.severity === 'critical' ? 'critical' : 'attention', { score: riskImpact.score, notes: riskImpact.notes });
    }
    if (maintenanceCounts.attention + maintenanceCounts.oos > 0) {
      emitOnce(`maintenance_${maintenanceCounts.attention}_${maintenanceCounts.oos}`, 'maintenance_due', 'Maintenance attention required', maintenanceCounts.oos > 0 ? 'critical' : 'attention', maintenanceCounts);
    }
    const criticalAlert = alerts.find((a) => a.severity === 'critical');
    if (criticalAlert) {
      emitOnce(`safety_${criticalAlert.id}`, 'safety_alert', criticalAlert.title, 'critical');
    }
    if (activeEmergency) {
      emitOnce('emergency_active', 'emergency_activated', 'Emergency status active', 'critical');
    }
    if (evidence.progress >= 1 && activeShipment) {
      emitOnce(`evidence_${activeShipment.id}`, 'evidence_completed', 'Shipment evidence completed', 'info', { shipmentId: activeShipment.id });
    }
    if (backhauls.length > 0) {
      emitOnce(`backhaul_${backhauls[0].id}`, 'backhaul_matched', 'Backhaul match available', 'info', { loadId: backhauls[0].id, revenue: backhauls[0].estimatedRevenue });
    }
  }, [activeEmergency, activeShipment, alerts, backhauls, emitOnce, evidence.progress, maintenanceCounts, riskImpact]);

  const openRoute = (route?: string) => {
    if (route) router.push(route as never);
  };

  const openEvidence = () => {
    if (activeShipment) {
      router.push({ pathname: '/evidence', params: { id: activeShipment.id } } as never);
      return;
    }
    router.push('/(tabs)/trips' as never);
  };

  const openShipmentConversation = async () => {
    if (!activeShipment) {
      router.push('/messages' as never);
      return;
    }
    // Resolve the recipient from the shipment record itself — the driver never
    // has to pick who they message. Routes to the current shipment owner
    // (Dispatch, Shipper, Dealership, Fleet Manager, or org) and falls back to
    // Dispatch when no owner is present.
    if (!user?.uid) return;
    const thread = planShipmentConversation(activeShipment, user.uid);
    const id = await ensureShipmentConversation(thread.shipmentId, thread.scope, {
      title: thread.title,
      ownerLabel: thread.ownerLabel,
      peerId: thread.peerId,
    });
    if (id) router.push({ pathname: '/conversation', params: { id } } as never);
  };

  const openEmergencyFromSos = async () => {
    const id = await createEmergencyCaseFromSosPress();
    router.push({ pathname: '/emergency', params: id ? { sosId: id } : undefined } as never);
  };

  const locationLabel = location
    ? `${location.lat.toFixed(3)}, ${location.lng.toFixed(3)}`
    : driverState?.gps
    ? `${driverState.gps.lat.toFixed(3)}, ${driverState.gps.lng.toFixed(3)}`
    : 'Awaiting GPS';

  const cockpitSignals: CompactSignal[] = [
    { label: 'Safety', value: activeEmergency ? 'Emergency' : `${safetyScore}`, tone: activeEmergency ? 'red' : safetyScore >= 85 ? 'green' : 'yellow', icon: ShieldAlert },
    { label: 'Weather', value: t(SEVERITY_LABEL[riskImpact.severity]), tone: riskTone, icon: CloudSun },
    { label: 'HOS', value: formatHours(driverState?.hosRemainingHours), tone: hosTone(driverState?.hosRemainingHours), icon: TimerReset },
    { label: 'Messages', value: messagingUnread.count ? t('{count} unread', { count: messagingUnread.count }) : 'Clear', tone: messagingUnread.hasCritical ? 'red' : messagingUnread.count ? 'yellow' : 'green', icon: MessageSquare },
    { label: 'Evidence', value: `${evidence.done}/${evidence.total}`, tone: evidence.open === 0 ? 'green' : 'cyan', icon: ClipboardCheck },
    { label: 'Emergency', value: activeEmergency ? 'Active' : 'Clear', tone: activeEmergency ? 'red' : 'green', icon: LifeBuoy },
  ];

  const quickActions: QuickAction[] = [
    { key: 'evidence', label: 'Evidence', status: evidence.open ? t(evidence.open === 1 ? '{count} open task' : '{count} open tasks', { count: evidence.open }) : 'Protected', meta: t('{percent}% complete', { percent: Math.round(evidence.progress * 100) }), tone: evidence.open ? 'cyan' : 'green', icon: ClipboardCheck, onPress: openEvidence },
    { key: 'messages', label: 'Messages', status: messagingUnread.count ? t('{count} unread', { count: messagingUnread.count }) : 'Clear', meta: t(conversations.length === 1 ? '{count} thread' : '{count} threads', { count: conversations.length }), tone: messagingUnread.hasCritical ? 'red' : messagingUnread.count ? 'yellow' : 'green', icon: MessageSquare, route: '/messages' },
    { key: 'documents', label: 'Documents', status: `${complianceScore}/100`, meta: complianceScore >= 82 ? 'Compliant' : 'Review', tone: complianceScore >= 82 ? 'green' : 'yellow', icon: FileCheck2, route: '/documents' },
    { key: 'maintenance', label: 'Maintenance', status: maintenanceCounts.oos > 0 ? 'Urgent' : maintenanceCounts.attention > 0 ? 'Watch' : 'Ready', meta: t('{percent}% ready', { percent: maintenanceCounts.readiness }), tone: maintenanceCounts.oos > 0 ? 'red' : maintenanceCounts.attention > 0 ? 'yellow' : 'green', icon: Wrench, route: '/maintenance' },
    { key: 'backhaul', label: 'Backhaul', status: backhauls.length ? t(backhauls.length === 1 ? '{count} match' : '{count} matches', { count: backhauls.length }) : 'No backhauls', meta: backhauls[0] ? t('{amount} profit', { amount: `$${backhauls[0].profit.toLocaleString()}` }) + ` • ${backhauls[0].reloadConfidence}%` : t('{count} available', { count: 0 }), tone: backhauls.length ? 'purple' : 'blue', icon: Brain, route: '/(tabs)/loads' },
    { key: 'emergency', label: 'Emergency', status: activeEmergency ? 'Active' : 'Ready', meta: alerts.filter((a) => a.kind === 'emergency').length ? 'Incident open' : 'SOS standby', tone: activeEmergency ? 'red' : 'green', icon: LifeBuoy, route: '/emergency' },
    { key: 'weather', label: 'Weather', status: SEVERITY_LABEL[riskImpact.severity], meta: `${topRisk?.metric ? t(topRisk.metric) + ' • ' : ''}${riskScore}/100`, tone: riskTone, icon: CloudSun, route: '/weather' },
    { key: 'route', label: 'Route', status: phase === 'idle' ? 'Standby' : t(phaseLabel), meta: remainingMiles != null ? t('{miles} mi left', { miles: Math.round(remainingMiles) }) : 'Trip center', tone: phase === 'complete' ? 'green' : 'blue', icon: Route, route: '/(tabs)/trips' },
    { key: 'safety', label: 'Safety', status: activeEmergency ? 'Emergency' : `${safetyScore}/100`, meta: t('On-time {onTime} • claims {claims} • alerts {alerts}', { onTime: onTimeScore, claims: claimsScore, alerts: alerts.length }), tone: activeEmergency ? 'red' : safetyScore >= 85 ? 'green' : 'yellow', icon: HeartPulse, route: '/emergency' },
  ];

  const actionsGrid = dashboardActionGrid(actionsWidth || width - (isTablet ? 44 : 32), fontScale);
  const panelGap = isTablet ? 14 : 12;
  const routeRiskColor = severityColor(riskImpact.severity);

  const hqConnection = driverState?.onlineStatus === 'offline' ? 'Offline' : 'Live with HQ';
  const driverIdentityName = profile?.displayName ?? user?.email ?? 'Driver Profile';
  const companyLabel = profile?.companyName ?? profile?.companyId;
  const identityParts = [companyLabel, profile?.carrierType, hqConnection].filter(
    (part): part is string => Boolean(part),
  );
  const driverIdentitySubtitle = profile
    ? [companyLabel, profile?.carrierType ? t(profile.carrierType === 'Fleet' ? 'Small Fleet' : profile.carrierType) : undefined, t(hqConnection)].filter(Boolean).join(' • ')
    : `${t('Driver Profile')} • ${t(hqConnection)}`;

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, { gap: 12, paddingHorizontal: isTablet ? 22 : 16, paddingTop: 14 }]} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 2 }}>
          <Animated.View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: activeEmergency ? palette.red : palette.green, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.4] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }] }} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900', letterSpacing: -0.25 }} numberOfLines={1}>{driverIdentityName}</Text>
            <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '800', marginTop: 1 }} numberOfLines={1}>{driverIdentitySubtitle}</Text>
          </View>
          <Pill label={t(DUTY_LABEL[dutyMode])} color={toneColor(DUTY_TONE[dutyMode], palette)} />
        </View>

        <Pressable
          onPress={() => { Haptics.selectionAsync().catch(() => {}); router.push('/(tabs)/loads' as never); }}
          style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1, transform: [{ scale: pressed ? 0.992 : 1 }] })}
        >
          <Card style={{ padding: 14, borderColor: `${palette.cyan}3D`, flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: `${palette.cyan}16`, borderWidth: 1, borderColor: `${palette.cyan}4D` }}>
              <PackageSearch color={palette.cyan} size={22} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{t('Available Loads')}</Text>
              <Text style={{ color: palette.chrome, fontSize: 22, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 }} numberOfLines={1}>
                {t(marketplace.length === 1 ? '{count} available load' : '{count} available loads', { count: marketplace.length })}
              </Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 11, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>{t('Tap to View Load Board')}</Text>
            </View>
            <LiveDot tone="cyan" size={7} />
          </Card>
        </Pressable>

        <DepartureCard
          status={departureStatus}
          policy={orgPolicy}
          onOpenInspection={() => { Haptics.selectionAsync().catch(() => {}); router.push('/inspection' as never); }}
        />

        <View style={{ flexDirection: isTablet ? 'row' : 'column', gap: panelGap, alignItems: 'stretch' }}>
          <View style={{ flex: isTablet ? 1.42 : undefined }}>
            {activeShipment ? (
            <Card style={[
              shipmentUnread.hasCritical || activeEmergency ? { borderColor: palette.red, borderWidth: 1.6 } : shipmentUnread.count > 0 ? { borderColor: palette.blue, borderWidth: 1.2 } : undefined,
              { padding: isTablet ? 18 : 16 },
            ] as never}>
              <ScanSweep tone={activeEmergency ? 'purple' : 'cyan'} interval={6800} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <LiveDot tone={activeShipment ? 'cyan' : 'yellow'} size={6} />
                <Text style={{ flex: 1, color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{t('Level 1 • Operational Cockpit')}</Text>
                <Pill label={activeShipment ? t(activeShipment.status) : t('No Load')} color={activeShipment ? palette.cyan : palette.yellow} />
              </View>
              {activeShipment ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <Pill label={`${t('Driver')}: ${t(DUTY_LABEL[dutyMode])}`} color={toneColor(DUTY_TONE[dutyMode], palette)} />
                  {pickupBlock ? <Pill label={t('Pickup Evidence Blocked')} color={palette.red} /> : null}
                </View>
              ) : null}

              <Text style={{ color: palette.chrome, fontSize: isTablet ? 25 : 22, lineHeight: isTablet ? 29 : 26, fontWeight: '900', letterSpacing: -0.55, marginTop: 12 }} numberOfLines={2}>{routeTitle}</Text>
              <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '900', marginTop: 4 }} numberOfLines={1}>{t('Load # {loadNumber}', { loadNumber: activeLoadNumberLabel })}</Text>
              {openShipments.length > 1 ? (
                <Pressable
                  onPress={() => { Haptics.selectionAsync().catch(() => {}); router.push('/(tabs)/trips' as never); }}
                  style={({ pressed }) => ({ alignSelf: 'flex-start', marginTop: 6, opacity: pressed ? 0.7 : 1 })}
                >
                  <Text style={{ color: palette.cyan, fontSize: 12, fontWeight: '900' }}>
                    {t('{count} more assigned', { count: openShipments.length - 1 })}
                  </Text>
                </Pressable>
              ) : null}
              <Text style={{ color: palette.chromeMuted, fontSize: 12, fontWeight: '800', marginTop: 4 }} numberOfLines={1}>{activeShipment?.vehicles ?? t('No active vehicle assignment')} • {t(phaseLabel)}</Text>

              <View style={{ marginTop: 13 }}>
                <MiniRoute
                  origin={activeShipment?.origin ? `${activeShipment.origin.city}, ${activeShipment.origin.state}` : 'Awaiting pickup'}
                  destination={activeShipment?.destination ? `${activeShipment.destination.city}, ${activeShipment.destination.state}` : 'Awaiting delivery'}
                  progress={custody.progress}
                  remainingLabel={remainingMiles != null ? t('{miles} mi remaining', { miles: Math.round(remainingMiles) }) : t('Distance sync pending')}
                  etaLabel={etaMinutes != null ? `ETA ${etaMinutes}m` : `ETA ${etaLabel(activeShipment?.etaIso)}`}
                />
              </View>

              <View style={{ marginTop: 13 }}>
                <CockpitStatRow
                  items={[
                    { label: 'ETA', value: etaMinutes != null ? `${etaMinutes}m` : etaLabel(activeShipment?.etaIso), tone: leg === 'delivery' ? 'blue' : 'cyan' },
                    { label: 'Trip Net', value: `$${adjustedNet.toLocaleString()}`, tone: adjustedNet >= earnings.net * 0.82 ? 'green' : 'yellow' },
                    { label: 'Risk', value: t(SEVERITY_LABEL[riskImpact.severity]), tone: riskTone },
                  ]}
                />
              </View>

              <View style={{ marginTop: 13 }}>
                <ProgressBar progress={custody.progress} tone={riskTone === 'purple' ? 'red' : riskTone} height={7} label={t('Trip Progress')} hint={t('{done}/{total} custody steps', { done: custody.done, total: custody.total })} />
              </View>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 13 }}>
                <MiniAction label={leg === 'delivery' ? 'Delivery' : 'Navigate'} icon={NavIcon} tone="blue" onPress={() => leg ? startNavigation(leg) : router.push('/(tabs)/trips' as never)} />
                <MiniAction label="Call" icon={Headphones} tone="cyan" onPress={() => router.push('/emergency' as never)} />
                <MiniAction label="Message" icon={MessageSquare} tone="purple" unreadCount={hqUnreadCount} unreadTone={hqUnreadTone} onPress={() => openShipmentConversation()} />
                <MiniAction label="Evidence" icon={ClipboardCheck} tone={evidence.open ? 'yellow' : 'green'} onPress={openEvidence} />
                <MiniAction label="SOS" icon={LifeBuoy} tone={activeEmergency ? 'red' : 'red'} onPress={openEmergencyFromSos} />
              </View>
            </Card>
            ) : (
              <Card style={{ padding: isTablet ? 18 : 16, borderColor: `${palette.yellow}44`, borderWidth: 1.2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <LiveDot tone="yellow" size={6} />
                  <Text style={{ flex: 1, color: palette.chromeMuted, fontSize: 10, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase' }}>{t('No Active Trip')}</Text>
                  <Pill label={t('Available')} color={palette.yellow} />
                </View>
                <Text style={{ color: palette.chrome, fontSize: isTablet ? 22 : 20, lineHeight: isTablet ? 28 : 26, fontWeight: '900', letterSpacing: -0.4, marginTop: 12 }} numberOfLines={3}>{t('No active trip. Accept a published load to begin.')}</Text>
                <Pressable
                  onPress={() => { Haptics.selectionAsync().catch(() => {}); router.push('/(tabs)/loads' as never); }}
                  style={({ pressed }) => ({ marginTop: 14, borderRadius: 13, borderWidth: 1, borderColor: `${palette.cyan}55`, backgroundColor: pressed ? `${palette.cyan}24` : `${palette.cyan}12`, paddingVertical: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, transform: [{ scale: pressed ? 0.985 : 1 }] })}
                >
                  <PackageSearch color={palette.cyan} size={16} />
                  <Text style={{ color: palette.cyan, fontSize: 13, fontWeight: '900', letterSpacing: 0.3 }}>{t('Browse Available Loads')}</Text>
                </Pressable>
              </Card>
            )}
          </View>

          <View style={{ flex: isTablet ? 1 : undefined, gap: 10 }}>
            <Card style={{ padding: 13 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <ShieldCheck color={palette.cyan} size={15} />
                <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900', flex: 1 }}>{t('Mission Status')}</Text>
                  <Text style={{ color: routeRiskColor, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>{t(SEVERITY_LABEL[riskImpact.severity])}</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                {cockpitSignals.map((signal) => <SignalChip key={signal.label} signal={signal} />)}
              </View>
            </Card>

            <Card style={{ padding: 13 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <Gauge color={palette.blue} size={15} />
                <Text style={{ color: palette.chrome, fontSize: 13, fontWeight: '900', flex: 1 }}>{t('Driver Status')}</Text>
                <Text style={{ color: driverState?.onlineStatus === 'offline' ? palette.yellow : palette.green, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>{driverState?.onlineStatus === 'offline' ? 'Offline' : 'Live'}</Text>
              </View>
              <DutyStrip modes={dutyOptions} activeKey={dutyMode} onSelect={(k) => setDutyMode(k as DutyMode)} />
              <Text style={{ color: palette.chromeMuted, fontSize: 10, fontWeight: '800', marginTop: 8 }} numberOfLines={1}>{t('GPS: {location}', { location: locationLabel })}</Text>
            </Card>
          </View>
        </View>

        <SectionTitle title={t('Quick Actions')} />
        <View
          onLayout={(event) => setActionsWidth(event.nativeEvent.layout.width)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: actionsGrid.gap, alignItems: 'stretch' }}
        >
          {quickActions.map((action) => (
            <QuickActionCard key={action.key} action={action} width={actionsGrid.cardWidth} onOpen={openRoute} />
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}
