Feature: Trailer Change Workflow
  Drivers need a secure, auditable trailer swap workflow that captures unhook/hook events, validates trailer identity against fleet records, enforces security hard-blocks for mismatched equipment, and notifies all relevant parties.

  Background:
    Given the driver is signed in
    And the app has loaded existing equipment profiles, driver assignment, shipment data, sync state, and permission state
    And no new Firestore collections or mock data are used
    And the equipment session is "active" with a current trailer assigned

  # ─── Swap Initiation ───

  @p0 @swap-initiation @happy-path
  Scenario: Driver initiates trailer swap from active session
    Given the driver has an active equipment session with trailer "trailer_17"
    When the driver selects "Swap Trailer"
    Then the swap state becomes "swap_initiated"
    And the current trailer "trailer_17" is displayed
    And a new trailer VIN input is presented
    And the swap initiation event is saved locally first

  @p0 @swap-initiation @guard
  Scenario: Swap blocked when no active session
    Given the driver does not have an active equipment session
    When the driver attempts to access the trailer swap flow
    Then the swap is blocked
    And the driver sees "Start your work session before swapping equipment"
    And the swap state remains "idle"

  @p1 @swap-initiation @guard
  Scenario: Initial trailer assignment instead of swap when no trailer assigned
    Given the driver has an active session but no current trailer
    And the route does not require a trailer
    When the driver initiates trailer input
    Then the system treats this as an initial trailer assignment
    And the swap workflow adapts to first-assignment mode

  # ─── New Trailer Input ───

  @p0 @vin-input @scan
  Scenario: Driver scans new trailer QR code
    Given the driver is in state "swap_initiated"
    When the driver scans a valid trailer QR code
    Then the scanned VIN is decoded and displayed
    And the system begins VIN resolution
    And the swap state transitions to "vin_resolving"

  @p0 @vin-input @manual
  Scenario: Driver enters VIN manually when scan fails
    Given the driver is in state "swap_initiated"
    And the scanner cannot read the trailer label
    When the driver switches to manual entry and types a valid 17-character VIN
    Then the VIN format is validated
    And the system begins VIN resolution

  @p0 @vin-input @validation
  Scenario: Invalid VIN format rejected
    Given the driver is in state "swap_initiated"
    When the driver enters a VIN with fewer than 17 characters
    Then the system shows "VIN must be 17 characters"
    And the swap does not proceed to resolution

  @p0 @vin-resolution @unrecognized
  Scenario: Unrecognized VIN blocks swap
    Given the entered VIN does not match any equipment record
    When the system attempts VIN resolution
    Then the driver sees "Unrecognized trailer — VIN not found in fleet records"
    And the swap state transitions to "swap_blocked"
    And a "swap_vin_unrecognized" audit event is logged

  @p0 @vin-resolution @recognized
  Scenario: Recognized VIN proceeds to mismatch check
    Given the entered VIN matches trailer "trailer_22"
    When the system resolves the VIN
    Then the trailer ID "trailer_22" is returned
    And the mismatch check begins

  # ─── Metadata Mismatch — Soft Mismatch ───

  @p0 @mismatch @soft
  Scenario: Soft mismatch allows swap with audit flag
    Given the scanned VIN matches trailer "trailer_25"
    And the database shows a different license plate than the physical trailer
    When the mismatch is detected
    Then the driver sees a soft warning about the plate discrepancy
    And the driver can proceed with the swap
    And the trailer asset is flagged as "Pending_Data_Audit"
    And Fleet Maintenance is notified

  @p1 @mismatch @soft
  Scenario: Soft mismatch on trailer color allows swap
    Given the scanned VIN matches trailer "trailer_28"
    And the database shows trailer color "White" but the driver reports a different color
    When the mismatch is detected
    Then the driver sees a soft warning about the color discrepancy
    And the driver can proceed
    And the asset is flagged for audit

  # ─── Metadata Mismatch — Hard Mismatch ───

  @p0 @mismatch @hard @security
  Scenario: Wrong carrier hard-blocks swap
    Given the scanned VIN matches a trailer owned by "Atlas Freight Inc"
    And the driver's carrier is "Veloz Logistics LLC"
    When the mismatch is detected
    Then the swap is hard-blocked
    And the driver sees a red critical alert
    And the alert text is "Security Alert: Scanned trailer does not match dispatch instructions. Contact Fleet Operations immediately."
    And the swap state transitions to "swap_blocked"
    And a high-priority security alert is escalated to HQ Security and Fleet Management

  @p0 @mismatch @hard @safety
  Scenario: Out of Service trailer hard-blocks swap
    Given the scanned VIN matches a trailer marked "Out_of_Service"
    When the mismatch is detected
    Then the swap is hard-blocked
    And the driver sees "Safety Alert: This trailer is marked Out of Service. Do not hook."
    And the swap state transitions to "swap_blocked"
    And Fleet Management is notified

  @p0 @mismatch @hard @security
  Scenario: Stolen trailer hard-blocks swap with GPS escalation
    Given the scanned VIN matches a trailer flagged as "Stolen"
    When the mismatch is detected
    Then the swap is hard-blocked
    And the driver sees a red security alert
    And HQ Security receives an immediate escalation
    And the driver's GPS location is included in the security escalation

  # ─── Unhook Event ───

  @p0 @unhook @happy-path
  Scenario: Driver completes unhook with drop status
    Given VIN resolution passed for trailer "trailer_22"
    And the driver is in state "unhook_in_progress"
    When the driver confirms doors are locked and landing gear is down
    Then the unhook event is saved locally
    And the event includes old trailer ID, VIN, GPS, timestamp, doors locked, landing gear down
    And the swap state transitions to "unhook_completed"

  @p0 @unhook @guard
  Scenario: Hook blocked if unhook not completed
    Given the driver has not completed the unhook step
    When the driver attempts to confirm the hook
    Then the hook step is unavailable
    And the driver sees "Complete unhook of current trailer first"

  @p1 @unhook @confirmation
  Scenario: Unhook confirmation requires both fields
    Given the driver is in state "unhook_in_progress"
    And the driver has confirmed doors locked but not landing gear down
    When the driver attempts to proceed
    Then the "Confirm Hook" action is disabled
    And the driver sees which field still needs confirmation

  # ─── Hook Event ───

  @p0 @hook @happy-path
  Scenario: Driver completes hook connection
    Given the unhook is completed for trailer "trailer_17"
    And the driver is in state "hook_in_progress"
    When the driver confirms connection to trailer "trailer_22"
    Then the hook event is saved locally
    And the event includes new trailer ID, VIN, GPS, timestamp, connection confirmed
    And the swap state transitions to "verification_required"

  # ─── Verification ───

  @p1 @verification @pass
  Scenario: Verification passes and swap completes
    Given the hook is completed
    And all post-hook checks pass (no sync conflict, assignment valid, session active)
    When verification runs
    Then the swap state transitions to "swap_completed"
    And database transitions are applied (driver assignment, old trailer, new trailer, manifest)
    And notifications are dispatched to Fleet/Dispatch, HQ/TMS, and Shipper if applicable

  @p1 @verification @fail
  Scenario: Verification fails due to assignment conflict
    Given the hook is completed
    And dispatch changed the trailer assignment while the swap was in progress
    When verification runs
    Then the swap state transitions to "swap_blocked"
    And the driver sees the conflict reason
    And the swap event is preserved for audit

  # ─── Multi-Party Notifications ───

  @p0 @notifications @fleet
  Scenario: Fleet/Dispatch receives high-priority swap alert
    Given the swap is completed for driver "driver123"
    When notifications are dispatched
    Then Fleet Managers and Dispatch receive a high-priority alert
    And the alert contains driver name, old trailer ID, new trailer ID, GPS, and updated ETA

  @p1 @notifications @tms
  Scenario: TMS webhook payload is sent on swap completion
    Given the swap is completed
    When notifications are dispatched
    Then a webhook payload is sent to the TMS
    And the payload contains driver ID, old trailer VIN, new trailer VIN, swap timestamp, GPS, and manifest reference

  @p1 @notifications @shipper
  Scenario: Shipper notified when trailer carries customer freight
    Given the new trailer "trailer_22" contains dedicated customer freight
    And the swap is completed
    When notifications are dispatched
    Then the shipper receives an update
    And the message states the trailer ID has been updated with no expected delivery delay

  @p1 @notifications @shipper-suppressed
  Scenario: Shipper not notified for non-freight trailer
    Given the new trailer does not contain dedicated customer freight
    And the swap is completed
    When notifications are dispatched
    Then no shipper notification is sent

  # ─── Database State Transitions ───

  @p0 @database @assignment
  Scenario: Driver active trailer assignment updated on swap
    Given the swap is completed from "trailer_17" to "trailer_22"
    When database transitions apply
    Then the driver's active trailer foreign key is changed to "trailer_22"

  @p0 @database @old-trailer
  Scenario: Old trailer status transitions to Dropped
    Given the swap is completed
    When database transitions apply
    Then trailer "trailer_17" status transitions from "In_Transit" to "Dropped_At_Storage"
    And the old trailer's last known GPS is updated to the unhook coordinates

  @p0 @database @new-trailer
  Scenario: New trailer status transitions to In Transit
    Given the swap is completed
    When database transitions apply
    Then trailer "trailer_22" status transitions from "Available" to "In_Transit"
    And the new trailer's current driver assignment is set to the active driver

  @p0 @database @manifest
  Scenario: Manifest audit trail appended with swap history
    Given the swap is completed
    When database transitions apply
    Then the trip manifest's "trailer_swapped" flag is set to true
    And a JSON swap history entry is appended to the trip audit trail
    And the entry contains old trailer ID, new trailer ID, swap timestamp, GPS, and mismatch flags

  # ─── Offline Behavior ───

  @p0 @offline @full-swap
  Scenario: Driver completes full swap while offline
    Given the device is offline
    And the driver has cached equipment data
    When the driver completes a full trailer swap (scan, unhook, hook)
    Then all swap events are saved locally via the Reliability & Sync Engine
    And the swap state machine progresses normally on-device
    And the driver sees "Saved on this device"
    And no swap data is lost if the app is force-closed
    When connectivity is restored
    Then the existing sync engine retries all pending swap events
    And events sync in creation order (initiation before unhook before hook before completion)

  @p0 @offline @mismatch-deferred
  Scenario: Mismatch check degrades gracefully offline
    Given the device is offline during VIN resolution
    When the driver enters a new trailer VIN
    Then basic VIN format validation runs locally
    And the driver sees "Offline — full trailer verification will complete when connected"
    And the swap can proceed
    When connectivity is restored and a hard mismatch is detected on sync
    Then the swap is flagged for review
    And Fleet Operations is notified
    And the swap is not retroactively undone

  @p1 @offline @session-start
  Scenario: Driver starts swap while offline with no cached equipment data
    Given the device is offline
    And required equipment data is not available locally
    When the driver attempts to enter a new trailer VIN
    Then the driver sees "Equipment data unavailable while offline"
    And the swap cannot proceed until connectivity is restored

  # ─── Sync Behavior ───

  @p0 @sync @retry
  Scenario: Swap event sync retries on failure
    Given a swap hook event failed to sync due to a recoverable error
    And the local event remains saved on the device
    When the driver taps retry or connectivity is restored
    Then the app retries syncing the same local event
    And the driver does not have to re-enter the hook confirmation
    And no duplicate swap event is created

  @p0 @sync @order
  Scenario: Swap events sync in creation order
    Given three swap events are queued locally: "swap_initiated", "unhook_completed", "hook_completed"
    When connectivity is restored
    Then the events sync in the order they were created
    And the hook event does not sync before the unhook event

  # ─── Edge Cases ───

  @p1 @edge-case @same-trailer
  Scenario: Swapping to the same trailer is blocked
    Given the driver's current trailer is "trailer_17"
    When the driver enters the same VIN for "trailer_17" as the new trailer
    Then the swap is blocked
    And the driver sees "This trailer is already assigned to you"
    And no swap event is created

  @p1 @edge-case @multiple-swaps
  Scenario: Driver swaps trailer multiple times in one session
    Given the driver completed a swap from "trailer_17" to "trailer_22"
    When the driver initiates a second swap from "trailer_22" to "trailer_30"
    Then the full swap workflow repeats
    And the manifest audit trail accumulates both swap entries

  @p1 @edge-case @abandoned
  Scenario: Swap abandoned and later resumed
    Given the driver is in state "unhook_in_progress"
    And the app is backgrounded for more than 15 minutes
    When the driver returns
    Then the incomplete swap is preserved in its current state
    And the driver can resume or abandon the swap
    When the driver abandons the swap
    Then the swap state clears to "idle"
    And the abandoned swap event is logged

  @p1 @edge-case @location-unavailable
  Scenario: Swap proceeds without GPS when location unavailable
    Given Location permission is denied
    When the driver completes a trailer swap
    Then the swap can still proceed
    And the swap events record "location_unavailable" instead of GPS coordinates
    And the driver sees "GPS unavailable — swap location will not be recorded"

  @p1 @edge-case @camera-fallback
  Scenario: Scanner unavailable falls back to manual entry
    Given Camera permission is denied
    When the driver is in state "swap_initiated"
    Then the scanner is unavailable
    And the manual VIN entry field is the primary input
    And the driver sees a message that manual entry is available
