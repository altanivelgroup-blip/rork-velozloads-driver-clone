import createContextHook from '@nkzw/create-context-hook';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import { palette } from '@/constants/theme';

/**
 * Driver operational duty mode. Lightweight per-user state that drives
 * presence chips, telemetry tone and (future) HQ map color. Persisted to
 * AsyncStorage so it survives reloads; mirrored to `drivers/{uid}.dutyMode`
 * so HQ can subscribe later without any extra plumbing here.
 */
export type DutyMode =
  | 'available'
  | 'en-route'
  | 'loading'
  | 'in-transit'
  | 'delivered'
  | 'resting'
  | 'emergency'
  | 'off-duty';

const STORAGE_PREFIX = 'velozloads.dutyMode.v1.';

export const DUTY_LABEL: Record<DutyMode, string> = {
  available: 'Available',
  'en-route': 'En Route',
  loading: 'Loading',
  'in-transit': 'In Transit',
  delivered: 'Delivered',
  resting: 'Resting',
  emergency: 'Emergency',
  'off-duty': 'Off Duty',
};

export const DUTY_TONE: Record<DutyMode, 'green' | 'statusBlue' | 'yellow' | 'statusCyan' | 'purple' | 'red'> = {
  available: 'green',
  'en-route': 'statusBlue',
  loading: 'yellow',
  'in-transit': 'statusCyan',
  delivered: 'purple',
  resting: 'yellow',
  emergency: 'red',
  'off-duty': 'statusCyan',
};

export function dutyColor(mode: DutyMode): string {
  const tone = DUTY_TONE[mode];
  return (palette as Record<string, string>)[tone] ?? palette.statusBlue;
}

/** Derive a sensible duty mode from the active shipment status when the
 * driver hasn't picked one manually. Lets the UI feel synchronized without
 * any required configuration. */
export function deriveDutyFromShipment(status?: string | null): DutyMode | null {
  if (!status) return null;
  switch (status) {
    case 'Load Accepted':
    case 'En Route':
      return 'en-route';
    case 'Pickup':
      return 'loading';
    case 'In Transit':
      return 'in-transit';
    case 'Delivered':
      return 'delivered';
    case 'Emergency':
      return 'emergency';
    case 'Completed':
      return 'available';
    default:
      return null;
  }
}

export const [DriverStatusProvider, useDriverStatus] = createContextHook(() => {
  const { user } = useAuth();
  const { activeShipment } = useEcosystem();
  const [mode, setModeState] = useState<DutyMode>('available');
  const [manualOverride, setManualOverride] = useState<boolean>(false);
  const hydrated = useRef<boolean>(false);

  // Hydrate per-user from storage.
  useEffect(() => {
    if (!user) {
      hydrated.current = false;
      setModeState('available');
      setManualOverride(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_PREFIX + user.uid);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw) as { mode?: DutyMode; manual?: boolean };
          if (parsed && parsed.mode && parsed.mode in DUTY_LABEL) {
            setModeState(parsed.mode);
            setManualOverride(!!parsed.manual);
          }
        }
      } catch (e) {
        console.log('[driverStatus] hydrate failed', e);
      } finally {
        if (!cancelled) hydrated.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Auto-sync mode with active shipment when not manually overridden.
  // When there is no active shipment and the driver hasn't manually set a mode,
  // force Available so stale En Route / In Transit states never persist.
  useEffect(() => {
    if (!hydrated.current || manualOverride) return;
    const derived = deriveDutyFromShipment(activeShipment?.status);
    if (derived && derived !== mode) {
      setModeState(derived);
    } else if (!activeShipment && mode !== 'available' && mode !== 'off-duty' && mode !== 'resting') {
      setModeState('available');
    }
  }, [activeShipment, activeShipment?.status, manualOverride, mode]);

  // Persist + mirror to Firestore.
  useEffect(() => {
    if (!user || !hydrated.current) return;
    AsyncStorage.setItem(STORAGE_PREFIX + user.uid, JSON.stringify({ mode, manual: manualOverride })).catch(() => {});
    try {
      const db = getFirebaseFirestore();
      setDoc(
        doc(db, 'drivers', user.uid),
        { dutyMode: mode, dutyMode_updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    } catch {}
  }, [user, mode, manualOverride]);

  const setMode = useCallback((next: DutyMode) => {
    setModeState(next);
    setManualOverride(true);
  }, []);

  const clearOverride = useCallback(() => {
    setManualOverride(false);
  }, []);

  return useMemo(
    () => ({ mode, label: DUTY_LABEL[mode], tone: DUTY_TONE[mode], color: dutyColor(mode), setMode, clearOverride, manualOverride }),
    [mode, manualOverride, setMode, clearOverride],
  );
});
