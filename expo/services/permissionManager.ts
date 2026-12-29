import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Linking, Platform, Alert } from 'react-native';

/**
 * VelozLoads Driver — Permission Guardrails.
 *
 * Production-grade permission management that ensures no operational workflow
 * (navigation, photo capture, notifications) fails silently due to revoked or
 * downgraded permissions. Every check returns a discriminated status so callers
 * can surface the right UX — a pre-prompt explanation, an inline warning, or a
 * deep-link to Settings when the user has permanently denied.
 *
 * Design principles:
 *   - Never block the UI with a modal the user hasn't asked for.
 *   - "Limited" photo library access (iOS) is treated as sufficient — we only
 *     block when access is completely denied.
 *   - Location checks distinguish between Always, While Using, and denied.
 *   - Camera checks happen at the point of capture (not at app launch).
 */

/* ---------- discriminated results ---------- */

export type PermStatus = 'granted' | 'denied' | 'limited' | 'undetermined' | 'restricted';

export type PermCheckResult = {
  status: PermStatus;
  /** Human-readable reason the permission is needed (for pre-prompt / settings). */
  reason: string;
  /** Whether we can show the OS-native dialog (canAskAgain). */
  canAsk: boolean;
  /** Platform-specific detail for debugging. */
  detail?: string;
};

/** Explicitly checked permission keys used across the app. */
export type PermKey = 'location' | 'locationBackground' | 'camera' | 'mediaLibrary' | 'notifications';

/* ---------- reason strings ---------- */

const REASONS: Record<PermKey, string> = {
  location:
    'VelozLoads needs your location to track active shipments, provide accurate ETAs, ' +
    'and share your position with dispatch for safety. Enable in Settings → Velozloads Driver → Location.',
  locationBackground:
    'Background location keeps dispatch informed even when your phone is locked or ' +
    'you switch to maps. Enable "Always" in Settings → Velozloads Driver → Location.',
  camera:
    'Camera access is required to capture shipment evidence, damage photos, and ' +
    'proof of delivery. Enable in Settings → Velozloads Driver → Camera.',
  mediaLibrary:
    'Photo library access is needed when the camera is unavailable (e.g. in the ' +
    'simulator) so you can still upload evidence from your gallery. ' +
    'Enable in Settings → Velozloads Driver → Photos.',
  notifications:
    'Notifications keep you informed of dispatch messages, emergency response ' +
    'updates, and shipment status changes. Enable in Settings → Velozloads Driver → Notifications.',
};

/* ---------- settings deep link ---------- */

/** Open the app's system settings page. Returns true if opened successfully. */
export async function openAppSettings(): Promise<boolean> {
  try {
    await Linking.openSettings();
    return true;
  } catch (e) {
    console.log('[permissionManager] openSettings failed', e);
    return false;
  }
}

/** Show a native alert explaining why a permission is needed, with a button to open Settings. */
export function showPermissionDeniedAlert(perm: PermKey): void {
  const reason = REASONS[perm];
  Alert.alert(
    'Permission Required',
    reason,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Open Settings', onPress: () => openAppSettings() },
    ],
    { cancelable: true },
  );
}

/* ---------- individual checkers ---------- */

/** Check foreground location permission. */
export async function checkLocation(): Promise<PermCheckResult> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    return {
      status: perm.granted ? 'granted' : perm.canAskAgain ? 'undetermined' : 'denied',
      reason: REASONS.location,
      canAsk: !!perm.canAskAgain,
      detail: Platform.OS === 'ios' ? (perm as { ios?: { scope?: string } }).ios?.scope : undefined,
    };
  } catch (e) {
    console.log('[permissionManager] checkLocation failed', e);
    return { status: 'undetermined', reason: REASONS.location, canAsk: true };
  }
}

/** Check background (Always) location permission. */
export async function checkLocationBackground(): Promise<PermCheckResult> {
  if (Platform.OS === 'web') {
    return { status: 'denied', reason: REASONS.locationBackground, canAsk: false, detail: 'web-not-supported' };
  }
  try {
    const perm = await Location.getBackgroundPermissionsAsync();
    return {
      status: perm.granted ? 'granted' : perm.canAskAgain ? 'undetermined' : 'denied',
      reason: REASONS.locationBackground,
      canAsk: !!perm.canAskAgain,
    };
  } catch (e) {
    console.log('[permissionManager] checkLocationBackground failed', e);
    return { status: 'undetermined', reason: REASONS.locationBackground, canAsk: true };
  }
}

/** Check camera permission. */
export async function checkCamera(): Promise<PermCheckResult> {
  try {
    const perm = await ImagePicker.getCameraPermissionsAsync();
    return {
      status: perm.granted ? 'granted' : perm.canAskAgain ? 'undetermined' : 'denied',
      reason: REASONS.camera,
      canAsk: !!perm.canAskAgain,
    };
  } catch (e) {
    console.log('[permissionManager] checkCamera failed', e);
    return { status: 'undetermined', reason: REASONS.camera, canAsk: true };
  }
}

