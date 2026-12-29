# Pre-Trip Inspection — State Model

## Daily Status Log State Machine

```text
                    ┌─────────────┐
                    │   pending   │
                    └──────┬──────┘
                           │
              driver begins inspection
                           │
                           ▼
                    ┌─────────────┐
                    │ in_progress │
                    └──────┬──────┘
                           │
              driver completes all items
                           │
                           ▼
                    ┌─────────────┐
                    │  complete   │  ← terminal state
                    └─────────────┘
```

### State Definitions

#### `pending`
Inspection log created but not yet started. The driver has passed all three launch gates but has not begun the walk-around inspection.

**Entry conditions:**
- Time Gate passed.
- Geofence Gate passed.
- Required Items Gate passed.
- Equipment session is `active`.
- No duplicate log exists for the driver + truck + trailer + date combination.

**Data captured at entry:**
- `driverId`, `truckId`, `truckVin`, `trailerId`, `trailerVin`
- `inspectionDate`, `shiftStartIso`
- `checklistId` (if available)
- `requiredItemsConfirmed` (from Required Items Gate)
- `geofenceVerifiedAt` (timestamp of geofence gate pass)
- `terminalDepot` (from geofence gate)
- `createdAt` timestamp
- `sync.status = "pending"`

**Allowed transitions:**
- → `in_progress` when driver begins inspection
- → (deleted) if the launch is cancelled before inspection begins (e.g., driver leaves terminal, shift window closes)

#### `in_progress`
Driver is actively performing the pre-trip inspection. Checklist items are being evaluated.

**Entry conditions:**
- Log status was `pending`.
- Driver explicitly starts the inspection.

**Data captured at entry:**
- `startedAt` timestamp
- `sync.status` updated

**Allowed transitions:**
- → `complete` when all required items are assessed and driver confirms completion
- → `pending` if driver backs out before completing (edge case — triggers warning)

**During this state:**
- Checklist responses accumulate locally before final submission.
- Each item response is saved to the local sync queue.
- Driver can pause and resume without leaving `in_progress`.

#### `complete`
Inspection finished. All required items assessed. Log is ready for DOT review and cannot be modified.

**Entry conditions:**
- Log status was `in_progress`.
- All required checklist items have been assessed (pass/fail/not applicable).
- Driver confirms completion.

**Data captured at entry:**
- `completedAt` timestamp
- `sync.status` updated
- Checklist responses frozen

**Allowed transitions:**
- None. `complete` is a terminal state. The log is immutable.

---

## Gate Evaluation State Machine

Each gate has its own sub-state within the pre-trip launch flow:

```text
┌──────────┐     ┌──────────┐     ┌──────────┐
│  idle    │────▶│evaluating│────▶│ passed   │
└──────────┘     └────┬─────┘     └──────────┘
                      │
                      │  failure
                      ▼
                 ┌──────────┐
                 │  failed  │
                 └──────────┘

Special states:
- evaluating → verifying_location (geofence gate only, when accuracy is poor)
- verifying_location → evaluating (accuracy improved)
- verifying_location → failed (accuracy timeout)
```

### Combined Launch State

```text
                    ┌──────────┐
                    │  idle    │
                    └────┬─────┘
                         │  launch requested
                         ▼
                    ┌──────────┐
                    │evaluating│
                    └────┬─────┘
                         │
              ┌──────────┼──────────┐
              ▼          ▼          ▼
         time gate  geo gate   items gate
              │          │          │
              └──────────┼──────────┘
                         │
                    all passed?
                    │        │
                    ▼        ▼
              ┌─────────┐  ┌─────────┐
              │ ready   │  │ blocked │
              └─────────┘  └─────────┘
```

---

## Event Types

| Event | Trigger | Data |
|---|---|---|
| `pre_trip_launch_evaluated` | All three gates evaluated | Gate results (pass/fail per gate), failure reasons |
| `pre_trip_log_created` | New status log with `pending` status | Log ID, driver, truck, trailer, date |
| `pre_trip_inspection_started` | Driver begins inspection | Log ID, `startedAt` |
| `pre_trip_inspection_completed` | Driver finishes inspection | Log ID, `completedAt` |
| `scan_already_exists` | Duplicate scan detected | Existing log ID, status, redirect target |
| `scan_attempt_blocked` | Unrecognized VIN or other block | Block reason |
| `scan_resolved_to_existing` | Driver redirected to existing log | Existing log ID, status |
| `required_items_verified` | Required Items Gate passes | Confirmed items list, any warnings |
| `required_items_failed` | Required Items Gate fails | Missing critical items list |
| `geofence_verified` | Geofence Gate passes | Terminal name, coordinate, accuracy |
| `geofence_failed` | Geofence Gate fails | Failure reason |
| `geofence_accuracy_timeout` | GPS accuracy did not improve | Accuracy at timeout |
| `time_gate_passed` | Time Gate passes | Shift start, current time |
| `time_gate_failed` | Time Gate fails | Failure reason (too early / too late) |

---

## Local-First Requirements

All state transitions and events must be saved locally before any remote sync is attempted:

- **Status log creation**: Save the `pending` log locally first, then attempt sync.
- **Status transitions**: Save `in_progress` and `complete` locally before syncing.
- **Gate evaluation results**: Cache locally for offline replay.
- **Audit events**: Every event type above is saved via the Reliability & Sync Engine queue.

### Local Storage Shape

```json
{
  "eventId": "evt_01JZ_PRE_TRIP_CREATED",
  "eventType": "pre_trip_log_created",
  "logId": "pre_trip_driver123_2026-06-30_truck_42",
  "driverId": "driver123",
  "truckId": "truck_42",
  "truckVin": "1FUJGLDR8CSBS1234",
  "trailerId": "trailer_17",
  "trailerVin": "1JJV532W17L098765",
  "inspectionDate": "2026-06-30",
  "status": "pending",
  "occurredAt": "2026-06-30T06:05:00.000Z",
  "sync": {
    "status": "pending",
    "attempts": 0,
    "lastAttemptAt": null,
    "lastErrorCategory": null
  }
}
```

---

## Conflict Handling

| Conflict | Resolution |
|---|---|
| Driver starts inspection offline, remote system already has a `complete` log for same combination | Surface conflict: show remote completed log, offer to view it, do not overwrite |
| Dispatcher changes truck assignment while driver is `in_progress` | Warn driver but allow completion against the original truck; new truck requires new inspection |
| Two devices (unlikely) create logs for same combination | Last-write-wins for status; earlier audit events are preserved |
