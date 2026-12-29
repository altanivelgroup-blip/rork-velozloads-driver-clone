# Equipment Validation — State Model

## Inspection Checklist State Machine

```text
                          ┌──────────┐
                          │  idle    │
                          └────┬─────┘
                               │  driver opens pre-trip inspection
                               ▼
                    ┌──────────────────┐
                    │ checklist_loaded │
                    └────────┬─────────┘
                             │
              ┌──────────────┼──────────────┐
              ▼              ▼              ▼
        safety items   security items  doc items
              │              │              │
              └──────────────┼──────────────┘
                             │  driver begins assessing
                             ▼
                    ┌──────────────────┐
                    │  in_progress     │
                    └────────┬─────────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
              ▼              ▼              ▼
         item passed    item failed    item skipped
         (continue)     (evaluate)     (not allowed)
                             │
              ┌──────────────┼──────────────┐
              │              │              │
              ▼              ▼              ▼
        safety fail    security fail   doc fail
        → OOS         → blocked       → warning
                             │
              ┌──────────────┼──────────────┐
              │              │              │
              ▼              ▼              ▼
        departure      departure       departure
        blocked        blocked         allowed
                             │
              ┌──────────────┴──────────────┐
              │  all items assessed?        │
              │  all photos captured?       │
              └──────────────┬──────────────┘
                             │ yes
                             ▼
                    ┌──────────────────┐
                    │ verification     │
                    │ (triple-match,   │
                    │  orphan check)   │
                    └────────┬─────────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
              ▼              ▼              ▼
         all pass      mismatch      orphaned
         → complete    → blocked     → conflict
```

## Equipment Status State Machine

```text
                    ┌─────────────┐
                    │  Available  │
                    └──────┬──────┘
                           │  assigned to driver
                           ▼
                    ┌─────────────┐
                    │ In_Transit  │
                    └──────┬──────┘
                           │  safety item FAIL during inspection
                           ▼
                    ┌─────────────┐
                    │Out_of_Service│  ← terminal until repaired
                    └─────────────┘

                    ┌─────────────┐
                    │  Available  │
                    └──────┬──────┘
                           │  assigned but inspection not yet done
                           ▼
                    ┌─────────────┐
                    │ Pre_Trip    │
                    │ _Pending    │
                    └──────┬──────┘
                           │  inspection started
                           ▼
                    ┌─────────────┐
                    │ Pre_Trip    │
                    │ _InProgress │
                    └──────┬──────┘
                           │  all items pass + photos captured + verification
                           ▼
                    ┌─────────────┐
                    │ Pre_Trip    │
                    │ _Complete   │
                    └─────────────┘
```

## Checklist Item States

### Per-Item States

| State | Meaning | Valid Transitions |
|---|---|---|
| `unassessed` | Item not yet evaluated | → `pass`, `fail` |
| `pass` | Item meets DOT standards | → `fail` (if driver revises) |
| `fail` | Item does not meet standards | → `pass` (if driver revises), → `out_of_service` (if safety item) |
| `out_of_service` | Safety item failed; equipment blocked | Terminal — cannot be revised by driver |

### Per-Item Data Shape

```json
{
  "itemId": "chk_brakes_front",
  "category": "safety",
  "label": "Front Brakes — Pad Thickness & Lines",
  "status": "pass",
  "assessedAt": "2026-06-30T06:15:00.000Z",
  "driverNote": null,
  "photoRequired": false,
  "photoCaptured": false,
  "gpsAtAssessment": { "lat": 41.8830, "lng": -87.6230, "accuracy": 4 }
}
```

## Photo Capture State Machine

```text
                    ┌──────────┐
                    │ required │  (slot exists, photo not yet taken)
                    └────┬─────┘
                         │  driver opens camera for this slot
                         ▼
                    ┌──────────┐
                    │ capturing│  (live camera viewfinder active)
                    └────┬─────┘
                         │  driver takes photo
                         ▼
                    ┌──────────┐
                    │ captured │  (photo stored with metadata)
                    └────┬─────┘
                         │
              ┌──────────┼──────────┐
              │          │          │
              ▼          ▼          ▼
         confirmed   retake     upload
         (locked)    (back to   (sync
                     capturing)  engine)
```

### Photo Slot States

