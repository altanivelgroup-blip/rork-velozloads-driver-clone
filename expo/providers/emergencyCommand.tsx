import createContextHook from '@nkzw/create-context-hook';
import * as Location from 'expo-location';
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, where, type Unsubscribe } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type Conversation, type IncidentOrigin } from '@/providers/ecosystem';
import { sosShipmentScope } from '@/services/assignmentBoard';
import { useDriverNavigation } from '@/providers/driverNavigation';
import { mergeResponseTimeline, type ResponseFields } from '@/utils/emergencyResponse';
import { useReadState, toMillis } from '@/providers/readState';
import {
  buildEmergencyIntelligence,
  computeEmergencyPriority,
  deriveNearbyPlaces,
  formatEmergencyNumber,
  getEmergencyType,
  prepareBilling,
  priorityToSeverity,
  type EmergencyIntelligence,
  type EmergencySeverity,
  type EmergencyTypeId,
  type IntakeAnswers,
  type IntakeInput,
  type NearbyPlace,
} from '@/utils/emergencyIntelligence';

/**
 * VelozLoads Driver — GPS Phase 3: AI Emergency Command.
 *
 * Sits on top of the existing GPS (driverNavigation), shipment (ecosystem),
 * and driver (auth) systems. When the driver activates SOS, this provider:
 *   1. Auto-gathers the full operational context (driver, vehicle, shipment,
 *      GPS, speed, heading, route phase, ETA, distance, weather, risk).
 *   2. Runs the deterministic AI engine to build a complete incident package.
 *   3. Persists the enriched incident via the existing ecosystem.triggerSOS so
 *      HQ Emergency Command consumes one canonical record.
 *
 * It never rebuilds the SOS store, conversation, or evidence pipelines — it
 * orchestrates them.
 */

export type ActivateInput = {
  typeId: EmergencyTypeId;
  severity: EmergencySeverity;
  safe: boolean;
  notes?: string | null;
};

/** Result of the activation-fee authorization placeholder. */
export type ActivationFeeResult = {
  ok: boolean;
  paymentStatus: 'authorized_placeholder' | 'authorization_pending';
  amountUsd: number;
  currency: 'USD';
};

/** Full intake used by the structured Emergency Command flow. */
export type CommandIntakeInput = {
  typeId: EmergencyTypeId;
  intake: IntakeAnswers;
  notes?: string | null;
  paymentStatus?: string;
  existingSosId?: string | null;
};

/** Live operational context auto-gathered for the AI intake. */
export type EmergencyContext = IntakeInput;

async function captureIncidentOrigin(fallbackGps: { lat: number; lng: number } | null | undefined): Promise<IncidentOrigin | null> {
  const deviceTimestamp = Date.now();
  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (permission.granted) {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
      return {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy ?? null,
        deviceTimestamp,
        providerTimestamp: position.timestamp ?? null,
      };
    }
  } catch (e) {
    console.log('[emergencyCommand] incident origin GPS capture failed', e);
  }
  if (!fallbackGps) return null;
  return {
    latitude: fallbackGps.lat,
    longitude: fallbackGps.lng,
    accuracyMeters: null,
    deviceTimestamp,
    providerTimestamp: null,
  };
}

