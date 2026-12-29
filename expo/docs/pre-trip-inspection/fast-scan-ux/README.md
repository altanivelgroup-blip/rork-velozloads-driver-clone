# Veloz Driver — Fast-Scan UX & Workflow

## Purpose

This package defines the production UI/UX design and interaction specifications for the start-of-day pre-trip inspection experience inside the existing Expo Driver app. It covers four screens and their interactions:

1. **Shift Check-in Dashboard** — high-contrast homepage with launch gates and driver schedule
2. **Scanner View** — camera-based barcode/QR scanning with flashlight and manual VIN override
3. **Scan Success / Dedupe UI** — haptic confirmation, green checkmark, and deduplication modal
4. **Interactive Checklist** — pass/fail indicators, photo capture for failed items, text notes

This is UI/UX design documentation, workflow specification, acceptance criteria, and implementation guidance only. It does not create app screens, runtime logic, or mock data.

## Deliverable Tree

```text
expo/docs/pre-trip-inspection/fast-scan-ux/
├── README.md
├── ui-specs.md
├── workflow-spec.md
├── acceptance-criteria.md
└── e2e/
    └── fast-scan-ux.feature
```

## Scope

### Shift Check-in Dashboard
- High-contrast display of the driver's daily schedule.
- Visual presentation of the three launch gates (Time, Geofence, Required Items) and their individual status.
- Prominent "Start Pre-Trip" button when all gates pass.
- Blocked state detailing exactly what is missing when any gate fails.
- No launch until all three gates pass.

### Scanner View
- Full-screen camera view with continuous autofocus.
- Flashlight toggle for low-light scanning.
- Visual scan targeting guide (corner brackets or center reticle).
- Manual VIN override: keypad entry for the last 4 digits when a barcode is damaged.
- Uses Expo Camera (`expo-camera`) — no native module needed.

### Scan Success / Dedupe UI
- Haptic feedback (`expo-haptics`) on successful scan.
- Animated green checkmark overlay.
- When a duplicate scan is detected: soft modal with the trailer VIN and action options.
- Redirect to existing inspection or view completed inspection (read-only).

### Interactive Checklist
- Clean checklist-style view after all required scans are accepted.
- Quick "Thumbs Up / Thumbs Down" pass/fail indicators for each DOT-required item.
- Instant photo capture with the device camera when an item fails.
- Text note input for explaining failures.
- Submit with DOT-compliant status transition to `complete`.

## Architecture Alignment

- Respects the existing Driver app visual language: dark tactical canvas (`palette.void`, `palette.abyss`, `palette.steel`), smoked-glass card surfaces (`palette.glass`), operational blues (`palette.blue`, `palette.blueSoft`), and severity colors (red for failures, green for passes, amber for warnings).
- Aligns with the Pre-Trip Inspection Core Data & Rules package: uses the same state model, launch criteria, dedupe engine, and event types.
- Aligns with the Reliability & Sync Engine: all scan results and checklist responses are saved locally first and queued for background sync.
- Aligns with the Driver Experience package: low-friction field UI patterns, high-contrast outdoor readability, large touch targets (minimum 48pt).

## Non-goals

- No new app screens in production code.
- No modification to existing Driver Dashboard, SOS, messaging, or shipment behavior.
- No QR/barcode scanning implementation (reserved for future code work).
- No new Firestore collections or backend systems.
- No mock data or placeholder alerts.
- No new runtime dependencies beyond what the existing Expo app already uses.
- No redesign of the Driver app navigation or tab structure.
