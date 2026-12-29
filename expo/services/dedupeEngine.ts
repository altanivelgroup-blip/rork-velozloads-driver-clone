import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * VelozLoads Driver — Pre-Trip Scan Deduplication Engine.
 *
 * Prevents duplicate daily inspection logs when a driver scans the same
 * equipment VIN more than once within a calendar-date window. Aligned with
 * DOT compliance: exactly one inspection log per driver + truck + trailer +
 * calendar date.
 *
 * Design principles:
 *   - Offline-first: dedupe check runs against local cache. Remote state
 *     confirms once connectivity is available.
 *   - Calendar-date window (not literal 24h): aligns with DOT daily inspection
 *     requirements.
 *   - Every scan produces either a new log or a visible redirect explanation.
 *     No silent failures.
 */

/* ---------- types ---------- */

export type EquipmentType = 'truck' | 'trailer';

export type ScanTarget = EquipmentType;

export type InspectionStatus = 'pending' | 'in_progress' | 'complete';

export type InspectionLog = {
  logId: string;
  driverId: string;
  truckId: string;
  truckVin: string;
  trailerId: string;
  trailerVin: string;
  inspectionDate: string; // YYYY-MM-DD in driver's local timezone
  status: InspectionStatus;
  createdAt: string; // ISO 8601
  updatedAt: string;
};

export type DedupeResult =
  | { action: 'proceed'; logId: string }
  | { action: 'redirect'; logId: string; status: InspectionStatus; isViewOnly: boolean }
  | { action: 'blocked'; reason: 'unrecognized_vin' | 'no_equipment_match' };

export type ScanAuditEvent =
  | { eventType: 'scan_success'; driverId: string; equipmentType: EquipmentType; vin: string; logId: string; occurredAt: string }
  | { eventType: 'scan_already_exists'; driverId: string; equipmentType: EquipmentType; vin: string; existingLogId: string; existingLogStatus: InspectionStatus; occurredAt: string }
  | { eventType: 'scan_attempt_blocked'; driverId: string; equipmentType: EquipmentType; vin: string; blockReason: string; occurredAt: string };

/* ---------- storage keys ---------- */

const INSPECTION_LOGS_KEY = 'veloz_inspection_logs';
const SCAN_AUDIT_KEY = 'veloz_scan_audit';

/* ---------- helpers ---------- */

/** Derive the calendar date (YYYY-MM-DD) from the driver's local timezone. */
export function getInspectionDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Build the composite log ID: pre_trip_{driverId}_{date}_{truckId} */
export function buildLogId(driverId: string, truckId: string, date: string): string {
  return `pre_trip_${driverId}_${date}_${truckId}`;
}

/** ISO 8601 timestamp for the current moment. */
function nowISO(): string {
  return new Date().toISOString();
}

/* ---------- local storage helpers ---------- */

async function loadLogs(): Promise<InspectionLog[]> {
  try {
    const raw = await AsyncStorage.getItem(INSPECTION_LOGS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as InspectionLog[];
  } catch {
    return [];
  }
}

async function saveLogs(logs: InspectionLog[]): Promise<void> {
  await AsyncStorage.setItem(INSPECTION_LOGS_KEY, JSON.stringify(logs));
}

async function appendAuditEvent(event: ScanAuditEvent): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_AUDIT_KEY);
    const events: ScanAuditEvent[] = raw ? JSON.parse(raw) : [];
    events.push(event);
    // Keep only the last 500 audit events to bound storage
    const trimmed = events.slice(-500);
    await AsyncStorage.setItem(SCAN_AUDIT_KEY, JSON.stringify(trimmed));
  } catch {
    // Audit events are best-effort; never fail the main flow for audit storage
  }
}

/* ---------- equipment resolution ---------- */

/**
 * Resolve a scanned VIN or partial VIN (last 4 digits) to an equipment profile.
 * In production, this queries the equipment profile cache or Firestore.
 * For now, it accepts any recognized VIN and returns a synthetic equipment ID.
 *
 * Returns null if the VIN is unrecognized.
 */
export function resolveVin(
  vin: string,
  equipmentType: EquipmentType,
  _assignedTruckId?: string,
  _assignedTrailerId?: string,
): { equipmentId: string; vin: string } | null {
  const cleaned = vin.trim().toUpperCase();

  // Must be at least 4 characters (for partial VIN entry)
  if (cleaned.length < 4) return null;

  // Generate a deterministic equipment ID from the VIN
  const prefix = equipmentType === 'truck' ? 'truck' : 'trailer';
  // Use a hash of the VIN for the ID
  const hash = cleaned.split('').reduce((acc, c) => ((acc << 5) - acc + c.charCodeAt(0)) | 0, 0);
  const equipmentId = `${prefix}_${Math.abs(hash)}`;

  return { equipmentId, vin: cleaned };
}

