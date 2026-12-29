# Pre-Trip Inspection — Auto Launch Criteria

## Purpose

The pre-trip inspection flow must only open when three mandatory gate conditions are ALL satisfied. If any gate fails, the pre-trip does not launch and the driver receives a clear explanation of what is missing.

These gates ensure DOT compliance by verifying that the inspection happens at the right time, at the right place, and with the right equipment and documentation.

## The Three Gates

```text
┌─────────────────────────────────────────────────┐
│              PRE-TRIP LAUNCH GATES               │
│                                                   │
│  ┌─────────┐   ┌──────────┐   ┌───────────────┐  │
│  │  TIME   │   │ GEOFENCE │   │ REQUIRED ITEMS│  │
│  │  GATE   │   │   GATE   │   │     GATE      │  │
│  └────┬────┘   └────┬─────┘   └──────┬────────┘  │
│       │              │                │           │
│       └──────────────┼────────────────┘           │
│                      │                            │
│                 ALL PASS?                         │
│                   │                               │
│              ┌────┴────┐                          │
│              │ YES  NO │                          │
│              │         │                          │
│         LAUNCH    BLOCKED                         │
│         PRE-TRIP  with reason                     │
└─────────────────────────────────────────────────┘
```

---

## Gate 1 — Time Gate

### Rule

The current system time must fall within the driver's scheduled start-of-day shift start **± 1 hour**.

### Definition

- **Shift start**: The driver's scheduled shift start time as a wall-clock time (e.g., `06:00`) derived from the driver's profile, equipment session, or dispatch assignment.
- **Window**: `[shiftStart - 1 hour, shiftStart + 1 hour]`
- **Date alignment**: The pre-trip must be on the same calendar date as the shift. If the shift starts at 06:00 and the window is 05:00–07:00, any inspection before 05:00 or after 07:00 is blocked.

### Examples

| Shift Start | Window Opens | Window Closes | Scan at 04:45? | Scan at 06:30? | Scan at 07:15? |
|---|---|---|---|---|---|
| 06:00 | 05:00 | 07:00 | BLOCKED (too early) | ALLOWED | BLOCKED (too late) |
| 14:00 | 13:00 | 15:00 | — | ALLOWED | BLOCKED |
| 00:00 (midnight) | 23:00 prev day | 01:00 | ALLOWED at 23:30 prev day | ALLOWED at 00:30 | BLOCKED at 01:15 |

### Time Source

- Use **device system time** as the primary source.
- If device time appears wildly incorrect (e.g., differs from network time by more than 5 minutes when online), surface a warning but do not block — the ±1 hour window provides reasonable tolerance.
- Offline: use device time. No remote time check is possible.

### Failure Message

> "Pre-trip inspection is only available during your shift window. Your shift starts at [shiftStart]. Please try again between [windowOpen] and [windowClose]."

---

## Gate 2 — Geofence Gate

### Rule

The device's GPS coordinate must be inside a designated terminal or depot geofence.

### Definition

- **Geofence**: A polygon or circular region defined by the terminal/depot coordinates and a radius (default: 200 meters from the terminal center point, configurable by operations policy).
- **Terminal source**: The driver's assigned home terminal or current dispatch depot, available from the driver's profile or equipment session context.
- **Coordinate source**: Device GPS via existing location tracking (`expo/services/locationTracking.ts`).

### Accuracy Requirements

- GPS accuracy must be ≤ 20 meters for the geofence check to be considered reliable.
- If accuracy is worse than 20 meters, the gate is **not failed** — it enters a `verifying_location` state with a "Improving GPS accuracy..." message.
- If accuracy does not improve within 30 seconds, the gate is treated as indeterminate and the pre-trip is blocked with a retry option.

### Multiple Terminals

If the driver's company has multiple terminals, the geofence check uses the terminal associated with the driver's current assignment. If no assignment exists, the driver's home terminal is used.

### Failure Message

> "Pre-trip inspection requires you to be at your terminal or depot. You appear to be outside the [terminalName] geofence. Please move to the terminal area and try again."

### Accuracy Warning

> "GPS accuracy is currently low ([accuracy]m). Move to an area with a clearer sky view for a more reliable location check."

---

## Gate 3 — Required Items Gate

### Rule

The database must verify that the driver has an active checklist for the assigned truck AND all required tied-down items are confirmed as available.

### Required Items Verification

The system checks the following items against existing shipment, equipment, and driver data:

| Item | Verification | Source |
|---|---|---|
| Active checklist | A checklist document exists and is assigned to this driver + truck for today | Driver assignment / equipment session |
| Hazmat manifest | If shipment has `commodity.hazmat: true`, hazmat manifest must be confirmed | Shipment commodity data |
| Fire extinguisher | Truck equipment manifest confirms presence | Truck equipment manifest |
| Warning triangles/flares | Truck equipment manifest confirms presence | Truck equipment manifest |
| Spare fuses | Truck equipment manifest confirms presence | Truck equipment manifest |
| Load securement devices | Required only if trailer is open/flatbed or cargo requires tiedowns | Trailer type + freight commodity |
| Reflective vest | Driver profile confirms availability | Driver profile |

### Data Sources

All verification sources are existing data within the Driver app architecture. No new collections are created. The checklist is a **logical aggregation** — it reads existing truck profile, trailer profile, driver profile, shipment commodity, and equipment session data.

### Failure Message

> "Pre-trip inspection cannot start because required items are not confirmed. Missing: [list of missing items]. Please ensure all required equipment and documents are available before starting your inspection."

### Partial Failure

If only non-critical items are missing (e.g., spare fuses not confirmed but all other items are present), the gate may allow launch with a warning. The threshold for critical vs. non-critical is defined by operations policy:

- **Critical** (blocks launch): Missing hazmat manifest when hazmat load, missing fire extinguisher, missing reflective vest.
- **Non-critical** (warns but allows): Missing spare fuses, missing load securement devices for non-flatbed trailers.

---

## Gate Evaluation Order

Gates are evaluated in this order, short-circuiting on first failure:

1. **Time Gate** — fastest check, no GPS or network needed.
2. **Geofence Gate** — may require GPS warm-up.
3. **Required Items Gate** — may require remote data if not cached.

This ordering minimizes unnecessary GPS activation and network requests when the time gate alone would block launch.

## All Gates Passed

When all three gates pass:

1. A new pre-trip status log is created with status `pending`.
2. The dedupe engine (see `dedupe-engine.md`) checks for existing logs before creating.
3. The driver is navigated to the pre-trip inspection flow.

## Gate Status Persistence

Gate evaluation results are cached locally so the driver does not need to re-verify all gates if they briefly leave and return to the pre-trip screen within a short period (5 minutes). After 5 minutes, all gates are re-evaluated.

---

## Offline Behavior

- **Time Gate**: Always evaluable offline (device time).
- **Geofence Gate**: Evaluable offline if GPS is available. Geofence polygon data must be cached from the last successful sync.
- **Required Items Gate**: Requires cached equipment/shipment data. If required data is not available offline and cannot be fetched, the gate is blocked with "Unable to verify required items while offline. Please reconnect and try again."

## Integration with Equipment Sessions

The pre-trip launch criteria integrate with the Equipment Sessions package:

- The equipment session must be `active` before the pre-trip can launch.
- The truck and trailer confirmed in the equipment session are the truck and trailer used for the pre-trip inspection.
- If the equipment session is `blocked`, `selecting_equipment`, or `verification_required`, the pre-trip cannot launch regardless of gate status.
