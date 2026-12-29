# Fast-Scan UX — Acceptance Criteria

## Shift Check-in Dashboard

### DASH-001 — All gates pass displays active Start button
**Given** all three launch gates (Time, Geofence, Required Items) have passed
**And** the equipment session is `active`
**When** the driver views the Shift Check-in Dashboard
**Then** each gate row shows a green checkmark with confirmation text
**And** the "Start Pre-Trip" button is fully saturated blue and tappable
**And** tapping the button creates a `pending` status log and navigates to the Scanner View.

### DASH-002 — Failed gate displays blocked state with reason
**Given** the Time Gate fails because the driver is outside the shift window
**When** the driver views the Shift Check-in Dashboard
**Then** the Time Gate row shows a red X icon
**And** the row displays the failure reason (e.g., "Shift not started — window opens at 05:00")
**And** the "Start Pre-Trip" button is greyed out with label "Missing requirements"
**And** tapping the disabled button produces no action.

### DASH-003 — Multiple failed gates show all failures
**Given** both the Time Gate and Geofence Gate fail
**When** the driver views the Shift Check-in Dashboard
**Then** both failed gates show their individual failure reasons
**And** the button remains disabled.

### DASH-004 — Gate evaluation shows loading state
**Given** the gates have not yet been evaluated (no cached result)
**When** the dashboard mounts
**Then** each gate row shows a spinning indicator in `palette.blue`
**And** the "Start Pre-Trip" button is disabled with label "Checking requirements..."
**And** once evaluation completes, rows update to pass or fail.

### DASH-005 — Geofence gate shows verifying location when accuracy is poor
**Given** GPS accuracy is worse than 20 meters
**When** the geofence gate is being evaluated
**Then** the gate row shows "Improving GPS accuracy..." with a pulsing amber indicator
**And** the gate does not immediately fail
**And** if accuracy improves within 30 seconds, the gate evaluates normally.

### DASH-006 — Equipment cards show assigned truck and trailer
**Given** the equipment session is `active` with truck_42 and trailer_17 assigned
**When** the driver views the dashboard
**Then** the truck card displays the truck make, model, plate, state, and full VIN
**And** the trailer card displays the trailer make, model, plate, state, and full VIN
**And** both VINs are in monospace font.

### DASH-007 — Missing equipment shows warning
**Given** the equipment session is `active` but no truck is assigned
**When** the driver views the dashboard
**Then** the truck card shows "No truck assigned" in muted text with an amber warning icon
**And** the equipment session card shows the session status.

### DASH-008 — Gate results cached for 5 minutes
**Given** gates were evaluated and results cached
**And** less than 5 minutes have passed
**When** the driver navigates away and returns to the dashboard
**Then** the cached results are displayed without re-evaluation
**And** no GPS or network activity is triggered.

### DASH-009 — Gate results re-evaluated after 5 minutes
**Given** cached gate results are older than 5 minutes
**When** the driver returns to the dashboard
**Then** all gates are re-evaluated from scratch.

### DASH-010 — Equipment session not active blocks dashboard
**Given** the equipment session is `not_started` or `selecting_equipment`
**When** the driver views the Shift Check-in Dashboard
**Then** the dashboard shows "Equipment session required"
**And** gate evaluation does not run
**And** the "Start Pre-Trip" button is hidden.

---

## Scanner View

### SCAN-001 — Camera opens with targeting guide and autofocus
**Given** the driver has camera permission
**When** the Scanner View opens
**Then** a full-screen camera feed is displayed
**And** a targeting guide (corner brackets in `palette.cyanGlow`) is visible in the center 60%
**And** the camera is in continuous autofocus mode.

### SCAN-002 — Successful barcode scan triggers haptic and success overlay
**Given** the scanner is active with scan target "Truck"
**When** a valid truck barcode/QR code is detected
**Then** a `notificationSuccess` haptic fires
**And** a green checkmark animates in with a scale-up spring
**And** the overlay shows "Truck scanned" with the truck make, model, and VIN
**And** the overlay auto-dismisses after 2 seconds.

### SCAN-003 — Truck must be scanned before trailer
**Given** no truck has been scanned yet
**When** the Scanner View is active
**Then** the "Scan Trailer" button is visually disabled (greyed out)
**And** tapping it produces no action.

### SCAN-004 — Scan target auto-switches after truck scan
**Given** a truck scan was successful
**When** the success overlay dismisses
**Then** the scan target auto-switches to "Scan Trailer"
**And** the "Scan Trailer" button is now active
**And** the "Scan Truck" button shows a green checkmark indicating completion.