export const [EmergencyCommandProvider, useEmergencyCommand] = createContextHook(() => {
  const { profile } = useAuth();
  const { activeShipment, openShipments, triggerSOS, maintenance } = useEcosystem();
  const { sosContext, remainingMiles, etaMinutes, phaseLabel } = useDriverNavigation();
  const activeShipmentLoadId = (activeShipment as (typeof activeShipment & { loadId?: string | null }) | null)?.loadId;
  const activeLoadNumber = activeShipment?.loadNumber?.trim() || activeShipmentLoadId?.trim() || null;

  const truckUnit = useMemo<string | null>(
    () => maintenance.find((m) => /truck|tractor/i.test(m.unit))?.unit ?? null,
    [maintenance],
  );
  const trailerUnit = useMemo<string | null>(
    () => maintenance.find((m) => /trailer/i.test(m.unit))?.unit ?? null,
    [maintenance],
  );

  /**
   * The auto-gathered operational context. Recomputed live from GPS + shipment
   * so the moment SOS is pressed, the incident already knows almost everything.
   */
  const assignmentScope = useMemo(
    () => sosShipmentScope(openShipments, activeShipment?.id ?? null),
    [openShipments, activeShipment?.id],
  );

  const buildContext = useCallback(
    (typeId: EmergencyTypeId, severity: EmergencySeverity, safe: boolean, notes?: string | null): EmergencyContext => {
      const origin = activeShipment?.origin;
      const destination = activeShipment?.destination;
      const weatherRisk = activeShipment?.weatherRisk ?? null;
      return {
        typeId,
        severity,
        safe,
        notes: notes ?? null,
        gps: sosContext.gps,
        speedMph: sosContext.speedMph,
        heading: sosContext.heading,
        routePhase: phaseLabel,
        loaded: assignmentScope.loaded,
        driverName: profile?.displayName ?? (profile?.email ? profile.email.split('@')[0] : null),
        truck: truckUnit,
        trailer: trailerUnit,
        shipmentId: assignmentScope.shipmentId,
        affectedShipmentIds: assignmentScope.affectedShipmentIds,
        shipmentStatus: activeShipment?.status ?? null,
        originLabel: origin ? `${origin.city}, ${origin.state}` : null,
        destinationLabel: destination ? `${destination.city}, ${destination.state}` : null,
        remainingMiles: remainingMiles ?? null,
        etaMinutes: etaMinutes ?? null,
        weather: weatherRisk ? `${weatherRisk} weather risk` : null,
        riskLevel: weatherRisk,
        roadClass: phaseLabel,
      };
    },
    [activeShipment, assignmentScope, sosContext, phaseLabel, profile, truckUnit, trailerUnit, remainingMiles, etaMinutes],
  );

  /** Live nearby support POIs around the driver's current position. */
  const nearby = useMemo<NearbyPlace[]>(() => deriveNearbyPlaces(sosContext.gps), [sosContext.gps]);

  /** Preview intelligence for a candidate selection (no write). */
  const previewIntelligence = useCallback(
    (input: ActivateInput): EmergencyIntelligence => buildEmergencyIntelligence(buildContext(input.typeId, input.severity, input.safe, input.notes)),
    [buildContext],
  );

  /**
   * Activate an emergency. Gathers context, builds the AI incident package,
   * prepares billing, and persists the enriched incident through the existing
   * ecosystem SOS pipeline. Returns the incident id.
   */
  const activateEmergency = useCallback(
    async (input: ActivateInput): Promise<string | undefined> => {
      const context = buildContext(input.typeId, input.severity, input.safe, input.notes);
      const intelligence = buildEmergencyIntelligence(context);
      const billing = prepareBilling(input.typeId);
      const type = getEmergencyType(input.typeId);
      return triggerSOS({
        issueType: type.label,
        emergencyTypeId: input.typeId,
        severity: input.severity,
        safe: input.safe,
        loaded: context.loaded ?? false,
        notes: input.notes ?? undefined,
        gps: context.gps ?? null,
        speedMph: context.speedMph ?? null,
        heading: context.heading ?? null,
        routePhase: context.routePhase ?? null,
        shipmentId: context.shipmentId ?? null,
        affectedShipmentIds: context.affectedShipmentIds ?? [],
        loadNumber: activeLoadNumber,
        intelligence: intelligence as unknown as Record<string, unknown>,
        context: context as unknown as Record<string, unknown>,
        nearby: nearby as unknown as Record<string, unknown>[],
        billing: billing as unknown as Record<string, unknown>,
      });
    },
    [activeLoadNumber, buildContext, triggerSOS, nearby],
  );

  /**
   * First-step Emergency Ops case creation. This records the official incident
   * as soon as SOS is pressed, before any intake questions or forms appear.
   */
  const createEmergencyCaseFromSosPress = useCallback(async (): Promise<string | undefined> => {
    const context = buildContext('other', 'high', true, null);
    const incidentOrigin = await captureIncidentOrigin(context.gps);
    const emergencyNumber = formatEmergencyNumber(Date.now());
    return triggerSOS({
      issueType: 'SOS Pressed',
      emergencyTypeId: 'other',
      category: 'mechanical_cargo_emergency',
      priority: 'high',
      severity: 'high',
      safe: undefined,
      loaded: context.loaded ?? false,
      gps: incidentOrigin ? { lat: incidentOrigin.latitude, lng: incidentOrigin.longitude } : context.gps ?? null,
      incidentOrigin,
      speedMph: context.speedMph ?? null,
      heading: context.heading ?? null,
      routePhase: context.routePhase ?? null,
      shipmentId: context.shipmentId ?? null,
      affectedShipmentIds: context.affectedShipmentIds ?? [],
      loadNumber: activeLoadNumber,
      context: { ...(context as unknown as Record<string, unknown>), loadNumber: activeLoadNumber, incidentOrigin, initialSosPress: true },
      statusOverride: 'open',
      paymentStatus: 'authorization_pending',
      emergencyNumber,
      driverPhone: profile?.phone ?? null,
      firstEvent: 'SOS button pressed from driver app',
    });
  }, [activeLoadNumber, buildContext, triggerSOS, profile?.phone]);

  /**
   * Authorize the $100 Emergency Command activation fee.
   *
   * Placeholder until real payment processing is wired. It does NOT charge a
   * card or fake a completed payment — it returns a controlled authorization
   * result so the case can open with a truthful payment status.
   */
  const authorizeEmergencyActivationFee = useCallback(async (): Promise<ActivationFeeResult> => {
    try {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return { ok: true, paymentStatus: 'authorized_placeholder', amountUsd: 100, currency: 'USD' };
    } catch (e) {
      console.log('[emergencyCommand] activation fee authorization failed', e);
      return { ok: false, paymentStatus: 'authorization_pending', amountUsd: 100, currency: 'USD' };
    }
  }, []);

  const updateExistingEmergencyCase = useCallback(
    async (sosId: string, patch: Record<string, unknown>, timelineLabel: string, timelineDetail: string): Promise<string> => {
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'emergencyRequests', sosId),
        {
          ...patch,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await addDoc(collection(db, 'emergencyRequests', sosId, 'timeline'), {
        kind: 'intake_updated',
        label: timelineLabel,
        detail: timelineDetail,
        actor: 'driver',
        createdAt: serverTimestamp(),
      });
      return sosId;
    },
    [],
  );

  /**
   * Structured Mechanical / Cargo activation. Builds context + intelligence
   * from intake answers, computes triage priority, prepares the $100 billing,
   * and persists the canonical incident via the existing SOS pipeline.
   */
  const activateCommandEmergency = useCallback(
    async (input: CommandIntakeInput): Promise<string | undefined> => {
      const priority = computeEmergencyPriority(input.intake, input.typeId);
      const severity = priorityToSeverity(priority);
      const safe = input.intake.safeLocation !== 'no';
      const context = buildContext(input.typeId, severity, safe, input.notes);
      const intelligence = buildEmergencyIntelligence(context);
      const billing = { ...prepareBilling(input.typeId), activationFeeUsd: 100 };
      const type = getEmergencyType(input.typeId);
      if (input.existingSosId) {
        return updateExistingEmergencyCase(
          input.existingSosId,
          {
            issueType: type.label,
            emergencyTypeId: input.typeId,
            category: 'mechanical_cargo_emergency',
            priority,
            severity,
            safe,
            loaded: context.loaded ?? false,
            notes: input.notes ?? null,
            intake: input.intake as unknown as Record<string, unknown>,
            gps: context.gps ?? null,
            speedMph: context.speedMph ?? null,
            heading: context.heading ?? null,
            routePhase: context.routePhase ?? null,
            shipmentId: context.shipmentId ?? null,
            affectedShipmentIds: context.affectedShipmentIds ?? [],
            loadNumber: activeLoadNumber,
            intelligence: intelligence as unknown as Record<string, unknown>,
            context: context as unknown as Record<string, unknown>,
            nearby: nearby as unknown as Record<string, unknown>[],
            billing: billing as unknown as Record<string, unknown>,
            activationFeeUsd: 100,
            paymentStatus: input.paymentStatus ?? 'authorization_pending',
            driverPhone: profile?.phone ?? null,
          },
          'Emergency Command intake completed',
          `${type.label} • ${priority}`,
        );
      }
      const emergencyNumber = formatEmergencyNumber(Date.now());
      return triggerSOS({
        issueType: type.label,
        emergencyTypeId: input.typeId,
        category: 'mechanical_cargo_emergency',
        priority,
        severity,
        safe,
        loaded: context.loaded ?? false,
        notes: input.notes ?? undefined,
        intake: input.intake as unknown as Record<string, unknown>,
        gps: context.gps ?? null,
        speedMph: context.speedMph ?? null,
        heading: context.heading ?? null,
        routePhase: context.routePhase ?? null,
        shipmentId: context.shipmentId ?? null,
        affectedShipmentIds: context.affectedShipmentIds ?? [],
        loadNumber: activeLoadNumber,
        intelligence: intelligence as unknown as Record<string, unknown>,
        context: context as unknown as Record<string, unknown>,
        nearby: nearby as unknown as Record<string, unknown>[],
        billing: billing as unknown as Record<string, unknown>,
        activationFeeUsd: 100,
        paymentStatus: input.paymentStatus ?? 'authorization_pending',
        emergencyNumber,
        driverPhone: profile?.phone ?? null,
        firstEvent: 'Emergency Command activated from driver app',
      });
    },
    [activeLoadNumber, buildContext, triggerSOS, nearby, profile?.phone, updateExistingEmergencyCase],
  );

  /**
   * Medical / Police path. Opens the device dialer separately; this records a
   * basic incident so HQ still sees the life-safety event. No payment required.
   */
  const activate911Emergency = useCallback(
    async (notes?: string | null, existingSosId?: string | null): Promise<string | undefined> => {
      const context = buildContext('medical', 'critical', false, notes ?? null);
      const intelligence = buildEmergencyIntelligence(context);
      if (existingSosId) {
        return updateExistingEmergencyCase(
          existingSosId,
          {
            issueType: 'Medical / Police Emergency',
            emergencyTypeId: 'medical',
            category: 'medical_police_emergency',
            priority: 'critical',
            severity: 'critical',
            safe: false,
            loaded: context.loaded ?? false,
            notes: notes ?? null,
            gps: context.gps ?? null,
            speedMph: context.speedMph ?? null,
            heading: context.heading ?? null,
            routePhase: context.routePhase ?? null,
            shipmentId: context.shipmentId ?? null,
            affectedShipmentIds: context.affectedShipmentIds ?? [],
            loadNumber: activeLoadNumber,
            intelligence: intelligence as unknown as Record<string, unknown>,
            context: context as unknown as Record<string, unknown>,
            nearby: nearby as unknown as Record<string, unknown>[],
            status: '911_recommended',
            activationFeeUsd: 0,
            paymentStatus: 'not_required',
            driverPhone: profile?.phone ?? null,
          },
          '911 emergency flagged from driver app',
          'Medical / Police Emergency • critical',
        );
      }
      const emergencyNumber = formatEmergencyNumber(Date.now());
      return triggerSOS({
        issueType: 'Medical / Police Emergency',
        emergencyTypeId: 'medical',
        category: 'medical_police_emergency',
        priority: 'critical',
        severity: 'critical',
        safe: false,
        loaded: context.loaded ?? false,
        notes: notes ?? undefined,
        gps: context.gps ?? null,
        speedMph: context.speedMph ?? null,
        heading: context.heading ?? null,
        routePhase: context.routePhase ?? null,
        shipmentId: context.shipmentId ?? null,
        affectedShipmentIds: context.affectedShipmentIds ?? [],
        loadNumber: activeLoadNumber,
        intelligence: intelligence as unknown as Record<string, unknown>,
        context: context as unknown as Record<string, unknown>,
        nearby: nearby as unknown as Record<string, unknown>[],
        statusOverride: '911_recommended',
        activationFeeUsd: 0,
        paymentStatus: 'not_required',
        emergencyNumber,
        driverPhone: profile?.phone ?? null,
        firstEvent: '911 emergency flagged from driver app',
      });
    },
    [activeLoadNumber, buildContext, triggerSOS, nearby, profile?.phone, updateExistingEmergencyCase],
  );

  return useMemo(
    () => ({
      nearby,
      buildContext,
      previewIntelligence,
      activateEmergency,
      createEmergencyCaseFromSosPress,
      activateCommandEmergency,
      activate911Emergency,
      authorizeEmergencyActivationFee,
    }),
    [nearby, buildContext, previewIntelligence, activateEmergency, createEmergencyCaseFromSosPress, activateCommandEmergency, activate911Emergency, authorizeEmergencyActivationFee],
  );
});

