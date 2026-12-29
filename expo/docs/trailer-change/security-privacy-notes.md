# Trailer Change Workflow — Security & Privacy Notes

## Principles

- Store the minimum information needed for a secure, auditable trailer swap.
- Hard-block security risks; soft-warn data discrepancies.
- Use the existing authentication, sync, permission, and notification architecture.
- Never introduce secrets, tokens, or credentials into swap event records.
- All security-critical decisions (hard mismatch detection, escalation) must have a durable audit trail.

## Driver Identity

Swap events should reference the authenticated driver ID and safe display label only.

Do not store in swap records:
- Passwords or auth tokens.
- Government ID images.
- Full personal profile snapshots.
- Driver phone number or personal contact information.
- Private notes unrelated to the swap.

The driver's identity is verified through the existing authentication system. Swap workflows inherit the session-level driver identity confirmation from the Equipment Sessions package.

## Equipment Identity (VIN & Plate)

### Storage

VINs and license plates are operational identifiers required for fleet management and DOT compliance. They are treated as sensitive operational data:

- Store VINs and plates in swap events for auditability.
- Do not broadcast VINs or plates to unauthorized viewers.
- Hash VINs in telemetry and analytics events.
- VINs in audit logs should be accessible only to authorized operations, safety, and security personnel.

### Data Minimization

Only store the VINs and plates for the old and new trailers involved in the swap. Do not pull the entire fleet inventory into the swap event.

### Cross-Carrier Exposure

Hard mismatch detection requires checking the scanned VIN's carrier owner against the expected carrier. This check:
- Compares carrier identifiers, not full carrier profiles.
- Does not expose the other carrier's fleet inventory.
- Logs only the mismatch type and the fact of escalation, not the other carrier's sensitive data.

## Swap Location Data

### GPS at Unhook and Hook

- Store the GPS fix at the moment of unhook and hook.
- Store GPS accuracy for audit confidence.
- Do NOT store continuous GPS tracks or the driver's route between unhook and hook.
- GPS coordinates are operational data needed for fleet visibility and asset tracking.

### Location Privacy

- GPS data in swap events is scoped to authorized fleet operations viewers.
- Telemetry events must NOT include raw GPS coordinates — bucket distance and accuracy instead.
- If the driver's location permission is denied, the swap can still proceed with "location_unavailable" — no silent tracking bypass.

## Metadata Mismatch & Reconciliation Data

### Soft Mismatch

Soft mismatches (plate typo, color discrepancy) generate:
- A flag on the asset record: `Pending_Data_Audit`.
- A notification to Fleet Maintenance.
- An audit event noting which fields mismatched.

These records are operational quality data, not security incidents. They do not require the same access controls as hard mismatch escalations.

### Hard Mismatch

Hard mismatches (wrong carrier, Out_of_Service, Stolen) are security-relevant events:

- **Access control**: Hard mismatch events and escalations must be visible only to authorized security and fleet management personnel.
- **Immutability**: Hard mismatch events must not be deletable or editable after creation.
- **Escalation audit trail**: Every escalation action (who was notified, when, via what channel) must be logged.
- **Driver GPS at scan**: Included in the security escalation ONLY — not in routine swap events.
- **Retention**: Hard mismatch events should be retained per company security incident retention policy (minimum 1 year recommended).

## Multi-Party Notifications

### Fleet / Dispatch

- Contains operational data: driver name, trailer IDs, GPS, ETA.
- Delivered through existing in-app notification infrastructure.
- If SMS/Push is configured, the notification body must not include full VINs in plaintext — use trailer plate numbers or fleet-assigned trailer numbers for human-readable identification.

### HQ / Operations ERP (TMS Webhook)

- Contains structured swap data for TMS integration.
- Must be delivered over HTTPS with authentication.
- Webhook payload should include swap event ID for idempotency.
- TMS integration point only — actual webhook implementation is external to this package.

### Shipper / Customer

- Sent only when the trailer contains dedicated customer freight.
- Message is intentionally low-detail: trailer ID update, no delay expected.
- Must NOT include: driver name, GPS coordinates, old trailer VIN, swap timestamp details.
- Must respect customer communication preferences and opt-out settings.

