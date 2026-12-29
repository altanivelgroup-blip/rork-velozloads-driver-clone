# Trailer Change Workflow — Firestore Data Shape Guidance

## Important Constraint

This package does not create Firestore collections or modify production data. The shapes below are implementation guidance for future work and should be mapped onto existing Driver app architecture, equipment profiles, shipment data, sync queue patterns, and operational visibility surfaces.

---

## Trailer Change Event Document

The primary document representing a single trailer swap from initiation through completion or block:

```json
{
  "id": "swap_evt_01JZ_A7B3C9",
  "driverId": "driver123",
  "driverDisplayName": "Alex Driver",
  "sessionId": "sess_driver123_2026-06-30",
  "oldTrailerId": "trailer_17",
  "oldTrailerVin": "1JJV532W17L098765",
  "oldTrailerPlate": "PT 44291",
  "oldTrailerPlateState": "IL",
  "newTrailerId": "trailer_22",
  "newTrailerVin": "2JJK643X28M109876",
  "newTrailerPlate": "PT 55901",
  "newTrailerPlateState": "IL",
  "newTrailerCarrier": "Veloz Logistics LLC",
  "swapInitiatedAt": "2026-06-30T10:15:00.000-05:00",
  "vinInputMethod": "scan",
  "unhook": {
    "completedAt": "2026-06-30T10:22:00.000-05:00",
    "gps": { "lat": 41.8830, "lng": -87.6230 },
    "gpsAccuracyMeters": 4,
    "doorsLocked": true,
    "landingGearDown": true,
    "driverConfirmed": true
  },
  "hook": {
    "completedAt": "2026-06-30T10:28:00.000-05:00",
    "gps": { "lat": 41.8831, "lng": -87.6231 },
    "gpsAccuracyMeters": 4,
    "connectionConfirmed": true,
    "driverConfirmed": true
  },
  "mismatchResult": {
    "checkPerformed": true,
    "softMismatchDetected": false,
    "softMismatchFields": [],
    "hardMismatchDetected": false,
    "hardMismatchType": null,
    "hardMismatchEscalated": false
  },
  "swapState": "completed",
  "verificationPassed": true,
  "notifications": {
    "fleetDispatchNotified": true,
    "fleetDispatchNotifiedAt": "2026-06-30T10:28:05.000-05:00",
    "hqTmsWebhookSent": true,
    "hqTmsWebhookSentAt": "2026-06-30T10:28:05.000-05:00",
    "shipperNotified": false,
    "shipperNotifiedReason": "no_customer_freight"
  },
  "sync": {
    "status": "synced",
    "lastSyncedAt": "2026-06-30T10:28:10.000-05:00",
    "localOnlyEvents": [],
    "lastErrorCategory": null
  },
  "createdAt": "2026-06-30T10:15:00.000-05:00",
  "updatedAt": "2026-06-30T10:28:10.000-05:00",
  "createdOnDevice": "2026-06-30T10:15:00.231-05:00",
  "deviceInfo": {
    "platform": "ios",
    "appVersion": "2.4.1",
    "networkStateAtSwap": "online"
  }
}
```

---

## Soft Mismatch Example

```json
{
  "id": "swap_evt_01JZ_B8C4D0",
  "driverId": "driver123",
  "newTrailerId": "trailer_25",
  "newTrailerVin": "3KKL754Y39P210987",
  "mismatchResult": {
    "checkPerformed": true,
    "softMismatchDetected": true,
    "softMismatchFields": [
      {
        "field": "plate",
        "scannedValue": "PT 88210",
        "databaseValue": "PT 88201",
        "discrepancy": "data_typo_suspected"
      },
      {
        "field": "trailerColor",
        "scannedValue": null,
        "databaseValue": "White",
        "discrepancy": "driver_reported_no_color_match"
      }
    ],
    "hardMismatchDetected": false,
    "actionTaken": "proceed_with_audit_flag",
    "assetFlaggedForAudit": true
  },
  "swapState": "completed"
}
```

---

## Hard Mismatch Example (Wrong Carrier)