/* ------------------------------------------------------------------ */
/* Active SOS detection (driver-scoped hook)                           */
/* ------------------------------------------------------------------ */

const RESOLVED_SOS_STATUSES = new Set(['resolved', 'closed', 'cancelled', 'canceled', 'complete', 'completed']);

function isResolvedSosStatus(status?: string): boolean {
  return status ? RESOLVED_SOS_STATUSES.has(status.toLowerCase()) : false;
}

function sosCreatedMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number };
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
  }
  return 0;
}

/**
 * Detects whether the signed-in driver currently has an active (unresolved)
 * SOS case, and exposes its id. Subscribes to `emergencyRequests` filtered by
 * the driver's uid, drops resolved/closed cases, and returns the most recent
 * remaining case. Used by the Emergency tab + its notification badge so the
 * active case stays reachable after the driver leaves the Emergency screen.
 */
export function isResolvedEmergencyStatus(status?: string): boolean {
  return isResolvedSosStatus(status);
}

export function useActiveSos(): { activeSosId: string | null; hasActiveSos: boolean } {
  const { user } = useAuth();
  const [activeSosId, setActiveSosId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setActiveSosId(null);
      return;
    }
    const db = getFirebaseFirestore();
    let unsub: Unsubscribe | undefined;
    try {
      unsub = onSnapshot(
        query(collection(db, 'emergencyRequests'), where('driverId', '==', user.uid), limit(25)),
        (snap) => {
          const active = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as { status?: string; createdAt?: unknown }) }))
            .filter((row) => !isResolvedSosStatus(row.status))
            .sort((a, b) => sosCreatedMillis(b.createdAt) - sosCreatedMillis(a.createdAt));
          setActiveSosId(active[0]?.id ?? null);
        },
        (e) => console.log('[emergencyCommand] active sos snapshot error', e),
      );
    } catch (e) {
      console.log('[emergencyCommand] active sos subscribe failed', e);
    }
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [user]);

  return { activeSosId, hasActiveSos: activeSosId != null };
}

