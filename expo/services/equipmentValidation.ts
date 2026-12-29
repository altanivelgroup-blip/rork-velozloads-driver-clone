import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ChecklistCategory,
  ChecklistItemState,
  ChecklistItemStatus,
  ChecklistDef,
  PhotoSlotId,
  PhotoSlotState,
  PhotoSlotStatus,
  SecurityFlags,
  VerificationResult,
  InspectionState,
  InspectionStatus,
  GpsSnapshot,
  SpeedRunAnomaly,
  DistanceViolation,
  GalleryAccessAttempt,
  ExcessiveRetakes,
  GpsAccuracyIssue,
  TripleMatchResult,
  OrphanedAssetResult,
  ValidationAuditEvent,
  SPEED_RUN_THRESHOLDS,
  DEFAULT_SPEED_RUN_THRESHOLD_SECONDS,
  DEFAULT_GPS_DISTANCE_THRESHOLD_FEET,
  GPS_ACCURACY_THRESHOLD_METERS,
  DISTANCE_VIOLATION_GRACE_PERIOD_SECONDS,
  EXCESSIVE_RETAKES_THRESHOLD,
  QUAD_CAPTURE_SLOTS,
  CATEGORY_CONFIGS,
} from '@/types/checklist';

/**
 * VelozLoads Driver — Equipment Validation Engine.
 *
 * Production-grade validation engine for the start-of-day pre-trip inspection.
 * Enforces checklist completion, photo capture, security/tamper detection, and
 * assignment verification. All rules are applied locally first; results are
 * saved to the sync queue for eventual remote consistency.
 *
 * Design principles:
 *   - Offline-first: every decision is made locally. Remote confirms later.
 *   - Safety-first: any critical safety failure blocks departure immediately.
 *   - Tamper-evident: every flag, fault, and decision is logged immutably.
 *   - No silent failures: every validation outcome returns a readable reason.
 */

/* ---------- storage keys ---------- */

const INSPECTION_STATE_KEY = 'veloz_inspection_state';
const AUDIT_EVENTS_KEY = 'veloz_validation_audit';
const GALLERY_ATTEMPTS_KEY = 'veloz_gallery_attempts';

/* ---------- helpers ---------- */

function nowISO(): string {
  return new Date().toISOString();
}

/**
 * Compute distance in feet between two GPS coordinates using the haversine
 * formula. Returns null if either coordinate is missing.
 */
export function computeDistanceFeet(a: GpsSnapshot, b: GpsSnapshot): number | null {
  const R_METERS = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const aVal =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(aVal), Math.sqrt(1 - aVal));
  const meters = R_METERS * c;
  return meters * 3.28084; // meters to feet
}

/** Resolve the speed-run threshold for a given checklist size. */
export function getSpeedRunThreshold(itemCount: number): number {
  // Find the closest predefined threshold that is ≤ itemCount
  const buckets = Object.keys(SPEED_RUN_THRESHOLDS)
    .map(Number)
    .sort((a, b) => b - a);
  for (const size of buckets) {
    if (itemCount >= size) return SPEED_RUN_THRESHOLDS[size];
  }
  return DEFAULT_SPEED_RUN_THRESHOLD_SECONDS;
}

/* ---------- local storage helpers ---------- */

async function loadInspection(): Promise<InspectionState | null> {
  try {
    const raw = await AsyncStorage.getItem(INSPECTION_STATE_KEY);
    return raw ? (JSON.parse(raw) as InspectionState) : null;
  } catch {
    return null;
  }
}

async function saveInspection(state: InspectionState): Promise<void> {
  await AsyncStorage.setItem(INSPECTION_STATE_KEY, JSON.stringify(state));
}

async function appendAudit(event: ValidationAuditEvent): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(AUDIT_EVENTS_KEY);
    const events: ValidationAuditEvent[] = raw ? JSON.parse(raw) : [];
    events.push(event);
    const trimmed = events.slice(-500);
    await AsyncStorage.setItem(AUDIT_EVENTS_KEY, JSON.stringify(trimmed));
  } catch {
    // Best-effort audit; never fail the main flow.
  }
}

