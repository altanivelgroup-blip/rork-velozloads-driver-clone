# Equipment Validation — Firestore Data Shape Guidance

## Important Constraint

This package does not create Firestore collections or modify production data. The shapes below are implementation guidance mapped onto existing Driver app architecture, equipment profiles, shipment data, sync queue patterns, and operational visibility surfaces.

---

## Inspection Document

The primary document representing a single pre-trip inspection from start to completion:

```json
{
  "id": "insp_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "driverDisplayName": "Alex Driver",
  "sessionId": "sess_driver123_2026-06-30",
  "truckId": "truck_42",
  "truckVin": "1FUJGLDR8CSBS1234",
  "truckPlate": "XMC 8821",
  "truckPlateState": "IL",
  "trailerId": "trailer_17",
  "trailerVin": "1JJV532W17L098765",
  "trailerPlate": "PT 44291",
  "trailerPlateState": "IL",
  "inspectionDate": "2026-06-30",
  "shiftStartIso": "2026-06-30T06:00:00.000-05:00",
  "status": "complete",
  "terminalDepot": "Chicago South Terminal",
  "departureUnlocked": true,
  "checklist": {
    "checklistId": "chl_standard_dryvan_30",
    "checklistName": "Standard Dry Van Pre-Trip — 30 Item",
    "startedAt": "2026-06-30T06:10:00.000-05:00",
    "completedAt": "2026-06-30T06:25:00.000-05:00",
    "durationSeconds": 900,
    "totalItems": 30,
    "itemsAssessed": 30,
    "itemsPassed": 28,
    "itemsFailed": 2,
    "safetyItems": { "total": 15, "passed": 14, "failed": 1 },
    "securityItems": { "total": 8, "passed": 7, "failed": 1 },
    "documentationItems": { "total": 7, "passed": 7, "failed": 0 },
    "items": [
      {
        "itemId": "chk_brakes_front",
        "category": "safety",
        "label": "Front Brakes — Pad Thickness & Lines",
        "status": "pass",
        "assessedAt": "2026-06-30T06:15:00.000-05:00",
        "driverNote": null,
        "photoRequired": false,
        "gpsAtAssessment": { "lat": 41.8830, "lng": -87.6230, "accuracy": 4 }
      },
      {
        "itemId": "chk_tire_front_left",
        "category": "safety",
        "label": "Front Left Tire — Tread Depth & Pressure",
        "status": "fail",
        "assessedAt": "2026-06-30T06:16:00.000-05:00",
        "driverNote": "Tread depth below 4/32 — cords visible on inner edge",
        "photoRequired": true,
        "photoCaptured": true,
        "outOfServiceTriggered": true,
        "gpsAtAssessment": { "lat": 41.8830, "lng": -87.6230, "accuracy": 4 }
      },
      {
        "itemId": "chk_cargo_seal",
        "category": "security",
        "label": "Cargo Seal — Intact & Number Matches BOL",
        "status": "pass",
        "assessedAt": "2026-06-30T06:20:00.000-05:00",
        "driverNote": "Seal # SEAL-2026-88421",
        "photoRequired": true,
        "photoCaptured": true,
        "gpsAtAssessment": { "lat": 41.8830, "lng": -87.6231, "accuracy": 4 }
      }
    ]
  },
  "photos": {
    "photo_truck_plate": {
      "status": "synced",
      "capturedAt": "2026-06-30T06:12:00.000-05:00",
      "confirmedAt": "2026-06-30T06:12:30.000-05:00",
      "retakeCount": 0,
      "gpsAtCapture": { "lat": 41.8830, "lng": -87.6228, "accuracy": 4 },
      "fileUri": "file:///inspections/.../photo_truck_plate.jpg",
      "fileSizeBytes": 2450000,
      "metadataVerified": true
    },
    "photo_trailer_plate": {
      "status": "synced",
      "capturedAt": "2026-06-30T06:13:00.000-05:00",
      "confirmedAt": "2026-06-30T06:13:30.000-05:00",
      "retakeCount": 0,
      "gpsAtCapture": { "lat": 41.8831, "lng": -87.6230, "accuracy": 4 },
      "fileUri": "file:///inspections/.../photo_trailer_plate.jpg",
      "fileSizeBytes": 2380000,
      "metadataVerified": true
    },
    "photo_coupling": {
      "status": "synced",
      "capturedAt": "2026-06-30T06:14:00.000-05:00",
      "confirmedAt": "2026-06-30T06:14:15.000-05:00",
      "retakeCount": 0,
      "gpsAtCapture": { "lat": 41.8830, "lng": -87.6230, "accuracy": 4 },
      "fileUri": "file:///inspections/.../photo_coupling.jpg",
      "fileSizeBytes": 3120000,
      "metadataVerified": true
    },
    "photo_cargo_seal": {
      "status": "synced",
      "capturedAt": "2026-06-30T06:20:00.000-05:00",
      "confirmedAt": "2026-06-30T06:20:30.000-05:00",
      "retakeCount": 0,
      "gpsAtCapture": { "lat": 41.8830, "lng": -87.6231, "accuracy": 4 },
      "fileUri": "file:///inspections/.../photo_cargo_seal.jpg",
      "fileSizeBytes": 1900000,
      "sealNumberEntered": "SEAL-2026-88421",
      "metadataVerified": true
    }
  },
  "securityFlags": {
    "speedRunAnomaly": {
      "detected": false,
      "durationSeconds": 900,
      "thresholdSeconds": 180,
      "checklistSize": 30
    },
    "distanceViolation": {
      "detected": false,
      "maxDistanceFeet": 12,
      "thresholdFeet": 50
    },
    "galleryAccessAttempted": {
      "detected": false,
      "attemptCount": 0
    },
    "excessiveRetakes": {
      "detected": false,
      "slotsFlagged": []
    },
    "gpsAccuracyDegraded": {
      "detected": false,
      "minAccuracyMeters": 4
    }
  },
  "verification": {
    "tripleMatch": {
      "passed": true,
      "checkedAt": "2026-06-30T06:25:00.000-05:00",
      "manifestId": "manifest_01JZ_ABC123",
      "driverMatch": true,
      "truckMatch": true,
      "trailerMatch": true
    },
    "orphanedAssetCheck": {
      "passed": true,
      "checkedAt": "2026-06-30T06:25:00.000-05:00",
      "trailerCurrentlyAssigned": "driver123",
      "conflictDetected": false
    }
  },
  "equipmentStatusTransitions": [
    {
      "equipmentId": "truck_42",
      "equipmentType": "truck",
      "previousStatus": "In_Transit",
      "newStatus": "Out_of_Service",
      "reason": "safety_item_failure: chk_tire_front_left",
      "transitionedAt": "2026-06-30T06:16:00.000-05:00"
    }
  ],
  "repairTickets": [
    {
      "ticketId": "repair_01JZ_TIRE_FL",
      "equipmentId": "truck_42",
      "itemFailed": "chk_tire_front_left",
      "driverNote": "Tread depth below 4/32 — cords visible on inner edge",
      "priority": "critical",
      "status": "open",
      "createdAt": "2026-06-30T06:16:00.000-05:00"
    }
  ],
  "sync": {
    "status": "synced",
    "lastSyncedAt": "2026-06-30T06:30:00.000-05:00",
    "pendingPhotoUploads": [],
    "lastErrorCategory": null
  },
  "createdAt": "2026-06-30T06:10:00.000-05:00",
  "updatedAt": "2026-06-30T06:30:00.000-05:00",
  "createdOnDevice": "2026-06-30T06:10:00.231-05:00",
  "deviceInfo": {
    "platform": "ios",
    "appVersion": "2.4.1",
    "networkStateAtStart": "online",
    "networkStateAtCompletion": "online"
  }
}
```