/* ------------------------------------------------------------------ */
/* Live incident subscription (per-id hook)                            */
/* ------------------------------------------------------------------ */

export type IncidentTimelineItem = {
  id: string;
  kind: string;
  label: string;
  detail?: string | null;
  actor?: string;
  createdAt?: unknown;
};

export type IncidentDoc = ResponseFields & {
  id: string;
  status?: string;
  issueType?: string;
  category?: string;
  priority?: string;
  emergencyNumber?: string;
  paymentStatus?: string;
  severity?: EmergencySeverity;
  escalation?: string;
  resolutionProgress?: number;
  incidentOrigin?: IncidentOrigin | null;
  intelligence?: EmergencyIntelligence | null;
  billing?: Record<string, unknown> | null;
  nearby?: NearbyPlace[] | null;
  /** Backend-assigned conversation ID for this incident (emergencyRequests/{id}.conversationId). */
  conversationId?: string;
  updatedAt?: unknown;
};

/**
 * Subscribe to a single incident: the request doc + its chain-of-custody
 * timeline. Used by the Emergency dashboard once SOS is active.
 */
export function useEmergencyIncident(sosId: string | null): {
  incident: IncidentDoc | null;
  timeline: IncidentTimelineItem[];
} {
  const [incident, setIncident] = useState<IncidentDoc | null>(null);
  const [timeline, setTimeline] = useState<IncidentTimelineItem[]>([]);

  useEffect(() => {
    if (!sosId) {
      setIncident(null);
      setTimeline([]);
      return;
    }
    setIncident(null);
    setTimeline([]);
    const db = getFirebaseFirestore();
    const unsubs: Unsubscribe[] = [];
    try {
      unsubs.push(
        onSnapshot(doc(db, 'emergencyRequests', sosId), (snap) => {
          setIncident(snap.exists() ? { ...(snap.data() as Omit<IncidentDoc, 'id'>), id: snap.id } : null);
        }, (e) => console.log('[emergencyCommand] incident snapshot error', e)),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'emergencyRequests', sosId, 'timeline'), orderBy('createdAt', 'asc')),
          (snap) => setTimeline(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<IncidentTimelineItem, 'id'>) }))),
          (e) => console.log('[emergencyCommand] timeline snapshot error', e),
        ),
      );
    } catch (e) {
      console.log('[emergencyCommand] subscribe failed', e);
    }
    return () => {
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, [sosId]);

  const scopedIncident = incident && incident.id === sosId ? incident : null;
  const mergedTimeline = useMemo(() => mergeResponseTimeline(scopedIncident?.timeline, scopedIncident ? timeline : []), [scopedIncident, timeline]);
  return { incident: scopedIncident, timeline: mergedTimeline };
}

