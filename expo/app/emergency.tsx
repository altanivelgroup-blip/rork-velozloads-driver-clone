import { useAppearance } from '@/providers/appearance';
import { accentForeground, appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  Gauge,
  MapPin,
  MessageSquare,
  Navigation2,
  Phone,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
  Wrench,
} from 'lucide-react-native';
import {
  ActionButton,
  Card,
  Hero,
  LiveDot,
  MetricTile,
  Pill,
  ProgressBar,
  Screen,
  SectionTitle,
  SystemEvent,
  getUiStyles,
} from '@/components/ui';

import { useEcosystem } from '@/providers/ecosystem';
import { useDriverNavigation } from '@/providers/driverNavigation';
import { useEmergencyCommand, useEmergencyIncident, useEmergencyReturnAlert, isResolvedEmergencyStatus } from '@/providers/emergencyCommand';
import { useLanguage } from '@/providers/language';
import { toMillis } from '@/providers/readState';
import { ConversationWorkspace } from '@/app/conversation';
import { embeddedEmergencyThread, projectResponse, RESPONSE_STEPS } from '@/utils/emergencyResponse';
import {
  EMERGENCY_TYPES,
  computeEmergencyPriority,
  getEmergencyType,
  type EmergencyTypeId,
  type IntakeAnswers,
} from '@/utils/emergencyIntelligence';

type Phase = 'choose' | 'type' | 'intake' | 'fee' | 'confirm' | 'active';

type EmergencyOpsTimelineItem = {
  id: string;
  label: string;
  detail?: string;
  timestamp: string;
  sortAt: number;
  tone: 'cyan' | 'blue' | 'green' | 'yellow' | 'red' | 'purple';
};

function formatOpsTimestamp(value: unknown): string | null {
  const ms = toMillis(value);
  if (!ms) return null;
  const date = new Date(ms);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function timelineText(item: { kind?: string; label?: string; detail?: string | null; actor?: string }): string {
  return `${item.kind ?? ''} ${item.label ?? ''} ${item.detail ?? ''} ${item.actor ?? ''}`.toLowerCase();
}

function findTimelineTimestamp(
  timeline: { kind?: string; label?: string; detail?: string | null; actor?: string; createdAt?: unknown }[],
  matcher: (text: string, item: { actor?: string }) => boolean,
): { timestamp: string; sortAt: number } | null {
  const match = timeline.find((item) => matcher(timelineText(item), item));
  if (!match) return null;
  const sortAt = toMillis(match.createdAt);
  const timestamp = formatOpsTimestamp(match.createdAt);
  return timestamp ? { timestamp, sortAt } : null;
}

const PRIORITY_TONEVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  critical: palette.red,
  high: palette.yellow,
  medium: palette.cyan,
}; });

const PRIORITY_LABEL: Record<string, string> = {
  critical: 'Critical priority',
  high: 'High priority',
  medium: 'Medium priority',
};

const EMPTY_INTAKE: IntakeAnswers = {
  safeLocation: null,
  injured: null,
  loadSecure: null,
  canMove: null,
};

/**
 * Keep intake, case status and responder workflow scrollable above the existing
 * conversation UI. A confirmed case opens its chat immediately; no auto-send,
 * auto-acknowledgment, new incident or new conversation is produced by the UI.
 */
function EmergencyCaseScreen({ caseId, conversationId, finished, children }: {
  caseId: string | null;
  conversationId?: string;
  finished: boolean;
  children: React.ReactNode;
}) {
  const { palette } = useAppearance();
  const { t } = useLanguage();
  const { height } = useWindowDimensions();
  const chatHeight = Math.min(380, Math.max(210, Math.round(height * 0.42)));
  const showChat = !!caseId && !finished;
  if (!showChat) return <Screen>{children}</Screen>;
  return (
    <Screen>
      <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
      <View style={{ height: chatHeight, maxHeight: '54%', width: '100%', maxWidth: 800,
        alignSelf: 'center', borderTopWidth: 1, borderColor: palette.red, backgroundColor: palette.void }}>
        {conversationId && caseId ? (
          <ConversationWorkspace key={`${caseId}:${conversationId}`} conversationId={conversationId} embeddedCaseId={caseId} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ActivityIndicator color={palette.cyan} />
            <Text style={{ color: palette.chrome }}>{t('Connecting to Emergency Ops…')}</Text>
          </View>
        )}
      </View>
    </Screen>
  );
}

