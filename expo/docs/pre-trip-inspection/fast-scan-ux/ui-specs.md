# Fast-Scan UX — UI Specifications

## Design System Reference

All screens use the existing Veloz Driver visual language defined in `expo/constants/theme.ts`:

| Token | Usage |
|---|---|
| `palette.void` (`#04080F`) | Deepest background — full-screen camera or checklist canvas |
| `palette.abyss` (`#070C16`) | Card and panel backgrounds |
| `palette.steel` (`#0F1A2E`) | Elevated surfaces, input fields |
| `palette.glass` | Smoked-glass cards for gate status panels |
| `palette.blue` (`#1268F3`) | Primary action color, active indicators |
| `palette.blueSoft` | Subtle blue highlights, selected states |
| `palette.green` (`#18B26B`) | Success — scan confirmed, checklist item passed |
| `palette.red` (`#E53935`) | Failure — blocked gate, checklist item failed |
| `palette.amber` (`#FB923C`) | Warning — non-critical issues, accuracy warnings |
| `palette.chrome` (`#E8EEF8`) | Primary text on dark backgrounds |
| `palette.muted` (`#8FA3C3`) | Secondary / helper text |
| `palette.hairline` | Separators and thin borders |
| `palette.cyanGlow` | Focus indicators, scanner reticle highlight |

Touch targets: minimum 48pt × 48pt. All interactive elements meet this threshold.
Type scale: system font with Dynamic Type support. Headlines 20pt bold, body 16pt regular, captions 13pt.

---

## Screen 1 — Shift Check-in Dashboard

### Purpose

The first screen a driver sees when opening the pre-trip flow. Displays the driver's daily schedule and the status of all three launch gates. When all gates pass, a prominent "Start Pre-Trip" button becomes active. When any gate fails, a blocked state explains what is missing.

### Layout (top to bottom)

```
┌──────────────────────────────────────────┐
│  ← Back          SHIFT CHECK-IN          │  Nav bar
├──────────────────────────────────────────┤
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  Mon, Jun 30, 2026               │    │  Date header
│  │  Shift: 06:00 – 14:00            │    │  Shift window
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  TRUCK                           │    │  Equipment card
│  │  Freightliner Cascadia           │    │
│  │  XMC 8821 (IL)                   │    │  Plate + state
│  │  VIN: 1FUJGLDR8CSBS1234          │    │  VIN
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  TRAILER                         │    │  Equipment card
│  │  Wabash DuraPlate                │    │
│  │  PT 44291 (IL)                   │    │  Plate + state
│  │  VIN: 1JJV532W17L098765          │    │  VIN
│  └──────────────────────────────────┘    │
│                                          │
│  ┌─── LAUNCH REQUIREMENTS ──────────┐    │
│  │                                  │    │  Gate status panel
│  │  ✓ Shift window   05:00–07:00   │    │  Green = passed
│  │  ✓ At terminal    Chicago Yard  │    │  Green = passed
│  │  ✓ Required items All confirmed │    │  Green = passed
│  │                                  │    │
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │        START PRE-TRIP            │    │  Primary CTA
│  └──────────────────────────────────┘    │
│                                          │
└──────────────────────────────────────────┘
```

### Gate Status Panel — Three States

**All gates passed (ready state):**
- Each gate row shows a green checkmark icon, the gate name, and a brief confirmation.
- Time gate: "Shift window — 05:00–07:00"
- Geofence gate: "At terminal — [terminalName]"
- Required items gate: "All confirmed" or "All confirmed — 1 warning" (amber icon for warnings)
- The "Start Pre-Trip" button is fully saturated blue, tappable.

**Some gates failed (blocked state):**
- Failed gates show a red X icon with the failure reason in amber or red text.
- Example: "Outside geofence — 1.8 mi from Chicago Yard"
- Example: "Shift not started — window opens at 05:00"
- The "Start Pre-Trip" button is greyed out and displays the reason: "Missing requirements"
- A label at the bottom of the gate panel explains what the driver needs to do.

