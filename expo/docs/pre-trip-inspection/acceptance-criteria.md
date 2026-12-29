# Pre-Trip Inspection — Acceptance Criteria

## Equipment Profiles

### EP-VIN-001 — Truck VIN and plate are available
**Given** a truck record exists in the system  
**When** the pre-trip system reads the truck profile  
**Then** the truck has a 17-character VIN  
**And** the truck has a license plate number  
**And** the truck has a plate issuing state  
**And** the VIN is unique across all truck records.

### EP-VIN-002 — Trailer VIN and plate are available
**Given** a trailer record exists in the system  
**When** the pre-trip system reads the trailer profile  
**Then** the trailer has a 17-character VIN  
**And** the trailer has a license plate number  
**And** the trailer has a plate issuing state  
**And** the VIN is unique across all trailer records.

### EP-VIN-003 — Existing equipment profiles are backward compatible
**Given** an equipment record created before VIN/plate fields existed  
**When** the pre-trip system reads the equipment profile  
**Then** missing VIN and plate fields do not crash the system  
**And** the equipment is treated as having incomplete DOT identity  
**And** a clear warning is surfaced rather than a silent failure.

### EP-VIN-004 — VIN resolves to internal equipment ID
**Given** a scanned or entered VIN  
**When** the system resolves the VIN  
**Then** it returns the matching internal equipment ID  
**And** if no match exists, the result is `null` with the reason "unrecognized_vin".

---

## Scan & Deduplication

### DEDUPE-001 — Duplicate scan within same day is prevented
**Given** a status log already exists for `driverId + truckId + trailerId + inspectionDate`  
**When** the driver scans the same trailer VIN again on the same calendar date  
**Then** no new status log is created  
**And** a `scan_already_exists` audit event is logged  
**And** the driver is redirected to the existing inspection record.

### DEDUPE-002 — Scan on different day creates new log
**Given** a completed status log exists for `driverId + truckId + trailerId + 2026-06-29`  
**When** the driver scans the same trailer VIN on `2026-06-30`  
**Then** a new status log is created for the new date  
**And** the dedupe check does not block it.

### DEDUPE-003 — Different truck, same trailer, same day is allowed
**Given** a status log exists for `driverId + truck_A + trailerId + 2026-06-30`  
**When** the driver scans the same trailer VIN but with `truck_B`  
**Then** a new status log is created for the truck_B combination  
**And** the existing truck_A log is unaffected.

### DEDUPE-004 — Unrecognized VIN blocks scan
**Given** the scanned VIN does not match any equipment record  
**When** the driver scans the VIN  
**Then** the system logs a `scan_attempt_blocked` event with reason `unrecognized_vin`  
**And** the driver sees "Unrecognized equipment — VIN not found"  
**And** no inspection log is created.

### DEDUPE-005 — Redirect to existing inspection preserves state
**Given** a duplicate scan is detected and the existing log is `in_progress`  
**When** the driver is redirected  
**Then** the driver lands on the existing in-progress inspection  
**And** all previously entered checklist data is preserved  
**And** the driver can continue where they left off.

### DEDUPE-006 — Redirect to completed inspection is read-only
**Given** a duplicate scan is detected and the existing log is `complete`  
**When** the driver is redirected  
**Then** the driver sees the completed inspection in view-only mode  
**And** the driver cannot modify the completed inspection.

### DEDUPE-007 — Offline deduplication works against local cache
**Given** the device is offline  
**And** a status log exists in the local cache for the same combination  
**When** the driver scans the same trailer VIN  
**Then** the dedupe check runs against the local cache  
**And** the duplicate is detected  
**And** the driver is redirected to the cached existing log.

---

## Auto Launch Criteria — Time Gate

### TIME-001 — Inspection within shift window is allowed
**Given** the driver's shift starts at 06:00  
**And** the current system time is 06:30  
**When** the system evaluates the time gate  
**Then** the time gate passes.

### TIME-002 — Inspection before shift window is blocked
**Given** the driver's shift starts at 06:00  
**And** the current system time is 04:45  
**When** the system evaluates the time gate  
**Then** the time gate fails  
**And** the driver sees the shift window hours  
**And** the pre-trip does not launch.

### TIME-003 — Inspection after shift window is blocked
**Given** the driver's shift starts at 06:00  
**And** the current system time is 07:15  
**When** the system evaluates the time gate  
**Then** the time gate fails with "too late" reason.

### TIME-004 — Midnight crossover shift is handled
**Given** the driver's shift starts at 00:00 (midnight)  
**And** the current system time is 23:30 on the previous calendar date  
**When** the system evaluates the time gate  
**Then** the time gate passes (23:30 is within the 23:00–01:00 window).

---

## Auto Launch Criteria — Geofence Gate

### GEO-001 — Driver at terminal passes geofence gate
**Given** the driver's assigned terminal geofence has center at [41.8827, -87.6233] with 200m radius  
**And** the device GPS reports [41.8830, -87.6230] with 5m accuracy  
**When** the system evaluates the geofence gate  
**Then** the geofence gate passes.