### SCAN-005 — Both scanned shows continue prompt
**Given** both truck and trailer have been successfully scanned
**When** the trailer success overlay appears
**Then** the overlay shows "Both confirmed"
**And** a "Continue to Checklist" button is displayed (replaces auto-dismiss)
**And** tapping the button navigates to the Interactive Checklist.

### SCAN-006 — Flashlight toggle works
**Given** the scanner is active
**When** the driver taps the flashlight icon
**Then** the device flashlight turns on
**And** the icon changes from outline to filled
**When** the driver taps again
**Then** the flashlight turns off and the icon reverts to outline.

### SCAN-007 — Flashlight button hidden when unavailable
**Given** the device has no camera flashlight
**When** the Scanner View opens
**Then** the flashlight toggle button is not visible.

### SCAN-008 — Manual VIN override opens numeric keypad
**Given** the scanner is active
**When** the driver taps "Can't scan? Enter last 4 of VIN"
**Then** the bottom half of the screen transitions to a numeric keypad with digits 0–9 and backspace
**And** the targeting guide dims slightly to focus attention on the keypad.

### SCAN-009 — Manual VIN with correct last-4 resolves equipment
**Given** the driver's assigned truck VIN ends in "1234"
**And** the scan target is "Truck"
**When** the driver enters "1234" on the keypad
**Then** the system matches against the assigned truck
**And** the scan success overlay appears (same as barcode scan).

### SCAN-010 — Manual VIN with no match shows error
**Given** no assigned equipment ends in "9999"
**When** the driver enters "9999" on the keypad
**Then** an error message appears: "No matching equipment found. Check the VIN and try again."
**And** the keypad remains visible for a retry.

### SCAN-011 — Camera permission denied shows blocked overlay
**Given** camera permission is denied
**When** the Scanner View opens
**Then** the camera feed is replaced with a blocked overlay
**And** the overlay shows "Camera access is required to scan equipment barcodes."
**And** a "Open Settings" button is present
**And** an "Enter VIN manually" button is present
**And** tapping "Enter VIN manually" opens the manual VIN keypad.

### SCAN-012 — Scan timeout provides subtle guidance
**Given** the scanner has been active for 30 seconds with no successful scan
**When** the timeout elapses
**Then** a subtle hint text appears below the targeting guide: "Try moving closer or using more light."

---

## Scan Success / Dedupe UI

### DEDUPE-UI-001 — Duplicate scan shows dedupe modal
**Given** a status log already exists for today's truck + trailer combination
**When** the driver scans the same trailer VIN
**Then** a `notificationWarning` haptic fires
**And** a soft modal slides up from the bottom
**And** the modal shows "Already logged today"
**And** the modal displays the trailer VIN and existing inspection status.

### DEDUPE-UI-002 — Dedupe modal offers view existing or scan different
**Given** the dedupe modal is displayed for an in-progress inspection
**When** the driver views the modal
**Then** a primary button "View existing inspection" is displayed
**And** a secondary button "Scan different trailer" is displayed
**And** tapping "View existing inspection" navigates to the existing inspection
**And** tapping "Scan different trailer" dismisses the modal and returns to the scanner.

### DEDUPE-UI-003 — Dedupe modal for completed inspection shows view-only option
**Given** the dedupe modal is displayed for a completed inspection
**When** the driver views the modal
**Then** the primary button reads "View completed inspection"
**And** tapping it navigates to the completed inspection in read-only mode.

### DEDUPE-UI-004 — Unrecognized VIN shows error banner
**Given** the scanned VIN does not match any equipment record
**When** the scan fails
**Then** a `notificationError` haptic fires
**And** a red error banner appears at the top of the scanner: "Equipment not recognized — VIN not found"
**And** the banner auto-dismisses after 4 seconds or on tap.

---

## Interactive Checklist

### CHECK-001 — Checklist loads after both scans accepted
**Given** both truck and trailer scans are completed
**When** the driver navigates to the checklist
**Then** the status log transitions from `pending` to `in_progress`
**And** the checklist displays all required DOT inspection items
**And** the equipment summary is shown at the top
**And** the progress bar shows "0 of Y items".

### CHECK-002 — Tapping an unmarked item opens assessment panel
**Given** the checklist has unmarked items
**When** the driver taps an unmarked item row
**Then** an assessment panel slides up from the bottom
**And** the panel shows three large buttons: Pass (green), Fail (red), N/A (grey).

