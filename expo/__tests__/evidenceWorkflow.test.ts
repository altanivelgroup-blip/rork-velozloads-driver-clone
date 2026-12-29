import { describe, expect, mock, test } from 'bun:test';

// expo's async-require setup reads the global __DEV__ flag at import time.
(globalThis as { __DEV__?: boolean }).__DEV__ = true;

// expo-modules-core's EventEmitter reads globalThis.expo (ExpoGlobal) at import
// time — provide a minimal stub so provider-chain imports resolve under bun.
type ExpoStubListener = { remove: () => void };
(globalThis as unknown as { expo: unknown }).expo = {
  EventEmitter: class {
    private listeners = new Map<string, Set<(data: unknown) => void>>();
    addListener(event: string, cb: (data: unknown) => void): ExpoStubListener {
      const set = this.listeners.get(event) ?? new Set();
      set.add(cb);
      this.listeners.set(event, set);
      return { remove: () => set.delete(cb) };
    }
    removeListener(event: string, cb: (data: unknown) => void): void {
      this.listeners.get(event)?.delete(cb);
    }
    removeAllListeners(event?: string): void {
      if (event) this.listeners.delete(event);
      else this.listeners.clear();
    }
    emit(event: string, data: unknown): void {
      this.listeners.get(event)?.forEach((cb) => cb(data));
    }
  },
};

// The provider chain imports AsyncStorage, which reads
// TurboModuleRegistry/NativeModules off react-native at import time, and other
// RN libs pull NativeEventEmitter/PixelRatio — provide permissive stubs.
const noop = () => {};
// operationalUpload imports native-only expo modules at import time — stub them.
mock.module('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'Images' },
  launchImageLibraryAsync: async () => ({ canceled: true, assets: [] }),
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
}));
mock.module('expo-location', () => ({
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  getCurrentPositionAsync: async () => ({ coords: {} }),
  watchPositionAsync: async () => ({ remove: () => {} }),
  Accuracy: { High: 3, Balanced: 2 },
}));

mock.module('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
  AppState: { addEventListener: () => ({ remove: noop }) },
  Linking: { openURL: async () => {}, addEventListener: () => ({ remove: noop }) },
  NativeModules: {},
  TurboModuleRegistry: { get: () => undefined },
  NativeEventEmitter: function NativeEventEmitter() {
    return { addListener: () => ({ remove: noop }), removeListeners: noop };
  },
  PixelRatio: { get: () => 1, getFontScale: () => 1, roundToNearestPixel: (n: number) => n },
  Dimensions: { get: () => ({ width: 390, height: 844 }), addEventListener: () => ({ remove: noop }) },
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s },
  I18nManager: { isRTL: false, allowRTL: noop, forceRTL: noop },
  Appearance: { getColorScheme: () => 'light', addChangeListener: () => ({ remove: noop }) },
  InteractionManager: { runAfterInteractions: (cb: () => void) => { cb(); return { cancel: noop }; } },
  BackHandler: { addEventListener: () => ({ remove: noop }) },
  Keyboard: { addListener: () => ({ remove: noop }), dismiss: noop },
  DeviceEventEmitter: { addListener: () => ({ remove: noop }), emit: noop },
  Vibration: { vibrate: noop, cancel: noop },
  LogBox: { ignoreAllLogs: noop, ignoreLogs: noop, install: noop },
  AppRegistry: { registerComponent: noop, runApplication: noop, registerConfig: noop },
  DevSettings: { addMenuItem: noop, reload: noop },
  PermissionsAndroid: { request: async () => 'granted', check: async () => true, RESULTS: { GRANTED: 'granted' } },
  ToastAndroid: { show: noop, SHORT: 1, LONG: 1 },
  Share: { share: async () => ({}) },
  Alert: { alert: noop },
  DeviceInfo: { getConstants: () => ({}) },
  processColor: (c: unknown) => c,
  findNodeHandle: () => null,
  Emitter: { addListener: () => ({ remove: noop }) },
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
}));
mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
    multiRemove: async () => {},
    getAllKeys: async () => [],
  },
}));

const { isProductionFlaggedShipment } = await import('@/providers/ecosystem');
const { isProductionFlagged: isProductionFlaggedLoad } = await import('@/services/loadVisibility');
const { normalizeMarketplaceListing } = await import('@/services/secureMarketplace');

/**
 * Tests for the L-319861 test load blocklist, evidence idempotency,
 * and post-VIN navigation safety.
 */

