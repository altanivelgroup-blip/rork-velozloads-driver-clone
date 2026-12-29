import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/services/firebase';

/**
 * VelozLoads Driver — GPS Phase 2: geofence lifecycle event pipeline.
 *
 * Records pickup/delivery geofence lifecycle events (approaching / arrived /
 * departed) so HQ Command Center, Fleet Operations, Communications Center,
 * Vehicle Evidence, and Emergency Command get live arrival visibility — without
 * ever advancing shipment status (evidence remains the gatekeeper).
 *
 * Resilience guarantees:
 *  - Deduplication: each event has a stable `{shipmentId}:{type}` key persisted
 *    to AsyncStorage so the same geofence transition never fires twice, even
 *    across app restarts.
 *  - Offline queue: if the Firestore write fails (no signal), the event is
 *    queued and flushed when connectivity returns.
 *
 * Events fan out to two HQ-consumable collections:
 *   routeEvents  — route intelligence / lifecycle timeline
 *   eventCenter  — Driver Command Center event stream (HQ, Fleet, Risk, etc.)
 */

const QUEUE_KEY = 'velozloads.geofence.queue.v1';
const EMITTED_KEY = 'velozloads.geofence.emitted.v1';

export type GeofenceEventType =
  | 'approaching_pickup'
  | 'arrived_pickup'
  | 'departed_pickup'
  | 'approaching_delivery'
  | 'arrived_delivery'
  | 'departed_delivery';

export const GEOFENCE_LABEL: Record<GeofenceEventType, string> = {
  approaching_pickup: 'Approaching Pickup',
  arrived_pickup: 'Arrived at Pickup',
  departed_pickup: 'Departed Pickup',
  approaching_delivery: 'Approaching Delivery',
  arrived_delivery: 'Arrived at Delivery',
  departed_delivery: 'Departed Delivery',
};

export type GeofenceEvent = {
  /** Stable dedup key: `${shipmentId}:${type}`. */
  key: string;
  type: GeofenceEventType;
  driverId: string;
  shipmentId: string;
  companyId?: string | null;
  label: string;
  gps?: { lat: number; lng: number } | null;
  speedMph?: number | null;
  heading?: number | null;
  remainingMiles?: number | null;
  etaMinutes?: number | null;
  /** Device-side event timestamp (epoch ms). */
  createdAtMs: number;
};

/* ---------- dedup frontier ---------- */

async function readEmitted(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(EMITTED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch (e) {
    console.log('[geofenceEvents] readEmitted failed', e);
  }
  return new Set();
}

export async function hasEmittedGeofence(key: string): Promise<boolean> {
  const set = await readEmitted();
  return set.has(key);
}

async function markEmitted(key: string): Promise<void> {
  try {
    const set = await readEmitted();
    set.add(key);
    await AsyncStorage.setItem(EMITTED_KEY, JSON.stringify(Array.from(set)));
  } catch (e) {
    console.log('[geofenceEvents] markEmitted failed', e);
  }
}

/* ---------- offline queue ---------- */

async function readQueue(): Promise<GeofenceEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed as GeofenceEvent[];
  } catch (e) {
    console.log('[geofenceEvents] readQueue failed', e);
  }
  return [];
}

async function writeQueue(events: GeofenceEvent[]): Promise<void> {
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(events));
  } catch (e) {
    console.log('[geofenceEvents] writeQueue failed', e);
  }
}

async function enqueue(event: GeofenceEvent): Promise<void> {
  const queue = await readQueue();
  if (queue.some((e) => e.key === event.key)) return;
  queue.push(event);
  await writeQueue(queue);
}

/* ---------- firestore fan-out ---------- */

async function writeEvent(event: GeofenceEvent): Promise<void> {
  const db = getFirebaseFirestore();
  const base = {
    geofenceKey: event.key,
    type: event.type,
    phase: event.type,
    label: event.label,
    driverId: event.driverId,
    shipmentId: event.shipmentId,
    companyId: event.companyId ?? null,
    gps: event.gps ?? null,
    speedMph: event.speedMph ?? null,
    heading: event.heading ?? null,
    remainingMiles: event.remainingMiles ?? null,
    etaMinutes: event.etaMinutes ?? null,
    deviceTimestamp: event.createdAtMs,
    source: 'driver-geofence',
    createdAt: serverTimestamp(),
  };
  // Route intelligence / lifecycle timeline.
  await addDoc(collection(db, 'routeEvents'), base);
  // Driver Command Center event stream (HQ, Fleet, Risk, Emergency, Comms).
  await addDoc(collection(db, 'eventCenter'), {
    ...base,
    kind: 'geofence',
    title: event.label,
    severity: 'info',
  });
}

let flushing = false;

/** Retry any queued geofence events. Safe to call repeatedly. */
export async function flushGeofenceQueue(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const queue = await readQueue();
    if (!queue.length) return;
    const remaining: GeofenceEvent[] = [];
    for (const event of queue) {
      try {
        await writeEvent(event);
      } catch (e) {
        console.log('[geofenceEvents] flush write failed, retaining', e);
        remaining.push(event);
      }
    }
    await writeQueue(remaining);
  } finally {
    flushing = false;
  }
}

/**
 * Record a geofence event exactly once. Deduplicates against the persistent
 * frontier, writes to Firestore, and falls back to the offline queue on
 * failure. Opportunistically flushes any backlog afterward.
 */
export async function recordGeofenceEvent(event: GeofenceEvent): Promise<boolean> {
  if (await hasEmittedGeofence(event.key)) return false;
  // Mark emitted up front so duplicate transitions never double-fire.
  await markEmitted(event.key);
  try {
    await writeEvent(event);
  } catch (e) {
    console.log('[geofenceEvents] write failed, queueing for retry', e);
    await enqueue(event);
  }
  flushGeofenceQueue().catch(() => {});
  return true;
}
