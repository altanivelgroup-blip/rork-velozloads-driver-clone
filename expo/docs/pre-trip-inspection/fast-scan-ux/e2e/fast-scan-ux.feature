Feature: Fast-Scan UX — Start-of-Day Pre-Trip Workflow
  Drivers use a fast-scan camera workflow to scan truck and trailer VINs, pass through deduplication checks, and complete an interactive DOT pre-trip checklist with pass/fail indicators, photo evidence, and text notes.

  Background:
    Given the driver is signed in
    And the equipment session is "active" with truck "truck_42" and trailer "trailer_17" assigned
    And the app has loaded equipment profiles with VIN and plate fields
    And no new Firestore collections or mock data are used

  # ─── Shift Check-in Dashboard ───

  @p0 @dashboard @gates-pass
  Scenario: All gates pass displays active Start Pre-Trip button
    Given all three launch gates (Time, Geofence, Required Items) pass
    When the driver views the Shift Check-in Dashboard
    Then each gate row shows a green checkmark with confirmation text
    And the "Start Pre-Trip" button is fully saturated blue and tappable
    And tapping the button creates a "pending" status log
    And the driver is navigated to the Scanner View

  @p0 @dashboard @gates-fail
  Scenario: Failed gate shows blocked state with reason
    Given the Time Gate fails because the current time is outside the shift window
    When the driver views the Shift Check-in Dashboard
    Then the Time Gate row shows a red X icon
    And the row displays the failure reason including the shift window hours
    And the "Start Pre-Trip" button is greyed out with label "Missing requirements"
    And tapping the disabled button produces no action

  @p0 @dashboard @gates-multiple-fail
  Scenario: Multiple failed gates show all failure reasons
    Given the Time Gate fails
    And the Geofence Gate fails
    When the driver views the Shift Check-in Dashboard
    Then both failed gates show their individual failure reasons
    And the button remains disabled

  @p0 @dashboard @gates-loading
  Scenario: Gate evaluation shows loading state before results
    Given gate evaluation has not yet completed
    When the Shift Check-in Dashboard mounts
    Then each gate row shows a spinning indicator
    And the "Start Pre-Trip" button is disabled with label "Checking requirements..."
    When evaluation completes
    Then rows update to their final pass or fail state

  @p0 @dashboard @geofence-accuracy
  Scenario: Poor GPS accuracy triggers verifying location state
    Given GPS accuracy is 35 meters
    When the geofence gate is being evaluated
    Then the gate row shows "Improving GPS accuracy..." with a pulsing amber indicator
    And the gate does not immediately fail
    And if accuracy improves to 10 meters within 30 seconds
    Then the gate evaluates normally

  @p1 @dashboard @equipment-cards
  Scenario: Equipment cards display assigned truck and trailer
    Given the equipment session has truck "truck_42" and trailer "trailer_17"
    When the driver views the dashboard
    Then the truck card displays the make, model, plate, plate state, and full 17-character VIN
    And the trailer card displays the make, model, plate, plate state, and full 17-character VIN
    And both VINs are displayed in monospace font

  @p1 @dashboard @equipment-missing
  Scenario: Missing equipment assignment shows warning card
    Given the equipment session has no truck assigned
    When the driver views the dashboard
    Then the truck card shows "No truck assigned" with an amber warning icon

  @p1 @dashboard @gate-cache
  Scenario: Gate results re-evaluated after 5-minute cache expiry
    Given gates were evaluated and results cached more than 5 minutes ago
    When the driver returns to the dashboard
    Then all gates are re-evaluated from scratch

  # ─── Scanner View ───

  @p0 @scanner @camera
  Scenario: Scanner opens with targeting guide and continuous autofocus
    Given the driver has camera permission
    When the Scanner View opens with scan target "Truck"
    Then a full-screen camera feed is displayed
    And a targeting guide of corner brackets is visible in the center 60% of the screen
    And the camera is in continuous autofocus mode

  @p0 @scanner @scan-success
  Scenario: Successful truck barcode scan triggers haptic and success overlay
    Given the scanner is active with scan target "Truck"
    When a valid truck barcode is detected
    Then a notificationSuccess haptic fires
    And a green checkmark animates in with a scale-up spring
    And the success overlay shows "Truck scanned" with the truck make, model, and VIN
    And the overlay auto-dismisses after 2 seconds

  @p0 @scanner @scan-order
  Scenario: Truck must be scanned before trailer
    Given no truck has been scanned yet
    When the Scanner View is active
    Then the "Scan Trailer" button is visually disabled
    And tapping it produces no action

  @p0 @scanner @scan-order
  Scenario: Scan target auto-switches to trailer after truck scan
    Given a truck scan was successful
    And the success overlay auto-dismisses
    When the scanner resumes
    Then the scan target is now "Trailer"
    And the "Scan Trailer" button is active
    And the "Scan Truck" button shows a green checkmark

  @p0 @scanner @both-scanned
  Scenario: Both truck and trailer scanned shows continue prompt
    Given both truck and trailer have been successfully scanned
    When the trailer success overlay appears
    Then the overlay shows "Both confirmed"
    And a "Continue to Checklist" button is displayed
    And tapping the button navigates to the Interactive Checklist

  @p0 @scanner @flashlight
  Scenario: Flashlight toggle turns device torch on and off
    Given the scanner is active and the device has a flashlight
    When the driver taps the flashlight icon
    Then the device flashlight turns on
    And the icon changes from outline to filled
    When the driver taps again
    Then the flashlight turns off

  @p1 @scanner @manual-vin
  Scenario: Manual VIN entry with correct last-4 resolves equipment
    Given the driver's assigned truck VIN ends in "1234"
    And the scan target is "Truck"
    When the driver taps "Can't scan? Enter last 4 of VIN"
    Then a numeric keypad appears
    When the driver enters "1234"
    Then the system matches against the assigned truck
    And the scan success overlay appears

  @p1 @scanner @manual-vin
  Scenario: Manual VIN entry with no match shows error
    Given no assigned equipment ends in "9999"
    When the driver enters "9999" on the manual keypad
    Then an error message appears: "No matching equipment found. Check the VIN and try again."

  @p0 @scanner @camera-permission
  Scenario: Camera permission denied shows blocked overlay with fallback
    Given camera permission is denied
    When the Scanner View opens
    Then the camera feed is replaced with a blocked overlay
    And the overlay shows "Camera access is required to scan equipment barcodes."
    And an "Open Settings" button is present
    And an "Enter VIN manually" button is present
    And tapping "Enter VIN manually" opens the manual VIN keypad

  # ─── Scan Success / Dedupe UI ───

  @p0 @dedupe-ui @duplicate-scan
  Scenario: Duplicate scan shows dedupe modal with action options
    Given a status log already exists for today's truck + trailer combination
    When the driver scans the same trailer VIN
    Then a notificationWarning haptic fires
    And a soft modal slides up from the bottom
    And the modal shows "Already logged today"
    And the modal displays the trailer VIN and existing inspection status
    And a "View existing inspection" button is displayed
    And a "Scan different trailer" button is displayed

  @p0 @dedupe-ui @duplicate-redirect
  Scenario: View existing inspection from dedupe modal navigates to inspection
    Given the dedupe modal is displayed for an in-progress inspection
    When the driver taps "View existing inspection"
    Then the driver is navigated to the existing in-progress inspection
    And all previously entered checklist data is preserved

  @p0 @dedupe-ui @duplicate-completed
  Scenario: Dedupe modal for completed inspection shows view-only
    Given the dedupe modal is displayed for a completed inspection
    When the driver views the modal
    Then the primary button reads "View completed inspection"
    And tapping it navigates to the completed inspection in read-only mode

  @p0 @dedupe-ui @scan-different
  Scenario: Scan different trailer dismisses dedupe modal
    Given the dedupe modal is displayed
    When the driver taps "Scan different trailer"
    Then the modal dismisses
    And the scanner resumes

  @p0 @dedupe-ui @unrecognized-vin
  Scenario: Unrecognized VIN shows error banner with haptic
    Given the scanned VIN does not match any equipment record
    When the scan fails
    Then a notificationError haptic fires
    And a red error banner appears: "Equipment not recognized — VIN not found"
    And the banner auto-dismisses after 4 seconds

  # ─── Interactive Checklist ───

  @p0 @checklist @load
  Scenario: Checklist loads after both scans with in-progress status
    Given both truck and trailer scans are completed
    When the driver navigates to the checklist
    Then the status log transitions from "pending" to "in_progress"
    And the checklist displays all required DOT inspection items
    And the equipment summary is shown at the top
    And the progress bar shows "0 of Y items"

  @p0 @checklist @pass-item
  Scenario: Mark item as pass via assessment panel
    Given the checklist is displayed with unmarked items
    When the driver taps an unmarked item
    Then an assessment panel slides up from the bottom with Pass, Fail, and N/A buttons
    When the driver taps "Pass"
    Then the item is marked with a green checkmark
    And the panel dismisses
    And the progress bar updates

  @p0 @checklist @fail-item
  Scenario: Fail item captures photo and saves evidence
    Given the assessment panel is open for an item
    When the driver taps "Fail"
    Then the inline camera opens within the panel
    And the driver captures a photo of the defect
    Then the photo appears as a thumbnail
    And a text input appears for an optional note
    When the driver taps "Save"
    Then the item row updates to show FAIL
    And a photo badge with count appears on the item row
    And the first 30 characters of the note appear as a preview

  @p0 @checklist @multiple-photos
  Scenario: Failed item supports up to 5 photos
    Given a failed item has 3 photos already captured
    When the driver captures additional photos
    Then up to 5 total photos are accepted
    And attempting a 6th photo is blocked with "Maximum 5 photos per item"

  @p0 @checklist @na-item
  Scenario: Mark item as not applicable
    Given the assessment panel is open
    When the driver taps "N/A"
    Then the item is marked as not applicable
    And the panel dismisses
    And the progress bar updates

  @p0 @checklist @submit-disabled
  Scenario: Submit button disabled until all items assessed
    Given the checklist has 14 items and only 12 have been assessed
    When the driver views the checklist
    Then the submit button is greyed out with label "Complete all items (12/14)"
    And tapping it produces no action

  @p0 @checklist @submit-confirm
  Scenario: Submit with confirmation transitions to complete
    Given all 14 checklist items are assessed
    When the driver taps "Submit Inspection (14/14)"
    Then a confirmation dialog appears with immutability warning
    When the driver taps "Confirm"
    Then the status log transitions to "complete"
    And all checklist data is saved locally
    And a success screen appears with "Inspection complete — DOT record saved"
    And a "Return to Dashboard" button is displayed

  @p0 @checklist @cancel-submit
  Scenario: Cancel submit returns to checklist
    Given all checklist items are assessed
    And the confirmation dialog is displayed
    When the driver taps "Cancel"
    Then the dialog dismisses
    And the checklist is displayed unchanged

  @p0 @checklist @read-only
  Scenario: Completed inspection is view-only
    Given a completed inspection is viewed
    When the checklist is displayed
    Then all items show their final status with no tap interaction
    And a header banner reads "This inspection was completed on [date] at [time]. DOT record — view only."
    And failed item photos are viewable full-screen on tap

  # ─── Offline & Resilience ───

  @p0 @offline @checklist
  Scenario: Driver completes full checklist while offline
    Given the device is offline
    And the driver has reached the checklist view with cached data
    When the driver marks all items and submits the inspection
    Then all responses, photos, and notes are saved to the local sync queue
    And the success screen is displayed immediately
    And the status log is recorded locally with sync status "pending"

  @p0 @offline @sync-restored
  Scenario: Offline inspection syncs when connectivity is restored
    Given a completed inspection is queued locally with sync status "pending"
    When connectivity is restored
    Then the Sync Engine retries the pending inspection data
    And the SyncStatus component updates to "Synced"

  @p0 @resilience @force-close-mid-checklist
  Scenario: Force-closed app preserves checklist progress
    Given the driver has assessed 7 of 14 items
    And the app is force-closed
    When the app is relaunched and the driver returns to the pre-trip flow
    Then the existing in-progress log is recovered from local cache
    And all 7 assessed items are preserved with their responses
    And the driver resumes at item 8

  @p0 @resilience @force-close-during-photo
  Scenario: Force-closed app during photo capture loses unsaved photo
    Given the failure detail sub-panel is open
    And the driver has taken a photo but not yet tapped "Save"
    When the app is force-closed
    Then the unsaved photo is lost
    And on relaunch, the item remains unmarked
    And the driver must re-capture the photo

  # ─── Cross-Cutting ───

  @p0 @ux @touch-targets
  Scenario: All interactive elements meet minimum 48pt touch target
    Given any interactive element across the pre-trip flow
    When measured
    Then the touch target area is at least 48pt by 48pt

  @p0 @ux @haptic-feedback
  Scenario: Haptic feedback fires for all critical workflow moments
    Given any of these events occur:
      | event              |
      | scan_success       |
      | scan_failure       |
      | duplicate_detected |
      | inspection_submitted |
    When the event fires
    Then appropriate haptic feedback is triggered

  @p0 @ux @no-silent-failures
  Scenario: Every error produces visible feedback
    Given any error condition across the pre-trip workflow
    When the error occurs
    Then the driver sees a visible explanation (banner, modal, or overlay)
    And the explanation includes what happened and a recommended next action
