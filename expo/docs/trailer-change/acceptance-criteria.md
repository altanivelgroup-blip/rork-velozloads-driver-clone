# Trailer Change Workflow — Acceptance Criteria

## Swap Initiation

### AC-01: Driver initiates trailer swap from active session
- **Given** the driver has an active equipment session with a current trailer assigned
- **When** the driver selects "Swap Trailer" from the equipment action menu
- **Then** the swap workflow opens with the current trailer displayed
- **And** a new trailer VIN/ID input (scan or manual entry) is presented
- **And** the swap state transitions from `idle` to `swap_initiated`

### AC-02: Swap blocked when no active session exists
- **Given** the driver does not have an active equipment session
- **When** the driver attempts to access the trailer swap flow
- **Then** the swap is blocked
- **And** the driver sees "Start your work session before swapping equipment"
- **And** the swap state remains `idle`

### AC-03: Swap blocked when no current trailer assigned
- **Given** the driver has an active session but no trailer is currently assigned (trailer not required for this route)
- **When** the driver attempts to swap a trailer
- **Then** the system treats this as an initial trailer assignment rather than a swap
- **And** the workflow adapts accordingly

## New Trailer Input

### AC-04: Scanner input captures new trailer VIN
- **Given** the driver is in the swap flow with state `swap_initiated`
- **When** the driver scans the new trailer's QR code or barcode
- **Then** the scanned VIN is decoded and displayed
- **And** the system begins VIN resolution against equipment records

### AC-05: Manual VIN entry fallback
- **Given** the scanner cannot read the trailer label (damaged, poor lighting)
- **When** the driver switches to manual entry and types the VIN
- **Then** the entered VIN is validated for length (17 characters) and format
- **And** invalid format shows "VIN must be 17 characters" inline error
- **And** a valid VIN proceeds to resolution

### AC-06: Unrecognized VIN blocked
- **Given** the entered/scanned VIN does not match any equipment record
- **When** the system attempts VIN resolution
- **Then** the driver sees "Unrecognized trailer — VIN not found in fleet records"
- **And** the swap does not proceed
- **And** a `swap_vin_unrecognized` audit event is logged

## Metadata Mismatch Reconciliation

### AC-07: Soft mismatch allows swap with audit flag
- **Given** the scanned VIN matches a trailer in the fleet
- **And** the license plate or trailer color in the database differs from the physical asset
- **When** the mismatch is detected
- **Then** the driver sees a soft warning: "Trailer plate/color may need verification — you may proceed"
- **And** the driver can continue the swap
- **And** the trailer asset is flagged as `Pending_Data_Audit`
- **And** Fleet Maintenance is notified to verify the physical asset later

### AC-08: Hard mismatch — wrong carrier blocks swap
- **Given** the scanned VIN matches a trailer belonging to a different carrier
- **When** the mismatch is detected
- **Then** the swap is hard-blocked
- **And** the driver sees a red critical alert: "Security Alert: Scanned trailer does not match dispatch instructions. Contact Fleet Operations immediately."
- **And** the swap state transitions to `swap_blocked`
- **And** a high-priority security alert is escalated to HQ Security and Fleet Management
- **And** the driver cannot complete the hook

### AC-09: Hard mismatch — Out_of_Service trailer blocked
- **Given** the scanned VIN matches a trailer marked `Out_of_Service` in fleet records
- **When** the mismatch is detected
- **Then** the swap is hard-blocked
- **And** the driver sees "Safety Alert: This trailer is marked Out of Service. Do not hook."
- **And** the swap state transitions to `swap_blocked`

### AC-10: Hard mismatch — Stolen trailer blocked
- **Given** the scanned VIN matches a trailer flagged as `Stolen` in fleet records
- **When** the mismatch is detected
- **Then** the swap is hard-blocked
- **And** the driver sees a red security alert
- **And** HQ Security receives an immediate high-priority escalation
- **And** the driver's GPS location is included in the security alert

## Unhook Event

### AC-11: Unhook event captures drop status
- **Given** the driver proceeds past VIN validation and mismatch checks
- **When** the driver confirms the unhook of the old trailer
- **Then** the unhook event is logged with:
  - Old trailer ID and VIN
  - GPS coordinates at unhook location
  - Timestamp of unhook
  - Drop status fields: doors locked (yes/no), landing gear down (yes/no)
- **And** the swap state transitions to `unhook_completed`
- **And** the event is saved locally first before any remote sync

### AC-12: Unhook confirmation required
- **Given** the driver is in the unhook step
- **When** the driver has not confirmed doors locked and landing gear down
- **Then** the "Confirm Hook" button is disabled
- **And** the driver sees which fields still need confirmation

## Hook Event

### AC-13: Hook event captures connection status
- **Given** the unhook is completed for the old trailer
- **When** the driver connects to the new trailer and confirms the hook
- **Then** the hook event is logged with:
  - New trailer ID and VIN
  - GPS coordinates at hook location
  - Timestamp of hook
  - Connection status: confirmed
- **And** the swap state transitions to `swap_completed`
- **And** the event is saved locally first

### AC-14: Hook requires unhook completion
- **Given** the driver has not completed the unhook step
- **When** the driver attempts to confirm the hook
- **Then** the hook step is unavailable
- **And** the driver sees "Complete unhook of current trailer first"

## Database State Transitions

### AC-15: Driver/Asset assignment updated
- **Given** the swap is completed
- **When** the swap event syncs to the server
- **Then** the driver's active trailer foreign key is changed from `old_trailer_id` to `new_trailer_id`
- **And** the change is atomic and auditable

