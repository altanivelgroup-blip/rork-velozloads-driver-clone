import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { isOnline, onNetworkChange, type NetworkSnapshot } from '@/services/networkMonitor';
import { getFirebaseStorage } from '@/services/firebase';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { AttachmentContext, CaptureMeta, OperationalAttachment } from '@/services/operationalUpload';

/**
 * VelozLoads Driver — Offline-First Sync Queue Manager.
 *
 * Every operational upload (photos, signatures, documents, SOS evidence) is
 * saved locally first via AsyncStorage + expo-file-system, then queued for
 * background sync. This ensures NO shipment data is lost if the app is killed
 * while offline, and provides transparent upload status to the driver.
 *
 * Architecture:
 *   - Queue items are persisted to AsyncStorage under a per-driver key.
 *   - Binary blobs (camera captures) are copied to the app's document directory
 *     before the queue entry is written, so the file lives past the camera
 *     picker's temp URI.
 *   - Retry uses exponential backoff with jitter (500ms → 32s max, x2 each
 *     attempt, capped at 8 retries before marking "failed" for manual retry).
 *   - On network restore (online event) or app foreground, the queue flushes
 *     automatically from oldest to newest.
 *   - Deduplication: items with the same `dedupKey` are merged (last-write
 *     wins) so rapid retakes of the same evidence slot don't double-upload.
 */

/* ---------- types ---------- */

export type SyncItemKind =
  | 'photo'
  | 'signature'
  | 'document'
  | 'message-attachment'
  | 'sos-evidence';

export type SyncItemStatus = 'pending' | 'uploading' | 'success' | 'failed';

export type SyncQueueItem = {
  /** Stable client-generated id (crypto.randomUUID() equivalent). */
  id: string;
  /** Deduplication key — e.g. `shipmentId:slot:phase` or `sosId:type`. */
  dedupKey: string;
  kind: SyncItemKind;
  status: SyncItemStatus;
  /** Human label shown in the UI (e.g. "Delivery photo", "POD signature"). */
  label: string;
  /** The Firebase Storage path this item will write to. */
  storagePath: string;
  /** Local file URI (copied to app documents dir for persistence). */
  localUri: string;
  /** Blob content type. */
  contentType: string;
  /** Blob size in bytes (known pre-upload). */
  sizeBytes: number;
  /** ISO timestamp of capture. */
  capturedAt: string;
  /** Attachment context for intelligence tagging on upload. */
  context: AttachmentContext;
  /** GPS + device capture metadata. */
  meta: CaptureMeta | null;
  /** Shipment or SOS ID for scoped status reporting. */
  scopeId: string;
  /** Retry counter. */
  attempts: number;
  /** Max retries before marking failed (manual retry still possible). */
  maxAttempts: number;
  /** Last error message if status === 'failed'. */
  lastError?: string | null;
  /** ISO timestamp of last retry attempt. */
  lastAttemptAt?: string | null;
  /** ISO timestamp of queue entry creation. */
  createdAt: string;
};

export type SyncQueueSnapshot = {
  items: SyncQueueItem[];
  pending: number;
  uploading: number;
  failed: number;
  total: number;
};

const QUEUE_KEY_PREFIX = 'velozloads.syncQueue.v2.';
const MAX_RETRIES = 8;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 32000;
const MAX_CONCURRENT_UPLOADS = 2;

let activeUploads = 0;
let queueDirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let networkUnsubscribe: (() => void) | null = null;

/* ---------- jitter ---------- */

/** Random jitter between 0 and 25% of the delay to avoid thundering herd. */
function jitter(delayMs: number): number {
  return delayMs + Math.random() * delayMs * 0.25;
}

function backoffDelay(attempt: number): number {
  const raw = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  return jitter(raw);
}

/* ---------- storage helpers ---------- */

function queueKey(driverId: string): string {
  return `${QUEUE_KEY_PREFIX}${driverId}`;
}

