# Driver Equipment Sessions Acceptance Criteria

## Starting a Session

### ES-START-001 — Driver can start a valid session
**Given** the driver is signed in and has no active session  
**And** the driver has a valid truck assignment  
**And** trailer requirements are satisfied  
**When** the driver starts a work session  
**Then** the session status becomes `active`  
**And** the session start time is captured  
**And** the driver identity, truck assignment, trailer assignment, and equipment availability confirmation are associated with the session.

### ES-START-002 — Duplicate active sessions are prevented
**Given** the driver already has an `active` or `paused` session  
**When** the driver attempts to start another session  
**Then** the app prevents a duplicate active session  
**And** shows the current session state instead of creating a new session.

## Selecting a Truck

### ES-TRUCK-001 — Driver confirms assigned truck
**Given** the driver is starting a session  
**And** one assigned truck is available from existing assignment data  
**When** the driver confirms the truck  
**Then** the selected truck ID, display label, and confirmation timestamp are stored in the pending session intent  
**And** the state can progress from `selecting_equipment` to `verification_required` or `active` depending on remaining requirements.

### ES-TRUCK-002 — Missing truck assignment blocks session start
**Given** the driver has no truck assignment  
**When** the driver attempts to start a session  
**Then** the session state becomes `blocked`  
**And** the app explains that a truck assignment is required  
**And** no active session is created  
**And** Dispatch/HQ can identify the blocked reason.

## Selecting a Trailer

### ES-TRAILER-001 — Driver confirms assigned trailer
**Given** the session requires a trailer  
**And** the driver has an assigned trailer  
**When** the driver confirms the trailer  
**Then** the selected trailer ID, display label, and confirmation timestamp are stored in the pending session intent.

### ES-TRAILER-002 — Missing trailer assignment blocks trailer-required session
**Given** the active shipment or work plan requires a trailer  
**And** no trailer assignment exists  
**When** the driver attempts to start the session  
**Then** the session state becomes `blocked`  
**And** the app explains that a trailer assignment is required  
**And** no active session is created.

### ES-TRAILER-003 — Trailer not required does not block session
**Given** the driver’s work does not require a trailer  
**And** no trailer assignment exists  
**When** the driver starts a session with a valid truck  
**Then** the session can become `active`  
**And** the trailer field remains empty with a clear not-required indicator.

## Equipment Availability

### ES-EQUIP-001 — Equipment availability must be confirmed
**Given** the driver selected required equipment  
**When** availability confirmation is required  
**Then** the session remains `verification_required` until the driver confirms equipment availability  
**And** the confirmation timestamp is retained.

### ES-EQUIP-002 — Unavailable equipment blocks activation
**Given** the driver marks required equipment unavailable  
**When** the driver attempts to activate the session  
**Then** the session state becomes `blocked`  
**And** the blocked reason identifies equipment availability  
**And** Dispatch/HQ visibility is preserved.

## Ending a Session

### ES-END-001 — Driver ends an active session
**Given** the driver has an `active` or `paused` session  
**When** the driver ends the session  
**Then** the status becomes `completed`  
**And** the session end time is captured  
**And** the completed session is no longer treated as active.

### ES-END-002 — Session cannot end twice
**Given** the session status is `completed`  
**When** the driver attempts to end it again  
**Then** the app does not create a duplicate completion event  
**And** the existing completed state remains unchanged.

## Switching Equipment

### ES-SWITCH-001 — Driver switches trailer during active session
**Given** the driver has an `active` session  
**When** the driver changes the trailer assignment  
**Then** the previous trailer, new trailer, timestamp, and reason are captured  
**And** the session remains audit-safe  
**And** the app does not create a second active session.

### ES-SWITCH-002 — Driver switches truck during active session
**Given** the driver has an `active` session  
**When** the driver changes the truck assignment  
**Then** the app requires confirmation  
**And** captures previous truck, new truck, timestamp, and reason  
**And** may move the session to `verification_required` if equipment availability must be reconfirmed.

## Offline Behavior

### ES-OFFLINE-001 — Offline session start is preserved locally
**Given** the driver has valid assignment data cached locally  
**And** the device is offline  
**When** the driver starts a session  
**Then** the session intent is saved locally first  
**And** the visible state shows pending sync  
**And** no start time, driver ID, truck ID, trailer ID, or availability confirmation is lost if the app closes.

### ES-OFFLINE-002 — Missing cached assignment blocks offline start safely
**Given** the device is offline  
**And** required truck or trailer assignment is not available locally  
**When** the driver attempts to start a session  
**Then** the session is blocked with a clear reason  
**And** the app does not invent assignment data.

## Sync Behavior

### ES-SYNC-001 — Pending session sync retries automatically
**Given** a session start/end/switch event is pending sync  
**When** connectivity is restored  
**Then** the existing Reliability & Sync Engine retries the event  
**And** the visible status changes from pending to syncing to synced or failed.

### ES-SYNC-002 — Sync failure is recoverable
**Given** a session event fails with a recoverable network/server error  
**When** retry is available  
**Then** the driver can retry without re-entering session details  
**And** no duplicate active session is created.

## Permission Failures

### ES-PERM-001 — Location downgrade warning is non-blocking unless required by policy
**Given** Location permission is downgraded or high accuracy is unavailable  
**When** the driver starts or ends a session  
**Then** the app shows a non-intrusive warning using existing permission guardrails  
**And** follows operational policy for whether the action is allowed or blocked.

### ES-PERM-002 — Notification denial does not prevent session start
**Given** Notifications permission is denied  
**When** the driver starts a session  
**Then** the session may proceed if equipment requirements are satisfied  
**And** the app explains that alerts may be missed.

## Dispatch/HQ Visibility

### ES-HQ-001 — Dispatch/HQ can see session status
**Given** a driver session is active, blocked, paused, completed, or pending sync  
**When** Dispatch/HQ views operational status  
**Then** they can identify the current session status, assigned truck/trailer, timestamps, and blocked reason where available.

### ES-HQ-002 — Dispatch/HQ can identify offline-pending session events
**Given** a driver created a session event offline  
**When** the event has not synced yet  
**Then** Dispatch/HQ is not shown fabricated server state  
**And** the app can later sync the real driver-confirmed event without losing audit context.