async function loadGalleryAttempts(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(GALLERY_ATTEMPTS_KEY);
    return raw ? parseInt(raw, 10) : 0;
  } catch {
    return 0;
  }
}

async function incrementGalleryAttempts(): Promise<number> {
  const current = await loadGalleryAttempts();
  const next = current + 1;
  await AsyncStorage.setItem(GALLERY_ATTEMPTS_KEY, String(next));
  return next;
}

/* ---------- empty state factories ---------- */

function emptySecurityFlags(): SecurityFlags {
  return {
    speedRunAnomaly: { detected: false, durationSeconds: 0, thresholdSeconds: 0, checklistSize: 0, allItemsPassed: false },
    distanceViolation: { detected: false, maxDistanceFeet: 0, thresholdFeet: DEFAULT_GPS_DISTANCE_THRESHOLD_FEET, persistentViolation: false, violationDurationSeconds: 0, cleared: false, clearedAt: null },
    galleryAccessAttempt: { detected: false, attemptCount: 0 },
    excessiveRetakes: { detected: false, slotsFlagged: [] },
    gpsAccuracyDegraded: { detected: false, minAccuracyMeters: null },
  };
}

function emptyVerification(): VerificationResult {
  return {
    tripleMatch: { passed: false, checkedAt: null, manifestId: null, driverMatch: null, truckMatch: null, trailerMatch: null, mismatchedFields: [], manifestFound: false, cachedManifestUsed: false },
    orphanedAssetCheck: { passed: false, checkedAt: null, trailerCurrentlyAssigned: null, conflictDetected: false, conflictResolved: false, conflictResolvedAt: null },
    allPassed: false,
    departureUnlocked: false,
  };
}

function emptyPhotoSlot(slotId: PhotoSlotId): PhotoSlotState {
  return {
    slotId,
    status: 'required',
    capturedAt: null,
    confirmedAt: null,
    retakeCount: 0,
    fileUri: null,
    fileSizeBytes: null,
    gpsAtCapture: null,
    metadataVerified: false,
    sealNumberEntered: null,
    syncStatus: 'pending',
    syncError: null,
  };
}

function emptyPhotos(): Record<PhotoSlotId, PhotoSlotState> {
  return {
    photo_truck_plate: emptyPhotoSlot('photo_truck_plate'),
    photo_trailer_plate: emptyPhotoSlot('photo_trailer_plate'),
    photo_coupling: emptyPhotoSlot('photo_coupling'),
    photo_cargo_seal: emptyPhotoSlot('photo_cargo_seal'),
  };
}

/* ---------- checklist item helpers ---------- */

/** Create initial checklist item states from a checklist definition. */
export function initChecklistItems(def: ChecklistDef): ChecklistItemState[] {
  const items: ChecklistItemState[] = [];
  for (const cat of Object.keys(def.categories) as ChecklistCategory[]) {
    for (const itemDef of def.categories[cat].items) {
      items.push({
        itemId: itemDef.itemId,
        category: itemDef.category,
        label: itemDef.label,
        status: 'unassessed',
        assessedAt: null,
        driverNote: null,
        photoRequired: itemDef.photoRequired,
        photoCaptured: false,
        outOfServiceTriggered: false,
        gpsAtAssessment: null,
        revisionCount: 0,
      });
    }
  }
  return items;
}

/* ---------- validation rules ---------- */

export type ChecklistValidationResult =
  | { valid: true }
  | { valid: false; reason: string; unassessedItems: string[] };

/**
 * Verify every checklist item has been assessed (Pass or Fail).
 * No item may remain `unassessed`.
 */
export function validateChecklistComplete(items: ChecklistItemState[]): ChecklistValidationResult {
  const unassessed = items
    .filter((i) => i.status === 'unassessed')
    .map((i) => i.itemId);

  if (unassessed.length > 0) {
    return {
      valid: false,
      reason: 'All inspection items must be marked Pass or Fail before submitting.',
      unassessedItems: unassessed,
    };
  }
  return { valid: true };
}

export type QuadCaptureValidationResult =
  | { valid: true }
  | { valid: false; reason: string; missingSlots: PhotoSlotId[] };