---

## Safety Failure → Out_of_Service Transition Document

When a safety item is marked Fail, the equipment transitions to Out_of_Service:

```json
{
  "equipmentId": "truck_42",
  "equipmentType": "truck",
  "vin": "1FUJGLDR8CSBS1234",
  "plate": "XMC 8821",
  "previousStatus": "In_Transit",
  "newStatus": "Out_of_Service",
  "oosReason": "safety_failure",
  "failedItemId": "chk_tire_front_left",
  "failedItemLabel": "Front Left Tire — Tread Depth & Pressure",
  "driverNote": "Tread depth below 4/32 — cords visible on inner edge",
  "driverId": "driver123",
  "inspectionId": "insp_driver123_2026-06-30_truck_42",
  "transitionedAt": "2026-06-30T06:16:00.000-05:00",
  "repairTicketId": "repair_01JZ_TIRE_FL",
  "departureBlocked": true,
  "fleetMaintenanceNotified": true,
  "fleetMaintenanceNotifiedAt": "2026-06-30T06:16:05.000-05:00"
}
```

---

## Checklist Definition Document

Defines the checklist template used for a specific truck+trailer type combination:

```json
{
  "checklistId": "chl_standard_dryvan_30",
  "checklistName": "Standard Dry Van Pre-Trip — 30 Item",
  "applicableTo": {
    "truckTypes": ["any"],
    "trailerTypes": ["Enclosed", "Dry Van", "Reefer"]
  },
  "version": 3,
  "effectiveFrom": "2026-01-01",
  "categories": {
    "safety": {
      "label": "Safety Equipment",
      "description": "Critical road-worthiness items. Failure triggers Out_of_Service.",
      "blockingOnFail": true,
      "items": [
        { "itemId": "chk_brakes_front", "label": "Front Brakes — Pad Thickness & Lines", "photoRequired": false },
        { "itemId": "chk_brakes_rear", "label": "Rear Brakes — Pad Thickness & Lines", "photoRequired": false },
        { "itemId": "chk_brakes_parking", "label": "Parking Brake — Engagement & Hold", "photoRequired": false },
        { "itemId": "chk_tire_front_left", "label": "Front Left Tire — Tread Depth & Pressure", "photoRequired": false },
        { "itemId": "chk_tire_front_right", "label": "Front Right Tire — Tread Depth & Pressure", "photoRequired": false },
        { "itemId": "chk_tire_rear_left_outer", "label": "Rear Left Outer Tire — Tread & Pressure", "photoRequired": false },
        { "itemId": "chk_tire_rear_left_inner", "label": "Rear Left Inner Tire — Tread & Pressure", "photoRequired": false },
        { "itemId": "chk_tire_rear_right_outer", "label": "Rear Right Outer Tire — Tread & Pressure", "photoRequired": false },
        { "itemId": "chk_tire_rear_right_inner", "label": "Rear Right Inner Tire — Tread & Pressure", "photoRequired": false },
        { "itemId": "chk_headlights", "label": "Headlights — High & Low Beam", "photoRequired": false },
        { "itemId": "chk_taillights", "label": "Taillights & Brake Lights", "photoRequired": false },
        { "itemId": "chk_turn_signals", "label": "Turn Signals — Left & Right", "photoRequired": false },
        { "itemId": "chk_windshield", "label": "Windshield — Cracks & Wipers", "photoRequired": false },
        { "itemId": "chk_mirrors", "label": "Side Mirrors — Intact & Adjusted", "photoRequired": false },
        { "itemId": "chk_horn", "label": "Horn — Audible", "photoRequired": false }
      ]
    },
    "security": {
      "label": "Cargo Security",
      "description": "Cargo integrity and security items. Failure blocks departure.",
      "blockingOnFail": true,
      "items": [
        { "itemId": "chk_cargo_doors", "label": "Cargo Doors — Sealed & Locked", "photoRequired": false },
        { "itemId": "chk_door_seals", "label": "Door Seals — Intact, No Gaps", "photoRequired": false },
        { "itemId": "chk_cargo_seal", "label": "Cargo Seal — Intact & Number Matches BOL", "photoRequired": true },
        { "itemId": "chk_kingpin_lock", "label": "Kingpin Lock — Engaged", "photoRequired": false },
        { "itemId": "chk_landing_gear", "label": "Landing Gear — Stowed & Locked", "photoRequired": false },
        { "itemId": "chk_load_bars", "label": "Load Bars / Straps — Secured", "photoRequired": false },
        { "itemId": "chk_cargo_shift", "label": "Cargo Shift — No Visible Movement", "photoRequired": false },
        { "itemId": "chk_hazmat_placards", "label": "Hazmat Placards — Correct & Visible (if applicable)", "photoRequired": false }
      ]
    },
    "documentation": {
      "label": "Documentation",
      "description": "Required permits and paperwork. Failure triggers warning only.",
      "blockingOnFail": false,
      "items": [
        { "itemId": "chk_registration", "label": "Vehicle Registration — Current", "photoRequired": false },
        { "itemId": "chk_insurance", "label": "Insurance Card — Current", "photoRequired": false },
        { "itemId": "chk_permits", "label": "Required Permits — On Board", "photoRequired": false },
        { "itemId": "chk_bol", "label": "Bill of Lading — Signed & Complete", "photoRequired": false },
        { "itemId": "chk_hazmat_manifest", "label": "Hazmat Manifest — Complete (if applicable)", "photoRequired": false },
        { "itemId": "chk_ifta_sticker", "label": "IFTA Sticker — Current", "photoRequired": false },
        { "itemId": "chk_dot_inspection", "label": "Annual DOT Inspection Sticker — Current", "photoRequired": false }
      ]
    }
  },
  "quadCaptureSlots": [
    { "slotId": "photo_truck_plate", "label": "Truck License Plate", "required": true },
    { "slotId": "photo_trailer_plate", "label": "Trailer License Plate / Rear Door View", "required": true },
    { "slotId": "photo_coupling", "label": "Trailer Coupling / Fifth Wheel Connection", "required": true },
    { "slotId": "photo_cargo_seal", "label": "High-Security Cargo Seal", "required": true }
  ],
  "speedRunThresholdSeconds": 180,
  "gpsDistanceThresholdFeet": 50,
  "createdAt": "2025-12-15T00:00:00.000-05:00",
  "updatedAt": "2026-01-01T00:00:00.000-05:00"
}
```