/**
 * Resolve the canonical conversation ID for an active SOS. The backend can set
 * a different `conversationId` on the emergencyRequests document than the
 * local fallback `emergency-${sosId}`. Driver and HQ must read/write the SAME
 * conversation document, so this hook subscribes to the incident and returns
 * the backend-assigned value when available.
 */
export function useEmergencyConversationId(sosId: string | null): { conversationId: string | null; loading: boolean } {
  const { user } = useAuth();
  const { conversations } = useEcosystem();
  const [backendId, setBackendId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!sosId || !user) {
      setBackendId(null);
      setLoading(false);
      return;
    }
    const db = getFirebaseFirestore();
    let unsub: Unsubscribe | undefined;
    setLoading(true);
    try {
      unsub = onSnapshot(
        doc(db, 'emergencyRequests', sosId),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as { conversationId?: string };
            setBackendId(data.conversationId ?? null);
          } else {
            setBackendId(null);
          }
          setLoading(false);
        },
        (e) => {
          console.log('[emergencyCommand] conversationId resolve snapshot error', e);
          setBackendId(null);
          setLoading(false);
        },
      );
    } catch (e) {
      console.log('[emergencyCommand] conversationId resolve subscribe failed', e);
      setBackendId(null);
      setLoading(false);
    }
    return () => {
      try { unsub?.(); } catch {}
    };
  }, [sosId, user]);

  const resolved = useMemo(() => {
    if (!sosId) return null;
    // 1. Backend-assigned conversationId on the emergency request is authoritative.
    if (backendId) return backendId;
    // 2. A conversation the driver already participates in that references this sosId.
    const matching = conversations.find((c) => c.sosId === sosId || c.id === `emergency-${sosId}`);
    if (matching) return matching.id;
    // 3. Local deterministic fallback until the backend assigns one.
    return `emergency-${sosId}`;
  }, [sosId, backendId, conversations]);

  return { conversationId: resolved, loading };
}

