# Driver Experience UI Specs

## Design principles

- Field-first: critical states are visible at a glance in motion, sunlight, and weak signal.
- No ambiguity: every upload, message, and POD artifact has a clear status.
- No workflow disruption: banners and badges are informative, not blocking unless a permission or required evidence is missing.
- Emergency hierarchy: red communicates active emergency; blue/cyan communicates new information or synced operational state.

## Messaging polish

### Conversation list row
- **Left icon:** Scope icon inside tinted square.
- **Title:** Conversation title, max 1 line.
- **Badge:** Scope label: Emergency Ops, HQ Support, Dealer, Fleet Ops, Roadside.
- **Preview:** Last message or `No messages yet.`
- **Status chips:**
  - Emergency: `Active SOS • {last6}` when linked to active SOS.
  - Shipment: `Shipment • {shipmentId}` when linked.
  - Critical unread: `Emergency response` / `SOS escalation`.
- **Unread badge:**
  - Emergency/SOS: critical tone.
  - Dispatch attention: yellow tone.
  - Normal unread: blue tone.

### Conversation screen
- **Header:** title, live/sync state, scope badge, linked shipment chip.
- **Composer:** attachment button, multiline input, send button.
- **Message states:**
  - Pending: subdued blue bubble, clock icon, `SENDING…`.
  - Failed: red outline, alert icon, `FAILED • TAP TO RETRY`.
  - Synced: check-check icon, `SYNCED` on latest outbound message.
- **Emergency conversation copy:**
  - Title: `Emergency Ops`.
  - Subtitle: `Live Emergency Operations`.
  - Placeholder: `Message Emergency Ops…`.

### Quick replies
Display as horizontally scrollable chips above the composer when context exists.

Examples:
- `On my way`
- `Arrived at pickup`
- `Running late`
- `Need gate code`
- `POD submitted`
- `Damage found`
- `Need Emergency Ops`

## Robust document preview and annotation

### Document list row
- **Icon:** Document type.
- **Primary text:** Type/name.
- **Secondary text:** Saved/upload status or required action.
- **Status pill:** Needed, Pending, Active, Approved, Expired, Optional.
- **Chevron:** Opens detail/preview.

### Document preview shell
- **Header:** Back action, document title, status pill.
- **Preview area:**
  - Image/PDF preview when supported.
  - Safe fallback for unsupported file type: file icon, file name, type, size, upload state.
- **Evidence bar:** uploaded/syncing/pending/failed.
- **Actions:** Replace file, Add note, Add marker, Save annotation.
- **Immutable source rule:** preview never edits the original upload.

### Annotation tools
- **Note:** short text attached to document or coordinate.
- **Highlight:** rectangle metadata with page/index/coordinates.
- **Required action marker:** flags missing signature, unreadable photo, expired credential, wrong vehicle.
- **Rejection reason:** controlled labels plus optional note.

Suggested metadata shape:

```json
{
  "annotationId": "ann_123",
  "documentId": "doc_456",
  "type": "note|highlight|required_action|rejection_reason",
  "page": 1,
  "rect": { "x": 0.12, "y": 0.34, "width": 0.28, "height": 0.08 },
  "label": "Missing signature",
  "note": "Customer signature is cut off.",
  "createdBy": "driverId",
  "createdAt": "serverTimestamp",
  "syncStatus": "pending|syncing|synced|failed"
}
```

## Practical Driver Settings

### Settings groups

#### Notifications
- Emergency Ops updates: always on in app; OS notification permission can still be unavailable.
- Dispatch messages.
- Shipment reminders.
- Document expiration reminders.
- Quiet hours for non-emergency notifications.

#### Appearance
- System theme.
- Dark.
- Light.
- High contrast.

#### Navigation
- Preferred app: Apple Maps, Google Maps, system default.
- Avoid tolls when supported.
- Avoid highways when supported.
- Units: miles, kilometers.
- Truck-safe reminder: warning copy before handing off to external navigation.

#### Data and Sync
- Show sync status.
- Retry failed uploads.
- Wi-Fi preferred upload warning for large files.
- Clear local completed cache after safe retention window.

## Simplified driver flows

### Pickup
1. Navigate to pickup.
2. Arrive/check in.
3. Capture pickup photos.
4. Confirm VIN/BOL if required.
5. Start route.

### Delivery
1. Navigate to destination.
2. Arrive/check in.
3. Capture delivery photos.
4. Capture signature.
5. Review POD package.
6. Submit delivery.

### SOS return flow
1. SOS active indicator remains visible.
2. Emergency Ops response banner appears for new updates.
3. Driver taps Message Emergency Ops.
4. Correct emergency conversation opens.
5. Driver acknowledges update without resolving incident.

### Document upload
1. Select document type.
2. Fill required metadata.
3. Upload/replace file.
4. Preview file or safe fallback.
5. Add annotation if needed.
6. Save; sync state remains visible.
