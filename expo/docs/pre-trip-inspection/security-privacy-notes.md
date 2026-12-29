# Pre-Trip Inspection — Security & Privacy Notes

## Principles

- Store the minimum information needed for DOT-compliant pre-trip inspections.
- Preserve auditability without collecting unnecessary sensitive data.
- Use the existing authentication, sync, and permission architecture.
- Never introduce secrets, tokens, or credentials into inspection records.

## Driver Identity

Inspection records should reference the authenticated driver ID and safe display label only.

Do not store:
- Passwords or auth tokens.
- Government ID images.
- Full personal profile snapshots.
- Private notes unrelated to the inspection.

## Equipment Identity (VIN & Plate)

### Storage

VINs and license plates are operational identifiers required for DOT compliance. They are treated as sensitive operational data:

- Store VINs and plates in equipment profiles and inspection logs.
- Do not broadcast VINs or plates to unauthorized viewers.
- Hash VINs in telemetry and analytics events.
- VINs in audit logs should be accessible only to authorized operations and safety personnel.

### Data Minimization

Only store the VIN and plate for the specific truck and trailer being inspected. Do not pull the entire fleet inventory into the inspection log.

## Gate Evaluation Data

### Geofence Gate

- Store the terminal/depot center coordinate and the driver's distance from it.
- Do NOT store the driver's raw continuous GPS track.
- The geofence check is a point-in-time evaluation, not continuous tracking.
- The `gateResults` snapshot stores the minimum data needed to prove the driver was at the terminal: terminal center, driver coordinate at evaluation time, distance, and accuracy.

### Time Gate

- Store only the shift start time and the device time at evaluation.
- No additional timezone or location data is needed beyond what the shift definition already carries.

### Required Items Gate

- Store which items were confirmed/missing, not the full contents of manifests or checklists.
- Hazmat manifest confirmation is a boolean; do not store the manifest document itself.

## Status Log Audit Trail

### Immutable Snapshots

- VINs, plates, and equipment identifiers are frozen at inspection time.
- If equipment profiles are later corrected, inspection logs are not retroactively altered.
- This preserves the truth as the driver saw it at inspection time — a DOT requirement.

### Tamper Evidence

- Completed logs (`status: "complete"`) are immutable.
- Any attempt to modify a completed log must be logged as an audit event.
- The original data must be preserved even if a correction is later needed (corrections create a new audit event, they do not overwrite).

## Offline and Local Storage

Local-first inspection data should be protected as operational data:

- Persist only required fields for the status log and audit events.
- Avoid sensitive free-text fields unless necessary for defect reporting.
- Clear completed local queue items after successful sync according to existing retention policy.
- Preserve failed/pending items until the driver or support can recover them.

## Permission Handling

Use existing permission management patterns (`expo/services/permissionManager.ts`):

| Permission | Required For | Behavior If Denied |
|---|---|---|
| Location | Geofence Gate | Gate fails; driver sees "Location permission required to verify terminal presence" |
| Camera | Future QR VIN scan | Future gate; not implemented in this package |
| Notifications | Inspection reminders, shift window alerts | Warn driver that reminders will be missed; does not block inspection |

## Dispatch/HQ Visibility

Dispatch/HQ should be able to see operationally relevant inspection data:

- Driver inspection status (pending, in_progress, complete).
- Truck/trailer VINs (authorized viewers only).
- Gate evaluation results.
- Inspection timestamps.
- Sync status.

Dispatch/HQ should NOT receive:
- Continuous GPS tracks.
- Raw checklist item responses that may contain driver notes.
- The driver's full profile data beyond the display name.

## Abuse and Misuse Cases

### Duplicate inspections
Mitigation: Deduplication engine enforces one log per driver + truck + trailer + date. Every duplicate attempt is logged.

### VIN spoofing
Mitigation: VINs must match recognized equipment records. Unrecognized VINs are blocked with audit logging. Future QR scanning adds cryptographic verification.

### Offline manipulation
Mitigation: Device timestamps and server sync timestamps are stored separately. Conflicts are surfaced rather than silently overwritten.

### Time gate bypass
Mitigation: Shift start time is sourced from the driver's official schedule, not from the device clock. Device clock tampering cannot widen the gate window.

### Unauthorized inspection visibility
Mitigation: Inspection documents/events should be scoped through existing driver/company/team authorization rules.

## DOT Compliance Notes

### 49 CFR 396.11 — Driver Vehicle Inspection Report

The pre-trip inspection status log is designed to satisfy 49 CFR 396.11 requirements:

- **Driver identity**: Captured via authenticated driver ID.
- **Vehicle identity**: Captured via immutable VIN and plate snapshot.
- **Date and time**: Captured via inspection date and start/complete timestamps.
- **Inspection status**: Documented via `pending → in_progress → complete` state transitions.
- **Defect reporting**: Reserved for future defect workflow integration (not in this package).

### Retention

- Inspection logs should be retained according to DOT requirements (minimum 3 months from inspection date per 49 CFR 396.11).
- Local copies may be cleared after confirmed sync.
- Remote copies should follow company compliance retention policy.

## Data Export for DOT Review

Inspection data must be exportable in a DOT-officer-reviewable format:

- Driver name and ID.
- Truck VIN, plate, and carrier information.
- Trailer VIN, plate, and carrier information.
- Inspection date and time.
- Inspection status.
- Checklist items assessed.
- Any defects noted (future).

The export should not include:
- GPS tracks.
- Telemetry metadata.
- Sync status details.
- Internal system identifiers irrelevant to the inspection.
