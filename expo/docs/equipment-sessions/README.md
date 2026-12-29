# Veloz Driver — Driver Equipment Sessions Planning Package

## Purpose

This package defines the production foundation for Driver Equipment Sessions in the existing Expo Driver app. It describes how a driver starts and ends a daily work session by confirming identity, truck assignment, trailer assignment, equipment availability, session start time, session end time, and session status.

This is documentation and implementation guidance only. It does not create app screens, runtime logic, Firestore collections, mock data, QR scanning, or automatic pre-trip workflows.

## Deliverable Tree

```text
expo/docs/equipment-sessions/
├── README.md
├── acceptance-criteria.md
├── prioritized-backlog.md
├── ui-specs.md
├── state-model.md
├── firestore-data-shape.md
├── observability-schema.json
├── security-privacy-notes.md
└── e2e/
    └── equipment-sessions.feature
```

## Scope

### Driver session confirmation
- Confirm the signed-in driver identity before session start.
- Confirm assigned truck and trailer before a session becomes active.
- Capture equipment availability checks using existing driver/shipment/sync architecture.
- Track session start time, end time, and status transitions.
- Provide clear blocked states when required equipment assignment is missing.

### Equipment assignment
- Truck assignment is required for an active work session.
- Trailer assignment is required when the driver’s route/load requires a trailer.
- Switching equipment during an active session requires confirmation and an audit-safe transition.
- Duplicate active sessions for the same driver must be prevented.

### Reliability alignment
- Respect the Reliability & Sync Engine: local-first intent, pending/syncing/failed/synced transparency, retry-safe writes, and offline durability.
- Respect the Driver Experience package: clear field UI, low-friction flows, no surprise workflow changes.
- Respect operational validation patterns for shipment lifecycle, SOS, messaging, POD, and dispatch visibility.

## Session States

- `not_started` — No work session is active for the driver.
- `selecting_equipment` — Driver is choosing or confirming assigned truck/trailer.
- `verification_required` — Required confirmation or availability check is incomplete.
- `active` — Driver has started the session with required equipment confirmed.
- `paused` — Session is temporarily paused without being completed.
- `completed` — Session has ended and is no longer active.
- `blocked` — Session cannot proceed due to missing assignment, permission failure, sync conflict, or unresolved equipment requirement.

## Future-Ready Foundations

This package prepares for later QR scanning and automatic pre-trip workflows by defining stable session states, equipment identifiers, audit events, offline behavior, and observability. QR scanning and automatic pre-trip workflows are intentionally not implemented or specified as active UI in this package.

## Non-goals

- No new app screens.
- No Driver Dashboard redesign.
- No production app logic changes.
- No Firestore collection creation.
- No mock data.
- No QR scanner implementation.
- No automatic pre-trip workflow implementation.
- No new runtime dependencies.