### CHECK-003 — Pass marks item and dismisses panel
**Given** the assessment panel is open for an item
**When** the driver taps "Pass"
**Then** the item is marked ✓ PASS
**And** the item row shows a green checkmark
**And** the panel dismisses
**And** the progress bar updates.

### CHECK-004 — Fail opens inline camera for evidence
**Given** the assessment panel is open for an item
**When** the driver taps "Fail"
**Then** the assessment panel transitions to the failure detail sub-panel
**And** the device camera opens inline within the panel
**And** the driver can capture a photo of the defect.

### CHECK-005 — Failed item photo is saved and shown
**Given** the driver captures a photo for a failed item
**When** the photo is taken
**Then** the photo appears as a thumbnail in the failure detail sub-panel
**And** a text input appears: "Describe the issue (optional)"
**And** the driver can take up to 5 photos per failed item.

### CHECK-006 — Save commits the failure
**Given** a photo is captured and optional note is entered for a failed item
**When** the driver taps "Save"
**Then** the item row updates to show ✗ FAIL
**And** a photo badge (📸 + count) appears on the item row
**And** the first 30 characters of the note appear as a preview
**And** all data is saved locally via the Sync Engine.

### CHECK-007 — N/A marks item without panel
**Given** the assessment panel is open
**When** the driver taps "N/A"
**Then** the item is marked — N/A
**And** the panel dismisses
**And** the progress bar updates.

### CHECK-008 — Submit button disabled until all items assessed
**Given** the checklist has 14 items
**And** only 12 have been assessed
**When** the driver views the checklist
**Then** the submit button is greyed out with label "Complete all items (12/14)"
**And** tapping it produces no action.

### CHECK-009 — All items assessed activates submit
**Given** all 14 checklist items have been assessed (pass, fail, or N/A)
**When** the driver views the checklist
**Then** the submit button is fully saturated `palette.blue` with label "Submit Inspection (14/14)"
**And** tapping it opens the confirmation dialog.

### CHECK-010 — Submit confirmation shows immutability warning
**Given** the submit button is tapped
**When** the confirmation dialog appears
**Then** it reads "Submit inspection? This record will be saved for DOT compliance and cannot be changed."
**And** a "Cancel" button returns to the checklist
**And** a "Confirm" button commits the inspection.

### CHECK-011 — Confirm transitions to complete and shows success
**Given** the driver confirms submission
**When** the inspection is saved
**Then** the status log transitions to `complete`
**And** all checklist data, photos, and notes are saved locally
**And** a success screen appears with a green checkmark and "Inspection complete"
**And** a "Return to Dashboard" button is displayed.

### CHECK-012 — Completed inspection is immutable (read-only)
**Given** a completed inspection is viewed (via dedupe redirect or history)
**When** the checklist is displayed
**Then** all items show their final status with no tap interaction
**And** failed item photos are viewable full-screen on tap
**And** notes are displayed in full
**And** a header banner reads: "This inspection was completed on [date] at [time]. DOT record — view only."

### CHECK-013 — Offline checklist assessment works
**Given** the device is offline
**When** the driver marks items, captures photos, and adds notes
**Then** all data is saved to the local sync queue
**And** the submit transition to `complete` is recorded locally
**And** the success screen is displayed immediately
**And** the Sync Engine queues all data for background sync when connectivity returns.

### CHECK-014 — Force-closed app preserves checklist progress
**Given** the driver has assessed 7 of 14 items and the app is force-closed
**When** the app is relaunched and the driver returns to the pre-trip flow
**Then** the existing `in_progress` log is recovered from local cache
**And** all 7 assessed items are preserved
**And** the driver resumes at item 8.

---

## Cross-Cutting

### UX-001 — All touch targets are minimum 48pt
**Given** any interactive element across all four screens
**When** measured
**Then** the touch target area is at least 48pt × 48pt.

### UX-002 — High contrast outdoor readability
**Given** the device is used outdoors in bright sunlight
**When** any screen is displayed
**Then** all text has sufficient contrast against its background (minimum 4.5:1 ratio for body text)
**And** all critical status indicators use shapes in addition to color (icons, not color alone).

### UX-003 — Haptic feedback for all critical moments
**Given** any of these events occur: scan success, scan failure, duplicate detected, inspection submitted
**When** the event fires
**Then** appropriate haptic feedback is triggered via `expo-haptics`.

### UX-004 — No silent failures
**Given** any error condition across the workflow
**When** the error occurs
**Then** the driver sees a visible explanation (banner, modal, or overlay)
**And** the explanation includes what happened and what to do next
**And** no screen appears to "do nothing" without feedback.
