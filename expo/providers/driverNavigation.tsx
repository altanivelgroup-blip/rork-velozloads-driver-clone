import createContextHook from '@nkzw/create-context-hook';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem, type Shipment } from '@/providers/ecosystem';
import {
  clearTrackingContext,
  recordSample,
  setTrackingContext,
  type TrackingContext,
  startBackgroundTracking,
  stopBackgroundTracking,
  toSample,
} from '@/services/locationTracking';
import { geocodeAddress } from '@/services/geocoding';
import {
  flushGeofenceQueue,
  GEOFENCE_LABEL,
  recordGeofenceEvent,
  type GeofenceEventType,
} from '@/services/geofenceEvents';

const MPS_TO_MPH = 2.2369362921;
type PermState = 'unknown' | 'granted' | 'denied' | 'requesting';

/**
 * VelozLoads Driver — operational navigation layer.
 *
 * Centralizes:
 *  - GPS permission request flow (with premium operational copy)
 *  - Native deep-link handoff to Google Maps / Apple Maps / Waze
 *  - Pickup → Delivery navigation phase machine
 *  - Geofence-readiness (approaching / arrival detection)
 *  - Live ETA + remaining-distance telemetry
 *  - HQ synchronization scaffolding (locations mirrored to driver doc, route
 *    events written to `routeEvents/{shipmentId}_*`)
 *
 * Stays lightweight: no embedded turn-by-turn map, no continuous foreground
 * polling unless a navigation phase is active.
 */

export type NavPhase =
  | 'idle'
  | 'to-pickup'
  | 'approaching-pickup'
  | 'at-pickup'
  | 'to-delivery'
  | 'approaching-delivery'
  | 'at-delivery'
  | 'complete';

export const NAV_PHASE_LABEL: Record<NavPhase, string> = {
  idle: 'Idle',
  'to-pickup': 'En Route to Pickup',
  'approaching-pickup': 'Arriving at Pickup',
  'at-pickup': 'At Pickup',
  'to-delivery': 'En Route to Delivery',
  'approaching-delivery': 'Approaching Delivery',
  'at-delivery': 'At Delivery',
  complete: 'Mission Complete',
};

export type LatLng = { lat: number; lng: number };
export type NavProvider = 'google' | 'apple' | 'waze';

/**
 * City coordinate lookup for haversine distance and ETA calculations.
 * Used to resolve pickup/delivery city coordinates for geofence math
 * without requiring a real-time reverse-geocode API call.
 */
const CITY_COORDS: Record<string, LatLng> = {
  'Dallas, TX': { lat: 32.7767, lng: -96.7970 },
  'Nashville, TN': { lat: 36.1627, lng: -86.7816 },
  'Phoenix, AZ': { lat: 33.4484, lng: -112.0740 },
  'Denver, CO': { lat: 39.7392, lng: -104.9903 },
  'Atlanta, GA': { lat: 33.7490, lng: -84.3880 },
  'Orlando, FL': { lat: 28.5383, lng: -81.3792 },
  'Los Angeles, CA': { lat: 34.0522, lng: -118.2437 },
  'Las Vegas, NV': { lat: 36.1699, lng: -115.1398 },
  'Chicago, IL': { lat: 41.8781, lng: -87.6298 },
  'Detroit, MI': { lat: 42.3314, lng: -83.0458 },
  'Houston, TX': { lat: 29.7604, lng: -95.3698 },
  'New Orleans, LA': { lat: 29.9511, lng: -90.0715 },
  'Miami, FL': { lat: 25.7617, lng: -80.1918 },
  'Tampa, FL': { lat: 27.9506, lng: -82.4572 },
  'Seattle, WA': { lat: 47.6062, lng: -122.3321 },
  'Portland, OR': { lat: 45.5152, lng: -122.6784 },
  'Boston, MA': { lat: 42.3601, lng: -71.0589 },
  'New York, NY': { lat: 40.7128, lng: -74.0060 },
  'Salt Lake City, UT': { lat: 40.7608, lng: -111.8910 },
  'San Francisco, CA': { lat: 37.7749, lng: -122.4194 },
  'Charlotte, NC': { lat: 35.2271, lng: -80.8431 },
  'Kansas City, MO': { lat: 39.0997, lng: -94.5786 },
  'St Louis, MO': { lat: 38.6270, lng: -90.1994 },
  'Memphis, TN': { lat: 35.1495, lng: -90.0490 },
  'Indianapolis, IN': { lat: 39.7684, lng: -86.1581 },
  'Cincinnati, OH': { lat: 39.1031, lng: -84.5120 },
  'Minneapolis, MN': { lat: 44.9778, lng: -93.2650 },
};

