# Driver Equipment Sessions UI Specs

## Design Intent

Equipment Sessions should feel like a natural extension of the existing Driver app: operational, compact, clear under pressure, and aligned with existing sync/permission patterns. This package defines UI behavior and copy only; it does not implement screens or modify production UI.

## Placement Guidance

Use existing Driver app surfaces when implemented later:
- Dashboard/session summary area for current session status.
- Existing shipment or driver action areas for Start Session / End Session entry points.
- Existing sync indicators for local-first session events.
- Existing permission guardrail patterns for Location, Camera, and Notifications warnings.

Do not create a standalone Equipment Sessions screen as part of this package.

## Status Indicator Spec

### Compact session status chip

Purpose: Let the driver know whether their work session is ready, active, blocked, or syncing.

Recommended states:
- `not_started`: Neutral chip, label “Session not started”.
- `selecting_equipment`: Neutral/blue chip, label “Confirm equipment”.
- `verification_required`: Amber chip, label “Verification required”.
- `active`: Green/blue success chip, label “Session active”.
- `paused`: Amber chip, label “Session paused”.
- `completed`: Neutral success chip, label “Session completed”.
- `blocked`: Red/amber warning chip, label “Session blocked”.

### Sync overlay label

When a session event is local-only or syncing, show a small secondary status:
- Pending: “Saved on this device · Pending sync”
- Syncing: “Syncing session…”
- Failed: “Session sync failed · Retry”
- Synced: “Synced”

Use the existing Reliability & Sync Engine status language. Do not invent separate upload states.

## Start Session Interaction Spec

### Happy path
1. Driver taps the existing Start Session entry point.
2. App confirms driver identity from the authenticated driver profile.
3. App displays assigned truck and trailer confirmation if required.
4. Driver confirms equipment availability.
5. App saves the start intent locally first.
6. App shows `active` with pending/syncing/synced status as appropriate.

### Missing truck assignment
- Show a blocked state close to the action area.
- Copy: “Truck assignment required before starting your session.”
- Action: “Contact Dispatch” or existing messaging path if available.
- Do not create an active session.

### Missing trailer assignment
- If trailer is required: show blocked state.
- Copy: “Trailer assignment required for this work session.”
- If trailer is not required: show “No trailer required” and allow the session to proceed.

## End Session Interaction Spec

### Happy path
1. Driver taps End Session from the existing session/status area.
2. App asks for confirmation to avoid accidental end.
3. App saves end intent locally first.
4. App shows `completed` with pending/syncing/synced status.

### Guardrails
- Do not allow ending an already completed session twice.
- If sync fails, keep the completed intent visible locally and retry through existing sync behavior.

## Equipment Switch Interaction Spec

### Trailer switch
- Show current trailer and new trailer.
- Require confirmation.
- Optional reason capture when policy requires it.
- Show pending/syncing/synced status after local-first save.
- Do not create a second active session.

### Truck switch
- Require stronger confirmation than trailer switch.
- Move to `verification_required` if equipment availability must be reconfirmed.
- Preserve previous and new truck IDs in audit data.

## Permission Guardrail Spec

### Location permission downgraded
- Non-blocking warning unless operational policy requires blocking.
- Copy: “Location accuracy is reduced. Session timing will still be saved, but Dispatch may have less context.”
- Action: “Open Settings” when supported.

### Notifications denied
- Non-blocking warning.
- Copy: “Notifications are off. You may miss Dispatch updates about this session.”

### Camera denied
- Do not block base session start unless a future pre-trip/POD action specifically requires camera.
- For later camera-required workflows, use the existing Permission Required overlay pattern.

## Accessibility Requirements

- Every status chip must have readable text, not color-only meaning.
- Touch targets for Start, End, Retry, and Contact Dispatch must be at least 44x44.
- Sync state should be announced to screen readers when it changes.
- Blocked states must explain the reason in plain language.

## Copy Bank

- “Session active”
- “Confirm equipment”
- “Verification required”
- “Session blocked”
- “Truck assignment required before starting your session.”
- “Trailer assignment required for this work session.”
- “No trailer required for this session.”
- “Saved on this device · Pending sync”
- “Syncing session…”
- “Session sync failed · Retry”
- “Session completed”