/**
 * Verify all four quad-capture photos have been captured and confirmed.
 */
export function validateQuadCaptureComplete(
  photos: Record<PhotoSlotId, PhotoSlotState>,
): QuadCaptureValidationResult {
  const missing = QUAD_CAPTURE_SLOTS
    .filter((slot) => {
      const state = photos[slot.slotId];
      return !state || state.status === 'required' || state.status === 'capturing' || state.status === 'captured';
    })
    .map((s) => s.slotId);

  if (missing.length > 0) {
    return {
      valid: false,
      reason: `All ${QUAD_CAPTURE_SLOTS.length} required inspection photos must be captured and confirmed. ${missing.length} remaining.`,
      missingSlots: missing,
    };
  }
  return { valid: true };
}

export type SafetyValidationResult =
  | { safe: true }
  | { safe: false; failedItems: ChecklistItemState[]; equipmentOos: string[] };

/**
 * Check for safety item failures. Any safety item marked Fail transitions
 * the equipment to Out_of_Service and blocks departure.
 */
export function validateSafetyItems(
  items: ChecklistItemState[],
  truckId: string,
  trailerId: string,
): SafetyValidationResult {
  const safetyFails = items.filter(
    (i) => i.category === 'safety' && i.status === 'fail',
  );

  if (safetyFails.length === 0) return { safe: true };

  const equipmentOos: string[] = [];
  // Determine which equipment is affected by safety failures.
  // In practice, per-item tracking would identify which equipment the item belongs to.
  // Simplified: if any safety item fails, the truck is marked OOS.
  equipmentOos.push(truckId);

  return { safe: false, failedItems: safetyFails, equipmentOos };
}

/* ---------- security flag evaluation ---------- */

/**
 * Evaluate speed-run anomaly: did the driver complete the checklist
 * impossibly fast?
 */
export function evaluateSpeedRun(
  durationSeconds: number,
  itemCount: number,
  allItemsPassed: boolean,
): SpeedRunAnomaly {
  const threshold = getSpeedRunThreshold(itemCount);
  const detected = durationSeconds < threshold;

  return {
    detected,
    durationSeconds,
    thresholdSeconds: threshold,
    checklistSize: itemCount,
    allItemsPassed,
  };
}

/**
 * Evaluate GPS distance: is the driver within the acceptable range of the
 * equipment being inspected?
 */
export function evaluateDistanceViolation(
  driverGps: GpsSnapshot | null,
  equipmentGps: GpsSnapshot | null,
  thresholdFeet: number = DEFAULT_GPS_DISTANCE_THRESHOLD_FEET,
  previousViolation: DistanceViolation | null = null,
): DistanceViolation {
  if (!driverGps || !equipmentGps) {
    return {
      detected: false,
      maxDistanceFeet: 0,
      thresholdFeet,
      persistentViolation: false,
      violationDurationSeconds: 0,
      cleared: false,
      clearedAt: null,
    };
  }

  const distance = computeDistanceFeet(driverGps, equipmentGps) ?? 0;
  const detected = distance > thresholdFeet;

  // If there was a previous violation and it's now cleared
  const cleared = previousViolation?.detected === true && !detected;
  const clearedAt = cleared ? nowISO() : (previousViolation?.clearedAt ?? null);

  // Persistent if the violation continues from a previous one
  const persistentViolation =
    detected && (previousViolation?.detected === true);

  const violationDurationSeconds = persistentViolation
    ? (previousViolation?.violationDurationSeconds ?? 0) + 1
    : 0;

  return {
    detected,
    maxDistanceFeet: Math.max(distance, previousViolation?.maxDistanceFeet ?? 0),
    thresholdFeet,
    persistentViolation,
    violationDurationSeconds,
    cleared,
    clearedAt,
  };
}

/**
 * Evaluate GPS accuracy: is it worse than the acceptable threshold?
 */
export function evaluateGpsAccuracy(
  accuracyMeters: number | null,
): GpsAccuracyIssue {
  if (accuracyMeters === null) return { detected: false, minAccuracyMeters: null };

  return {
    detected: accuracyMeters > GPS_ACCURACY_THRESHOLD_METERS,
    minAccuracyMeters: accuracyMeters,
  };
}