### GEO-002 — Driver outside geofence is blocked
**Given** the device GPS reports a coordinate 2 km from the terminal  
**When** the system evaluates the geofence gate  
**Then** the geofence gate fails  
**And** the driver sees "You appear to be outside the [terminalName] geofence."

### GEO-003 — Poor GPS accuracy triggers verifying state
**Given** the device GPS reports accuracy worse than 20 meters  
**When** the system evaluates the geofence gate  
**Then** the gate enters `verifying_location` state  
**And** the driver sees "Improving GPS accuracy..."  
**And** the gate does not immediately fail.

### GEO-004 — Accuracy timeout blocks with retry
**Given** GPS accuracy remains worse than 20 meters for 30 seconds  
**When** the timeout expires  
**Then** the geofence gate fails  
**And** the driver sees a retry option.

### GEO-005 — Cached geofence works offline
**Given** the device is offline  
**And** the terminal geofence polygon is cached from a previous sync  
**And** GPS is available  
**When** the system evaluates the geofence gate  
**Then** the gate uses the cached geofence  
**And** passes or fails based on current GPS vs. cached geofence.

---

## Auto Launch Criteria — Required Items Gate

### ITEMS-001 — All required items present passes gate
**Given** the driver has an active checklist  
**And** all required tied-down items are confirmed in the database  
**When** the system evaluates the required items gate  
**Then** the gate passes.

### ITEMS-002 — Missing hazmat manifest blocks gate
**Given** the shipment has `commodity.hazmat: true`  
**And** the hazmat manifest is not confirmed  
**When** the system evaluates the required items gate  
**Then** the gate fails  
**And** "hazmat_manifest" is listed as a missing required item.

### ITEMS-003 — Missing fire extinguisher blocks gate
**Given** the truck equipment manifest does not confirm a fire extinguisher  
**When** the system evaluates the required items gate  
**Then** the gate fails  
**And** "fire_extinguisher" is listed as missing.

### ITEMS-004 — Non-critical missing item warns but allows
**Given** all critical items are present  
**And** spare fuses are not confirmed  
**When** the system evaluates the required items gate  
**Then** the gate passes with a warning  
**And** the driver sees "Spare fuses not confirmed — inspect manually."

### ITEMS-005 — Offline required items check uses cache
**Given** the device is offline  
**And** equipment/shipment data is available in local cache  
**When** the system evaluates the required items gate  
**Then** the gate uses cached data  
**And** passes or fails based on cached state.

### ITEMS-006 — Offline with no cache blocks gate
**Given** the device is offline  
**And** required equipment/shipment data is not available locally  
**When** the system evaluates the required items gate  
**Then** the gate fails  
**And** the driver sees "Unable to verify required items while offline."

---

## All Three Gates Combined

### GATES-001 — All three gates pass launches pre-trip
**Given** the time gate passes  
**And** the geofence gate passes  
**And** the required items gate passes  
**And** the equipment session is `active`  
**When** all conditions are met  
**Then** a new pre-trip status log is created with status `pending`  
**And** the pre-trip inspection flow opens.

### GATES-002 — Any single gate failure blocks launch
**Given** any one gate fails  
**When** the system evaluates gates  
**Then** the pre-trip does not launch  
**And** the driver sees which gate(s) failed and why  
**And** no status log is created.

### GATES-003 — Gate evaluation short-circuits on first failure
**Given** the time gate fails  
**When** the system evaluates gates  
**Then** the geofence and required items gates are not evaluated  
**And** only the time gate failure message is shown.

### GATES-004 — Gates re-evaluate after 5 minutes
**Given** gates were evaluated and cached  
**And** more than 5 minutes have passed  
**When** the driver returns to the pre-trip launch screen  
**Then** all gates are re-evaluated from scratch.

---

## Daily Status Logs

### LOG-001 — Status log transitions from pending to in_progress
**Given** a status log with status `pending`  
**When** the driver begins the inspection  
**Then** the status becomes `in_progress`  
**And** `startedAt` is set.

### LOG-002 — Status log transitions from in_progress to complete
**Given** a status log with status `in_progress`  
**And** all required checklist items are assessed  
**When** the driver completes the inspection  
**Then** the status becomes `complete`  
**And** `completedAt` is set.

### LOG-003 — Complete status log is immutable
**Given** a status log with status `complete`  
**When** any attempt is made to modify the log  
**Then** the modification is rejected  
**And** the log remains `complete` with its original data.

### LOG-004 — One log per driver+truck+trailer+date
**Given** a status log already exists for a specific combination  
**When** any process attempts to create a second log for the same combination  
**Then** the deduplication engine prevents it (see DEDUPE-001).

### LOG-005 — VIN snapshot is frozen at log creation
**Given** a status log was created with `truckVin: "1FUJGLDR8CSBS1234"`  
**And** the truck's VIN is later corrected in the equipment profile  
**When** the status log is read  
**Then** it still shows the original VIN from inspection time  
**And** the equipment profile shows the corrected VIN.
