# Driver Equipment Sessions Prioritized Backlog

## P0 — Production Session Integrity

### ES-P0-001 — Local-first session intent model
- Define local-first session start/end/switch intents using the existing Reliability & Sync Engine.
- Persist driver ID, truck ID, trailer ID, session state, timestamps, and pending sync state before any remote write is attempted.
- Acceptance: session data survives app close, crash, and no-signal conditions.

### ES-P0-002 — Duplicate active session prevention
- Add a deterministic guard before session start to check for existing `active`, `paused`, `selecting_equipment`, or `verification_required` session state for the driver.
- Acceptance: repeated taps, app restart, and retry paths do not create duplicate active sessions.

### ES-P0-003 — Required truck assignment validation
- Use existing driver assignment data to validate truck presence before activation.
- Acceptance: missing truck assignment results in `blocked`, not a partial active session.

### ES-P0-004 — Required trailer assignment validation
- Validate trailer presence only when the route/load/work plan requires a trailer.
- Acceptance: trailer-required sessions are blocked if missing; trailer-not-required sessions are allowed with explicit not-required copy.

### ES-P0-005 — End session intent
- Define end-session behavior with local-first write, end timestamp, sync status, and idempotent completion.
- Acceptance: ending twice does not duplicate completion events.

## P1 — Field-Ready Driver UX

### ES-P1-001 — Session status surface specification
- Add guidance for persistent, compact display of session status without creating a new screen in this package.
- Acceptance: driver can identify not started, active, blocked, pending sync, and completed states without hunting.

### ES-P1-002 — Equipment switch flow guidance
- Define confirmation, reason capture, previous/new equipment IDs, and audit event shape for truck/trailer switches.
- Acceptance: equipment changes during active sessions remain traceable and do not create duplicate sessions.

### ES-P1-003 — Offline messaging and retry copy
- Align copy with existing sync status language: Pending, Syncing, Upload Failed - Retry, Synced.
- Acceptance: driver understands whether session changes are saved locally or confirmed remotely.

### ES-P1-004 — Dispatch/HQ visibility contract
- Define what HQ should see for active, blocked, paused, completed, and pending-sync session states.
- Acceptance: operational users can identify why a driver cannot start or complete a session.

## P2 — Future QR and Pre-Trip Readiness

### ES-P2-001 — QR-ready equipment identifiers
- Reserve stable fields for equipment QR identifiers without implementing scanner UI.
- Acceptance: future QR scanning can populate the same truck/trailer confirmation fields.

### ES-P2-002 — Pre-trip workflow handoff points
- Define session state handoffs for later automatic pre-trip checks without implementing the workflow.
- Acceptance: `verification_required` can later route into pre-trip requirements without changing base session states.

### ES-P2-003 — Conflict resolution guidance
- Define server conflict behavior when Dispatch changes assignment while the driver is offline.
- Acceptance: driver-confirmed local intent remains visible and conflict is surfaced instead of overwritten silently.

## P3 — Optimization and Analytics

### ES-P3-001 — Session duration and utilization analytics
- Capture sanitized duration metrics for operational planning.
- Acceptance: analytics exclude unnecessary location precision and sensitive notes.

### ES-P3-002 — Equipment availability trend reporting
- Track unavailable-equipment frequency by category without exposing driver private data.
- Acceptance: fleet operations can identify recurring equipment issues without reading private driver content.

## Explicitly Out of Backlog for This Package

- Building QR scanner UI.
- Implementing automatic pre-trip inspections.
- Creating new Firestore collections.
- Adding dependencies.
- Redesigning dashboard/session screens.
- Creating demo data.