async function readQueue(driverId: string): Promise<SyncQueueItem[]> {
  try {
    const raw = await AsyncStorage.getItem(queueKey(driverId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed as SyncQueueItem[];
  } catch (e) {
    console.log('[syncQueue] readQueue failed', e);
  }
  return [];
}

async function writeQueue(driverId: string, items: SyncQueueItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(queueKey(driverId), JSON.stringify(items));
  } catch (e) {
    console.log('[syncQueue] writeQueue failed', e);
  }
}

/** Copy a temp camera URI to the app's document directory for persistence. */
async function persistLocalFile(uri: string, dedupKey: string): Promise<string> {
  try {
    const ext = uri.split('.').pop()?.toLowerCase() ?? 'jpg';
    const safeKey = dedupKey.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dest = `${(FileSystem as unknown as { documentDirectory: string }).documentDirectory}veloz-sync/${safeKey}.${ext}`;
    // Ensure directory exists.
    const dir = dest.substring(0, dest.lastIndexOf('/'));
    const dirInfo = await FileSystem.getInfoAsync(dir);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
    await FileSystem.copyAsync({ from: uri, to: dest });
    return dest;
  } catch (e) {
    console.log('[syncQueue] persistLocalFile failed, falling back to original URI', e);
    // If copy fails, return the original URI — the blob may still be readable.
    return uri;
  }
}

/* ---------- id helpers ---------- */

function generateId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return `${timestamp}-${random}`;
}

/* ---------- queue operations ---------- */

export function buildSnapshot(items: SyncQueueItem[]): SyncQueueSnapshot {
  const pending = items.filter((i) => i.status === 'pending').length;
  const uploading = items.filter((i) => i.status === 'uploading').length;
  const failed = items.filter((i) => i.status === 'failed').length;
  return { items, pending, uploading, failed, total: items.length };
}

/**
 * Enqueue an upload. If a matching dedupKey exists, replace it (last-write wins).
 * The local file is persisted before the queue entry to guarantee survival.
 */
export async function enqueueUpload(params: {
  driverId: string;
  dedupKey: string;
  kind: SyncItemKind;
  label: string;
  storagePath: string;
  localUri: string;
  contentType: string;
  sizeBytes: number;
  capturedAt: string;
  context: AttachmentContext;
  meta: CaptureMeta | null;
  scopeId: string;
}): Promise<SyncQueueItem> {
  const persistentUri = await persistLocalFile(params.localUri, params.dedupKey);
  const item: SyncQueueItem = {
    id: generateId(),
    dedupKey: params.dedupKey,
    kind: params.kind,
    status: 'pending',
    label: params.label,
    storagePath: params.storagePath,
    localUri: persistentUri,
    contentType: params.contentType,
    sizeBytes: params.sizeBytes,
    capturedAt: params.capturedAt,
    context: params.context,
    meta: params.meta,
    scopeId: params.scopeId,
    attempts: 0,
    maxAttempts: MAX_RETRIES,
    createdAt: new Date().toISOString(),
  };

  const queue = await readQueue(params.driverId);
  // Dedup: replace any item with the same dedupKey.
  const idx = queue.findIndex((q) => q.dedupKey === params.dedupKey);
  if (idx >= 0) {
    // Preserve the old item's createdAt for fairness in sort order.
    item.createdAt = queue[idx].createdAt;
    queue[idx] = item;
  } else {
    queue.push(item);
  }

  await writeQueue(params.driverId, queue);
  scheduleFlush(params.driverId);
  return item;
}

/** Mark a queue item as 'uploading'. */
async function markUploading(driverId: string, itemId: string): Promise<void> {
  const queue = await readQueue(driverId);
  const item = queue.find((q) => q.id === itemId);
  if (!item) return;
  item.status = 'uploading';
  item.lastAttemptAt = new Date().toISOString();
  await writeQueue(driverId, queue);
}

/** Mark a queue item as 'success' and remove it. */
async function markSuccess(driverId: string, itemId: string): Promise<void> {
  let queue = await readQueue(driverId);
  queue = queue.filter((q) => q.id !== itemId);
  await writeQueue(driverId, queue);
}

/** Mark a queue item as 'failed' with error details. */
async function markFailed(driverId: string, itemId: string, error: string): Promise<void> {
  const queue = await readQueue(driverId);
  const item = queue.find((q) => q.id === itemId);
  if (!item) return;
  item.lastError = error;
  item.lastAttemptAt = new Date().toISOString();
  if (item.attempts >= item.maxAttempts) {
    item.status = 'failed';
  } else {
    item.status = 'pending'; // will be retried
  }
  await writeQueue(driverId, queue);
}

/* ---------- upload executor ---------- */

