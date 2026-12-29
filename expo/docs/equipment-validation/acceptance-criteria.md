# Equipment Validation — Acceptance Criteria

## Inspection Checklist Rules

### AC-CHK-01: Dynamic Categorization
**Given** a pre-trip checklist is loaded for a truck and trailer combination
**When** the checklist items are presented to the driver
**Then** every item is tagged with exactly one category: `safety`, `security`, or `documentation`
**And** the category is visually distinguishable
**And** items are grouped by category for efficient walk-around

### AC-CHK-02: Mandatory Pass/Fail
**Given** a driver is evaluating checklist items
**When** the driver attempts to submit the checklist without assessing every item
**Then** submission is blocked
**And** the driver sees: "All inspection items must be marked Pass or Fail before submitting."
**And** unassessed items are highlighted

### AC-CHK-03: Critical Safety Failure → Out_of_Service
**Given** a driver marks any critical safety item as Fail (e.g., brakes, tires, lights, coupling)
**When** the failure is recorded
**Then** the equipment is automatically transitioned to Out_of_Service status
**And** a repair ticket event is created and queued for Fleet Maintenance
**And** the driver's departure is blocked
**And** the driver sees: "Critical safety failure detected. This [truck/trailer] has been marked Out of Service. Fleet Maintenance has been notified."

### AC-CHK-04: Non-critical Failure Warning
**Given** a driver marks a non-critical item as Fail (e.g., spare fuses, minor documentation issue)
**When** the failure is recorded
**Then** the driver receives a warning but is NOT blocked from departure
**And** the failure is logged to the inspection record
**And** Fleet Maintenance receives a non-urgent notification

### AC-CHK-05: Checklist Category Definitions
The three categories and their item assignments remain consistent:

| Category | Items | Blocking |
|---|---|---|
| Safety | Brakes, Tires, Lights, Coupling, Fifth Wheel, Emergency Equipment | Yes — Fail = Out_of_Service |
| Security | Cargo Locks, Door Seals, Cargo Seal Number, Kingpin Lock | Yes — Fail = blocked departure |
| Documentation | Registration, Permits, Insurance, Hazmat Manifest | No — Fail = warning only |

---

## Required Photo Captures

### AC-PHOTO-01: Quad-Capture Mandatory
**Given** a driver is completing the pre-trip inspection
**When** the driver reaches the photo capture stage
**Then** four specific photos are required:
  1. Truck License Plate (must match digital profile plate number)
  2. Trailer License Plate / Rear Door View
  3. Trailer Coupling / Fifth Wheel Connection
  4. High-Security Cargo Seal (showing printed seal number)
**And** the submission cannot proceed until all four photos are captured
**And** each photo slot shows a clear label describing what must be photographed

### AC-PHOTO-02: Photo Metadata Tamper-Proofing
**Given** a driver captures a required photo
**When** the photo is saved
**Then** the following metadata is embedded and cannot be stripped by the driver:
  - Timestamp (ISO 8601, device time at capture)
  - Driver ID (authenticated driver identifier)
  - GPS coordinates (lat, lng, accuracy in meters)
**And** the metadata is stored alongside the photo, not inside the image EXIF (which can be stripped)

### AC-PHOTO-03: Plate Photo Cross-Reference
**Given** a driver captures the truck license plate photo
**When** the photo is submitted
**Then** the system records that the plate photo was taken for the specific truck profile
**And** if the captured plate text does not match the digital profile (detected via future OCR), the mismatch is flagged

### AC-PHOTO-04: Seal Number Readability
**Given** a driver captures the cargo seal photo
**When** the photo is submitted
**Then** the system records that the seal photo was captured
**And** the driver is prompted to manually enter the seal number visible in the photo for cross-reference

### AC-PHOTO-05: Retake Capability
**Given** a driver has captured a required photo
**When** the driver taps "Retake" on any photo slot
**Then** the previous photo is discarded
**And** the camera reopens for that specific slot
**And** the retake count is logged (excessive retakes may indicate tampering)

---

## Security & Tamper Flags