---

## Speed Run Anomaly Event Document

```json
{
  "eventId": "anomaly_01JZ_SPEED_RUN",
  "eventType": "speed_run_anomaly",
  "driverId": "driver456",
  "driverDisplayName": "Jordan Driver",
  "inspectionId": "insp_driver456_2026-06-30_truck_55",
  "checklistSize": 30,
  "durationSeconds": 120,
  "thresholdSeconds": 180,
  "itemsAssessed": 30,
  "itemsPassed": 30,
  "itemsFailed": 0,
  "allPassedInAnomalousTime": true,
  "previousAnomalies30Days": 2,
  "occurredAt": "2026-06-30T07:02:00.000-05:00",
  "fleetOpsNotified": true,
  "complianceFlagged": true
}
```

---

## Distance Violation Event Document

```json
{
  "eventId": "violation_01JZ_DISTANCE",
  "eventType": "distance_violation",
  "driverId": "driver789",
  "driverDisplayName": "Sam Driver",
  "inspectionId": "insp_driver789_2026-06-30_truck_33",
  "trailerId": "trailer_55",
  "trailerVin": "7QQQ999C73T654321",
  "trailerRegisteredLocation": { "lat": 41.8830, "lng": -87.6230 },
  "driverLocationAtCheck": { "lat": 41.8820, "lng": -87.6220 },
  "distanceFeet": 285,
  "thresholdFeet": 50,
  "gpsAccuracyMeters": 4,
  "violationStartedAt": "2026-06-30T07:15:00.000-05:00",
  "violationClearedAt": null,
  "violationDurationSeconds": null,
  "persistentViolation": true,
  "fleetOpsNotified": true,
  "occurredAt": "2026-06-30T07:16:00.000-05:00"
}
```

