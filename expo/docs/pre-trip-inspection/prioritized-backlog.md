# Pre-Trip Inspection — Prioritized Backlog

## P0 — Production Inspection Integrity (DOT Compliance)

### PT-P0-001 — Equipment VIN and plate schema
- Extend existing `TruckProfile` and `TrailerProfile` types with DOT-required VIN, plate, and plateState fields.
- Acceptance: every truck and trailer record referenced by an inspection carries canonical VIN identity.

### PT-P0-002 — Deduplication engine
- Build the scan deduplication engine enforcing one inspection log per driver + truck + trailer + date.
- Log `scan_already_exists` audit events for every duplicate detection.
- Acceptance: driver cannot create duplicate inspection logs; every scan produces either a new log or a clear redirect.

### PT-P0-003 — Time gate
- Implement the ±1 hour shift window gate using device system time.
- Handle midnight crossover shifts.
- Acceptance: pre-trip only launches within the driver's shift window.

### PT-P0-004 — Geofence gate
- Implement terminal/depot geofence check using GPS and cached geofence polygons.
- Handle poor GPS accuracy with verifying state and timeout.
- Acceptance: pre-trip only launches when driver is at the terminal.

### PT-P0-005 — Required items gate
- Aggregate checklist and tied-down item verification from existing shipment, equipment, and driver data.
- Distinguish critical items (block launch) from non-critical items (warn but allow).
- Acceptance: pre-trip only launches when required safety items are confirmed.

### PT-P0-006 — Daily status log state machine
- Implement `pending → in_progress → complete` state transitions with audit timestamps.
- Enforce immutability of completed logs.
- Acceptance: every inspection produces a DOT-compliant status log.

### PT-P0-007 — VIN audit snapshot
- Freeze VIN and plate at inspection time in the status log.
- Do not retroactively alter inspection logs when equipment profiles are updated.
- Acceptance: audit trail preserves the truth as it was at inspection time.

---

## P1 — Field-Ready Driver Experience

### PT-P1-001 — Gate status UI
- Display gate evaluation results clearly: which gates passed, which failed, and why.
- Show a combined gate status indicator (all three green = ready; any red = blocked).
- Acceptance: driver understands immediately whether pre-trip is available and what is missing.

### PT-P1-002 — Redirect flow from dedupe
- Navigate driver to existing inspection when duplicate scan detected.
- Support continue-in-progress and view-completed modes.
- Acceptance: driver never sees a blank screen after scanning.

### PT-P1-003 — Offline gate evaluation
- Cache geofence polygons and required item data for offline gate evaluation.
- Block gate with clear message when required data is not cached.
- Acceptance: pre-trip launch criteria work offline when data is cached.

### PT-P1-004 — VIN resolution feedback
- Show recognized equipment label immediately after VIN scan/resolution.
- Show "Unrecognized equipment" with retry when VIN is not found.
- Acceptance: driver always knows whether the scan was recognized.

### PT-P1-005 — Shift window messaging
- Display the shift start time and the active window clearly.
- Show countdown when approaching window close.
- Acceptance: driver is never confused about why pre-trip is or is not available.

---

## P2 — Operational Robustness

### PT-P2-001 — Gate evaluation replay
- Allow driver to re-evaluate all gates after a failure without leaving the screen.
- Provide per-gate retry for geofence accuracy issues.
- Acceptance: driver can recover from transient gate failures.

### PT-P2-002 — Dispatcher bypass for gates
- Define a dispatcher-authorized bypass for time/geofence gates in genuine operational exceptions.
- Log every bypass with dispatcher identity and reason.
- Acceptance: operations can override gates when necessary, with full audit trail.

### PT-P2-003 — Inspection summary for Dispatch/HQ
- Surface pre-trip status log completion to Dispatch/HQ operational views.
- Show truck/trailer VIN, inspection status, and timestamp.
- Acceptance: Dispatch knows which drivers have completed pre-trip inspections.

### PT-P2-004 — DOT export readiness
- Define the export format for inspection logs to satisfy DOT officer requests.
- Include all required fields: driver, truck VIN, trailer VIN, date, time, status, checklist items.
- Acceptance: inspection data can be exported in a DOT-reviewable format.

---

## P3 — Advanced and Future-Ready

### PT-P3-001 — QR-enabled VIN scan
- Reserve QR scanning integration for VIN barcodes on truck/trailer door frames.
- Acceptance: future QR scanner can populate VIN field directly.

### PT-P3-002 — Automatic pre-trip workflow
- Define the full inspection checklist workflow (lights, tires, brakes, coupling, etc.) without implementing it.
- Acceptance: `in_progress` state can later route into a step-by-step inspection flow.

### PT-P3-003 — Defect reporting integration
- Allow defects found during pre-trip to create maintenance records without implementing the maintenance workflow.
- Acceptance: inspection data model supports defect references.

### PT-P3-004 — Historical inspection analytics
- Track inspection completion rates, common defects, and time-to-complete.
- Acceptance: fleet safety can identify trends without accessing driver private data.

---

## Explicitly Out of Backlog for This Package

- Building QR scanner UI or camera integration.
- Implementing the full pre-trip checklist workflow (lights, tires, brakes, etc.).
- Creating new Firestore collections.
- Adding new runtime dependencies.
- Redesigning the Driver Dashboard or navigation.
- Creating demo or mock data.
- Modifying existing SOS, messaging, or shipment behavior.
