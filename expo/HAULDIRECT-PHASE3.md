# HaulDirect Driver — Phase 3 assigned shipment pilot (draft)

This stacks on the isolated HaulDirect Firebase sign-in checkpoint. The existing
HaulDirect gold login/providers and the underlying clone remain intact; the old
Veloz route tree, marketplace, GPS, SOS, wallet and Firestore accessors remain
quarantined. No native build, store submission, Rork action or production
deployment is authorized by this draft.

## What this checkpoint adds

- A separately opted-in driver-only assigned-shipment screen, English/Spanish,
  using the existing appearance components. It shows the server's designated
  test assignments only: reference, cargo, pickup/delivery cities/dates, stage,
  and recorded evidence summary.
- A strict versioned GET client for `/api/driver/phase3`. Exact preview origins
  only; correct HaulDirect Firebase project/config before sending a bearer
  token; matching Firebase UID, email and active TEST driver in the response;
  every returned assignment must belong to that profile. No fallback to the
  owner fleet endpoint. Reject the whole response if any assignment fails.
- Read-only manual refresh and periodic refresh while foregrounded (30 seconds).
  Prior results are cleared while refreshing and when the app goes to the
  background. Refresh failure clears the in-memory session and attempts sign-out.
  Nothing is written to disk or cached as assignment data. No live location,
  message listeners, offers, status mutations, evidence upload or dispatch.
- Owner-operated loads require the owner to create/use a separate authorized
  driver profile and assign it; the shared owner placeholder and operator login
  are not accepted in this read-only pilot.
- The original connection-only test remains available with the Phase 3
  environment blank. Do not use the old connection test as authorization to
  open operational screens.

## Run local tests

```sh
npm run test:hauldirect
```

This executes prior connection tests and Phase 3 client tests, with synthetic
identity/HTTP responses only. The operator repository also includes an optional
cross-repo test against this actual TypeScript reader and its real handler;
see its DRIVER_PHASE3_PILOT.md. These tests do not replace a full Expo install,
native TypeScript/build or physical device test.

## Controlled device pilot

- Review the matching HaulDirect backend draft. The endpoint is disabled unless
  a Preview-only flag, explicit test UID/load ID allowlists and correct project
  service account are in place. The old verified demo preview hostname in
  APPROVED_PHASE3_PREVIEW_ORIGINS cannot activate the endpoint.
- After the owner approves staging and the matching preview deployment's exact
  source/health/domain are verified, add that exact hostname to
  APPROVED_PHASE3_PREVIEW_ORIGINS (no wildcard or production URLs).
- Set EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN in a test build only; keep it
  blank until then. Set no secret in Expo.
- Use a new TEST driver created by the HaulDirect Operator Center, and a
  designated test load assigned to its exact profile. The server checks UID
  linkage, approval and fixture markers. A legacy email-only or owner account
  is intentionally not sufficient.
- Start via the isolated Expo entry; verify account A/B separation,
  assignment refresh and removal after reassignment/deactivation, English and
  Spanish, and offline/foreground behavior. Only after real device review
  should evidence capture and status mutation be enabled separately.
- Rollback: unset the Phase 3 origin, restart test build, disable server pilot,
  close drafts. No Firebase rules change or migration.