---

## Triple-Match Result Document

```json
{
  "verificationId": "verify_01JZ_TRIPLE_MATCH",
  "inspectionId": "insp_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "manifestId": "manifest_01JZ_ABC123",
  "manifestSnapshot": {
    "driverId": "driver123",
    "truckVin": "1FUJGLDR8CSBS1234",
    "trailerId": "trailer_17"
  },
  "inspectionSnapshot": {
    "driverId": "driver123",
    "truckVin": "1FUJGLDR8CSBS1234",
    "trailerId": "trailer_17"
  },
  "checks": {
    "driverMatch": { "passed": true, "expected": "driver123", "actual": "driver123" },
    "truckMatch": { "passed": true, "expected": "1FUJGLDR8CSBS1234", "actual": "1FUJGLDR8CSBS1234" },
    "trailerMatch": { "passed": true, "expected": "trailer_17", "actual": "trailer_17" }
  },
  "allPassed": true,
  "checkedAt": "2026-06-30T06:25:00.000-05:00",
  "departureUnlocked": true
}
```

---

## Orphaned Asset Conflict Document

```json
{
  "conflictId": "conflict_01JZ_ORPHAN_TRAILER",
  "conflictType": "orphaned_asset",
  "detectedAt": "2026-06-30T07:30:00.000-05:00",
  "trailerId": "trailer_22",
  "trailerVin": "2JJK643X28M109876",
  "trailerPlate": "PT 55901",
  "currentlyAssignedDriverId": "driver456",
  "currentlyAssignedDriverName": "Jordan Driver",
  "attemptingDriverId": "driver789",
  "attemptingDriverName": "Sam Driver",
  "attemptingInspectionId": "insp_driver789_2026-06-30_truck_33",
  "resolution": {
    "status": "pending",
    "resolvedBy": null,
    "resolvedAt": null,
    "resolutionAction": null,
    "dispatchNotified": true,
    "dispatchNotifiedAt": "2026-06-30T07:30:05.000-05:00",
    "conflictingDriverNotified": true,
    "conflictingDriverNotifiedAt": "2026-06-30T07:30:05.000-05:00"
  }
}
```

