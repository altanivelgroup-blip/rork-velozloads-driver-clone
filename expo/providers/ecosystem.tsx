import createContextHook from '@nkzw/create-context-hook';
import { normalizeAssignedShipment } from '@/services/assignedShipment';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SELECTION_STORAGE_PREFIX,
  legacyPointer,
  openAssignments,
  retainAssignedShipments,
  selectAssignment,
} from '@/services/assignmentBoard';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import type { OperationalStatus } from '@/data/mock';
import type { CargoType, FreightCommodity, FreightEquipment, TruckProfile, TrailerProfile } from '@/types/domain';
import {
  captureOperationalImage,
  pickOperationalImage,
  uploadOperationalAttachment,
  type AttachmentContext,
  type OperationalAttachment,
} from '@/services/operationalUpload';
import {
  acknowledgedMessageId,
  driverClaimScope,
  emergencyConversationOrigin,
  firebaseWriteCode,
  mergeConversationParticipants,
  nextMessageWrite,
  planDriverMessageWrites,
  resolveLoadIdentity,
  threadKind,
  type MessageCollection,
  type MessageWriteResult,
} from '@/utils/shipmentConversation';

/**
 * Live operational state shapes consumed across the driver experience.
 * These mirror the VelozOS ecosystem documents written by HQ / Fleet / Loads.
 */
export type DriverState = {
  uid: string;
  companyId?: string;
  dutyStatus?: 'on-duty' | 'driving' | 'off-duty' | 'sleeper';
  hosDrivingHours?: number;
  hosRemainingHours?: number;
  lastSeenAt?: unknown;
  gps?: { lat: number; lng: number; heading?: number; speedMph?: number } | null;
  currentShipmentId?: string | null;
  onlineStatus?: 'online' | 'offline';
};

export type Shipment = {
  id: string;
  driverId: string;
  companyId?: string;
  /** Human-friendly load reference (e.g. VL-10582); mirrors the doc when absent. */
  loadNumber?: string | null;
  status: OperationalStatus | 'Completed' | 'Load Accepted' | 'In Transit' | 'Delayed';
  origin?: { city: string; state: string };
  destination?: { city: string; state: string };
  /** Full endpoints carried from the accepted load (address-level). */
  pickup?: { city: string; state: string; address?: string; dealer?: string; contact?: string; window?: string; instructions?: string };
  delivery?: { city: string; state: string; address?: string; dealer?: string; contact?: string; window?: string; instructions?: string };
  /** Geocoded coordinates persisted for geofence math (GPS Phase 2). */
  pickupGeo?: { lat: number; lng: number } | null;
  deliveryGeo?: { lat: number; lng: number } | null;
  vehicles?: string;
  etaIso?: string;
  fuelEstimate?: number;
  weatherRisk?: 'Low' | 'Medium' | 'High';
  cargoType?: CargoType;
  /* ---------- Additive freight fields (cargoType: 'freight'); auto shipments leave these undefined ---------- */
  freightCommodity?: FreightCommodity;
  freightEquipment?: FreightEquipment;
  sealNumber?: string;
  pieceCount?: number;
  palletCount?: number;
  weightLbs?: number;
  bolStatus?: 'pending' | 'uploaded' | 'signed';
  podStatus?: 'pending' | 'uploaded';
  /** Persisted by completePhase — true when all required pickup evidence is captured. */
  pickupEvidenceComplete?: boolean;
  /** Persisted by completePhase — true when all required delivery evidence is captured. */
  deliveryEvidenceComplete?: boolean;
  /** Firestore document ID of the vehicleEvidence case mirror. */
  vehicleEvidenceCaseId?: string;
  steps?: { key: string; label: string; completedAt?: unknown }[];
  aiReroute?: { recommended: boolean; reason?: string; deltaMin?: number } | null;
  updatedAt?: unknown;
};

/**
 * Confirmed test / mock load numbers that must never appear as active trips.
 * These are known stale test documents from earlier development cycles whose
 * Firestore docs lack explicit demo/test flags, so they pass the flag filter
 * but still carry fabricated data (e.g. Charlotte → Atlanta, $400 payout).
 *
 * Each entry is matched against both the Firestore document id and the
 * `loadNumber` / `id` fields so the block works regardless of which field
 * the doc uses as its human-facing reference.
 */
const BLOCKED_TEST_LOAD_NUMBERS: ReadonlySet<string> = new Set([
  'L-319861',
  '319861',
]);

/** Hard-coded canonical identifiers known to belong to the stale test load. */
const BLOCKED_TEST_PATTERNS: ReadonlyArray<string> = ['L-319861', '319861'];

/**
 * Filter out any shipment doc that carries demo/test/mock/seed production flags
 * OR whose load number matches the confirmed test blocklist.
 * This prevents stale test data from appearing as an active trip or in trip lists.
 */
export function isProductionFlaggedShipment(data: Record<string, unknown>): boolean {
  const flags = [data.isDemo, data.demo, data.isTest, data.test, data.seed, data.isSeed, data.mock, data.isMock, data.sample, data.isSample, data.nonProduction, data.isNonProduction, data.environment, data.env]
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).toLowerCase());
  if (flags.some((v) => ['demo', 'test', 'seed', 'mock', 'sample', 'fake', 'dev'].includes(v))) return true;
  // Check the blocklist against all possible load-number fields. Some legacy
  // test docs store the human-facing number in `id`, `loadId`, `reference`, or
  // nested under `details`/`load`, so we sweep every common key and also do a
  // substring match on the confirmed test patterns so variants like
  // "L-319861-A" still get caught.
  const candidateKeys = ['loadNumber', 'loadId', 'id', 'shipmentId', 'canonicalShipmentId', 'reference', 'referenceNumber', 'orderNumber', 'dispatchNumber', 'load', 'number', 'name'];
  const candidates = candidateKeys
    .map((k) => data[k])
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).trim());
  const nested = [data.details, data.load, data.meta, data.info, data.shipment]
    .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v))
    .flatMap((obj) => candidateKeys.map((k) => obj[k]).filter((v) => v !== undefined && v !== null).map((v) => String(v).trim()));
  for (const val of [...candidates, ...nested]) {
    if (BLOCKED_TEST_LOAD_NUMBERS.has(val)) return true;
    for (const pattern of BLOCKED_TEST_PATTERNS) {
      if (val.includes(pattern)) return true;
    }
  }
  return false;
}

/**
 * Best-effort millisecond sort key from a shipment's `updatedAt`/`acceptedAt`
 * field. Supports Firestore Timestamp objects, ISO strings, and epoch numbers.
 * Returns 0 when no usable timestamp exists so the doc is retained (not dropped)
 * and simply sinks to the bottom of the client-side sort.
 */
function shipmentSortKey(s: Shipment): number {
  const ts = (s as { updatedAt?: unknown; acceptedAt?: unknown }).updatedAt ?? (s as { acceptedAt?: unknown }).acceptedAt;
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      try { return maybe.toMillis(); } catch { return 0; }
    }
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}

export type EcosystemAlert = {
  id: string;
  driverId?: string;
  companyId?: string;
  kind: 'weather' | 'compliance' | 'maintenance' | 'ai' | 'emergency';
  title: string;
  body: string;
  severity: 'info' | 'attention' | 'critical';
  createdAt?: unknown;
};

export type AiEvent = {
  id: string;
  driverId?: string;
  shipmentId?: string;
  kind: 'reroute' | 'profit-boost' | 'risk' | 'match';
  summary: string;
  payload?: Record<string, unknown>;
  createdAt?: unknown;
};

export type MaintenanceReminder = {
  id: string;
  driverId?: string;
  unit: string;
  title: string;
  due: string;
  state: 'Safe' | 'Needs Attention' | 'Out Of Service';
  equipmentType?: 'Truck' | 'Trailer' | 'Other';
  dueMileage?: number | null;
  priority?: 'Normal' | 'High' | 'Critical';
  estimatedCost?: number | null;
  notes?: string | null;
  status?: 'Upcoming' | 'Completed' | 'Overdue' | 'Needs Attention' | 'Out Of Service';
};

