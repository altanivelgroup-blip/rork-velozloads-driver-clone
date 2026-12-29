# language: en
@equipment-validation @e2e

Feature: Equipment Validation, Checklist & Security Engine
  As a fleet driver
  I want to complete a DOT-compliant pre-trip inspection with mandatory checklist items, photo evidence, and security verification
  So that I can confirm my equipment is safe and be authorized to depart

  Background:
    Given a driver "Alex Driver" with ID "driver123" is authenticated
    And the driver has an active equipment session "sess_driver123_2026-06-30"
    And the driver is assigned truck "truck_42" with VIN "1FUJGLDR8CSBS1234"
    And the driver is assigned trailer "trailer_17" with VIN "1JJV532W17L098765"
    And the current time is within the driver's shift window
    And the driver's GPS is within the terminal geofence

  # ============================================================
  # Inspection Checklist Rules
  # ============================================================

  @P0 @checklist
  Scenario: Driver completes a full pre-trip checklist with all items passing
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver assesses every item as Pass
    And the driver captures all 4 required photos
    And the driver submits the checklist
    Then the inspection status is "complete"
    And the departure is unlocked
    And the inspection record shows 30 items assessed, 30 passed, 0 failed

  @P0 @checklist
  Scenario: Driver must assess every item before submission
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver attempts to submit the checklist without assessing item "chk_brakes_front"
    Then submission is blocked
    And the driver sees "All inspection items must be marked Pass or Fail before submitting."
    And the unassessed item "chk_brakes_front" is highlighted

  @P0 @checklist @safety
  Scenario: Critical safety item failure triggers Out_of_Service
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver marks "chk_tire_front_left" (category: safety) as Fail
    And the driver provides the note "Tread depth below 4/32"
    Then the truck "truck_42" transitions to Out_of_Service status
    And a repair ticket is created for "truck_42" with priority "critical"
    And Fleet Maintenance is notified
    And the driver sees "Critical safety failure detected. This truck has been marked Out of Service."
    And the driver's departure is blocked

  @P0 @checklist @security
  Scenario: Security item failure blocks departure
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver marks "chk_cargo_seal" (category: security) as Fail
    Then the departure is blocked
    And the driver sees that the cargo seal must be resolved before departure

  @P1 @checklist
  Scenario: Documentation item failure warns but does not block
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver marks "chk_registration" (category: documentation) as Fail
    Then the driver receives a warning
    And the departure is NOT blocked
    And the failure is logged to the inspection record

  @P1 @checklist
  Scenario: Driver revises a Pass to Fail
    Given the driver previously marked "chk_mirrors" as Pass
    When the driver revises "chk_mirrors" to Fail
    Then the revision is recorded
    And both the original Pass and the revision to Fail are logged in the audit trail
    And the item now shows status "fail"

  # ============================================================
  # Required Photo Captures
  # ============================================================

  @P0 @photos
  Scenario: Driver captures all four quad-capture photos
    Given the driver is in the photo capture stage
    When the driver captures the truck license plate photo
    And the driver captures the trailer license plate photo
    And the driver captures the coupling/fifth wheel connection photo
    And the driver captures the cargo seal photo
    And the driver confirms all four photos
    Then all four photo slots show status "captured"
    And photo metadata includes timestamp, driver ID, and GPS for each photo

  @P0 @photos
  Scenario: Submission blocked until all four photos are captured
    Given the driver has captured only 3 of the 4 required photos
    When the driver attempts to submit the checklist
    Then submission is blocked
    And the driver sees "All 4 required inspection photos must be captured."
    And the missing photo slot is highlighted

  @P1 @photos
  Scenario: Driver retakes a photo
    Given the driver has captured a photo for "photo_coupling"
    When the driver taps "Retake" on the coupling photo slot
    Then the previous photo is discarded
    And the camera reopens for the coupling slot
    And the retake count for "photo_coupling" increments to 1

  @P2 @photos
  Scenario: Excessive photo retakes are flagged
    Given the driver has retaken "photo_cargo_seal" 5 times
    When the driver captures the 6th photo for this slot
    Then the slot is flagged with "excessiveRetakes"
    And the retake count is logged for review

  @P0 @photos
  Scenario: Photo metadata is attached at capture
    Given the driver captures a photo for "photo_truck_plate"
    When the photo is saved
    Then the metadata record includes:
      | field          | value          |
      | timestamp      | present        |
      | driverId       | "driver123"    |
      | gpsLat         | present        |
      | gpsLng         | present        |
      | gpsAccuracy    | present        |
    And the metadata is stored alongside the photo, not in image EXIF

  # ============================================================
  # Security & Tamper Flags
  # ============================================================

  @P0 @security
  Scenario: Gallery access is blocked during photo capture
    Given the driver is in the photo capture stage
    When the driver attempts to select a photo from the device gallery
    Then gallery access is hard-blocked
    And the driver sees "Photos must be captured live through the camera."
    And the gallery access attempt is logged

  @P0 @security @speed-run
  Scenario: Speed run anomaly is detected for impossibly fast checklist
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver assesses all 30 items as Pass in 90 seconds
    And the threshold for a 30-item checklist is 180 seconds
    And the driver submits the checklist
    Then the submission is accepted (driver is NOT blocked)
    And a Speed_Run_Anomalous_Event is logged
    And the inspection record shows "speedRunAnomaly: true"
    And Fleet Operations receives an alert about the possible speed-run

  @P0 @security @speed-run
  Scenario: Normal inspection speed does not trigger anomaly
    Given the pre-trip inspection checklist "chl_standard_dryvan_30" is loaded
    When the driver assesses all items in 600 seconds (10 minutes)
    And the threshold for a 30-item checklist is 180 seconds
    Then no Speed_Run_Anomalous_Event is logged
    And the inspection record shows "speedRunAnomaly: false"

  @P1 @security @gps
  Scenario: GPS distance check triggers when driver is far from trailer
    Given the trailer "trailer_17" is registered at GPS (41.8830, -87.6230)
    And the driver's GPS is (41.8820, -87.6220) — approximately 285 feet away
    When the driver attempts to mark a trailer checklist item as Pass
    Then a Distance_Validation_Fault is triggered
    And the driver sees "You appear to be too far from the trailer to perform a valid inspection."
    And the fault is logged to the inspection record

  @P1 @security @gps
  Scenario: Driver moves closer within grace period and fault clears
    Given a Distance_Validation_Fault is active for "trailer_17"
    And 30 seconds have elapsed since the fault was triggered
    When the driver moves to within 20 feet of the trailer
    Then the fault is cleared
    And the driver can continue the inspection
    And the transient fault is logged but not escalated

  @P1 @security @gps
  Scenario: Persistent distance violation escalates to Fleet Operations
    Given a Distance_Validation_Fault is active for "trailer_17"
    And 60 seconds have elapsed since the fault was triggered
    And the driver has NOT moved closer to the trailer
    Then the violation is marked as persistent
    And Fleet Operations receives an alert
    And the inspection record shows "distanceViolation: true"

  @P2 @security @gps
  Scenario: GPS accuracy degradation defers distance check
    Given the device GPS accuracy is 35 meters (> 20m threshold)
    When the GPS distance check runs
    Then the check is deferred with "Improving GPS accuracy..."
    And if accuracy does not improve within 30 seconds, the check proceeds with a warning

  # ============================================================
  # Assignment Verification Rules
  # ============================================================

  @P0 @verification
  Scenario: Triple-Match passes for correct driver, truck, and trailer
    Given the dispatch manifest "manifest_01JZ_ABC123" shows:
      | driverId  | truckVin            | trailerId   |
      | driver123 | 1FUJGLDR8CSBS1234  | trailer_17  |
    When the inspection verification runs
    Then the Triple-Match passes
    And the departure is unlocked

  @P0 @verification
  Scenario: Triple-Match fails when driver does not match manifest
    Given the dispatch manifest "manifest_01JZ_ABC123" shows driver "driver456"
    And the inspecting driver is "driver123"
    When the inspection verification runs
    Then the Triple-Match fails
    And the driver sees "Your driver profile does not match the dispatch assignment."
    And the departure is NOT unlocked

  @P0 @verification
  Scenario: Triple-Match fails when truck VIN does not match manifest
    Given the dispatch manifest shows truck VIN "9XXX000X00XXX0000"
    And the inspecting driver's truck VIN is "1FUJGLDR8CSBS1234"
    When the inspection verification runs
    Then the Triple-Match fails
    And the driver sees "The truck you inspected does not match your dispatch assignment."

  @P0 @verification
  Scenario: Triple-Match fails when trailer does not match manifest
    Given the dispatch manifest shows trailer "trailer_99"
    And the inspecting driver's trailer is "trailer_17"
    When the inspection verification runs
    Then the Triple-Match fails
    And the driver sees "The trailer you inspected does not match your dispatch assignment."

  @P1 @verification @orphaned
  Scenario: Orphaned asset check detects trailer assigned to another driver
    Given trailer "trailer_22" is currently assigned to driver "driver456"
    When driver "driver123" scans trailer "trailer_22" during inspection
    Then the Orphaned Asset Check detects a conflict
    And the flow is paused
    And the driver sees "This trailer is currently assigned to another driver."
    And a conflict resolution ticket is queued for Fleet Dispatch
    And driver "driver456" is notified of the potential conflict

  @P1 @verification @orphaned
  Scenario: Orphaned asset check passes for correctly assigned trailer
    Given trailer "trailer_17" is currently assigned to driver "driver123"
    When driver "driver123" inspects trailer "trailer_17"
    Then the Orphaned Asset Check passes
    And no conflict is detected

  # ============================================================
  # Offline Behavior
  # ============================================================

  @P1 @offline
  Scenario: Driver completes full inspection offline
    Given the driver's device has no network connectivity
    And the pre-trip inspection checklist is cached locally
    When the driver completes all checklist items with Pass
    And the driver captures all 4 required photos
    And the driver submits the checklist
    Then the inspection is saved locally with sync status "pending"
    And the departure is unlocked locally
    And all 4 photos are queued for upload

  @P1 @offline
  Scenario: Offline inspection syncs when connectivity returns
    Given the driver completed an inspection offline
    And the inspection and photos are queued locally
    When network connectivity is restored
    Then the inspection syncs to the remote system
    And photos upload in capture order
    And the sync status updates to "synced"

  @P1 @offline
  Scenario: Offline security flags are enforced
    Given the driver's device has no network connectivity
    And the driver completes the 30-item checklist in 90 seconds
    When the inspection is submitted
    Then the Speed_Run_Anomalous_Event is logged locally
    And the flag syncs when connectivity is restored

  @P2 @offline
  Scenario: Offline Triple-Match uses cached dispatch data
    Given the driver's device has no network connectivity
    And the dispatch manifest is cached from a previous sync
    When the Triple-Match verification runs
    Then it checks against the cached manifest
    And if the cached manifest matches, departure is unlocked locally

  @P2 @offline
  Scenario: Conflict detected when offline inspection syncs against changed assignment
    Given the driver completed an inspection offline
    And while offline, dispatch changed the driver's trailer assignment
    When the inspection syncs
    Then a conflict is detected
    And the driver is notified on next connectivity
    And the local inspection is preserved

  # ============================================================
  # Sync Behavior
  # ============================================================

  @P1 @sync
  Scenario: Photos show individual sync status
    Given the driver has captured all 4 quad-capture photos
    And 2 photos have synced, 1 is uploading, and 1 failed
    When the driver views the inspection record
    Then photo_truck_plate shows status "synced"
    And photo_trailer_plate shows status "synced"
    And photo_coupling shows status "uploading"
    And photo_cargo_seal shows status "failed" with a retry option

  @P2 @sync
  Scenario: Driver retries a failed photo upload
    Given photo "photo_cargo_seal" has sync status "failed"
    When the driver taps "Retry" on the failed photo
    Then the photo re-enters the upload queue
    And the status changes to "uploading"

  # ============================================================
  # Permission Handling
  # ============================================================

  @P1 @permissions
  Scenario: Camera permission denied blocks photo capture
    Given the driver reaches the photo capture stage
    And camera permission is denied
    When the system checks camera readiness
    Then the photo capture stage is blocked
    And the driver sees "Camera access is required to capture inspection photos."
    And an "Open Settings" button is presented
    And gallery fallback is NOT offered

  @P1 @permissions
  Scenario: Camera permission revoked mid-inspection
    Given the driver started inspection with camera permission granted
    And the driver has captured 2 of 4 photos
    When camera permission is revoked via device Settings
    And the driver attempts to capture the 3rd photo
    Then the photo capture shows the permission denied state
    And previously captured photos are preserved

  # ============================================================
  # Edge Cases
  # ============================================================

  @P2 @edge-case
  Scenario: App is force-closed mid-checklist
    Given the driver has assessed 15 of 30 checklist items
    When the app is force-closed
    And the driver reopens the app
    Then the partially completed checklist is restored from local storage
    And the driver can continue from where they left off

  @P2 @edge-case
  Scenario: Battery dies during photo capture
    Given the driver is capturing the coupling photo
    When the device battery dies mid-capture
    And the device is restarted
    Then the last captured photo (if saved before shutdown) is preserved
    And the photo slot shows "required" if the capture did not complete

  @P2 @edge-case
  Scenario: Multiple safety failures on the same equipment
    Given the driver marks "chk_tire_front_left" as Fail
    And the truck transitions to Out_of_Service
    When the driver also marks "chk_brakes_front" as Fail
    Then a second repair ticket is created
    And the truck remains Out_of_Service
    And both failures are logged to the inspection record

  @P2 @edge-case
  Scenario: Driver attempts to use same inspection for different trailer
    Given the driver completed an inspection for trailer "trailer_17"
    When the driver swaps to trailer "trailer_22" mid-session
    And the driver attempts to submit the old inspection for the new trailer
    Then the Triple-Match detects trailer mismatch
    And the driver is prompted to start a new inspection for trailer "trailer_22"

  @P3 @edge-case
  Scenario: All items pass but one photo was retaken 10+ times
    Given the driver captured all 4 photos
    And photo "photo_cargo_seal" was retaken 12 times
    When the driver submits the inspection
    Then the inspection is accepted
    And the "excessiveRetakes" flag is set for photo_cargo_seal
    And the flag is logged for Fleet Ops review
