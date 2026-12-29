# Fast-Scan UX — Workflow Specification

## End-to-End User Flow

```text
DRIVER DASHBOARD (existing)
  │
  │  Driver taps "Pre-Trip" from dashboard or tab
  │
  ▼
SHIFT CHECK-IN DASHBOARD
  │
  │  System evaluates Time Gate, Geofence Gate, Required Items Gate
  │
  ├── Any gate fails ──► BLOCKED STATE
  │     │                  Display: which gate failed + reason + what to do
  │     │                  "Start Pre-Trip" button disabled
  │     │                  Driver can return to Dashboard
  │     │
  │     └── (driver waits / moves / resolves issue)
  │           │
  │           └── Gates re-evaluated on return or after 5min expiry
  │
  └── All gates pass ──► READY STATE
        │                  "Start Pre-Trip" button active
        │                  Status log created (pending)
        │
        ▼
SCANNER VIEW (truck first)
  │
  │  Scan target: Truck (only option)
  │
  ├── Camera scan successful ──► SCAN SUCCESS overlay
  │     │                          Haptic + green check + equipment info
  │     │                          Auto-dismiss after 2s
  │     │                          Scan target auto-switches to Trailer
  │     │
  │     └── Repeat for Trailer ──► SCAN SUCCESS overlay
  │           │                      Haptic + green check + equipment info
  │           │                      "Both confirmed — Continue to Checklist"
  │           │
  │           └── (driver taps "Continue") ──► CHECKLIST VIEW
  │
  ├── Manual VIN (last 4 digits) ──► VIN KEYPAD
  │     │                              Match against assigned equipment
  │     ├── Match found ──► SCAN SUCCESS (same as camera)
  │     └── No match ──► Error: "No matching equipment found"
  │
  ├── Duplicate scan detected ──► DEDUPE MODAL
  │     │                           "Already logged today"
  │     │                           Options: View existing / Scan different
  │     │
  │     └── View existing ──► EXISTING INSPECTION
  │           │                  (in-progress = editable, complete = view-only)
  │           └── Finish or review → return to Dashboard
  │
  └── Unrecognized VIN ──► Error banner: "Equipment not recognized"
                              Dismisses after 4s
                              Driver can try again or use manual override

CHECKLIST VIEW
  │
  │  Status log transitions: pending → in_progress
  │  Checklist items loaded from Required Items gate data
  │
  ├── Driver taps unmarked item ──► ASSESSMENT PANEL (bottom sheet)
  │     │                              👍 Pass  |  👎 Fail  |  N/A
  │     │
  │     ├── Pass ──► Item marked ✓ PASS. Panel dismisses.
  │     │
  │     ├── Fail ──► FAILURE DETAIL SUB-PANEL
  │     │               Camera opens inline
  │     │               Take photo(s) of defect (up to 5)
  │     │               Optional text note
  │     │               "Save" commits the failure
  │     │               Item row updates: ✗ FAIL + 📸 + note preview
  │     │
  │     └── N/A ──► Item marked — N/A. Panel dismisses.
  │
  ├── All items assessed ──► Submit button activates
  │
  └── Driver taps "Submit Inspection" ──► CONFIRMATION DIALOG
        │                                    "Submit inspection? Cannot be changed."
        │
        ├── Cancel ──► Return to checklist
        │
        └── Confirm ──► Status log → complete
                          All data saved locally via Sync Engine
                          SUCCESS SCREEN
                          "Inspection complete — DOT record saved"
                          "Return to Dashboard" → Driver Dashboard
```

## State Transitions During Workflow

```text
Dashboard          Scanner           Checklist          Complete
─────────          ───────           ─────────          ────────
                                                      (terminal)
  idle ──►─────────►──────────►──────►────────────────► success
                 │                            │
                 │  dedupe modal              │  back (before submit)
                 │  (redirect)                │
                 ▼                            ▼
            existing inspection          in_progress
            (view/edit)                  (resumable)
```

## Scan Order Rules

1. Truck scan is required before trailer scan.
2. "Scan Trailer" button is disabled until a truck is successfully scanned.
3. After a successful truck scan, the scan target auto-switches to "Scan Trailer".
4. If the driver navigates back from the scanner after scanning only the truck, the partial progress is saved in the pending status log. On re-entry, the scanner resumes at the trailer scan step (truck already confirmed).
5. The driver cannot proceed to the checklist until both truck and trailer are scanned.

## Deduplication During Workflow

The dedupe engine (see `../dedupe-engine.md`) runs at every scan attempt:

- Before creating a new status log, the engine checks for an existing log matching `driverId + truckId + trailerId + inspectionDate`.
- If an existing log is found (any status: `pending`, `in_progress`, `complete`), the driver sees the dedupe modal.
- If no existing log is found, a new `pending` status log is created and the scan proceeds.
- The dedupe check runs against local cache first (offline-first), then confirms against remote state when connected.

## Error Recovery Paths

| Scenario | Recovery |
|---|---|
| Camera permission denied mid-scan | Scanner shows permission blocked overlay with "Open Settings" and "Enter VIN manually" options |
| Barcode damaged / unreadable | Driver uses manual VIN override (last 4 digits) |
| GPS accuracy drops during geofence gate | Gate enters "verifying_location" state; driver sees pulsing indicator. If timeout, blocked with retry. |
| App force-closed during checklist | On relaunch, existing `in_progress` log is recovered from local cache. Driver resumes where they left off. |
| App force-closed during photo capture | Photo is lost. Driver re-takes the photo for the failed item. No partial upload exists. |
| Network lost during submit | All data saved locally. Sync Engine queues the `complete` status transition. SyncStatus component shows "1 item pending". |
| Network restored after offline submit | Sync Engine retries with exponential backoff. SyncStatus updates to "Synced". |
| Duplicate scan of same trailer next day | Dedupe allows it — different date. New status log created. |
| Driver changes trailer mid-session | Equipment session update. Dashboard reflects new trailer. Existing inspection unaffected. |

## Navigation

- **Dashboard → Scanner**: "Start Pre-Trip" button tap after all gates pass.
- **Scanner → Checklist**: "Continue to Checklist" button after both truck and trailer scanned.
- **Scanner → Dedupe Modal**: Automatic on duplicate scan detection.
- **Dedupe Modal → Existing Inspection**: "View existing inspection" button.
- **Dedupe Modal → Scanner**: "Scan different trailer" button.
- **Checklist → Success Screen**: "Submit Inspection" → confirm.
- **Success Screen → Dashboard**: "Return to Dashboard" button.
- **Any screen → Dashboard**: Back button (or swipe back where supported).
- **Any screen → Dashboard (cancel)**: The pending status log remains. On re-entry via the dashboard, the flow resumes at the appropriate step.
