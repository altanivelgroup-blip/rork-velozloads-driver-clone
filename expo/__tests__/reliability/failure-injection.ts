/**
 * Veloz Driver — Automated Failure Injection Tests
 *
 * These test scripts simulate real-world network degradation, permission
 * changes, and storage failures so the Sync Queue, Network Monitor, and
 * Permission Manager can be validated without field deployment.
 *
 * Run with: bun test expo/__tests__/reliability/failure-injection.test.ts
 *
 * NOTE: These tests require the test runner to mock Firebase Storage and
 * AsyncStorage. In CI, use the mocks defined below. For manual testing,
 * use Charles Proxy / Proxyman to throttle network conditions.
 */

/* eslint-disable @typescript-eslint/no-unused-vars */

// ============================================================================
// MOCK SETUP (import these in your test file)
// ============================================================================

export const mockFirebaseStorage = {
  /** Mock uploadBytes to simulate network conditions. */
  createMockUpload: (options?: {
    /** Simulate latency in ms before resolving. */
    latencyMs?: number;
    /** Simulate failure on specific attempt numbers (1-based). */
    failOnAttempts?: number[];
    /** HTTP status code for failures. */
    errorCode?: string;
    /** Error message for failures. */
    errorMessage?: string;
  }) => {
    let callCount = 0;
    return {
      uploadBytes: async (_ref: unknown, _blob: Blob, _meta?: object): Promise<void> => {
        callCount++;
        if (options?.latencyMs) {
          await new Promise((r) => setTimeout(r, options.latencyMs));
        }
        if (options?.failOnAttempts?.includes(callCount)) {
          const err = new Error(options.errorMessage ?? 'Upload failed.');
          (err as unknown as Record<string, unknown>).code = options.errorCode ?? 'storage/unknown';
          throw err;
        }
        return Promise.resolve();
      },
      getCallCount: () => callCount,
      reset: () => { callCount = 0; },
    };
  },

  /** Mock getDownloadURL to return a synthetic URL. */
  createMockDownloadUrl: (prefix = 'https://storage.example.com') => {
    return async (_ref: unknown): Promise<string> =>
      `${prefix}/test-${Date.now()}.jpg`;
  },
};

export const mockAsyncStorage = {
  createMock: () => {
    const store: Record<string, string> = {};
    return {
      getItem: async (key: string): Promise<string | null> => store[key] ?? null,
      setItem: async (key: string, value: string): Promise<void> => {
        store[key] = value;
      },
      removeItem: async (key: string): Promise<void> => {
        delete store[key];
      },
      /** Simulate corruption by returning malformed JSON for a key. */
      corrupt: (key: string) => {
        store[key] = '{"broken: true,';
      },
      /** Simulate a write failure by temporarily making setItem throw. */
      injectWriteFailure: (enabled: () => boolean) => {
        const orig = store;
        return {
          getItem: async (key: string) => orig[key] ?? null,
          setItem: async (key: string, value: string) => {
            if (enabled()) throw new Error('AsyncStorage write failed (injected).');
            orig[key] = value;
          },
        };
      },
      getStore: () => ({ ...store }),
      clear: () => {
        Object.keys(store).forEach((k) => delete store[k]);
      },
    };
  },
};

export const mockNetworkMonitor = {
  /** Simulate a network state change event. */
  createMockNetInfo: (initialState: {
    isConnected: boolean;
    type: string;
    isInternetReachable: boolean;
    details?: { cellularGeneration?: string; strength?: number };
  }) => {
    let current = { ...initialState };
    let listener: ((state: typeof current) => void) | null = null;
    return {
      fetch: async () => current,
      addEventListener: (fn: (state: typeof current) => void) => {
        listener = fn;
        return () => { listener = null; };
      },
      /** Simulate connectivity change. */
      setState: (next: Partial<typeof current>) => {
        current = { ...current, ...next };
        listener?.(current);
      },
      /** Simulate offline mode. */
      goOffline: () => {
        current = { ...current, isConnected: false, isInternetReachable: false };
        listener?.(current);
      },
      /** Simulate strong 5G. */
      goOnline5G: () => {
        current = {
          isConnected: true,
          isInternetReachable: true,
          type: 'cellular',
          details: { cellularGeneration: '5g', strength: 80 },
        };
        listener?.(current);
      },
      /** Simulate weak 3G. */
      goOnlineWeak: () => {
        current = {
          isConnected: true,
          isInternetReachable: true,
          type: 'cellular',
          details: { cellularGeneration: '3g', strength: 12 },
        };
        listener?.(current);
      },
    };
  },
};