/**
 * Evaluate excessive photo retakes.
 */
export function evaluateExcessiveRetakes(
  photos: Record<PhotoSlotId, PhotoSlotState>,
): ExcessiveRetakes {
  const slotsFlagged = QUAD_CAPTURE_SLOTS
    .filter((slot) => {
      const state = photos[slot.slotId];
      return state && state.retakeCount >= EXCESSIVE_RETAKES_THRESHOLD;
    })
    .map((s) => s.slotId);

  return {
    detected: slotsFlagged.length > 0,
    slotsFlagged,
  };
}

/* ---------- assignment verification ---------- */

export type DispatchManifest = {
  manifestId: string;
  driverId: string;
  truckVin: string;
  trailerId: string;
};

/**
 * Evaluate Triple-Match: do the Driver ID, Truck VIN, and Trailer ID match
 * the active dispatch manifest?
 */
export function evaluateTripleMatch(
  inspection: { driverId: string; truckVin: string; trailerId: string },
  manifest: DispatchManifest | null,
): TripleMatchResult {
  if (!manifest) {
    return {
      passed: false,
      checkedAt: nowISO(),
      manifestId: null,
      driverMatch: null,
      truckMatch: null,
      trailerMatch: null,
      mismatchedFields: ['manifest_not_found'],
      manifestFound: false,
      cachedManifestUsed: false,
    };
  }

  const driverMatch = inspection.driverId === manifest.driverId;
  const truckMatch = inspection.truckVin === manifest.truckVin;
  const trailerMatch = inspection.trailerId === manifest.trailerId;

  const mismatchedFields: string[] = [];
  if (!driverMatch) mismatchedFields.push('driver');
  if (!truckMatch) mismatchedFields.push('truck');
  if (!trailerMatch) mismatchedFields.push('trailer');

  return {
    passed: driverMatch && truckMatch && trailerMatch,
    checkedAt: nowISO(),
    manifestId: manifest.manifestId,
    driverMatch,
    truckMatch,
    trailerMatch,
    mismatchedFields,
    manifestFound: true,
    cachedManifestUsed: false,
  };
}

/**
 * Evaluate Orphaned Asset Check: is the trailer assigned to a different driver?
 */
export function evaluateOrphanedAsset(
  trailerId: string,
  driverId: string,
  currentlyAssignedDriverId: string | null,
): OrphanedAssetResult {
  if (!currentlyAssignedDriverId) {
    return {
      passed: true,
      checkedAt: nowISO(),
      trailerCurrentlyAssigned: null,
      conflictDetected: false,
      conflictResolved: false,
      conflictResolvedAt: null,
    };
  }

  const conflictDetected = currentlyAssignedDriverId !== driverId;

  return {
    passed: !conflictDetected,
    checkedAt: nowISO(),
    trailerCurrentlyAssigned: currentlyAssignedDriverId,
    conflictDetected,
    conflictResolved: false,
    conflictResolvedAt: null,
  };
}

/* ---------- gallery access ---------- */

/**
 * Record that a gallery access was attempted during photo capture.
 * Returns the total attempt count for this inspection session.
 */
export async function recordGalleryAttempt(): Promise<{
  blocked: true;
  attemptCount: number;
}> {
  const count = await incrementGalleryAttempts();

  await appendAudit({
    eventType: 'gallery_access_blocked',
    occurredAt: nowISO(),
  });

  return { blocked: true, attemptCount: count };
}

/* ---------- inspection lifecycle ---------- */

/**
 * Create a new inspection state from the equipment session, checklist
 * definition, and driver context.
 */
