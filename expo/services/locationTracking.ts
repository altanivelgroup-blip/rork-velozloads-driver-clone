import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { buildLocationWrites } from '@/services/assignmentBoard';
import { getFirebaseFirestore } from '@/services/firebase';

/**
 * VelozLoads Driver — GPS Phase 1: background tracking foundation.
 *
 * Centralizes the production tracking pipeline so foreground watching, locked
 * screen / backgrounded delivery via Expo TaskManager, and Firestore
 * persistence all flow through a single code path. The headless background task
 * cannot touch React state, so the driver/shipment context it needs is mirrored
 * to AsyncStorage and re-hydrated on each location batch.
 *
 * Persistence is intentionally split into two writes per sample:
 *  - `drivers/{uid}` current GPS snapshot (HQ / Emergency / Fleet subscribe here)
 *  - `drivers/{uid}/locationHistory/*` immutable movement trail (never overwritten)
 */

export const LOCATION_TASK_NAME = 'velozloads-driver-location';
const CTX_KEY = 'velozloads.tracking.ctx.v1';

const MPS_TO_MPH = 2.2369362921;

export type TrackingContext = {
  driverId: string;
  /** Compatibility id for the shipment the driver is currently working. Not the location owner. */
  shipmentId: string | null;
  /** Every open assignment. Location keeps reporting even when this list is viewed on another screen. */
  activeShipmentIds?: string[];
  routePhase: string | null;
};

export type LocationSample = {
  lat: number;
  lng: number;
  /** Raw speed in metres/second as reported by the OS (-1 / null when unknown). */
  speedMps: number | null;
  /** Compass heading in degrees (0-360), null when unknown. */
  heading: number | null;
  /** Horizontal accuracy in metres. */
  accuracy: number | null;
  altitude: number | null;
  /** Device fix timestamp (epoch ms). */
  timestamp: number;
};

function normalize(value: number | null | undefined): number | null {
  if (value == null || Number.isNaN(value) || value < 0) return null;
  return value;
}

/** Convert an Expo location object into our normalized sample shape. */
export function toSample(loc: Location.LocationObject): LocationSample {
  return {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    speedMps: normalize(loc.coords.speed),
    heading: normalize(loc.coords.heading),
    accuracy: normalize(loc.coords.accuracy),
    altitude: loc.coords.altitude ?? null,
    timestamp: loc.timestamp ?? Date.now(),
  };
}

/** Persist the active driver/shipment context for the headless task to read. */
export async function setTrackingContext(ctx: TrackingContext): Promise<void> {
  try {
    await AsyncStorage.setItem(CTX_KEY, JSON.stringify(ctx));
  } catch (e) {
    console.log('[locationTracking] setTrackingContext failed', e);
  }
}

export async function readTrackingContext(): Promise<TrackingContext | null> {
  try {
    const raw = await AsyncStorage.getItem(CTX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TrackingContext;
    if (!parsed?.driverId) return null;
    return {
      driverId: parsed.driverId,
      shipmentId: parsed.shipmentId ?? null,
      activeShipmentIds: Array.isArray(parsed.activeShipmentIds) ? parsed.activeShipmentIds : [],
      routePhase: parsed.routePhase ?? null,
    };
  } catch {
    return null;
  }
}

export async function clearTrackingContext(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CTX_KEY);
  } catch {}
}

/**
 * Single source of truth for GPS persistence. Writes the live snapshot to the
 * driver doc (for HQ visibility + SOS readiness) and appends an immutable point
 * to the movement-history subcollection.
 */
export async function recordSample(sample: LocationSample, ctx: TrackingContext): Promise<void> {
  const db = getFirebaseFirestore();
  const speedMph = sample.speedMps != null ? sample.speedMps * MPS_TO_MPH : null;

  const plan = buildLocationWrites({
    driverId: ctx.driverId,
    lat: sample.lat,
    lng: sample.lng,
    speedMps: sample.speedMps,
    speedMph,
    heading: sample.heading,
    accuracy: sample.accuracy,
    altitude: sample.altitude,
    timestamp: sample.timestamp,
    selectedShipmentId: ctx.shipmentId,
    activeShipmentIds: ctx.activeShipmentIds ?? (ctx.shipmentId ? [ctx.shipmentId] : []),
    routePhase: ctx.routePhase,
  });

  await setDoc(
    doc(db, 'drivers', ctx.driverId),
    {
      ...plan.driver,
      gps_updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await addDoc(collection(db, 'drivers', ctx.driverId, 'locationHistory'), {
    ...plan.history,
    createdAt: serverTimestamp(),
  });
  // Shipper-scoped projections are built by buildLocationWrites and are not
  // published here. A shipper must only read location for their own shipment,
  // which requires Firestore rules before any per-shipment location write.
}

/**
 * Background location task. Defined at module top-level so it registers as soon
 * as this module is imported — required for iOS to relaunch into it. Runs in a
 * headless JS context, so all state comes from AsyncStorage + Firestore.
 */
if (Platform.OS !== 'web') {
  if (!TaskManager.isTaskDefined(LOCATION_TASK_NAME)) {
    TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
      if (error) {
        console.log('[locationTracking] background task error', error.message);
        return;
      }
      const payload = data as { locations?: Location.LocationObject[] } | undefined;
      const locations = payload?.locations ?? [];
      if (!locations.length) return;
      try {
        const ctx = await readTrackingContext();
        if (!ctx?.driverId) return;
        for (const loc of locations) {
          await recordSample(toSample(loc), ctx);
        }
      } catch (e) {
        console.log('[locationTracking] background persist failed', e);
      }
    });
  }
}

/** Whether the OS-level background location updates task is currently running. */
export async function isBackgroundTrackingActive(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
  } catch {
    return false;
  }
}

/**
 * Start OS-managed background location updates. Battery-conscious: balanced
 * accuracy, deferred updates, and an automotive activity hint. Safe to call
 * repeatedly — it no-ops if already running.
 */
export async function startBackgroundTracking(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (await isBackgroundTrackingActive()) return true;
    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 15000,
      distanceInterval: 120,
      deferredUpdatesInterval: 15000,
      deferredUpdatesDistance: 120,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.AutomotiveNavigation,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'VelozLoads tracking active',
        notificationBody: 'Sharing live location with dispatch during your active load.',
        notificationColor: '#1268F3',
      },
    });
    return true;
  } catch (e) {
    console.log('[locationTracking] startBackgroundTracking failed', e);
    return false;
  }
}

export async function stopBackgroundTracking(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await isBackgroundTrackingActive()) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
  } catch (e) {
    console.log('[locationTracking] stopBackgroundTracking failed', e);
  }
}