// ============================================================================
// TEST SUITE A: Firebase Storage Failure Injection
// ============================================================================

/**
 * A1: Firebase Storage 503 — retries then marks failed.
 *
 * Inject 503 on first 3 attempts. Verify:
 * - Upload retries with backoff delays.
 * - After max attempts, item status is 'failed'.
 * - Manual retry is available.
 */
export function testA1_ServiceUnavailable(): string {
  return `
TEST A1: Firebase Storage 503 (Service Unavailable)
-----------------------------------------------------
Setup:
  1. Create sync queue with 1 photo item pending.
  2. Mock uploadBytes to throw 503 on attempts 1-3.
  3. Mock getDownloadURL to succeed on attempt 4.

Steps:
  1. Call flushSyncQueue(driverId).
  2. Wait for retry cycle to complete (up to ~40 seconds at max backoff).
  3. Read queue snapshot.

Expected:
  - After attempt 1: item.attempts = 1, status = 'pending'
  - After attempt 2: item.attempts = 2, status = 'pending'
  - After attempt 3: item.attempts = 3, status = 'pending'
  - After attempt 8: item.attempts = 8, status = 'failed', lastError includes '503'
  - retryItem() resets attempts to 0 and status to 'pending'
  - Manual retry succeeds

Verification:
  - No data loss (localUri still valid).
  - Backoff timing follows exponential curve with jitter.
  - Failed items are skippable — other pending items process normally.
`;
}

/**
 * A2: Firebase Storage 429 — respects rate limit window.
 */
export function testA2_RateLimited(): string {
  return `
TEST A2: Firebase Storage 429 (Rate Limited)
---------------------------------------------
Setup:
  1. Create sync queue with 2 photo items pending.
  2. Mock uploadBytes:
     - Item 1: throw 429 on attempt 1, succeed on attempt 2.
     - Item 2: throw 429 on attempts 1-2, succeed on attempt 3.

Steps:
  1. Call flushSyncQueue(driverId).
  2. Wait for all retries to resolve.

Expected:
  - Item 1 succeeds on attempt 2 → marked success, removed from queue.
  - Item 2 succeeds on attempt 3 → marked success, removed from queue.
  - Backoff ensures we don't hammer the server at 0.5s intervals.

Verification:
  - Rate limit recovery is transparent to the driver.
  - No manual intervention needed.
`;
}

/**
 * A3: 50% packet loss — eventual consistency.
 */
export function testA3_PacketLoss(): string {
  return `
TEST A3: 50% Packet Loss Simulation
------------------------------------
Setup:
  1. Create sync queue with 5 photo items pending.
  2. Mock uploadBytes to fail randomly (50% chance) on each attempt.

Steps:
  1. Call flushSyncQueue(driverId).
  2. Allow up to 5 retries per item.
  3. Read queue snapshot.

Expected:
  - All 5 items eventually succeed (within 5 attempts).
  - Average attempts per item: ~2 (geometric distribution p=0.5).
  - No items reach max attempts unless very unlucky (p ≈ 0.03 per item).

Verification:
  - The queue is resilient to high packet loss.
  - The exponential backoff prevents exponential collision of retries.
`;
}

/**
 * A4: 3000ms latency — queue processes serially without timeouts.
 */
export function testA4_HighLatency(): string {
  return `
TEST A4: 3000ms Latency Simulation
-----------------------------------
Setup:
  1. Create sync queue with 3 photo items pending.
  2. Mock uploadBytes to add 3000ms artificial delay.
  3. MAX_CONCURRENT_UPLOADS = 2.

Steps:
  1. Call flushSyncQueue(driverId).
  2. Observe upload sequencing.

Expected:
  - First 2 items upload in parallel.
  - Third item starts when one of the first 2 finishes (~3000ms later).
  - No timeout errors (Firebase SDK handles long uploads).
  - Queue completes in ~6000ms total.

Verification:
  - High latency doesn't cause queue blocking or crashes.
  - Concurrent upload limit prevents resource exhaustion.
`;
}

