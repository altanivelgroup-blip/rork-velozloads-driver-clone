import { mock } from 'bun:test';

/**
 * Installed before every test file. Bun mocks are process-global, so a narrow
 * react-native stub in one file otherwise hides named exports the next file needs.
 */
const noop = () => {};

(globalThis as { __DEV__?: boolean }).__DEV__ = true;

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

mock.module('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
  AppState: { addEventListener: () => ({ remove: noop }) },
  Linking: { openURL: async () => {}, addEventListener: () => ({ remove: noop }) },
  NativeModules: {},
  TurboModuleRegistry: { get: () => undefined, getEnforcing: () => undefined },
  NativeEventEmitter: function NativeEventEmitter() {
    return { addListener: () => ({ remove: noop }), removeListeners: noop };
  },
  PixelRatio: { get: () => 1, getFontScale: () => 1, roundToNearestPixel: (n: number) => n },
  Dimensions: { get: () => ({ width: 390, height: 844 }), addEventListener: () => ({ remove: noop }) },
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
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
