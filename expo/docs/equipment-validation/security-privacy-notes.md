# Equipment Validation — Security & Privacy Notes

## Principles

- Inspection data is DOT-regulated operational data with legal implications.
- Store the minimum information needed for compliance verification.
- Preserve auditability without collecting unnecessary sensitive data.
- Use the existing authentication, sync, and permission architecture.
- Never introduce secrets, tokens, or credentials into inspection records.

## Driver Identity

Inspection records reference the authenticated driver ID and safe display label only.

Do not store:
- Passwords or auth tokens.
- Government ID documents or CDL images.
- Full personal profile snapshots beyond what is needed for the inspection.
- Private notes unrelated to equipment condition.

## Photo Metadata & Chain of Custody

### Metadata Storage

Photo metadata (timestamp, driver ID, GPS) must be stored **alongside** the photo, **not inside** the EXIF data. EXIF can be stripped by image processing, compression, or malicious actors. A separate metadata record tied to the photo by content hash or inspection ID provides an independent audit trail.

### Chain of Custody

Each photo has a verifiable chain:
1. Captured at time T by driver D at location L.
2. Metadata record created with hash of the image bytes.
3. Image and metadata stored as separate records.
4. On retrieval, hash of stored image is compared to metadata hash — mismatch indicates tampering.

### Anti-Tampering

- Photos are accepted only from the live camera (Anti-Gallery Lock).
- Photo files are stored with the original capture timestamp; modification timestamps are tracked separately.
- Retake counts are logged — excessive retakes of the same slot may indicate an attempt to stage a photo.

## Equipment Identity (VIN & Plate)

### Storage

VINs and license plates are operational identifiers required for DOT compliance:
- Store VINs and plates in equipment profiles, inspection logs, and verification records.
- Do not broadcast VINs or plates to unauthorized viewers.
- Hash VINs in telemetry and analytics events.
- VINs in audit logs should be accessible only to authorized operations and safety personnel.

### Data Minimization

Only store the VIN and plate for the specific truck and trailer being inspected. Do not pull the entire fleet inventory into the inspection record.

## GPS Data

### Point-in-Time Only

The inspection does NOT require continuous GPS tracking. GPS is captured:
- At the moment each checklist item is assessed.
- At the moment each photo is captured.
- At the moment the Triple-Match verification runs.

These are discrete snapshots, not a continuous track. This minimizes location data collection while satisfying DOT and security requirements.

### GPS Accuracy

GPS accuracy is recorded alongside each coordinate. Inspections with poor accuracy (> 20m) are flagged. The GPS Distance Check is deferred when accuracy is degraded.

### Distance Check Data

The distance check compares the driver's GPS to the asset's registered location. Only the computed distance (bucketed) and threshold result are stored. Raw coordinates are available in the inspection record but are NOT included in telemetry or analytics.

## Security Flags

### Speed Run Anomaly

- Driver is NOT blocked — the flag is informational for Fleet Operations.
- Multiple anomalies within 30 days escalate the driver's compliance profile.
- The flag is logged to the inspection record and the driver's aggregate compliance profile.
- Fleet Operations receives a notification with the anomaly details.

### Distance Violation

- Driver is warned but not immediately blocked (grace period).
- Persistent violations (> 60 seconds) escalate to Fleet Operations.
- The violation is logged but the inspection is not invalidated — it is flagged for review.

### Gallery Access Attempts

- Every attempt to access the gallery during photo capture is logged.
- Multiple attempts may indicate a pattern of trying to circumvent the live-camera requirement.
- The driver sees a warning on each attempt.

## Checklist Data Sensitivity

### Item Responses

Pass/Fail responses are operational data. They are not inherently sensitive but become sensitive when combined with driver notes:
- Driver notes are free-text fields where a driver may describe a defect in detail.
- These notes should be treated as sensitive operational data — not broadcast in telemetry, not included in aggregate reports without sanitization.

### Defect Photos

If a driver captures additional photos for a failed item (beyond the quad-capture), these photos may show equipment damage. They are:
- Accessible to Fleet Maintenance and authorized operations personnel.
- Not shared with shippers or customers.
- Preserved for DOT audit.

## Offline and Local Storage

Local-first inspection data should be protected:

