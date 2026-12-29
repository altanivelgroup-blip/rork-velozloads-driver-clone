# Driver Equipment Sessions Security & Privacy Notes

## Principles

- Store the minimum information needed to prove the driver’s session state and equipment assignment.
- Preserve auditability without collecting unnecessary sensitive data.
- Use the existing authentication, sync, and permission architecture.
- Never introduce secrets, tokens, or credentials into client-visible session records.

## Driver Identity

Session records should reference the authenticated driver ID and safe display label only.

Do not store:
- Passwords or auth tokens.
- Government ID images.
- Full personal profile snapshots.
- Private notes unrelated to the session.

## Equipment Assignment Data

Session records may reference:
- Truck ID and safe display label.
- Trailer ID and safe display label.
- Assignment source category.
- Confirmation timestamps.
- Previous/new equipment IDs for switch events.

Avoid storing unnecessary equipment metadata if it already exists elsewhere in the app architecture.

## Location Privacy

Location may be useful for operational verification, but this planning package does not require new location capture.

If future implementation captures location for session events:
- Follow existing permission guardrails.
- Use coarse or policy-approved precision where possible.
- Clearly explain why location improves Dispatch/HQ visibility.
- Avoid storing raw continuous tracking data on session events unless already part of existing Driver app behavior.

## Offline and Local Storage

Local-first session data should be protected as operational data:
- Persist only required event fields.
- Avoid sensitive free-text fields unless necessary.
- Clear completed local queue items after successful sync according to existing retention policy.
- Preserve failed/pending items until the driver or support can recover them.

## Observability Privacy

Telemetry should include:
- Event name.
- Session state.
- Sync status.
- Error category.
- Equipment presence booleans.
- Retry counts.

Telemetry should not include:
- Driver private notes.
- Exact raw GPS coordinates unless explicitly required and approved.
- Message bodies.
- Document contents.
- Signature/photo data.
- Secrets, tokens, or full authentication identifiers.

## Dispatch/HQ Visibility

Dispatch/HQ should be able to see operationally relevant session status:
- Driver session active/blocked/completed.
- Truck/trailer assignment presence.
- Blocked reason category.
- Pending sync state if known.
- Equipment switch audit trail.

Dispatch/HQ should not receive fabricated server state for offline-only events. Pending local state should be represented honestly as pending sync when surfaced.

## Permission Handling

Use existing permission management patterns:
- Location: warn if disabled/downgraded when operational context is impacted.
- Notifications: warn that dispatch/session updates may be missed.
- Camera: do not block base equipment session unless future QR/pre-trip/POD action requires camera.

## Abuse and Misuse Cases

### Duplicate starts
Mitigation: deterministic duplicate guard for existing active/paused/verification session state.

### Assignment mismatch
Mitigation: preserve local driver-confirmed selection and remote assignment conflict context; do not silently overwrite.

### Offline manipulation
Mitigation: keep device timestamps and server sync timestamps separate, and make conflicts observable.

### Unauthorized visibility
Mitigation: session documents/events should be scoped through existing driver/company/team authorization rules.

## Retention Guidance

- Active and recent completed sessions should remain available for operations.
- Local pending events should remain until synced or explicitly recovered.
- Long-term retention should follow company compliance policy.
- Avoid retaining redundant local copies after confirmed sync unless required for offline history.
