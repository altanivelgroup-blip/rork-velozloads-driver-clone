# Driver Equipment Sessions State Model

## Core State Machine

```text
not_started
  └── start requested → selecting_equipment

selecting_equipment
  ├── required assignment missing → blocked
  ├── equipment selected but confirmation needed → verification_required
  └── equipment selected and confirmed → active

verification_required
  ├── verification completed → active
  ├── verification failed/unavailable equipment → blocked
  └── driver cancels before activation → not_started

active
  ├── driver pauses session → paused
  ├── driver ends session → completed
  ├── equipment switch requires reconfirmation → verification_required
  └── assignment/equipment conflict detected → blocked

paused
  ├── driver resumes → active
  └── driver ends session → completed

blocked
  ├── missing assignment resolved → selecting_equipment
  ├── equipment issue resolved → verification_required
  └── driver cancels before activation → not_started

completed
  └── terminal state for that session record
```

## State Definitions

### `not_started`
No active daily work session exists for the driver.

Entry conditions:
- Driver has not started a session today or current active session was completed.
- App has loaded enough profile/session state to know no active session exists.

Allowed transitions:
- `selecting_equipment` when start is requested.

### `selecting_equipment`
Driver is confirming truck/trailer assignment.

Entry conditions:
- Driver requested session start.
- Existing active/paused session guard passed.

Allowed transitions:
- `verification_required` when equipment is selected but availability confirmation remains.
- `active` when all equipment and availability requirements are satisfied.
- `blocked` when required assignment is missing.
- `not_started` if the driver cancels before any active session is created.

### `verification_required`
Driver must complete equipment availability or policy confirmation.

Entry conditions:
- Truck/trailer selected but additional confirmation required.
- Equipment switch requires re-verification.
- Future QR/pre-trip workflows may enter here later, but are not implemented in this package.

Allowed transitions:
- `active` when verification passes.
- `blocked` when verification fails.
- `not_started` only before activation if the start flow is cancelled.

### `active`
The driver has an active work session.

Entry conditions:
- Driver identity confirmed.
- Required truck confirmed.
- Required trailer confirmed or marked not required.
- Equipment availability confirmed.
- Start timestamp captured locally.

Allowed transitions:
- `paused` if pause is supported by operations policy.
- `verification_required` after equipment switch needing reconfirmation.
- `blocked` if active assignment conflict or equipment issue requires intervention.
- `completed` when driver ends session.

### `paused`
Session is temporarily stopped without being completed.

Entry conditions:
- Driver or operations policy pauses the session.

Allowed transitions:
- `active` when resumed.
- `completed` when ended.

### `completed`
Terminal state for a specific session.

Entry conditions:
- Driver ended the session.
- End timestamp captured locally.

Allowed transitions:
- None for the completed record.

### `blocked`
Session cannot proceed.

Entry conditions:
- Missing required truck.
- Missing required trailer.
- Required equipment unavailable.
- Permission policy failure.
- Duplicate active session conflict.
- Assignment conflict detected after offline state resolves.

Allowed transitions:
- `selecting_equipment` when assignment issue is resolved.
- `verification_required` when equipment issue is resolved but verification remains.
- `not_started` if start flow is cancelled before activation.

## Session Event Types

- `session_start_requested`
- `truck_selected`
- `trailer_selected`
- `equipment_availability_confirmed`
- `session_started`
- `session_paused`
- `session_resumed`
- `session_ended`
- `truck_switched`
- `trailer_switched`
- `session_blocked`
- `session_sync_failed`
- `session_sync_retried`
- `session_synced`

## Local-First Requirements

Each state-changing event should be saved locally before remote sync is attempted.

Required local fields:
- Session event ID.
- Driver ID.
- Session ID or deterministic session key.
- Previous state.
- Next state.
- Event type.
- Event timestamp from device.
- Sync status: pending, syncing, failed, synced.
- Retry count and last error category when applicable.

## Duplicate Prevention

Before starting a new session, the app should check local and synced state for any existing session where status is:
- `selecting_equipment`
- `verification_required`
- `active`
- `paused`

If found, the app should open or surface the current session state rather than creating a new one.

## Conflict Handling

Conflict examples:
- Dispatch changes assigned truck while driver is offline.
- Trailer requirement changes while start intent is pending sync.
- Driver ends a locally active session that the server has already marked blocked.

Required behavior:
- Do not silently overwrite driver-confirmed local intent.
- Preserve both local event and remote conflict context.
- Surface a blocked or verification-required state with clear operator/driver resolution path.
