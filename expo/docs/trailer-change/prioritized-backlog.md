# Trailer Change Workflow — Prioritized Backlog

## Priority Tiers

- **P0** — Production must-have: safety, data integrity, or DOT compliance blocker. Cannot ship without.
- **P1** — Production should-have: core workflow completeness, dispatch visibility, offline resilience.
- **P2** — Production nice-to-have: polish, edge-case hardening, observability enhancements.
- **P3** — Future: desirable but not blocking any release.

---

## P0 — Ship Blocker

| # | Task | Effort | Depends On |
|---|------|--------|------------|
| P0-1 | VIN resolution service (scan/entry → equipment record lookup) | 2d | Existing equipment profiles with VIN fields |
| P0-2 | Metadata mismatch engine — hard mismatch (wrong carrier, Out_of_Service, Stolen) | 2d | VIN resolution, equipment status fields |
| P0-3 | Hard-block UX for security-risk trailers (red critical alert, blocked hook) | 1d | Mismatch engine |
| P0-4 | Swap state machine — idle → swap_initiated → unhook → hook → completed/blocked | 3d | Equipment sessions state model |
| P0-5 | Unhook event capture (GPS, timestamp, drop status) with local-first persistence | 2d | Sync queue, location tracking |
| P0-6 | Hook event capture (GPS, timestamp, connection status) with local-first persistence | 1.5d | Sync queue, location tracking |
| P0-7 | Database state transition logic — driver assignment, old trailer, new trailer, manifest | 3d | Firestore data shapes, domain types |
| P0-8 | Manifest audit trail append (JSON swap history) | 1d | Database transitions |
| P0-9 | Swap completion validation gate — unhook + hook both confirmed before transition | 1d | State machine |
| P0-10 | Fleet/Dispatch high-priority notification trigger | 1.5d | Existing messaging infrastructure |
| P0-11 | HQ Security escalation for hard mismatch | 1d | Mismatch engine, Fleet notification |

## P1 — Core Workflow Completeness

| # | Task | Effort | Depends On |
|---|------|--------|------------|
| P1-1 | Metadata mismatch engine — soft mismatch (plate/color discrepancy → allow + flag) | 1.5d | VIN resolution, equipment records |
| P1-2 | Pending_Data_Audit flag on trailer assets | 0.5d | Soft mismatch engine |
| P1-3 | Fleet Maintenance notification for soft mismatch | 1d | Existing notification patterns |
| P1-4 | HQ/Operations ERP webhook payload (TMS integration point) | 2d | Swap event data, webhook infrastructure |
| P1-5 | Shipper/Customer notification for freight-carrying trailers | 1d | Shipment/load data, customer preferences |
| P1-6 | Offline swap execution with full local state machine | 2d | Sync queue, local state persistence |
| P1-7 | Deferred mismatch check for offline swaps (check on sync, flag don't undo) | 1d | Offline swap, mismatch engine |
| P1-8 | Swap event sync ordering guarantee (unhook before hook) | 1d | Sync queue ordering |
| P1-9 | Multiple-swap-per-session support | 1d | State machine reset logic |
| P1-10 | Abandoned swap recovery (save partial state, allow resume/abandon) | 1d | State machine |
| P1-11 | "GPS unavailable" graceful fallback on swap events | 0.5d | Location permission manager |
| P1-12 | Swap to same trailer guard (block + clear message) | 0.5d | VIN resolution |
| P1-13 | Missing active session guard for swap initiation | 0.5d | Equipment sessions state |

## P2 — Polish & Hardening

| # | Task | Effort | Depends On |
|---|------|--------|------------|
| P2-1 | Swap event observability telemetry (sync status, mismatch rate, swap frequency) | 1.5d | Observability schema |
| P2-2 | Dispatch dashboard: "Recent Trailer Swaps" widget | 2d | Swap event sync, HQ visibility |
| P2-3 | Automated retry for failed TMS webhook | 1d | Webhook infrastructure |
| P2-4 | Swap ETA recalculation after trailer change | 1.5d | Navigation, GPS tracking |
| P2-5 | Trailer swap confirmation receipt for driver (in-app confirmation with swap summary) | 1d | Swap completion event |
| P2-6 | Cellular → Wi-Fi transition dedup for swap events | 1d | Sync queue dedup key |
| P2-7 | Conflict resolution when dispatch changes trailer assignment while driver swaps offline | 2d | Conflict handling patterns |
| P2-8 | Swap event audit log viewer for compliance/fleet review | 2d | Manifest audit trail |

## P3 — Future

| # | Task | Effort | Depends On |
|---|------|--------|------------|
| P3-1 | Predictive trailer swap suggestions (based on route/dock/load) | 5d | ML/analytics infrastructure |
| P3-2 | Automatic trailer swap detection via BLE/telematics (no driver action) | 8d | Hardware integration |
| P3-3 | Shipper portal: real-time trailer change notifications with map view | 5d | Customer-facing portal |
| P3-4 | Cross-fleet trailer pool visibility ("Available trailers near my location") | 5d | Fleet-wide equipment tracking |
| P3-5 | Scheduled trailer swaps (planned in advance by dispatch, driver confirms) | 4d | Dispatch planning tools |
| P3-6 | Trailer swap compliance reporting for DOT/regulatory audits | 3d | Audit trail, DOT compliance |

## Effort Summary

| Tier | Tasks | Total Estimated Effort |
|------|-------|----------------------|
| P0 | 11 | 19 days |
| P1 | 13 | 14.5 days |
| P2 | 8 | 12.5 days |
| P3 | 6 | 30 days |
| **Total** | **38** | **76 days** |

## Sequencing Recommendation

1. **Week 1-2**: P0-1 through P0-4 (VIN resolution, mismatch engine, swap state machine core)
2. **Week 3**: P0-5 through P0-8 (unhook/hook capture, database transitions, manifest audit)
3. **Week 4**: P0-9 through P0-11 (validation gate, notifications, security escalation)
4. **Week 5-6**: P1 items (soft mismatch, webhook, shipper notifications, offline, edge cases)
5. **Week 7-8**: P2 items (observability, dispatch widgets, polish)
6. **Future**: P3 items as product roadmap evolves