export function lookupCity(city?: string | null, state?: string | null): LatLng | null {
  if (!city || !state) return null;
  return CITY_COORDS[`${city}, ${state}`] ?? null;
}

function toRad(d: number): number {
  return (d * Math.PI) / 180;
}

/** Great-circle distance in statute miles. */
export function haversineMiles(a: LatLng, b: LatLng): number {
  const R = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Threshold below which we surface an "approaching" operational state. */
export const APPROACHING_RADIUS_MI = 3;
/** Geofence arrival radius (~0.20 mi) — precise enter detection. */
export const ARRIVAL_RADIUS_MI = 0.2;
/** Geofence departure radius — hysteresis so we don't flap on the boundary. */
export const DEPARTURE_RADIUS_MI = 0.35;
/** Average operational driving speed used for ETA projections. */
const ETA_AVG_MPH = 55;

export type ArrivalPrompt = { leg: 'pickup' | 'delivery' };

/** Use a street address when coordinates have not been saved yet. */
function deepLinkUrl(provider: NavProvider, target: LatLng | null, label: string): string {
  const destination = encodeURIComponent(label || (target ? `${target.lat},${target.lng}` : ''));
  switch (provider) {
    case 'apple':
      return `https://maps.apple.com/?daddr=${destination}&dirflg=d`;
    case 'waze':
      return target && !label
        ? `https://waze.com/ul?ll=${target.lat},${target.lng}&navigate=yes`
        : `https://waze.com/ul?q=${destination}&navigate=yes`;
    case 'google':
    default:
      return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
  }
}

export const [DriverNavigationProvider, useDriverNavigation] = createContextHook(() => {
  const { user, profile } = useAuth();
  const { activeShipment, openShipments, persistShipmentGeo } = useEcosystem();

  const [permission, setPermission] = useState<PermState>('unknown');
  const [backgroundPermission, setBackgroundPermission] = useState<PermState>('unknown');
  const [trackingActive, setTrackingActive] = useState<boolean>(false);
  const [location, setLocation] = useState<LatLng | null>(null);
  const [speedMph, setSpeedMph] = useState<number | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [phase, setPhase] = useState<NavPhase>('idle');
  const backgroundActiveRef = useRef<boolean>(false);
  const phaseRef = useRef<NavPhase>('idle');
  const [pickerVisible, setPickerVisible] = useState<boolean>(false);
  const [pendingTarget, setPendingTarget] = useState<{ target: LatLng | null; label: string; leg: 'pickup' | 'delivery' } | null>(null);
  const watchSubRef = useRef<{ remove: () => void } | null>(null);
  const trackingCtxRef = useRef<TrackingContext | null>(null);
  const announcedRef = useRef<Set<NavPhase>>(new Set());

  // Geocoded coordinate overrides (resolved from real shipment addresses).
  const [geoOverrides, setGeoOverrides] = useState<{ pickup?: LatLng; delivery?: LatLng }>({});
  // Arrival prompt surfaced to the driver when a geofence is entered.
  const [arrivalPrompt, setArrivalPrompt] = useState<ArrivalPrompt | null>(null);
  // Geofence membership + approach-announce frontier (per active shipment).
  const pickupInsideRef = useRef<boolean>(false);
  const deliveryInsideRef = useRef<boolean>(false);
  const approachAnnouncedRef = useRef<Set<'pickup' | 'delivery'>>(new Set());

  // Flush any queued offline geofence events on mount and when the app
  // returns to the foreground (connectivity likely restored).
  useEffect(() => {
    flushGeofenceQueue().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') flushGeofenceQueue().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Hydrate cached permission state (foreground + background).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await Location.getForegroundPermissionsAsync();
        if (!cancelled) {
          setPermission(status.granted ? 'granted' : status.canAskAgain ? 'unknown' : 'denied');
        }
      } catch (e) {
        console.log('[driverNavigation] perm check failed', e);
      }
      if (Platform.OS !== 'web') {
        try {
          const bg = await Location.getBackgroundPermissionsAsync();
          if (!cancelled) {
            setBackgroundPermission(bg.granted ? 'granted' : bg.canAskAgain ? 'unknown' : 'denied');
          }
        } catch (e) {
          console.log('[driverNavigation] bg perm check failed', e);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  /**
   * Resolve real-address coordinates. Priority:
   *   1. persisted geocode on the shipment doc (pickupGeo / deliveryGeo)
   *   2. locally geocoded override (this session)
   *   3. no target until the street location is resolved
   */
  const pickupLatLng = useMemo<LatLng | null>(
    () =>
      activeShipment?.pickupGeo ??
      geoOverrides.pickup ??
      null,
    [activeShipment?.pickupGeo, geoOverrides.pickup, activeShipment?.origin?.city, activeShipment?.origin?.state],
  );
  const deliveryLatLng = useMemo<LatLng | null>(
    () =>
      activeShipment?.deliveryGeo ??
      geoOverrides.delivery ??
      null,
    [activeShipment?.deliveryGeo, geoOverrides.delivery, activeShipment?.destination?.city, activeShipment?.destination?.state],
  );

  /**
   * Geocode the active shipment's real pickup/delivery street addresses once
   * and persist the coordinates so the geofence engine and HQ operate on the
   * true location rather than a city centroid.
   */
  useEffect(() => {
    if (!user || !activeShipment) return;
    let cancelled = false;
    const sid = activeShipment.id;
    (async () => {
      if (!activeShipment.pickupGeo && activeShipment.pickup?.address && activeShipment.pickup.city) {
        const geo = await geocodeAddress(
          `${activeShipment.pickup.address}, ${activeShipment.pickup.city}, ${activeShipment.pickup.state ?? ''}`,
        );
        if (geo && !cancelled) {
          setGeoOverrides((p) => ({ ...p, pickup: geo }));
          persistShipmentGeo(sid, 'pickup', geo).catch(() => {});
        }
      }
      if (!activeShipment.deliveryGeo && activeShipment.delivery?.address && activeShipment.delivery.city) {
        const geo = await geocodeAddress(
          `${activeShipment.delivery.address}, ${activeShipment.delivery.city}, ${activeShipment.delivery.state ?? ''}`,
        );
        if (geo && !cancelled) {
          setGeoOverrides((p) => ({ ...p, delivery: geo }));
          persistShipmentGeo(sid, 'delivery', geo).catch(() => {});
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, activeShipment, persistShipmentGeo]);

  /** Derive the appropriate navigation leg from the active shipment status. */
  const leg = useMemo<'pickup' | 'delivery' | null>(() => {
    if (!activeShipment) return null;
    const s = activeShipment.status;
    if (s === 'Load Accepted' || s === 'En Route') return 'pickup';
    if (s === 'Pickup' || s === 'In Transit') return 'delivery';
    return null;
  }, [activeShipment]);

  const target = useMemo<LatLng | null>(() => {
    return leg === 'pickup' ? pickupLatLng : leg === 'delivery' ? deliveryLatLng : null;
  }, [leg, pickupLatLng, deliveryLatLng]);

  /** Live remaining-distance to the current operational target. */
  const remainingMiles = useMemo<number | null>(() => {
    if (!location || !target) return null;
    return haversineMiles(location, target);
  }, [location, target]);

  /** Live ETA — null until we have a fix and a target. */
  const etaMinutes = useMemo<number | null>(() => {
    if (remainingMiles == null) return null;
    return Math.max(1, Math.round((remainingMiles / ETA_AVG_MPH) * 60));
  }, [remainingMiles]);

  /**
   * Request operational location permission. UI surfaces the premium
   * pre-prompt; this method handles the actual OS dialog.
   */
  const requestPermission = useCallback(async (): Promise<boolean> => {
    setPermission('requesting');
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      const granted = res.granted;
      setPermission(granted ? 'granted' : 'denied');
      return granted;
    } catch (e) {
      console.log('[driverNavigation] perm request failed', e);
      setPermission('denied');
      return false;
    }
  }, []);

  /**
   * Request always-on (background) location. Foreground must be granted first;
   * on Android 11+ this opens system settings, so callers should explain why
   * beforehand. Required for locked-screen / backgrounded tracking.
   */
  const requestBackgroundPermission = useCallback(async (): Promise<boolean> => {
    if (Platform.OS === 'web') return false;
    try {
      const fg = await Location.getForegroundPermissionsAsync();
      if (!fg.granted) {
        const fgReq = await Location.requestForegroundPermissionsAsync();
        setPermission(fgReq.granted ? 'granted' : 'denied');
        if (!fgReq.granted) return false;
      }
      const bg = await Location.requestBackgroundPermissionsAsync();
      setBackgroundPermission(bg.granted ? 'granted' : 'denied');
      return bg.granted;
    } catch (e) {
      console.log('[driverNavigation] bg perm request failed', e);
      setBackgroundPermission('denied');
      return false;
    }
  }, []);

  /**
   * Driver-level tracking. It stays on while any assignment is open, even if
   * the driver is working a different shipment on screen.
   */
  const shouldTrack = openShipments.length > 0;

  /**
   * Mirror driver identity plus every open assignment. The selected shipment
   * is compatibility context, not the owner of the GPS fix.
   */
  useEffect(() => {
    if (!user || !shouldTrack) {
      trackingCtxRef.current = null;
      clearTrackingContext().catch(() => {});
      return;
    }
    const ctx: TrackingContext = {
      driverId: user.uid,
      shipmentId: activeShipment?.id ?? null,
      activeShipmentIds: openShipments.map((row) => row.id),
      routePhase: phase,
    };
    trackingCtxRef.current = ctx;
    setTrackingContext(ctx).catch(() => {});
  }, [user, shouldTrack, activeShipment?.id, openShipments, phase]);

  /**
   * Background (locked-screen / app-switched / navigation-running) tracking
   * lifecycle. Requires foreground + always-on permission and an active
   * shipment. The OS task owns persistence while it runs.
   */
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;
    (async () => {
      const canBg = permission === 'granted' && backgroundPermission === 'granted' && shouldTrack;
      if (canBg) {
        const ok = await startBackgroundTracking();
        if (!cancelled) {
          backgroundActiveRef.current = ok;
          setTrackingActive(ok);
        }
      } else {
        await stopBackgroundTracking();
        if (!cancelled) {
          backgroundActiveRef.current = false;
          setTrackingActive(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [permission, backgroundPermission, shouldTrack]);

  /**
   * Foreground watch — drives UI telemetry (location / speed / heading) and is
   * the persistence fallback whenever the OS background task isn't running
   * (e.g. background permission denied, or on web). Captures speed + heading.
   */
  useEffect(() => {
    if (permission !== 'granted' || !shouldTrack) {
      watchSubRef.current?.remove();
      watchSubRef.current = null;
      return;
    }
    let cancelled = false;
    const apply = (pos: Location.LocationObject) => {
      const s = toSample(pos);
      setLocation({ lat: s.lat, lng: s.lng });
      setSpeedMph(s.speedMps != null ? s.speedMps * MPS_TO_MPH : null);
      setHeading(s.heading);
      const ctx = trackingCtxRef.current;
      if (!backgroundActiveRef.current && ctx) {
        recordSample(s, { ...ctx, routePhase: phaseRef.current }).catch(() => {});
      }
    };
    (async () => {
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!cancelled) apply(pos);
      } catch (e) {
        console.log('[driverNavigation] initial fix failed', e);
      }
      if (Platform.OS === 'web') return;
      try {
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 60 },
          (pos) => apply(pos),
        );
        if (cancelled) {
          sub.remove();
        } else {
          watchSubRef.current = sub;
        }
      } catch (e) {
        console.log('[driverNavigation] watch failed', e);
      }
    })();
    return () => {
      cancelled = true;
      watchSubRef.current?.remove();
      watchSubRef.current = null;
    };
  }, [permission, shouldTrack, user]);

  /**
   * Phase derivation — collapses leg + remainingMiles into the operational
   * NavPhase. Stable: same inputs always produce the same phase.
   */
  useEffect(() => {
    if (!activeShipment) {
      setPhase('idle');
      return;
    }
    if (activeShipment.status === 'Delivered' || activeShipment.status === 'Completed') {
      setPhase('complete');
      return;
    }
    if (!leg) {
      setPhase('idle');
      return;
    }
    if (remainingMiles == null) {
      setPhase(leg === 'pickup' ? 'to-pickup' : 'to-delivery');
      return;
    }
    if (leg === 'pickup') {
      if (remainingMiles <= ARRIVAL_RADIUS_MI) setPhase('at-pickup');
      else if (remainingMiles <= APPROACHING_RADIUS_MI) setPhase('approaching-pickup');
      else setPhase('to-pickup');
    } else {
      if (remainingMiles <= ARRIVAL_RADIUS_MI) setPhase('at-delivery');
      else if (remainingMiles <= APPROACHING_RADIUS_MI) setPhase('approaching-delivery');
      else setPhase('to-delivery');
    }
  }, [activeShipment, leg, remainingMiles]);

  /** Write a `routeEvents` doc when the phase transitions — HQ-ready scaffolding. */
  useEffect(() => {
    if (!user || !activeShipment || phase === 'idle') return;
    if (announcedRef.current.has(phase)) return;
    announcedRef.current.add(phase);
    try {
      const db = getFirebaseFirestore();
      addDoc(collection(db, 'routeEvents'), {
        driverId: user.uid,
        shipmentId: activeShipment.id,
        phase,
        label: NAV_PHASE_LABEL[phase],
        gps: location ? { lat: location.lat, lng: location.lng } : null,
        remainingMiles: remainingMiles ?? null,
        etaMinutes: etaMinutes ?? null,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    } catch {}
    // Light haptic on arrival-class transitions only.
    if (phase === 'approaching-pickup' || phase === 'approaching-delivery') {
      Haptics.selectionAsync().catch(() => {});
    } else if (phase === 'at-pickup' || phase === 'at-delivery') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  }, [phase, user, activeShipment, location, remainingMiles, etaMinutes]);

  /** Reset announcement + geofence membership tracking when the shipment changes. */
  useEffect(() => {
    announcedRef.current = new Set();
    pickupInsideRef.current = false;
    deliveryInsideRef.current = false;
    approachAnnouncedRef.current = new Set();
    setArrivalPrompt(null);
    setGeoOverrides({});
  }, [activeShipment?.id]);

  /**
   * Fire a geofence lifecycle event into the HQ-consumable pipeline. Dedup +
   * offline-queue resilience live in the service. Never advances shipment
   * status — evidence remains the gatekeeper.
   */
  const fireGeofence = useCallback(
    (type: GeofenceEventType) => {
      if (!user || !activeShipment) return;
      recordGeofenceEvent({
        key: `${activeShipment.id}:${type}`,
        type,
        driverId: user.uid,
        shipmentId: activeShipment.id,
        companyId: profile?.companyId ?? null,
        label: GEOFENCE_LABEL[type],
        gps: location,
        speedMph,
        heading,
        remainingMiles: remainingMiles ?? null,
        etaMinutes: etaMinutes ?? null,
        createdAtMs: Date.now(),
      }).catch(() => {});
    },
    [user, activeShipment, profile?.companyId, location, speedMph, heading, remainingMiles, etaMinutes],
  );

  /**
   * Geofence engine. Monitors the active leg's geofence and fires
   * approaching / arrived / departed events with hysteresis. On arrival it
   * raises the in-app arrival prompt; it never mutates shipment status.
   */
  useEffect(() => {
    if (!user || !activeShipment || !location || !leg) return;
    const target = leg === 'pickup' ? pickupLatLng : deliveryLatLng;
    if (!target) return;
    const dist = haversineMiles(location, target);
    const insideRef = leg === 'pickup' ? pickupInsideRef : deliveryInsideRef;

    if (dist <= APPROACHING_RADIUS_MI && !insideRef.current && !approachAnnouncedRef.current.has(leg)) {
      approachAnnouncedRef.current.add(leg);
      fireGeofence(leg === 'pickup' ? 'approaching_pickup' : 'approaching_delivery');
    }
    if (dist <= ARRIVAL_RADIUS_MI && !insideRef.current) {
      insideRef.current = true;
      fireGeofence(leg === 'pickup' ? 'arrived_pickup' : 'arrived_delivery');
      setArrivalPrompt({ leg });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    if (insideRef.current && dist > DEPARTURE_RADIUS_MI) {
      insideRef.current = false;
      fireGeofence(leg === 'pickup' ? 'departed_pickup' : 'departed_delivery');
      setArrivalPrompt((p) => (p?.leg === leg ? null : p));
    }
  }, [user, activeShipment, location, leg, pickupLatLng, deliveryLatLng, fireGeofence]);

  const dismissArrivalPrompt = useCallback(() => setArrivalPrompt(null), []);

  /** Live GPS telemetry bundle prepared for Emergency Command / SOS readiness. */
  const sosContext = useMemo(
    () => ({
      gps: location,
      speedMph,
      heading,
      routePhase: phase,
      shipmentId: activeShipment?.id ?? null,
    }),
    [location, speedMph, heading, phase, activeShipment?.id],
  );

  /**
   * Launch the platform picker. If permission isn't granted yet the picker
   * itself handles the pre-prompt path; we only stage the target here.
   */
  const startNavigation = useCallback(
    (which: 'pickup' | 'delivery') => {
      if (!activeShipment) {
        Alert.alert('Navigation unavailable', 'Open an assigned trip and try again.');
        return;
      }
      const stop = which === 'pickup' ? activeShipment.pickup : activeShipment.delivery;
      const city = which === 'pickup' ? activeShipment.origin : activeShipment.destination;
      const savedGeo = which === 'pickup' ? activeShipment.pickupGeo : activeShipment.deliveryGeo;
      const target = savedGeo && Number.isFinite(savedGeo.lat) && Number.isFinite(savedGeo.lng)
        ? savedGeo : null;
      const label = [stop?.address, stop?.city || city?.city, stop?.state || city?.state]
        .map((part) => part?.trim()).filter(Boolean).join(', ');
      if (!target && !stop?.address) {
        Alert.alert('Navigation unavailable', 'This stop has no address or coordinates. Ask dispatch to add the stop location.');
        return;
      }
      setPendingTarget({ target, label: label || `${target?.lat}, ${target?.lng}`, leg: which });
      setPickerVisible(true);
    },
    [activeShipment],
  );

  /** Open the chosen navigator even when Veloz location permission is denied. */
  const handoffTo = useCallback(
    async (provider: NavProvider): Promise<boolean> => {
      if (!pendingTarget) return false;
      try {
        await Linking.openURL(deepLinkUrl(provider, pendingTarget.target, pendingTarget.label));
        setPickerVisible(false);
        return true;
      } catch (e) {
        console.log('[driverNavigation] handoff failed', e);
        Alert.alert('Could not open navigation', 'Choose another maps app and try again.');
        return false;
      }
    },
    [pendingTarget],
  );

  const cancelPicker = useCallback(() => {
    setPickerVisible(false);
  }, []);

  return useMemo(
    () => ({
      permission,
      backgroundPermission,
      requestPermission,
      requestBackgroundPermission,
      trackingActive,
      shouldTrack,
      location,
      speedMph,
      heading,
      phase,
      phaseLabel: NAV_PHASE_LABEL[phase],
      leg,
      pickupLatLng,
      deliveryLatLng,
      remainingMiles,
      etaMinutes,
      startNavigation,
      handoffTo,
      pickerVisible,
      cancelPicker,
      pendingTarget,
      isApproaching: phase === 'approaching-pickup' || phase === 'approaching-delivery',
      hasArrived: phase === 'at-pickup' || phase === 'at-delivery',
      arrivalPrompt,
      dismissArrivalPrompt,
      sosContext,
    }),
    [permission, backgroundPermission, requestPermission, requestBackgroundPermission, trackingActive, shouldTrack, location, speedMph, heading, phase, leg, pickupLatLng, deliveryLatLng, remainingMiles, etaMinutes, startNavigation, handoffTo, pickerVisible, cancelPicker, pendingTarget, arrivalPrompt, dismissArrivalPrompt, sosContext],
  );
});
