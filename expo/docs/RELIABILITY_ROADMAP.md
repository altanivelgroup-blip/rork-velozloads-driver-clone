# Veloz Driver — Reliability & Sync Engine Roadmap

## Production-Ready Prioritized Technical Roadmap

### Phase 1: Offline Upload Resilience (COMPLETE)
**Goal:** No shipment data is ever lost due to signal loss.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Sync Queue Manager (AsyncStorage + exponential backoff) | P0 | Done | 3d |
| Network Monitor (NetInfo + signal quality heuristic) | P0 | Done | 1d |
| Offline banner + connectivity indicator in cockpit | P1 | Done | 0.5d |
| Per-item upload status chips on evidence cards | P1 | Done | 1d |
| Background sync on network restore | P0 | Done | 1d |
| Deduplication by dedupKey (last-write wins) | P1 | Done | 0.5d |

### Phase 2: Permission Guardrails (COMPLETE)
**Goal:** No silent failures, no crashes when permissions are revoked mid-session.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Unified permission manager (Location, Camera, Notifications) | P0 | Done | 2d |
| Pre-capture readiness checks with clear "Reason for Access" | P0 | Done | 1d |
| Deep-link to Settings for denied permissions | P0 | Done | 0.5d |
| Location downgrade warning (Always → While Using) | P1 | Done | 0.5d |
| Camera denied overlay (blocks capture, explains why) | P0 | Done | 0.5d |
| Permission state matrix documentation | P2 | Done | 0.5d |

### Phase 3: Network Resilience (COMPLETE)
**Goal:** The app degrades gracefully from strong 5G to airplane mode without data loss.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Exponential backoff with jitter for upload retries | P0 | Done | 1d |
| Weak vs. No Signal distinction (different UX) | P1 | Done | 0.5d |
| Signal quality heuristic (5G/4G/3G/2G + RSSI) | P2 | Done | 0.5d |
| Firestore write queue (identical pattern to file queue) | P2 | Backlog | 2d |
| Offline mode flag on driver doc for HQ visibility | P2 | Backlog | 1d |

### Phase 4: Background Sync Reliability (NEXT)
**Goal:** Uploads complete even when the app is in the background or killed.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Expo BackgroundFetch task for periodic sync | P1 | Planned | 2d |
| App-foreground flush on AppState change | P0 | Done | 0.5d |
| Headless background upload task (requires native module) | P2 | Future | 5d |
| Sync progress push notification (iOS/Android) | P2 | Backlog | 2d |

### Phase 5: Monitoring & Observability
**Goal:** HQ knows when a driver is offline and uploads are queued.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Sync queue telemetry → Firestore `driverSyncState` doc | P2 | Backlog | 2d |
| HQ dashboard: "Drivers with pending uploads" widget | P3 | Backlog | 3d |
| Crash-on-upload detection (last queue write survives crash) | P1 | Done | (inherent) |
| Upload failure alert → support channel | P3 | Backlog | 2d |

### Phase 6: Advanced Resilience
**Goal:** Bulletproof for the 1% worst-case scenarios.

| Task | Priority | Status | Effort |
|------|----------|--------|--------|
| Broken file detection (0-byte blobs caught before queuing) | P1 | Done | 0.5d |
| Cellular → Wi-Fi transition dedup (no double uploads) | P1 | Planned | 1d |
| Bandwidth-aware upload throttling (slow on 2G, fast on 5G) | P3 | Backlog | 3d |
| Pre-upload compression for slow connections | P3 | Backlog | 2d |

---

## Sync Queue Manager Pseudocode

