# Pre-Trip Inspection — Scan & Deduplication Engine

## Purpose

Prevent duplicate daily inspection logs when a driver scans the same trailer VIN more than once within a rolling 24-hour window. This engine ensures DOT-compliant audit trails by guaranteeing exactly one inspection log per driver + truck + trailer + date combination.

## Core Rule

**One inspection log per driver + truck + trailer + calendar date.**

If a scan attempt would create a duplicate, the engine:
1. Does NOT create a new inspection log.
2. Logs a `scan_already_exists` audit event.
3. Redirects the driver to the existing inspection record.

## Rolling 24-Hour Window

The deduplication window is based on the **calendar date** of the inspection, not a literal 24-hour clock window. This aligns with DOT daily inspection requirements:

- **Window definition**: The inspection date (e.g., `2026-06-30`) derived from the driver's local timezone.
- **Duplicate check**: Look for any existing status log where `driverId`, `truckId`, `trailerId`, and `inspectionDate` all match.
- **Midnight crossover**: If a driver starts an inspection at 11:45 PM and finishes at 12:10 AM, the inspection date is the date when the inspection was started. A new scan after midnight (for the same equipment) would check against the *next* calendar date and would NOT be a duplicate if no log exists for that new date.

## Deduplication Flow

```text
Driver scans trailer VIN
  │
  ├── Resolve VIN to internal trailerId
  │     ├── VIN recognized? ──No──► Block: "Unrecognized equipment"
  │     └── VIN recognized ──Yes──► Continue
  │
  ├── Check existing status log for:
  │     driverId + truckId + trailerId + inspectionDate
  │     │
  │     ├── No existing log ──────► Proceed: create new pending log
  │     │
  │     └── Existing log found ──► Check status:
  │           ├── pending ────────► Redirect to existing log
  │           ├── in_progress ────► Redirect to existing log
  │           └── complete ───────► Redirect to existing log (view-only)
  │
  └── Always log audit event
```

## Audit Events

### `scan_already_exists`

Emitted when a duplicate scan is detected. Contains:

```json
{
  "eventType": "scan_already_exists",
  "driverId": "driver123",
  "truckId": "truck_42",
  "truckVin": "1FUJGLDR8CSBS1234",
  "trailerId": "trailer_17",
  "trailerVin": "1JJV532W17L098765",
  "scannedVin": "1JJV532W17L098765",
  "inspectionDate": "2026-06-30",
  "existingLogId": "pre_trip_driver123_2026-06-30_truck_42",
  "existingLogStatus": "in_progress",
  "occurredAt": "2026-06-30T14:22:00.000Z",
  "redirectTarget": "existing_inspection"
}
```

### `scan_attempt_blocked`

Emitted when a scan cannot proceed because the VIN is unrecognized or the equipment does not match the driver's current assignment:

```json
{
  "eventType": "scan_attempt_blocked",
  "driverId": "driver123",
  "scannedVin": "UNKNOWN_VIN_12345",
  "blockReason": "unrecognized_vin",
  "occurredAt": "2026-06-30T14:20:00.000Z"
}
```

### `scan_resolved_to_existing`

Emitted when the dedupe engine successfully redirects the driver to an existing inspection:

```json
{
  "eventType": "scan_resolved_to_existing",
  "driverId": "driver123",
  "existingLogId": "pre_trip_driver123_2026-06-30_truck_42",
  "existingLogStatus": "in_progress",
  "occurredAt": "2026-06-30T14:22:01.000Z"
}
```

## Driver UX Contract

When the deduplication engine redirects the driver:

1. **Clear messaging**: "You already have an inspection in progress for this trailer today."
2. **Action options**:
   - Continue existing inspection (navigate to in-progress log).
   - View completed inspection (navigate to completed log, read-only).
3. **No silent failures**: The driver must never scan a VIN and see nothing happen. Every scan produces either a new log or a visible redirect explanation.
4. **Offline behavior**: If the device is offline, the dedupe check runs against the local cache. The existing Reliability & Sync Engine ensures local records are available for deduplication even without connectivity.

## Edge Cases

### Same VIN, Different Truck
If a driver scans the same trailer VIN but with a different truck (e.g., switched trucks mid-day), the combination `driverId + truckId + trailerId + inspectionDate` is different — this is a **new inspection**, not a duplicate. The earlier inspection with the previous truck remains valid.

### Multiple Trailers, Same Day
A driver may inspect multiple trailers in a single day. Each trailer produces its own status log. The dedupe check is per-trailer, not per-day.

### VIN Correction After Inspection
If a trailer's VIN is corrected in the equipment profile after an inspection was already completed, the existing status log retains the VIN as it was at inspection time (audit snapshot rule). A new scan with the corrected VIN resolves to the *updated* trailer record. If the VIN differs enough that the system treats it as a new trailer, the dedupe engine checks against the new trailer ID — not the old one.

### Force-Closed App During Scan
If the app is killed between VIN resolution and dedupe check, the scanner intent is lost. On next launch, the driver must scan again. No partial record is left behind because the dedupe check itself is atomic: it either creates a log or redirects — no intermediate state.

## Integration with Existing Architecture

- **VIN resolution**: Uses existing equipment profile data (see `database-schema.md`). No new collection needed.
- **Dedupe check**: Queries existing pre-trip status logs locally first (offline-first), then confirms against remote state once connected.
- **Audit events**: Saved locally via the Reliability & Sync Engine, synced when connectivity allows.
- **Redirect navigation**: Uses existing app navigation patterns. Opens the existing inspection screen with the resolved log ID.
