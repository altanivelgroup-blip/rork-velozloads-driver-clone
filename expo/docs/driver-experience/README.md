# Veloz Driver — Driver Experience Package

## Purpose

This package defines the production driver-experience upgrades for Veloz Driver: polished operational messaging, robust document preview and annotation, practical driver settings, and simplified field flows. It is designed to layer onto the existing Driver app architecture without replacing shipment, SOS, messaging, evidence, or sync systems.

## Deliverable Tree

```text
expo/docs/driver-experience/
├── README.md
├── acceptance-criteria.md
├── prioritized-backlog.md
├── ui-specs.md
├── message-templates.md
├── observability-schema.json
├── security-privacy-notes.md
└── e2e/
    └── driver-experience.feature
```

## Scope

### Messaging polish
- Keep Emergency Ops conversations prioritized above shipment and normal operational threads.
- Add clearer message states: pending, sending, failed, retry, synced, attachment uploaded.
- Standardize templates for dispatch, pickup, delivery, delay, damage, POD, and SOS updates.
- Preserve existing conversation IDs, realtime subscriptions, read receipts, and message sending.

### Document preview and annotation
- Add a driver-friendly document preview pattern for uploaded compliance files, POD photos, BOLs, IDs, and inspection documents.
- Support lightweight annotations: highlight, note, required-action marker, signature marker, and rejection reason.
- Store annotation metadata separately from original files so source documents remain immutable.
- Use existing upload and sync infrastructure for photos/files.

### Practical driver settings
- Notifications: dispatch updates, SOS updates, shipment reminders, document reminders, quiet hours.
- Theme: system, dark, light/high-contrast.
- Map preferences: preferred navigation app, avoid tolls, avoid highways, truck-safe route reminder, units.
- Keep settings practical and field-focused; avoid complex admin controls in the Driver app.

### Simplified flows
- Reduce repeated choices in pickup, delivery, POD, and document upload flows.
- Show the next best action from shipment state.
- Keep emergency and shipment-critical actions obvious and never buried behind settings.

## Non-goals

- No new backend system.
- No Firestore collection renames.
- No messaging architecture rewrite.
- No SOS workflow redesign.
- No demo data.
- No fake document-processing results.
