# Veloz Driver — Trailer Change Workflow & Data Architecture

## Purpose

This package defines a production-grade Trailer Change Workflow engine for the existing Expo Driver app. It specifies how a driver initiates a live trailer swap, how the system captures unhook/hook events with GPS and timestamps, how multi-party notifications fire, how database state transitions execute, and how metadata mismatch reconciliation protects against wrong-trailer and security-risk scenarios.

This is documentation, architecture specification, and implementation guidance only. It does not create app screens, runtime logic, Firestore collections, mock data, or notification integrations.

## Deliverable Tree

```text
expo/docs/trailer-change/
├── README.md
├── acceptance-criteria.md
├── prioritized-backlog.md
├── state-model.md
├── firestore-data-shape.md
├── observability-schema.json
├── security-privacy-notes.md
└── e2e/
    └── trailer-change.feature
```

## Scope

### Workflow & Event Flow
- **Trigger Event**: Driver initiates a Trailer Swap from the mobile UX during an active equipment session.
- **Swap Action**: Driver inputs or scans the new trailer VIN/ID. The system captures GPS location and timestamp of the swap automatically.
- **Unhook Event**: Logs the final drop-status of the old trailer — location, doors locked, landing gear down.
- **Hook Event**: Logs the connection status of the new trailer.

### Multi-Party Notifications
- **Fleet Managers / Dispatch**: Immediate high-priority alert with driver name, old trailer ID, new trailer ID, GPS coordinates, and updated ETA.
- **HQ / Operations ERP**: Webhook payload to the central TMS to update active manifest and payroll routing logs.
- **Shipper / Customer**: If the trailer contains dedicated customer freight, an automated status update confirms the trailer change with no expected delivery delay.

### Database State Transitions
- **Driver/Asset Assignment**: Change active trailer foreign key from old to new.
- **Old Trailer**: Transition from `In_Transit` to `Dropped_At_Storage` or `Available`, with last known GPS.
- **New Trailer**: Transition from `Available` or `Staged` to `In_Transit`, with current driver assignment.
- **Manifest/Trip**: Set `trailer_swapped` flag. Append full swap history as a JSON entry to the trip audit trail.

### Metadata Mismatch & Reconciliation Engine
- **Soft Mismatch** (data typo / minor discrepancy): VIN matches but license plate or trailer color differs. Allow the driver to proceed. Flag the asset for `Pending_Data_Audit` and notify Fleet Maintenance.
- **Hard Mismatch** (wrong trailer / security risk): Scanned trailer ID belongs to a different carrier, or is marked `Out_of_Service` / `Stolen`. Hard-block the workflow. Display a red critical alert to the driver: "Security Alert: Scanned trailer does not match dispatch instructions. Contact Fleet Operations immediately." Escalate to HQ Security and Fleet Management.

## Architecture Alignment

- Respect the existing Driver app architecture: domain types, shipment timeline, driver loads, driver navigation, evidence, sync, and messaging.
- Respect the Equipment Sessions package: session state model (`active`, `verification_required`, `blocked`), equipment confirmation flow, equipment switch events.
- Respect the Reliability & Sync Engine: local-first writes for all swap events, pending/syncing/failed/synced transparency, retry-safe operations.
- Respect the Driver Experience package: clear field UI patterns, low-friction flows, no surprise workflow changes.
- Respect the Operational Validation package: shipment lifecycle, POD, SOS, messaging test coverage.
- Respect the Pre-Trip Inspection package: VIN-based equipment identity, deduplication patterns, DOT compliance data shapes.

## Non-goals

- No new app screens.
- No Driver Dashboard redesign.
- No production app logic changes.
- No Firestore collection creation.
- No mock data.
- No QR scanner implementation changes.
- No SMS, Twilio, or email sending implementation.
- No TMS webhook integration implementation.
- No new runtime dependencies.
- No change to existing SOS, messaging, POD, or shipment behavior.
- No automatic pre-trip workflow changes.