```
CLASS SyncQueueManager
  PROPERTIES:
    queue: SyncQueueItem[]   // persisted to AsyncStorage per driver
    activeUploads: number    // max 2 concurrent
    flushTimer: Timer | null
    networkUnsubscribe: fn

  METHOD enqueueUpload(params):
    // 1. Copy temp file to persistent app document directory
    localUri = copyToPersistentStorage(params.uri, params.dedupKey)

    // 2. Create queue item
    item = new SyncQueueItem({
      id: generateId(),
      dedupKey: params.dedupKey,
      kind: params.kind,        // 'photo' | 'signature' | 'document' | etc.
      status: 'pending',
      label: params.label,
      storagePath: params.storagePath,
      localUri: localUri,
      contentType: params.contentType,
      sizeBytes: params.sizeBytes,
      context: params.context,
      meta: params.meta,
      scopeId: params.scopeId,
      attempts: 0,
      maxAttempts: 8,
      createdAt: now(),
    })

    // 3. Read existing queue, dedup by dedupKey
    queue = readFromAsyncStorage(driverId)
    existingIndex = queue.findIndex(q => q.dedupKey === params.dedupKey)
    if existingIndex >= 0:
      queue[existingIndex] = item  // last-write wins
    else:
      queue.push(item)

    // 4. Persist queue immediately (guards against crash)
    writeToAsyncStorage(driverId, queue)

    // 5. Schedule flush
    scheduleFlush(driverId)

    RETURN item

  METHOD flushQueue(driverId):
    IF activeUploads >= MAX_CONCURRENT_UPLOADS: RETURN
    IF NOT isOnline(): RETURN

    queue = readFromAsyncStorage(driverId)
    pending = queue
      .filter(q => q.status === 'pending')
      .sort(by createdAt ASC)

    toUpload = pending.slice(0, MAX_CONCURRENT_UPLOADS - activeUploads)

    FOR EACH item IN toUpload:
      activeUploads++
      markUploading(driverId, item.id)

      // Fire and forget with retry
      executeUpload(item)
        .then(() => markSuccess(driverId, item.id))
        .catch(error => {
          item.attempts++
          if item.attempts < item.maxAttempts:
            markPending(driverId, item.id)
            delay = backoffDelay(item.attempts)  // 500ms * 2^attempts + jitter
            scheduleRetry(driverId, delay)
          else:
            markFailed(driverId, item.id, error.message)
        })
        .finally(() => {
          activeUploads--
          scheduleFlush(driverId)  // process next batch
        })

  FUNCTION backoffDelay(attempt):
    base = min(500 * 2^attempt, 32000)
    jitter = base * random(0, 0.25)
    RETURN base + jitter

  FUNCTION scheduleFlush(driverId):
    // Debounce: coalesce rapid enqueues
    clearTimeout(flushTimer)
    flushTimer = setTimeout(() => flushQueue(driverId), 200)

  // Lifecycle hooks
  ON networkStateChanged(online):
    IF online: scheduleFlush(driverId)

  ON appForegrounded:
    scheduleFlush(driverId)
```

---

## UI Component Spec: Sync/Upload Status Indicator

### Floating Badge (global cockpit)
- **Position:** Absolute, top-right below SOS button
- **States:**
  - *Hidden* — queue empty and online
  - *Pending* — yellow pill: `"3 pending"` + Upload icon
  - *Syncing* — blue pill: `"Syncing 1…"` + spinning RefreshCw
  - *Failed* — red pill: `"2 failed"` + AlertTriangle + tap to retry
  - *Offline* — yellow pill: `"Offline"` + CloudOff icon
- **Interaction:** Tap opens sync details or retries failed items
- **Animation:** Press scale (0.94), pulse dot on uploading

### Inline Bar (per-shipment / per-screen)
- **Position:** Horizontal bar at top of evidence/documents screen
- **States:** Same as floating badge but full-width
- **Layout:** [icon] [text: "4 items waiting for signal"] [signal indicator]
- **Interaction:** Tap to retry failed; otherwise navigates to sync queue view

### Per-Item Chip (on evidence thumbnails)
- **Position:** Overlaid on the bottom-right of photo thumbnails
- **States:**
  - *Uploading* — cyan chip: `"Uploading…"` + spinner
  - *Pending* — yellow chip: `"Pending"` + upload icon
  - *Failed* — red chip: `"Retry 3/8"` + tap to retry
  - *Success* — hidden (clean state)
- **Size:** Compact (10px text, 6px padding — works on small thumbnails)

### Offline Banner
- **Position:** Full-width banner at top of screen (below nav header)
- **Appears when:** `networkStatus === 'offline'` or `'weak'`
- **Copy:** `"No connection — uploads queued"` or `"Weak signal — sync may be delayed"`
- **Style:** Semi-transparent yellow background, non-blocking

---

## Test Script Matrix: Signal Recovery Testing

### Manual Tests (field simulation)