| State | Meaning |
|---|---|
| `required` | This photo is mandatory and has not been captured |
| `capturing` | Camera viewfinder is active for this slot |
| `captured` | Photo taken; metadata attached; awaiting driver confirmation |
| `confirmed` | Driver confirmed the photo; slot is locked |
| `uploading` | Photo is being synced via Reliability & Sync Engine |
| `synced` | Photo successfully synced to remote |
| `failed` | Photo sync failed; retry available |

### Quad-Capture Slots

| Slot ID | Label | Required | Verification |
|---|---|---|---|
| `photo_truck_plate` | Truck License Plate | Yes | Plate text should match truck profile (future OCR) |
| `photo_trailer_plate` | Trailer License Plate / Rear Door | Yes | Plate text should match trailer profile (future OCR) |
| `photo_coupling` | Trailer Coupling / Fifth Wheel Connection | Yes | Proves secure physical latch |
| `photo_cargo_seal` | High-Security Cargo Seal | Yes | Seal number must be visible; driver manually enters number |

## Security Flag State Machine

```text
                    ┌──────────┐
                    │  clean   │  (no flags raised)
                    └────┬─────┘
                         │
              ┌──────────┼──────────┐
              │          │          │
              ▼          ▼          ▼
         speed_run   distance    gallery
         anomaly     violation   attempt
              │          │          │
              └──────────┼──────────┘
                         │
                         ▼
                    ┌──────────┐
                    │ flagged  │  (one or more flags active)
                    └────┬─────┘
                         │  sync
                         ▼
                    ┌──────────┐
                    │ reviewed │  (fleet ops reviewed flags)
                    └──────────┘
```

### Security Flag Types

| Flag | Trigger | Severity | Action |
|---|---|---|---|
| `speed_run_anomaly` | Checklist completed below minimum time threshold | Medium | Log to compliance profile; notify Fleet Ops |
| `distance_violation` | GPS > 50ft from asset during inspection | High | Warn driver; log to inspection; notify Fleet Ops if persistent |
| `gallery_attempt` | Driver attempted to open photo gallery during capture | Medium | Log attempt; block gallery; warn driver |
| `excessive_retakes` | Driver retook same photo slot > 5 times | Low | Log pattern; flag for review |
| `gps_accuracy_degraded` | GPS accuracy > 20m during distance check | Low | Note in inspection log; proceed with warning |

## Assignment Verification State Machine

```text
                    ┌──────────┐
                    │  idle    │
                    └────┬─────┘
                         │  inspection completed, verification triggered
                         ▼
                    ┌──────────┐
                    │verifying │
                    └────┬─────┘
                         │
              ┌──────────┼──────────┐
              │          │          │
              ▼          ▼          ▼
         triple-    orphaned    all
         match      asset       passed
         fail       conflict
              │          │          │
              ▼          ▼          ▼
         ┌──────┐  ┌──────┐  ┌──────────┐
         │block │  │block │  │ verified │
         └──────┘  └──────┘  └──────────┘
```

## Combined Inspection Completion Flow

```text
Checklist complete (all items assessed)
  │
  ├── Safety item failed? ──Yes──► Equipment → Out_of_Service
  │                                 Departure BLOCKED
  │                                 Repair ticket created
  │
  ├── Security item failed? ──Yes──► Departure BLOCKED
  │                                  Driver must resolve
  │
  ├── Speed run detected? ──Yes──► Log anomaly (do not block)
  │
  ├── Distance violation? ──Yes──► Warn driver; log if persistent
  │
  ├── All 4 photos captured? ──No──► BLOCKED until all photos taken
  │
  ├── Triple-Match passed? ──No──► BLOCKED (wrong driver/truck/trailer)
  │
  └── Orphaned asset? ──Yes──► BLOCKED (trailer conflict)
                                │
                                No
                                │
                                ▼
                          Departure UNLOCKED
                          Inspection → complete
```

## Event Types