```json
{
  "id": "swap_evt_01JZ_C9D5E1",
  "driverId": "driver456",
  "newTrailerVin": "4LMM865Z40Q321098",
  "mismatchResult": {
    "checkPerformed": true,
    "softMismatchDetected": false,
    "hardMismatchDetected": true,
    "hardMismatchType": "wrong_carrier",
    "hardMismatchDetails": {
      "scannedCarrier": "Atlas Freight Inc",
      "expectedCarrier": "Veloz Logistics LLC",
      "carrierOwnerId": "carrier_atlas_inc"
    },
    "hardMismatchEscalated": true,
    "escalatedTo": ["hq_security", "fleet_management"],
    "escalatedAt": "2026-06-30T11:05:00.000-05:00",
    "driverAlertShown": "Security Alert: Scanned trailer does not match dispatch instructions. Contact Fleet Operations immediately."
  },
  "swapState": "blocked",
  "blockedReason": "hard_mismatch_wrong_carrier"
}
```

---

## Hard Mismatch Example (Out of Service)

```json
{
  "id": "swap_evt_01JZ_D0E6F2",
  "driverId": "driver789",
  "newTrailerVin": "5NMM777A51R432109",
  "mismatchResult": {
    "checkPerformed": true,
    "hardMismatchDetected": true,
    "hardMismatchType": "out_of_service",
    "hardMismatchDetails": {
      "trailerStatus": "Out_of_Service",
      "oosReason": "Brake system inspection overdue",
      "oosSince": "2026-06-25T00:00:00.000-05:00"
    },
    "hardMismatchEscalated": true,
    "escalatedTo": ["fleet_management"],
    "driverAlertShown": "Safety Alert: This trailer is marked Out of Service. Do not hook."
  },
  "swapState": "blocked",
  "blockedReason": "hard_mismatch_out_of_service"
}
```

---

## Hard Mismatch Example (Stolen)

```json
{
  "id": "swap_evt_01JZ_E1F7G3",
  "driverId": "driver101",
  "newTrailerVin": "6PPP888B62S543210",
  "mismatchResult": {
    "checkPerformed": true,
    "hardMismatchDetected": true,
    "hardMismatchType": "stolen",
    "hardMismatchDetails": {
      "trailerStatus": "Stolen",
      "reportedStolenAt": "2026-06-28T14:30:00.000-05:00",
      "lastKnownGps": { "lat": 41.8500, "lng": -87.6500 }
    },
    "hardMismatchEscalated": true,
    "escalatedTo": ["hq_security", "fleet_management"],
    "driverAlertShown": "Security Alert: Scanned trailer does not match dispatch instructions. Contact Fleet Operations immediately.",
    "driverGpsAtScan": { "lat": 41.8830, "lng": -87.6230 }
  },
  "swapState": "blocked",
  "blockedReason": "hard_mismatch_stolen"
}
```

---

## Manifest Audit Trail Entry

Appended to the trip/manifest record's `trip_audit_trail` array:

```json
{
  "entryId": "audit_01JZ_TRAILER_SWAP",
  "entryType": "trailer_swap",
  "occurredAt": "2026-06-30T10:28:00.000-05:00",
  "driverId": "driver123",
  "swapEventId": "swap_evt_01JZ_A7B3C9",
  "oldTrailer": {
    "id": "trailer_17",
    "vin": "1JJV532W17L098765",
    "plate": "PT 44291",
    "plateState": "IL"
  },
  "newTrailer": {
    "id": "trailer_22",
    "vin": "2JJK643X28M109876",
    "plate": "PT 55901",
    "plateState": "IL"
  },
  "swapGps": { "lat": 41.8831, "lng": -87.6231 },
  "unhookGps": { "lat": 41.8830, "lng": -87.6230 },
  "mismatchDetected": false,
  "etaUpdated": true,
  "etaUpdatedTo": "2026-06-30T14:30:00.000-05:00"
}
```

---

## Driver/Asset Assignment Update

Current state after swap:

```json
{
  "driverId": "driver123",
  "sessionId": "sess_driver123_2026-06-30",
  "truckId": "truck_42",
  "activeTrailerId": "trailer_22",
  "activeTrailerVin": "2JJK643X28M109876",
  "activeTrailerAssignedAt": "2026-06-30T10:28:00.000-05:00",
  "lastSwapEventId": "swap_evt_01JZ_A7B3C9"
}
```

---

## Old Trailer Status Transition

```json
{
  "id": "trailer_17",
  "vin": "1JJV532W17L098765",
  "plate": "PT 44291",
  "status": "Dropped_At_Storage",
  "statusChangedAt": "2026-06-30T10:22:00.000-05:00",
  "lastKnownGps": { "lat": 41.8830, "lng": -87.6230 },
  "droppedByDriverId": "driver123",
  "droppedViaSwapEventId": "swap_evt_01JZ_A7B3C9",
  "lastAssignmentEndedAt": "2026-06-30T10:22:00.000-05:00",
  "pendingDataAudit": false
}
```