export type EmergencyReturnAlert = {
  hasActiveSos: boolean;
  hasUnread: boolean;
  unreadCount: number;
  statusText: string;
  conversationId?: string;
  topUpdate?: string;
  lastUpdateAt: number;
  emergencyConversation?: Conversation;
  acknowledge: () => void;
};

function readableEmergencyStatus(status?: string): string {
  if (!status) return 'SOS received.';
  const normalized = status.toLowerCase().replace(/[\s-]+/g, '_');
  switch (normalized) {
    case 'open':
      return 'SOS received.';
    case 'acknowledged':
    case 'acknowledged_by_hq':
      return 'Operator reviewing.';
    case 'coordinating':
    case 'in_coordination':
    case 'dispatching':
      return 'Emergency Ops is coordinating help.';
    case 'assigned':
      return 'Responder assigned.';
    case 'driver_safe':
      return 'Driver safety confirmed.';
    case 'dispatched':
    case 'provider_dispatched':
      return 'Provider en route.';
    case 'en_route':
    case 'provider_en_route':
      return 'Provider en route.';
    case 'on_scene':
    case 'provider_on_scene':
      return 'Provider on scene.';
    case 'resolved':
    case 'closed':
    case 'complete':
    case 'completed':
      return 'Incident resolved.';
    default:
      return status.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) + '.';
  }
}