export type MaintenanceRecordInput = {
  equipmentType: 'Truck' | 'Trailer' | 'Other';
  unit: string;
  title: string;
  due: string;
  state: 'Safe' | 'Needs Attention' | 'Out Of Service';
  dueMileage?: number | null;
  priority?: 'Normal' | 'High' | 'Critical';
  estimatedCost?: number | null;
  notes?: string | null;
  status?: 'Upcoming' | 'Completed' | 'Overdue' | 'Needs Attention' | 'Out Of Service';
};

export type DriverDocument = {
  docType: string;
  slug: string;
  status?: string;
  expiresAtIso?: string | null;
  attachment?: unknown;
  updatedAt?: unknown;
  truckMake?: string;
  truckModel?: string;
  trailerVin?: string;
  trailerPlate?: string;
};

export type MessagingState = {
  unread: number;
  lastSnippet?: string;
};

/** Canonical conversation type used by the shared veloz-os backend. */
export type ConversationType =
  | 'driver_shipper'
  | 'emergency'
  | 'dispatch'
  | 'dealer'
  | 'fleet'
  | 'roadside'
  | 'support'
  | 'organization';

/** Map a backend `type` to the internal scope used by the Driver UI. */
const TYPE_TO_SCOPE: Record<ConversationType, Conversation['scope']> = {
  driver_shipper: 'shipper',
  emergency: 'emergency',
  dispatch: 'dispatch',
  dealer: 'dealer',
  fleet: 'fleet',
  roadside: 'roadside',
  support: 'support',
  organization: 'organization',
};

export type Conversation = {
  id: string;
  title: string;
  participants: string[];
  scope: 'dealer' | 'dispatch' | 'fleet' | 'roadside' | 'emergency' | 'support' | 'organization' | 'hq' | 'shipper';
  /** Canonical backend type (driver_shipper, emergency, dispatch, …). */
  type?: ConversationType;
  shipmentId?: string;
  sosId?: string;
  /** Human-facing destination resolved from the shipment record (e.g. Dispatch, Shipper, Dealership, Fleet Manager, org name). */
  ownerLabel?: string;
  unread?: number;
  lastMessage?: string;
  lastSenderId?: string;
  updatedAt?: unknown;
};

export type ConversationMessage = {
  id: string;
  senderId: string;
  body?: string;
  attachment?: OperationalAttachment | null;
  createdAt?: unknown;
  /** Shared by the nested and top-level copies of one driver send. */
  clientMessageId?: string;
};

export type IncidentOrigin = {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  deviceTimestamp: number;
  providerTimestamp: number | null;
};

export type SosPayload = {
  issueType: string;
  severity: 'low' | 'high' | 'critical';
  loaded: boolean;
  notes?: string;
  gps?: { lat: number; lng: number } | null;
  /** Immutable GPS origin captured exactly once when the emergency case is created. */
  incidentOrigin?: IncidentOrigin | null;
  shipmentId?: string | null;
  /** Every open assignment that may be affected. Does not replace shipmentId. */
  affectedShipmentIds?: string[];
  /** Human-friendly load reference (mirrors shipmentId for HQ). */
  loadNumber?: string | null;
  /** Live GPS telemetry attached for Emergency Command readiness (GPS Phase 2). */
  speedMph?: number | null;
  heading?: number | null;
  routePhase?: string | null;
  /** Canonical emergency type id (GPS Phase 3 — AI intake). */
  emergencyTypeId?: string;
  /** Driver-reported safety. */
  safe?: boolean;
  /** Fully prepared AI incident package (title, scores, recs, escalation). */
  intelligence?: Record<string, unknown> | null;
  /** Auto-gathered context snapshots HQ consumes without re-querying. */
  context?: Record<string, unknown> | null;
  /** Nearby support POIs derived at activation. */
  nearby?: Record<string, unknown>[] | null;
  /** Billing state machine (states only — no processing). */
  billing?: Record<string, unknown> | null;
  /** Top-level routing: medical/police vs. mechanical/cargo. */
  category?: 'medical_police_emergency' | 'mechanical_cargo_emergency';
  /** HQ triage priority. */
  priority?: 'critical' | 'high' | 'medium';
  /** Override the initial incident status (e.g. '911_recommended'). */
  statusOverride?: string;
  /** Activation fee charged to open the case. */
  activationFeeUsd?: number;
  /** Payment state for the activation fee (placeholder until real processing). */
  paymentStatus?: string;
  /** Human-friendly emergency reference (VL-EC-000001). */
  emergencyNumber?: string;
  /** Driver phone if known. */
  driverPhone?: string | null;
  /** Structured intake answers from the driver. */
  intake?: Record<string, unknown> | null;
  /** First timeline event label. */
  firstEvent?: string;
};

export type EmergencyTimelineEvent = {
  kind: string;
  label: string;
  detail?: string;
  actor?: 'driver' | 'ai' | 'hq' | 'vendor' | 'system';
  metadata?: Record<string, unknown>;
};

export type EcosystemStatus = 'loading' | 'ready' | 'idle' | 'error';

export type DriverCommandEventKind =
  | 'driver_logged_in'
  | 'route_started'
  | 'route_completed'
  | 'evidence_completed'
  | 'safety_alert'
  | 'weather_alert'
  | 'emergency_activated'
  | 'document_expiring'
  | 'maintenance_due'
  | 'backhaul_matched';

export type DriverCommandEventPayload = {
  kind: DriverCommandEventKind;
  title: string;
  severity?: 'info' | 'attention' | 'critical';
  shipmentId?: string | null;
  metadata?: Record<string, unknown>;
};

type CanonicalLifecycleStatus =
  | 'Load Accepted'
  | 'En Route'
  | 'Pickup'
  | 'In Transit'
  | 'Delivered'
  | 'Completed'
  | 'Delayed';

type LifecyclePatch = {
  status: CanonicalLifecycleStatus;
  currentState: string;
  operationalStatus: string;
  operationalLifecycle: string;
  loadState: string;
  freightStatus: string;
  updatedAt: ReturnType<typeof serverTimestamp>;
  lastUpdatedBy: string;
};

const lifecycleByStatus: Record<CanonicalLifecycleStatus, Omit<LifecyclePatch, 'updatedAt' | 'lastUpdatedBy'>> = {
  'Load Accepted': {
    status: 'Load Accepted',
    currentState: 'accepted',
    operationalStatus: 'accepted',
    operationalLifecycle: 'accepted',
    freightStatus: 'accepted',
    loadState: 'ACCEPTED',
  },
  'En Route': {
    status: 'En Route',
    currentState: 'en_route',
    operationalStatus: 'en_route',
    operationalLifecycle: 'en_route',
    freightStatus: 'en_route',
    loadState: 'EN_ROUTE',
  },
  Pickup: {
    status: 'Pickup',
    currentState: 'pickup',
    operationalStatus: 'pickup',
    operationalLifecycle: 'pickup',
    freightStatus: 'pickup',
    loadState: 'PICKUP',
  },
  'In Transit': {
    status: 'In Transit',
    currentState: 'in_transit',
    operationalStatus: 'in_transit',
    operationalLifecycle: 'in_transit',
    freightStatus: 'in_transit',
    loadState: 'IN_TRANSIT',
  },
  Delivered: {
    status: 'Delivered',
    currentState: 'delivered',
    operationalStatus: 'delivered',
    operationalLifecycle: 'delivered',
    freightStatus: 'delivered',
    loadState: 'DELIVERED',
  },
  Completed: {
    status: 'Completed',
    currentState: 'completed',
    operationalStatus: 'completed',
    operationalLifecycle: 'completed',
    freightStatus: 'completed',
    loadState: 'COMPLETED',
  },
  Delayed: {
    status: 'Delayed',
    currentState: 'delayed',
    operationalStatus: 'delayed',
    operationalLifecycle: 'delayed',
    freightStatus: 'delayed',
    loadState: 'DELAYED',
  },
};

function isCanonicalLifecycleStatus(status: Shipment['status']): status is CanonicalLifecycleStatus {
  return status in lifecycleByStatus;
}

function buildLifecyclePatch(next: CanonicalLifecycleStatus, uid: string): LifecyclePatch {
  return {
    ...lifecycleByStatus[next],
    updatedAt: serverTimestamp(),
    lastUpdatedBy: uid,
  };
}

