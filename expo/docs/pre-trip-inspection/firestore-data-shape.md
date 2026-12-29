# Pre-Trip Inspection — Firestore Data Shape Guidance

## Important Constraint

This package does not create Firestore collections or modify production data. The shapes below are implementation guidance for future work and should be mapped onto existing Driver app architecture, equipment profiles, shipment data, sync queue patterns, and operational visibility surfaces.

---

## Pre-Trip Status Log Document

```json
{
  "id": "pre_trip_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "driverDisplayName": "Alex Driver",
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
  "startedAt": "2026-06-30T06:05:00.000-05:00",
  "completedAt": "2026-06-30T06:22:00.000-05:00",
  "checklistId": "checklist_standard_a",
  "requiredItemsConfirmed": true,
  "requiredItemsWarnings": [],
  "geofenceVerifiedAt": "2026-06-30T06:04:55.000-05:00",
  "terminalDepot": "Chicago South Terminal",
  "gateResults": {
    "timeGate": { "passed": true, "shiftStart": "06:00", "evaluatedAt": "2026-06-30T06:04:50.000-05:00" },
    "geofenceGate": { "passed": true, "gpsAccuracyMeters": 5, "evaluatedAt": "2026-06-30T06:04:55.000-05:00" },
    "requiredItemsGate": { "passed": true, "warnings": [], "evaluatedAt": "2026-06-30T06:04:58.000-05:00" }
  },
  "sync": {
    "status": "synced",
    "lastSyncedAt": "2026-06-30T06:22:05.000-05:00",
    "pendingEventCount": 0,
    "lastErrorCategory": null
  },
  "createdAt": "2026-06-30T06:04:50.000-05:00",
  "updatedAt": "2026-06-30T06:22:05.000-05:00"
}
```

---

## Pre-Trip Audit Event Document

```json
{
  "id": "evt_01JZ_SCAN_ALREADY_EXISTS",
  "logId": "pre_trip_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "eventType": "scan_already_exists",
  "scannedVin": "1JJV532W17L098765",
  "truckId": "truck_42",
  "trailerId": "trailer_17",
  "inspectionDate": "2026-06-30",
  "existingLogStatus": "in_progress",
  "redirectTarget": "existing_inspection",
  "occurredAt": "2026-06-30T14:22:00.000-05:00",
  "deviceOccurredAt": "2026-06-30T14:21:59.731-05:00",
  "metadata": {
    "source": "driver_app_pre_trip_dedupe",
    "networkStateAtCapture": "online",
    "locationPermissionState": "while_using"
  },
  "sync": {
    "status": "pending",
    "attempts": 0,
    "lastAttemptAt": null,
    "lastErrorCategory": null
  }
}
```

---

## Deduplication Check Input / Output

### Input

```json
{
  "driverId": "driver123",
  "truckId": "truck_42",
  "trailerVin": "1JJV532W17L098765",
  "inspectionDate": "2026-06-30"
}
```

### Output — Duplicate Found

```json
{
  "isDuplicate": true,
  "existingLogId": "pre_trip_driver123_2026-06-30_truck_42",
  "existingLogStatus": "in_progress",
  "redirectTarget": "existing_inspection"
}
```

### Output — No Duplicate

```json
{
  "isDuplicate": false,
  "resolvedTrailerId": "trailer_17",
  "resolvedTrailerVin": "1JJV532W17L098765"
}
```

### Output — VIN Not Recognized

```json
{
  "isDuplicate": false,
  "vinRecognized": false,
  "blockReason": "unrecognized_vin"
}
```

---

## Gate Evaluation Snapshot

Stored alongside the status log to provide an immutable record of why the pre-trip was allowed to launch:

```json
{
  "timeGate": {
    "passed": true,
    "shiftStart": "06:00",
    "shiftStartIso": "2026-06-30T06:00:00.000-05:00",
    "windowOpen": "2026-06-30T05:00:00.000-05:00",
    "windowClose": "2026-06-30T07:00:00.000-05:00",
    "deviceTime": "2026-06-30T06:04:50.000-05:00",
    "evaluatedAt": "2026-06-30T06:04:50.000-05:00"
  },
  "geofenceGate": {
    "passed": true,
    "terminalName": "Chicago South Terminal",
    "terminalCenter": { "lat": 41.8827, "lng": -87.6233 },
    "geofenceRadiusMeters": 200,
    "driverLat": 41.8830,
    "driverLng": -87.6230,
    "distanceMeters": 48,
    "gpsAccuracyMeters": 5,
    "evaluatedAt": "2026-06-30T06:04:55.000-05:00"
  },
  "requiredItemsGate": {
    "passed": true,
    "checklistId": "checklist_standard_a",
    "confirmedItems": [
      "fire_extinguisher",
      "warning_triangles",
      "spare_fuses",
      "reflective_vest"
    ],
    "missingCriticalItems": [],
    "warnings": [],
    "evaluatedAt": "2026-06-30T06:04:58.000-05:00"
  }
}
```

---

## Extended Truck Profile (VIN + Plate Extension)

```json
{
  "id": "truck_42",
  "vin": "1FUJGLDR8CSBS1234",
  "plate": "XMC 8821",
  "plateState": "IL",
  "dotNumber": "1234567",
  "carrierName": "Veloz Logistics LLC",
  "year": 2022,
  "make": "Freightliner",
  "model": "Cascadia",
  "mileage": 287000,
  "fuelType": "Diesel",
  "mpgEstimate": 7.2
}
```

---

## Extended Trailer Profile (VIN + Plate Extension)

```json
{
  "id": "trailer_17",
  "vin": "1JJV532W17L098765",
  "plate": "PT 44291",
  "plateState": "IL",
  "trailerNumber": "VTL-017",
  "year": 2020,
  "make": "Wabash",
  "model": "DuraPlate",
  "trailerType": "Enclosed",
  "gvwr": 68000,
  "trailerLengthFeet": 53
}
```

---

## Field Guidelines

### Required for DOT compliance
- `driverId` — who performed the inspection
- `truckVin` — which truck was inspected
- `trailerVin` — which trailer was inspected
- `inspectionDate` — which calendar date
- `status` — `pending`, `in_progress`, or `complete`
- `startedAt` — when inspection began
- `completedAt` — when inspection was completed

### Required for data integrity
- `truckId` / `trailerId` — internal foreign keys
- `sync.status` — reliability transparency
- `gateResults` — immutable record of launch authorization
- `createdAt` / `updatedAt` — audit timestamps

### Optional but recommended
- `checklistId` — which checklist version was used
- `requiredItemsConfirmed` — fast lookup for compliance dashboards
- `terminalDepot` — where the inspection occurred

---

## Sync Statuses (From Reliability & Sync Engine)

- `pending` — saved locally, not yet attempted sync
- `syncing` — sync in progress
- `failed` — sync attempt failed, retry available
- `synced` — confirmed on server

---

## Privacy Boundaries

Do not store in pre-trip inspection records:
- Raw GPS track logs (terminal coordinate and distance are sufficient)
- Driver private notes unrelated to the inspection
- Message bodies or conversation content
- Photos or document images (unless later POD/defect workflows require them)
- Secrets, tokens, or full authentication identifiers
