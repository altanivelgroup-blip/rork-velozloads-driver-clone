Feature: Pre-Trip Inspection Core Data & Rules
  Drivers need DOT-compliant pre-trip inspections with equipment VIN identity, deduplication protection, launch gate validation, and daily status tracking.

  Background:
    Given the driver is signed in
    And the app has loaded existing equipment profiles, shipment data, driver assignment, sync state, and permission state
    And no new Firestore collections or mock data are used
    And the equipment session is "active"

  # ─── Equipment Profiles ───

  @p0 @equipment-profiles @vin
  Scenario: Truck profile has DOT-required VIN and plate
    Given a truck record "truck_42" exists
    When the pre-trip system reads the truck profile
    Then the truck has a 17-character VIN
    And the truck has a license plate number
    And the truck has a plate issuing state
    And the VIN is unique across all truck records

  @p0 @equipment-profiles @vin
  Scenario: Trailer profile has DOT-required VIN and plate
    Given a trailer record "trailer_17" exists
    When the pre-trip system reads the trailer profile
    Then the trailer has a 17-character VIN
    And the trailer has a license plate number
    And the trailer has a plate issuing state
    And the VIN is unique across all trailer records

  @p1 @equipment-profiles @backward-compat
  Scenario: Equipment profile without VIN fields does not crash
    Given an equipment record exists without VIN or plate fields
    When the pre-trip system reads the equipment profile
    Then the system does not crash
    And the equipment is flagged as having incomplete DOT identity
    And a clear warning is surfaced

  @p0 @equipment-profiles @vin-resolution
  Scenario: VIN resolves to internal equipment ID
    Given a trailer with VIN "1JJV532W17L098765" exists as "trailer_17"
    When the system resolves VIN "1JJV532W17L098765"
    Then the internal equipment ID "trailer_17" is returned

  @p0 @equipment-profiles @vin-resolution
  Scenario: Unrecognized VIN returns null
    Given no equipment record matches VIN "UNKNOWN_VIN_99999"
    When the system resolves VIN "UNKNOWN_VIN_99999"
    Then the result is null with reason "unrecognized_vin"

  # ─── Scan & Deduplication ───

  @p0 @dedupe @duplicate-scan
  Scenario: Duplicate trailer scan on same day is prevented
    Given a status log exists for driver "driver123", truck "truck_42", trailer "trailer_17", date "2026-06-30"
    When the driver scans the VIN for trailer "trailer_17" again on "2026-06-30"
    Then no new status log is created
    And a "scan_already_exists" audit event is logged
    And the driver is redirected to the existing inspection record

  @p0 @dedupe @new-day
  Scenario: Scan on different day creates new log
    Given a completed status log exists for "driver123", "truck_42", "trailer_17", date "2026-06-29"
    When the driver scans the same trailer VIN on "2026-06-30"
    Then a new status log is created for "2026-06-30"
    And the dedupe check does not block it

  @p0 @dedupe @different-truck
  Scenario: Different truck same trailer same day is allowed
    Given a status log exists for "driver123", "truck_A", "trailer_17", date "2026-06-30"
    When the driver scans trailer "trailer_17" but with truck "truck_B"
    Then a new status log is created for the truck_B combination
    And the existing truck_A log is unaffected

  @p0 @dedupe @redirect-in-progress
  Scenario: Redirect to in-progress inspection preserves state
    Given an existing status log is "in_progress"
    And the driver triggers a duplicate scan
    When the dedupe engine redirects
    Then the driver lands on the existing in-progress inspection
    And all previously entered checklist data is preserved

  @p0 @dedupe @redirect-complete
  Scenario: Redirect to completed inspection is view-only
    Given an existing status log is "complete"
    And the driver triggers a duplicate scan
    When the dedupe engine redirects
    Then the driver sees the completed inspection in view-only mode
    And the driver cannot modify the completed inspection

  @p0 @dedupe @offline
  Scenario: Offline deduplication uses local cache
    Given the device is offline
    And a status log exists in local cache for the same driver, truck, trailer, date
    When the driver scans the same trailer VIN
    Then the dedupe check runs against the local cache
    And the duplicate is detected
    And the driver is redirected to the cached existing log

  @p0 @dedupe @unrecognized-vin
  Scenario: Unrecognized VIN blocks scan with audit event
    Given the scanned VIN does not match any equipment record
    When the driver scans the VIN
    Then a "scan_attempt_blocked" event is logged with reason "unrecognized_vin"
    And the driver sees "Unrecognized equipment — VIN not found"
    And no inspection log is created

  # ─── Time Gate ───

  @p0 @launch-criteria @time-gate
  Scenario: Inspection within shift window passes time gate
    Given the driver's shift starts at 06:00
    And the current system time is 06:30
    When the system evaluates the time gate
    Then the time gate passes

  @p0 @launch-criteria @time-gate
  Scenario: Inspection before shift window fails time gate
    Given the driver's shift starts at 06:00
    And the current system time is 04:45
    When the system evaluates the time gate
    Then the time gate fails with reason "too_early"
    And the driver sees the shift window hours
    And the pre-trip does not launch

  @p0 @launch-criteria @time-gate
  Scenario: Inspection after shift window fails time gate
    Given the driver's shift starts at 06:00
    And the current system time is 07:15
    When the system evaluates the time gate
    Then the time gate fails with reason "too_late"
    And the pre-trip does not launch

  @p1 @launch-criteria @time-gate @midnight
  Scenario: Midnight crossover shift handles previous day
    Given the driver's shift starts at 00:00 midnight
    And the current system time is 23:30 on the previous calendar date
    When the system evaluates the time gate
    Then the time gate passes

  # ─── Geofence Gate ───

  @p0 @launch-criteria @geofence-gate
  Scenario: Driver at terminal passes geofence gate
    Given the terminal geofence center is [41.8827, -87.6233] with 200m radius
    And the device GPS reports [41.8830, -87.6230] with 5m accuracy
    When the system evaluates the geofence gate
    Then the geofence gate passes

  @p0 @launch-criteria @geofence-gate
  Scenario: Driver outside geofence fails gate
    Given the device GPS reports a coordinate 2 km from the terminal
    When the system evaluates the geofence gate
    Then the geofence gate fails with reason "outside_geofence"
    And the driver sees the terminal name in the failure message

  @p0 @launch-criteria @geofence-gate @accuracy
  Scenario: Poor GPS accuracy triggers verifying state
    Given the device GPS reports accuracy of 35 meters
    When the system evaluates the geofence gate
    Then the gate enters "verifying_location" state
    And the driver sees "Improving GPS accuracy..."

  @p0 @launch-criteria @geofence-gate @accuracy
  Scenario: GPS accuracy timeout blocks with retry option
    Given the device GPS accuracy remains above 20 meters for 30 seconds
    When the accuracy timeout expires
    Then the geofence gate fails
    And the driver sees a retry option

  @p1 @launch-criteria @geofence-gate @offline
  Scenario: Cached geofence works offline
    Given the device is offline
    And the terminal geofence polygon is cached
    And GPS is available
    When the system evaluates the geofence gate
    Then the gate uses the cached geofence data

  # ─── Required Items Gate ───

  @p0 @launch-criteria @required-items
  Scenario: All required items present passes gate
    Given the driver has an active checklist
    And all required tied-down items are confirmed
    When the system evaluates the required items gate
    Then the gate passes

  @p0 @launch-criteria @required-items @hazmat
  Scenario: Missing hazmat manifest blocks gate
    Given the shipment has hazmat materials
    And the hazmat manifest is not confirmed
    When the system evaluates the required items gate
    Then the gate fails
    And "hazmat_manifest" is listed as a missing critical item
    And the pre-trip does not launch

  @p0 @launch-criteria @required-items @fire-extinguisher
  Scenario: Missing fire extinguisher blocks gate
    Given the truck equipment manifest does not confirm a fire extinguisher
    When the system evaluates the required items gate
    Then the gate fails
    And "fire_extinguisher" is listed as a missing critical item

  @p1 @launch-criteria @required-items @warning
  Scenario: Non-critical missing item warns but allows launch
    Given all critical items are present
    And spare fuses are not confirmed
    When the system evaluates the required items gate
    Then the gate passes with a warning
    And the driver sees "Spare fuses not confirmed — inspect manually"

  @p1 @launch-criteria @required-items @offline
  Scenario: Offline required items check uses cache
    Given the device is offline
    And equipment and shipment data is available in local cache
    When the system evaluates the required items gate
    Then the gate uses cached data

  @p1 @launch-criteria @required-items @offline
  Scenario: Offline with no cache blocks required items gate
    Given the device is offline
    And required equipment data is not available locally
    When the system evaluates the required items gate
    Then the gate fails
    And the driver sees "Unable to verify required items while offline"

  # ─── Combined Gate Evaluation ───

  @p0 @launch-criteria @combined
  Scenario: All three gates pass launches pre-trip
    Given the time gate passes
    And the geofence gate passes
    And the required items gate passes
    And the equipment session is "active"
    When all conditions are met
    Then a new pre-trip status log is created with status "pending"
    And the pre-trip inspection flow opens

  @p0 @launch-criteria @combined
  Scenario: Any single gate failure blocks launch
    Given the time gate fails
    When the system evaluates gates
    Then the pre-trip does not launch
    And the driver sees which gate failed and why
    And no status log is created

  @p0 @launch-criteria @combined
  Scenario: Gate evaluation short-circuits on first failure
    Given the time gate fails
    When the system evaluates gates
    Then the geofence and required items gates are not evaluated

  @p1 @launch-criteria @combined
  Scenario: Gates re-evaluate after 5-minute cache expiry
    Given gates were evaluated and cached more than 5 minutes ago
    When the driver returns to the pre-trip launch screen
    Then all gates are re-evaluated from scratch

  # ─── Daily Status Logs ───

  @p0 @status-log @transitions
  Scenario: Status log transitions from pending to in_progress
    Given a status log with status "pending"
    When the driver begins the inspection
    Then the status becomes "in_progress"
    And "startedAt" is set

  @p0 @status-log @transitions
  Scenario: Status log transitions from in_progress to complete
    Given a status log with status "in_progress"
    And all required checklist items are assessed
    When the driver completes the inspection
    Then the status becomes "complete"
    And "completedAt" is set

  @p0 @status-log @immutability
  Scenario: Completed status log is immutable
    Given a status log with status "complete"
    When any attempt is made to modify the log
    Then the modification is rejected
    And the log remains "complete" with its original data

  @p0 @status-log @vin-snapshot
  Scenario: VIN snapshot is frozen at log creation
    Given a status log was created with truck VIN "1FUJGLDR8CSBS1234"
    And the truck's VIN is later corrected to "1FUJGLDR8CSBS9999" in the equipment profile
    When the status log is read
    Then it still shows the original VIN "1FUJGLDR8CSBS1234"

  @p1 @status-log @offline
  Scenario: Status log survives offline creation and syncs later
    Given the device is offline
    And all three launch gates pass using cached data
    When the driver creates and completes a pre-trip inspection
    Then the status log is saved locally first with sync status "pending"
    And no inspection data is lost if the app is force-closed
    When connectivity is restored
    Then the existing sync engine retries the pending status log
    And the log eventually shows sync status "synced" or "failed" with retry available