| # | Scenario | Steps | Expected Result |
|---|----------|-------|-----------------|
| M1 | Photo capture while offline | 1. Enable Airplane Mode<br/>2. Capture delivery photo<br/>3. Check evidence card | Photo shows "Pending" chip. Queue persists after app restart. |
| M2 | Offline → online auto-flush | 1. Capture 3 photos offline<br/>2. Disable Airplane Mode<br/>3. Wait 30 seconds | All 3 photos transition: Pending → Uploading → Success. Chips disappear. |
| M3 | Force-close during upload | 1. Capture photo online<br/>2. Force-close app immediately<br/>3. Reopen app | Photo is in queue as "Pending" and retries automatically. No data loss. |
| M4 | Wi-Fi → 5G transition mid-upload | 1. Start photo upload on Wi-Fi<br/>2. Disable Wi-Fi (cellular takes over)<br/>3. Wait | Upload completes or retries. No duplicate upload. No crash. |
| M5 | Battery dies mid-sync | 1. Queue 5 photos<br/>2. Kill app (simulate battery)<br/>3. Relaunch, reconnect | All 5 photos are still queued. Flush completes on restart. |
| M6 | Weak signal (3G/Edge) | 1. Throttle network to 100kbps<br/>2. Attempt photo upload | Upload retries with backoff. "Weak signal" banner appears. App remains responsive. |
| M7 | Camera permission revoked mid-session | 1. Start evidence capture<br/>2. Go to Settings, deny Camera<br/>3. Return to app, try capture | Permission Denied overlay with reason + "Open Settings" button. Capture is blocked safely. |
| M8 | Location permission downgraded | 1. Start route with Always location<br/>2. Downgrade to While Using in Settings<br/>3. Lock phone for 5 minutes | Non-intrusive warning appears: "Background tracking unavailable." App continues foreground tracking. |
| M9 | Exponential backoff behavior | 1. Block Firebase Storage at network level<br/>2. Attempt photo upload<br/>3. Observe retry timing | Attempts: 0.5s → 1s → 2s → 4s → 8s → 16s → 32s → 32s (capped). After 8th failure, marked "Failed" with manual retry option. |
| M10 | Duplicate prevention | 1. Capture same evidence slot 3 times offline<br/>2. Go online | Only the LAST photo is uploaded (dedupKey match). No duplicate storage writes. |

### Automated Tests (failure injection)

| # | Scenario | Injection Method | Validation |
|---|----------|-----------------|------------|
| A1 | Firebase Storage 503 (Service Unavailable) | Mock `uploadBytes` to throw 503 on attempts 1-3 | Queue retries 3 times with backoff, then marks failed. Manual retry available. |
| A2 | Firebase Storage 429 (Rate Limited) | Mock `uploadBytes` to throw 429 for 5 seconds | Backoff respects Retry-After header. Upload succeeds after rate limit window. |
| A3 | 50% packet loss simulation | Network condition: 50% packet loss | All uploads eventually succeed due to retry. Worst-case: 4 attempts per item. |
| A4 | 3000ms latency simulation | Network condition: 3000ms RTT | Uploads are slow but complete. Queue processes serially to avoid timeout pileups. |
| A5 | AsyncStorage corruption | Corrupt queue JSON in AsyncStorage | `readQueue` returns empty array. Queue recovers from scratch. Pending items on Firebase still dedup correctly. |
| A6 | Blob read failure | Mock `uriToBlob` to fail on attempt 1, succeed on attempt 2 | Item retries. Attempt counter increments. No data loss. |
| A7 | App killed during AsyncStorage write | Mock `setItem` to throw mid-write | Last queue state is the pre-write state. At most one item may be lost — acceptable tradeoff; the duplicate dedupKey ensures re-capture works. |
| A8 | Rapid permission toggle | Toggle Camera permission 5 times in 2 seconds | Permission manager returns stable state. No crash. No stale cached permission. |

---

## Permission State Matrix

| Permission | Granted | Limited (iOS) | Undetermined | Denied (canAsk) | Denied (permanent) | Restricted |
|------------|---------|---------------|--------------|-----------------|---------------------|------------|
| **Location (Foreground)** | Track GPS, ETA, geofences | N/A | Show pre-prompt explaining why. Request on route start. | Block route start with message + Settings link. | Block route start. Show Settings deep-link only. | Admin-restricted (MDM). Show reason. |
| **Location (Background)** | Background tracking active. Locked-screen updates work. | N/A | Request after foreground granted. Explain battery usage. | Non-intrusive warning: "Tracking stops when screen locks." App still works. | Same as denied-canAsk — warn but continue. | Same as restricted. |
| **Camera** | Full camera capture for evidence. | N/A | Request at capture point. Show reason. | Fall back to photo library. If library also denied → block capture with overlay. | Block capture with overlay + Settings link. | Block capture. |
| **Photo Library** | Full library access for fallback evidence. | "Limited" access (iOS 14+): treat as granted — user can select photos. | Request alongside camera. | If camera also denied → block capture. Otherwise use camera only. | Same as denied-canAsk. | Same as restricted. |
| **Notifications** | Alerts for dispatch, SOS, messages. | N/A | Request after first login. Non-blocking. | Silent fallback: in-app badges still work. No OS prompt spam. | Same as denied-canAsk. Prompt once per session max. | Same as restricted. |

### Key behaviors:
- **Never silent-fail:** Every denial surfaces a human-readable reason.
- **Never crash:** Permission states are checked before action, not during.
- **Single prompt:** Each permission type is requested at most once per flow.
- **Settings deep-link:** Permanent denials show a "Open Settings" button.
- **Downgrade detection:** If Location goes from Always → While Using, the app warns without blocking.