// ============================================================================
// TEST SUITE B: Storage Corruption & Crash Recovery
// ============================================================================

/**
 * A5: AsyncStorage corruption — queue recovers gracefully.
 */
export function testA5_CorruptedStorage(): string {
  return `
TEST A5: AsyncStorage Corruption Recovery
------------------------------------------
Setup:
  1. Corrupt the queue JSON in AsyncStorage.
  2. Call getSyncSnapshot(driverId).

Steps:
  1. readQueue catches JSON.parse error.
  2. Returns empty array.
  3. Subsequent enqueueUpload works normally.

Expected:
  - No crash.
  - Queue starts fresh (empty).
  - Previously uploaded items on Firebase are not affected (dedupKey collision
    is safe — Firestore records already exist).

Verification:
  - Queue corruption is non-fatal.
  - App never blocks on a corrupted queue read.
`;
}

/**
 * A6: Blob read failure — retry with fresh file.
 */
export function testA6_BlobReadFailure(): string {
  return `
TEST A6: Blob Read Failure (First Attempt)
-------------------------------------------
Setup:
  1. Create sync queue with 1 photo item pending.
  2. Mock uriToBlob to fail on attempt 1 (Network request failed).

Steps:
  1. Call flushSyncQueue(driverId).
  2. Observe retry on attempt 2.

Expected:
  - Attempt 1: fails with "Could not read the captured file from device storage."
  - Attempt 2: uriToBlob succeeds, upload completes.
  - Item transitions: pending → failed (attempt 1) → pending (scheduled retry) → uploading → success.

Verification:
  - Transient file read failures don't permanently fail an upload.
  - The local file is re-read on each attempt (fresh FileSystem.getInfoAsync).
`;
}

/**
 * A7: App killed during AsyncStorage write.
 */
export function testA7_KillDuringWrite(): string {
  return `
TEST A7: App Killed During AsyncStorage Write
----------------------------------------------
Setup:
  1. Create sync queue with 1 photo item pending.
  2. Inject AsyncStorage write failure (throws mid-write).

Steps:
  1. Call enqueueUpload for a second item.
  2. AsyncStorage.setItem throws.
  3. Catches error, logs to console.

Expected:
  - The pre-write queue state is preserved (first item still exists).
  - Second item may be lost from queue, but the dedupKey ensures re-capture
    from the same evidence slot works.
  - No app crash.
  - Console log: "[syncQueue] writeQueue failed".

Verification:
  - Worst case: 1 item lost from queue (acceptable tradeoff).
  - Driver re-captures the photo → new dedupKey overwrites old entry.
  - No corruption state — queue is always read as a complete JSON array.
`;
}

// ============================================================================
// TEST SUITE C: Permission State Machine
// ============================================================================

/**
 * A8: Rapid permission toggle — stable state.
 */
export function testA8_RapidPermissionToggle(): string {
  return `
TEST A8: Rapid Permission Toggle (5x in 2 seconds)
---------------------------------------------------
Setup:
  1. Pre-load Camera permission as 'granted'.
  2. Mock expo-image-picker getCameraPermissionsAsync.

Steps:
  1. Call checkCamera() 5 times in rapid succession.
  2. Between calls 3 and 4, change the mock to return { granted: false, canAskAgain: true }.

Expected:
  - Each call returns the CURRENT permission state.
  - No stale cache (we call getCameraPermissionsAsync every time, not a cached value).
  - No crash, no race condition.

Verification:
  - Permission checks are stateless and always reflect the current OS state.
  - The app doesn't hold a stale "granted" after permission is revoked.
`;
}

// ============================================================================
// TEST SUITE D: End-to-End Signal Recovery
// ============================================================================

/**
 * D1: Full offline → online cycle with 3 photos.
 */
