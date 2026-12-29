# Veloz Driver — Pre-Trip Inspection Core Data & Rules Architecture

## Purpose

This package defines the production database schema, acceptance criteria, deduplication engine, and auto-launch rules for Truck & Trailer Pre-Trip Inspections in the existing Expo Driver app. It establishes the core entities, data integrity rules, and DOT compliance tracking before any UI or scanner implementation begins.

This is documentation, architecture specification, and implementation guidance only. It does not create app screens, runtime logic, Firestore collections, mock data, or QR scanning behavior.

## Deliverable Tree

```text
expo/docs/pre-trip-inspection/
├── README.md
├── database-schema.md
├── dedupe-engine.md
├── launch-criteria.md
├── acceptance-criteria.md
├── prioritized-backlog.md
├── state-model.md
├── firestore-data-shape.md
├── observability-schema.json
├── security-privacy-notes.md
└── e2e/
    └── pre-trip-inspection.feature
```

## Scope

### Equipment Profiles
- Extend existing `TruckProfile` and `TrailerProfile` types with DOT-required VIN and license plate fields.
- Define the canonical equipment identity for deduplication and inspection tracking.
- Maintain backward compatibility with existing driver assignment, shipment, and equipment session data.

### Scan & Dedupe Rules
- Define a deduplication engine that prevents duplicate daily inspection logs when the same trailer VIN is scanned more than once within a rolling 24-hour window.
- Log a `scan_already_exists` event and redirect the driver to the existing inspection record.

### Auto Pre-Trip Launch Criteria
- Define the three mandatory gate conditions that must all pass before a pre-trip inspection flow can open:
  - **Time Gate**: Current system time within the driver's scheduled shift start ± 1 hour.
  - **Geofence Gate**: Device GPS inside a designated terminal or depot geofence.
  - **Required Items Gate**: Active checklist and required tied-down items (e.g., hazmat manifests, equipment) verified in the database.

### Daily Status Logs
- Define a DOT-compliant status tracking table with states: `Pending`, `In Progress`, `Complete`.
- Each log ties a specific truck and trailer to a specific driver, date, and shift.
- Status transitions are auditable and locally durable.

## Architecture Alignment

- Respect the existing Driver app architecture: domain types, shipment timeline, driver loads, driver navigation, evidence, sync, and messaging.
- Respect the Reliability & Sync Engine: local-first writes, pending/syncing/failed/synced transparency, retry-safe operations.
- Respect the Driver Equipment Sessions package: session state model, equipment confirmation flow, equipment switch events.
- Respect the Driver Experience package: clear field UI patterns, low-friction flows.
- Respect the Operational Validation package: shipment lifecycle, POD, SOS, messaging test coverage.

## Non-goals

- No new app screens.
- No Driver Dashboard redesign.
- No production app logic changes.
- No Firestore collection creation.
- No mock data.
- No QR scanner implementation (reserved for future work).
- No automatic pre-trip workflow implementation (reserved for future work).
- No new runtime dependencies.
- No SMS, Twilio, or phone call integration.
- No change to existing SOS, messaging, or shipment behavior.