**Gates evaluating (loading state):**
- Gates in evaluation show a spinning indicator (small ActivityIndicator in `palette.blue`).
- Text: "Checking requirements..."
- The button is disabled until all gates resolve.
- If GPS accuracy is poor, the geofence gate shows "Improving GPS accuracy..." with a pulsing amber indicator.

### Equipment Cards

- Show the truck and trailer currently assigned to the driver (from the active equipment session).
- Each card displays: equipment type label (TRUCK / TRAILER), make and model, plate + state, and the full 17-character VIN.
- VIN is displayed in a monospace font for easy verification against physical labels.
- If equipment is not yet assigned, a card shows "No truck assigned" or "No trailer assigned" in muted text with an amber warning icon.
- Equipment cards use `palette.glass` background with `palette.hairline` border.

### Behavior

- On mount: triggers evaluation of all three launch gates (Time, Geofence, Required Items).
- Gate results are cached for 5 minutes per the existing launch criteria spec.
- If the equipment session is not `active`, the dashboard shows "Equipment session required" and does not evaluate gates.
- The back button returns to the Driver Dashboard (existing tab navigation).

---

## Screen 2 — Scanner View

### Purpose

A full-screen camera interface for scanning truck and trailer barcodes or QR codes. Optimized for fast, one-handed outdoor use with large gloves.

### Layout

```
┌──────────────────────────────────────────┐
│  ← Back                          ⚡ Flash │  Nav overlay
├──────────────────────────────────────────┤
│                                          │
│                                          │
│              ╭──────────╮                │
│              │          │                │  Scan targeting
│              │  CAMERA  │                │  guide (corner
│              │  FEED    │                │  brackets in
│              │          │                │  cyanGlow)
│              ╰──────────╯                │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  Position barcode inside frame   │    │  Instruction text
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │     Scan Truck        Scan Trailer│   │  Scan target toggle
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  Can't scan? Enter last 4 of VIN │    │  Manual override
│  └──────────────────────────────────┘    │
│                                          │
├──────────────────────────────────────────┤
│  1   2   3                              │  VIN keypad
│  4   5   6                              │  (shown when
│  7   8   9                              │   manual mode
│      0   ⌫                             │   is active)
└──────────────────────────────────────────┘
```

### Scan Targeting Guide

- Four corner brackets forming a rounded rectangle in the center 60% of the screen.
- Bracket color: `palette.cyanGlow` with a subtle pulse animation (opacity oscillates between 0.4 and 0.8 over 2 seconds).
- When a barcode is detected but not yet locked, brackets turn `palette.amber` with a faster pulse.
- On successful read, brackets flash `palette.green` for 300ms before the success overlay appears.

### Continuous Autofocus

- Expo Camera is configured with `autofocus: 'on'` and `focusDepth: 0` (continuous autofocus).
- The camera attempts to focus on whatever is inside the targeting guide area.
- No tap-to-focus needed — the driver just points the camera at the barcode.

### Flashlight Toggle

- Icon button in the top-right corner of the nav overlay.
- Toggles the device flashlight on/off.
- Icon: lightning bolt outline when off, filled lightning bolt when on.
- Uses `expo-camera`'s built-in torch mode.
- If the device has no flashlight, the button is hidden.

### Scan Target Toggle

- Two segmented buttons below the camera feed: "Scan Truck" and "Scan Trailer".
- The active target is highlighted in `palette.blueSoft` with `palette.blue` border.
- The inactive target uses `palette.glass` with muted text.
- This tells the system which equipment type the scanned VIN should resolve against.

### Manual VIN Override

- A text button below the scan target toggle: "Can't scan? Enter last 4 of VIN".
- When tapped, the bottom portion of the screen transitions to a numeric keypad.
- The driver types the last 4 digits of the VIN.
- The system matches against the driver's assigned equipment and the active scan target (truck vs trailer).
- If exactly one match is found, the scan is treated as successful.
- If multiple matches are found (unlikely with last 4 + equipment context), the driver is shown a picker.
- If no match is found, an error message appears: "No matching equipment found. Check the VIN and try again."
- The keypad has large, high-contrast white-on-dark keys for outdoor glove use.
- A backspace key (⌫) deletes the last digit.

