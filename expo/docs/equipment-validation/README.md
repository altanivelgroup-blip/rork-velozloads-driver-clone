# Veloz Driver — Equipment Validation, Checklist & Security Engine

## Purpose

This package defines the Equipment Validation and Security Verification Engine for the start-of-day pre-trip workflow. It specifies the validation rules, checklist structure, photo capture requirements, tamper-detection logic, and assignment verification rules that ensure physical asset integrity, DOT regulatory compliance, and fraud prevention before a driver can roll out.

This package includes both documentation/architecture specification AND production-ready service code that plugs into the existing Driver app architecture.

## Deliverable Tree

```text
expo/docs/equipment-validation/
├── README.md
├── acceptance-criteria.md
├── prioritized-backlog.md
├── state-model.md
├── firestore-data-shape.md
├── observability-schema.json
├── security-privacy-notes.md
└── e2e/
    └── equipment-validation.feature
```

**Implementation files** (not under docs/):

```text
expo/services/equipmentValidation.ts   ← Main validation engine
expo/types/checklist.ts               ← Checklist & photo capture types
```

## Scope

### Inspection Checklist Rules
- **Dynamic Categorization**: Every checklist item belongs to one of three categories — Safety, Security, or Documentation.
- **Mandatory Fields**: Every item must receive an explicit Pass or Fail input. Submission is blocked if any item is skipped.
- **Failure Protocol**: If any critical safety item fails, the equipment is automatically marked Out_of_Service. A repair ticket is routed to Fleet Maintenance and the driver's departure is blocked.

### Required Photo Captures
- **Quad-Capture Rule**: Four live photos are mandatory before a trip can be approved:
  1. Truck License Plate (matching the digital profile)
  2. Trailer License Plate / Rear Door View
  3. Trailer Coupling / Fifth Wheel Connection (proving secure physical latch)
  4. The High-Security Cargo Seal (clearly showing the printed seal number)
- **Metadata Validation**: Each photo carries a tamper-proof timestamp, driver ID watermark, and GPS coordinate payload.

### Security & Tamper Flags
- **Anti-Gallery / Live-Camera Lock**: The photo gallery is hard-blocked. Only photos taken live through the native camera interface in real-time are accepted.
- **Time-on-Task Gatekeeper**: If a driver completes a 30-item checklist in under 3 minutes, the submission is flagged as a Speed_Run_Anomalous_Event. The driver is not blocked, but the event is logged to the driver's compliance profile and Fleet Operations is alerted.
- **GPS Distance Check**: The driver's phone GPS is compared against the known location of the asset. If the driver is more than 50 feet from the trailer's registered location during an inspection attempt, a Distance_Validation_Fault is triggered.

### Assignment Verification Rules
- **Triple-Match Rule**: Before unlocking the trip, the backend verifies that the Driver ID, Truck VIN, and Trailer ID perfectly match the active row in the day's Dispatch Manifest Table.
- **Orphaned Asset Check**: If the scanned trailer is currently assigned to a different driver, the flow is paused, assignment overwrite is prevented, and a conflict resolution ticket is sent to Fleet Dispatch.

## Architecture Alignment

- Respect the existing Driver app architecture: domain types, shipment timeline, driver loads, driver navigation, evidence, sync, and messaging.
- Respect the Equipment Sessions package: session state model, equipment confirmation flow.
- Respect the Pre-Trip Inspection package: VIN-based equipment identity, deduplication patterns, DOT compliance data shapes, launch criteria (Time Gate, Geofence Gate, Required Items Gate).
- Respect the Reliability & Sync Engine: local-first writes, pending/syncing/failed/synced transparency, retry-safe operations.
- Respect the Driver Experience package: clear field UI patterns, low-friction flows.
- Respect the Operational Validation package: shipment lifecycle, POD, SOS, messaging test coverage.

## Non-goals

- No new app screens (checklist UI is defined in the Fast-Scan UX package).
- No Driver Dashboard redesign.
- No Firestore collection creation.
- No mock data.
- No SMS, Twilio, or email sending implementation.
- No repair ticket system integration (routing is defined; actual dispatch is future work).
- No new runtime dependencies.