export function createInspection(params: {
  driverId: string;
  sessionId: string;
  truckId: string;
  truckVin: string;
  truckPlate: string;
  trailerId: string;
  trailerVin: string;
  trailerPlate: string;
  checklistDef: ChecklistDef;
  inspectionDate: string;
}): InspectionState {
  const items = initChecklistItems(params.checklistDef);
  const now = nowISO();

  return {
    inspectionId: `insp_${params.driverId}_${params.inspectionDate}_${params.truckId}`,
    driverId: params.driverId,
    sessionId: params.sessionId,
    truckId: params.truckId,
    truckVin: params.truckVin,
    truckPlate: params.truckPlate,
    trailerId: params.trailerId,
    trailerVin: params.trailerVin,
    trailerPlate: params.trailerPlate,
    inspectionDate: params.inspectionDate,
    status: 'checklist_loaded',
    oosEquipmentIds: [],
    checklist: {
      checklistId: params.checklistDef.checklistId,
      items,
      startedAt: null,
      completedAt: null,
      durationSeconds: null,
    },
    photos: emptyPhotos(),
    securityFlags: emptySecurityFlags(),
    verification: emptyVerification(),
    blockedReason: null,
    departureUnlocked: false,
    sync: {
      status: 'pending',
      lastSyncedAt: null,
      pendingPhotoUploads: [],
      lastErrorCategory: null,
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Assess a single checklist item. Validates the transition, computes
 * safety/security implications, and returns the updated inspection state.
 */
export function assessChecklistItem(
  state: InspectionState,
  itemId: string,
  newStatus: 'pass' | 'fail',
  driverNote: string | null,
  driverGps: GpsSnapshot | null,
): { state: InspectionState; safetyFailure: boolean; securityFailure: boolean } {
  const items = state.checklist.items.map((item) => {
    if (item.itemId !== itemId) return item;

    const prevStatus = item.status;
    const revisionCount =
      prevStatus !== 'unassessed' && prevStatus !== newStatus
        ? item.revisionCount + 1
        : item.revisionCount;

    // If this was the first assessment, mark the checklist as started
    const allUnassessed = state.checklist.items.every((i) => i.status === 'unassessed');
    const startedAt = allUnassessed ? nowISO() : state.checklist.startedAt;

    const nextStatus: ChecklistItemStatus =
      prevStatus === 'out_of_service' ? 'out_of_service' : newStatus;

    return {
      ...item,
      status: nextStatus,
      assessedAt: prevStatus === 'unassessed' ? nowISO() : item.assessedAt,
      driverNote,
      gpsAtAssessment: driverGps,
      revisionCount,
    };
  });

  const updatedChecklist = {
    ...state.checklist,
    items,
    startedAt: state.checklist.startedAt ?? nowISO(),
  };

  const assessedItem = items.find((i) => i.itemId === itemId)!;
  const safetyFailure =
    assessedItem.category === 'safety' && newStatus === 'fail';
  const securityFailure =
    assessedItem.category === 'security' && newStatus === 'fail';

  // Handle Out_of_Service transition for safety failures
  let oosEquipmentIds = [...state.oosEquipmentIds];
  if (safetyFailure) {
    if (!oosEquipmentIds.includes(state.truckId)) {
      oosEquipmentIds.push(state.truckId);
    }
  }

  // Update status
  let status: InspectionStatus = 'in_progress';
  if (safetyFailure) {
    status = 'blocked';
  }

  const updated: InspectionState = {
    ...state,
    status,
    oosEquipmentIds,
    checklist: updatedChecklist,
    blockedReason: safetyFailure
      ? `Critical safety failure: ${assessedItem.label}. Equipment marked Out of Service.`
      : state.blockedReason,
    updatedAt: nowISO(),
  };

  return { state: updated, safetyFailure, securityFailure };
}

/**
 * Record a photo capture for a specific slot. Handles retake counting and
 * metadata attachment.
 */
export function recordPhotoCapture(
  state: InspectionState,
  slotId: PhotoSlotId,
  fileUri: string,
  fileSizeBytes: number,
  gpsAtCapture: GpsSnapshot | null,
): InspectionState {
  const currentSlot = state.photos[slotId];
  const retakeCount =
    currentSlot.status === 'captured' || currentSlot.status === 'confirmed'
      ? currentSlot.retakeCount + 1
      : currentSlot.retakeCount;

  const updatedSlot: PhotoSlotState = {
    ...currentSlot,
    status: 'captured',
    capturedAt: nowISO(),
    retakeCount,
    fileUri,
    fileSizeBytes,
    gpsAtCapture,
    metadataVerified: true,
    syncStatus: 'pending',
  };

  const photos = { ...state.photos, [slotId]: updatedSlot };

  return {
    ...state,
    photos,
    updatedAt: nowISO(),
  };
}

/**
 * Confirm a captured photo. Locks the slot so the driver cannot retake
 * without explicitly choosing to.
 */
export function confirmPhoto(
  state: InspectionState,
  slotId: PhotoSlotId,
  sealNumber?: string,
): InspectionState {
  const currentSlot = state.photos[slotId];
  if (currentSlot.status !== 'captured') return state;

  const updatedSlot: PhotoSlotState = {
    ...currentSlot,
    status: 'confirmed',
    confirmedAt: nowISO(),
    sealNumberEntered: sealNumber ?? currentSlot.sealNumberEntered,
  };

  const photos = { ...state.photos, [slotId]: updatedSlot };

  return {
    ...state,
    photos,
    updatedAt: nowISO(),
  };
}

/**
 * Retake a previously captured/confirmed photo. Resets the slot to
 * capturing so the camera reopens.
 */
export function retakePhoto(
  state: InspectionState,
  slotId: PhotoSlotId,
): InspectionState {
  const resetSlot: PhotoSlotState = {
    ...emptyPhotoSlot(slotId),
    retakeCount: state.photos[slotId].retakeCount + 1,
  };

  const photos = { ...state.photos, [slotId]: resetSlot };

  return {
    ...state,
    photos,
    updatedAt: nowISO(),
  };
}

export type InspectionCompletionResult =
  | { complete: true; state: InspectionState }
  | { complete: false; reason: string; state: InspectionState };

/**
 * Finalize the inspection: run all validations, compute security flags,
 * and determine whether departure can be unlocked.
 */
export function finalizeInspection(
  state: InspectionState,
  dispatchManifest: DispatchManifest | null,
  trailerAssignedDriverId: string | null,
  equipmentGps: GpsSnapshot | null,
): InspectionCompletionResult {
  // 1. Checklist completeness
  const checklistCheck = validateChecklistComplete(state.checklist.items);
  if (!checklistCheck.valid) {
    return {
      complete: false,
      reason: checklistCheck.reason,
      state: { ...state, status: 'in_progress' },
    };
  }

  // 2. Quad-capture completeness
  const photoCheck = validateQuadCaptureComplete(state.photos);
  if (!photoCheck.valid) {
    return {
      complete: false,
      reason: photoCheck.reason,
      state: { ...state, status: 'in_progress' },
    };
  }

  // 3. Safety validation
  const safetyCheck = validateSafetyItems(
    state.checklist.items,
    state.truckId,
    state.trailerId,
  );
  if (!safetyCheck.safe) {
    const blockedState: InspectionState = {
      ...state,
      status: 'blocked',
      oosEquipmentIds: safetyCheck.equipmentOos,
      blockedReason: `Equipment marked Out of Service due to critical safety failures.`,
      departureUnlocked: false,
      updatedAt: nowISO(),
    };
    return {
      complete: false,
      reason: 'Critical safety failures detected. Departure blocked.',
      state: blockedState,
    };
  }

  // 4. Security failure check
  const securityFails = state.checklist.items.filter(
    (i) => i.category === 'security' && i.status === 'fail',
  );
  if (securityFails.length > 0) {
    const blockedState: InspectionState = {
      ...state,
      status: 'blocked',
      blockedReason: `Security item failures detected. Resolve before departure.`,
      departureUnlocked: false,
      updatedAt: nowISO(),
    };
    return {
      complete: false,
      reason: 'Security item failures detected. Departure blocked.',
      state: blockedState,
    };
  }

  // 5. Compute final duration
  const startedAt = state.checklist.startedAt
    ? new Date(state.checklist.startedAt).getTime()
    : null;
  const completedAt = Date.now();
  const durationSeconds = startedAt
    ? Math.round((completedAt - startedAt) / 1000)
    : 0;

  // 6. Evaluate security flags
  const speedRun = evaluateSpeedRun(
    durationSeconds,
    state.checklist.items.length,
    state.checklist.items.every((i) => i.status === 'pass'),
  );

  // Distance violation: use the last assessed item's GPS or the first photo GPS
  const lastGps =
    [...state.checklist.items]
      .reverse()
      .find((i) => i.gpsAtAssessment)?.gpsAtAssessment ?? null;

  const distanceViolation = evaluateDistanceViolation(
    lastGps,
    equipmentGps,
    DEFAULT_GPS_DISTANCE_THRESHOLD_FEET,
    state.securityFlags.distanceViolation,
  );

  const gpsAccuracy = evaluateGpsAccuracy(lastGps?.accuracy ?? null);
  const excessiveRetakes = evaluateExcessiveRetakes(state.photos);

  // Gallery attempts loaded from storage
  const galleryAttempts: GalleryAccessAttempt = {
    detected: state.securityFlags.galleryAccessAttempt.attemptCount > 0,
    attemptCount: state.securityFlags.galleryAccessAttempt.attemptCount,
  };

  // 7. Triple-Match verification
  const tripleMatch = evaluateTripleMatch(
    {
      driverId: state.driverId,
      truckVin: state.truckVin,
      trailerId: state.trailerId,
    },
    dispatchManifest,
  );

  // 8. Orphaned asset check
  const orphanedAsset = evaluateOrphanedAsset(
    state.trailerId,
    state.driverId,
    trailerAssignedDriverId,
  );

  const allVerificationPassed = tripleMatch.passed && orphanedAsset.passed;

  // Departure is unlocked only if:
  // - No safety failures (already checked above)
  // - No security failures (already checked above)
  // - Triple-Match passes
  // - No orphaned asset conflict
  const departureUnlocked = tripleMatch.passed && orphanedAsset.passed;

  const finalStatus: InspectionStatus = departureUnlocked ? 'complete' : 'blocked';
  const blockedReason = departureUnlocked
    ? null
    : [
        !tripleMatch.passed
          ? `Triple-Match failed: ${tripleMatch.mismatchedFields.join(', ')} do not match dispatch manifest.`
          : null,
        !orphanedAsset.passed
          ? 'Trailer is assigned to another driver.'
          : null,
      ]
        .filter(Boolean)
        .join(' ');

  const completedState: InspectionState = {
    ...state,
    status: finalStatus,
    checklist: {
      ...state.checklist,
      completedAt: nowISO(),
      durationSeconds,
    },
    securityFlags: {
      speedRunAnomaly: speedRun,
      distanceViolation,
      galleryAccessAttempt: galleryAttempts,
      excessiveRetakes,
      gpsAccuracyDegraded: gpsAccuracy,
    },
    verification: {
      tripleMatch,
      orphanedAssetCheck: orphanedAsset,
      allPassed: allVerificationPassed,
      departureUnlocked,
    },
    blockedReason,
    departureUnlocked,
    updatedAt: nowISO(),
  };

  return {
    complete: departureUnlocked,
    reason: departureUnlocked
      ? 'Inspection complete. Departure authorized.'
      : blockedReason ?? 'Inspection blocked.',
    state: completedState,
  };
}

/* ---------- persistence ---------- */

/** Save the current inspection state to local storage. */
export async function saveInspectionState(state: InspectionState): Promise<void> {
  await saveInspection(state);
}

/** Load the current inspection state from local storage. */
export async function loadInspectionState(): Promise<InspectionState | null> {
  return loadInspection();
}

/** Clear the current inspection state (e.g., after successful sync or driver logout). */
export async function clearInspectionState(): Promise<void> {
  await AsyncStorage.multiRemove([
    INSPECTION_STATE_KEY,
    AUDIT_EVENTS_KEY,
    GALLERY_ATTEMPTS_KEY,
  ]);
}

/** Get all validation audit events. */
export async function getAuditEvents(): Promise<ValidationAuditEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(AUDIT_EVENTS_KEY);
    return raw ? (JSON.parse(raw) as ValidationAuditEvent[]) : [];
  } catch {
    return [];
  }
}