---

## Repair Ticket Document

```json
{
  "ticketId": "repair_01JZ_TIRE_FL",
  "ticketType": "safety_repair",
  "priority": "critical",
  "status": "open",
  "equipmentId": "truck_42",
  "equipmentType": "truck",
  "equipmentVin": "1FUJGLDR8CSBS1234",
  "equipmentPlate": "XMC 8821",
  "failedItemId": "chk_tire_front_left",
  "failedItemLabel": "Front Left Tire — Tread Depth & Pressure",
  "reportedByDriverId": "driver123",
  "reportedByDriverName": "Alex Driver",
  "driverNote": "Tread depth below 4/32 — cords visible on inner edge",
  "inspectionId": "insp_driver123_2026-06-30_truck_42",
  "triggeredOosTransition": true,
  "departureBlocked": true,
  "createdAt": "2026-06-30T06:16:00.000-05:00",
  "fleetMaintenanceNotifiedAt": "2026-06-30T06:16:05.000-05:00",
  "assignedTo": null,
  "resolvedAt": null,
  "resolutionNotes": null
}
```

---

## Field Guidelines

### Required for inspection integrity
- `driverId`, `truckId`, `truckVin`, `trailerId`, `trailerVin` — who inspected what
- `checklist.startedAt`, `checklist.completedAt`, `checklist.durationSeconds` — timing for DOT and speed-run detection
- `checklist.items[].status` — every item must have Pass or Fail
- `photos` — all four quad-capture slots with status
- `verification.tripleMatch` — must pass before departure unlock
- `verification.orphanedAssetCheck` — must pass before departure unlock

### Required for safety and compliance
- `equipmentStatusTransitions` — if any equipment was marked Out_of_Service
- `securityFlags` — all flag evaluations, even if not triggered
- `departureUnlocked` — final authorization gate

### Required for audit and sync
- `sync.status` — reliability transparency
- `createdAt` / `updatedAt` — audit timestamps
- `createdOnDevice` — device-side timestamp for offline reconciliation

### Privacy considerations
- Do not store raw GPS tracks — only point-in-time GPS at assessment/capture
- Hash VINs in telemetry and analytics
- Checklist item notes may contain driver commentary — treat as sensitive
- Photo files should be access-controlled; metadata should be stored separately from image EXIF