async function executeUpload(item: SyncQueueItem): Promise<OperationalAttachment> {
  // Dynamic import to avoid circular dependency with operationalUpload.
  const { uriToBlob, inferAttachmentIntelligence } = await import('@/services/operationalUpload');
  const storage = getFirebaseStorage();
  const blob = await uriToBlob(item.localUri);
  if (!blob || blob.size === 0) {
    throw new Error('The captured image was empty — please retake the photo.');
  }
  const fileRef = ref(storage, item.storagePath);
  await uploadBytes(fileRef, blob, { contentType: item.contentType });
  const url = await getDownloadURL(fileRef);
  const intelligence = inferAttachmentIntelligence(item.context, item.storagePath);
  return {
    url,
    storagePath: item.storagePath,
    contentType: item.contentType,
    sizeBytes: blob.size ?? item.sizeBytes,
    capturedAt: item.capturedAt,
    intelligence,
  };
}

/* ---------- flush logic ---------- */

/**
 * Flush all pending items in the queue. Called on network restore, app
 * foreground, and after enqueuing new items.
 *
 * Concurrency: max MAX_CONCURRENT_UPLOADS at a time. Items are processed
 * oldest-first. Failed items (exhausted retries) are skipped until manual
 * retry.
 */
export async function flushSyncQueue(driverId: string): Promise<SyncQueueSnapshot> {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    return buildSnapshot(await readQueue(driverId));
  }

  const queue = await readQueue(driverId);
  const pending = queue
    .filter((q) => q.status === 'pending')
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  if (pending.length === 0) return buildSnapshot(queue);

  const online = isOnline();
  if (!online) return buildSnapshot(queue);

  const toProcess = pending.slice(0, MAX_CONCURRENT_UPLOADS - activeUploads);

  for (const item of toProcess) {
    activeUploads++;
    await markUploading(driverId, item.id);

    // Fire-and-forget each upload; capture errors and mark accordingly.
    (async () => {
      try {
        await executeUpload(item);
        await markSuccess(driverId, item.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Upload failed.';
        console.log(`[syncQueue] upload ${item.id} failed (attempt ${item.attempts + 1})`, msg);

        item.attempts++;
        await markFailed(driverId, item.id, msg);

        // Schedule retry with backoff if not exhausted.
        if (item.attempts < item.maxAttempts) {
          const delay = backoffDelay(item.attempts);
          setTimeout(() => scheduleFlush(driverId), delay);
        }
      } finally {
        activeUploads--;
        // Check if there are more pending items to flush.
        scheduleFlush(driverId);
      }
    })();
  }

  return buildSnapshot(await readQueue(driverId));
}

/** Debounced flush trigger — coalesces rapid enqueues. */
function scheduleFlush(driverId: string): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushSyncQueue(driverId).catch(() => {});
  }, 200);
}

/* ---------- manual retry ---------- */

/** Manually retry a failed item (resets attempts and re-enqueues). */
export async function retryItem(driverId: string, itemId: string): Promise<void> {
  const queue = await readQueue(driverId);
  const item = queue.find((q) => q.id === itemId);
  if (!item) return;
  item.status = 'pending';
  item.attempts = 0;
  item.lastError = null;
  await writeQueue(driverId, queue);
  scheduleFlush(driverId);
}

/** Manually retry all failed items. */
export async function retryAllFailed(driverId: string): Promise<void> {
  const queue = await readQueue(driverId);
  let changed = false;
  for (const item of queue) {
    if (item.status === 'failed') {
      item.status = 'pending';
      item.attempts = 0;
      item.lastError = null;
      changed = true;
    }
  }
  if (changed) {
    await writeQueue(driverId, queue);
    scheduleFlush(driverId);
  }
}

/** Get the current queue snapshot (read-only, no side effects). */
export async function getSyncSnapshot(driverId: string): Promise<SyncQueueSnapshot> {
  return buildSnapshot(await readQueue(driverId));
}

/** Clear all successful items from the queue (housekeeping). */
export async function purgeCompleted(driverId: string): Promise<void> {
  const queue = await readQueue(driverId);
  const remaining = queue.filter((q) => q.status !== 'success');
  await writeQueue(driverId, remaining);
}

/* ---------- lifecycle ---------- */

/**
 * Initialize the sync queue for a driver. Binds to network state changes so
 * the queue auto-flushes on reconnect.
 */
export function initSyncQueue(driverId: string): void {
  // Flush immediately on init.
  scheduleFlush(driverId);

  // Auto-flush when connectivity is restored.
  if (networkUnsubscribe) networkUnsubscribe();
  networkUnsubscribe = onNetworkChange((snapshot: NetworkSnapshot) => {
    if (snapshot.status === 'online' || snapshot.status === 'weak') {
      scheduleFlush(driverId);
    }
  });
}

/** Tear down the sync queue bindings. */
export function destroySyncQueue(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (networkUnsubscribe) {
    networkUnsubscribe();
    networkUnsubscribe = null;
  }
}