### Scan Order Enforcement

- The driver must scan the truck first, then the trailer.
- Scanning order: the "Scan Trailer" button is disabled (greyed out) until a truck scan is completed.
- After a successful truck scan, the scan target toggle auto-switches to "Scan Trailer".
- This prevents a driver from accidentally scanning the trailer twice without scanning the truck.

### Camera Permission

- On first access, the system checks camera permission via the existing `permissionManager` service.
- If permission is denied, the scanner view is replaced with a permission blocked overlay:
  - "Camera access is required to scan equipment barcodes."
  - A button: "Open Settings" — deeplinks to the app's system settings.
  - A secondary button: "Enter VIN manually" — opens the manual VIN keypad.

---

## Screen 3 — Scan Success / Dedupe UI

### Purpose

Provides immediate haptic and visual confirmation when a scan succeeds, and handles the deduplication flow when a duplicate is detected.

### Scan Success Overlay

When a VIN is successfully scanned and resolves to equipment:

1. **Haptic**: A single `notificationSuccess` haptic fires immediately (via `expo-haptics`).
2. **Visual**: A full-screen overlay fades in over the camera feed:
   - A large green checkmark icon (48pt) animates in with a scale-up spring.
   - Text: "Truck scanned" or "Trailer scanned" in `palette.chrome`, 20pt bold.
   - The equipment make, model, and VIN appear below in `palette.muted`, 14pt.
   - The overlay auto-dismisses after 2 seconds, returning to the scanner for the next equipment type.
   - If both truck and trailer have been scanned, the overlay shows "Both confirmed" and a "Continue to Checklist" button replaces the auto-dismiss.

### Deduplication Modal

When a duplicate scan is detected (existing status log found):

1. **Haptic**: A `notificationWarning` haptic fires.
2. **Visual**: A soft modal slides up from the bottom of the screen (not a full-screen takeover):
   - Amber warning icon at the top of the modal.
   - Headline: "Already logged today" in `palette.chrome`, 18pt bold.
   - Body: "Trailer [last 6 of VIN] is already logged for today's pre-trip." in `palette.muted`, 16pt.
   - Shows the existing inspection status: "Status: In Progress" or "Status: Completed".
   - Two action buttons:
     - **"View existing inspection"** — primary, `palette.blue`. Navigates to the existing inspection (in-progress or view-only if completed).
     - **"Scan different trailer"** — secondary, `palette.glass` background. Dismisses the modal and returns to the scanner.
   - If the existing inspection is `complete`, the primary button reads "View completed inspection" and the inspection opens in read-only mode per the dedupe engine contract.

### Error States

**Unrecognized VIN:**
- Haptic: `notificationError`.
- Red banner at the top of the scanner: "Equipment not recognized — VIN not found" in `palette.red` text on `palette.abyss` background with a red left border.
- Auto-dismisses after 4 seconds or on tap.

**Scan timeout (no barcode detected for 30 seconds):**
- No visual change. The targeting guide continues to pulse. Scanning is passive — no timeout error.
- If the user has been on the scanner for more than 30 seconds with no scan, a subtle hint text appears: "Try moving closer or using more light."

---

## Screen 4 — Interactive Checklist

### Purpose

After both truck and trailer scans are accepted, the driver reviews each DOT-required inspection item and marks it as pass or fail. Failed items require a photo and optional text note. Completed checklists freeze as immutable DOT records.

### Layout