- Persist only required fields for the inspection, checklist responses, photos, and audit events.
- Driver notes are stored locally but encrypted at rest via the platform's secure storage.
- Clear completed local queue items after successful sync according to existing retention policy.
- Preserve failed/pending items until the driver or support can recover them.
- Photos stored locally in app-specific storage, not the shared photo library.

## Permission Handling

Use existing permission management patterns (`expo/services/permissionManager.ts`):

| Permission | Required For | Behavior If Denied |
|---|---|---|
| Camera | All photo captures (4 quad-capture slots + defect photos) | Photo stage blocked; "Camera access required" overlay with Settings deep link. NO gallery fallback. |
| Location | GPS Distance Check, photo metadata GPS, item assessment GPS | Check runs with degraded accuracy warning; inspection proceeds with `location_not_verified` flag. Fleet Ops notified. |
| Notifications | Inspection completion confirmations, OOS alerts, conflict resolutions | Non-blocking warning; driver misses alerts but inspection proceeds. |

## Dispatch/HQ Visibility

Dispatch/HQ should be able to see operationally relevant inspection data:
- Driver inspection status.
- Truck/trailer VINs (authorized viewers only).
- Checklist completion summary (category-level: safety Pass/Fail counts, not individual items unless failed).
- Photo sync status.
- Security flag summary.
- Triple-Match verification result.
- Orphaned Asset conflict status.
- Departure unlock status.

Dispatch/HQ should NOT receive:
- Raw GPS coordinates (distance bucketed).
- Checklist item-level data for passed items.
- Driver private notes for passed items.
- Continuous location tracks.
- Photos unless specifically requested for investigation.

## Abuse and Misuse Cases

### Bypassing live-camera requirement
Mitigation: Anti-Gallery Lock enforced at the app level. Gallery access attempts are logged. Camera permission is checked at each capture, not just at session start.

### Speed-running the checklist
Mitigation: Time-on-Task Gatekeeper logs anomalies to compliance profile. Multiple anomalies within 30 days trigger escalation.

### Remote "inspection" (driver not physically at equipment)
Mitigation: GPS Distance Check verifies driver proximity to asset. Persistent violations flagged to Fleet Operations.

### Photo reuse (taking photos of old inspections)
Mitigation: Anti-Gallery Lock prevents selecting old photos. Timestamp + GPS metadata provides chain of custody. Retake pattern monitoring detects excessive retakes.

### Wrong equipment assignment
Mitigation: Triple-Match Rule cross-references driver, truck VIN, and trailer ID against dispatch manifest. Orphaned Asset Check prevents two drivers from claiming the same trailer.

### Offline data tampering
Mitigation: Device timestamps and server sync timestamps stored separately. Conflicts surfaced. Inspection completion events are immutable once synced.

## DOT Compliance Notes

### 49 CFR 396.11 — Driver Vehicle Inspection Report

The inspection checklist, photo evidence, and verification rules satisfy 49 CFR 396.11 requirements:

- **Driver identity**: Captured via authenticated driver ID on every checklist item and photo.
- **Vehicle identity**: Captured via immutable VIN and plate snapshot for both truck and trailer.
- **Date and time**: Captured via inspection date and per-item timestamps.
- **Inspection coverage**: All DOT-required inspection points covered by the Safety category items.
- **Defect reporting**: Failed items are documented with driver notes and photos; repair tickets are created automatically for safety failures.
- **Certification**: Driver confirms completion before departure unlock; this serves as the driver's signature.

### Retention

- Inspection records should be retained according to DOT requirements (minimum 3 months per 49 CFR 396.11).
- Photos and metadata should be retained for the same period.
- Local copies may be cleared after confirmed sync.
- Remote copies should follow company compliance retention policy.

### Data Export for DOT Review

Inspection data must be exportable in a DOT-officer-reviewable format with:
- Driver name and ID.
- Truck VIN, plate, and carrier information.
- Trailer VIN, plate, and carrier information.
- Inspection date, start time, completion time, duration.
- Checklist items assessed by category with Pass/Fail status.
- Any defects noted with driver notes and photos.
- Departure unlock status.
- Equipment Out_of_Service transitions (if any).

The export should not include:
- GPS coordinates (distance check results only).
- Telemetry or analytics metadata.
- Sync status details.
- Internal system identifiers irrelevant to the inspection.
- Security flag details (compliance profile data is separate from the inspection).
