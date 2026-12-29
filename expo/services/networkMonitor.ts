import NetInfo, { NetInfoState, NetInfoStateType } from '@react-native-community/netinfo';
import { AppState, AppStateStatus, Platform } from 'react-native';

/**
 * VelozLoads Driver — Network Resilience layer.
 *
 * Production field monitoring for connectivity state, signal quality, and
 * connection type. Drives the sync queue, upload retry logic, and user-facing
 * status indicators. Designed for the real-world where drivers move between
 * 5G, LTE, Wi-Fi, and dead zones hundreds of times per day.
 *
 * Events:
 *   - Network state changes → sync queue resumes/flushes
 *   - App foreground → re-checks connectivity, flushes pending
 *   - Weak signal → surfaces a non-intrusive indicator
 *   - No signal → surfaces offline mode indicator
 */

export type NetworkStatus = 'online' | 'offline' | 'weak' | 'unknown';
export type ConnectionType = 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown';
export type SignalQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'unknown';

export type NetworkSnapshot = {
  status: NetworkStatus;
  connectionType: ConnectionType;
  signalQuality: SignalQuality;
  /** Whether the device reports it can reach the internet (NetInfo.isInternetReachable). */
  isInternetReachable: boolean | null;
  /** Raw NetInfo details for debugging. */
  details: {
    isConnected: boolean | null;
    type: NetInfoStateType;
    cellularGeneration?: string | null;
    strength?: number | null;
  };
  lastChangedAt: number;
};

type NetworkListener = (snapshot: NetworkSnapshot) => void;

let currentSnapshot: NetworkSnapshot = {
  status: 'unknown',
  connectionType: 'unknown',
  signalQuality: 'unknown',
  isInternetReachable: null,
  details: {
    isConnected: null,
    type: NetInfoStateType.unknown,
    cellularGeneration: null,
    strength: null,
  },
  lastChangedAt: Date.now(),
};

const listeners = new Set<NetworkListener>();
let unsubscribeNetInfo: (() => void) | null = null;
let unsubscribeAppState: { remove: () => void } | null = null;
let initialized = false;

/* ---------- signal quality heuristic ---------- */

function inferSignalQuality(state: NetInfoState): SignalQuality {
  if (!state.isConnected) return 'unknown';
  const details = state.details as Record<string, unknown> | null | undefined;
  if (state.type === NetInfoStateType.wifi || state.type === NetInfoStateType.ethernet) {
    const strength = details?.strength as number | null | undefined;
    return strength != null
      ? strength > 60
        ? 'excellent'
        : strength > 30
          ? 'good'
          : 'fair'
      : 'good'; // wifi w/o RSSI → assume good
  }
  if (state.type === NetInfoStateType.cellular) {
    const gen = details?.cellularGeneration as string | null | undefined;
    // 5G / 4G LTE → excellent/good; 3G → fair; 2G/Edge → poor
    if (gen === '5g' || gen === '5') return 'excellent';
    if (gen === '4g' || gen === 'lte') return 'good';
    if (gen === '3g' || gen === 'hspa') return 'fair';
    if (gen === '2g' || gen === 'edge' || gen === 'gprs') return 'poor';
    if (!gen) return 'fair'; // no generation data — unknown cellular
    // Fall through — treat unknown gen string as fair
    return 'fair';
  }
  return 'good';
}

function toConnectionType(type: NetInfoStateType): ConnectionType {
  switch (type) {
    case NetInfoStateType.wifi:
      return 'wifi';
    case NetInfoStateType.cellular:
      return 'cellular';
    case NetInfoStateType.ethernet:
      return 'ethernet';
    case NetInfoStateType.none:
      return 'none';
    default:
      return 'unknown';
  }
}

function toStatus(state: NetInfoState): NetworkStatus {
  if (!state.isConnected) return 'offline';
  const quality = inferSignalQuality(state);
  if (quality === 'poor') return 'weak';
  return 'online';
}

function buildSnapshot(state: NetInfoState): NetworkSnapshot {
  const raw = state.details as Record<string, unknown> | null | undefined;
  return {
    status: toStatus(state),
    connectionType: toConnectionType(state.type),
    signalQuality: inferSignalQuality(state),
    isInternetReachable: state.isInternetReachable ?? null,
    details: {
      isConnected: state.isConnected,
      type: state.type,
      cellularGeneration: (raw?.cellularGeneration as string | null) ?? null,
      strength: (raw?.strength as number | null) ?? null,
    },
    lastChangedAt: Date.now(),
  };
}

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(currentSnapshot);
    } catch {}
  }
}

/* ---------- public API ---------- */

/** One-shot read of the current network state (resolves instantly). */
export async function getNetworkSnapshot(): Promise<NetworkSnapshot> {
  try {
    const state = await NetInfo.fetch();
    currentSnapshot = buildSnapshot(state);
  } catch {
    // NetInfo.fetch failed — keep the last known snapshot.
  }
  return currentSnapshot;
}

/** Subscribe to network state changes. Returns an unsubscribe function. */
export function onNetworkChange(listener: NetworkListener): () => void {
  listeners.add(listener);
  // Push current state immediately.
  try {
    listener(currentSnapshot);
  } catch {}
  return () => {
    listeners.delete(listener);
  };
}

/** Quick check: is the device currently online with usable signal? */
export function isOnline(): boolean {
  return currentSnapshot.status === 'online' || currentSnapshot.status === 'weak';
}

/** Quick check: is the connection strong enough for photo uploads? */
export function isStrongEnoughForUpload(): boolean {
  return currentSnapshot.status === 'online' && currentSnapshot.signalQuality !== 'poor';
}

/**
 * Initialize the network monitor. Safe to call multiple times — subsequent
 * calls are no-ops. Should be called once at app startup.
 */
export function initNetworkMonitor(): void {
  if (initialized) return;
  initialized = true;

  // Subscribe to NetInfo changes.
  unsubscribeNetInfo = NetInfo.addEventListener((state) => {
    const prev = currentSnapshot;
    currentSnapshot = buildSnapshot(state);
    // Only notify if the status/quality actually changed.
    if (
      prev.status !== currentSnapshot.status ||
      prev.connectionType !== currentSnapshot.connectionType ||
      prev.signalQuality !== currentSnapshot.signalQuality
    ) {
      notifyListeners();
    }
  });

  // Re-check connectivity when the app returns to foreground.
  unsubscribeAppState = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (nextState === 'active') {
      NetInfo.fetch()
        .then((state) => {
          currentSnapshot = buildSnapshot(state);
          notifyListeners();
        })
        .catch(() => {});
    }
  });

  // Seed initial state.
  NetInfo.fetch()
    .then((state) => {
      currentSnapshot = buildSnapshot(state);
      notifyListeners();
    })
    .catch(() => {});
}

/** Tear down the network monitor (useful in tests). */
export function destroyNetworkMonitor(): void {
  if (unsubscribeNetInfo) {
    unsubscribeNetInfo();
    unsubscribeNetInfo = null;
  }
  if (unsubscribeAppState) {
    unsubscribeAppState.remove();
    unsubscribeAppState = null;
  }
  listeners.clear();
  initialized = false;
}