export function EmergencyWorkspace({
  initialSosId = null,
  autoActive = false,
}: {
  initialSosId?: string | null;
  autoActive?: boolean;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const PRIORITY_TONE = PRIORITY_TONEVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { t } = useLanguage();
  const {
    activeShipment,
    addEmergencyTimelineEvent,
    escalateSosToLiveAgent,
    ensureEmergencyConversation,
  } = useEcosystem();
  const { sosContext, etaMinutes, phaseLabel } = useDriverNavigation();
  const { activateCommandEmergency, activate911Emergency, authorizeEmergencyActivationFee } = useEmergencyCommand();

  const [phase, setPhase] = useState<Phase>(autoActive && initialSosId ? 'active' : 'choose');
  const [typeId, setTypeId] = useState<EmergencyTypeId | null>(null);
  const [intake, setIntake] = useState<IntakeAnswers>(EMPTY_INTAKE);
  const [notes, setNotes] = useState<string>('');
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(sosContext.gps ?? null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [authorizing, setAuthorizing] = useState<boolean>(false);
  const [sosId, setSosId] = useState<string | null>(initialSosId);
  const [paymentStatus, setPaymentStatus] = useState<string>('authorization_pending');
  const [escalated, setEscalated] = useState<boolean>(false);

  /**
   * When mounted as the persistent Emergency tab (`autoActive`), reflect the
   * driver's live active SOS id and surface its active case view. We never
   * force-activate for the modal route so the existing SOS activation flow
   * (choose → type → intake) stays intact.
   */
  useEffect(() => {
    if (autoActive && initialSosId && initialSosId !== sosId) {
      setSosId(initialSosId);
      setPhase('active');
    }
  }, [autoActive, initialSosId, sosId]);

  const { incident, timeline } = useEmergencyIncident(sosId);
  const emergencyReturnAlert = useEmergencyReturnAlert(sosId);
  const resolvedEmergencyConversationId = incident?.conversationId ?? emergencyReturnAlert.conversationId;
  const caseFinished = isResolvedEmergencyStatus(incident?.status);
  const embeddedConversationId = embeddedEmergencyThread(sosId, incident, emergencyReturnAlert.emergencyConversation, caseFinished);

  const emergencyOpsTimeline = useMemo<EmergencyOpsTimelineItem[]>(() => {
    const items: EmergencyOpsTimelineItem[] = [];
    const addItem = (item: EmergencyOpsTimelineItem | null): void => {
      if (item) items.push(item);
    };

    const sosActivated = findTimelineTimestamp(
      timeline,
      (text) => text.includes('sos_activated') || text.includes('sos button') || text.includes('emergency command activated'),
    );
    addItem(sosActivated ? {
      id: 'sos-activated',
      label: 'SOS Activated',
      detail: 'Emergency case opened from driver app.',
      timestamp: sosActivated.timestamp,
      sortAt: sosActivated.sortAt,
      tone: 'red',
    } : null);

    const incidentOrigin = incident?.incidentOrigin ?? null;
    const originTimestampValue = incidentOrigin?.providerTimestamp ?? incidentOrigin?.deviceTimestamp ?? null;
    const originTimestamp = formatOpsTimestamp(originTimestampValue);
    const originSortAt = toMillis(originTimestampValue);
    addItem(originTimestamp ? {
      id: 'incident-location-recorded',
      label: 'Incident Location Recorded',
      detail: 'Official incident origin captured.',
      timestamp: originTimestamp,
      sortAt: originSortAt,
      tone: 'cyan',
    } : null);

    // HQ events are already timestamped on the incident. Display their actual
    // labels and timestamps, rather than inventing earlier milestones.
    for (const event of timeline) {
      if (!event.label || (sosActivated && (timelineText(event).includes('sos_activated') || timelineText(event).includes('sos button') || timelineText(event).includes('emergency command activated')))) continue;
      const timestamp = formatOpsTimestamp(event.createdAt);
      if (!timestamp) continue;
      addItem({ id: event.id, label: event.label, detail: event.detail ?? undefined,
        timestamp, sortAt: toMillis(event.createdAt), tone: event.actor?.toLowerCase() === 'hq' ? 'green' : 'cyan' });
    }

    return items.sort((a, b) => a.sortAt - b.sortAt);
  }, [incident, timeline]);

  useEffect(() => {
    if (!gps && sosContext.gps) setGps(sosContext.gps);
  }, [gps, sosContext.gps]);

  const captureLocation = useCallback(async () => {
    try {
      setGpsLoading(true);
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t('Location needed'), t('Allow location access so HQ can coordinate the response.'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch (e) {
      console.log('[emergency] gps error', e);
    } finally {
      setGpsLoading(false);
    }
  }, []);

  const liveGps = gps ?? sosContext.gps ?? null;
  const loadNumber = activeShipment?.id ?? null;
  const locationLabel = liveGps ? `${liveGps.lat.toFixed(3)}, ${liveGps.lng.toFixed(3)}` : 'Locating…';

  // -------------------------------------------------- Medical / Police (911)
  const handleCall911 = useCallback(async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    // Open the dialer immediately — never block emergency services on anything else.
    Linking.openURL('tel:911').catch((e) => {
      console.log('[emergency] dialer error', e);
      Alert.alert(t('Call 911'), t('Dial 911 from your phone immediately.'));
    });
    // Record a basic life-safety incident in the background. Failure must not matter.
    try {
      const id = await activate911Emergency(notes.trim() || null, sosId);
      if (id) {
        setSosId(id);
        setPaymentStatus('not_required');
      }
    } catch (e) {
      console.log('[emergency] 911 record failed', e);
    }
  }, [activate911Emergency, notes, sosId]);

  // -------------------------------------------------- Mechanical / Cargo flow
  const selectType = useCallback((id: EmergencyTypeId) => {
    Haptics.selectionAsync().catch(() => {});
    setTypeId(id);
    setPhase('intake');
  }, []);

  const intakeComplete =
    intake.safeLocation != null && intake.injured != null && intake.loadSecure != null && intake.canMove != null;

  const previewPriority = useMemo(
    () => (typeId ? computeEmergencyPriority(intake, typeId) : 'high'),
    [intake, typeId],
  );

  const handleAuthorizeAndOpen = useCallback(async () => {
    if (!typeId || authorizing) return;
    try {
      setAuthorizing(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      const auth = await authorizeEmergencyActivationFee();
      const id = await activateCommandEmergency({
        typeId,
        intake,
        notes: notes.trim() || null,
        paymentStatus: auth.paymentStatus,
        existingSosId: sosId,
      });
      if (id) {
        setSosId(id);
        setPaymentStatus(auth.paymentStatus);
        setPhase('confirm');
      } else {
        Alert.alert(t('Activation failed'), t('Could not open the case. Please retry or call dispatch directly.'));
      }
    } catch (e) {
      console.log('[emergency] activation failed', e);
      Alert.alert(t('Activation failed'), t('Could not reach HQ. Retry or call dispatch directly.'));
    } finally {
      setAuthorizing(false);
    }
  }, [typeId, authorizing, authorizeEmergencyActivationFee, activateCommandEmergency, intake, notes, sosId]);

  // -------------------------------------------------- Active case helpers
  const [openingChat, setOpeningChat] = useState<boolean>(false);
  const handleMessageEmergencyOps = useCallback(async () => {
    if (openingChat) return;
    if (!sosId) {
      // No active incident — never open a placeholder/fake conversation.
      Alert.alert(
        t("No active emergency"),
        t("Emergency Ops messaging opens automatically once an SOS incident is active."),
      );
      return;
    }
    try {
      setOpeningChat(true);
      // Use the conversation id the backend assigned to the emergency request
      // (or the live matching conversation from the ecosystem listener). The
      // conversation screen will resolve the same id so Driver and HQ read/write
      // the exact same document.
      const id = resolvedEmergencyConversationId ?? (await ensureEmergencyConversation(sosId));
      if (!id) {
        Alert.alert(t('Message Emergency Ops'), t('Could not open the Emergency Ops chat. Please retry.'));
        return;
      }
      router.push({ pathname: '/conversation', params: { id } } as never);
    } catch (e) {
      console.log('[emergency] open ops chat failed', e);
      Alert.alert(t('Message Emergency Ops'), t('Could not open the Emergency Ops chat. Please retry.'));
    } finally {
      setOpeningChat(false);
    }
  }, [sosId, openingChat, ensureEmergencyConversation, router, resolvedEmergencyConversationId, t]);

  const handleEscalate = useCallback(async () => {
    if (!sosId || escalated) return;
    try {
      await escalateSosToLiveAgent(sosId);
      await addEmergencyTimelineEvent(sosId, {
        kind: 'escalated',
        label: 'Escalated to live coordinator',
        detail: 'Driver requested a live HQ coordinator.',
        actor: 'driver',
      });
      setEscalated(true);
    } catch (e) {
      console.log('[emergency] escalation failed', e);
    }
  }, [sosId, escalated, escalateSosToLiveAgent, addEmergencyTimelineEvent]);

  // ================================================== ACTIVE CASE
  if (phase === 'active' && sosId) {
    const status = incident?.status ?? 'open';
    const response = projectResponse(incident);
    const progress = response.progress / 100;
    const vendor = response.provider;
    const escalationState = incident?.escalation ?? (escalated ? 'live-agent' : 'ai-intake');
    const caseLabel = incident?.emergencyNumber ?? sosId.slice(-6).toUpperCase();
    const hasHqAcknowledgment = response.acknowledged;
    const acknowledgeEmergencyAlert = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      emergencyReturnAlert.acknowledge();
    };
    return (
      <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
          <Card style={{ backgroundColor: appearanceMode === "tactical" ? palette.red : "#B91C1C", borderColor: palette.white, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <AlertTriangle color={palette.white} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.white, fontWeight: '900', fontSize: 18 }}>
                  {response.completed.includes('resolved') ? t('SOS RESOLVED') : 'SOS ACTIVE'} • {caseLabel}
                </Text>
                <Text style={{ color: appearanceMode === 'classic-light' ? palette.red : '#FFE3E3', marginTop: 4, fontWeight: '800' }}>
                  Help request received.
                </Text>
                <Text style={{ color: appearanceMode === 'classic-light' ? palette.red : '#FFE3E3', marginTop: 2, fontWeight: '700' }}>
                  {emergencyReturnAlert.statusText}
                </Text>
              </View>
              <LiveDot tone="cyan" />
            </View>
          </Card>

          {emergencyReturnAlert.hasUnread ? (
            <Card style={{ borderColor: palette.yellow, borderWidth: 1.6, backgroundColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.12)') }}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <MessageSquare color={palette.yellow} size={24} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.yellow, fontWeight: '900', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase' }}>
                    Emergency Response Update
                  </Text>
                  <Text style={{ color: palette.chrome, fontWeight: '900', marginTop: 4 }} numberOfLines={2}>
                    {emergencyReturnAlert.topUpdate ?? 'Emergency Ops has an update on your active SOS.'}
                  </Text>
                  <Text style={styles.muted}>Acknowledging clears the status alert only. Open messages to read new messages.</Text>
                </View>
              </View>
              <Pressable
                onPress={acknowledgeEmergencyAlert}
                accessibilityRole="button"
                accessibilityLabel={t("Acknowledge emergency response alert")}
                style={({ pressed }) => ({
                  marginTop: 12,
                  alignSelf: 'flex-start',
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 12,
                  backgroundColor: pressed ? legacyColor(appearanceMode, 'rgba(245,184,46,0.24)') : legacyColor(appearanceMode, 'rgba(245,184,46,0.16)'),
                  borderWidth: 1,
                  borderColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.55)'),
                })}
              >
                <Text style={{ color: palette.yellow, fontWeight: '900' }}>Acknowledge Alert</Text>
              </Pressable>
            </Card>
          ) : null}

          <SectionTitle title="Case Status" action={status.toUpperCase()} />
          <Card>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <MetricTile label="Status" value={status === 'open' ? 'SOS received' : status.replace(/_/g, ' ')} tone="yellow" icon={ClipboardList} />
              <MetricTile label="Escalation" value={escalationState === 'live-agent' ? 'Live agent' : 'AI desk'} tone="cyan" icon={Sparkles} />
            </View>
            <View style={{ marginTop: 12 }}>
              <ProgressBar progress={progress} tone="cyan" label="Resolution Progress" hint={`${response.progress}%`} />
            </View>
            {hasHqAcknowledgment ? (
              <View style={{ marginTop: 12, flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: legacyColor(appearanceMode, 'rgba(34,197,94,0.12)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(34,197,94,0.35)') }}>
                <ShieldCheck color={palette.green} size={22} />
                <Text style={{ flex: 1, color: palette.chrome, fontWeight: '800', lineHeight: 20 }}>
                  Veloz Emergency Ops has acknowledged your SOS. Help is being coordinated.
                </Text>
              </View>
            ) : null}
          </Card>

          <SectionTitle title="Response Workflow" action={`${response.completed.length}/7`} />
          <Card>
            {RESPONSE_STEPS.map((step) => {
              const done = response.completed.includes(step.id);
              const current = response.current === step.id;
              return <View key={step.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
                {done ? <CheckCircle2 color={palette.green} size={22} /> : <ClipboardList color={current ? palette.cyan : palette.chromeMuted} size={22} />}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.chrome, fontWeight: '900' }}>{t(step.label)}</Text>
                  <Text style={styles.muted}>{t(done ? step.detail : current ? 'Awaiting this step' : 'Pending')}</Text>
                </View>
              </View>;
            })}
          </Card>

          <SectionTitle title="Assigned Vendor" />
          <Card>
            {vendor ? (
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Wrench color={palette.cyan} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 15 }}>{vendor.name ?? vendor.responder}</Text>
                  {vendor.name && vendor.responder && vendor.name !== vendor.responder ? <Text style={styles.muted}>{vendor.responder}</Text> : null}
                  {vendor.phone ? <Text style={styles.muted}>{vendor.phone}</Text> : null}
                  <Text style={styles.muted}>{vendor.type ?? (vendor.name ? 'Roadside provider' : 'Assigned responder')} • ETA {vendor.etaMinutes != null ? `${vendor.etaMinutes} min` : 'pending'}</Text>
                </View>
                <Pill label={t('Assigned')} color={palette.green} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <LiveDot tone="yellow" />
                <Text style={{ flex: 1, color: palette.chromeMuted, fontWeight: '700' }}>
                  {t('No responder has been confirmed yet. Provider details will appear when available.')}
                </Text>
              </View>
            )}
          </Card>

          <SectionTitle title={t('Emergency Ops Timeline')} action={t('Active SOS')} />
          <Card>
            {emergencyOpsTimeline.length === 0 ? (
              <Text style={styles.muted}>{t('Building timeline…')}</Text>
            ) : (
              emergencyOpsTimeline.map((item) => (
                <View key={item.id} style={{ marginVertical: 2 }}>
                  <SystemEvent label={t(item.label)} detail={item.detail} tone={item.tone} timestamp={item.timestamp} />
                </View>
              ))
            )}
          </Card>

          <SectionTitle title={t('Emergency Ops Message Center')} />
          <Card>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <MessageSquare color={palette.red} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900' }}>{t('Direct line to Emergency Ops')}</Text>
                <Text style={styles.muted}>{t('Real-time messaging stays tied to this case until it is resolved.')}</Text>
              </View>
            </View>
            <View style={{ marginTop: 12 }}>
              <ActionButton
                label={t(openingChat ? 'Opening…' : 'Open full message center')}
                icon={MessageSquare}
                tone="red"
                onPress={handleMessageEmergencyOps}
              />
            </View>
          </Card>

          <SectionTitle title={t('Coordination')} />
          {escalated || escalationState === 'live-agent' ? (
            <Card>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <CheckCircle2 color={palette.green} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.chrome, fontWeight: '900' }}>{t('Live coordinator connected')}</Text>
                  <Text style={styles.muted}>{t('Emergency Ops is on the coordination line.')}</Text>
                </View>
              </View>
              <View style={{ marginTop: 12 }}>
                <ActionButton label={t('Message Emergency Ops')} icon={MessageSquare} tone="black" onPress={handleMessageEmergencyOps} />
              </View>
            </Card>
          ) : (
            <ActionButton label={t('Transfer to Live Coordinator')} icon={PhoneCall} tone="red" onPress={handleEscalate} />
          )}

          <View style={{ marginTop: 12 }}>
            <ActionButton label={t('Return to Drive Mode')} icon={Truck} tone="black" onPress={() => router.back()} />
          </View>
        </ScrollView>
      </EmergencyCaseScreen>
    );
  }

  // ================================================== CONFIRMATION
  if (phase === 'confirm' && sosId) {
    const caseLabel = incident?.emergencyNumber ?? sosId.slice(-6).toUpperCase();
    return (
      <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
          <Card style={{ borderColor: palette.green, borderWidth: 1.2 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <CheckCircle2 color={palette.green} size={28} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 20 }}>{t('Emergency Command Activated')}</Text>
              </View>
            </View>
            <Text style={{ color: legacyColor(appearanceMode, '#C9D7EC'), marginTop: 12, lineHeight: 20, fontWeight: '600' }}>
              Your Veloz Emergency Command case has been opened. HQ has been notified and the incident is being prepared for live coordinator escalation.
            </Text>
          </Card>

          <Card>
            <ConfirmRow label={t('Case number')} value={caseLabel} />
            <ConfirmRow label={t('Emergency type')} value={typeId ? t(getEmergencyType(typeId).label) : t('Emergency')} />
            <ConfirmRow label={t('Location')} value={locationLabel} />
            <ConfirmRow label={t('Load')} value={loadNumber ?? t('No active load')} />
            <ConfirmRow label={t('Payment')} value={t(readablePayment(paymentStatus))} />
          </Card>

          <ActionButton label={t('View Case')} icon={ClipboardList} tone="red" onPress={() => setPhase('active')} />
          <View style={{ marginTop: 12 }}>
            <ActionButton label={t('Return to Drive Mode')} icon={Truck} tone="black" onPress={() => router.back()} />
          </View>
        </ScrollView>
      </EmergencyCaseScreen>
    );
  }

  // ================================================== $100 ACTIVATION FEE
  if (phase === 'fee' && typeId) {
    return (
      <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
          <BackBar label={t('Emergency Command Activation')} onPress={() => setPhase('intake')} />

          <Card style={{ borderColor: palette.red, borderWidth: 1.2 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <ShieldAlert color={palette.red} size={26} />
              <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 18, flex: 1 }}>{t('Emergency Command Activation')}</Text>
            </View>
            <Text style={{ color: legacyColor(appearanceMode, '#C9D7EC'), marginTop: 12, lineHeight: 20, fontWeight: '600' }}>
              Veloz Emergency Command will open a live response case, notify HQ, organize incident details, and prepare escalation to a live coordinator.
            </Text>

            <View style={{ marginTop: 16, padding: 16, borderRadius: 16, backgroundColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.12)'), borderWidth: 1, borderColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.4)') }}>
              <Text style={{ color: palette.chromeMuted, fontWeight: '800', fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t('Activation Fee')}</Text>
              <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 34, marginTop: 4 }}>$100</Text>
            </View>

            <View style={{ marginTop: 14, flexDirection: 'row', gap: 8 }}>
              <Text style={{ color: palette.yellow, fontWeight: '900' }}>{t('Note')}</Text>
              <Text style={{ flex: 1, color: legacyColor(appearanceMode, '#C9D7EC'), fontWeight: '600', lineHeight: 19 }}>
                Vendor charges such as towing, roadside repair, tire service, fuel delivery, hotel, cargo recovery, or mobile mechanic service are separate.
              </Text>
            </View>
          </Card>

          <Card>
            <ConfirmRow label={t('Emergency type')} value={t(getEmergencyType(typeId).label)} />
            <ConfirmRow label={t('Priority')} value={t(PRIORITY_LABEL[previewPriority] ?? 'High priority')} />
            <ConfirmRow label={t('Location')} value={locationLabel} />
            <ConfirmRow label={t('Load')} value={loadNumber ?? t('No active load')} />
          </Card>

          <Pressable
            disabled={authorizing}
            onPress={handleAuthorizeAndOpen}
            style={{ marginTop: 4, paddingVertical: 18, borderRadius: 18, backgroundColor: appearanceMode === "tactical" ? palette.red : "#B91C1C", alignItems: 'center', borderWidth: 1.5, borderColor: palette.white }}
          >
            {authorizing ? (
              <ActivityIndicator color={palette.white} />
            ) : (
              <Text style={{ color: palette.white, fontWeight: '900', fontSize: 16 }}>{t('Authorize $100 & Open Case')}</Text>
            )}
          </Pressable>
          <Pressable onPress={() => router.back()} style={{ marginTop: 12, paddingVertical: 14, alignItems: 'center' }}>
            <Text style={{ color: palette.chromeMuted, fontWeight: '800' }}>{t('Cancel')}</Text>
          </Pressable>
        </ScrollView>
      </EmergencyCaseScreen>
    );
  }

  // ================================================== INTAKE QUESTIONS
  if (phase === 'intake' && typeId) {
    return (
      <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
          <BackBar label={t(getEmergencyType(typeId).label)} onPress={() => setPhase('type')} />

          <SectionTitle title={t('Are you in a safe location?')} action={t('Step 1')} />
          <ChoiceRow
            options={[{ key: 'yes', label: t('Yes'), tone: palette.green }, { key: 'no', label: t('No'), tone: palette.red }]}
            value={intake.safeLocation}
            onSelect={(v) => setIntake((p) => ({ ...p, safeLocation: v as IntakeAnswers['safeLocation'] }))}
          />

          <SectionTitle title={t('Is anyone injured?')} action={t('Step 2')} />
          <ChoiceRow
            options={[{ key: 'no', label: t('No'), tone: palette.green }, { key: 'yes', label: t('Yes'), tone: palette.red }]}
            value={intake.injured}
            onSelect={(v) => setIntake((p) => ({ ...p, injured: v as IntakeAnswers['injured'] }))}
          />

          <SectionTitle title={t('Is the load secure?')} action={t('Step 3')} />
          <ChoiceRow
            options={[
              { key: 'yes', label: t('Yes'), tone: palette.green },
              { key: 'no', label: t('No'), tone: palette.red },
              { key: 'unsure', label: t('Not sure'), tone: palette.yellow },
            ]}
            value={intake.loadSecure}
            onSelect={(v) => setIntake((p) => ({ ...p, loadSecure: v as IntakeAnswers['loadSecure'] }))}
          />

          <SectionTitle title={t('Can the vehicle move safely?')} action={t('Step 4')} />
          <ChoiceRow
            options={[
              { key: 'yes', label: t('Yes'), tone: palette.green },
              { key: 'no', label: t('No'), tone: palette.red },
              { key: 'unsure', label: t('Not sure'), tone: palette.yellow },
            ]}
            value={intake.canMove}
            onSelect={(v) => setIntake((p) => ({ ...p, canMove: v as IntakeAnswers['canMove'] }))}
          />

          <Card>
            <Text style={{ color: palette.chrome, fontWeight: '900', marginBottom: 8 }}>{t('Briefly describe what happened')}</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder={t('e.g. trailer leaning, smoke from rear axle, mile marker 142…')}
              placeholderTextColor={palette.muted}
              multiline
              style={{ minHeight: 80, backgroundColor: palette.cloud, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: palette.line, color: palette.ink, fontWeight: '600', textAlignVertical: 'top' }}
            />
          </Card>

          {intakeComplete ? (
            <View style={{ padding: 12, borderRadius: 14, backgroundColor: `${PRIORITY_TONE[previewPriority]}1A`, borderWidth: 1, borderColor: `${PRIORITY_TONE[previewPriority]}55` }}>
              <Text style={{ color: PRIORITY_TONE[previewPriority], fontWeight: '900', fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' }}>{PRIORITY_LABEL[previewPriority]}</Text>
              <Text style={{ color: palette.chrome, fontWeight: '700', marginTop: 4 }}>{t('HQ will triage this case at')} {t(previewPriority)} {t('priority.')}</Text>
            </View>
          ) : null}

          <ActionButton
            label={t('Continue to Activation')}
            tone="red"
            icon={ShieldAlert}
            onPress={() => {
              if (!intakeComplete) {
                Alert.alert(t('Answer all questions'), t('Please answer each question so HQ can route the right response.'));
                return;
              }
              setPhase('fee');
            }}
          />
        </ScrollView>
      </EmergencyCaseScreen>
    );
  }

  // ================================================== EMERGENCY TYPE
  if (phase === 'type') {
    return (
      <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
          <BackBar label="Veloz Emergency Command" onPress={() => setPhase('choose')} />
          <Hero
            eyebrow="Mechanical / Cargo Emergency"
            title="What type of emergency?"
            body="Select the closest match so HQ dispatches the right roadside support."
          />
          <Card>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {EMERGENCY_TYPES.filter((item) => item.id !== 'medical' && item.id !== 'law-enforcement').map((item) => {
                const Icon = item.icon;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => selectType(item.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      paddingHorizontal: 14,
                      paddingVertical: 14,
                      borderRadius: 14,
                      backgroundColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.10)'),
                      borderWidth: 1,
                      borderColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.35)'),
                    }}
                  >
                    <Icon color={palette.red} size={18} />
                    <Text style={{ color: palette.red, fontWeight: '900', fontSize: 13 }}>{t(item.label)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        </ScrollView>
      </EmergencyCaseScreen>
    );
  }

  // ================================================== CHOOSE (entry)
  return (
    <EmergencyCaseScreen caseId={sosId} conversationId={embeddedConversationId} finished={caseFinished}>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} showsVerticalScrollIndicator={false}>
        <Hero
          eyebrow={t('Veloz Emergency Command')}
          title={t('Emergency')}
          body={t('Choose the type of emergency so we can route the response correctly.')}
        />

        {/* Auto-gathered context preview */}
        <Card>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <MetricTile label={t('Location')} value={liveGps ? `${liveGps.lat.toFixed(2)}, ${liveGps.lng.toFixed(2)}` : '—'} tone="cyan" icon={MapPin} />
            <MetricTile label={t('Speed')} value={sosContext.speedMph != null ? `${Math.round(sosContext.speedMph)} mph` : '—'} tone="blue" icon={Gauge} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <MetricTile label={t('Route Phase')} value={t(phaseLabel)} tone="purple" icon={Navigation2} />
            <MetricTile label={t('ETA')} value={etaMinutes != null ? `${etaMinutes} min` : '—'} tone="green" icon={Truck} />
          </View>
          {!liveGps ? (
            <View style={{ marginTop: 12 }}>
              <Pressable onPress={captureLocation} style={{ paddingVertical: 12, borderRadius: 12, backgroundColor: palette.blueSoft, alignItems: 'center' }}>
                {gpsLoading ? <ActivityIndicator color={palette.blue} /> : <Text style={{ color: palette.blue, fontWeight: '900' }}>{t('Capture GPS now')}</Text>}
              </Pressable>
            </View>
          ) : null}
        </Card>

        {/* A. Medical / Police */}
        <Card style={{ borderColor: palette.red, borderWidth: 1.4 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Phone color={palette.red} size={24} />
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 17, flex: 1 }}>{t('Medical / Police Emergency')}</Text>
          </View>
          <Text style={{ color: legacyColor(appearanceMode, '#C9D7EC'), marginTop: 10, lineHeight: 19, fontWeight: '600' }}>
            {t('Call 911 immediately for injury, danger, fire, crash, or law enforcement emergency.')}
          </Text>
          <Pressable
            onPress={handleCall911}
            style={{ marginTop: 14, paddingVertical: 16, borderRadius: 16, backgroundColor: appearanceMode === "tactical" ? palette.red : "#B91C1C", alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderColor: palette.white }}
          >
            <Phone color={palette.white} size={18} />
            <Text style={{ color: palette.white, fontWeight: '900', fontSize: 16 }}>{t('Call 911')}</Text>
          </Pressable>
        </Card>

        {/* B. Mechanical / Cargo */}
        <Card style={{ borderColor: palette.cyan, borderWidth: 1.2 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Wrench color={palette.cyan} size={24} />
            <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 17, flex: 1 }}>{t('Mechanical / Cargo Emergency')}</Text>
          </View>
          <Text style={{ color: legacyColor(appearanceMode, '#C9D7EC'), marginTop: 10, lineHeight: 19, fontWeight: '600' }}>
            {t('Activate Veloz Emergency Command for breakdowns, tires, trailer issues, cargo shift, fuel, lockout, weather delay, or load recovery.')}
          </Text>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setPhase('type');
            }}
            style={{ marginTop: 14, paddingVertical: 16, borderRadius: 16, backgroundColor: palette.cyan, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}
          >
            <ShieldCheck color={palette.black} size={18} />
            <Text style={{ color: palette.black, fontWeight: '900', fontSize: 15 }}>{t('Activate Emergency Command')}</Text>
          </Pressable>
        </Card>

        {sosId && paymentStatus === 'not_required' ? (
          <Card style={{ borderColor: palette.green, borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <CheckCircle2 color={palette.green} />
              <Text style={{ flex: 1, color: palette.chrome, fontWeight: '700' }}>
                A life-safety incident was logged for HQ. Stay on the line with 911 — no payment required.
              </Text>
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </EmergencyCaseScreen>
  );
}

function BackBar({ label, onPress }: { label: string; onPress: () => void }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, marginBottom: 4 }}>
      <ChevronLeft color={palette.chromeMuted} size={20} />
      <Text style={{ color: palette.chromeMuted, fontWeight: '800', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

function ChoiceRow({
  options,
  value,
  onSelect,
}: {
  options: { key: string; label: string; tone: string }[];
  value: string | null;
  onSelect: (v: string) => void;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {options.map((opt) => {
          const selected = opt.key === value;
          return (
            <Pressable
              key={opt.key}
              onPress={() => onSelect(opt.key)}
              style={{
                flex: 1,
                paddingVertical: 16,
                borderRadius: 14,
                backgroundColor: selected ? opt.tone : `${opt.tone}16`,
                alignItems: 'center',
                borderWidth: 1,
                borderColor: selected ? palette.white : `${opt.tone}40`,
              }}
            >
              <Text style={{ color: selected ? accentForeground(appearanceMode, opt.tone) : opt.tone, fontWeight: '900', fontSize: 14 }}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

function ConfirmRow({ label, value }: { label: string; value: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text style={{ color: palette.chromeMuted, fontWeight: '700', fontSize: 13 }}>{label}</Text>
      <Text style={{ color: palette.chrome, fontWeight: '900', fontSize: 13, maxWidth: '62%' }} numberOfLines={1}>{value}</Text>
    </View>
  );
}

/**
 * Modal `/emergency` route. Preserves the existing SOS activation flow: when
 * opened with a `sosId` param it seeds the case id but starts on the choose
 * screen (no forced active view).
 */
export default function EmergencyScreen() {
  const params = useLocalSearchParams<{ sosId?: string }>();
  return <EmergencyWorkspace initialSosId={typeof params.sosId === 'string' ? params.sosId : null} />;
}

function readablePayment(status: string): string {
  switch (status) {
    case 'authorized_placeholder':
      return 'Authorized';
    case 'authorization_pending':
      return 'Authorization pending';
    case 'not_required':
      return 'Not required';
    default:
      return status;
  }
}

