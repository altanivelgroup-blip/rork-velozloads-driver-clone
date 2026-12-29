# Driver Equipment Sessions Firestore Data Shape Guidance

## Important Constraint

This package does not create Firestore collections or modify production data. The shapes below are implementation guidance for future work and should be mapped onto existing Driver app architecture, assignment data, sync queue patterns, and operational visibility surfaces.

## Recommended Session Document Shape

```json
{
  "id": "session_driver123_2026-06-30",
  "driverId": "driver123",
  "driverDisplayName": "Alex Driver",
  "status": "active",
  "startedAt": "2026-06-30T12:00:00.000Z",
  "endedAt": null,
  "truck": {
    "id": "truck_42",
    "label": "Truck 42",
    "assignmentSource": "dispatch_assignment",
    "confirmedAt": "2026-06-30T11:59:20.000Z"
  },
  "trailer": {
    "id": "trailer_17",
    "label": "Trailer 17",
    "required": true,
    "assignmentSource": "dispatch_assignment",
    "confirmedAt": "2026-06-30T11:59:30.000Z"
  },
  "equipmentAvailability": {
    "isTruckAvailable": true,
    "isTrailerAvailable": true,
    "confirmedAt": "2026-06-30T11:59:45.000Z",
    "confirmedByDriverId": "driver123"
  },
  "blockedReason": null,
  "sync": {
    "status": "synced",
    "lastSyncedAt": "2026-06-30T12:00:02.000Z",
    "pendingEventCount": 0,
    "lastErrorCategory": null
  },
  "createdAt": "2026-06-30T11:59:10.000Z",
  "updatedAt": "2026-06-30T12:00:02.000Z"
}
```

## Recommended Session Event Shape

```json
{
  "id": "evt_01JZ_SESSION_START",
  "sessionId": "session_driver123_2026-06-30",
  "driverId": "driver123",
  "type": "session_started",
  "previousState": "verification_required",
  "nextState": "active",
  "occurredAt": "2026-06-30T12:00:00.000Z",
  "deviceOccurredAt": "2026-06-30T11:59:59.731Z",
  "truckId": "truck_42",
  "trailerId": "trailer_17",
  "metadata": {
    "source": "driver_app",
    "networkStateAtCapture": "offline",
    "locationPermissionState": "while_using",
    "notificationPermissionState": "denied"
  },
  "sync": {
    "status": "pending",
    "attempts": 0,
    "lastAttemptAt": null,
    "lastErrorCategory": null
  }
}
```

## Equipment Switch Event Shape

```json
{
  "id": "evt_01JZ_TRAILER_SWITCH",
  "sessionId": "session_driver123_2026-06-30",
  "driverId": "driver123",
  "type": "trailer_switched",
  "previousState": "active",
  "nextState": "active",
  "occurredAt": "2026-06-30T15:25:00.000Z",
  "previousEquipment": {
    "truckId": "truck_42",
    "trailerId": "trailer_17"
  },
  "newEquipment": {
    "truckId": "truck_42",
    "trailerId": "trailer_22"
  },
  "reasonCategory": "dispatch_instruction",
  "sync": {
    "status": "pending",
    "attempts": 0
  }
}
```

## Blocked Session Shape

```json
{
  "driverId": "driver123",
  "status": "blocked",
  "blockedReason": {
    "code": "missing_truck_assignment",
    "message": "Truck assignment required before starting session.",
    "detectedAt": "2026-06-30T11:55:00.000Z",
    "requiresDispatchAction": true
  },
  "truck": null,
  "trailer": {
    "id": "trailer_17",
    "required": true
  },
  "sync": {
    "status": "synced"
  }
}
```

## Field Guidelines

### Required fields for session integrity
- `driverId`
- `status`
- `startedAt` for active/completed sessions
- `endedAt` for completed sessions
- `truck.id` when truck assignment is required
- `trailer.id` when trailer is required
- `trailer.required`
- `sync.status`

### Recommended blocked reason codes
- `missing_truck_assignment`
- `missing_trailer_assignment`
- `equipment_unavailable`
- `duplicate_active_session`
- `permission_policy_failure`
- `assignment_conflict`
- `sync_conflict`

### Sync statuses
Use existing Reliability & Sync Engine language:
- `pending`
- `syncing`
- `failed`
- `synced`

## Privacy Boundaries

Do not store unnecessary sensitive data in session records:
- No raw message bodies.
- No document contents.
- No signature images.
- Avoid precise location unless required by existing operational policy.
- Do not store secrets or tokens.

## Future QR Fields

Reserved for later QR scanning; do not implement scanner behavior in this package:

```json
{
  "truck": {
    "qrCodeValue": null,
    "qrScannedAt": null,
    "qrScanRequired": false
  },
  "trailer": {
    "qrCodeValue": null,
    "qrScannedAt": null,
    "qrScanRequired": false
  }
}
```

## Future Pre-Trip Handoff Fields

Reserved for later automatic pre-trip workflows; do not implement pre-trip behavior in this package:

```json
{
  "preTrip": {
    "required": false,
    "status": "not_started",
    "handoffState": "verification_required"
  }
}
```
