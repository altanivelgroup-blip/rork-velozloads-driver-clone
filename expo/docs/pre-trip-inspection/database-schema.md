# Pre-Trip Inspection — Database Schema

## Equipment Profiles

### Truck Profile Extension

The existing `TruckProfile` type in `expo/types/domain.ts` carries operational fields (year, make, model, mileage, fuelType, mpgEstimate). For DOT-compliant pre-trip inspections, the following fields must be available on every truck record:

| Field | Type | Required | Description |
|---|---|---|---|
| `vin` | `string` (17 chars) | Yes | Vehicle Identification Number — canonical truck identity for inspection records |
| `plate` | `string` | Yes | License plate number — visible identifier on the truck |
| `plateState` | `string` (2 chars) | Yes | Issuing state/province for the license plate |
| `dotNumber` | `string` | No | USDOT number if displayed on the truck |
| `carrierName` | `string` | No | Motor carrier name for cross-reference |

**Recommended full truck profile shape:**

```json
{
  "id": "truck_42",
  "vin": "1FUJGLDR8CSBS1234",
  "plate": "XMC 8821",
  "plateState": "IL",
  "dotNumber": "1234567",
  "carrierName": "Veloz Logistics LLC",
  "year": 2022,
  "make": "Freightliner",
  "model": "Cascadia",
  "mileage": 287000,
  "fuelType": "Diesel",
  "mpgEstimate": 7.2
}
```

### Trailer Profile Extension

The existing `TrailerProfile` type carries operational fields (year, make, model, trailerType, gvwr, trailerLengthFeet). For pre-trip inspections, the following fields must be available:

| Field | Type | Required | Description |
|---|---|---|---|
| `vin` | `string` (17 chars) | Yes | Vehicle Identification Number — canonical trailer identity for deduplication and inspection |
| `plate` | `string` | Yes | License plate number — visible identifier on the trailer |
| `plateState` | `string` (2 chars) | Yes | Issuing state/province for the license plate |
| `trailerNumber` | `string` | No | Fleet-assigned trailer number |

**Recommended full trailer profile shape:**

```json
{
  "id": "trailer_17",
  "vin": "1JJV532W17L098765",
  "plate": "PT 44291",
  "plateState": "IL",
  "trailerNumber": "VTL-017",
  "year": 2020,
  "make": "Wabash",
  "model": "DuraPlate",
  "trailerType": "Enclosed",
  "gvwr": 68000,
  "trailerLengthFeet": 53
}
```

### Identity Rules

- **VIN is the canonical identity** for deduplication, inspection logs, and cross-reference. No two equipment records should share the same VIN.
- **VIN + plate + plateState** together form the human-visible identity. This triplet should be consistent within a single equipment record.
- **Equipment ID** (e.g., `truck_42`, `trailer_17`) remains the internal foreign key used by sessions, loads, shipments, and assignments. The VIN does not replace the internal ID — it adds a DOT-grade external identity layer.
- If a driver scans a VIN, the system must resolve it to the internal equipment ID. If no match exists, the equipment is unrecognized and the inspection cannot proceed.

---

## Daily Status Logs (DOT Compliance Tracking)

### Purpose

Each daily pre-trip inspection produces exactly one status log per driver + truck + trailer + date combination. This log satisfies DOT 49 CFR 396.11 driver vehicle inspection report requirements.

### Status Log Table

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | Yes | Unique log ID, e.g. `pre_trip_driver123_2026-06-30_truck_42` |
| `driverId` | `string` | Yes | Authenticated driver performing the inspection |
| `truckId` | `string` | Yes | Truck being inspected |
| `truckVin` | `string` | Yes | VIN at time of inspection (immutable snapshot) |
| `trailerId` | `string` | Yes | Trailer being inspected |
| `trailerVin` | `string` | Yes | VIN at time of inspection (immutable snapshot) |
| `inspectionDate` | `string` (ISO date) | Yes | Calendar date of inspection, e.g. `2026-06-30` |
| `shiftStartIso` | `string` (ISO-8601) | Yes | Driver's scheduled shift start timestamp |
| `status` | `enum` | Yes | `pending`, `in_progress`, `complete` |
| `startedAt` | `string` (ISO-8601) | No | When inspection was started |
| `completedAt` | `string` (ISO-8601) | No | When inspection was completed |
| `checklistId` | `string` | No | Reference to the active checklist used |
| `requiredItemsConfirmed` | `boolean` | No | Whether all required tied-down items were verified |
| `geofenceVerifiedAt` | `string` (ISO-8601) | No | When the geofence gate was satisfied |
| `terminalDepot` | `string` | No | Terminal/depot name where inspection occurred |
| `sync` | `object` | Yes | Sync status (pending, syncing, failed, synced) |
| `createdAt` | `string` (ISO-8601) | Yes | Record creation timestamp |
| `updatedAt` | `string` (ISO-8601) | Yes | Last modification timestamp |

### Status States

- **`pending`** — Inspection log created but not yet started. The driver has met launch criteria but has not begun the walk-around.
- **`in_progress`** — Driver is actively performing the pre-trip inspection. Checklist items are being evaluated.
- **`complete`** — Inspection finished. All required items assessed. Log is ready for DOT review.

### State Transitions

```text
pending → in_progress (driver begins inspection)
pending → (deleted if launch criteria invalidated before start)
in_progress → complete (driver finishes all required items)
in_progress → pending (driver backs out before completing — unusual but allowed)
complete → (terminal state, no further transitions)
```

### Deduplication by Status Log

Only one status log may exist per driver + date + truck + trailer combination. The dedupe engine enforces this by checking for any existing log (any status) before creating a new one.

### Audit Snapshot Rule

When a status log is created, the VIN, plate, and equipment identifiers are frozen as an immutable snapshot. If the equipment record's VIN or plate is later corrected, existing inspection logs are not retroactively altered — they preserve the truth as it was at inspection time.

---

## Required Tied-Down Items

For the Required Items gate (see `launch-criteria.md`), the database must be able to verify the driver has an active checklist with all required tied-down items. This references existing shipment and equipment data rather than a new collection.

| Item Category | Verification Source | Required When |
|---|---|---|
| Hazmat manifest | Shipment commodity `hazmat: true` | Load carries hazardous materials |
| Fire extinguisher | Truck equipment manifest | Always required |
| Warning triangles / flares | Truck equipment manifest | Always required |
| Spare fuses | Truck equipment manifest | Always required |
| Load securement devices | Trailer equipment + freight commodity | Open/flatbed trailer or specific cargo types |
| Reflective vest | Driver profile | Always required (DOT) |

These items are verified against the existing driver/shipment/equipment data — no new Firestore collection is created. The checklist is a logical aggregation of existing state.

---

## Relationship Diagram

```text
Driver (existing auth)
  │
  ├── Equipment Session (equipment-sessions package)
  │     ├── truckId ──────────────► Truck Profile (this package: +VIN/+plate)
  │     └── trailerId ────────────► Trailer Profile (this package: +VIN/+plate)
  │
  ├── Shipment / Load (existing)
  │     └── commodity.hazmat ─────► Required Items Gate
  │
  └── Pre-Trip Status Log (this package)
        ├── truckId, truckVin ────► Truck Profile
        ├── trailerId, trailerVin ► Trailer Profile
        ├── checklistId ──────────► Logical checklist (aggregated)
        └── geofenceVerifiedAt ───► Geofence Gate
```