```
┌──────────────────────────────────────────┐
│  ← Back                    PRE-TRIP       │  Nav bar
├──────────────────────────────────────────┤
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  Truck: Cascadia · XMC 8821      │    │  Equipment summary
│  │  Trailer: DuraPlate · PT 44291   │    │  (compact, non-editable)
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │  ● 3 of 14 items                 │    │  Progress bar
│  │  ████████░░░░░░░░░░░░  21%       │    │  (filled: passed/failed)
│  └──────────────────────────────────┘    │
│                                          │
│  ┌─── CHECKLIST ────────────────────┐    │
│  │                                  │    │
│  │  ✓  Brakes                 PASS  │    │  Green = passed
│  │  ✓  Lights & reflectors    PASS  │    │
│  │  ✗  Tires              FAIL ⚠    │    │  Red = failed (with photo)
│  │     📸 1 photo · "Left steer     │    │  Photo thumbnail + note
│  │          tire has deep cut"       │    │
│  │  —  Coupling devices      N/A    │    │  Grey = not applicable
│  │  ○  Emergency equipment    —     │    │  Unmarked — not yet assessed
│  │  ○  Fire extinguisher      —     │    │
│  │  ...                              │    │
│  │                                  │    │
│  └──────────────────────────────────┘    │
│                                          │
│  ┌──────────────────────────────────┐    │
│  │    SUBMIT INSPECTION (14/14)     │    │  Submit button
│  └──────────────────────────────────┘    │
│                                          │
└──────────────────────────────────────────┘
```

### Checklist Items

The checklist is dynamically built from the Required Items gate data (see `launch-criteria.md`). Each item row displays:

| Element | Description |
|---|---|
| Status icon | ○ unmarked, ✓ passed, ✗ failed, — N/A |
| Item name | DOT inspection point (e.g., "Brakes", "Tires") |
| Action indicator | "PASS" (green), "FAIL" (red), "N/A" (grey), or tap target for unmarked |
| Photo badge | Shown only on failed items with photos: 📸 + count |
| Note preview | First 30 chars of any text note added |

### Interaction — Marking an Item

- Tap any unmarked item to open the assessment panel at the bottom of the screen.
- The assessment panel slides up and shows three large action buttons:
  - **👍 Pass** — green background, thumbs-up icon. Marks the item as passed. Panel dismisses.
  - **👎 Fail** — red background, thumbs-down icon. Opens the failure detail sub-panel.
  - **N/A** — grey background. Marks the item as not applicable (e.g., coupling devices for a straight truck). Panel dismisses.

### Interaction — Failing an Item

When "Fail" is selected:

1. The camera opens inline (within the assessment panel, not full-screen) for capturing evidence.
2. The driver takes a photo of the defect.
3. After capture, the photo appears as a thumbnail in the assessment panel.
4. A text input field appears: "Describe the issue (optional)".
5. The driver can take additional photos (up to 5 per failed item).
6. "Save" button commits the failure, the photo thumbnail, and the note to the checklist.
7. The item row updates to show ✗ FAIL with the photo badge and note preview.

### Progress Bar

- Shows "X of Y items" where Y is the total number of checklist items for this equipment combination.
- The progress bar fills with `palette.blue` as items are marked (passed or failed).
- N/A items count toward completion.
- The submit button remains disabled (greyed out with "Complete all items" text) until all Y items are assessed.

### Submit

- When all items are assessed, the submit button activates in `palette.blue`.
- On tap, a confirmation dialog appears: "Submit inspection? This record will be saved for DOT compliance and cannot be changed."
- On confirm:
  - The status log transitions from `in_progress` to `complete`.
  - All checklist responses, photos, and notes are saved locally via the Reliability & Sync Engine.
  - A success screen appears: large green checkmark, "Inspection complete", "DOT record saved", and a "Return to Dashboard" button.
- On "Return to Dashboard", the driver is navigated back to the main Driver Dashboard.

### Offline Behavior

- Checklist assessment works fully offline. All responses (pass/fail/N/A, photos, notes) are saved to the local sync queue.
- Photos are captured and stored locally; they sync when connectivity is restored.
- The submit transition to `complete` is recorded locally. The remote sync happens in the background.
- If the app is force-closed during checklist assessment, all locally saved responses are preserved. The driver can resume where they left off.

### Read-Only Mode (Completed Inspection)

When viewing a completed inspection (via dedupe redirect or history):
- All items show their final status — no tap interaction.
- Failed item photos are viewable full-screen on tap.
- Notes are displayed in full.
- No edit, delete, or modify capabilities.
- A header banner reads: "This inspection was completed on [date] at [time]. DOT record — view only."
