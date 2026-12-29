/**
 * VelozLoads Driver — Equipment Validation Checklist Types.
 *
 * Type definitions for the pre-trip inspection checklist, photo capture,
 * security flags, and assignment verification. These types feed into the
 * Equipment Validation Engine (equipmentValidation.ts) and the checklist UI
 * defined in the Fast-Scan UX package.
 *
 * Design principles:
 *   - Strict discriminated unions for item status and category.
 *   - Immutable snapshot pattern for completed inspections.
 *   - Metadata is stored alongside photos (not in EXIF) for tamper evidence.
 */

/* ---------- checklist categories ---------- */

export type ChecklistCategory = 'safety' | 'security' | 'documentation';

export type CategoryConfig = {
  label: string;
  description: string;
  /** Whether a Fail in this category blocks departure. */
  blockingOnFail: boolean;
};

export const CATEGORY_CONFIGS: Record<ChecklistCategory, CategoryConfig> = {
  safety: {
    label: 'Safety Equipment',
    description: 'Critical road-worthiness items. Failure triggers Out_of_Service.',
    blockingOnFail: true,
  },
  security: {
    label: 'Cargo Security',
    description: 'Cargo integrity and security items. Failure blocks departure.',
    blockingOnFail: true,
  },
  documentation: {
    label: 'Documentation',
    description: 'Required permits and paperwork. Failure triggers warning only.',
    blockingOnFail: false,
  },
};

/* ---------- checklist item ---------- */

export type ChecklistItemStatus = 'unassessed' | 'pass' | 'fail' | 'out_of_service';

export type ChecklistItemDef = {
  itemId: string;
  category: ChecklistCategory;
  label: string;
  photoRequired: boolean;
};

export type ChecklistItemState = {
  itemId: string;
  category: ChecklistCategory;
  label: string;
  status: ChecklistItemStatus;
  assessedAt: string | null; // ISO 8601
  driverNote: string | null;
  photoRequired: boolean;
  photoCaptured: boolean;
  outOfServiceTriggered: boolean;
  /** GPS coordinate at the moment of assessment. */
  gpsAtAssessment: GpsSnapshot | null;
  /** Count of revisions (Pass→Fail or Fail→Pass). */
  revisionCount: number;
};

/* ---------- photo capture ---------- */

export type PhotoSlotId =
  | 'photo_truck_plate'
  | 'photo_trailer_plate'
  | 'photo_coupling'
  | 'photo_cargo_seal';

export type PhotoSlotStatus =
  | 'required'
  | 'capturing'
  | 'captured'
  | 'confirmed'
  | 'uploading'
  | 'synced'
  | 'failed';

export type PhotoSlotDef = {
  slotId: PhotoSlotId;
  label: string;
  required: boolean;
};

export const QUAD_CAPTURE_SLOTS: PhotoSlotDef[] = [
  { slotId: 'photo_truck_plate', label: 'Truck License Plate', required: true },
  { slotId: 'photo_trailer_plate', label: 'Trailer License Plate / Rear Door View', required: true },
  { slotId: 'photo_coupling', label: 'Trailer Coupling / Fifth Wheel Connection', required: true },
  { slotId: 'photo_cargo_seal', label: 'High-Security Cargo Seal', required: true },
];

export type PhotoSlotState = {
  slotId: PhotoSlotId;
  status: PhotoSlotStatus;
  capturedAt: string | null;
  confirmedAt: string | null;
  retakeCount: number;
  /** File URI on device (local path). */
  fileUri: string | null;
  /** File size in bytes once captured. */
  fileSizeBytes: number | null;
  /** GPS at moment of capture. */
  gpsAtCapture: GpsSnapshot | null;
  /** Whether the photo metadata has been verified against the stored image. */
  metadataVerified: boolean;
  /** For cargo seal: the seal number manually entered by the driver. */
  sealNumberEntered: string | null;
  /** Sync status from the Reliability & Sync Engine. */
  syncStatus: 'pending' | 'syncing' | 'synced' | 'failed';
  syncError: string | null;
};

/* ---------- GPS snapshot ---------- */

export type GpsSnapshot = {
  lat: number;
  lng: number;
  accuracy: number | null; // meters
};

/* ---------- security flags ---------- */

export type SpeedRunAnomaly = {
  detected: boolean;
  durationSeconds: number;
  thresholdSeconds: number;
  checklistSize: number;
  allItemsPassed: boolean;
};

export type DistanceViolation = {
  detected: boolean;
  /** Maximum distance (feet) observed during the inspection. */
  maxDistanceFeet: number;
  thresholdFeet: number;
  persistentViolation: boolean;
  violationDurationSeconds: number;
  cleared: boolean;
  clearedAt: string | null;
};

export type GalleryAccessAttempt = {
  detected: boolean;
  attemptCount: number;
};

export type ExcessiveRetakes = {
  detected: boolean;
  /** Slots that exceeded the retake threshold. */
  slotsFlagged: PhotoSlotId[];
};

export type GpsAccuracyIssue = {
  detected: boolean;
  /** Minimum accuracy observed during the inspection. */
  minAccuracyMeters: number | null;
};

export type SecurityFlags = {
  speedRunAnomaly: SpeedRunAnomaly;
  distanceViolation: DistanceViolation;
  galleryAccessAttempt: GalleryAccessAttempt;
  excessiveRetakes: ExcessiveRetakes;
  gpsAccuracyDegraded: GpsAccuracyIssue;
};

/* ---------- assignment verification ---------- */