### AC-16: Old trailer status transitioned
- **Given** the swap is completed
- **When** the swap event processes
- **Then** the old trailer status transitions from `In_Transit` to `Dropped_At_Storage` or `Available`
- **And** the old trailer's last known GPS is updated to the unhook coordinates

### AC-17: New trailer status transitioned
- **Given** the swap is completed
- **When** the swap event processes
- **Then** the new trailer status transitions from `Available` or `Staged` to `In_Transit`
- **And** the new trailer's current driver assignment is set to the active driver

### AC-18: Manifest audit trail updated
- **Given** the swap is completed
- **When** the swap event processes
- **Then** the manifest/trip record's `trailer_swapped` flag is set to `true`
- **And** a JSON swap history entry is appended to the `trip_audit_trail` containing:
  - Old trailer ID/VIN
  - New trailer ID/VIN
  - Swap timestamp
  - Swap GPS location
  - Unhook drop status
  - Mismatch flags (if any)
  - Driver ID

## Multi-Party Notifications

### AC-19: Fleet Managers / Dispatch notified
- **Given** the swap is validated and completed
- **When** the swap event syncs to the server
- **Then** Fleet Managers and Dispatch receive a high-priority alert containing:
  - Driver name
  - Old trailer ID/VIN
  - New trailer ID/VIN
  - GPS coordinates of the swap
  - Updated ETA
- **And** the alert is delivered via in-app notification
- **And** if SMS/Push is configured, the alert is also sent via those channels

### AC-20: HQ / Operations ERP webhook payload sent
- **Given** the swap is validated and completed
- **When** the swap event syncs to the server
- **Then** a webhook payload is pushed to the central TMS containing:
  - Driver ID and name
  - Old trailer ID/VIN and new trailer ID/VIN
  - Swap timestamp and GPS
  - Manifest/trip ID for routing update
  - Payroll routing log reference
- **And** the webhook follows existing retry/error handling patterns

### AC-21: Shipper / Customer notified (when applicable)
- **Given** the swapped trailer contains dedicated customer freight
- **When** the swap event processes
- **Then** the shipper/customer receives an automated status update
- **And** the message states: "Your shipment manifest has been updated with Trailer ID [New_ID]. No delay to delivery expected."
- **And** the notification respects customer communication preferences

### AC-22: Notifications suppressed for non-freight trailers
- **Given** the swapped trailer does not contain dedicated customer freight (e.g., empty repositioning)
- **When** the swap processes
- **Then** no shipper/customer notification is sent
- **And** only internal Fleet/Dispatch and TMS notifications fire

## Offline Behavior

### AC-23: Swap survives offline execution
- **Given** the device is offline
- **When** the driver completes a full trailer swap (VIN input, unhook, hook)
- **Then** all swap events are saved locally via the Reliability & Sync Engine
- **And** the swap state machine progresses normally on-device
- **And** no swap data is lost if the app is force-closed
- **And** all pending swap events retry automatically when connectivity is restored

### AC-24: Mismatch check degrades gracefully offline
- **Given** the device is offline during VIN resolution
- **When** the system cannot reach fleet records for mismatch checks
- **Then** basic VIN format validation runs locally
- **And** the driver sees "Offline — full trailer verification will complete when connected"
- **And** the swap can proceed with the caveat that the mismatch check will run on sync
- **And** if a hard mismatch is detected on sync, the swap is flagged for review but is not retroactively undone (the driver is already on the road)

## Sync Behavior

### AC-25: Swap events sync in order
- **Given** multiple swap events are queued locally (e.g., unhook then hook)
- **When** connectivity is restored
- **Then** events sync in the order they were created
- **And** each event respects the Reliability & Sync Engine's backoff and retry logic

### AC-26: Sync failure does not block driver workflow
- **Given** a swap event fails to sync (server error, timeout)
- **When** the failure occurs
- **Then** the event remains in the local queue with status "failed"
- **And** the driver can continue driving
- **And** a retry option is available
- **And** Fleet/Dispatch is eventually notified via the sync telemetry channel

## Permission Failures

### AC-27: Location unavailable during swap
- **Given** Location permission is denied or GPS is unavailable
- **When** the driver triggers a trailer swap
- **Then** the swap can still proceed
- **And** the swap event records "location_unavailable" instead of GPS coordinates
- **And** the driver sees "GPS unavailable — swap location will not be recorded"

## Edge Cases

### AC-28: Driver swaps trailer multiple times in one session
- **Given** the driver has already completed one trailer swap
- **When** the driver initiates a second trailer swap
- **Then** the swap workflow resets: the "current" trailer is now the previously swapped-in trailer
- **And** the full unhook → hook → verification flow repeats
- **And** the manifest audit trail accumulates all swap entries

### AC-29: Swap initiated but abandoned
- **Given** the driver is in state `swap_initiated` or `unhook_in_progress`
- **When** the driver navigates away or the app is backgrounded for more than 15 minutes
- **Then** the incomplete swap is saved in its current state
- **And** when the driver returns, they can resume or abandon the swap
- **And** abandoning clears the in-progress state and returns to the active session

### AC-30: Swapping to the same trailer
- **Given** the driver enters the same VIN as the currently assigned trailer
- **When** the system detects the new VIN matches the current trailer
- **Then** the swap is blocked
- **And** the driver sees "This trailer is already assigned to you"
- **And** no swap event is created