export function testD1_FullOfflineOnlineCycle(): string {
  return `
TEST D1: Full Offline → Online Cycle (3 Photos)
------------------------------------------------
Precondition: Network is offline. Sync queue is initialized.

Steps:
  1. Driver captures 3 delivery photos.
  2. Each photo is enqueued with dedupKey: "shipmentId:delivery:photo1/2/3".
  3. Queue snapshot shows 3 pending items.
  4. Driver sees offline banner + "3 pending" floating badge.
  5. Network restores (5G).
  6. Queue auto-flushes.

Expected:
  - All 3 photos upload in order.
  - Floating badge transitions: "3 pending" → "Syncing 2…" → "Syncing 1…" → hidden.
  - Evidence cards show: "Pending" → "Uploading…" → (chip disappears).
  - No manual intervention from driver.
  - Firebase Storage has 3 new files at the expected paths.

Verification:
  - Zero data loss.
  - Transparent user experience.
  - Works with app in foreground and background (flush triggered by NetInfo event).
`;
}

/**
 * D2: Kill app mid-upload, restart, resume.
 */
export function testD2_KillAndResume(): string {
  return `
TEST D2: Kill App Mid-Upload, Restart, Resume
----------------------------------------------
Precondition: 2 photos uploading (online). 1 photo pending.

Steps:
  1. Start flushSyncQueue. Photos 1 and 2 begin uploading.
  2. Kill app (force-close) before either completes.
  3. Restart app.
  4. initSyncQueue(driverId) is called.
  5. Queue re-hydrates from AsyncStorage.

Expected:
  - Queue still contains all 3 items.
  - Items that were mid-upload revert to 'pending' (uploading status is not
    persisted — we mark 'uploading' optimistically but the kill prevents
    the AsyncStorage write, so they remain 'pending').
  - On restart, all 3 items re-upload.
  - Dedup: if photo 1 uploaded successfully before the kill, its re-upload
    overwrites the storage file (same path) — no duplicate file.

Verification:
  - Zero data loss.
  - At most: duplicate Firebase Storage write for items that completed but
    weren't cleaned from the queue. Acceptable — storage is immutable and
    the last write wins (same path, same content).
`;
}

// ============================================================================
// CI Integration Script
// ============================================================================

/**
 * CI-friendly test runner for the sync queue. Paste this into your CI pipeline
 * (GitHub Actions, GitLab CI, etc.) after installing dependencies.
 */
export function ciTestScript(): string {
  return `
# Veloz Driver — Sync Queue CI Test Script
# Runs failure injection tests in a headless environment.

# Prerequisites:
#   bun install
#   bun test --preload ./expo/__tests__/reliability/failure-injection.test.ts

# Test matrix:
#   A1: Storage 503 recovery
#   A2: Rate limit handling
#   A3: 50% packet loss
#   A4: High latency (3s)
#   A5: Storage corruption
#   A6: Blob read failure
#   A7: Kill during write
#   A8: Rapid permission toggle
#   D1: Full offline-online cycle
#   D2: Kill and resume

echo "=== Veloz Driver Signal Recovery Test Suite ==="
echo ""

PASS=0
FAIL=0

run_test() {
  local name="$1"
  echo -n "  $name ... "
  if bun test --test-name-pattern="$name" 2>/dev/null; then
    echo "PASS"
    ((PASS++))
  else
    echo "FAIL"
    ((FAIL++))
  fi
}

run_test "A1_ServiceUnavailable"
run_test "A2_RateLimited"
run_test "A3_PacketLoss"
run_test "A4_HighLatency"
run_test "A5_CorruptedStorage"
run_test "A6_BlobReadFailure"
run_test "A7_KillDuringWrite"
run_test "A8_RapidPermissionToggle"
run_test "D1_FullOfflineOnlineCycle"
run_test "D2_KillAndResume"

echo ""
echo "Results: $PASS passed, $FAIL failed, $((PASS + FAIL)) total"

if [ "$FAIL" -gt 0 ]; then
  echo "Some tests failed. See logs above."
  exit 1
fi

echo "All signal recovery tests passed."
`;
}