### AC-SEC-01: Anti-Gallery / Live-Camera Lock
**Given** a driver is in the photo capture stage of the pre-trip inspection
**When** the driver attempts to select a photo from the device gallery
**Then** gallery access is hard-blocked
**And** the driver sees: "Photos must be captured live through the camera. Gallery photos cannot be used for inspection evidence."
**And** only the live camera interface is available

### AC-SEC-02: Time-on-Task Gatekeeper
**Given** a driver submits a completed 30-item checklist
**When** the total inspection duration (from first Pass/Fail to submission) is less than 3 minutes
**Then** the submission is accepted (driver is NOT blocked)
**And** a Speed_Run_Anomalous_Event is logged to the driver's compliance profile
**And** Fleet Operations receives an alert: "Possible speed-run inspection detected for Driver [Name] — 30 items completed in [duration]."
**And** the inspection log is flagged with `speedRunAnomaly: true`

### AC-SEC-03: Speed-Run Thresholds
The time thresholds are configurable per checklist size:

| Checklist Size | Minimum Reasonable Time | Threshold |
|---|---|---|
| 10 items | 2 minutes | < 1 minute triggers alert |
| 20 items | 3 minutes | < 2 minutes triggers alert |
| 30 items | 5 minutes | < 3 minutes triggers alert |
| 50 items | 8 minutes | < 5 minutes triggers alert |

### AC-SEC-04: GPS Distance Check
**Given** a driver is performing a trailer inspection
**When** the driver marks a checklist item as Pass or Fail
**Then** the system compares the device GPS to the trailer's registered location
**And** if the distance exceeds 50 feet (15 meters), a Distance_Validation_Fault is triggered
**And** the driver sees: "You appear to be too far from the trailer to perform a valid inspection. Please move closer to the trailer."
**And** the fault is logged to the inspection record

### AC-SEC-05: GPS Distance Check — Grace Period
**Given** a Distance_Validation_Fault has been triggered
**When** the driver moves within 50 feet of the trailer within 60 seconds
**Then** the fault is cleared
**And** the driver can continue the inspection
**And** the transient fault is logged but not escalated

### AC-SEC-06: GPS Distance Check — Persistent
**Given** a Distance_Validation_Fault persists for more than 60 seconds
**When** the driver continues marking items despite the fault
**Then** the inspection log is flagged with `distanceViolation: true`
**And** Fleet Operations receives an alert
**And** the inspection is not invalidated but is flagged for review

### AC-SEC-07: GPS Accuracy Degradation
**Given** the device GPS accuracy drops below 20 meters
**When** the GPS distance check is performed
**Then** the check is deferred with "Improving GPS accuracy..." rather than failing
**And** if accuracy does not improve within 30 seconds, the check proceeds with a warning
**And** the inspection log notes the degraded accuracy

---

## Assignment Verification Rules

### AC-ASGN-01: Triple-Match Rule
**Given** a driver has completed the pre-trip inspection and attempts to unlock the trip
**When** the verification runs
**Then** all three must match the active Dispatch Manifest row:
  - Driver ID
  - Truck VIN
  - Trailer ID
**And** if any of the three does not match, the trip is not unlocked

### AC-ASGN-02: Triple-Match — Driver Mismatch
**Given** the driver ID does not match the Dispatch Manifest
**When** the Triple-Match check runs
**Then** the driver sees: "Your driver profile does not match the dispatch assignment for this load. Contact Fleet Dispatch."
**And** the mismatch is logged

### AC-ASGN-03: Triple-Match — Truck Mismatch
**Given** the truck VIN does not match the Dispatch Manifest
**When** the Triple-Match check runs
**Then** the driver sees: "The truck you inspected does not match your dispatch assignment. Verify you are inspecting the correct truck."
**And** the mismatch is logged

### AC-ASGN-04: Triple-Match — Trailer Mismatch
**Given** the trailer ID does not match the Dispatch Manifest
**When** the Triple-Match check runs
**Then** the driver sees: "The trailer you inspected does not match your dispatch assignment. Verify you are connected to the correct trailer."
**And** the mismatch is logged