/**
 * Driver-side SOS return alert state derived only from the live incident,
 * incident timeline, and existing emergency conversation. Acknowledgement is
 * local read state only: it clears the driver's alert without resolving SOS.
 */
export function useEmergencyReturnAlert(sosId: string | null): EmergencyReturnAlert {
  const { user } = useAuth();
  const { conversations } = useEcosystem();
  const { emergencies, conversations: seenConversations, markEmergencyRead } = useReadState();
  const { incident, timeline } = useEmergencyIncident(sosId);

  return useMemo<EmergencyReturnAlert>(() => {
    const active = !!sosId && !isResolvedSosStatus(incident?.status);
    const emergencyConversation = sosId
      ? conversations.find((c) => c.id === incident?.conversationId) ?? conversations.find((c) => c.id === `emergency-${sosId}` || c.sosId === sosId)
      : undefined;
    const conversationUpdatedAt = toMillis(emergencyConversation?.updatedAt);
    const conversationSeenAt = emergencyConversation ? seenConversations[emergencyConversation.id] ?? 0 : 0;
    const fromOps = !!emergencyConversation?.lastSenderId && emergencyConversation.lastSenderId !== user?.uid;
    const conversationUnread = !!emergencyConversation && (fromOps && conversationUpdatedAt > conversationSeenAt);

    const responseTimeline = timeline.filter((item) => {
      const actor = item.actor?.toLowerCase() ?? '';
      const text = `${item.kind} ${item.label} ${item.detail ?? ''}`.toLowerCase();
      return actor === 'hq' || actor === 'vendor' || actor === 'system' || text.includes('acknowledg') || text.includes('dispatch') || text.includes('coordinat') || text.includes('provider') || text.includes('operator');
    });
    const latestTimeline = responseTimeline.reduce<IncidentTimelineItem | null>((latest, item) => {
      if (!latest) return item;
      return toMillis(item.createdAt) > toMillis(latest.createdAt) ? item : latest;
    }, null);
    const timelineUpdateAt = toMillis(latestTimeline?.createdAt);
    const incidentUpdateAt = toMillis(incident?.updatedAt);
    const lastUpdateAt = Math.max(conversationUpdatedAt, timelineUpdateAt, incidentUpdateAt);
    const lastSeenEmergency = sosId ? emergencies[sosId] ?? 0 : 0;
    const statusChanged = active && Math.max(timelineUpdateAt, incidentUpdateAt) > lastSeenEmergency;
    const hasUnread = active && (conversationUnread || statusChanged);
    const unreadCount = hasUnread ? (conversationUnread ? Math.max(1, emergencyConversation?.unread ?? 1) : 1) : 0;
    const statusText = readableEmergencyStatus(incident?.status);
    const topUpdate = conversationUnread
      ? emergencyConversation?.lastMessage ?? 'Emergency Ops sent a message.'
      : latestTimeline?.label ?? (statusChanged ? statusText : undefined);

    return {
      hasActiveSos: active,
      hasUnread,
      unreadCount,
      statusText,
      conversationId: incident?.conversationId ?? emergencyConversation?.id,
      topUpdate,
      lastUpdateAt,
      emergencyConversation,
      acknowledge: () => {
        if (!sosId) return;
        const at = Math.max(Date.now(), timelineUpdateAt, incidentUpdateAt);
        markEmergencyRead(sosId, at);
        // A status acknowledgment must not mark an unseen chat message as read.
      },
    };
  }, [sosId, incident, timeline, conversations, seenConversations, emergencies, user?.uid, markEmergencyRead]);
}

