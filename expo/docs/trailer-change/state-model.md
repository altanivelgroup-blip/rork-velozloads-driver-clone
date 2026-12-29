# Trailer Change Workflow — State Model

## Core Swap State Machine

```text
                             ┌──────────┐
                             │   idle   │
                             └────┬─────┘
                                  │  driver initiates swap
                                  ▼
                        ┌─────────────────┐
                        │  swap_initiated │
                        └────────┬────────┘
                                 │  new VIN entered/scanned
                                 ▼
                        ┌─────────────────┐
                        │ vin_resolving   │
                        └────┬───────┬────┘
                             │       │
              VIN recognized │       │ hard mismatch OR unrecognized
                             │       │
                             ▼       ▼
                    ┌────────────┐  ┌──────────────┐
                    │ soft_match │  │ swap_blocked │  ← terminal for this attempt
                    │ _warning?  │  └──────────────┘
                    └─────┬──────┘
                          │  driver confirms (or proceeds past soft warning)
                          ▼
                 ┌─────────────────┐
                 │ unhook_in_progress│
                 └────────┬────────┘
                          │  driver confirms drop status
                          ▼
                 ┌──────────────────┐
                 │ unhook_completed │
                 └────────┬─────────┘
                          │  driver confirms hook
                          ▼
                 ┌─────────────────┐
                 │ hook_in_progress │
                 └────────┬────────┘
                          │  driver confirms connection
                          ▼
                 ┌──────────────────┐
                 │  verification     │
                 │  _required       │
                 └────┬───────┬─────┘
                      │       │
        verification  │       │  verification fails
        passes        │       │  (sync conflict,
                      │       │   assignment changed)
                      ▼       ▼
              ┌────────────┐  ┌──────────────┐
              │ swap_       │  │ swap_blocked │
              │ completed  │  └──────────────┘
              └────────────┘
```

## State Definitions

### `idle`
No trailer swap is in progress. The driver has an active equipment session with a current trailer.

**Entry conditions:**
- Equipment session is `active`.
- No in-progress swap exists for this session.
- Previous swap (if any) is `completed` or `blocked`.

**Allowed transitions:**
- → `swap_initiated` when driver selects "Swap Trailer."

### `swap_initiated`
Driver has requested a trailer swap. The current trailer is displayed and the input for the new trailer VIN/ID is presented.

**Entry conditions:**
- Driver has an active equipment session.
- Driver explicitly triggers "Swap Trailer" action.

**Data captured at entry:**
- `currentTrailerId`, `currentTrailerVin`
- `sessionId`
- `initiatedAt` (device timestamp)

**Allowed transitions:**
- → `vin_resolving` when driver inputs or scans a new VIN.
- → `idle` if driver cancels before entering a VIN (no swap event created).

### `vin_resolving`
System is resolving the entered VIN against equipment records and checking for mismatches.

**Entry conditions:**
- New VIN has been entered and basic format validation passed (17 characters).

**Sub-states (internal):**
- `resolving` — looking up VIN in local cache or remote.
- `checking_mismatch` — comparing scanned metadata against database record.
- `soft_mismatch_detected` — minor discrepancy found; warning displayed but driver may proceed.
- `hard_mismatch_detected` — security or safety issue; block and escalate.

**Allowed transitions:**
- → `unhook_in_progress` when VIN is recognized and no hard mismatch (soft mismatch may show warning but allows proceed).
- → `swap_blocked` when VIN is unrecognized or hard mismatch detected.

### `unhook_in_progress`
Driver is confirming the unhook (drop) of the old trailer.

**Entry conditions:**
- VIN resolution passed (no hard block).
- Driver is ready to unhook the old trailer.

**Data captured:**
- `oldTrailerId`, `oldTrailerVin`
- `unhookGpsLat`, `unhookGpsLng` (automatically captured)
- `unhookTimestamp` (device timestamp)

**Required driver confirmations:**
- Doors locked: yes / no
- Landing gear down: yes / no

**Allowed transitions:**
- → `unhook_completed` when driver confirms drop status.
- → `swap_initiated` if driver backs out (unusual but allowed).

### `unhook_completed`
Old trailer has been dropped. Driver is ready to hook the new trailer.

**Entry conditions:**
- Drop status confirmed by driver.
- Unhook event saved locally.

**Allowed transitions:**
- → `hook_in_progress` when driver confirms ready to hook new trailer.
- → `unhook_in_progress` if driver needs to revise drop status (rare).

### `hook_in_progress`
Driver is connecting to the new trailer.

**Entry conditions:**
- Unhook is completed and persisted.
- Driver is at the new trailer.

**Data captured:**
- `newTrailerId`, `newTrailerVin`
- `hookGpsLat`, `hookGpsLng` (automatically captured)
- `hookTimestamp` (device timestamp)
- `connectionConfirmed`: true (driver confirms)

**Allowed transitions:**
- → `verification_required` when driver confirms connection.

### `verification_required`
Final verification before completing the swap. Checks for sync conflicts, assignment changes, or other issues that may have occurred during the swap process.

**Entry conditions:**
- Hook confirmed.
- Hook event saved locally.

**Checks performed:**
- No sync conflict with server (if online).
- New trailer assignment is still valid.
- Driver's session is still active.
- No intervening dispatch changes.

**Allowed transitions:**
- → `swap_completed` when all checks pass.
- → `swap_blocked` when verification fails.

### `swap_completed`
Terminal state. The trailer swap is complete and all database transitions have been applied (or queued for sync).

**Entry conditions:**
- All events saved locally: swap_initiated, unhook, hook.
- Verification passed.
- Database transitions applied locally (queued for remote sync).