### AC-ASGN-05: Orphaned Asset Check
**Given** a driver scans a trailer that is currently assigned to a different driver
**When** the Orphaned Asset Check runs
**Then** the flow is paused
**And** the assignment overwrite is prevented
**And** a conflict resolution ticket is queued for Fleet Dispatch
**And** the driver sees: "This trailer is currently assigned to another driver. Fleet Dispatch has been notified. Do not proceed until the conflict is resolved."
**And** the other driver is notified of the potential conflict

### AC-ASGN-06: Orphaned Asset — Dispatch Resolution
**Given** an Orphaned Asset conflict has been detected
**When** Fleet Dispatch resolves the conflict (reassigns or confirms)
**Then** the original driver receives a push notification with the resolution
**And** the inspection can proceed if the trailer is confirmed for this driver
**And** the conflict resolution is logged to the trip audit trail

---

## Offline Behavior

### AC-OFF-01: Offline Checklist Completion
**Given** a driver is completing a checklist offline
**When** all items are assessed and photos are captured
**Then** the inspection is saved locally with sync status `pending`
**And** all validation rules (mandatory Pass/Fail, categories, photo count) are enforced locally
**And** the driver can proceed without connectivity

### AC-OFF-02: Offline Photo Capture
**Given** a driver captures required photos offline
**When** the photos are saved
**Then** metadata (timestamp, driver ID, GPS) is attached locally
**And** photos are queued for upload via the Reliability & Sync Engine
**And** the driver sees the sync status indicator showing pending photos

### AC-OFF-03: Offline Triple-Match
**Given** a driver completes an inspection offline
**When** the Triple-Match verification runs
**Then** it checks against cached dispatch data
**And** if cached data is available and matches, the trip is unlocked locally
**And** the verification is re-checked on sync
**And** if the remote check reveals a mismatch, the driver is notified on next connectivity

### AC-OFF-04: Offline Security Flags
**Given** a driver is offline during inspection
**When** security checks (Time-on-Task, GPS Distance) are performed
**Then** all checks run against local device data
**And** flags are queued for sync
**And** no security check is skipped due to offline status

---

## Sync Behavior

### AC-SYNC-01: Inspection Sync Priority
**Given** an inspection has been completed offline
**When** connectivity is restored
**Then** the inspection data syncs with high priority (above routine location updates, below SOS)
**And** photos sync in order of capture
**And** the sync status indicator updates in real-time

### AC-SYNC-02: Photo Upload Progress
**Given** inspection photos are syncing
**When** the driver views the inspection record
**Then** each photo shows its individual sync status: pending, uploading, synced, or failed
**And** the driver can retry failed photo uploads individually

### AC-SYNC-03: Conflict Resolution on Sync
**Given** an inspection synced after being completed offline
**When** the remote system detects a conflict (e.g., dispatch assignment changed)
**Then** the driver is notified of the conflict
**And** the local inspection is preserved (not overwritten)
**And** Dispatch is notified to resolve the conflict manually

---

## Permission Handling

### AC-PERM-01: Camera Permission Required for Photos
**Given** a driver reaches the photo capture stage
**When** camera permission is denied
**Then** the photo capture stage is blocked
**And** the driver sees: "Camera access is required to capture inspection photos. Enable camera permission in Settings."
**And** a "Open Settings" button is provided
**And** gallery fallback is NOT offered (Anti-Gallery rule)

### AC-PERM-02: Location Permission for GPS Checks
**Given** the GPS Distance Check runs
**When** location permission is denied or restricted
**Then** the check cannot verify proximity
**And** the driver sees: "Location access is required to verify you are near the equipment being inspected."
**And** the inspection proceeds with a `location_not_verified` flag
**And** Fleet Operations is notified

### AC-PERM-03: Permission Revoked Mid-Inspection
**Given** a driver started inspection with camera permission granted
**When** camera permission is revoked mid-inspection (e.g., via Settings)
**Then** the next photo capture attempt shows the permission denied state
**And** previously captured photos are preserved
**And** the inspection can be partially saved (blocked from completion until photos are resolved)