export type TripleMatchResult = {
  passed: boolean;
  checkedAt: string | null;
  manifestId: string | null;
  driverMatch: boolean | null;
  truckMatch: boolean | null;
  trailerMatch: boolean | null;
  mismatchedFields: string[];
  manifestFound: boolean;
  cachedManifestUsed: boolean;
};

export type OrphanedAssetResult = {
  passed: boolean;
  checkedAt: string | null;
  trailerCurrentlyAssigned: string | null;
  conflictDetected: boolean;
  conflictResolved: boolean;
  conflictResolvedAt: string | null;
};

export type VerificationResult = {
  tripleMatch: TripleMatchResult;
  orphanedAssetCheck: OrphanedAssetResult;
  allPassed: boolean;
  departureUnlocked: boolean;
};

/* ---------- inspection state ---------- */

export type InspectionStatus =
  | 'not_started'
  | 'checklist_loaded'
  | 'in_progress'
  | 'verification'
  | 'complete'
  | 'blocked';

export type InspectionState = {
  inspectionId: string;
  driverId: string;
  sessionId: string;
  truckId: string;
  truckVin: string;
  truckPlate: string;
  trailerId: string;
  trailerVin: string;
  trailerPlate: string;
  inspectionDate: string; // YYYY-MM-DD
  status: InspectionStatus;
  /** Equipment that was marked Out_of_Service during this inspection. */
  oosEquipmentIds: string[];

  checklist: {
    checklistId: string;
    items: ChecklistItemState[];
    startedAt: string | null;
    completedAt: string | null;
    durationSeconds: number | null;
  };

  photos: Record<PhotoSlotId, PhotoSlotState>;

  securityFlags: SecurityFlags;

  verification: VerificationResult;

  blockedReason: string | null;
  departureUnlocked: boolean;

  sync: {
    status: 'pending' | 'syncing' | 'synced' | 'failed';
    lastSyncedAt: string | null;
    pendingPhotoUploads: PhotoSlotId[];
    lastErrorCategory: string | null;
  };

  createdAt: string;
  updatedAt: string;
};

/* ---------- checklist definition (template) ---------- */

export type ChecklistDef = {
  checklistId: string;
  checklistName: string;
  applicableTo: {
    truckTypes: string[];
    trailerTypes: string[];
  };
  version: number;
  effectiveFrom: string;
  categories: Record<ChecklistCategory, {
    label: string;
    description: string;
    blockingOnFail: boolean;
    items: ChecklistItemDef[];
  }>;
  quadCaptureSlots: PhotoSlotDef[];
  speedRunThresholdSeconds: number;
  gpsDistanceThresholdFeet: number;
};

/* ---------- audit events ---------- */

export type ValidationAuditEvent =
  | { eventType: 'checklist_item_assessed'; itemId: string; category: ChecklistCategory; status: ChecklistItemStatus; occurredAt: string }
  | { eventType: 'checklist_safety_failure'; itemId: string; equipmentId: string; oosTransitioned: boolean; occurredAt: string }
  | { eventType: 'checklist_security_failure'; itemId: string; occurredAt: string }
  | { eventType: 'checklist_submitted'; durationSeconds: number; itemsAssessed: number; occurredAt: string }
  | { eventType: 'photo_captured'; slotId: PhotoSlotId; retakeCount: number; occurredAt: string }
  | { eventType: 'photo_confirmed'; slotId: PhotoSlotId; occurredAt: string }
  | { eventType: 'gallery_access_blocked'; occurredAt: string }
  | { eventType: 'speed_run_detected'; durationSeconds: number; thresholdSeconds: number; checklistSize: number; occurredAt: string }
  | { eventType: 'distance_violation'; distanceFeet: number; thresholdFeet: number; occurredAt: string }
  | { eventType: 'distance_violation_cleared'; violationDurationSeconds: number; occurredAt: string }
  | { eventType: 'triple_match_evaluated'; passed: boolean; mismatchedFields: string[]; occurredAt: string }
  | { eventType: 'orphaned_asset_detected'; trailerId: string; occurredAt: string }
  | { eventType: 'inspection_completed'; departureUnlocked: boolean; oosCount: number; occurredAt: string }
  | { eventType: 'inspection_blocked'; reason: string; occurredAt: string };

/* ---------- speed run thresholds ---------- */

/**
 * Configurable minimum reasonable times per checklist size.
 * If inspection completes below the threshold, a speed-run anomaly is flagged.
 */
export const SPEED_RUN_THRESHOLDS: Record<number, number> = {
  10: 60,   // < 1 min for 10 items → anomaly
  20: 120,  // < 2 min for 20 items → anomaly
  30: 180,  // < 3 min for 30 items → anomaly
  50: 300,  // < 5 min for 50 items → anomaly
};

/** Default threshold when checklist size doesn't match a known bucket. */
export const DEFAULT_SPEED_RUN_THRESHOLD_SECONDS = 180;

/** GPS distance (feet) threshold for distance violation. */
export const DEFAULT_GPS_DISTANCE_THRESHOLD_FEET = 50;

/** GPS accuracy (meters) threshold — below this the check is reliable. */
export const GPS_ACCURACY_THRESHOLD_METERS = 20;

/** Grace period (seconds) for the driver to move closer before violation escalates. */
export const DISTANCE_VIOLATION_GRACE_PERIOD_SECONDS = 60;

/** Maximum retakes before a photo slot is flagged for excessive retakes. */
export const EXCESSIVE_RETAKES_THRESHOLD = 5;