export const [EcosystemProvider, useEcosystem] = createContextHook(() => {
  const { user, profile, status: authStatus } = useAuth();
  const [driverState, setDriverState] = useState<DriverState | null>(null);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [selectedShipmentId, setSelectedShipmentId] = useState<string | null>(null);
  const [selectionReady, setSelectionReady] = useState(false);
  const selectedShipmentRef = useRef<string | null>(null);
  const pendingSelectionRef = useRef<string | null>(null);
  const openShipmentIdsRef = useRef<string[]>([]);
  const pointerWriteRef = useRef<string | null>(null);
  const [alerts, setAlerts] = useState<EcosystemAlert[]>([]);
  const [aiEvents, setAiEvents] = useState<AiEvent[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceReminder[]>([]);
  const [equipmentTruckProfile, setEquipmentTruckProfile] = useState<TruckProfile | null>(null);
  const [equipmentTrailerProfile, setEquipmentTrailerProfile] = useState<TrailerProfile | null>(null);
  const [driverDocuments, setDriverDocuments] = useState<DriverDocument[]>([]);
  const [messaging, setMessaging] = useState<MessagingState>({ unread: 0 });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [status, setStatus] = useState<EcosystemStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus !== 'authed' || !user) {
      setStatus('idle');
      setDriverState(null);
      setShipments([]);
      setAlerts([]);
      setAiEvents([]);
      setMaintenance([]);
      setEquipmentTruckProfile(null);
      setEquipmentTrailerProfile(null);
      setDriverDocuments([]);
      setMessaging({ unread: 0 });
      setConversations([]);
      return;
    }
    setStatus('loading');
    const db = getFirebaseFirestore();
    const uid = user.uid;
    const companyId = profile?.companyId;
    const unsubs: Unsubscribe[] = [];

    const safeSubscribe = (label: string, fn: () => Unsubscribe) => {
      try {
        unsubs.push(fn());
      } catch (e) {
        console.log(`[ecosystem] ${label} listener failed`, e);
      }
    };

    // drivers/{uid} — live operational presence + HOS + equipment profiles
    safeSubscribe('driverState', () =>
      onSnapshot(
        doc(db, 'drivers', uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Record<string, unknown>;
            setDriverState({ uid, ...(data as Omit<DriverState, 'uid'>) });
            // Extract equipment profiles from the same document (no extra read)
            if (data.truckProfile) setEquipmentTruckProfile(data.truckProfile as TruckProfile);
            else setEquipmentTruckProfile(null);
            if (data.trailerProfile) setEquipmentTrailerProfile(data.trailerProfile as TrailerProfile);
            else setEquipmentTrailerProfile(null);
          } else {
            setDriverState({ uid, companyId, onlineStatus: 'online' });
            setEquipmentTruckProfile(null);
            setEquipmentTrailerProfile(null);
          }
          setStatus('ready');
        },
        (err) => {
          console.log('[ecosystem] driver snapshot error', err);
          setError(err.message);
          setStatus('error');
        },
      ),
    );

    // shipments assigned to this driver.
    // NOTE: we intentionally use ONLY `where('driverId','==',uid)` here — no
    // `orderBy('updatedAt')`. Combining where + orderBy(other field) requires a
    // Firestore composite index (which silently fails the listener if missing) AND
    // drops any shipment doc that lacks an `updatedAt` field — both caused freshly
    // accepted live loads (e.g. VL-10582) to never reach `activeShipment`. We sort
    // client-side instead, mirroring the driverLoads board.
    safeSubscribe('shipments', () =>
      onSnapshot(
        query(
          collection(db, 'shipments'),
          where('driverId', '==', uid),
          limit(50),
        ),
        (snap) => {
          // Spread the doc data first, then force `id` to the Firestore document id.
          // The stored record carries its own `id` field (the canonical load number),
          // which would otherwise shadow the doc id and break matching against
          // drivers/{uid}.currentShipmentId (which is the document id).
          const rows = snap.docs
            .map((d) => normalizeAssignedShipment(d.data(), d.id) as unknown as Shipment)
            // Filter out any production-flagged demo/test/mock shipments so
            // they never appear as active trips or in trip lists.
            .filter((s) => !isProductionFlaggedShipment(s as Record<string, unknown>));
          // Sort by updatedAt desc client-side; docs missing the field sink to the bottom
          // but are still retained so they remain matchable by currentShipmentId.
          rows.sort((a, b) => shipmentSortKey(b) - shipmentSortKey(a));
          // Open assignments stay even when newer completed history would have
          // filled the old 20-doc window. The query itself is still capped at 50.
          setShipments(retainAssignedShipments(rows, 20));
        },
        (err) => {
          console.log('[ecosystem] shipments snapshot error', err);
        },
      ),
    );

    // alerts (driver-scoped + company-scoped fallback)
    safeSubscribe('alerts', () =>
      onSnapshot(
        query(
          collection(db, 'alerts'),
          where('driverId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(10),
        ),
        (snap) => {
          setAlerts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EcosystemAlert, 'id'>) })));
        },
        (err) => {
          console.log('[ecosystem] alerts snapshot error', err);
        },
      ),
    );

    // AI operational events
    safeSubscribe('aiEvents', () =>
      onSnapshot(
        query(
          collection(db, 'aiEvents'),
          where('driverId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(10),
        ),
        (snap) => {
          setAiEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiEvent, 'id'>) })));
        },
        (err) => {
          console.log('[ecosystem] aiEvents snapshot error', err);
        },
      ),
    );

    // maintenance reminders
    safeSubscribe('maintenance', () =>
      onSnapshot(
        query(collection(db, 'maintenance'), where('driverId', '==', uid), limit(25)),
        (snap) => {
          setMaintenance(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceReminder, 'id'>) })));
        },
        (err) => {
          console.log('[ecosystem] maintenance snapshot error', err);
        },
      ),
    );

    // driver documents — one-time fetch for readiness display (no live subscription needed)
    safeSubscribe('driverDocuments', () => {
      const q = query(collection(db, 'drivers', uid, 'documents'), limit(20));
      return onSnapshot(
        q,
        (snap) => {
          const docs = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return { docType: (data.docType as string) ?? d.id, slug: d.id, status: data.status as string | undefined, expiresAtIso: data.expiresAtIso as string | null | undefined, attachment: data.attachment, updatedAt: data.updatedAt, truckMake: data.truckMake as string | undefined, truckModel: data.truckModel as string | undefined, trailerVin: data.trailerVin as string | undefined, trailerPlate: data.trailerPlate as string | undefined } satisfies DriverDocument;
          });
          setDriverDocuments(docs);
        },
        (err) => {
          console.log('[ecosystem] driverDocuments snapshot error', err);
        },
      );
    });

    // messaging unread counter
    safeSubscribe('messaging', () =>
      onSnapshot(
        doc(db, 'messagingState', uid),
        (snap) => {
          if (snap.exists()) setMessaging(snap.data() as MessagingState);
        },
        (err) => {
          console.log('[ecosystem] messaging snapshot error', err);
        },
      ),
    );

    // Separate the three security boundaries; an untyped participant query
    // cannot prove that every possible matching document is readable.
    let conversationClosed = false;
    const buckets = new Map<string, Conversation[]>();
    const publishConversations = () => {
      if (conversationClosed) return;
      const byId = new Map<string, Conversation>();
      for (const rows of buckets.values()) for (const item of rows) byId.set(item.id, item);
      const sorted = [...byId.values()].sort((a, b) =>
        shipmentSortKey({ updatedAt: b.updatedAt } as Shipment) - shipmentSortKey({ updatedAt: a.updatedAt } as Shipment));
      setConversations(sorted.slice(0, 30));
    };
    setConversations([]);
    const watchConversations = (label: string, filters: ReturnType<typeof where>[]) => {
      safeSubscribe(label, () => onSnapshot(
        query(collection(db, 'conversations'), ...filters),
        (snap) => {
          if (conversationClosed) return;
          const rows = snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const type = raw.type as ConversationType | undefined;
            const scope = (raw.scope as Conversation['scope'] | undefined) ?? (type ? TYPE_TO_SCOPE[type] : undefined) ?? 'hq';
            return { ...(raw as Omit<Conversation, 'id' | 'scope'>), id: d.id, scope } as Conversation;
          });
          buckets.set(label, rows);
          publishConversations();
        },
        (err) => {
          if (conversationClosed) return;
          buckets.delete(label);
          publishConversations();
          console.log('[ecosystem] conversations snapshot error', label, err);
        },
      ));
    };
    watchConversations('driverShipperThreads', [
      where('type', '==', 'driver_shipper'), where('participants', 'array-contains', uid),
    ]);
    watchConversations('ownSosThreads', [
      where('type', '==', 'emergency'), where('driverId', '==', uid),
    ]);
    void user.getIdTokenResult().then(({ claims }) => {
      if (conversationClosed) return;
      const { organizationId, tenantId } = driverClaimScope(claims);
      const normal = [
        where('type', 'in', ['dispatch', 'dealer', 'fleet', 'roadside', 'support', 'organization', 'shipment', 'driver', 'vendor', 'shipper']),
        where('participants', 'array-contains', uid),
      ];
      if (organizationId) {
        watchConversations('organizationThreads', [...normal, where('organizationId', '==', organizationId)]);
      } else if (tenantId) {
        for (const tag of ['', tenantId]) {
          watchConversations('legacyThreads:' + tag, [...normal, where('tenantId', '==', tenantId), where('organizationId', '==', tag)]);
        }
      }
    }).catch((err) => console.log('[ecosystem] conversation claim lookup failed', err));

    return () => {
      conversationClosed = true;
      unsubs.forEach((u) => {
        try {
          u();
        } catch {}
      });
    };
  }, [authStatus, user, profile?.companyId]);

  /** Mark driver online/offline — propagates to HQ map. */
  const setPresence = useCallback(
    async (online: boolean) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'drivers', user.uid),
        { onlineStatus: online ? 'online' : 'offline', lastSeenAt: serverTimestamp() },
        { merge: true },
      );
    },
    [user],
  );

  /** Advance a shipment's status — propagates to HQ + dealer portal. */
  const updateShipmentStatus = useCallback(
    async (shipmentId: string, next: Shipment['status']) => {
      if (!user) return;
      if (!isCanonicalLifecycleStatus(next)) {
        throw new Error(`Unsupported shipment lifecycle status: ${next}`);
      }
      const db = getFirebaseFirestore();
      await updateDoc(doc(db, 'shipments', shipmentId), buildLifecyclePatch(next, user.uid));
      // Compatibility pointer only. Never rewrite another shipment's assignment.
      const workingId = selectedShipmentRef.current;
      if (workingId === shipmentId) {
        // The shipment is already saved. A compatibility pointer failure must
        // not report the successful status update as a failed operation.
        await setDoc(
          doc(db, 'drivers', user.uid),
          {
            ...legacyPointer(shipmentId, next),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ).catch((error) => console.log('[ecosystem] legacy pointer sync failed', error));
      }
    },
    [user],
  );

  /** Choose which assigned shipment the driver is working. Does not change any other load. */
  const selectShipment = useCallback(async (shipmentId: string) => {
    if (!user) return;
    pendingSelectionRef.current = shipmentId;
    setSelectedShipmentId(shipmentId);
    selectedShipmentRef.current = shipmentId;
    await AsyncStorage.setItem(SELECTION_STORAGE_PREFIX + user.uid, shipmentId);
  }, [user]);

  /**
   * Persist geocoded pickup/delivery coordinates onto the shipment so the
   * geofence engine (and HQ) use real address coordinates instead of city
   * centroids. Written once per leg, then re-read from the shipment doc.
   */
  const persistShipmentGeo = useCallback(
    async (shipmentId: string, leg: 'pickup' | 'delivery', geo: { lat: number; lng: number }) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      const field = leg === 'pickup' ? 'pickupGeo' : 'deliveryGeo';
      await setDoc(
        doc(db, 'shipments', shipmentId),
        { [field]: geo, [`${field}At`]: serverTimestamp(), updatedAt: serverTimestamp() },
        { merge: true },
      );
    },
    [user],
  );

  /** Mark BOL/POD uploaded — propagates to dealer portal & Fleet. */
  const markAttachmentUploaded = useCallback(
    async (shipmentId: string, kind: 'bol' | 'pod', url?: string) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      const field = kind === 'bol' ? 'bolStatus' : 'podStatus';
      await updateDoc(doc(db, 'shipments', shipmentId), {
        [field]: 'uploaded',
        [`${kind}Url`]: url ?? null,
        updatedAt: serverTimestamp(),
      });
    },
    [user],
  );

  /**
   * Canonical shipment evidence pipeline. Picks an image, runs it through the
   * shared OperationalUpload + attachment intelligence layer, writes the
   * artifact into `shipments/{id}/attachments`, and (when applicable) flips
   * the shipment's bolStatus / podStatus so the dealer portal updates live.
   */
  const uploadShipmentEvidence = useCallback(
    async (
      shipmentId: string,
      slot: 'bol' | 'pod' | 'evidence' | 'pickup' | 'delivery' | 'vin' | 'damage',
    ): Promise<OperationalAttachment | null> => {
      if (!user) return null;
      const asset = await pickOperationalImage();
      if (!asset) return null;
      const attachment = await uploadOperationalAttachment(asset, {
        kind: 'shipment',
        driverId: user.uid,
        shipmentId,
        slot,
      });
      const db = getFirebaseFirestore();
      await addDoc(collection(db, 'shipments', shipmentId, 'attachments'), {
        ...attachment,
        slot,
        uploadedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (slot === 'bol') { patch.bolStatus = 'uploaded'; patch.bolUrl = attachment.url; }
      if (slot === 'pod') { patch.podStatus = 'uploaded'; patch.podUrl = attachment.url; }
      await updateDoc(doc(db, 'shipments', shipmentId), patch);
      return attachment;
    },
    [user],
  );

  /**
   * Inspection evidence pipeline. Writes an `inspections/{id}` doc keyed by
   * driver + checklist item, then appends the attachment record. Fleet
   * compliance dashboards subscribe to `inspections where driverId == uid`.
   */
  const uploadInspectionEvidence = useCallback(
    async (
      inspectionId: string,
      checklist: 'truck' | 'trailer',
      item: string,
      state: 'Safe' | 'Needs Attention' | 'Out Of Service' = 'Needs Attention',
      note?: string,
    ): Promise<OperationalAttachment | null> => {
      if (!user) return null;
      const outcome = await captureOperationalImage({ allowLibraryFallback: false });
      if (outcome.status === 'canceled') return null;
      if (outcome.status === 'denied') throw new Error(outcome.message);
      const attachment = await uploadOperationalAttachment(outcome.asset, {
        kind: 'inspection',
        driverId: user.uid,
        inspectionId,
        checklist,
        item,
      });
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'inspections', inspectionId),
        {
          id: inspectionId,
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          checklist,
          state,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        },
        { merge: true },
      );
      await addDoc(collection(db, 'inspections', inspectionId, 'attachments'), {
        ...attachment,
        item,
        checklist,
        state,
        note: note ?? null,
        uploadedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      // Mirror as an alert if the item flagged a fault, so Fleet lights up.
      if (state !== 'Safe') {
        try {
          await addDoc(collection(db, 'alerts'), {
            driverId: user.uid,
            companyId: profile?.companyId ?? null,
            kind: 'compliance',
            title: `Inspection • ${item}`,
            body: `${checklist === 'truck' ? 'Truck' : 'Trailer'} ${item} flagged ${state}.`,
            severity: state === 'Out Of Service' ? 'critical' : 'attention',
            inspectionId,
            createdAt: serverTimestamp(),
          });
        } catch (e) {
          console.log('[ecosystem] inspection alert fanout failed', e);
        }
      }
      return attachment;
    },
    [user, profile?.companyId],
  );

  /**
   * Create a maintenance record in the existing `maintenance` collection used by
   * the Equipment Intelligence timeline and Fleet maintenance console.
   */
  const saveMaintenanceRecord = useCallback(
    async (input: MaintenanceRecordInput): Promise<string | undefined> => {
      if (!user) return undefined;
      const db = getFirebaseFirestore();
      const ref = await addDoc(collection(db, 'maintenance'), {
        driverId: user.uid,
        companyId: profile?.companyId ?? null,
        equipmentType: input.equipmentType,
        unit: input.unit,
        title: input.title,
        due: input.due,
        dueMileage: input.dueMileage ?? null,
        priority: input.priority ?? 'Normal',
        estimatedCost: input.estimatedCost ?? null,
        notes: input.notes ?? null,
        status: input.status ?? 'Upcoming',
        state: input.state,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(ref, { id: ref.id }, { merge: true });
      return ref.id;
    },
    [user, profile?.companyId],
  );

  /** Update a driver's existing maintenance schedule record in place. */
  const updateMaintenanceRecord = useCallback(
    async (maintenanceId: string, input: MaintenanceRecordInput): Promise<void> => {
      if (!user) throw new Error('Sign in required to update maintenance.');
      const db = getFirebaseFirestore();
      await updateDoc(doc(db, 'maintenance', maintenanceId), {
        equipmentType: input.equipmentType,
        unit: input.unit,
        title: input.title,
        due: input.due,
        dueMileage: input.dueMileage ?? null,
        priority: input.priority ?? 'Normal',
        estimatedCost: input.estimatedCost ?? null,
        notes: input.notes ?? null,
        status: input.status ?? 'Upcoming',
        state: input.state,
        updatedAt: serverTimestamp(),
      });
    },
    [user, profile?.companyId],
  );

  /**
   * Maintenance evidence pipeline. Updates `maintenance/{id}` (creating it if
   * the driver opened the workflow ad-hoc) and appends the attachment so
   * Veloz Fleet's maintenance console reflects driver-captured proof.
   */
  const uploadMaintenanceEvidence = useCallback(
    async (
      maintenanceId: string,
      unit: string,
      title: string,
      state: 'Safe' | 'Needs Attention' | 'Out Of Service' = 'Needs Attention',
    ): Promise<OperationalAttachment | null> => {
      if (!user) return null;
      const asset = await pickOperationalImage();
      if (!asset) return null;
      const attachment = await uploadOperationalAttachment(asset, {
        kind: 'maintenance',
        driverId: user.uid,
        maintenanceId,
        unit,
        title,
      });
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'maintenance', maintenanceId),
        {
          id: maintenanceId,
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          unit,
          title,
          state,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await addDoc(collection(db, 'maintenance', maintenanceId, 'attachments'), {
        ...attachment,
        uploadedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      return attachment;
    },
    [user, profile?.companyId],
  );

  /**
   * Driver document wallet pipeline. Writes into
   * `drivers/{uid}/documents/{docType}` so HQ / Fleet / Loads can read a
   * single canonical record per document type (CDL, insurance, permits, …).
   */
  const uploadDriverDocument = useCallback(
    async (
      docType: string,
      expiresAtIso?: string,
    ): Promise<OperationalAttachment | null> => {
      if (!user) return null;
      const asset = await pickOperationalImage();
      if (!asset) return null;
      const attachment = await uploadOperationalAttachment(asset, {
        kind: 'document',
        driverId: user.uid,
        docType,
      });
      const db = getFirebaseFirestore();
      const slug = docType.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      await setDoc(
        doc(db, 'drivers', user.uid, 'documents', slug),
        {
          docType,
          attachment,
          expiresAtIso: expiresAtIso ?? null,
          status: 'pending',
          updatedAt: serverTimestamp(),
          uploadedBy: user.uid,
        },
        { merge: true },
      );
      return attachment;
    },
    [user],
  );

  /**
   * Save driver document metadata (no file upload) into the same canonical
   * `drivers/{uid}/documents/{docType}` record the wallet reads. Lets the
   * in-app document form persist details without forcing a file picker.
   */
  const saveDriverDocumentMeta = useCallback(
    async (docType: string, meta: Record<string, unknown>): Promise<boolean> => {
      if (!user) return false;
      const db = getFirebaseFirestore();
      const slug = docType.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      await setDoc(
        doc(db, 'drivers', user.uid, 'documents', slug),
        {
          docType,
          ...meta,
          updatedAt: serverTimestamp(),
          uploadedBy: user.uid,
        },
        { merge: true },
      );
      return true;
    },
    [user],
  );

  /**
   * Save the driver's truck analytics profile (specs + fuel mileage baseline)
   * to `drivers/{uid}.truckProfile`. MPG values power live ROI / fuel-cost-per-load
   * analytics. Merge/update only — never overwrites other driver data.
   */
  const saveDriverTruckProfile = useCallback(
    async (truck: Record<string, unknown>): Promise<boolean> => {
      if (!user) return false;
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'drivers', user.uid),
        { truckProfile: { ...truck, updatedAt: serverTimestamp() }, updatedAt: serverTimestamp() },
        { merge: true },
      );
      return true;
    },
    [user],
  );

  /**
   * Load the saved truck profile for the logged-in driver so the wallet form
   * can rehydrate when navigating away and back.
   */
  const loadDriverTruckProfile = useCallback(
    async (): Promise<Record<string, unknown> | null> => {
      if (!user) return null;
      const db = getFirebaseFirestore();
      const snap = await getDoc(doc(db, 'drivers', user.uid));
      if (!snap.exists()) return null;
      const data = snap.data() as { truckProfile?: Record<string, unknown> };
      return data.truckProfile ?? null;
    },
    [user],
  );

  /**
   * Save a driver payout method (ACH, Zelle, Cash App, Direct Deposit) into
   * `drivers/{uid}/payoutMethods/{method}`. Only masked / non-sensitive fields
   * are persisted — full bank/account numbers are never written or returned.
   * Merge/update only, scoped to the logged-in driver.
   */
  const saveDriverPayoutMethod = useCallback(
    async (method: string, meta: Record<string, unknown>): Promise<boolean> => {
      if (!user) return false;
      const db = getFirebaseFirestore();
      const slug = method.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      await setDoc(
        doc(db, 'drivers', user.uid, 'payoutMethods', slug),
        {
          method,
          ...meta,
          updatedAt: serverTimestamp(),
          uploadedBy: user.uid,
        },
        { merge: true },
      );
      return true;
    },
    [user],
  );

  /**
   * Load all saved payout methods for the logged-in driver so the Wallet can
   * rehydrate masked summaries when navigating away and back.
   */
  const loadDriverPayoutMethods = useCallback(
    async (): Promise<Record<string, Record<string, unknown>>> => {
      if (!user) return {};
      const db = getFirebaseFirestore();
      const snap = await getDocs(collection(db, 'drivers', user.uid, 'payoutMethods'));
      const out: Record<string, Record<string, unknown>> = {};
      snap.forEach((d) => {
        out[d.id] = d.data() as Record<string, unknown>;
      });
      return out;
    },
    [user],
  );

  /**
   * Mark one saved payout method as the driver's default for future settlements.
   * Persists the slug key on the driver doc so it survives app restarts.
   * All other methods implicitly lose default status — there can be only one.
   */
  const saveDriverDefaultPayout = useCallback(
    async (methodKey: string | null): Promise<boolean> => {
      if (!user) return false;
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'drivers', user.uid),
        { defaultPayoutMethod: methodKey, updatedAt: serverTimestamp() },
        { merge: true },
      );
      return true;
    },
    [user],
  );

  /**
   * Load the driver's currently selected default payout method slug.
   * Returns null when no default has been chosen.
   */
  const loadDriverDefaultPayout = useCallback(
    async (): Promise<string | null> => {
      if (!user) return null;
      const db = getFirebaseFirestore();
      const snap = await getDoc(doc(db, 'drivers', user.uid));
      if (!snap.exists()) return null;
      const data = snap.data() as { defaultPayoutMethod?: string | null };
      return data.defaultPayoutMethod ?? null;
    },
    [user],
  );

  /**
   * Trigger SOS — creates an emergencyRequests doc, links it to the active shipment,
   * fans out an operational alert, and primes an HQ coordination conversation.
   * Propagates instantly to VelozHQ + Fleet.
   */
  const triggerSOS = useCallback(
    async (payload: SosPayload): Promise<string | undefined> => {
      if (!user) return undefined;
      const db = getFirebaseFirestore();
      const activationFeeUsd = payload.activationFeeUsd ?? 100;
      // SOS must remain available even if tenant provisioning is incomplete.
      const claims = await user.getIdTokenResult().then((result) => result.claims).catch(() => ({}));
      const originScope = driverClaimScope(claims);
      // Use a Firestore auto-generated document ID so the canonical
      // emergencyRequests ID is a real Firestore doc ID — not a
      // client-composite string. This ensures the conversation ID
      // `emergency-${docId}` matches what HQ / Veloz Messaging expects.
      const ref = await addDoc(collection(db, 'emergencyRequests'), {
        emergencyNumber: payload.emergencyNumber ?? null,
        source: 'driver_app',
        category: payload.category ?? 'mechanical_cargo_emergency',
        priority: payload.priority ?? 'critical',
        // Canonical identity fields required by the shared veloz-os backend.
        driverUid: user.uid,
        createdBy: user.uid,
        driverId: user.uid,
        driverPhone: payload.driverPhone ?? null,
        ...originScope,
        shipmentId: payload.shipmentId ?? null,
        affectedShipmentIds: payload.affectedShipmentIds?.length
          ? payload.affectedShipmentIds
          : openShipmentIdsRef.current.length
            ? openShipmentIdsRef.current
            : payload.shipmentId ? [payload.shipmentId] : [],
        loadNumber: payload.loadNumber ?? payload.shipmentId ?? null,
        issueType: payload.issueType,
        emergencyTypeId: payload.emergencyTypeId ?? null,
        severity: payload.severity,
        safe: payload.safe ?? null,
        loaded: payload.loaded,
        notes: payload.notes ?? null,
        intake: payload.intake ?? null,
        gps: payload.gps ?? null,
        incidentOrigin: payload.incidentOrigin ?? null,
        speedMph: payload.speedMph ?? null,
        heading: payload.heading ?? null,
        routePhase: payload.routePhase ?? null,
        intelligence: payload.intelligence ?? null,
        context: payload.context ?? null,
        nearby: payload.nearby ?? null,
        billing: payload.billing ?? { activationFeeUsd, activationState: 'pending', currency: 'USD' },
        attachments: [],
        feeUsd: activationFeeUsd,
        activationFeeAmount: activationFeeUsd,
        activationFeeCurrency: 'USD',
        paymentStatus: payload.paymentStatus ?? 'authorization_pending',
        status: payload.statusOverride ?? 'open',
        resolutionProgress: 0,
        vendor: null,
        escalation: 'ai-intake',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const id = ref.id;
      const conversationId = `emergency-${id}`;
      // Patch the document with its canonical id, incidentId, and
      // conversationId so HQ, Messaging, and Fleet can reference the
      // real Firestore document ID.
      await updateDoc(ref, { id, incidentId: id, conversationId });
      // Seed the chain-of-custody incident timeline.
      try {
        await addDoc(collection(db, 'emergencyRequests', id, 'timeline'), {
          kind: 'sos_activated',
          label: payload.firstEvent ?? 'Emergency Command activated from driver app',
          detail: `${payload.issueType} • ${payload.priority ?? payload.severity}`,
          actor: 'driver',
          createdAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'emergencyRequests', id, 'timeline'), {
          kind: 'ai_intake',
          label: 'AI incident prepared',
          detail: 'Context, scores, and vendor recommendations generated.',
          actor: 'ai',
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[ecosystem] timeline create failed', e);
      }
      // Event Center fanout for HQ / Risk / Fleet / Emergency Command.
      try {
        await addDoc(collection(db, 'eventCenter'), {
          kind: 'emergency_activated',
          title: `Emergency • ${payload.issueType}`,
          severity: payload.severity === 'critical' ? 'critical' : 'attention',
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          shipmentId: payload.shipmentId ?? null,
          sosId: id,
          source: 'driver-emergency-command',
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[ecosystem] emergency event fanout failed', e);
      }
      // Fan out an ecosystem alert so HQ/Fleet dashboards light up.
      try {
        await addDoc(collection(db, 'alerts'), {
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          kind: 'emergency',
          title: `SOS • ${payload.issueType}`,
          body: `Severity ${payload.severity} • ${payload.loaded ? 'loaded' : 'unloaded'}`,
          severity: payload.severity === 'critical' ? 'critical' : 'attention',
          sosId: id,
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[ecosystem] alert fanout failed', e);
      }
      // Mark driver state with the active SOS so HQ map shows live status.
      try {
        await setDoc(
          doc(db, 'drivers', user.uid),
          { activeSosId: id, lastSeenAt: serverTimestamp() },
          { merge: true },
        );
      } catch (e) {
        console.log('[ecosystem] driver SOS flag failed', e);
      }
      // Open the canonical Emergency Ops coordination conversation linked to
      // this SOS. Uses the deterministic id `emergency-${id}` so it is the SAME
      // doc `ensureEmergencyConversation` later upserts — no duplicate SOS
      // threads are ever created. Scope is `emergency` (the platform canonical
      // type), never `roadside`.
      try {
        await setDoc(doc(db, 'conversations', `emergency-${id}`), {
          ...emergencyConversationOrigin(id, user.uid, { ...originScope, driverId: user.uid }),
          title: 'Emergency Ops',
          participants: [user.uid, 'emergency-ops'],
          scope: 'emergency',
          type: 'emergency' as ConversationType,
          shipmentId: payload.shipmentId ?? null,
          sosId: id,
          lastMessage: `SOS opened: ${payload.issueType}`,
          lastSenderId: user.uid,
          unread: 0,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        }, { merge: true });
      } catch (e) {
        console.log('[ecosystem] sos conversation create failed', e);
      }
      return id;
    },
    [user, profile?.companyId],
  );

  /** Append a chain-of-custody event to an open incident's timeline. */
  const addEmergencyTimelineEvent = useCallback(
    async (sosId: string, event: EmergencyTimelineEvent): Promise<void> => {
      if (!user) return;
      const db = getFirebaseFirestore();
      try {
        await addDoc(collection(db, 'emergencyRequests', sosId, 'timeline'), {
          kind: event.kind,
          label: event.label,
          detail: event.detail ?? null,
          actor: event.actor ?? 'driver',
          metadata: event.metadata ?? null,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'emergencyRequests', sosId), { updatedAt: serverTimestamp() });
      } catch (e) {
        console.log('[ecosystem] timeline append failed', e);
      }
    },
    [user],
  );

  /** Attach evidence to an open SOS — propagates to HQ emergency desk. */
  const attachSosEvidence = useCallback(
    async (sosId: string, attachment: OperationalAttachment) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      await addDoc(collection(db, 'emergencyRequests', sosId, 'attachments'), {
        ...attachment,
        uploadedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'emergencyRequests', sosId), { updatedAt: serverTimestamp() });
    },
    [user],
  );

  /** Transfer SOS to live agent — flips escalation flag HQ listens on. */
  const escalateSosToLiveAgent = useCallback(
    async (sosId: string) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      await updateDoc(doc(db, 'emergencyRequests', sosId), {
        escalation: 'live-agent',
        escalatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    },
    [user],
  );

  /**
   * Send a chat message in a conversation; propagates across the ecosystem.
   * Returns the persisted message id so callers (e.g. optimistic queues)
   * can reconcile pending bubbles with the snapshot. We deliberately do NOT
   * bump the conversation `unread` counter on send — peer-side unread is
   * derived from `lastSenderId !== uid && updatedAt > lastSeen` so the
   * sender never sees their own message as unread.
   */
  const sendMessage = useCallback(
    async (
      conversationId: string,
      body: string,
      attachment?: OperationalAttachment | null,
      options?: { clientMessageId?: string; deliveryCollection?: MessageCollection },
    ): Promise<string | undefined> => {
      if (!user) return undefined;
      const db = getFirebaseFirestore();
      const conversationRef = doc(db, 'conversations', conversationId);
      const parentSnap = await getDoc(conversationRef);
      const parent = parentSnap.exists() ? parentSnap.data() as Record<string, unknown> : {};
      const kind = threadKind(conversationId, parent);
      const hinted = resolveLoadIdentity(conversationId, parent, undefined);
      const shipment = hinted.shipmentId
        ? shipments.find((row) => row.id === hinted.shipmentId || (row.loadNumber != null && String(row.loadNumber) === hinted.shipmentId))
        : undefined;
      const clientMessageId = options?.clientMessageId
        ?? `${user.uid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const writes = planDriverMessageWrites({
        kind,
        conversationId,
        parent,
        driverUid: user.uid,
        senderName: profile?.displayName ?? user.displayName ?? 'Driver',
        body,
        attachment: attachment ?? null,
        companyId: profile?.companyId,
        clientMessageId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        shipment: shipment as Record<string, unknown> | undefined,
        deliveryCollection: options?.deliveryCollection,
      });
      // Shipper delivery is the one top-level messages write Shipper Center
      // reads. A nested write is not success, and a denial must not continue
      // there. Emergency and dispatch stay a single addDoc. A shipper retry
      // reuses write.documentId.
      const delivery = kind === 'shipper' ? 'messages' : (writes[0]?.collection ?? 'messages');
      const completed: MessageWriteResult[] = [];
      let lastError: unknown;
      for (;;) {
        const write = nextMessageWrite(kind, writes, completed);
        if (!write) break;
        const shipmentLabel = typeof write.payload.shipmentId === 'string' ? write.payload.shipmentId : 'none';
        const loadLabel = typeof write.payload.loadId === 'string' ? write.payload.loadId : 'none';
        try {
          const target = write.collection === 'messages'
            ? collection(db, 'messages')
            : collection(db, 'conversations', conversationId, 'messages');
          const id = write.documentId
            ? doc(target, write.documentId).id
            : undefined;
          if (write.documentId) {
            const stable = doc(target, write.documentId);
            await setDoc(stable, write.payload);
            completed.push({ collection: write.collection, ok: true, id: stable.id });
          } else {
            const added = await addDoc(target, write.payload);
            completed.push({ collection: write.collection, ok: true, id: added.id });
          }
          console.log('[ecosystem] message write ok', write.collection, conversationId, shipmentLabel, loadLabel, id ?? completed[completed.length - 1]?.id);
        } catch (e) {
          lastError = e;
          const code = firebaseWriteCode(e);
          completed.push({ collection: write.collection, ok: false, code });
          console.log('[ecosystem] message write failed', write.collection, conversationId, shipmentLabel, loadLabel, code);
          if (kind !== 'shipper') throw e;
        }
      }
      const persistedId = acknowledgedMessageId(kind, completed, delivery);
      if (!persistedId) {
        throw lastError instanceof Error ? lastError : new Error('Message was not saved');
      }
      const ref = { id: persistedId };

      // The message is already stored. A denied preview update must not mark
      // the send failed, or the bubble stays on "Failed · Tap to retry".
      try {
        await setDoc(
          conversationRef,
          {
            lastMessage: attachment ? '[attachment]' : body.trim().slice(0, 140),
            lastSenderId: user.uid,
            lastMessagePreview: attachment ? '[attachment]' : body.trim().slice(0, 120),
            lastMessageAt: serverTimestamp(),
            lastMessageSender: profile?.displayName ?? user.displayName ?? 'Driver',
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch (e) {
        console.log('[ecosystem] conversation preview update failed', e);
      }
      return ref.id;
    },
    [user, profile?.companyId, profile?.displayName, shipments],
  );

  /**
   * Idempotent upsert of a shipment-linked conversation. Used by load
   * acceptance, "Message Dealer" / "Message HQ" CTAs, and the timeline so
   * every operational surface can deep-link into the same canonical thread.
   * ID is deterministic per (scope, shipment) so repeat calls reuse the doc.
   */
  const ensureShipmentConversation = useCallback(
    async (
      shipmentId: string,
      scope: Conversation['scope'],
      opts?: { title?: string; peerId?: string; lastMessage?: string; ownerLabel?: string },
    ): Promise<string | undefined> => {
      if (!user) return undefined;
      const db = getFirebaseFirestore();
      const id = scope === 'shipper'
        ? `driver_shipper-${shipmentId}`
        : `${scope}-${shipmentId}`;
      const canonicalType: ConversationType =
        scope === 'shipper' ? 'driver_shipper' :
        scope === 'dispatch' || scope === 'hq' ? 'dispatch' :
        scope === 'dealer' ? 'dealer' :
        scope === 'fleet' ? 'fleet' :
        scope === 'roadside' ? 'roadside' :
        scope === 'support' ? 'support' :
        scope === 'organization' ? 'organization' :
        scope === 'emergency' ? 'emergency' : 'dispatch';
      const peerId = opts?.peerId ?? (scope === 'shipper' ? `shipper-${shipmentId}` : scope === 'dealer' ? `dealer-${shipmentId}` : scope === 'dispatch' || scope === 'hq' ? 'hq-dispatch' : scope === 'fleet' ? 'fleet-ops' : scope === 'support' ? 'veloz-support' : scope === 'organization' ? 'org-channel' : 'roadside-desk');
      const existing = conversations.find((c) => c.id === id);
      if (scope === 'shipper') {
        // The acceptance backend creates this exact private thread. Never
        // reorder its immutable party array or replace a real UID with a placeholder.
        try {
          const current = await getDoc(doc(db, 'conversations', id));
          if (current.exists()) return id;
        } catch { /* A missing thread can be denied by the get rule. */ }
        try {
          const shipment = await getDoc(doc(db, 'shipments', shipmentId));
          const data = shipment.data();
          const creator = data?.createdBy;
          if (!shipment.exists() || typeof creator !== 'string' || !creator || creator === user.uid || data?.driverId !== user.uid) return undefined;
          await setDoc(doc(db, 'conversations', id), {
            id, type: 'driver_shipper', scope: 'shipper', shipmentId,
            driverId: user.uid, createdBy: creator, participants: [creator, user.uid],
            title: opts?.title ?? 'Shipper • ' + shipmentId, status: 'active',
            updatedAt: serverTimestamp(), createdAt: serverTimestamp(),
          }, { merge: true });
          return id;
        } catch (e) {
          console.log('[ecosystem] canonical shipment conversation unavailable', e);
          return undefined;
        }
      }
      let existingParticipants: unknown = existing?.participants;
      let existingHeader = !!existing;
      try {
        const snap = await getDoc(doc(db, 'conversations', id));
        if (snap.exists()) {
          existingHeader = true;
          const stored = (snap.data() as { participants?: unknown }).participants;
          if (stored != null) existingParticipants = stored;
        }
      } catch (e) {
        console.log('[ecosystem] conversation participants read failed', e);
      }
      const participants = mergeConversationParticipants(existingParticipants, user.uid, peerId);
      const claimScope = existingHeader ? {} : driverClaimScope((await user.getIdTokenResult()).claims);
      const title = opts?.title ?? existing?.title ?? (scope === 'dealer' ? `Dealer • ${shipmentId}` : scope === 'dispatch' || scope === 'hq' ? `Dispatch • ${shipmentId}` : scope === 'fleet' ? `Fleet Ops • ${shipmentId}` : scope === 'support' ? `Support • ${shipmentId}` : scope === 'organization' ? `Organization • ${shipmentId}` : `Roadside • ${shipmentId}`);
      try {
        await setDoc(
          doc(db, 'conversations', id),
          {
            title,
            participants,
            scope,
            ...claimScope,
            type: canonicalType,
            shipmentId,
            ...(opts?.ownerLabel ? { ownerLabel: opts.ownerLabel } : {}),
            ...(opts?.lastMessage ? { lastMessage: opts.lastMessage, lastSenderId: user.uid } : {}),
            updatedAt: serverTimestamp(),
            ...(existing ? {} : { createdAt: serverTimestamp() }),
          },
          { merge: true },
        );
      } catch (e) {
        console.log('[ecosystem] ensureShipmentConversation failed', e);
      }
      return id;
    },
    [user, conversations],
  );

  /**
   * Idempotent upsert of an Emergency Ops conversation keyed to the active
   * SOS case. The deterministic id `emergency-${sosId}` guarantees a single
   * canonical thread per case — repeat calls reuse the same doc, so no
   * duplicate Emergency conversations can be created. Branded "Emergency Ops"
   * (never HQ) so the conversation header/title/badge stay on-brand.
   */
  const ensureEmergencyConversation = useCallback(
    async (sosId: string): Promise<string | undefined> => {
      if (!user || !sosId) return undefined;
      const db = getFirebaseFirestore();
      const id = `emergency-${sosId}`;
      try {
        const incidentSnap = await getDoc(doc(db, 'emergencyRequests', sosId));
        if (!incidentSnap.exists()) return undefined;
        const incident = incidentSnap.data() as Record<string, unknown>;
        const origin = emergencyConversationOrigin(sosId, user.uid, incident);
        if (typeof incident.conversationId === 'string' && incident.conversationId !== id) {
          throw new Error('Existing SOS uses a noncanonical thread; HQ reconciliation required');
        }
        try {
          const current = await getDoc(doc(db, 'conversations', id));
          if (current.exists()) return id;
        } catch { /* Missing parent may be denied; the create rule is authoritative. */ }
        await setDoc(doc(db, 'conversations', id), {
          ...origin,
          title: 'Emergency Ops',
          participants: [user.uid, 'emergency-ops'],
          scope: 'emergency',
          type: 'emergency' as ConversationType,
          sosId,
          shipmentId: incident.shipmentId ?? null,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        }, { merge: true });
      } catch (e) {
        console.log('[ecosystem] ensureEmergencyConversation failed', e);
        return undefined;
      }
      return id;
    },
    [user, conversations],
  );

  /** Mark a conversation as read for the current driver. */
  const markConversationRead = useCallback(
    async (conversationId: string) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      await setDoc(
        doc(db, 'conversations', conversationId),
        { unread: 0 },
        { merge: true },
      );
      await setDoc(
        doc(db, 'messagingState', user.uid),
        { unread: 0, lastSnippet: '' },
        { merge: true },
      );
    },
    [user],
  );

  /**
   * Shared OperationalUpload entry point. Picks an image, uploads to Storage,
   * runs attachment intelligence, and returns the enriched attachment record.
   */
  const pickAndUploadAttachment = useCallback(
    async (context: AttachmentContext): Promise<OperationalAttachment | null> => {
      const asset = await pickOperationalImage();
      if (!asset) return null;
      return uploadOperationalAttachment(asset, context);
    },
    [],
  );

  /** Acknowledge an AI recommendation — closes the loop with HQ. */
  const acknowledgeAiEvent = useCallback(
    async (eventId: string, accepted: boolean) => {
      if (!user) return;
      const db = getFirebaseFirestore();
      await updateDoc(doc(db, 'aiEvents', eventId), {
        acknowledgedAt: serverTimestamp(),
        accepted,
        acknowledgedBy: user.uid,
      });
    },
    [user],
  );

  /**
   * Event Center integration point for the Driver Command Center. Writes a
   * compact operational event that HQ, Fleet, Risk, Emergency, and AI Dispatch
   * can subscribe to without creating a parallel activity system.
   */
  const logDriverCommandEvent = useCallback(
    async (payload: DriverCommandEventPayload): Promise<void> => {
      if (!user) return;
      try {
        const db = getFirebaseFirestore();
        await addDoc(collection(db, 'eventCenter'), {
          ...payload,
          driverId: user.uid,
          companyId: profile?.companyId ?? null,
          severity: payload.severity ?? 'info',
          source: 'driver-command-center',
          createdAt: serverTimestamp(),
        });
      } catch (e) {
        console.log('[ecosystem] command event fanout failed', e);
      }
    },
    [user, profile?.companyId],
  );

  const openShipments = useMemo(
    () => openAssignments(shipments, user?.uid ?? ''),
    [shipments, user?.uid],
  );

  const activeShipment = useMemo<Shipment | null>(() => {
    const preferred = selectionReady
      ? selectedShipmentId ?? driverState?.currentShipmentId ?? null
      : driverState?.currentShipmentId ?? null;
    return selectAssignment(openShipments, preferred);
  }, [openShipments, selectionReady, selectedShipmentId, driverState?.currentShipmentId]);

  useEffect(() => {
    selectedShipmentRef.current = activeShipment?.id ?? null;
    openShipmentIdsRef.current = openShipments.map((row) => row.id);
  }, [activeShipment?.id, openShipments]);

  useEffect(() => {
    if (!user) {
      pendingSelectionRef.current = null;
      setSelectionReady(false);
      setSelectedShipmentId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(SELECTION_STORAGE_PREFIX + user.uid);
        if (!cancelled) setSelectedShipmentId(raw && raw.length > 0 ? raw : null);
      } catch (e) {
        console.log('[ecosystem] selection hydrate failed', e);
        if (!cancelled) setSelectedShipmentId(null);
      } finally {
        if (!cancelled) setSelectionReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Keep the legacy pointer aimed at the shipment the driver is working.
  // Switching, completing, or accepting another load must not rewrite the
  // other shipment documents. A blocked or missing pointer is retargeted,
  // not used to hide the remaining assignments.
  useEffect(() => {
    if (!user || !selectionReady || shipments.length === 0) return;
    if (pendingSelectionRef.current) {
      if (!openShipments.some((row) => row.id === pendingSelectionRef.current)) return;
      pendingSelectionRef.current = null;
    }
    const preferred = selectedShipmentId ?? driverState?.currentShipmentId ?? null;
    const next = selectAssignment(openShipments, preferred);
    const nextId = next?.id ?? null;
    if (nextId !== selectedShipmentId) {
      setSelectedShipmentId(nextId);
      AsyncStorage.setItem(SELECTION_STORAGE_PREFIX + user.uid, nextId ?? '').catch(() => {});
    }
    const pointer = driverState?.currentShipmentId ?? null;
    if (nextId === pointer) return;
    const signature = `${nextId ?? 'none'}:${next?.status ?? 'none'}`;
    if (pointerWriteRef.current === signature) return;
    pointerWriteRef.current = signature;
    const db = getFirebaseFirestore();
    // Pointer only. Duty mode belongs to the duty strip and must not be rewritten here.
    const patch = { ...legacyPointer(next?.id ?? null, next?.status ?? null), updatedAt: serverTimestamp() };
    setDoc(doc(db, 'drivers', user.uid), patch, { merge: true }).catch((e) => {
      pointerWriteRef.current = null;
      console.log('[ecosystem] legacy pointer sync failed', e);
    });
  }, [user, selectionReady, shipments, openShipments, selectedShipmentId, driverState?.currentShipmentId]);

  return useMemo(
    () => ({
      status,
      error,
      driverState,
      shipments,
      openShipments,
      activeShipment,
      selectShipment,
      alerts,
      aiEvents,
      maintenance,
      equipmentTruckProfile,
      equipmentTrailerProfile,
      driverDocuments,
      messaging,
      conversations,
      setPresence,
      updateShipmentStatus,
      persistShipmentGeo,
      markAttachmentUploaded,
      triggerSOS,
      attachSosEvidence,
      addEmergencyTimelineEvent,
      escalateSosToLiveAgent,
      acknowledgeAiEvent,
      sendMessage,
      ensureShipmentConversation,
      ensureEmergencyConversation,
      markConversationRead,
      pickAndUploadAttachment,
      uploadShipmentEvidence,
      uploadInspectionEvidence,
      uploadMaintenanceEvidence,
      saveMaintenanceRecord,
      updateMaintenanceRecord,
      uploadDriverDocument,
      saveDriverDocumentMeta,
      saveDriverTruckProfile,
      loadDriverTruckProfile,
      saveDriverPayoutMethod,
      loadDriverPayoutMethods,
      saveDriverDefaultPayout,
      loadDriverDefaultPayout,
      logDriverCommandEvent,
    }),
    [status, error, driverState, shipments, openShipments, activeShipment, selectShipment, alerts, aiEvents, maintenance, equipmentTruckProfile, equipmentTrailerProfile, driverDocuments, messaging, conversations, setPresence, updateShipmentStatus, persistShipmentGeo, markAttachmentUploaded, triggerSOS, attachSosEvidence, addEmergencyTimelineEvent, escalateSosToLiveAgent, acknowledgeAiEvent, sendMessage, ensureShipmentConversation, ensureEmergencyConversation, markConversationRead, pickAndUploadAttachment, uploadShipmentEvidence, uploadInspectionEvidence, uploadMaintenanceEvidence, saveMaintenanceRecord, uploadDriverDocument, saveDriverDocumentMeta, saveDriverTruckProfile, loadDriverTruckProfile, updateMaintenanceRecord, saveDriverPayoutMethod, loadDriverPayoutMethods, saveDriverDefaultPayout, loadDriverDefaultPayout, logDriverCommandEvent],
  );
});