/** Check media library permission. Handles iOS "limited" access. */
export async function checkMediaLibrary(): Promise<PermCheckResult> {
  try {
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    // iOS 14+ limited access is sufficient — treat as granted for our purposes.
    const status: PermStatus = perm.granted
      ? 'granted'
      : (perm as { accessPrivileges?: string }).accessPrivileges === 'limited'
        ? 'limited'
        : perm.canAskAgain
          ? 'undetermined'
          : 'denied';
    return {
      status,
      reason: REASONS.mediaLibrary,
      canAsk: perm.canAskAgain && status !== 'limited',
      detail: (perm as { accessPrivileges?: string }).accessPrivileges,
    };
  } catch (e) {
    console.log('[permissionManager] checkMediaLibrary failed', e);
    return { status: 'undetermined', reason: REASONS.mediaLibrary, canAsk: true };
  }
}

/** Check notification permission. */
export async function checkNotifications(): Promise<PermCheckResult> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    const status: PermStatus = perm.granted
      ? 'granted'
      : perm.canAskAgain
        ? 'undetermined'
        : 'denied';
    return {
      status,
      reason: REASONS.notifications,
      canAsk: !!perm.canAskAgain,
      detail: Platform.OS === 'ios'
        ? (perm as { ios?: { status?: number } }).ios?.status?.toString()
        : undefined,
    };
  } catch (e) {
    console.log('[permissionManager] checkNotifications failed', e);
    return { status: 'undetermined', reason: REASONS.notifications, canAsk: true };
  }
}

/* ---------- request helpers ---------- */

/** Request foreground location. Returns true if granted. */
export async function requestLocation(): Promise<boolean> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    return perm.granted;
  } catch (e) {
    console.log('[permissionManager] requestLocation failed', e);
    return false;
  }
}

/** Request background (Always) location. Returns true if granted. */
export async function requestLocationBackground(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) {
      const req = await Location.requestForegroundPermissionsAsync();
      if (!req.granted) return false;
    }
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.granted;
  } catch (e) {
    console.log('[permissionManager] requestLocationBackground failed', e);
    return false;
  }
}

/** Request camera permission. Returns true if granted. */
export async function requestCamera(): Promise<boolean> {
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    return perm.granted;
  } catch (e) {
    console.log('[permissionManager] requestCamera failed', e);
    return false;
  }
}

/** Request notification permission. Returns true if granted. */
export async function requestNotifications(): Promise<boolean> {
  try {
    const perm = await Notifications.requestPermissionsAsync();
    return perm.granted;
  } catch (e) {
    console.log('[permissionManager] requestNotifications failed', e);
    return false;
  }
}

/* ---------- composite checks ---------- */

/**
 * High-accuracy location check for route-start. Verifies foreground permission
 * is granted and background permission is at least requested (not permanently
 * denied). If background is denied, the app can still proceed but should warn.
 */
export type LocationReadiness =
  | { ready: true; backgroundGranted: boolean }
  | { ready: false; reason: string; canAsk: boolean };

export async function checkLocationReadiness(): Promise<LocationReadiness> {
  const fg = await checkLocation();
  if (fg.status !== 'granted') {
    return { ready: false, reason: fg.reason, canAsk: fg.canAsk };
  }
  const bg = await checkLocationBackground();
  return { ready: true, backgroundGranted: bg.status === 'granted' };
}

/**
 * Camera + media library readiness check for evidence capture.
 * Camera is preferred; media library is the fallback. If both are denied,
 * the evidence capture flow must be blocked with a clear message.
 */
export type CameraReadiness =
  | { ready: true; source: 'camera' | 'library' }
  | { ready: false; reason: string };

export async function checkCameraReadiness(): Promise<CameraReadiness> {
  const cam = await checkCamera();
  if (cam.status === 'granted') return { ready: true, source: 'camera' };

  const lib = await checkMediaLibrary();
  if (lib.status === 'granted' || lib.status === 'limited') {
    return { ready: true, source: 'library' };
  }

  return { ready: false, reason: REASONS.camera };
}

/* ---------- permission state matrix ---------- */

/**
 * Permission snapshot for the full state matrix used in diagnostics and
 * pre-flight checks before critical operations.
 */
export type PermSnapshot = {
  location: PermStatus;
  locationBackground: PermStatus;
  camera: PermStatus;
  mediaLibrary: PermStatus;
  notifications: PermStatus;
  canStartRoute: boolean;
  canCaptureEvidence: boolean;
  canReceiveAlerts: boolean;
  issues: string[];
};

/** Take a full snapshot of all permissions for diagnostics. */
export async function takePermSnapshot(): Promise<PermSnapshot> {
  const [loc, locBg, cam, lib, notif] = await Promise.all([
    checkLocation(),
    checkLocationBackground(),
    checkCamera(),
    checkMediaLibrary(),
    checkNotifications(),
  ]);

  const canStartRoute = loc.status === 'granted';
  const canCaptureEvidence = cam.status === 'granted' || lib.status === 'granted' || lib.status === 'limited';
  const canReceiveAlerts = notif.status === 'granted';

  const issues: string[] = [];
  if (!canStartRoute) issues.push('Location permission missing — route tracking unavailable.');
  else if (locBg.status !== 'granted') issues.push('Background location not granted — tracking stops when screen locks.');
  if (!canCaptureEvidence) issues.push('Camera and photo library both denied — evidence capture blocked.');
  if (!canReceiveAlerts) issues.push('Notifications denied — dispatch alerts may be missed.');

  return {
    location: loc.status,
    locationBackground: locBg.status,
    camera: cam.status,
    mediaLibrary: lib.status,
    notifications: notif.status,
    canStartRoute,
    canCaptureEvidence,
    canReceiveAlerts,
    issues,
  };
}
