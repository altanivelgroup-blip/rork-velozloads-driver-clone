# Driver Experience Security and Privacy Notes

## Data minimization

- Store only driver settings required to improve the field workflow.
- Do not store sensitive message text in observability events.
- Do not include document images, POD photos, signatures, or exact GPS coordinates in telemetry payloads.
- Annotation telemetry should include counts/types only, not note bodies.

## Messaging privacy

- Preserve existing conversation security model and Firestore access rules.
- Emergency Ops, HQ, Dealer, Fleet, Roadside, and shipment conversations must remain scoped by the existing conversation document and participants.
- Do not duplicate message content into analytics.
- Failed outbound messages should remain local until sent or explicitly discarded.

## Document privacy

- Original uploaded documents must remain immutable.
- Annotations should be stored as separate metadata records linked to document IDs.
- Avoid rendering full document URLs in logs.
- Avoid logging driver license numbers, EIN/tax values, VINs, policy numbers, addresses, signatures, or POD images.

## Settings privacy

- Theme/map/notification preferences are low sensitivity but still tied to driver identity.
- Quiet hours can reveal working patterns; store only as needed and avoid analytics detail.
- Notification category state should not be treated as consent for OS-level push if permission is denied.

## Location and POD

- Exact coordinates are operational evidence and should only be written through existing shipment/evidence flows.
- Telemetry events may include `hasLocation: true/false`, `accuracyBucket`, or `permissionState`, but not raw coordinates.
- If location permission is downgraded mid-session, warn the driver without exposing sensitive reason data in logs.

## SOS safety

- SOS/emergency alerts should not be fully disabled from in-app settings.
- Acknowledging an alert is not the same as resolving an incident.
- Emergency Ops messaging must continue to use the existing emergency conversation ID and scope.

## Logging rules

Allowed:
- Event names.
- Shipment/message/document IDs if already non-sensitive operational IDs.
- Sync states and error categories.
- Counts and durations.

Not allowed:
- Message bodies.
- Document contents.
- Signature images or SVG path data.
- Raw GPS coordinates.
- Access tokens, API keys, Firebase secrets.
- Full driver PII.

## Retention

- Completed local sync artifacts should be cleared after confirmed upload and safe retention window.
- Failed local artifacts should remain until retry, replacement, or explicit driver/support action.
- Annotation audit metadata should retain createdBy/createdAt/updatedAt for operational traceability.