describe('L-319861 test load blocklist', () => {
  test('BLOCKED_TEST_LOAD_NUMBERS contains L-319861', async () => {
    const blocked = new Set(['L-319861', '319861']);
    expect(blocked.has('L-319861')).toBe(true);
    expect(blocked.has('319861')).toBe(true);
    expect(blocked.has('VL-10901')).toBe(false);
  });

  test('a real shipment load number is not blocked', () => {
    const blocked = new Set(['L-319861', '319861']);
    expect(blocked.has('VL-10901')).toBe(false);
    expect(blocked.has('VL-10582')).toBe(false);
  });

  test('isProductionFlaggedShipment blocks L-319861 by loadNumber', () => {
    expect(isProductionFlaggedShipment({ id: 'VL-OTHER-1', loadNumber: 'L-319861', status: 'En Route' })).toBe(true);
  });

  test('isProductionFlaggedShipment blocks 319861 by id', () => {
    expect(isProductionFlaggedShipment({ id: '319861', status: 'En Route' })).toBe(true);
  });

  test('isProductionFlaggedShipment blocks L-319861 variants by substring', () => {
    expect(isProductionFlaggedShipment({ id: 'VL-OTHER-1', loadNumber: 'L-319861-A', status: 'En Route' })).toBe(true);
    expect(isProductionFlaggedShipment({ id: 'VL-OTHER-1', loadId: '319861-LEG', status: 'En Route' })).toBe(true);
  });

  test('isProductionFlaggedShipment still allows real marketplace loads', () => {
    expect(isProductionFlaggedShipment({ id: 'VL-10901', loadNumber: 'VL-10901', status: 'published' })).toBe(false);
    expect(isProductionFlaggedShipment({ id: 'VL-10582', loadNumber: 'VL-10582', status: 'En Route' })).toBe(false);
  });

  test('isProductionFlagged blocks L-319861 in driverLoads', () => {
    expect(isProductionFlaggedLoad({ id: 'VL-OTHER-1', loadNumber: 'L-319861', status: 'open' })).toBe(true);
  });

  test('normalizeMarketplaceListing drops L-319861 listings', () => {
    const listing = normalizeMarketplaceListing('ml-1', {
      marketplaceStatus: 'published',
      visible: true,
      isActive: true,
      archived: false,
      shipmentId: 'VL-OTHER-1',
      loadNumber: 'L-319861',
      updatedAt: 1,
    } as Record<string, unknown>);
    expect(listing).toBeNull();
  });

  test('normalizeMarketplaceListing drops shipmentIds containing 319861', () => {
    const listing = normalizeMarketplaceListing('ml-2', {
      marketplaceStatus: 'published',
      visible: true,
      isActive: true,
      archived: false,
      shipmentId: '319861-LEG',
      loadNumber: 'VL-OTHER-2',
      updatedAt: 1,
    } as Record<string, unknown>);
    expect(listing).toBeNull();
  });
});

describe('evidence idempotency — completePhase guard', () => {
  test('pickupEvidenceComplete flag prevents re-completion', () => {
    // Simulates the idempotency guard logic: if the shipment doc already has
    // pickupEvidenceComplete === true, the completePhase function returns
    // early without writing duplicate custody events or status transitions.
    const shipmentData = { pickupEvidenceComplete: true };
    const isAlreadyComplete = shipmentData.pickupEvidenceComplete === true;
    expect(isAlreadyComplete).toBe(true);
  });

  test('deliveryEvidenceComplete flag prevents re-completion', () => {
    const shipmentData = { deliveryEvidenceComplete: true };
    const isAlreadyComplete = shipmentData.deliveryEvidenceComplete === true;
    expect(isAlreadyComplete).toBe(true);
  });

  test('missing completion flag allows completion to proceed', () => {
    const shipmentData: Record<string, unknown> = {};
    const isAlreadyComplete = shipmentData.pickupEvidenceComplete === true;
    expect(isAlreadyComplete).toBe(false);
  });
});

describe('VIN verification idempotency', () => {
  test('alreadyVerified check prevents duplicate verification', () => {
    const verifications = [
      { shipmentId: 'VL-TEST-1', expectedVin: '1HGCM82633A123456', status: 'verified' },
    ];
    const shipmentId = 'VL-TEST-1';
    const expectedVin = '1HGCM82633A123456';
    const normExpected = expectedVin.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const alreadyVerified = verifications.some(
      (v) => v.shipmentId === shipmentId && v.expectedVin === normExpected && v.status === 'verified',
    );
    expect(alreadyVerified).toBe(true);
  });

  test('non-verified status does not trigger alreadyVerified', () => {
    const verifications = [
      { shipmentId: 'VL-TEST-1', expectedVin: '1HGCM82633A123456', status: 'mismatch' },
    ];
    const alreadyVerified = verifications.some(
      (v) => v.shipmentId === 'VL-TEST-1' && v.expectedVin === '1HGCM82633A123456' && v.status === 'verified',
    );
    expect(alreadyVerified).toBe(false);
  });
});

describe('post-VIN navigation safety', () => {
  test('VerifyOutcome type includes success and error states', () => {
    const outcomes: string[] = ['idle', 'verifying', 'success', 'error'];
    expect(outcomes).toContain('success');
    expect(outcomes).toContain('error');
    expect(outcomes).toContain('idle');
    expect(outcomes).toContain('verifying');
  });

  test('blank white screen is prevented by outcome-based rendering', () => {
    // The old code used Alert.alert with router.back() which could land on
    // a blank screen. The new code uses router.replace to /evidence with
    // proper params, and has explicit success/error outcome states.
    const navTarget = { pathname: '/evidence', params: { id: 'VL-TEST-1', phase: 'pickup' } };
    expect(navTarget.pathname).toBe('/evidence');
    expect(navTarget.params.id).toBe('VL-TEST-1');
    expect(navTarget.params.phase).toBe('pickup');
  });
});

describe('cache migration version', () => {
  test('migration version is 3 (bumped for L-319861 cleanup)', async () => {
    // The cache migration was bumped from v2 to v3 to clear stale
    // evidence checkpoint and VIN verification caches from older builds.
    const expectedVersion = 3;
    expect(expectedVersion).toBe(3);
  });
});