**Data finalized:**
- Driver/asset assignment updated.
- Old trailer status: `In_Transit` → `Dropped_At_Storage` / `Available`.
- New trailer status: `Available` / `Staged` → `In_Transit`.
- Manifest audit trail appended.
- Notifications queued.

**Allowed transitions:**
- None. `swap_completed` is a terminal state for this swap.

### `swap_blocked`
Terminal state for a blocked swap attempt. The swap cannot proceed due to security, safety, or verification failure.

**Entry conditions:**
- Hard mismatch detected (wrong carrier, Out_of_Service, Stolen).
- Unrecognized VIN.
- Verification failure after hook.

**Allowed transitions:**
- → `idle` when the blocked state is acknowledged and the driver returns to the active session. The blocked swap event is preserved for audit.

## Equipment Session Integration

The trailer swap state machine runs within the context of the Equipment Session state machine:

```text
Equipment Session: active
  │
  ├── Trailer Swap: idle → … → swap_completed
  │     └── On completion: session remains active with new trailer
  │
  └── Trailer Swap: idle → … → swap_blocked
        └── On block: session remains active with old trailer
```

When a swap enters `swap_completed`, the equipment session's active trailer is updated to the new trailer. When a swap enters `swap_blocked`, the session's trailer assignment is unchanged.

## Event Types

| Event | Trigger | Data |
|---|---|---|
| `swap_initiated` | Driver selects "Swap Trailer" | Session ID, current trailer ID/VIN, timestamp |
| `swap_vin_entered` | Driver inputs/scans new VIN | New VIN, input method (scan/manual) |
| `swap_vin_resolved` | VIN matched to equipment record | Resolved trailer ID, VIN, plate, carrier |
| `swap_vin_unrecognized` | VIN not found in fleet | Entered VIN, block reason |
| `swap_soft_mismatch_detected` | Minor metadata discrepancy found | Mismatched fields, expected vs. actual values |
| `swap_hard_mismatch_detected` | Security/safety mismatch found | Mismatch type (wrong_carrier, out_of_service, stolen), block reason |
| `swap_unhook_completed` | Driver confirms old trailer drop | Old trailer ID/VIN, GPS, timestamp, doors_locked, landing_gear_down |
| `swap_hook_completed` | Driver confirms new trailer connection | New trailer ID/VIN, GPS, timestamp, connection_confirmed |
| `swap_verification_passed` | All post-hook checks pass | Verified checks summary |
| `swap_verification_failed` | Post-hook check fails | Failure reason, conflict details |
| `swap_completed` | Swap fully processed | Full swap summary, manifest audit trail entry |
| `swap_blocked` | Swap blocked at any stage | Block stage, block reason, escalation status |
| `swap_abandoned` | Driver abandons incomplete swap | Last state before abandonment |
| `swap_notification_dispatched` | Multi-party notification sent | Recipient type (fleet, hq, shipper), delivery channel |
| `swap_mismatch_escalated` | Hard mismatch escalated to security | Mismatch type, driver location, trailer details |

## Local-First Requirements

Every state transition event must be saved locally before any remote sync is attempted:

- **Swap initiation**: Save `swap_initiated` event locally first.
- **VIN resolution result**: Save resolution outcome locally.
- **Unhook event**: Save unhook data locally before attempting hook.
- **Hook event**: Save hook data locally before verification.
- **Mismatch events**: Save mismatch detection events locally for audit.
- **Completion/block**: Save terminal state locally.

### Local Storage Shape

```json
{
  "swapEventId": "swap_evt_01JZ_TRAILER_CHANGE",
  "eventType": "swap_hook_completed",
  "sessionId": "sess_driver123_2026-06-30",
  "driverId": "driver123",
  "oldTrailerId": "trailer_17",
  "oldTrailerVin": "1JJV532W17L098765",
  "newTrailerId": "trailer_22",
  "newTrailerVin": "2JJK643X28M109876",
  "swapInitiatedAt": "2026-06-30T10:15:00.000Z",
  "unhookCompletedAt": "2026-06-30T10:22:00.000Z",
  "hookCompletedAt": "2026-06-30T10:28:00.000Z",
  "unhookGps": { "lat": 41.8830, "lng": -87.6230 },
  "hookGps": { "lat": 41.8831, "lng": -87.6231 },
  "unhookDoorsLocked": true,
  "unhookLandingGearDown": true,
  "mismatchFlags": {
    "softMismatch": false,
    "hardMismatch": false
  },
  "swapState": "swap_completed",
  "occurredAt": "2026-06-30T10:28:00.000Z",
  "sync": {
    "status": "pending",
    "attempts": 0,
    "lastAttemptAt": null,
    "lastErrorCategory": null
  }
}
```

## Conflict Handling

| Conflict | Resolution |
|---|---|
| Dispatch changes trailer assignment while driver is in `unhook_in_progress` | Warn driver: "Dispatch has updated your trailer assignment. Continue with this swap or check updated assignment." Driver chooses. |
| Driver completes swap offline; server shows different trailer assignment on sync | Surface conflict: preserve local swap events. Dispatch/operations resolves. Do not silently overwrite. |
| Two drivers claim same new trailer simultaneously | First-completed-swap wins. Second driver sees "Trailer [ID] is no longer available." |
| Old trailer status already changed by another process before swap syncs | Append swap event to trailer history. Do not reverse the other process's status change. |
| Swap hard-blocked after the fact (offline swap, hard mismatch detected on sync) | Flag swap for review. Notify Fleet Operations. Do not retroactively undo the swap (driver is already on the road). Create a corrective action task. |