| Event | Trigger | Data |
|---|---|---|
| `checklist_loaded` | Checklist presented to driver | Checklist ID, item count, categories |
| `checklist_item_assessed` | Driver marks Pass or Fail | Item ID, status (pass/fail), category, timestamp, GPS |
| `checklist_safety_failure` | Safety item marked Fail | Item ID, equipment ID, OOS transition |
| `checklist_security_failure` | Security item marked Fail | Item ID, equipment ID |
| `checklist_submitted` | All items assessed, submitted | Full checklist snapshot, duration, flag summary |
| `photo_captured` | Driver takes a photo | Slot ID, timestamp, GPS, driver ID |
| `photo_confirmed` | Driver confirms the photo | Slot ID |
| `photo_retaken` | Driver retakes a photo | Slot ID, retake count |
| `photo_upload_started` | Photo begins sync upload | Slot ID, file size |
| `photo_upload_completed` | Photo sync succeeds | Slot ID |
| `photo_upload_failed` | Photo sync fails | Slot ID, error category |
| `gallery_access_blocked` | Driver attempted gallery access | Timestamp |
| `speed_run_detected` | Checklist completed below threshold | Duration, item count, threshold |
| `distance_violation` | GPS distance > 50ft from asset | Distance, asset GPS, driver GPS |
| `distance_violation_cleared` | Driver moved within 50ft | Duration of violation |
| `triple_match_passed` | Driver + Truck + Trailer match manifest | Driver ID, Truck VIN, Trailer ID, manifest ID |
| `triple_match_failed` | One or more do not match | Mismatched fields |
| `orphaned_asset_detected` | Trailer assigned to another driver | Trailer ID, assigned driver ID |
| `inspection_completed` | Full inspection done, departure unlocked | Full inspection summary |

## Local-First Requirements

All state transitions and events must be saved locally before any remote sync:

- **Checklist assessments**: Each Pass/Fail is saved locally immediately.
- **Photo captures**: Photos saved to local storage with metadata before upload queue.
- **Security flags**: All flags logged locally; synced when connectivity available.
- **Verification results**: Triple-Match and Orphaned Asset results cached locally.
- **Inspection completion**: Full inspection state saved locally; departure unlock is local-first.

### Local Storage Shape

```json
{
  "inspectionId": "insp_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "sessionId": "sess_driver123_2026-06-30",
  "truckId": "truck_42",
  "truckVin": "1FUJGLDR8CSBS1234",
  "trailerId": "trailer_17",
  "trailerVin": "1JJV532W17L098765",
  "status": "in_progress",
  "checklist": {
    "checklistId": "chl_standard_dryvan_30",
    "items": [
      {
        "itemId": "chk_brakes_front",
        "category": "safety",
        "status": "pass",
        "assessedAt": "2026-06-30T06:15:00.000Z",
        "gpsAtAssessment": { "lat": 41.8830, "lng": -87.6230, "accuracy": 4 }
      }
    ],
    "startedAt": "2026-06-30T06:10:00.000Z",
    "completedAt": null,
    "durationSeconds": null
  },
  "photos": {
    "photo_truck_plate": { "status": "synced", "capturedAt": "2026-06-30T06:12:00.000Z" },
    "photo_trailer_plate": { "status": "captured", "capturedAt": "2026-06-30T06:13:00.000Z" },
    "photo_coupling": { "status": "capturing", "capturedAt": null },
    "photo_cargo_seal": { "status": "required", "capturedAt": null }
  },
  "securityFlags": {
    "speedRunAnomaly": false,
    "distanceViolation": false,
    "galleryAttempts": 0,
    "excessiveRetakes": {}
  },
  "verification": {
    "tripleMatchPassed": null,
    "orphanedAssetDetected": null
  },
  "departureUnlocked": false,
  "sync": { "status": "pending", "lastSyncedAt": null }
}
```

## Conflict Handling

| Conflict | Resolution |
|---|---|
| Driver completes inspection offline; dispatch changes truck assignment while offline | On sync: preserve local inspection; flag conflict; notify driver and dispatch |
| Two inspections for same truck+trailer on same day (rare, possible if driver switched trucks mid-day) | Dedupe engine prevents second log creation; driver sees existing inspection |
| Photo upload fails after inspection marked complete | Inspection remains complete; photo retries in background; driver notified if all retries exhausted |
| Equipment marked Out_of_Service locally but remote shows it as Available | Local OOS takes precedence (safety-first); remote status updated on sync |
| Driver revises a Pass to Fail after previously marking Pass | Allowed; previous assessment and revision both logged; revision count tracked |