---

## New Trailer Status Transition

```json
{
  "id": "trailer_22",
  "vin": "2JJK643X28M109876",
  "plate": "PT 55901",
  "status": "In_Transit",
  "statusChangedAt": "2026-06-30T10:28:00.000-05:00",
  "assignedDriverId": "driver123",
  "assignedViaSwapEventId": "swap_evt_01JZ_A7B3C9",
  "assignmentStartedAt": "2026-06-30T10:28:00.000-05:00",
  "pendingDataAudit": false
}
```

---

## Notification Payload — Fleet/Dispatch

```json
{
  "notificationId": "notif_01JZ_FLEET_SWAP",
  "recipientType": "fleet_dispatcher",
  "priority": "high",
  "title": "Trailer Swap — Driver Alex Driver",
  "body": "Trailer changed from PT 44291 to PT 55901 at Chicago South Terminal.",
  "data": {
    "driverId": "driver123",
    "driverName": "Alex Driver",
    "oldTrailerId": "trailer_17",
    "oldTrailerVin": "1JJV532W17L098765",
    "oldTrailerPlate": "PT 44291",
    "newTrailerId": "trailer_22",
    "newTrailerVin": "2JJK643X28M109876",
    "newTrailerPlate": "PT 55901",
    "swapGps": { "lat": 41.8831, "lng": -87.6231 },
    "swapTimestamp": "2026-06-30T10:28:00.000-05:00",
    "updatedEta": "2026-06-30T14:30:00.000-05:00"
  },
  "channels": ["in_app", "push"],
  "sentAt": "2026-06-30T10:28:05.000-05:00"
}
```

---

## Notification Payload — Shipper/Customer

```json
{
  "notificationId": "notif_01JZ_SHIPPER_SWAP",
  "recipientType": "shipper",
  "priority": "normal",
  "title": "Shipment Manifest Updated",
  "body": "Your shipment manifest has been updated with Trailer ID PT 55901. No delay to delivery expected.",
  "data": {
    "shipmentId": "ship_01JZ_ABC",
    "newTrailerId": "trailer_22",
    "newTrailerPlate": "PT 55901",
    "swapTimestamp": "2026-06-30T10:28:00.000-05:00",
    "estimatedDeliveryUnchanged": true
  },
  "channels": ["email"],
  "sentAt": "2026-06-30T10:28:05.000-05:00"
}
```

---

## Trailer Status Values

| Status | Meaning | Valid Transitions |
|---|---|---|
| `Available` | Trailer is parked and ready for assignment | → `Staged`, `In_Transit` |
| `Staged` | Trailer is pre-positioned for a specific load/driver | → `In_Transit`, `Available` |
| `In_Transit` | Trailer is actively being hauled by a driver | → `Dropped_At_Storage`, `Available` |
| `Dropped_At_Storage` | Trailer was dropped at a terminal/depot/yard | → `Available`, `Staged` |
| `Out_of_Service` | Trailer is not roadworthy or inspection overdue | → `Available` (after inspection) |
| `Stolen` | Trailer has been reported stolen | → `Available` (after recovery confirmation) |
| `Pending_Data_Audit` | Flag on asset (not a primary status) — metadata discrepancy needs verification | Removed when audit complete |

---

## Field Guidelines

### Required for swap event integrity
- `driverId` — who performed the swap
- `oldTrailerId` / `oldTrailerVin` — which trailer was dropped
- `newTrailerId` / `newTrailerVin` — which trailer was picked up
- `swapInitiatedAt` — when the swap began
- `unhook.completedAt` — when the old trailer was dropped
- `hook.completedAt` — when the new trailer was connected
- `unhook.gps` / `hook.gps` — where each action occurred
- `swapState` — current state in the swap state machine

### Required for safety and security
- `mismatchResult` — full mismatch check outcome
- `mismatchResult.hardMismatchDetected` — security gate result
- `mismatchResult.hardMismatchEscalated` — whether escalation fired

### Required for audit and compliance
- `sync.status` — reliability transparency
- `createdAt` / `updatedAt` — audit timestamps
- `createdOnDevice` — device-side timestamp for offline reconciliation

### Optional but recommended
- `notifications` — which parties were notified and when
- `deviceInfo` — platform and app version for debugging
- `etaUpdated` / `etaUpdatedTo` — if ETA was recalculated