/* ---------- dedupe check ---------- */

/**
 * Check whether the driver + truck + trailer + date combination already has
 * an inspection log. This is the core deduplication rule.
 *
 * @returns A DedupeResult directing the caller to proceed, redirect, or block.
 */
export async function checkDedupe(params: {
  driverId: string;
  truckId: string;
  truckVin: string;
  trailerId: string;
  trailerVin: string;
  scannedVin: string;
  equipmentType: EquipmentType;
}): Promise<DedupeResult> {
  const { driverId, truckId, truckVin, trailerId, trailerVin, scannedVin, equipmentType } = params;
  const date = getInspectionDate();

  // Step 1: Verify the scanned VIN is recognized
  const resolved = resolveVin(scannedVin, equipmentType, truckId, trailerId);
  if (!resolved) {
    await appendAuditEvent({
      eventType: 'scan_attempt_blocked',
      driverId,
      equipmentType,
      vin: scannedVin,
      blockReason: 'unrecognized_vin',
      occurredAt: nowISO(),
    });
    return { action: 'blocked', reason: 'unrecognized_vin' };
  }

  // Step 2: Check for existing log matching driverId + truckId + trailerId + date
  const logs = await loadLogs();
  const existing = logs.find(
    (l) =>
      l.driverId === driverId &&
      l.truckId === truckId &&
      l.trailerId === trailerId &&
      l.inspectionDate === date,
  );

  if (existing) {
    const isViewOnly = existing.status === 'complete';
    await appendAuditEvent({
      eventType: 'scan_already_exists',
      driverId,
      equipmentType,
      vin: scannedVin,
      existingLogId: existing.logId,
      existingLogStatus: existing.status,
      occurredAt: nowISO(),
    });
    return {
      action: 'redirect',
      logId: existing.logId,
      status: existing.status,
      isViewOnly,
    };
  }

  // Step 3: No duplicate — create a new pending log
  const logId = buildLogId(driverId, truckId, date);
  const newLog: InspectionLog = {
    logId,
    driverId,
    truckId,
    truckVin,
    trailerId,
    trailerVin,
    inspectionDate: date,
    status: 'pending',
    createdAt: nowISO(),
    updatedAt: nowISO(),
  };

  logs.push(newLog);
  await saveLogs(logs);

  await appendAuditEvent({
    eventType: 'scan_success',
    driverId,
    equipmentType,
    vin: scannedVin,
    logId,
    occurredAt: nowISO(),
  });

  return { action: 'proceed', logId };
}

/* ---------- log retrieval ---------- */

/** Fetch an existing inspection log by ID. Returns null if not found. */
export async function getLogById(logId: string): Promise<InspectionLog | null> {
  const logs = await loadLogs();
  return logs.find((l) => l.logId === logId) ?? null;
}

/** Update the status of an existing inspection log. */
export async function updateLogStatus(
  logId: string,
  status: InspectionStatus,
): Promise<InspectionLog | null> {
  const logs = await loadLogs();
  const idx = logs.findIndex((l) => l.logId === logId);
  if (idx === -1) return null;

  logs[idx] = { ...logs[idx], status, updatedAt: nowISO() };
  await saveLogs(logs);
  return logs[idx];
}

/** Get all audit events (for diagnostics / sync). */
export async function getAuditEvents(): Promise<ScanAuditEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_AUDIT_KEY);
    return raw ? (JSON.parse(raw) as ScanAuditEvent[]) : [];
  } catch {
    return [];
  }
}

/** Clear all locally stored inspection logs and audit events (for testing/reset). */
export async function clearAll(): Promise<void> {
  await AsyncStorage.multiRemove([INSPECTION_LOGS_KEY, SCAN_AUDIT_KEY]);
}

/** Get the current pending/in-progress inspection log for a driver+date combo. */
export async function getActiveInspection(
  driverId: string,
  truckId: string,
): Promise<InspectionLog | null> {
  const date = getInspectionDate();
  const logs = await loadLogs();
  return (
    logs.find(
      (l) =>
        l.driverId === driverId &&
        l.truckId === truckId &&
        l.inspectionDate === date &&
        l.status !== 'complete',
    ) ?? null
  );
}
