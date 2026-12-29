# Equipment Validation — Prioritized Backlog

## P0 — Production Confidence (must ship before driver rollout)

| ID | Feature | Rationale |
|---|---|---|
| EV-001 | Checklist categories (Safety / Security / Documentation) with mandatory Pass/Fail enforcement | Drivers cannot skip items; DOT compliance requires explicit assessment of every item |
| EV-002 | Critical safety failure → Out_of_Service automatic status transition | If a driver flags a brake failure, the equipment must be locked immediately — no manual dispatch step |
| EV-003 | Quad-Capture Rule enforcement (4 mandatory photos, live camera only) | Physical evidence of inspection is the core fraud prevention; without it the entire pre-trip is unverifiable |
| EV-004 | Photo metadata attachment (timestamp, driver ID, GPS) | Tamper-proof metadata is required for DOT audit; without it photos are just images with no chain of custody |
| EV-005 | Anti-Gallery / Live-Camera Lock | Prevents drivers from reusing old photos; without this the Quad-Capture Rule has no teeth |
| EV-006 | Triple-Match Rule (Driver + Truck + Trailer vs Dispatch Manifest) | Fundamental safety: driver must not roll out with wrong equipment or wrong assignment |
| EV-007 | Mandatory field blocking — submit blocked if any item is unassessed | Even if categories work, a driver could "accidentally" skip items without enforcement |

## P1 — Operational Integrity (first iteration after P0)

| ID | Feature | Rationale |
|---|---|---|
| EV-008 | Time-on-Task Gatekeeper with Speed_Run_Anomalous_Event logging | Catches drivers trying to breeze through checklist; logs to compliance profile for pattern detection |
| EV-009 | GPS Distance Check (50-foot threshold from asset location) | Ensures driver is physically present at the equipment; prevents remote "inspection" from the cab |
| EV-010 | Orphaned Asset Check (trailer assigned to another driver) | Prevents two drivers from claiming the same trailer; critical for fleet operations dispatch accuracy |
| EV-011 | Offline-first inspection save with sync queue | Drivers operate in yards with poor signal; inspection must complete and queue for later sync |
| EV-012 | Photo sync status indicators (per-photo pending/uploading/synced/failed) | Transparency: driver must know if photos uploaded; critical after offline capture |
| EV-013 | Permission guardrails for camera, location at point of capture | Prevents silent failures; camera denial must block photo stage with clear messaging |

## P2 — Compliance & Audit Depth (next iteration)

| ID | Feature | Rationale |
|---|---|---|
| EV-014 | Configurable speed-run thresholds per checklist size | 10-item checklist vs 50-item need different time gates |
| EV-015 | GPS Distance Check — grace period (60-second window to move closer) | Avoids false positives from GPS drift or brief walk to the other side of the trailer |
| EV-016 | GPS Distance Check — accuracy degradation handling | Poor GPS in covered yards shouldn't block inspections indefinitely |
| EV-017 | Photo retake logging (excessive retakes flagged as potential tampering) | Pattern detection: driver retaking photos 10+ times may be trying to hide something |
| EV-018 | Inspection conflict resolution on sync (offline inspection vs server state) | Edge case: driver completes offline, dispatch changed assignment while offline |
| EV-019 | Tamper-evident audit trail entries for all validation events | Every flag, fault, and anomaly creates an immutable audit record |

## P3 — Polish & Edge Cases (post-launch refinement)

| ID | Feature | Rationale |
|---|---|---|
| EV-020 | OCR cross-reference for plate photos (detect mismatched plate text) | Future enhancement: automated validation that the photo matches the digital record |
| EV-021 | Seal number manual entry cross-reference against photo | Driver types seal number; future OCR could auto-verify |
| EV-022 | Driver compliance profile aggregation across inspections | Fleet managers see which drivers have speed-run patterns over time |
| EV-023 | Fleet Maintenance repair ticket routing integration | Automated ticket creation when Out_of_Service is triggered |
| EV-024 | Multi-trailer inspection support (driver inspects multiple trailers in one session) | Some loads involve two trailers; current design assumes one truck + one trailer |
| EV-025 | Inspection photo watermarking (driver ID + timestamp burned into image) | Visual tamper-proofing beyond metadata; visible in the image itself |

## Dependency Map

```text
P0 (EV-001–EV-007)
  └── P1 (EV-008–EV-013) depends on P0 checklist/types + photo capture
        └── P2 (EV-014–EV-019) depends on P1 security flags + sync
              └── P3 (EV-020–EV-025) depends on P2 audit depth
```

## Effort Sizing

| Priority | Story Points | Calendar Estimate |
|---|---|---|
| P0 | 21 | 2–3 weeks |
| P1 | 15 | 1–2 weeks |
| P2 | 8 | 1 week |
| P3 | 8 | 1–2 weeks |
| **Total** | **52** | **5–8 weeks** |
