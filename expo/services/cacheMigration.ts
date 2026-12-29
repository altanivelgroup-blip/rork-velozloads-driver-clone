import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Versioned one-time cache migration. Removes obsolete operational state keys
 * that may have been written by older app builds (TestFlight / APK) carrying
 * mock or stale shipment/trip/duty data.
 *
 * Only targets confirmed obsolete cache namespaces — never touches auth
 * credentials, user preferences, or legitimate operational state.
 *
 * The migration runs once per version bump. After clearing stale keys it
 * records the migration version so subsequent launches skip the cleanup.
 */

const MIGRATION_KEY = 'velozloads.cacheMigration.version';
const CURRENT_MIGRATION_VERSION = 3;

/**
 * Obsolete AsyncStorage key prefixes that may carry stale mock operational
 * data from older builds. Each is scoped per-user (uid suffix), so we use
 * getAllKeys to discover and remove any matching keys.
 */
const OBSOLETE_KEY_PATTERNS: RegExp[] = [
  // Old driver duty mode cache (pre-reset) that may hold 'en-route' from mock
  /^velozloads\.dutyMode\.v1\./,
  // Old hidden load IDs that may reference mock loads
  /^velozloads\.hiddenLoadIds\.v1\./,
  // Legacy read-state that may carry unread badges for mock shipments
  /^velozdrive:readState:/,
  // Stale evidence checkpoint cache from older builds that may reference L-319861
  /^velozloads\.evidenceCheckpoint\./,
  // Stale VIN verification local cache from older builds
  /^velozloads\.vinVerif\./,
];

/**
 * Run the versioned cache migration. Safe to call on every app launch —
 * it short-circuits when the stored migration version matches or exceeds
 * CURRENT_MIGRATION_VERSION.
 */
export async function runCacheMigration(): Promise<void> {
  try {
    const stored = await AsyncStorage.getItem(MIGRATION_KEY);
    const storedVersion = stored ? Number(stored) : 0;
    if (storedVersion >= CURRENT_MIGRATION_VERSION) return;

    // Discover and remove obsolete keys matching the patterns above.
    const allKeys = await AsyncStorage.getAllKeys();
    const keysToRemove: string[] = [];
    for (const key of allKeys) {
      if (typeof key === 'string' && OBSOLETE_KEY_PATTERNS.some((p) => p.test(key))) {
        keysToRemove.push(key);
      }
    }
    if (keysToRemove.length > 0) {
      await AsyncStorage.multiRemove(keysToRemove);
      console.log(
        `[cacheMigration] v${CURRENT_MIGRATION_VERSION}: removed ${keysToRemove.length} stale keys`,
      );
    } else {
      console.log(
        `[cacheMigration] v${CURRENT_MIGRATION_VERSION}: no stale keys found`,
      );
    }

    // Record the migration version so we don't repeat the cleanup.
    await AsyncStorage.setItem(MIGRATION_KEY, String(CURRENT_MIGRATION_VERSION));
  } catch (e) {
    console.log('[cacheMigration] failed', e);
  }
}
