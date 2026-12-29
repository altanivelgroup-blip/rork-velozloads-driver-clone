# Driver Experience Prioritized Backlog

## P0 — Production confidence and no-confusion states

### 1. Per-message and per-attachment delivery state
- **Problem:** Drivers need instant confidence that messages/photos actually sent.
- **Build:** Standard chips for Sending, Pending, Failed, Retry, Synced.
- **Acceptance:** Every outbound message and attachment has a visible state until synced.
- **Dependencies:** Existing conversation screen, sync queue, operational upload service.

### 2. Document preview fallback shell
- **Problem:** Uploaded documents currently behave like records/forms, not reviewable artifacts.
- **Build:** Preview surface with safe unsupported-file fallback, metadata, status, upload state, and actions.
- **Acceptance:** Driver can open a document and understand whether the file exists, is pending upload, or needs replacement.
- **Dependencies:** Existing document wallet and upload service.

### 3. POD review checkpoint
- **Problem:** Drivers should verify POD photo/signature/status before final submit.
- **Build:** Review card showing delivery photo(s), signature, location capture state, timestamp, sync state.
- **Acceptance:** Driver sees all required POD evidence and upload state before completion.
- **Dependencies:** Evidence provider, SignaturePad, sync queue.

### 4. Emergency-safe notification hierarchy
- **Problem:** Emergency updates must never feel like ordinary messages.
- **Build:** Emergency-specific unread badge color/tone, persistent message priority, non-blocking banner.
- **Acceptance:** Emergency messages appear first and retain distinct unread styling.
- **Dependencies:** Existing readState and Emergency Ops conversation.

## P1 — Field speed and personalization

### 5. Driver Settings surface
- **Build:** Practical settings grouped into Notifications, Appearance, Navigation, Data/Sync.
- **Acceptance:** Settings are persisted locally and do not alter shipment/SOS architecture.
- **Notes:** SOS/emergency alerts cannot be disabled from in-app settings.

### 6. Map preference integration
- **Build:** Preferred navigation app + route preference toggles.
- **Acceptance:** Route launch uses preference where platform supports it; otherwise shows graceful fallback.
- **Dependencies:** Existing driverNavigation provider.

### 7. Message quick replies
- **Build:** Context-aware quick replies for pickup, delay, delivery, damage, documents, and SOS.
- **Acceptance:** Driver can send common status responses in one tap without losing ability to type custom messages.

### 8. Document annotations metadata
- **Build:** Notes, highlight rectangles, required-action markers, and rejection reason metadata.
- **Acceptance:** Annotations sync separately and never mutate original uploads.

## P2 — Quality and observability

### 9. Driver Experience telemetry
- **Build:** Structured events for message send state, preview open, annotation save, settings change, POD review, failed upload retry.
- **Acceptance:** Events exclude PII and can be aggregated for funnel/reliability monitoring.

### 10. Flow simplification audit
- **Build:** Measure taps/time-to-complete for pickup, delivery, POD, SOS message return, document upload.
- **Acceptance:** P0 flows have a documented target and baseline.

### 11. Accessibility polish pass
- **Build:** Labels, hit targets, Dynamic Type checks, contrast checks, screen reader ordering.
- **Acceptance:** All primary driver actions have accessible labels and 44px+ touch targets.

## P3 — Later enhancements

### 12. Smart document reminders
- Reminder cards for expiring credentials or missing required files.

### 13. Attachment compression preferences
- Let drivers choose quality/data usage profile while preserving evidence clarity.

### 14. Driver onboarding tips
- Lightweight tooltips explaining Sync, Emergency Ops, POD, and document wallet behavior.