## Offline and Local Storage

Local-first swap data should be protected as operational data:

- Persist swap events locally via the Reliability & Sync Engine's AsyncStorage queue.
- Each swap event is individually durable — crash during one step does not lose completed steps.
- Clear completed local swap events after confirmed sync according to existing retention policy.
- Preserve failed/pending items until the driver or support can recover them.
- Do not store raw mismatch comparison data (full equipment profiles from other carriers) in local storage.

## Permission Handling

Use existing permission management patterns (`expo/services/permissionManager.ts`):

| Permission | Required For | Behavior If Denied |
|---|---|---|
| Location | GPS capture at unhook/hook | Swap proceeds; GPS fields set to "location_unavailable". Driver sees warning. |
| Camera | QR/barcode scanning of new trailer VIN | Fall back to manual VIN entry. No block. |
| Notifications | Swap confirmation to driver | In-app confirmation still works. Push notification delivery skipped silently. |

## Abuse and Misuse Cases

### Unauthorized trailer swap
**Risk**: Driver swaps to a trailer not assigned to them, circumventing dispatch.
**Mitigation**: Hard mismatch check validates carrier ownership. Unrecognized VINs are blocked. Every swap creates an auditable event visible to dispatch.

### VIN spoofing / label tampering
**Risk**: A stolen or out-of-service trailer has its VIN label replaced with a valid one.
**Mitigation**: Hard mismatch checks the VIN against the full equipment record including status flags. Future QR cryptographic verification can add an additional layer. Current mitigation: the Out_of_Service and Stolen status flags are server-authoritative.

### Offline swap of wrong trailer
**Risk**: Driver swaps to a hard-mismatch trailer while offline, and the mismatch is only detected on sync when the driver is already on the road.
**Mitigation**: Offline swaps proceed with a warning. On sync, if a hard mismatch is detected post-hoc, the swap is flagged for review and Fleet Operations is notified. The swap is NOT retroactively undone (safety: driver is already hauling). A corrective action task is created. This is an accepted risk of offline-first architecture.

### Swap event tampering
**Risk**: Driver or third party modifies local swap event data before sync.
**Mitigation**: Device timestamps and server sync timestamps are stored separately. The server is authoritative for mismatch checks and status transitions. Conflicts between local and server state are surfaced, not silently merged.

### Notification spoofing
**Risk**: Unauthorized party sends fake swap notifications to shippers.
**Mitigation**: Shipper notifications are generated server-side after swap event verification, not from the client. The client never directly sends shipper emails.

### Duplicate swap events
**Risk**: Same swap event synced twice.
**Mitigation**: Swap event IDs are unique and idempotent. The server deduplicates by swap event ID. The manifest audit trail checks for duplicate entries before appending.

## DOT Compliance Notes

### 49 CFR 396 — Inspection, Repair, and Maintenance

Trailer swaps intersect with DOT compliance in the following ways:

- **Pre-trip inspection**: After a trailer swap, the new trailer must have a valid pre-trip inspection. The swap event should trigger a reminder to the driver if no inspection exists for the new trailer on the current date.
- **Equipment identity**: The swap event's immutable VIN snapshot supports DOT equipment tracking requirements.
- **Out_of_Service enforcement**: Hard-blocking Out_of_Service trailers directly supports DOT compliance by preventing non-roadworthy equipment from being put into service.

### Retention

- Swap events should be retained according to company compliance policy (minimum 6 months recommended for operational records).
- Hard mismatch security incidents should be retained per security incident policy (minimum 1 year).
- Manifest audit trail entries are part of the trip record and follow trip retention policy.

## Data Export for Compliance Review

Swap data must be exportable for fleet audits and DOT review:

- Driver name and ID.
- Old trailer VIN and plate.
- New trailer VIN and plate.
- Swap timestamps (initiated, unhook, hook, completed).
- Swap GPS locations.
- Mismatch detection results.
- Block/escalation status.

The export should not include:
- Raw GPS tracks (only point locations at unhook/hook).
- Notification delivery details beyond sent/not-sent.
- Internal system identifiers irrelevant to the swap.
- Telemetry and analytics metadata.
